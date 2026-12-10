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
import sys
import tempfile
import unicodedata
from urllib.parse import quote
import weakref
import xml.etree.ElementTree as ET
import zipfile

from starlette.datastructures import UploadFile
import pymupdf

MAX_UPLOAD_BYTES = 15 * 1024 * 1024
MAX_DOCX_UNCOMPRESSED_BYTES = 64 * 1024 * 1024
MAX_MULTIPART_BODY_BYTES = MAX_UPLOAD_BYTES + 1024 * 1024
UPLOAD_CHUNK_SIZE = 64 * 1024
MIN_DIGITAL_PDF_CHARS = 10
LIBREOFFICE_TIMEOUT_SECONDS = 75
PDF2DOCX_TIMEOUT_SECONDS = 75
LOCK_WAIT_TIMEOUT_SECONDS = 8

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


class ConversionTimeoutError(ConverterError):
    """Raised when a conversion exceeds the per-job hard timeout."""

    def __init__(
        self,
        message: str = (
            "Tài liệu quá dài hoặc có nhiều hình ảnh phức tạp nên vượt quá thời gian xử lý. "
            "Bạn có thể tách nhỏ file rồi thử lại để chuyển nhanh hơn."
        ),
    ) -> None:
        super().__init__(504, "CONVERSION_TIMEOUT", message)


class ConverterBusyError(ConverterError):
    """Raised when another conversion job holds the concurrency lock beyond wait budget."""

    def __init__(
        self,
        message: str = "Hệ thống đang xử lý một tài liệu khác. Vui lòng thử lại sau vài giây.",
    ) -> None:
        super().__init__(503, "CONVERTER_BUSY", message)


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


def _kill_process_tree(proc: subprocess.Popen[str]) -> None:
    """Force-terminate a subprocess and its POSIX session group cleanly."""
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


def _run_subprocess_with_timeout(
    cmd: list[str],
    *,
    timeout_seconds: float,
    env: dict[str, str],
    cwd: Path | None = None,
) -> subprocess.Popen[str]:
    """Run an external conversion command in its own process group with a strict hard timeout."""
    proc: subprocess.Popen[str] | None = None
    try:
        popen_kwargs: dict[str, object] = {
            "stdout": subprocess.PIPE,
            "stderr": subprocess.PIPE,
            "text": True,
            "env": env,
        }
        if cwd is not None:
            popen_kwargs["cwd"] = str(cwd)
        if os.name == "posix":
            popen_kwargs["start_new_session"] = True

        proc = subprocess.Popen(cmd, **popen_kwargs)  # type: ignore[arg-type]
        proc.communicate(timeout=timeout_seconds)
        return proc
    except subprocess.TimeoutExpired as exc:
        if proc is not None:
            _kill_process_tree(proc)
        raise ConversionTimeoutError() from exc
    except (FileNotFoundError, OSError) as exc:
        raise ConversionFailedError(
            "Trình chuyển đổi tài liệu hiện không khả dụng."
        ) from exc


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
    """Run pdf2docx in an isolated subprocess with a hard timeout so RAM and lock are bounded."""
    service_root = Path(__file__).resolve().parent.parent
    env = os.environ.copy()
    existing_pythonpath = env.get("PYTHONPATH", "")
    env["PYTHONPATH"] = (
        f"{service_root}{os.pathsep}{existing_pythonpath}"
        if existing_pythonpath
        else str(service_root)
    )
    env["OMP_NUM_THREADS"] = "1"
    env["OPENBLAS_NUM_THREADS"] = "1"

    cmd = [
        sys.executable,
        "-m",
        "app.pdf2docx_worker",
        str(input_path),
        str(output_path),
    ]
    proc = _run_subprocess_with_timeout(
        cmd,
        timeout_seconds=PDF2DOCX_TIMEOUT_SECONDS,
        env=env,
        cwd=service_root,
    )
    if proc.returncode != 0:
        raise ConversionFailedError("Không thể chuyển đổi file PDF sang Word.")


