"""Per-request sqlite3 connection + parameterized CRUD. No ORM (ponytail: stdlib does it)."""
import sqlite3

from . import config

_SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT UNIQUE NOT NULL,
    pw_hash       BLOB NOT NULL,
    salt          BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS documents (
    id            TEXT PRIMARY KEY,
    display_name  TEXT NOT NULL,
    format        TEXT NOT NULL,
    stored_name   TEXT NOT NULL,
    size          INTEGER NOT NULL,
    uploaded_by   TEXT NOT NULL,
    uploaded_on   TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS document_versions (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    document_id   TEXT NOT NULL,
    version_no    INTEGER NOT NULL,
    stored_name   TEXT NOT NULL,          -- snapshot of the bytes for this version (kept, never deleted)
    size          INTEGER NOT NULL,
    format        TEXT NOT NULL,
    action        TEXT NOT NULL,          -- 'uploaded' | 'edited' | 'restored'
    created_by    TEXT NOT NULL,
    created_on    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_versions_doc ON document_versions(document_id, version_no);
"""


def init_db() -> None:
    config.DATA_DIR.mkdir(parents=True, exist_ok=True)
    config.UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    conn = connect()
    try:
        conn.executescript(_SCHEMA)
        conn.commit()
    finally:
        conn.close()


def connect() -> sqlite3.Connection:
    conn = sqlite3.connect(config.DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA busy_timeout=5000")
    return conn


# --- users ---

def get_user(conn: sqlite3.Connection, username: str):
    return conn.execute(
        "SELECT id, username, pw_hash, salt FROM users WHERE username = ?", (username,)
    ).fetchone()


def create_user(conn: sqlite3.Connection, username: str, pw_hash: bytes, salt: bytes) -> None:
    conn.execute(
        "INSERT INTO users (username, pw_hash, salt) VALUES (?, ?, ?)",
        (username, pw_hash, salt),
    )
    conn.commit()


# --- documents ---

def list_documents(conn: sqlite3.Connection):
    return conn.execute(
        "SELECT id, display_name, format, stored_name, size, uploaded_by, uploaded_on "
        "FROM documents ORDER BY uploaded_on DESC, display_name ASC"
    ).fetchall()


def get_document(conn: sqlite3.Connection, doc_id: str):
    return conn.execute(
        "SELECT id, display_name, format, stored_name, size, uploaded_by, uploaded_on "
        "FROM documents WHERE id = ?",
        (doc_id,),
    ).fetchone()


def get_document_by_name(conn: sqlite3.Connection, display_name: str):
    return conn.execute(
        "SELECT id FROM documents WHERE display_name = ?", (display_name,)
    ).fetchone()


def insert_document(conn: sqlite3.Connection, doc: dict) -> None:
    conn.execute(
        "INSERT INTO documents (id, display_name, format, stored_name, size, uploaded_by, uploaded_on) "
        "VALUES (?, ?, ?, ?, ?, ?, ?)",
        (
            doc["id"], doc["display_name"], doc["format"], doc["stored_name"],
            doc["size"], doc["uploaded_by"], doc["uploaded_on"],
        ),
    )
    conn.commit()


def update_document(
    conn: sqlite3.Connection,
    doc_id: str,
    stored_name: str,
    size: int,
    fmt: str,
    uploaded_by: str,
    uploaded_on: str,
) -> None:
    # Replace an existing document's bytes in place (same id + display_name).
    conn.execute(
        "UPDATE documents SET stored_name=?, size=?, format=?, uploaded_by=?, uploaded_on=? WHERE id=?",
        (stored_name, size, fmt, uploaded_by, uploaded_on, doc_id),
    )
    conn.commit()


# --- versions (audit trail) ---

def next_version_no(conn: sqlite3.Connection, doc_id: str) -> int:
    row = conn.execute(
        "SELECT MAX(version_no) AS n FROM document_versions WHERE document_id = ?", (doc_id,)
    ).fetchone()
    return (row["n"] or 0) + 1


def insert_version(conn: sqlite3.Connection, v: dict) -> None:
    conn.execute(
        "INSERT INTO document_versions "
        "(document_id, version_no, stored_name, size, format, action, created_by, created_on) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        (
            v["document_id"], v["version_no"], v["stored_name"], v["size"],
            v["format"], v["action"], v["created_by"], v["created_on"],
        ),
    )
    conn.commit()


def list_versions(conn: sqlite3.Connection, doc_id: str):
    return conn.execute(
        "SELECT version_no, size, format, action, created_by, created_on "
        "FROM document_versions WHERE document_id = ? ORDER BY version_no DESC",
        (doc_id,),
    ).fetchall()


def get_version(conn: sqlite3.Connection, doc_id: str, version_no: int):
    return conn.execute(
        "SELECT version_no, stored_name, size, format FROM document_versions "
        "WHERE document_id = ? AND version_no = ?",
        (doc_id, version_no),
    ).fetchone()
