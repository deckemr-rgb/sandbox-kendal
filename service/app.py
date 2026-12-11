"""Local HTTP entry point for `uvicorn service.app:app`."""

from contextlib import asynccontextmanager
from hashlib import sha256
import json
import logging
import math
import os
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, Response
from starlette.concurrency import run_in_threadpool
from starlette.exceptions import HTTPException
from starlette.middleware.gzip import GZipMiddleware

from kendal.contract import CONTRACTS, ROOT, canonical_hash, canonical_json, fixture, read_json, schema_errors

from .portfolio_api import initialize as initialize_portfolio, portfolio_router
from .county_api import county_router
from .kendal_api import kendal_router
from .kendal_macro_api import kendal_macro_router
from .facility_api import facility_router, recover_all
from .diagnosis_api import diagnosis_router
from .decision_api import decision_router
from .proposal_import_api import proposal_import_router
from .county_store import CountyStore
from .exports import csv_export, html_export
from .store import ApiError, Store
from .worker import Worker

MAX_BODY = 256 * 1024


def _fallback_code_ref():
    files = [
        *ROOT.joinpath("engine", "src", "kendal").rglob("*.py"),
        *ROOT.joinpath("service").glob("*.py"),
        *CONTRACTS.glob("*.json"),
    ]
    return "tree-" + canonical_hash({
        path.relative_to(ROOT).as_posix(): sha256(path.read_bytes()).hexdigest() for path in files
    })