def _pdf_to_docx_job_sync(input_path: Path, output_path: Path) -> bytes:
    """Inspect digital PDF text layer, convert to DOCX, and return generated bytes."""
    _inspect_pdf_sync(input_path)
    _run_pdf_to_docx_sync(input_path, output_path)
    if not output_path.is_file() or output_path.stat().st_size == 0:
        raise ConversionFailedError("File Word kết quả không được tạo thành công.")
    return output_path.read_bytes()


def _validate_docx_sync(input_path: Path) -> None:
    """Lightweight OOXML integrity and zip-bomb validation without full DOM memory overhead."""
    try:
        if not zipfile.is_zipfile(input_path):
            raise InvalidFileError("File Word (.docx) không đúng định dạng.")
        with zipfile.ZipFile(input_path, "r") as zf:
            infos = zf.infolist()
            names = {info.filename for info in infos}
            if "word/document.xml" not in names or "[Content_Types].xml" not in names:
                raise InvalidFileError(
                    "File Word (.docx) thiếu cấu trúc tài liệu hợp lệ."
                )
            total_uncompressed = sum(max(0, info.file_size) for info in infos)
            if total_uncompressed > MAX_DOCX_UNCOMPRESSED_BYTES:
                raise InvalidFileError(
                    "Dung lượng giải nén của file Word (.docx) vượt quá giới hạn an toàn."
                )
            with zf.open("word/document.xml", "r") as xml_stream:
                ET.parse(xml_stream)
    except ConverterError:
        raise
    except Exception as exc:
        raise InvalidFileError(
            "File Word (.docx) bị lỗi hoặc không thể đọc được."
        ) from exc


def _prepare_libreoffice_profile(out_dir: Path) -> Path:
    """Copy the build-time pre-warmed LibreOffice profile if available to avoid cold profile init."""
    profile_dir = out_dir / "lo_profile"
    template_raw = os.environ.get("LIBREOFFICE_PROFILE_TEMPLATE", "").strip()
    if template_raw:
        template_path = Path(template_raw)
        if template_path.is_dir():
            shutil.copytree(template_path, profile_dir, dirs_exist_ok=True)
            return profile_dir
    profile_dir.mkdir(exist_ok=True)
    return profile_dir


def _run_docx_to_pdf_sync(
    input_path: Path, out_dir: Path, soffice_cmd: str
) -> Path:
    """Invoke headless LibreOffice with a pre-warmed isolated profile and hard timeout."""
    profile_dir = _prepare_libreoffice_profile(out_dir)
    lo_home_dir = out_dir / "lo_home"
    lo_home_dir.mkdir(exist_ok=True)

    profile_uri = profile_dir.resolve().as_uri()
    env = os.environ.copy()
    env["HOME"] = str(lo_home_dir)
    env["SAL_USE_VCLPLUGIN"] = "svp"
    env["OMP_NUM_THREADS"] = "1"
    env["OPENBLAS_NUM_THREADS"] = "1"
    cache_dir_raw = os.environ.get("LIBREOFFICE_CACHE_DIR", "").strip()
    if cache_dir_raw and Path(cache_dir_raw).is_dir():
        env["XDG_CACHE_HOME"] = cache_dir_raw

    cmd = [
        soffice_cmd,
        "--headless",
        "--invisible",
        "--nologo",
        "--nodefault",
        "--nolockcheck",
        "--norestore",
        "--nofirststartwizard",
        f"-env:UserInstallation={profile_uri}",
        "--convert-to",
        "pdf",
        "--outdir",
        str(out_dir),
        str(input_path),
    ]

    proc = _run_subprocess_with_timeout(
        cmd,
        timeout_seconds=LIBREOFFICE_TIMEOUT_SECONDS,
        env=env,
    )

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
    """Stream upload under 15 MB, acquire lock with bounded wait, run conversion, and clean temp dir."""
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

            lock = get_conversion_lock()
            try:
                await asyncio.wait_for(
                    lock.acquire(), timeout=LOCK_WAIT_TIMEOUT_SECONDS
                )
            except TimeoutError as exc:
                raise ConverterBusyError() from exc

            try:
                result_bytes = await asyncio.to_thread(job_fn, input_path, tmp_dir)
            finally:
                lock.release()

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
