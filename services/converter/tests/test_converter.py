import asyncio
import io
import os
import stat
import sys
import time
from pathlib import Path
import zipfile

import docx
import httpx
import jwt
import pymupdf
import pytest
from fastapi.testclient import TestClient

from app.main import create_app

SECRET = "test-converter-secret-32-chars-min"
MAX_BYTES = 15 * 1024 * 1024


def make_token(
    *,
    secret: str = SECRET,
    uid: object = "u1",
    email: object = "minh@gmail.com",
    exp_offset: int = 120,
    include_exp: bool = True,
) -> str:
    payload: dict[str, object] = {}
    if uid is not None:
        payload["uid"] = uid
    if email is not None:
        payload["email"] = email
    if include_exp:
        payload["exp"] = int(time.time()) + exp_offset
    return jwt.encode(payload, secret, algorithm="HS256")


def make_digital_pdf_bytes(
    text: str = "Báo cáo tuần — Nội dung tiếng Việt kiểm thử chuyển đổi PDF sang Word.",
) -> bytes:
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_htmlbox((72, 72, 520, 240), text)
    data = doc.tobytes()
    doc.close()
    return data


def make_scanned_pdf_bytes() -> bytes:
    doc = pymupdf.open()
    page = doc.new_page()
    # Image-only / blank page with fewer than 10 non-whitespace characters
    page.insert_text((72, 72), "   12 ")
    data = doc.tobytes()
    doc.close()
    return data


def make_encrypted_pdf_bytes() -> bytes:
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 72), "Protected digital document with enough text.")
    data = doc.tobytes(
        encryption=pymupdf.PDF_ENCRYPT_AES_256,
        user_pw="secret-user",
        owner_pw="secret-owner",
    )
    doc.close()
    return data


def make_docx_bytes(
    text: str = "Tài liệu tiếng Việt kiểm thử chuyển đổi Word sang PDF.",
) -> bytes:
    doc = docx.Document()
    doc.add_paragraph(text)
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def create_fake_soffice(
    tmp_path: Path,
    *,
    exit_code: int = 0,
    record_args_file: Path | None = None,
) -> str:
    """Creates an executable fake soffice command for testing docx-to-pdf."""
    script_py = tmp_path / "fake_soffice_impl.py"
    sample_pdf = make_digital_pdf_bytes("Fake LibreOffice PDF output: Tiếng Việt")
    record_path_literal = repr(str(record_args_file)) if record_args_file else "None"

    script_py.write_text(
        f"""
import pathlib, sys

args = sys.argv[1:]
record_file = {record_path_literal}
if record_file is not None:
    pathlib.Path(record_file).write_text("\\n".join(args), encoding="utf-8")

if {exit_code} != 0:
    sys.stderr.write("Simulated LibreOffice failure")
    sys.exit({exit_code})

outdir = None
input_path = None
for i, arg in enumerate(args):
    if arg == "--outdir" and i + 1 < len(args):
        outdir = pathlib.Path(args[i + 1])
    elif not arg.startswith("-"):
        input_path = pathlib.Path(arg)

if outdir is None or input_path is None:
    sys.exit(2)

out_pdf = outdir / (input_path.stem + ".pdf")
out_pdf.write_bytes({sample_pdf!r})
""",
        encoding="utf-8",
    )

    if os.name == "nt":
        wrapper = tmp_path / "fake_soffice.cmd"
        wrapper.write_text(
            f'@echo off\r\n"{sys.executable}" "{script_py}" %*\r\n',
            encoding="utf-8",
        )
    else:
        wrapper = tmp_path / "fake_soffice.sh"
        wrapper.write_text(
            f'#!/usr/bin/env sh\nexec "{sys.executable}" "{script_py}" "$@"\n',
            encoding="utf-8",
        )
        wrapper.chmod(wrapper.stat().st_mode | stat.S_IEXEC)

    return str(wrapper)


def test_health_requires_no_auth():
    client = TestClient(create_app(shared_secret=SECRET, allowed_origin="*"))
    resp = client.get("/health")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok"}


