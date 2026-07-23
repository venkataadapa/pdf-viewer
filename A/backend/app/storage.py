"""Disk storage: uuid-named files, containment assert, streamed size cap, format sniff.

Client filename is NEVER used as a path — it lives only in the display_name DB column.
"""
import os
import uuid
from pathlib import Path
from urllib.parse import quote

from fastapi import HTTPException, UploadFile

from . import config

_CHUNK = 1 << 16  # 64 KiB


def sniff_format(head: bytes, display_name: str) -> str:
    """Content sniff by magic bytes; fall back to extension. Returns pdf|png|jpg|other."""
    if head[:5] == b"%PDF-":
        return "pdf"
    if head[:8] == b"\x89PNG\r\n\x1a\n":
        return "png"
    if head[:3] == b"\xff\xd8\xff":
        return "jpg"
    ext = Path(display_name).suffix.lower()
    if ext == ".pdf":
        return "pdf"
    if ext == ".png":
        return "png"
    if ext in (".jpg", ".jpeg"):
        return "jpg"
    return "other"


def content_type_for(fmt: str) -> str:
    return {
        "pdf": "application/pdf",
        "png": "image/png",
        "jpg": "image/jpeg",
    }.get(fmt, "application/octet-stream")


def is_inline(fmt: str) -> bool:
    return fmt in ("pdf", "png", "jpg")


def safe_content_disposition(display_name: str, inline: bool) -> str:
    """RFC 5987 disposition. Strip CR/LF/" from the ASCII fallback; pct-encode filename*.

    Neutralizes header injection (CRLF) and quote-breakout (") in untrusted filenames.
    """
    disp = "inline" if inline else "attachment"
    ascii_fallback = "".join(
        c for c in display_name if c not in '\r\n"' and 32 <= ord(c) < 127
    ) or "download"
    encoded = quote(display_name.replace("\r", "").replace("\n", ""), safe="")
    return f'{disp}; filename="{ascii_fallback}"; filename*=UTF-8\'\'{encoded}'


def store_upload(upload: UploadFile, content_length: int | None):
    """Stream to DATA_DIR/uploads/<uuid> with a size cap. Returns (stored_name, size, fmt, head).

    - Content-Length > cap        -> 413 (early reject)
    - cumulative bytes > cap      -> abort + delete partial -> 413
    - 0 bytes                     -> 400
    """
    if content_length is not None and content_length > config.MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="File too large")

    config.UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    stored_name = uuid.uuid4().hex
    dest = config.UPLOADS_DIR / stored_name

    # Containment: the generated path MUST resolve inside uploads. Belt-and-braces vs any path trick.
    uploads_real = os.path.realpath(config.UPLOADS_DIR)
    dest_real = os.path.realpath(dest)
    assert dest_real == os.path.join(uploads_real, stored_name), "storage path escaped uploads dir"

    size = 0
    head = b""
    try:
        with open(dest, "wb") as f:
            while True:
                chunk = upload.file.read(_CHUNK)
                if not chunk:
                    break
                if len(head) < 16:
                    head += chunk[: 16 - len(head)]
                size += len(chunk)
                if size > config.MAX_UPLOAD_BYTES:
                    f.close()
                    dest.unlink(missing_ok=True)
                    raise HTTPException(status_code=413, detail="File too large")
                f.write(chunk)
    except HTTPException:
        raise
    except Exception:
        dest.unlink(missing_ok=True)
        raise

    if size == 0:
        dest.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail="Empty file")

    fmt = sniff_format(head, upload.filename or "")
    return stored_name, size, fmt, head
