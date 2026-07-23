"""Document API: list (shared library), upload (multipart), stream (Range->206), bulk zip."""
import io
import uuid
import zipfile
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Form, HTTPException, Request, Response, UploadFile
from pydantic import BaseModel

from . import config, db, storage
from .auth import require_user
from .ranges import parse_range, range_response

router = APIRouter()


def _row_to_dict(row):
    return {
        "id": row["id"],
        "display_name": row["display_name"],
        "format": row["format"],
        "size": row["size"],
        "uploaded_by": row["uploaded_by"],
        "uploaded_on": row["uploaded_on"],
    }


@router.get("/documents")
def list_documents(user: str = Depends(require_user)):
    # Shared library: every authenticated user sees every row. uploaded_by is display metadata.
    conn = db.connect()
    try:
        return [_row_to_dict(r) for r in db.list_documents(conn)]
    finally:
        conn.close()


@router.post("/documents", status_code=201)
async def create_document(
    request: Request,
    file: UploadFile,
    display_name: str | None = Form(default=None),
    user: str = Depends(require_user),
):
    cl = request.headers.get("content-length")
    content_length = int(cl) if cl and cl.isdigit() else None

    stored_name, size, fmt, _head = storage.store_upload(file, content_length)

    # display_name defaults to the client filename; the client name is otherwise never a path.
    name = (display_name or file.filename or "untitled").strip() or "untitled"

    doc = {
        "id": uuid.uuid4().hex,
        "display_name": name,
        "format": fmt,
        "stored_name": stored_name,
        "size": size,
        "uploaded_by": user,
        "uploaded_on": datetime.now(timezone.utc).isoformat(),
    }
    conn = db.connect()
    try:
        db.insert_document(conn, doc)
        db.insert_version(conn, {
            "document_id": doc["id"], "version_no": 1, "stored_name": stored_name,
            "size": size, "format": fmt, "action": "uploaded",
            "created_by": user, "created_on": doc["uploaded_on"],
        })
    finally:
        conn.close()
    return _row_to_dict({**doc})


@router.put("/documents/{doc_id}")
async def replace_document(
    doc_id: str,
    request: Request,
    file: UploadFile,
    user: str = Depends(require_user),
):
    # Update a document IN PLACE (same id + display_name) and snapshot the new bytes as a
    # version. The previous version's file is intentionally kept (audit trail — never deleted).
    conn = db.connect()
    try:
        row = db.get_document(conn, doc_id)
        if row is None:
            raise HTTPException(status_code=404, detail="Not found")
        display_name = row["display_name"]
        cl = request.headers.get("content-length")
        content_length = int(cl) if cl and cl.isdigit() else None
        stored_name, size, fmt, _head = storage.store_upload(file, content_length)
        uploaded_on = datetime.now(timezone.utc).isoformat()
        db.update_document(conn, doc_id, stored_name, size, fmt, user, uploaded_on)
        db.insert_version(conn, {
            "document_id": doc_id, "version_no": db.next_version_no(conn, doc_id),
            "stored_name": stored_name, "size": size, "format": fmt,
            "action": "edited", "created_by": user, "created_on": uploaded_on,
        })
    finally:
        conn.close()
    return _row_to_dict({
        "id": doc_id, "display_name": display_name, "format": fmt,
        "size": size, "uploaded_by": user, "uploaded_on": uploaded_on,
    })


@router.get("/documents/{doc_id}/versions")
def list_document_versions(doc_id: str, user: str = Depends(require_user)):
    conn = db.connect()
    try:
        if db.get_document(conn, doc_id) is None:
            raise HTTPException(status_code=404, detail="Not found")
        rows = db.list_versions(conn, doc_id)
    finally:
        conn.close()
    out = [dict(r) for r in rows]  # DESC by version_no → first is current
    for i, v in enumerate(out):
        v["current"] = i == 0
    return out