@pytest.mark.parametrize(
    "endpoint,filename,payload,mime",
    [
        (
            "/convert/pdf-to-docx",
            "a.pdf",
            make_digital_pdf_bytes(),
            "application/pdf",
        ),
        (
            "/convert/docx-to-pdf",
            "a.docx",
            make_docx_bytes(),
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        ),
    ],
)
def test_rejects_missing_invalid_expired_and_incomplete_jwt(
    endpoint: str,
    filename: str,
    payload: bytes,
    mime: str,
):
    client = TestClient(create_app(shared_secret=SECRET, allowed_origin="*"))

    # Missing header
    r_missing = client.post(endpoint, files={"file": (filename, payload, mime)})
    assert r_missing.status_code == 401
    assert r_missing.json()["detail"]["code"] == "UNAUTHORIZED"

    # Non-bearer scheme
    r_scheme = client.post(
        endpoint,
        headers={"Authorization": f"Basic {make_token()}"},
        files={"file": (filename, payload, mime)},
    )
    assert r_scheme.status_code == 401
    assert r_scheme.json()["detail"]["code"] == "UNAUTHORIZED"

    # Wrong secret
    r_wrong = client.post(
        endpoint,
        headers={"Authorization": f"Bearer {make_token(secret='wrong-secret-32-chars-minimum-00')}"},
        files={"file": (filename, payload, mime)},
    )
    assert r_wrong.status_code == 401
    assert r_wrong.json()["detail"]["code"] == "UNAUTHORIZED"

    # Expired token
    r_expired = client.post(
        endpoint,
        headers={"Authorization": f"Bearer {make_token(exp_offset=-10)}"},
        files={"file": (filename, payload, mime)},
    )
    assert r_expired.status_code == 401
    assert r_expired.json()["detail"]["code"] == "UNAUTHORIZED"

    # Missing exp claim
    r_no_exp = client.post(
        endpoint,
        headers={"Authorization": f"Bearer {make_token(include_exp=False)}"},
        files={"file": (filename, payload, mime)},
    )
    assert r_no_exp.status_code == 401
    assert r_no_exp.json()["detail"]["code"] == "UNAUTHORIZED"

    # Empty uid or email
    r_bad_claims = client.post(
        endpoint,
        headers={"Authorization": f"Bearer {make_token(uid='', email='minh@gmail.com')}"},
        files={"file": (filename, payload, mime)},
    )
    assert r_bad_claims.status_code == 401
    assert r_bad_claims.json()["detail"]["code"] == "UNAUTHORIZED"


def test_rejects_oversized_upload_and_cleans_temp_dir(monkeypatch, tmp_path):
    monkeypatch.setenv("CONVERTER_TMP_ROOT", str(tmp_path))
    client = TestClient(create_app(shared_secret=SECRET, allowed_origin="*"))
    headers = {"Authorization": f"Bearer {make_token()}"}

    oversized_pdf = b"%PDF-1.4\n" + b"0" * (MAX_BYTES + 10)
    resp_pdf = client.post(
        "/convert/pdf-to-docx",
        headers=headers,
        files={"file": ("big.pdf", oversized_pdf, "application/pdf")},
    )
    assert resp_pdf.status_code == 413
    assert resp_pdf.json()["detail"]["code"] == "FILE_TOO_LARGE"
    assert list(tmp_path.iterdir()) == []

    oversized_docx = b"PK\x03\x04" + b"0" * (MAX_BYTES + 10)
    resp_docx = client.post(
        "/convert/docx-to-pdf",
        headers=headers,
        files={
            "file": (
                "big.docx",
                oversized_docx,
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            )
        },
    )
    assert resp_docx.status_code == 413
    assert resp_docx.json()["detail"]["code"] == "FILE_TOO_LARGE"
    assert list(tmp_path.iterdir()) == []


def test_rejects_invalid_pdf_extension_and_magic_bytes(monkeypatch, tmp_path):
    monkeypatch.setenv("CONVERTER_TMP_ROOT", str(tmp_path))
    client = TestClient(create_app(shared_secret=SECRET, allowed_origin="*"))
    headers = {"Authorization": f"Bearer {make_token()}"}

    wrong_ext = client.post(
        "/convert/pdf-to-docx",
        headers=headers,
        files={"file": ("notes.txt", make_digital_pdf_bytes(), "text/plain")},
    )
    assert wrong_ext.status_code == 422
    assert wrong_ext.json()["detail"]["code"] == "INVALID_FILE"
    assert list(tmp_path.iterdir()) == []

    bad_magic = client.post(
        "/convert/pdf-to-docx",
        headers=headers,
        files={"file": ("fake.pdf", b"not-a-pdf-payload", "application/pdf")},
    )
    assert bad_magic.status_code == 422
    assert bad_magic.json()["detail"]["code"] == "INVALID_FILE"
    assert list(tmp_path.iterdir()) == []


def test_rejects_scanned_pdf_and_cleans_temp_dir(monkeypatch, tmp_path):
    monkeypatch.setenv("CONVERTER_TMP_ROOT", str(tmp_path))
    client = TestClient(create_app(shared_secret=SECRET, allowed_origin="*"))
    headers = {"Authorization": f"Bearer {make_token()}"}

    resp = client.post(
        "/convert/pdf-to-docx",
        headers=headers,
        files={"file": ("scan.pdf", make_scanned_pdf_bytes(), "application/pdf")},
    )
    assert resp.status_code == 422
    body = resp.json()
    assert body["detail"]["code"] == "SCANNED_PDF_UNSUPPORTED"
    assert "bôi đen chữ" in body["detail"]["message"]
    assert list(tmp_path.iterdir()) == []


