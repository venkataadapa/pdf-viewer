"""Documents: list, upload, 413/400, Range 206, nosniff, svg/html attachment,
path-traversal contained, filename injection neutralized, ranged expired-token 401."""
import io
from datetime import datetime, timedelta, timezone

import jwt

from app import config


def _upload(client, headers, filename, content, display_name=None, mime="application/octet-stream"):
    data = {}
    if display_name is not None:
        data["display_name"] = display_name
    return client.post(
        "/documents",
        headers=headers,
        files={"file": (filename, io.BytesIO(content), mime)},
        data=data,
    )


def test_list_requires_auth(client):
    assert client.get("/documents").status_code == 401


def test_upload_stores_and_returns_row(client, auth_headers):
    r = _upload(client, auth_headers, "a.pdf", b"%PDF-1.4\nhello", display_name="My Doc.pdf")
    assert r.status_code == 201, r.text
    row = r.json()
    assert row["display_name"] == "My Doc.pdf"
    assert row["format"] == "pdf"
    assert row["uploaded_by"] == "demo"
    assert "id" in row and row["size"] > 0


def test_list_shows_uploaded_rows(client, auth_headers):
    _upload(client, auth_headers, "listme.pdf", b"%PDF-1.4\nx", display_name="listme.pdf")
    r = client.get("/documents", headers=auth_headers)
    assert r.status_code == 200
    names = [d["display_name"] for d in r.json()]
    assert "listme.pdf" in names


def test_display_name_defaults_to_filename(client, auth_headers):
    r = _upload(client, auth_headers, "defname.pdf", b"%PDF-1.4\nx")  # no display_name
    assert r.status_code == 201
    assert r.json()["display_name"] == "defname.pdf"


def test_oversize_413(client, auth_headers):
    # cap is 1 MiB in conftest; send 2 MiB
    big = b"%PDF-1.4\n" + b"Z" * (2 * 1024 * 1024)
    r = _upload(client, auth_headers, "big.pdf", big, display_name="big.pdf")
    assert r.status_code == 413


def test_empty_400(client, auth_headers):
    r = _upload(client, auth_headers, "empty.pdf", b"", display_name="empty.pdf")
    assert r.status_code == 400


def test_get_with_range_206(client, auth_headers):
    payload = b"%PDF-1.4\n" + b"Y" * 200
    doc_id = _upload(client, auth_headers, "r.pdf", payload, display_name="r.pdf").json()["id"]
    r = client.get(f"/documents/{doc_id}", headers={**auth_headers, "Range": "bytes=0-49"})
    assert r.status_code == 206
    assert len(r.content) == 50


def test_nosniff_header_always_present(client, auth_headers):
    doc_id = _upload(client, auth_headers, "n.pdf", b"%PDF-1.4\nx", display_name="n.pdf").json()["id"]
    r = client.get(f"/documents/{doc_id}", headers=auth_headers)
    assert r.headers["x-content-type-options"] == "nosniff"


def test_svg_served_as_attachment_octet_stream(client, auth_headers):
    svg = b"<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>"
    doc_id = _upload(client, auth_headers, "x.svg", svg, display_name="x.svg").json()["id"]
    r = client.get(f"/documents/{doc_id}", headers=auth_headers)
    assert r.headers["content-type"].startswith("application/octet-stream")
    assert r.headers["content-disposition"].startswith("attachment")


def test_html_served_as_attachment_octet_stream(client, auth_headers):
    html = b"<html><body><script>alert(1)</script></body></html>"
    doc_id = _upload(client, auth_headers, "x.html", html, display_name="x.html").json()["id"]
    r = client.get(f"/documents/{doc_id}", headers=auth_headers)
    assert r.headers["content-type"].startswith("application/octet-stream")
    assert r.headers["content-disposition"].startswith("attachment")


def test_path_traversal_filename_contained(client, auth_headers):
    # multipart filename tries to escape uploads; stored under a generated uuid inside uploads.
    r = _upload(client, auth_headers, "../../etc/x", b"%PDF-1.4\nx", display_name="../../etc/x")
    assert r.status_code == 201
    # Nothing was written outside the uploads dir.
    for entry in config.UPLOADS_DIR.iterdir():
        assert entry.is_file()
    # No file named literally "x" escaped to a parent.
    escaped = (config.DATA_DIR.parent / "etc" / "x")
    assert not escaped.exists()


