"""Isolate every test run into a fresh temp DATA_DIR with no samples.

Env is set BEFORE app modules import so config picks up the temp dir. Tests generate
their own fixtures (uploads), never depending on sample files existing.
"""
import os
import tempfile

import pytest

_tmp = tempfile.mkdtemp(prefix="pdfbe_test_")
os.environ["DATA_DIR"] = _tmp
os.environ["JWT_SECRET"] = "test-secret-fixed"
os.environ["MAX_UPLOAD_BYTES"] = "1048576"  # 1 MiB cap so oversize tests stay fast
os.environ["SAMPLES_DIR"] = os.path.join(_tmp, "no-samples-here")  # missing on purpose

from fastapi.testclient import TestClient  # noqa: E402

from app.main import create_app  # noqa: E402


@pytest.fixture(scope="session")
def client():
    with TestClient(create_app()) as c:
        yield c


@pytest.fixture()
def token(client):
    r = client.post("/auth/login", json={"username": "demo", "password": "demo123"})
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


@pytest.fixture()
def auth_headers(token):
    return {"Authorization": f"Bearer {token}"}