def test_rejects_encrypted_pdf_and_cleans_temp_dir(monkeypatch, tmp_path):
    monkeypatch.setenv("CONVERTER_TMP_ROOT", str(tmp_path))
    client = TestClient(create_app(shared_secret=SECRET, allowed_origin="*"))
    headers = {"Authorization": f"Bearer {make_token()}"}

    resp = client.post(
        "/convert/pdf-to-docx",
        headers=headers,
        files={"file": ("locked.pdf", make_encrypted_pdf_bytes(), "application/pdf")},
    )
    assert resp.status_code == 422
    assert resp.json()["detail"]["code"] == "ENCRYPTED_PDF_UNSUPPORTED"
    assert list(tmp_path.iterdir()) == []


def test_converts_digital_vietnamese_pdf_to_docx_and_cleans_temp_dir(
    monkeypatch, tmp_path
):
    monkeypatch.setenv("CONVERTER_TMP_ROOT", str(tmp_path))
    client = TestClient(
        create_app(shared_secret=SECRET, allowed_origin="https://nook.example.com")
    )
    headers = {
        "Authorization": f"Bearer {make_token()}",
        "Origin": "https://nook.example.com",
    }

    resp = client.post(
        "/convert/pdf-to-docx",
        headers=headers,
        files={"file": ("Báo cáo tuần.pdf", make_digital_pdf_bytes(), "application/pdf")},
    )
    assert resp.status_code == 200
    assert (
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        in resp.headers["content-type"]
    )
    assert ".docx" in resp.headers.get("content-disposition", "")
    assert (
        resp.headers.get("access-control-allow-origin") == "https://nook.example.com"
    )
    assert (
        "content-disposition"
        in resp.headers.get("access-control-expose-headers", "").lower()
    )

    parsed = docx.Document(io.BytesIO(resp.content))
    full_text = "\n".join(p.text for p in parsed.paragraphs)
    assert "Báo cáo tuần" in full_text
    assert "tiếng Việt" in full_text
    assert list(tmp_path.iterdir()) == []


def test_docx_to_pdf_validation_conversion_and_cleanup(monkeypatch, tmp_path):
    tmp_root = tmp_path / "work"
    tmp_root.mkdir()
    monkeypatch.setenv("CONVERTER_TMP_ROOT", str(tmp_root))

    args_log = tmp_path / "soffice_args.txt"
    fake_soffice = create_fake_soffice(tmp_path, exit_code=0, record_args_file=args_log)

    client = TestClient(
        create_app(
            shared_secret=SECRET,
            allowed_origin="https://nook.example.com",
            soffice_cmd=fake_soffice,
        )
    )
    headers = {
        "Authorization": f"Bearer {make_token()}",
        "Origin": "https://nook.example.com",
    }

    bad_ext = client.post(
        "/convert/docx-to-pdf",
        headers=headers,
        files={"file": ("notword.pdf", make_docx_bytes(), "application/pdf")},
    )
    assert bad_ext.status_code == 422
    assert bad_ext.json()["detail"]["code"] == "INVALID_FILE"
    assert list(tmp_root.iterdir()) == []

    bad_bytes = client.post(
        "/convert/docx-to-pdf",
        headers=headers,
        files={
            "file": (
                "corrupt.docx",
                b"definitely-not-a-docx",
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            )
        },
    )
    assert bad_bytes.status_code == 422
    assert bad_bytes.json()["detail"]["code"] == "INVALID_FILE"
    assert list(tmp_root.iterdir()) == []

    ok = client.post(
        "/convert/docx-to-pdf",
        headers=headers,
        files={
            "file": (
                "Tài liệu mẫu.docx",
                make_docx_bytes(),
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            )
        },
    )
    assert ok.status_code == 200
    assert "application/pdf" in ok.headers["content-type"]
    assert ok.content.startswith(b"%PDF-")
    assert ".pdf" in ok.headers.get("content-disposition", "")
    assert (
        "content-disposition"
        in ok.headers.get("access-control-expose-headers", "").lower()
    )

    recorded_args = args_log.read_text(encoding="utf-8").splitlines()
    assert "--headless" in recorded_args
    assert any(arg.startswith("-env:UserInstallation=file://") for arg in recorded_args)
    assert list(tmp_root.iterdir()) == []


