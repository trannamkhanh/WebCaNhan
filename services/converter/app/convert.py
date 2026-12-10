"""File validation, streaming upload limit, PDF <-> DOCX conversions, and temp cleanup."""

import asyncio
from collections.abc import Callable, Iterator
from contextlib import contextmanager
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import tempfile
import unicodedata
from urllib.parse import quote
import weakref
import zipfile

import docx
from starlette.datastructures import UploadFile
from pdf2docx import Converter
import pymupdf

MAX_UPLOAD_BYTES = 15 * 1024 * 1024
MAX_DOCX_UNCOMPRESSED_BYTES = 64 * 1024 * 1024
MAX_MULTIPART_BODY_BYTES = MAX_UPLOAD_BYTES + 1024 * 1024
UPLOAD_CHUNK_SIZE = 64 * 1024
MIN_DIGITAL_PDF_CHARS = 10
LIBREOFFICE_TIMEOUT_SECONDS = 90

DOCX_MEDIA_TYPE = (
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
)
PDF_MEDIA_TYPE = "application/pdf"

# Single-job concurrency guard so Render's 512 MB Free container never runs
# overlapping pdf2docx or LibreOffice conversions.
CONVERSION_LOCK = asyncio.Lock()
_FALLBACK_LOOP_LOCKS: weakref.WeakKeyDictionary[
    asyncio.AbstractEventLoop, asyncio.Lock
] = weakref.WeakKeyDictionary()


def get_conversion_lock() -> asyncio.Lock:
    """Return the module-level conversion lock, falling back cleanly across test loops."""
    loop = asyncio.get_running_loop()
    bound_loop = getattr(CONVERSION_LOCK, "_loop", None)
    if bound_loop is None or bound_loop is loop:
        return CONVERSION_LOCK

    # Only reached in tests if a prior event loop closed while bound to CONVERSION_LOCK.
    lock = _FALLBACK_LOOP_LOCKS.get(loop)
    if lock is None:
        lock = asyncio.Lock()
        _FALLBACK_LOOP_LOCKS[loop] = lock
    return lock