def test_filename_injection_neutralized_in_disposition(client, auth_headers):
    nasty = 'evil"\r\nSet-Cookie: x=1.pdf'
    doc_id = _upload(client, auth_headers, "e.pdf", b"%PDF-1.4\nx", display_name=nasty).json()["id"]
    r = client.get(f"/documents/{doc_id}", headers=auth_headers)
    cd = r.headers["content-disposition"]
    assert "\r" not in cd and "\n" not in cd
    # the raw quote from the untrusted name must not survive in the ascii fallback quoted value
    assert 'evil"' not in cd
    assert "Set-Cookie" not in r.headers  # header injection did not create a new header


def test_download_zip_returns_zip(client, auth_headers):
    id1 = _upload(client, auth_headers, "z1.pdf", b"%PDF-1.4\nalpha", display_name="z1.pdf").json()["id"]
    id2 = _upload(client, auth_headers, "z2.pdf", b"%PDF-1.4\nbeta", display_name="z2.pdf").json()["id"]
    r = client.post("/documents/download-zip", headers=auth_headers, json={"ids": [id1, id2]})
    assert r.status_code == 200, r.text
    assert r.headers["content-type"].startswith("application/zip")
    import zipfile as _zip
    zf = _zip.ZipFile(io.BytesIO(r.content))
    assert set(zf.namelist()) == {"z1.pdf", "z2.pdf"}


def test_download_zip_requires_auth(client):
    assert client.post("/documents/download-zip", json={"ids": []}).status_code == 401


def test_ranged_get_expired_token_401(client):
    expired = jwt.encode(
        {"sub": "demo", "exp": datetime.now(timezone.utc) - timedelta(minutes=1)},
        config.JWT_SECRET,
        algorithm="HS256",
    )
    r = client.get(
        "/documents/whatever",
        headers={"Authorization": f"Bearer {expired}", "Range": "bytes=0-99"},
    )
    assert r.status_code == 401

def test_versions_recorded_updated_and_restored(client, auth_headers):
    # upload -> v1 (uploaded, current)
    doc_id = _upload(client, auth_headers, "v.pdf", b"%PDF-1.4\nAAAA", display_name="v.pdf").json()["id"]
    versions = client.get(f"/documents/{doc_id}/versions", headers=auth_headers).json()
    assert len(versions) == 1
    assert versions[0]["version_no"] == 1 and versions[0]["action"] == "uploaded" and versions[0]["current"] is True

    # update in place (PUT) -> v2 (edited), SAME id, current bytes changed
    r2 = client.put(
        f"/documents/{doc_id}",
        headers=auth_headers,
        files={"file": ("edited.pdf", io.BytesIO(b"%PDF-1.4\nBBBBBB"), "application/pdf")},
    )
    assert r2.status_code == 200 and r2.json()["id"] == doc_id
    assert client.get(f"/documents/{doc_id}", headers=auth_headers).content == b"%PDF-1.4\nBBBBBB"
    versions = client.get(f"/documents/{doc_id}/versions", headers=auth_headers).json()
    assert len(versions) == 2 and versions[0]["version_no"] == 2 and versions[0]["action"] == "edited"

    # download v1 -> original bytes preserved
    d1 = client.get(f"/documents/{doc_id}/versions/1", headers=auth_headers)
    assert d1.status_code == 200 and d1.content == b"%PDF-1.4\nAAAA"

    # restore v1 -> becomes current (v3); doc bytes back to original
    assert client.post(f"/documents/{doc_id}/restore/1", headers=auth_headers).status_code == 200
    assert client.get(f"/documents/{doc_id}", headers=auth_headers).content == b"%PDF-1.4\nAAAA"
    versions = client.get(f"/documents/{doc_id}/versions", headers=auth_headers).json()
    assert len(versions) == 3 and versions[0]["action"] == "restored" and versions[0]["current"] is True


def test_versions_require_auth(client, auth_headers):
    doc_id = _upload(client, auth_headers, "va.pdf", b"%PDF-1.4\nx", display_name="va.pdf").json()["id"]
    assert client.get(f"/documents/{doc_id}/versions").status_code == 401
    assert client.put(
        f"/documents/{doc_id}",
        files={"file": ("x.pdf", io.BytesIO(b"%PDF-1.4\ny"), "application/pdf")},
    ).status_code == 401


def test_versions_unknown_doc_404(client, auth_headers):
    assert client.get("/documents/nope/versions", headers=auth_headers).status_code == 404
