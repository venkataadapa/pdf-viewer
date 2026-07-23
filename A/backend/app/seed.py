"""Idempotent seed: users demo/alice + sample documents from SAMPLES_DIR. Name-keyed (no dupes)."""
import logging
import secrets
import shutil
import uuid
from datetime import datetime, timedelta, timezone

from . import config, db, storage
from .auth import hash_password

log = logging.getLogger("app.seed")

_USERS = [("demo", "demo123"), ("alice", "alice123")]

# Curated (uploaded_by, uploaded_on) for known sample names; any OTHER file found
# in SAMPLES_DIR is seeded too, with rotating defaults. This makes the seed pick up
# whatever the user drops in (big.pdf, annotated.pdf, or arbitrary sample PDFs/images).
_CURATED = {
    "simple.pdf":    ("demo",  "2025-01-15T09:30:00+00:00"),
    "sample.png":    ("alice", "2025-02-03T14:12:00+00:00"),
    "report.docx":   ("demo",  "2025-02-20T11:05:00+00:00"),
    "big.pdf":       ("alice", "2025-03-01T08:00:00+00:00"),
    "annotated.pdf": ("demo",  "2025-03-10T16:45:00+00:00"),
}
_DEFAULT_BASE = datetime(2025, 4, 1, 9, 0, tzinfo=timezone.utc)


def _meta_for(filename: str, index: int) -> tuple[str, str]:
    """Curated metadata if known, else rotating uploader + a deterministic date."""
    if filename in _CURATED:
        return _CURATED[filename]
    uploaded_by = "demo" if index % 2 == 0 else "alice"
    uploaded_on = (_DEFAULT_BASE + timedelta(days=index)).isoformat()
    return uploaded_by, uploaded_on


def _seed_users(conn) -> None:
    for username, password in _USERS:
        if db.get_user(conn, username) is not None:
            continue  # idempotent: skip existing
        salt = secrets.token_bytes(16)
        db.create_user(conn, username, hash_password(password, salt), salt)


def _seed_documents(conn) -> None:
    if not config.SAMPLES_DIR.is_dir():
        log.warning(
            "SAMPLES_DIR %s not found — skipping document seed. "
            "Users still seeded; upload files via the API.",
            config.SAMPLES_DIR,
        )
        return

    # Seed EVERY regular file present (sorted for deterministic order), not a fixed
    # allowlist — picks up whatever the user drops into public/samples.
    files = sorted(
        p for p in config.SAMPLES_DIR.iterdir()
        if p.is_file() and not p.name.startswith(".")
    )
    for index, src in enumerate(files):
        filename = src.name
        if db.get_document_by_name(conn, filename) is not None:
            continue  # idempotent by name
        uploaded_by, uploaded_on = _meta_for(filename, index)

        stored_name = uuid.uuid4().hex
        dest = config.UPLOADS_DIR / stored_name
        shutil.copyfile(src, dest)
        head = dest.read_bytes()[:16]
        doc_id = uuid.uuid4().hex
        fmt = storage.sniff_format(head, filename)
        size = dest.stat().st_size
        db.insert_document(conn, {
            "id": doc_id,
            "display_name": filename,
            "format": fmt,
            "stored_name": stored_name,
            "size": size,
            "uploaded_by": uploaded_by,
            "uploaded_on": uploaded_on,
        })
        db.insert_version(conn, {
            "document_id": doc_id, "version_no": 1, "stored_name": stored_name,
            "size": size, "format": fmt, "action": "uploaded",
            "created_by": uploaded_by, "created_on": uploaded_on,
        })


def run_seed() -> None:
    conn = db.connect()
    try:
        _seed_users(conn)
        _seed_documents(conn)
    finally:
        conn.close()
