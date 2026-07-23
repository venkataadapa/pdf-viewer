"""Env-driven settings. Read once at import; overridable via environment."""
import logging
import os
import secrets
from pathlib import Path

log = logging.getLogger("app.config")


def _int(name: str, default: int) -> int:
    try:
        return int(os.environ[name])
    except (KeyError, ValueError):
        return default


# JWT secret: env or ephemeral per-boot (+warn). --workers 1 keeps it consistent within a run.
JWT_SECRET = os.environ.get("JWT_SECRET")
if not JWT_SECRET:
    JWT_SECRET = secrets.token_urlsafe(32)
    log.warning(
        "JWT_SECRET not set — using an ephemeral per-boot secret. "
        "Tokens will not survive a restart. Set JWT_SECRET to persist."
    )

JWT_ALGORITHM = "HS256"
JWT_EXPIRE_MIN = _int("JWT_EXPIRE_MIN", 60)
PBKDF2_ROUNDS = 200_000

MAX_UPLOAD_BYTES = _int("MAX_UPLOAD_BYTES", 52_428_800)  # 50 MiB
CORS_ORIGIN = os.environ.get("CORS_ORIGIN", "http://localhost:4173")

# DATA_DIR: /data in Docker, ./data off-Docker.
DATA_DIR = Path(os.environ.get("DATA_DIR", "./data")).resolve()
UPLOADS_DIR = DATA_DIR / "uploads"
DB_PATH = DATA_DIR / "app.db"

# SAMPLES_DIR: absolute path anchored on THIS module file so it resolves regardless of CWD.
# parents[2] of app/config.py == A/backend -> ../frontend/public/samples == A/frontend/public/samples
SAMPLES_DIR = Path(
    os.environ.get("SAMPLES_DIR", str(Path(__file__).resolve().parents[2] / "frontend" / "public" / "samples"))
)