def _object(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError("Duplicate JSON key")
    return result


def _finite_float(text):
    value = float(text)
    if not math.isfinite(value):
        raise ValueError("Non-finite JSON number")
    return value


def _invalid_constant(_):
    raise ValueError("Non-finite JSON number")


async def _json_body(request, *, parse_float=_finite_float):
    length = request.headers.get("content-length")
    if length is not None and (not length.isascii() or not length.isdecimal() or len(length) > 12):
        raise ApiError(400, "invalid_content_length", "Panjang permintaan tidak sah.")
    too_large = ApiError(413, "payload_too_large", "Batas permintaan adalah 256 KiB.")
    if length is not None and int(length) > MAX_BODY:
        raise too_large
    media_type = request.headers.get("content-type", "").split(";", 1)[0].strip().lower()
    if media_type != "application/json":
        raise ApiError(415, "unsupported_media_type", "Gunakan application/json.")
    payload = bytearray()
    async for chunk in request.stream():
        if len(payload) + len(chunk) > MAX_BODY:
            raise too_large
        payload.extend(chunk)
    try:
        value = json.loads(payload.decode("utf-8"), parse_constant=_invalid_constant,
                           parse_float=parse_float, object_pairs_hook=_object)
        # Also reject unpaired Unicode surrogates introduced as JSON escapes.
        canonical_json(value).encode("utf-8")
    except (ValueError, RecursionError):
        raise ApiError(400, "invalid_json", "Isi permintaan harus berupa JSON UTF-8 yang sah.") from None
    return value


async def _submission(request, schema, code, message):
    value = await _json_body(request)
    errors = schema_errors(schema, value)
    if errors:
        fields = {path[:180]: "Isian tidak sesuai kontrak v1."
                  for path in list(errors)[:50]}
        if schema == "ScenarioSubmission":
            fields = {path.removeprefix("scenario."): issue for path, issue in fields.items()}
        raise ApiError(422, code, message, fields)
    return value


def _stored_json(text):
    return Response(content=text, media_type="application/json", headers={"Cache-Control": "no-store"})


def create_app(*, root=None, source=None, code_ref=None, county_engine=..., county_geography=...,
               county_examples=None):
    """Inject an isolated storage root and in-memory fixture in service tests."""
    @asynccontextmanager
    async def lifespan(api):
        directory = Path(root or os.environ.get("SANDBOX_RUNTIME_DIR") or ROOT / ".runtime").resolve()
        if os.name == "nt" and directory.drive.upper() != "E:":
            raise ValueError("SANDBOX_RUNTIME_DIR must resolve to drive E:")
        implementation_ref = _fallback_code_ref()
        active_ref = code_ref or os.environ.get("SANDBOX_CODE_REF") or implementation_ref
        store = Store(directory, fixture("demo") if source is None else source, active_ref)
        store.initialize()
        api.state.store = store
        api.state.metrics = read_json(CONTRACTS / "metrics.json")
        try:
            county = CountyStore(directory, active_ref, implementation_ref, engine=county_engine,
                                 geography=county_geography, examples=county_examples)
            county.initialize()
        except (ApiError, OSError, KeyError, TypeError, ValueError):
            # County reference data and storage have an independent availability boundary.
            county = None
        api.state.county = county
        with Worker(store) as worker:
            initialize_portfolio(directory)
            api.state.worker = worker
            try:
                # Pemulihan startup v4: pekerjaan `running` dari proses yang mati diselesaikan/ditandai gagal.
                recover_all(directory)
            except Exception:  # noqa: BLE001 - kegagalan pemulihan v4 tidak boleh menjatuhkan rute lama
                logging.getLogger(__name__).exception("recover_all v4 gagal; layanan tetap berjalan")
            yield

    api = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    api.add_middleware(GZipMiddleware, minimum_size=4096, compresslevel=3)

    @api.exception_handler(ApiError)
    async def api_error(_request, error):
        return JSONResponse(error.body, status_code=error.status)

    @api.exception_handler(HTTPException)
    async def http_error(_request, error):
        return JSONResponse(
            {"code": f"http_{error.status_code}", "message": "Rute atau metode HTTP tidak tersedia.", "fields": {}},
            status_code=error.status_code, headers=error.headers,
        )

    @api.get("/health")
    def health():
        status = "ok" if api.state.worker.healthy else "degraded"
        return {"status": status, "contract": "v1", "code_ref": api.state.store.code_ref}

    @api.get("/v1/projects")
    def projects():
        store = api.state.store
        store.snapshot(store.snapshot_id)
        return [dict(store.source["project"], demo_scenarios=store.source["scenarios"])]

    @api.get("/v1/metrics")
    def metrics():
        return api.state.metrics

    @api.get("/v1/snapshots/{snapshot_id:path}")
    def snapshot(snapshot_id: str):
        return api.state.store.snapshot(snapshot_id)

    @api.get("/v1/scenarios")
    def scenarios():
        return api.state.store.scenarios()

    @api.get("/v1/scenarios/{scenario_id:path}")
    def scenario_versions(scenario_id: str):
        family, separator, version = scenario_id.rpartition("/versions/")
        if separator and version.isascii() and version.isdecimal():
            if len(version) > 19 or int(version) > 2**63 - 1:
                raise ApiError(404, "scenario_not_found", "Versi skenario tidak ditemukan.")
            return api.state.store.version(family, int(version))
        return api.state.store.scenarios(scenario_id)

    @api.post("/v1/scenarios", status_code=201)
    async def new_scenario(request: Request):
        submission = await _submission(
            request, "ScenarioSubmission", "invalid_scenario", "Periksa isian skenario.")
        # JSON Schema accepts integral number syntax such as 2026.0.
        # The Python engine uses integer range bounds and an integer seed.
        scenario = submission["scenario"]
        for key in ("start_year", "end_year", "real_base_year", "seed", "option_depth_lws_m"):
            if scenario[key] is not None:
                scenario[key] = int(scenario[key])
        for phase in scenario["phase_schedule"]:
            for key in ("construction_start_year", "operation_year"):
                phase[key] = int(phase[key])
        return await run_in_threadpool(api.state.store.add_scenario, submission)

    @api.post("/v1/runs", status_code=202)
    async def new_run(request: Request):
        submission = await _submission(request, "RunSubmission", "invalid_run", "Periksa versi yang dibandingkan.")
        result = await run_in_threadpool(api.state.store.submit, submission)
        if result["status"] == "queued":
            api.state.worker.notify()
        return result

    @api.get("/v1/runs/{run_id}")
    def run_state(run_id: str):
        return api.state.store.state(run_id)

    @api.get("/v1/runs/{run_id}/comparison")
    def comparison(run_id: str):
        return _stored_json(api.state.store.result(run_id))

    @api.get("/v1/runs/{run_id}/export/{format}")
    def export(run_id: str, format: str):
        if format not in {"json", "csv", "html"}:
            raise ApiError(404, "export_not_found", "Gunakan format json, csv, atau html.")
        text = api.state.store.result(run_id)
        headers = {"Content-Disposition": f'attachment; filename="{run_id}.{format}"',
                   "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"}
        if format == "json":
            return Response(content=text, media_type="application/json", headers=headers)
        bundle = json.loads(text)
        if format == "csv":
            return Response(csv_export(bundle), media_type="text/csv", headers=headers)
        headers["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'"
        return Response(html_export(bundle), media_type="text/html", headers=headers)

    portfolio = portfolio_router(_json_body)
    api.include_router(portfolio, prefix="/v3/kendal/portfolio")
    api.include_router(portfolio, prefix="/api/v3/kendal/portfolio")
    api.include_router(county_router(_json_body))
    api.include_router(kendal_router(_json_body))
    macro_router = kendal_macro_router(_json_body)
    api.include_router(macro_router, prefix="/v3/kendal/macro")
    api.include_router(macro_router, prefix="/api/v3/kendal/macro")
    # Kontrak v4 (Sandbox Kendal v2): setiap router ber-prefix /v4/kendal; cermin /api/v4/kendal.
    for v4_router in (facility_router(_json_body), diagnosis_router(_json_body), decision_router(_json_body)):
        api.include_router(v4_router)
        api.include_router(v4_router, prefix="/api")
    api.include_router(proposal_import_router(_json_body, prefix="/v4/kendal"))
    api.include_router(proposal_import_router(_json_body, prefix="/api/v4/kendal"))
    return api


app = create_app()
