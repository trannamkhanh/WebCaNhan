"""FastAPI entrypoint for the Nook PDF <-> DOCX converter microservice."""

from collections.abc import Awaitable, Callable
import os
from typing import Annotated

from fastapi import Depends, FastAPI, Header, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from starlette.datastructures import FormData, UploadFile as StarletteUploadFile
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.auth import ConverterAuthError, ConverterUser, verify_bearer_jwt
from app.convert import (
    DOCX_MEDIA_TYPE,
    MAX_MULTIPART_BODY_BYTES,
    PDF_MEDIA_TYPE,
    ConverterError,
    FileTooLargeError,
    InvalidFileError,
    convert_docx_to_pdf,
    convert_pdf_to_docx,
)


class HealthResponse(BaseModel):
    """Health check response schema."""

    status: str


class _BodyTooLargeError(Exception):
    """Internal control-flow error raised when streamed request bytes exceed limit."""


class MaxContentLengthMiddleware:
    """Enforce MAX_MULTIPART_BODY_BYTES on streamed request bodies (including chunked)."""

    def __init__(self, app, max_bytes: int) -> None:
        self.app = app
        self.max_bytes = max_bytes

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] != "http" or scope.get("method") != "POST":
            await self.app(scope, receive, send)
            return

        bytes_received = 0
        response_started = False

        async def guarded_receive():
            nonlocal bytes_received
            message = await receive()
            if message["type"] == "http.request":
                chunk = message.get("body", b"")
                bytes_received += len(chunk)
                if bytes_received > self.max_bytes:
                    raise _BodyTooLargeError()
            return message

        async def tracked_send(message) -> None:
            nonlocal response_started
            if message["type"] == "http.response.start":
                response_started = True
            await send(message)

        try:
            await self.app(scope, guarded_receive, tracked_send)
        except _BodyTooLargeError:
            if response_started:
                return
            response = JSONResponse(
                status_code=413,
                content={
                    "detail": {
                        "code": "FILE_TOO_LARGE",
                        "message": "File vượt quá giới hạn tối đa 15 MB.",
                    }
                },
            )
            await response(scope, receive, send)


class InnerFallbackErrorMiddleware:
    """Catch unexpected exceptions inside CORSMiddleware so 500 JSON responses keep CORS headers."""

    def __init__(self, app) -> None:
        self.app = app

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        response_started = False

        async def tracked_send(message) -> None:
            nonlocal response_started
            if message["type"] == "http.response.start":
                response_started = True
            await send(message)

        try:
            await self.app(scope, receive, tracked_send)
        except Exception:
            if response_started:
                raise
            response = JSONResponse(
                status_code=500,
                content={
                    "detail": {
                        "code": "CONVERSION_FAILED",
                        "message": "Không thể chuyển đổi file vào lúc này.",
                    }
                },
            )
            await response(scope, receive, send)


def _parse_allowed_origins(raw: str) -> list[str]:
    origins = [item.strip().rstrip("/") for item in raw.split(",") if item.strip()]
    if "*" in origins:
        return ["*"]
    return origins


def _normalize_http_error_code(status_code: int) -> str:
    if status_code == 401:
        return "UNAUTHORIZED"
    if status_code == 413:
        return "FILE_TOO_LARGE"
    if status_code >= 500:
        return "CONVERSION_FAILED"
    return "INVALID_FILE"


async def _extract_uploaded_file(
    request: Request,
) -> tuple[FormData, StarletteUploadFile]:
    """Enforce Content-Length ceiling, parse multipart form, and extract uploaded file."""
    content_length_hdr = request.headers.get("content-length")
    if content_length_hdr is not None:
        try:
            if int(content_length_hdr) > MAX_MULTIPART_BODY_BYTES:
                raise FileTooLargeError()
        except ValueError:
            pass

    form = await request.form()
    file_item = form.get("file")
    if not isinstance(file_item, StarletteUploadFile):
        await form.close()
        raise InvalidFileError(
            "Yêu cầu tải lên thiếu file hoặc dữ liệu không hợp lệ."
        )
    return form, file_item


async def _handle_conversion_request(
    request: Request,
    *,
    media_type: str,
    converter_fn: Callable[[StarletteUploadFile], Awaitable[tuple[bytes, str]]],
) -> Response:
    """Parse multipart upload after auth, run converter, and always close form data."""
    form: FormData | None = None
    try:
        form, upload = await _extract_uploaded_file(request)
        result_bytes, disposition = await converter_fn(upload)
        return Response(
            content=result_bytes,
            media_type=media_type,
            headers={"Content-Disposition": disposition},
        )
    finally:
        if form is not None:
            await form.close()