def test_docx_to_pdf_failure_returns_500_and_cleans_temp_dir(monkeypatch, tmp_path):
    tmp_root = tmp_path / "work"
    tmp_root.mkdir()
    monkeypatch.setenv("CONVERTER_TMP_ROOT", str(tmp_root))
    fake_soffice = create_fake_soffice(tmp_path, exit_code=1)

    client = TestClient(
        create_app(shared_secret=SECRET, allowed_origin="*", soffice_cmd=fake_soffice)
    )
    headers = {"Authorization": f"Bearer {make_token()}"}

    resp = client.post(
        "/convert/docx-to-pdf",
        headers=headers,
        files={
            "file": (
                "doc.docx",
                make_docx_bytes(),
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            )
        },
    )
    assert resp.status_code == 500
    assert resp.json()["detail"]["code"] == "CONVERSION_FAILED"
    assert list(tmp_root.iterdir()) == []


def test_concurrent_conversions_serialize_with_asyncio_lock(monkeypatch, tmp_path):
    monkeypatch.setenv("CONVERTER_TMP_ROOT", str(tmp_path))

    import app.convert as convert_mod

    active = 0
    max_active = 0
    original_pdf_to_docx = convert_mod._run_pdf_to_docx_sync

    def instrumented_pdf_to_docx(input_path: Path, output_path: Path) -> None:
        nonlocal active, max_active
        active += 1
        max_active = max(max_active, active)
        try:
            time.sleep(0.08)
            original_pdf_to_docx(input_path, output_path)
        finally:
            active -= 1

    monkeypatch.setattr(convert_mod, "_run_pdf_to_docx_sync", instrumented_pdf_to_docx)

    fastapi_app = create_app(shared_secret=SECRET, allowed_origin="*")
    headers = {"Authorization": f"Bearer {make_token()}"}
    pdf_bytes = make_digital_pdf_bytes()

    async def run_parallel():
        transport = httpx.ASGITransport(app=fastapi_app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            r1, r2 = await asyncio.gather(
                client.post(
                    "/convert/pdf-to-docx",
                    headers=headers,
                    files={"file": ("one.pdf", pdf_bytes, "application/pdf")},
                ),
                client.post(
                    "/convert/pdf-to-docx",
                    headers=headers,
                    files={"file": ("two.pdf", pdf_bytes, "application/pdf")},
                ),
            )
            return r1, r2

    r1, r2 = asyncio.run(run_parallel())
    assert r1.status_code == 200
    assert r2.status_code == 200
    assert max_active == 1
    assert list(tmp_path.iterdir()) == []


def test_exact_15mb_boundary_and_early_large_body_cors(monkeypatch, tmp_path):
    monkeypatch.setenv("CONVERTER_TMP_ROOT", str(tmp_path))
    monkeypatch.setenv("CONVERTER_SHARED_SECRET", SECRET)
    monkeypatch.setenv(
        "ALLOWED_ORIGIN", "https://one.example.com, https://two.example.com/"
    )

    client = TestClient(create_app())
    headers = {
        "Authorization": f"Bearer {make_token()}",
        "Origin": "https://two.example.com",
    }

    # Exact 15 MB valid digital PDF (padded with trailing PDF comment) passes size cap
    base_pdf = make_digital_pdf_bytes()
    exact_15mb_pdf = base_pdf + b"\n%" + b"x" * (MAX_BYTES - len(base_pdf) - 2)
    assert len(exact_15mb_pdf) == MAX_BYTES

    ok = client.post(
        "/convert/pdf-to-docx",
        headers=headers,
        files={"file": ("exact.pdf", exact_15mb_pdf, "application/pdf")},
    )
    assert ok.status_code == 200
    assert ok.headers.get("access-control-allow-origin") == "https://two.example.com"

    # 15 MB + 1 byte is rejected via streaming chunk check
    over_1_byte = exact_15mb_pdf + b"x"
    assert len(over_1_byte) == MAX_BYTES + 1
    too_big_1 = client.post(
        "/convert/pdf-to-docx",
        headers=headers,
        files={"file": ("over1.pdf", over_1_byte, "application/pdf")},
    )
    assert too_big_1.status_code == 413
    assert too_big_1.json()["detail"]["code"] == "FILE_TOO_LARGE"
    assert (
        too_big_1.headers.get("access-control-allow-origin")
        == "https://two.example.com"
    )

    # Very large body (> 16 MB) is rejected early with CORS headers preserved
    huge_payload = b"%PDF-1.4\n" + b"0" * (MAX_BYTES + 2 * 1024 * 1024)
    too_big_early = client.post(
        "/convert/pdf-to-docx",
        headers=headers,
        files={"file": ("huge.pdf", huge_payload, "application/pdf")},
    )
    assert too_big_early.status_code == 413
    assert too_big_early.json()["detail"]["code"] == "FILE_TOO_LARGE"
    assert (
        too_big_early.headers.get("access-control-allow-origin")
        == "https://two.example.com"
    )
    assert list(tmp_path.iterdir()) == []


def test_missing_file_and_multipage_scanned_vs_digital_pdf(monkeypatch, tmp_path):
    monkeypatch.setenv("CONVERTER_TMP_ROOT", str(tmp_path))
    client = TestClient(create_app(shared_secret=SECRET, allowed_origin="*"))
    headers = {"Authorization": f"Bearer {make_token()}"}

    missing = client.post("/convert/pdf-to-docx", headers=headers)
    assert missing.status_code == 422
    assert missing.json()["detail"]["code"] == "INVALID_FILE"

    # Multi-page scanned PDF with 4 + 4 = 8 non-whitespace chars (< 10) -> rejected
    scan_doc = pymupdf.open()
    p1 = scan_doc.new_page()
    p1.insert_text((72, 72), "1234")
    p2 = scan_doc.new_page()
    p2.insert_text((72, 72), "5678")
    scan_bytes = scan_doc.tobytes()
    scan_doc.close()

    r_scan = client.post(
        "/convert/pdf-to-docx",
        headers=headers,
        files={"file": ("multi-scan.pdf", scan_bytes, "application/pdf")},
    )
    assert r_scan.status_code == 422
    assert r_scan.json()["detail"]["code"] == "SCANNED_PDF_UNSUPPORTED"

    # Multi-page digital PDF with 6 + 6 = 12 non-whitespace chars (>= 10) -> accepted
    dig_doc = pymupdf.open()
    dp1 = dig_doc.new_page()
    dp1.insert_text((72, 72), "abcdef")
    dp2 = dig_doc.new_page()
    dp2.insert_text((72, 72), "ghijkl")
    dig_bytes = dig_doc.tobytes()
    dig_doc.close()

    r_dig = client.post(
        "/convert/pdf-to-docx",
        headers=headers,
        files={"file": ("multi-digital.pdf", dig_bytes, "application/pdf")},
    )
    assert r_dig.status_code == 200
    assert list(tmp_path.iterdir()) == []


def test_unauthenticated_upload_rejects_401_before_multipart_parsing(monkeypatch):
    from starlette.requests import Request as StarletteRequest

    form_calls = 0
    original_form = StarletteRequest.form

    async def spy_form(self, *args, **kwargs):
        nonlocal form_calls
        form_calls += 1
        return await original_form(self, *args, **kwargs)

    monkeypatch.setattr(StarletteRequest, "form", spy_form)

    fastapi_app = create_app(
        shared_secret=SECRET, allowed_origin="https://nook.example.com"
    )
    client = TestClient(fastapi_app)

    # Unauthenticated malformed multipart body
    malformed_resp = client.post(
        "/convert/pdf-to-docx",
        headers={
            "Origin": "https://nook.example.com",
            "Content-Type": "multipart/form-data; boundary=broken",
        },
        content=b"--broken-no-headers-garbage",
    )
    assert malformed_resp.status_code == 401
    assert malformed_resp.json()["detail"]["code"] == "UNAUTHORIZED"
    assert (
        malformed_resp.headers.get("access-control-allow-origin")
        == "https://nook.example.com"
    )
    assert form_calls == 0

    # Unauthenticated oversized upload (> 16 MB Content-Length)
    oversized_body = b"x" * (MAX_BYTES + 2 * 1024 * 1024)
    oversized_resp = client.post(
        "/convert/pdf-to-docx",
        headers={
            "Origin": "https://nook.example.com",
            "Content-Type": "multipart/form-data; boundary=abc",
        },
        content=oversized_body,
    )
    assert oversized_resp.status_code == 401
    assert oversized_resp.json()["detail"]["code"] == "UNAUTHORIZED"
    assert (
        oversized_resp.headers.get("access-control-allow-origin")
        == "https://nook.example.com"
    )
    assert form_calls == 0

    # Unauthenticated chunked upload (no Content-Length) never reads body or parses form
    chunks_yielded = 0

    async def unauth_chunk_stream():
        nonlocal chunks_yielded
        for _ in range(40):
            chunks_yielded += 1
            yield b"a" * (512 * 1024)

    async def run_chunked():
        transport = httpx.ASGITransport(app=fastapi_app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as ac:
            return await ac.post(
                "/convert/pdf-to-docx",
                headers={
                    "Origin": "https://nook.example.com",
                    "Content-Type": "multipart/form-data; boundary=abc",
                },
                content=unauth_chunk_stream(),
            )

    chunked_resp = asyncio.run(run_chunked())
    assert chunked_resp.status_code == 401
    assert chunked_resp.json()["detail"]["code"] == "UNAUTHORIZED"
    assert form_calls == 0
    assert chunks_yielded == 0


def test_chunked_upload_without_content_length_returns_413_with_cors(
    monkeypatch, tmp_path
):
    monkeypatch.setenv("CONVERTER_TMP_ROOT", str(tmp_path))
    fastapi_app = create_app(
        shared_secret=SECRET, allowed_origin="https://nook.example.com"
    )

    boundary = "nookchunkboundary123"
    chunks_yielded = 0

    async def oversized_chunked_multipart():
        nonlocal chunks_yielded
        yield (
            f"--{boundary}\r\n"
            'Content-Disposition: form-data; name="file"; filename="stream.pdf"\r\n'
            "Content-Type: application/pdf\r\n\r\n"
            "%PDF-1.4\n"
        ).encode("utf-8")
        chunk = b"0" * (1024 * 1024)  # 1 MB per chunk
        for _ in range(32):  # Would be 32 MB if not aborted around 16 MB
            chunks_yielded += 1
            yield chunk
        yield f"\r\n--{boundary}--\r\n".encode("utf-8")

    async def run_request():
        transport = httpx.ASGITransport(app=fastapi_app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as ac:
            return await ac.post(
                "/convert/pdf-to-docx",
                headers={
                    "Authorization": f"Bearer {make_token()}",
                    "Origin": "https://nook.example.com",
                    "Content-Type": f"multipart/form-data; boundary={boundary}",
                },
                content=oversized_chunked_multipart(),
            )

    resp = asyncio.run(run_request())
    assert resp.status_code == 413
    assert resp.json()["detail"]["code"] == "FILE_TOO_LARGE"
    assert (
        resp.headers.get("access-control-allow-origin") == "https://nook.example.com"
    )
    assert chunks_yielded < 20
    assert list(tmp_path.iterdir()) == []


def test_malformed_multipart_and_fallback_errors_preserve_json_and_cors(monkeypatch):
    fastapi_app = create_app(
        shared_secret=SECRET, allowed_origin="https://nook.example.com"
    )
    client = TestClient(fastapi_app)
    headers = {
        "Authorization": f"Bearer {make_token()}",
        "Origin": "https://nook.example.com",
    }

    # Malformed multipart body triggers Starlette HTTPException(400), normalized with CORS
    malformed = client.post(
        "/convert/pdf-to-docx",
        headers={
            **headers,
            "Content-Type": "multipart/form-data; boundary=missing-boundary-content",
        },
        content=b"not-valid-multipart-bytes",
    )
    assert malformed.status_code == 400
    malformed_body = malformed.json()
    assert malformed_body["detail"]["code"] == "INVALID_FILE"
    assert isinstance(malformed_body["detail"]["message"], str)
    assert malformed_body["detail"]["message"]
    assert (
        malformed.headers.get("access-control-allow-origin")
        == "https://nook.example.com"
    )

    # Form field named "file" that is a plain string instead of UploadFile -> 422 INVALID_FILE
    non_file = client.post(
        "/convert/pdf-to-docx",
        headers=headers,
        data={"file": "not-an-upload-file"},
    )
    assert non_file.status_code == 422
    assert non_file.json()["detail"]["code"] == "INVALID_FILE"
    assert (
        non_file.headers.get("access-control-allow-origin")
        == "https://nook.example.com"
    )

    # HTTP 405 Method Not Allowed normalized to { detail: { code, message } } with CORS
    method_not_allowed = client.get(
        "/convert/pdf-to-docx",
        headers={"Origin": "https://nook.example.com"},
    )
    assert method_not_allowed.status_code == 405
    assert method_not_allowed.json()["detail"]["code"] == "INVALID_FILE"
    assert (
        method_not_allowed.headers.get("access-control-allow-origin")
        == "https://nook.example.com"
    )

    # Unexpected Exception inside endpoint caught inside CORS-wrapped middleware -> 500 + CORS
    import app.main as main_mod

    async def boom_convert(_upload):
        raise RuntimeError("Unexpected internal crash")

    monkeypatch.setattr(main_mod, "convert_pdf_to_docx", boom_convert)
    boom_resp = client.post(
        "/convert/pdf-to-docx",
        headers=headers,
        files={"file": ("a.pdf", make_digital_pdf_bytes(), "application/pdf")},
    )
    assert boom_resp.status_code == 500
    assert boom_resp.json()["detail"]["code"] == "CONVERSION_FAILED"
    assert (
        boom_resp.headers.get("access-control-allow-origin")
        == "https://nook.example.com"
    )


def test_docx_to_pdf_rejects_oversized_uncompressed_zip_before_parsing(
    monkeypatch, tmp_path
):
    tmp_root = tmp_path / "work"
    tmp_root.mkdir()
    monkeypatch.setenv("CONVERTER_TMP_ROOT", str(tmp_root))

    import app.convert as convert_mod

    xml_parse_called = False

    def spy_et_parse(*_args, **_kwargs):
        nonlocal xml_parse_called
        xml_parse_called = True
        raise AssertionError("ET.parse must not be called for oversized zip")

    monkeypatch.setattr(convert_mod.ET, "parse", spy_et_parse)

    # Create a tiny compressed .docx archive whose uncompressed entry exceeds 64 MB
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", "<Types/>")
        zf.writestr("word/document.xml", "<w:document/>")
        zf.writestr("word/media/huge.bin", b"\x00" * (65 * 1024 * 1024))
    bomb_bytes = buf.getvalue()
    assert len(bomb_bytes) < 512 * 1024

    fake_soffice = create_fake_soffice(tmp_path, exit_code=0)
    client = TestClient(
        create_app(shared_secret=SECRET, allowed_origin="*", soffice_cmd=fake_soffice)
    )
    headers = {"Authorization": f"Bearer {make_token()}"}

    resp = client.post(
        "/convert/docx-to-pdf",
        headers=headers,
        files={
            "file": (
                "bomb.docx",
                bomb_bytes,
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            )
        },
    )
    assert resp.status_code == 422
    assert resp.json()["detail"]["code"] == "INVALID_FILE"
    assert xml_parse_called is False
    assert list(tmp_root.iterdir()) == []


def test_docx_to_pdf_timeout_kills_process_and_cleans_temp_dir(monkeypatch, tmp_path):
    tmp_root = tmp_path / "work"
    tmp_root.mkdir()
    monkeypatch.setenv("CONVERTER_TMP_ROOT", str(tmp_root))

    import app.convert as convert_mod

    monkeypatch.setattr(convert_mod, "LIBREOFFICE_TIMEOUT_SECONDS", 0.2)

    sleep_script = tmp_path / "slow_soffice.py"
    sleep_script.write_text("import time\ntime.sleep(10)\n", encoding="utf-8")

    if os.name == "nt":
        wrapper = tmp_path / "slow_soffice.cmd"
        wrapper.write_text(
            f'@echo off\r\n"{sys.executable}" "{sleep_script}" %*\r\n',
            encoding="utf-8",
        )
    else:
        wrapper = tmp_path / "slow_soffice.sh"
        wrapper.write_text(
            f'#!/usr/bin/env sh\nexec "{sys.executable}" "{sleep_script}" "$@"\n',
            encoding="utf-8",
        )
        wrapper.chmod(wrapper.stat().st_mode | stat.S_IEXEC)

    client = TestClient(
        create_app(shared_secret=SECRET, allowed_origin="*", soffice_cmd=str(wrapper))
    )
    headers = {"Authorization": f"Bearer {make_token()}"}

    resp = client.post(
        "/convert/docx-to-pdf",
        headers=headers,
        files={
            "file": (
                "slow.docx",
                make_docx_bytes(),
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            )
        },
    )
    assert resp.status_code == 504
    assert resp.json()["detail"]["code"] == "CONVERSION_TIMEOUT"
    assert list(tmp_root.iterdir()) == []


def test_pdf_to_docx_timeout_kills_subprocess_releases_lock_and_cleans_temp_dir(
    monkeypatch, tmp_path
):
    tmp_root = tmp_path / "work"
    tmp_root.mkdir()
    monkeypatch.setenv("CONVERTER_TMP_ROOT", str(tmp_root))

    import app.convert as convert_mod

    monkeypatch.setattr(convert_mod, "PDF2DOCX_TIMEOUT_SECONDS", 0.15)

    real_run = convert_mod._run_subprocess_with_timeout

    def slow_subprocess(_cmd, *, timeout_seconds, env, cwd=None):
        return real_run(
            [sys.executable, "-c", "import time; time.sleep(10)"],
            timeout_seconds=timeout_seconds,
            env=env,
            cwd=cwd,
        )

    monkeypatch.setattr(convert_mod, "_run_subprocess_with_timeout", slow_subprocess)

    client = TestClient(create_app(shared_secret=SECRET, allowed_origin="*"))
    headers = {"Authorization": f"Bearer {make_token()}"}

    resp = client.post(
        "/convert/pdf-to-docx",
        headers=headers,
        files={"file": ("slow.pdf", make_digital_pdf_bytes(), "application/pdf")},
    )
    assert resp.status_code == 504
    assert resp.json()["detail"]["code"] == "CONVERSION_TIMEOUT"
    assert list(tmp_root.iterdir()) == []
    assert not convert_mod.CONVERSION_LOCK.locked()


def test_busy_lock_returns_503_fast_instead_of_hanging(monkeypatch, tmp_path):
    monkeypatch.setenv("CONVERTER_TMP_ROOT", str(tmp_path))

    import app.convert as convert_mod

    monkeypatch.setattr(convert_mod, "LOCK_WAIT_TIMEOUT_SECONDS", 0.08)

    original_pdf_to_docx = convert_mod._run_pdf_to_docx_sync

    def slow_job(input_path: Path, output_path: Path) -> None:
        time.sleep(0.35)
        original_pdf_to_docx(input_path, output_path)

    monkeypatch.setattr(convert_mod, "_run_pdf_to_docx_sync", slow_job)

    fastapi_app = create_app(
        shared_secret=SECRET, allowed_origin="https://nook.example.com"
    )
    headers = {
        "Authorization": f"Bearer {make_token()}",
        "Origin": "https://nook.example.com",
    }
    pdf_bytes = make_digital_pdf_bytes()

    async def run_two():
        transport = httpx.ASGITransport(app=fastapi_app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as ac:
            r1, r2 = await asyncio.gather(
                ac.post(
                    "/convert/pdf-to-docx",
                    headers=headers,
                    files={"file": ("first.pdf", pdf_bytes, "application/pdf")},
                ),
                ac.post(
                    "/convert/pdf-to-docx",
                    headers=headers,
                    files={"file": ("second.pdf", pdf_bytes, "application/pdf")},
                ),
            )
            return r1, r2

    r1, r2 = asyncio.run(run_two())
    statuses = sorted([r1.status_code, r2.status_code])
    assert statuses == [200, 503]
    busy_resp = r1 if r1.status_code == 503 else r2
    assert busy_resp.json()["detail"]["code"] == "CONVERTER_BUSY"
    assert (
        busy_resp.headers.get("access-control-allow-origin")
        == "https://nook.example.com"
    )
    assert list(tmp_path.iterdir()) == []


def test_docx_to_pdf_copies_prewarmed_profile_template(monkeypatch, tmp_path):
    tmp_root = tmp_path / "work"
    tmp_root.mkdir()
    template_dir = tmp_path / "lo_template"
    (template_dir / "user").mkdir(parents=True)
    (template_dir / "user" / "marker.txt").write_text("warm", encoding="utf-8")

    monkeypatch.setenv("CONVERTER_TMP_ROOT", str(tmp_root))
    monkeypatch.setenv("LIBREOFFICE_PROFILE_TEMPLATE", str(template_dir))

    seen_marker = tmp_path / "seen.txt"
    script_py = tmp_path / "check_profile_soffice.py"
    sample_pdf = make_digital_pdf_bytes("Warm profile ok")
    script_py.write_text(
        f"""
import pathlib, sys
from urllib.parse import urlparse
from urllib.request import url2pathname

args = sys.argv[1:]
outdir = None
input_path = None
profile_dir = None
for i, arg in enumerate(args):
    if arg == "--outdir" and i + 1 < len(args):
        outdir = pathlib.Path(args[i + 1])
    elif arg.startswith("-env:UserInstallation="):
        uri = arg.split("=", 1)[1]
        profile_dir = pathlib.Path(url2pathname(urlparse(uri).path))
    elif not arg.startswith("-"):
        input_path = pathlib.Path(arg)

if profile_dir and (profile_dir / "user" / "marker.txt").is_file():
    pathlib.Path({str(seen_marker)!r}).write_text("YES", encoding="utf-8")

(outdir / (input_path.stem + ".pdf")).write_bytes({sample_pdf!r})
""",
        encoding="utf-8",
    )
    if os.name == "nt":
        wrapper = tmp_path / "check_soffice.cmd"
        wrapper.write_text(
            f'@echo off\r\n"{sys.executable}" "{script_py}" %*\r\n', encoding="utf-8"
        )
    else:
        wrapper = tmp_path / "check_soffice.sh"
        wrapper.write_text(
            f'#!/usr/bin/env sh\nexec "{sys.executable}" "{script_py}" "$@"\n',
            encoding="utf-8",
        )
        wrapper.chmod(wrapper.stat().st_mode | stat.S_IEXEC)

    client = TestClient(
        create_app(shared_secret=SECRET, allowed_origin="*", soffice_cmd=str(wrapper))
    )
    resp = client.post(
        "/convert/docx-to-pdf",
        headers={"Authorization": f"Bearer {make_token()}"},
        files={
            "file": (
                "warm.docx",
                make_docx_bytes(),
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            )
        },
    )
    assert resp.status_code == 200
    assert seen_marker.read_text(encoding="utf-8") == "YES"
    assert list(tmp_root.iterdir()) == []
