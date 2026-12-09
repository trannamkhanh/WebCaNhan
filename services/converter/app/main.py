"""FastAPI entrypoint for the Nook PDF <-> DOCX converter microservice."""

import os
from typing import Annotated

from fastapi import Depends, FastAPI, File, Header, HTTPException, Request, Response, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from app.auth import ConverterAuthError, ConverterUser, verify_bearer_jwt
from app.convert import (
    DOCX_MEDIA_TYPE,
    MAX_MULTIPART_BODY_BYTES,
    PDF_MEDIA_TYPE,
    ConverterError,
    convert_docx_to_pdf,
    convert_pdf_to_docx,
)


class HealthResponse(BaseModel):
    """Health check response schema."""

    status: str


class MaxContentLengthMiddleware:
    """Reject oversized POST requests early before multipart parsing spills large payloads."""

    def __init__(self, app, max_bytes: int) -> None:
        self.app = app
        self.max_bytes = max_bytes

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] == "http" and scope.get("method") == "POST":
            headers = dict(scope.get("headers", []))
            raw_len = headers.get(b"content-length")
            if raw_len is not None:
                try:
                    content_length = int(raw_len.decode("latin-1"))
                except ValueError:
                    content_length = 0
                if content_length > self.max_bytes:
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
                    return
        await self.app(scope, receive, send)


def _parse_allowed_origins(raw: str) -> list[str]:
    origins = [item.strip().rstrip("/") for item in raw.split(",") if item.strip()]
    if "*" in origins:
        return ["*"]
    return origins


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

    @fastapi_app.get("/health")
    async def health() -> HealthResponse:
        return HealthResponse(status="ok")

    @fastapi_app.post("/convert/pdf-to-docx")
    async def pdf_to_docx_endpoint(
        _user: CurrentUserDep,
        file: Annotated[UploadFile, File()],
    ) -> Response:
        docx_bytes, disposition = await convert_pdf_to_docx(file)
        return Response(
            content=docx_bytes,
            media_type=DOCX_MEDIA_TYPE,
            headers={"Content-Disposition": disposition},
        )

    @fastapi_app.post("/convert/docx-to-pdf")
    async def docx_to_pdf_endpoint(
        _user: CurrentUserDep,
        file: Annotated[UploadFile, File()],
    ) -> Response:
        pdf_bytes, disposition = await convert_docx_to_pdf(
            file, soffice_cmd=resolved_soffice_cmd
        )
        return Response(
            content=pdf_bytes,
            media_type=PDF_MEDIA_TYPE,
            headers={"Content-Disposition": disposition},
        )

    # Register size-guard inner to CORSMiddleware so CORSMiddleware remains outermost.
    fastapi_app.add_middleware(
        MaxContentLengthMiddleware, max_bytes=MAX_MULTIPART_BODY_BYTES
    )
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