def create_app(
    shared_secret: str | None = None,
    allowed_origin: str | None = None,
    soffice_cmd: str | None = None,
) -> FastAPI:
    """Create and configure the FastAPI converter application."""
    fastapi_app = FastAPI(title="Nook File Converter", version="1.0.0")

    raw_origins = (
        allowed_origin
        if allowed_origin is not None
        else os.environ.get("ALLOWED_ORIGIN", "")
    )
    cors_origins = _parse_allowed_origins(raw_origins)
    resolved_soffice_cmd = (
        soffice_cmd
        if soffice_cmd is not None
        else os.environ.get("SOFFICE_CMD", "soffice")
    )

    def get_current_user(
        authorization: Annotated[str | None, Header()] = None,
    ) -> ConverterUser:
        secret = (
            shared_secret
            if shared_secret is not None
            else os.environ.get("CONVERTER_SHARED_SECRET", "")
        )
        try:
            return verify_bearer_jwt(authorization, secret)
        except ConverterAuthError as exc:
            raise HTTPException(
                status_code=401,
                detail={"code": exc.code, "message": exc.message},
            ) from exc

    CurrentUserDep = Annotated[ConverterUser, Depends(get_current_user)]

    @fastapi_app.exception_handler(ConverterError)
    async def handle_converter_error(
        _request: Request, exc: ConverterError
    ) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content={"detail": {"code": exc.code, "message": exc.message}},
        )

    @fastapi_app.exception_handler(StarletteHTTPException)
    async def handle_http_exception(
        _request: Request, exc: StarletteHTTPException
    ) -> JSONResponse:
        if (
            isinstance(exc.detail, dict)
            and isinstance(exc.detail.get("code"), str)
            and isinstance(exc.detail.get("message"), str)
        ):
            content = {"detail": exc.detail}
        else:
            message = (
                exc.detail
                if isinstance(exc.detail, str) and exc.detail.strip()
                else "Yêu cầu không hợp lệ."
            )
            content = {
                "detail": {
                    "code": _normalize_http_error_code(exc.status_code),
                    "message": message,
                }
            }
        return JSONResponse(
            status_code=exc.status_code,
            content=content,
            headers=exc.headers,
        )

    @fastapi_app.exception_handler(RequestValidationError)
    async def handle_validation_error(
        _request: Request, _exc: RequestValidationError
    ) -> JSONResponse:
        return JSONResponse(
            status_code=422,
            content={
                "detail": {
                    "code": "INVALID_FILE",
                    "message": "Yêu cầu tải lên thiếu file hoặc dữ liệu không hợp lệ.",
                }
            },
        )

    @fastapi_app.exception_handler(Exception)
    async def handle_unexpected_error(
        _request: Request, _exc: Exception
    ) -> JSONResponse:
        return JSONResponse(
            status_code=500,
            content={
                "detail": {
                    "code": "CONVERSION_FAILED",
                    "message": "Không thể chuyển đổi file vào lúc này.",
                }
            },
        )

    @fastapi_app.get("/health")
    async def health() -> HealthResponse:
        return HealthResponse(status="ok")

    @fastapi_app.post("/convert/pdf-to-docx")
    async def pdf_to_docx_endpoint(
        _user: CurrentUserDep,
        request: Request,
    ) -> Response:
        return await _handle_conversion_request(
            request,
            media_type=DOCX_MEDIA_TYPE,
            converter_fn=convert_pdf_to_docx,
        )

    @fastapi_app.post("/convert/docx-to-pdf")
    async def docx_to_pdf_endpoint(
        _user: CurrentUserDep,
        request: Request,
    ) -> Response:
        return await _handle_conversion_request(
            request,
            media_type=PDF_MEDIA_TYPE,
            converter_fn=lambda upload: convert_docx_to_pdf(
                upload, soffice_cmd=resolved_soffice_cmd
            ),
        )

    # Order: MaxContentLengthMiddleware (innermost) -> InnerFallbackErrorMiddleware -> CORSMiddleware (outermost).
    fastapi_app.add_middleware(
        MaxContentLengthMiddleware, max_bytes=MAX_MULTIPART_BODY_BYTES
    )
    fastapi_app.add_middleware(InnerFallbackErrorMiddleware)
    fastapi_app.add_middleware(
        CORSMiddleware,
        allow_origins=cors_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type"],
        expose_headers=["Content-Disposition"],
    )

    return fastapi_app


app = create_app()