@router.get("/documents/{doc_id}/versions/{version_no}")
def download_version(doc_id: str, version_no: int, user: str = Depends(require_user)):
    conn = db.connect()
    try:
        row = db.get_document(conn, doc_id)
        ver = db.get_version(conn, doc_id, version_no)
    finally:
        conn.close()
    if row is None or ver is None:
        raise HTTPException(status_code=404, detail="Not found")
    path = config.UPLOADS_DIR / ver["stored_name"]
    if not path.is_file():
        raise HTTPException(status_code=404, detail="File missing")
    body = path.read_bytes()
    ct = storage.content_type_for(ver["format"]) if storage.is_inline(ver["format"]) else "application/octet-stream"
    return Response(
        content=body,
        media_type=ct,
        headers={
            "Content-Disposition": storage.safe_content_disposition(_version_filename(row["display_name"], version_no), inline=False),
            "Content-Length": str(len(body)),
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.post("/documents/{doc_id}/restore/{version_no}")
def restore_version(doc_id: str, version_no: int, user: str = Depends(require_user)):
    conn = db.connect()
    try:
        row = db.get_document(conn, doc_id)
        ver = db.get_version(conn, doc_id, version_no)
        if row is None or ver is None:
            raise HTTPException(status_code=404, detail="Not found")
        src = config.UPLOADS_DIR / ver["stored_name"]
        if not src.is_file():
            raise HTTPException(status_code=404, detail="File missing")
        # Copy the target version's bytes to a fresh file → becomes the new current version.
        new_stored = uuid.uuid4().hex
        dest = config.UPLOADS_DIR / new_stored
        dest.write_bytes(src.read_bytes())
        size = dest.stat().st_size
        fmt = ver["format"]
        created_on = datetime.now(timezone.utc).isoformat()
        db.update_document(conn, doc_id, new_stored, size, fmt, user, created_on)
        db.insert_version(conn, {
            "document_id": doc_id, "version_no": db.next_version_no(conn, doc_id),
            "stored_name": new_stored, "size": size, "format": fmt,
            "action": "restored", "created_by": user, "created_on": created_on,
        })
        display_name = row["display_name"]
    finally:
        conn.close()
    return _row_to_dict({
        "id": doc_id, "display_name": display_name, "format": fmt,
        "size": size, "uploaded_by": user, "uploaded_on": created_on,
    })


def _version_filename(name: str, n: int) -> str:
    dot = name.rfind(".")
    return f"{name[:dot]} (v{n}){name[dot:]}" if dot > 0 else f"{name} (v{n})"


@router.get("/documents/{doc_id}")
def get_document(doc_id: str, request: Request, user: str = Depends(require_user)):
    conn = db.connect()
    try:
        row = db.get_document(conn, doc_id)
    finally:
        conn.close()
    if row is None:
        raise HTTPException(status_code=404, detail="Not found")

    path = config.UPLOADS_DIR / row["stored_name"]
    if not path.is_file():
        raise HTTPException(status_code=404, detail="File missing")

    body = path.read_bytes()  # ponytail: read whole file; 50MB cap makes this fine.
    size = len(body)

    fmt = row["format"]
    inline = storage.is_inline(fmt)
    # Content-Type from the STORED format, never echoing the client. Unrenderable -> octet-stream.
    content_type = storage.content_type_for(fmt) if inline else "application/octet-stream"

    extra = {
        "Content-Disposition": storage.safe_content_disposition(row["display_name"], inline),
    }
    parsed = parse_range(request.headers.get("range"), size)
    return range_response(body, size, parsed, content_type, extra_headers=extra)


class DownloadZipRequest(BaseModel):
    ids: list[str]


@router.post("/documents/download-zip")
def download_zip(body: DownloadZipRequest, user: str = Depends(require_user)):
    # Bulk download: zip the requested docs in memory. ponytail: BytesIO is fine under the
    # 50MB/file cap; stream to a temp file if archives ever get large.
    conn = db.connect()
    try:
        rows = [db.get_document(conn, doc_id) for doc_id in body.ids]
    finally:
        conn.close()

    buf = io.BytesIO()
    seen: dict[str, int] = {}
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for row in rows:
            if row is None:
                continue  # skip unknown ids rather than fail the whole archive
            path = config.UPLOADS_DIR / row["stored_name"]
            if not path.is_file():
                continue
            name = _dedupe_name(row["display_name"], seen)
            zf.write(path, arcname=name)

    data = buf.getvalue()
    return Response(
        content=data,
        media_type="application/zip",
        headers={
            "Content-Disposition": storage.safe_content_disposition("documents.zip", inline=False),
            "Content-Length": str(len(data)),
            "X-Content-Type-Options": "nosniff",
        },
    )


def _dedupe_name(name: str, seen: dict[str, int]) -> str:
    """Suffix " (n)" on collisions so two docs with the same display_name don't overwrite."""
    if name not in seen:
        seen[name] = 0
        return name
    seen[name] += 1
    dot = name.rfind(".")
    if dot > 0:
        return f"{name[:dot]} ({seen[name]}){name[dot:]}"
    return f"{name} ({seen[name]})"
