"""Auth: login, wrong pw, no token, expired, forged alg=none — all per §3.6."""
from datetime import datetime, timedelta, timezone

import jwt

from app import config


def test_login_ok_returns_jwt(client):
    r = client.post("/auth/login", json={"username": "demo", "password": "demo123"})
    assert r.status_code == 200
    body = r.json()
    assert body["token_type"] == "bearer"
    decoded = jwt.decode(body["access_token"], config.JWT_SECRET, algorithms=["HS256"])
    assert decoded["sub"] == "demo"


def test_wrong_password_401(client):
    r = client.post("/auth/login", json={"username": "demo", "password": "nope"})
    assert r.status_code == 401


def test_unknown_user_401(client):
    r = client.post("/auth/login", json={"username": "ghost", "password": "x"})
    assert r.status_code == 401


def test_protected_route_no_token_401(client):
    r = client.get("/documents")
    assert r.status_code == 401


def test_expired_token_401(client):
    expired = jwt.encode(
        {"sub": "demo", "exp": datetime.now(timezone.utc) - timedelta(minutes=1)},
        config.JWT_SECRET,
        algorithm="HS256",
    )
    r = client.get("/documents", headers={"Authorization": f"Bearer {expired}"})
    assert r.status_code == 401


def test_alg_none_forged_token_401(client):
    # Forged unsigned token (alg=none). require_user pins algorithms=["HS256"] -> rejected.
    forged = jwt.encode({"sub": "demo"}, key="", algorithm="none")
    r = client.get("/documents", headers={"Authorization": f"Bearer {forged}"})
    assert r.status_code == 401
