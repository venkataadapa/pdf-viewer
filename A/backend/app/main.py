"""App factory: CORS (pinned headers §3.6), routers, startup seed, /health."""
import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from . import auth, config, db, documents, seed

logging.basicConfig(level=logging.INFO)


def create_app() -> FastAPI:
    app = FastAPI(title="PDF Viewer Backend")

    app.add_middleware(
        CORSMiddleware,
        allow_origins=[config.CORS_ORIGIN],
        allow_methods=["GET", "POST", "PUT"],
        allow_headers=["Authorization", "Range", "Content-Type"],
        # expose_headers so cross-origin pdf.js can read range headers and enter ranged mode.
        expose_headers=["Content-Range", "Accept-Ranges", "Content-Length"],
    )

    app.include_router(auth.router)
    app.include_router(documents.router)

    @app.get("/health")
    def health():
        return {"status": "ok"}

    @app.on_event("startup")
    def _startup():
        config.UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
        db.init_db()
        seed.run_seed()

    return app


app = create_app()
