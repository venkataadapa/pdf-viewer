"""§3.5 range parsing + response semantics, exercised end-to-end via an uploaded fixture."""
import io

import pytest

from app.ranges import RANGE_NOT_SATISFIABLE, parse_range

SIZE = 1000


# --- unit: parse_range ---

def test_absent_returns_none():
    assert parse_range(None, SIZE) is None
    assert parse_range("", SIZE) is None


def test_full_range():
    assert parse_range("bytes=0-99", SIZE) == (0, 99)


def test_open_range_to_eof():
    assert parse_range("bytes=500-", SIZE) == (500, SIZE - 1)


def test_suffix_range():
    assert parse_range("bytes=-500", SIZE) == (SIZE - 500, SIZE - 1)


def test_suffix_clamped_to_size():
    assert parse_range("bytes=-99999", SIZE) == (0, SIZE - 1)


def test_end_clamped_to_eof():
    assert parse_range("bytes=0-99999", SIZE) == (0, SIZE - 1)


def test_start_gt_end_unsatisfiable():
    # e.g. bytes=800-100 -> start(800) > clamped end -> 416
    assert parse_range("bytes=800-100", SIZE) == RANGE_NOT_SATISFIABLE


def test_start_ge_size_unsatisfiable():
    assert parse_range("bytes=1000-1100", SIZE) == RANGE_NOT_SATISFIABLE


def test_multi_range_returns_none():
    assert parse_range("bytes=0-99,200-299", SIZE) is None


def test_syntactically_invalid_returns_none():
    assert parse_range("kilobytes=0-99", SIZE) is None
    assert parse_range("bytes=abc", SIZE) is None
    assert parse_range("bytes=", SIZE) is None


# --- integration: HTTP semantics through GET /documents/{id} ---

@pytest.fixture()
def doc(client, auth_headers):
    payload = b"%PDF-1.4\n" + b"X" * 991  # exactly 1000 bytes, sniffs as pdf
    assert len(payload) == 1000
    r = client.post(
        "/documents",
        headers=auth_headers,
        files={"file": ("range.pdf", io.BytesIO(payload), "application/pdf")},
        data={"display_name": "range.pdf"},
    )
    assert r.status_code == 201, r.text
    return r.json()["id"], payload


def test_no_range_200_with_content_length(client, auth_headers, doc):
    doc_id, payload = doc
    r = client.get(f"/documents/{doc_id}", headers=auth_headers)
    assert r.status_code == 200
    assert r.headers["content-length"] == str(len(payload))
    assert r.headers["accept-ranges"] == "bytes"
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.content == payload


def test_range_0_99_returns_206(client, auth_headers, doc):
    doc_id, payload = doc
    r = client.get(f"/documents/{doc_id}", headers={**auth_headers, "Range": "bytes=0-99"})
    assert r.status_code == 206
    assert r.headers["content-range"] == f"bytes 0-99/{len(payload)}"
    assert r.headers["content-length"] == "100"
    assert len(r.content) == 100
    assert r.content == payload[:100]


def test_open_range_to_eof(client, auth_headers, doc):
    doc_id, payload = doc
    r = client.get(f"/documents/{doc_id}", headers={**auth_headers, "Range": "bytes=500-"})
    assert r.status_code == 206
    assert r.content == payload[500:]


def test_suffix_range_last_500(client, auth_headers, doc):
    doc_id, payload = doc
    r = client.get(f"/documents/{doc_id}", headers={**auth_headers, "Range": "bytes=-500"})
    assert r.status_code == 206
    assert r.content == payload[-500:]


def test_start_gt_end_416(client, auth_headers, doc):
    doc_id, payload = doc
    r = client.get(f"/documents/{doc_id}", headers={**auth_headers, "Range": "bytes=800-100"})
    assert r.status_code == 416
    assert r.headers["content-range"] == f"bytes */{len(payload)}"


def test_start_ge_size_416(client, auth_headers, doc):
    doc_id, payload = doc
    r = client.get(f"/documents/{doc_id}", headers={**auth_headers, "Range": "bytes=2000-2100"})
    assert r.status_code == 416


def test_invalid_range_falls_back_to_200(client, auth_headers, doc):
    doc_id, payload = doc
    r = client.get(f"/documents/{doc_id}", headers={**auth_headers, "Range": "kilobytes=0-99"})
    assert r.status_code == 200
    assert r.content == payload