class ConverterError(Exception):
    """Base domain error mapped directly to the converter's JSON detail schema."""

    def __init__(self, status_code: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message


class FileTooLargeError(ConverterError):
    """Raised when an uploaded file exceeds the 15 MB streaming cap."""

    def __init__(
        self, message: str = "File vượt quá giới hạn tối đa 15 MB."
    ) -> None:
        super().__init__(413, "FILE_TOO_LARGE", message)


class ScannedPdfError(ConverterError):
    """Raised when a PDF contains fewer than 10 non-whitespace selectable chars."""

    def __init__(
        self,
        message: str = (
            "File này là PDF dạng ảnh/scan, bản hiện tại chỉ hỗ trợ PDF có thể bôi đen chữ."
        ),
    ) -> None:
        super().__init__(422, "SCANNED_PDF_UNSUPPORTED", message)


class EncryptedPdfError(ConverterError):
    """Raised when a PDF is password-protected or encrypted."""

    def __init__(
        self,
        message: str = (
            "File PDF đang được đặt mật khẩu hoặc mã hóa, hiện chưa hỗ trợ chuyển đổi."
        ),
    ) -> None:
        super().__init__(422, "ENCRYPTED_PDF_UNSUPPORTED", message)


class InvalidFileError(ConverterError):
    """Raised when extension, magic bytes, or document structure is invalid."""

    def __init__(self, message: str = "File tải lên không hợp lệ.") -> None:
        super().__init__(422, "INVALID_FILE", message)


class ConversionFailedError(ConverterError):
    """Raised when an underlying conversion engine fails unexpectedly."""

    def __init__(
        self, message: str = "Không thể chuyển đổi file vào lúc này."
    ) -> None:
        super().__init__(500, "CONVERSION_FAILED", message)


def get_tmp_root() -> Path | None:
    """Read CONVERTER_TMP_ROOT dynamically so tests and containers can override temp root."""
    raw = os.environ.get("CONVERTER_TMP_ROOT", "").strip()
    return Path(raw) if raw else None


@contextmanager
def isolated_temp_dir() -> Iterator[Path]:
    """Create an isolated temp directory and guarantee removal on exit or error."""
    tmp_root = get_tmp_root()
    if tmp_root is not None:
        tmp_root.mkdir(parents=True, exist_ok=True)
    tmp_dir = Path(tempfile.mkdtemp(prefix="nook-conv-", dir=tmp_root))
    try:
        yield tmp_dir
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


def validate_extension(filename: str | None, expected_ext: str) -> str:
    """Validate uploaded filename suffix against expected_ext (e.g. '.pdf')."""
    safe_name = Path(filename or "").name.strip()
    if not safe_name or Path(safe_name).suffix.lower() != expected_ext.lower():
        raise InvalidFileError(
            f"Định dạng file không hợp lệ, vui lòng chọn file {expected_ext}."
        )
    return safe_name


def build_content_disposition(original_filename: str | None, target_ext: str) -> str:
    """Build a latin-1 safe RFC 6266 / RFC 5987 Content-Disposition header."""
    raw_name = Path(original_filename or "converted").name
    raw_stem = Path(raw_name).stem
    clean_utf8_stem = re.sub(r'[\x00-\x1f\x7f"\\/;]+', "-", raw_stem).strip(" ._-")
    if not clean_utf8_stem:
        clean_utf8_stem = "converted"
    clean_utf8_stem = clean_utf8_stem[:120]

    nfkd = unicodedata.normalize("NFKD", clean_utf8_stem)
    ascii_only = nfkd.encode("ascii", "ignore").decode("ascii")
    ascii_stem = re.sub(r"[^A-Za-z0-9._-]+", "-", ascii_only).strip(" ._-")
    if not ascii_stem:
        ascii_stem = "converted"
    ascii_stem = ascii_stem[:120]

    utf8_filename = f"{clean_utf8_stem}{target_ext}"
    ascii_filename = f"{ascii_stem}{target_ext}"
    encoded_utf8 = quote(utf8_filename, safe="")
    return f'attachment; filename="{ascii_filename}"; filename*=UTF-8\'\'{encoded_utf8}'


async def save_upload_with_limit(
    upload: UploadFile,
    dest_path: Path,
    *,
    expected_magic: bytes,
    strip_leading_ws_for_magic: bool = False,
    invalid_magic_message: str = "Nội dung file không khớp với định dạng yêu cầu.",
    max_bytes: int = MAX_UPLOAD_BYTES,
) -> int:
    """Stream an UploadFile to disk in fixed chunks while enforcing max_bytes and magic bytes."""
    total_bytes = 0
    header_probe = bytearray()
    magic_verified = False

    with dest_path.open("wb") as out_file:
        while True:
            chunk = await upload.read(UPLOAD_CHUNK_SIZE)
            if not chunk:
                break

            total_bytes += len(chunk)
            if total_bytes > max_bytes:
                raise FileTooLargeError()

            if not magic_verified:
                if len(header_probe) < 256:
                    header_probe.extend(chunk[: 256 - len(header_probe)])
                probe_bytes = bytes(header_probe)
                if strip_leading_ws_for_magic:
                    probe_bytes = probe_bytes.lstrip(b"\xef\xbb\xbf \t\r\n")
                if len(probe_bytes) >= len(expected_magic):
                    if not probe_bytes.startswith(expected_magic):
                        raise InvalidFileError(invalid_magic_message)
                    magic_verified = True

            out_file.write(chunk)

    if total_bytes == 0:
        raise InvalidFileError("File tải lên đang rỗng.")

    if not magic_verified:
        probe_bytes = bytes(header_probe)
        if strip_leading_ws_for_magic:
            probe_bytes = probe_bytes.lstrip(b"\xef\xbb\xbf \t\r\n")
        if not probe_bytes.startswith(expected_magic):
            raise InvalidFileError(invalid_magic_message)

    return total_bytes


def _inspect_pdf_sync(input_path: Path) -> None:
    """Validate that a PDF is unencrypted and contains selectable digital text."""
    try:
        with pymupdf.open(str(input_path)) as doc:
            if doc.needs_pass or doc.is_encrypted:
                raise EncryptedPdfError()

            if doc.page_count == 0:
                raise InvalidFileError("File PDF không có trang nào.")

            non_ws_chars = 0
            for page in doc:
                text = page.get_text("text") or ""
                non_ws_chars += sum(1 for ch in text if not ch.isspace())
                if non_ws_chars >= MIN_DIGITAL_PDF_CHARS:
                    break

            if non_ws_chars < MIN_DIGITAL_PDF_CHARS:
                raise ScannedPdfError()
    except ConverterError:
        raise
    except Exception as exc:
        raise InvalidFileError("File PDF bị lỗi hoặc không thể đọc được.") from exc


def _run_pdf_to_docx_sync(input_path: Path, output_path: Path) -> None:
    """Convert a validated digital PDF to DOCX with pdf2docx and close handles cleanly."""
    converter: Converter | None = None
    try:
        converter = Converter(str(input_path))
        converter.convert(str(output_path))
    except ConverterError:
        raise
    except Exception as exc:
        raise ConversionFailedError("Không thể chuyển đổi file PDF sang Word.") from exc
    finally:
        if converter is not None:
            try:
                converter.close()
            except Exception:
                pass


def _pdf_to_docx_job_sync(input_path: Path, output_path: Path) -> bytes:
    """Inspect digital PDF text layer, convert to DOCX, and return generated bytes."""
    _inspect_pdf_sync(input_path)
    _run_pdf_to_docx_sync(input_path, output_path)
    if not output_path.is_file() or output_path.stat().st_size == 0:
        raise ConversionFailedError("File Word kết quả không được tạo thành công.")
    return output_path.read_bytes()


def _validate_docx_sync(input_path: Path) -> None:
    """Validate that the uploaded file is an intact OOXML .docx document."""
    try:
        if not zipfile.is_zipfile(input_path):
            raise InvalidFileError("File Word (.docx) không đúng định dạng.")
        with zipfile.ZipFile(input_path, "r") as zf:
            infos = zf.infolist()
            if "word/document.xml" not in {info.filename for info in infos}:
                raise InvalidFileError(
                    "File Word (.docx) thiếu cấu trúc tài liệu hợp lệ."
                )
            total_uncompressed = sum(max(0, info.file_size) for info in infos)
            if total_uncompressed > MAX_DOCX_UNCOMPRESSED_BYTES:
                raise InvalidFileError(
                    "Dung lượng giải nén của file Word (.docx) vượt quá giới hạn an toàn."
                )
        docx.Document(str(input_path))
    except ConverterError:
        raise
    except Exception as exc:
        raise InvalidFileError(
            "File Word (.docx) bị lỗi hoặc không thể đọc được."
        ) from exc


def _run_docx_to_pdf_sync(
    input_path: Path, out_dir: Path, soffice_cmd: str
) -> Path:
    """Invoke headless LibreOffice with an isolated user profile inside out_dir."""
    profile_dir = out_dir / "lo_profile"
    lo_home_dir = out_dir / "lo_home"
    profile_dir.mkdir(exist_ok=True)
    lo_home_dir.mkdir(exist_ok=True)

    profile_uri = profile_dir.resolve().as_uri()
    env = os.environ.copy()
    env["HOME"] = str(lo_home_dir)

    cmd = [
        soffice_cmd,
        "--headless",
        "--norestore",
        "--nofirststartwizard",
        f"-env:UserInstallation={profile_uri}",
        "--convert-to",
        "pdf",
        "--outdir",
        str(out_dir),
        str(input_path),
    ]

    proc: subprocess.Popen[str] | None = None
    try:
        if os.name == "posix":
            proc = subprocess.Popen(
                cmd,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                env=env,
                start_new_session=True,
            )
        else:
            proc = subprocess.Popen(
                cmd,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                env=env,
            )
        proc.communicate(timeout=LIBREOFFICE_TIMEOUT_SECONDS)
    except subprocess.TimeoutExpired as exc:
        if proc is not None:
            try:
                if os.name == "posix":
                    os.killpg(proc.pid, getattr(signal, "SIGKILL", signal.SIGTERM))
                else:
                    proc.kill()
            except OSError:
                pass
            try:
                proc.communicate(timeout=5)
            except Exception:
                pass
        raise ConversionFailedError(
            "Trình chuyển đổi tài liệu không khả dụng hoặc quá thời gian xử lý."
        ) from exc
    except (FileNotFoundError, OSError) as exc:
        raise ConversionFailedError(
            "Trình chuyển đổi tài liệu không khả dụng hoặc quá thời gian xử lý."
        ) from exc

    if proc.returncode != 0:
        raise ConversionFailedError("Không thể chuyển đổi file Word sang PDF.")

    output_pdf = out_dir / f"{input_path.stem}.pdf"
    if not output_pdf.is_file() or output_pdf.stat().st_size == 0:
        raise ConversionFailedError("File PDF kết quả không được tạo thành công.")
    return output_pdf


def _docx_to_pdf_job_sync(
    input_path: Path, out_dir: Path, soffice_cmd: str
) -> bytes:
    """Validate DOCX, run headless LibreOffice conversion, and return PDF bytes."""
    _validate_docx_sync(input_path)
    output_pdf = _run_docx_to_pdf_sync(input_path, out_dir, soffice_cmd)
    return output_pdf.read_bytes()


async def _run_conversion_pipeline(
    upload: UploadFile,
    *,
    expected_ext: str,
    target_ext: str,
    input_filename: str,
    expected_magic: bytes,
    strip_leading_ws_for_magic: bool,
    invalid_magic_message: str,
    job_fn: Callable[[Path, Path], bytes],
) -> tuple[bytes, str]:
    """Stream upload under 15 MB, run conversion job under lock, and always clean temp dir."""
    original_name = validate_extension(upload.filename, expected_ext)
    disposition = build_content_disposition(original_name, target_ext)

    with isolated_temp_dir() as tmp_dir:
        try:
            input_path = tmp_dir / input_filename
            await save_upload_with_limit(
                upload,
                input_path,
                expected_magic=expected_magic,
                strip_leading_ws_for_magic=strip_leading_ws_for_magic,
                invalid_magic_message=invalid_magic_message,
            )
            await upload.close()

            async with get_conversion_lock():
                result_bytes = await asyncio.to_thread(job_fn, input_path, tmp_dir)
            return result_bytes, disposition
        finally:
            await upload.close()


async def convert_pdf_to_docx(upload: UploadFile) -> tuple[bytes, str]:
    """Stream upload, validate digital PDF, convert to DOCX under lock, and clean temp dir."""
    return await _run_conversion_pipeline(
        upload,
        expected_ext=".pdf",
        target_ext=".docx",
        input_filename="input.pdf",
        expected_magic=b"%PDF-",
        strip_leading_ws_for_magic=True,
        invalid_magic_message="Nội dung file không phải định dạng PDF hợp lệ.",
        job_fn=lambda input_path, tmp_dir: _pdf_to_docx_job_sync(
            input_path, tmp_dir / "input.docx"
        ),
    )


async def convert_docx_to_pdf(
    upload: UploadFile, *, soffice_cmd: str
) -> tuple[bytes, str]:
    """Stream upload, validate DOCX, convert to PDF via LibreOffice under lock, and clean temp dir."""
    return await _run_conversion_pipeline(
        upload,
        expected_ext=".docx",
        target_ext=".pdf",
        input_filename="input.docx",
        expected_magic=b"PK\x03\x04",
        strip_leading_ws_for_magic=False,
        invalid_magic_message="Nội dung file không phải định dạng Word (.docx) hợp lệ.",
        job_fn=lambda input_path, tmp_dir: _docx_to_pdf_job_sync(
            input_path, tmp_dir, soffice_cmd
        ),
    )
