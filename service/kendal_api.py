"""December Kendal router. The coordinator registers it on service.app."""

from functools import lru_cache
from ipaddress import ip_address
from urllib.parse import urlsplit

from fastapi import APIRouter, Request
from fastapi.responses import Response
from starlette.concurrency import run_in_threadpool

from kendal.contract import canonical_json

from .kendal_exports import csv_export, html_export
from .kendal_store import KendalStore, implementation_fingerprint
from .store import ApiError

NO_STORE = {"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"}
FORMATTERS = {
    "json": (canonical_json, "application/json"),
    "csv": (csv_export, "text/csv"),
    "html": (html_export, "text/html"),
}


def _loopback(value, *, hostname=False):
    if hostname and value == "localhost":
        return True
    try:
        address = ip_address(value)
        mapped = getattr(address, "ipv4_mapped", None)
        return (mapped or address).is_loopback
    except ValueError:
        return False


def _local_authority(value, *, origin=False):
    try:
        parts = urlsplit(value if origin else "//" + value)
        if origin and parts.scheme not in ("http", "https"):
            return False
        # Accessing .port also rejects malformed ports and raw IPv6 authorities.
        port = parts.port
        return (parts.username is None and not parts.path and not parts.query and not parts.fragment
                and (port is None or port > 0) and _loopback(parts.hostname or "", hostname=True))
    except ValueError:
        return False


def _require_local(request):
    hosts = request.headers.getlist("host") + request.headers.getlist("x-forwarded-host")
    peers = [peer.strip() for item in request.headers.getlist("x-forwarded-for") for peer in item.split(",")]
    origins = request.headers.getlist("origin")
    referers = request.headers.getlist("referer")
    try:
        local_referers = all(_local_authority(
            f"{parts.scheme}://{parts.netloc}", origin=True
        ) for parts in map(urlsplit, referers))
    except ValueError:
        local_referers = False
    if (request.client is None or not _loopback(request.client.host)
            or not hosts or any(not _local_authority(host) for host in hosts)
            or any(not _loopback(peer) for peer in peers)
            or any(not _local_authority(origin, origin=True) for origin in origins)
            or not local_referers or request.headers.get("sec-fetch-site") == "cross-site"
            or "forwarded" in request.headers):
        raise ApiError(403, "local_access_required", "Rute ini hanya untuk Sandbox lokal yang berwenang.")


def _json(value, *, status=200):
    return Response(canonical_json(value), status_code=status, media_type="application/json", headers=NO_STORE)


def kendal_router(json_body, *, model=None, implementation_ref=None):
    """Build the FastAPI router with an optional model fixture for isolated service tests."""
    router = APIRouter(prefix="/v3/kendal")

    @lru_cache(maxsize=1)
    def implementation():
        return implementation_ref or implementation_fingerprint()

    @lru_cache(maxsize=4)
    def repository(root, code_ref):
        return KendalStore(root, code_ref, implementation(), model).initialize()

    def store(request):
        current = request.app.state.store
        return repository(current.root, current.code_ref)

    @router.get("/snapshot")
    def snapshot(request: Request):
        return _json(store(request).snapshot())

    @router.get("/program")
    def program(request: Request):
        _require_local(request)
        return _json(store(request).program())

    @router.post("/proposals", status_code=201)
    async def add_proposal(request: Request):
        _require_local(request)
        body = await json_body(request)
        result = await run_in_threadpool(lambda: store(request).add_proposal(body))
        return _json(result, status=201)

    @router.get("/proposals/{proposal_ref}")
    def get_proposal(request: Request, proposal_ref: str):
        _require_local(request)
        return _json(store(request).get_proposal(proposal_ref))

    @router.post("/runs", status_code=201)
    async def run(request: Request):
        _require_local(request)
        body = await json_body(request)
        result, created = await run_in_threadpool(lambda: store(request).submit(body))
        return _json(result, status=201 if created else 200)

    @router.get("/runs/{run_id}")
    def get_run(request: Request, run_id: str):
        _require_local(request)
        return _json(store(request).result(run_id))

    @router.get("/runs/{run_id}/context")
    def context(request: Request, run_id: str):
        _require_local(request)
        return _json(store(request).context(run_id))

    @router.post("/runs/{run_id}/replay")
    def replay(request: Request, run_id: str):
        _require_local(request)
        return _json(store(request).replay(run_id))

    @router.get("/runs/{run_id}/export/{format}")
    def export(request: Request, run_id: str, format: str):
        _require_local(request)
        if format not in FORMATTERS:
            raise ApiError(404, "export_format_not_found", "Pilih format json, csv atau html.")
        bundle = store(request).result(run_id)
        formatter, media_type = FORMATTERS[format]
        return Response(formatter(bundle), media_type=media_type, headers=NO_STORE | {
            "Content-Disposition": f'attachment; filename="{run_id}.{format}"',
            "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
        })

    return router
