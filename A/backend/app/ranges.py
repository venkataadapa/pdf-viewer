"""HTTP Range parsing + response building (§3.5).

parse_range(header, size) ->
  None                       absent / syntactically invalid / multi-range  -> caller serves 200
  (start, end) inclusive     satisfiable single range                      -> caller serves 206
  RANGE_NOT_SATISFIABLE      unsatisfiable (start>end, start>=size)         -> caller serves 416
"""
from fastapi import Response

RANGE_NOT_SATISFIABLE = "range_not_satisfiable"

_SECURITY_HEADERS = {
    "Accept-Ranges": "bytes",
    "X-Content-Type-Options": "nosniff",
}


def parse_range(header: str | None, size: int):
    if not header:
        return None
    header = header.strip()
    if not header.startswith("bytes="):
        return None
    spec = header[len("bytes="):].strip()
    if "," in spec:  # multi-range -> fall back to 200
        return None
    if "-" not in spec:
        return None
    start_s, _, end_s = spec.partition("-")
    start_s, end_s = start_s.strip(), end_s.strip()

    if start_s == "":
        # suffix: bytes=-N -> last N bytes, clamp N <= size
        if end_s == "" or not end_s.isdigit():
            return None
        n = int(end_s)
        if n == 0:
            return RANGE_NOT_SATISFIABLE
        n = min(n, size)
        return (size - n, size - 1)

    if not start_s.isdigit():
        return None
    start = int(start_s)

    if end_s == "":
        end = size - 1  # open range: bytes=start-
    else:
        if not end_s.isdigit():
            return None
        end = int(end_s)
        end = min(end, size - 1)  # clamp to EOF

    if start > end or start >= size:
        return RANGE_NOT_SATISFIABLE
    return (start, end)


def range_response(body: bytes, size: int, parsed, content_type: str, extra_headers=None) -> Response:
    """Build a Response for the parsed range. `body` is the full file bytes; we slice here.
    ponytail: whole-file in memory — fine for a 50MB cap; stream from disk if the cap grows.
    """
    headers = dict(_SECURITY_HEADERS)
    if extra_headers:
        headers.update(extra_headers)

    if parsed == RANGE_NOT_SATISFIABLE:
        headers["Content-Range"] = f"bytes */{size}"
        return Response(status_code=416, headers=headers, media_type=content_type)

    if parsed is None:
        # 200: explicit Content-Length via a real Response (never chunked) so pdf.js enters ranged mode.
        headers["Content-Length"] = str(size)
        return Response(content=body, status_code=200, headers=headers, media_type=content_type)

    start, end = parsed
    chunk = body[start:end + 1]
    headers["Content-Range"] = f"bytes {start}-{end}/{size}"
    headers["Content-Length"] = str(len(chunk))
    return Response(content=chunk, status_code=206, headers=headers, media_type=content_type)
