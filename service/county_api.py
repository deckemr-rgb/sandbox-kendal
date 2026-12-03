"""FastAPI routes for the frozen County API."""

import json

from fastapi import APIRouter, Request
from fastapi.responses import Response, StreamingResponse
from starlette.concurrency import run_in_threadpool

from .county_exports import csv_export, html_export
from .county_store import county_unavailable
from .county_validation import exact_float
from .store import ApiError

NO_STORE = {"Cache-Control": "no-store"}


def _store(request):
    store = request.app.state.county
    if store is None:
        raise county_unavailable()
    return store


def county_router(json_body):
    router = APIRouter(prefix="/v2/county")

    @router.get("/metadata")
    def metadata(request: Request):
        return _store(request).metadata()

    @router.get("/scenarios")
    def scenarios(request: Request):
        return _store(request).scenarios()

    @router.post("/scenarios", status_code=201)
    async def add_scenario(request: Request):
        draft = await json_body(request, parse_float=exact_float)
        return await run_in_threadpool(_store(request).add_scenario, draft)

    @router.get("/scenarios/{scenario_ref}")
    def scenario(request: Request, scenario_ref: str):
        return _store(request).scenario(scenario_ref)

    @router.post("/runs", status_code=201)
    async def run(request: Request):
        submission = await json_body(request, parse_float=exact_float)
        bundle, created = await run_in_threadpool(_store(request).submit, submission)
        return Response(bundle, media_type="application/json", status_code=201 if created else 200,
                        headers=NO_STORE)

    @router.get("/runs/{run_id}")
    def result(request: Request, run_id: str):
        return Response(_store(request).result(run_id), media_type="application/json", headers=NO_STORE)

    @router.get("/runs/{run_id}/context")
    def context(request: Request, run_id: str):
        return _store(request).context(run_id)

    @router.post("/runs/{run_id}/replay")
    def replay(request: Request, run_id: str):
        return _store(request).replay(run_id)

    @router.get("/runs/{run_id}/export/{format}")
    def export(request: Request, run_id: str, format: str):
        if format not in {"json", "csv", "html"}:
            raise ApiError(404, "export_not_found", "Gunakan format json, csv, atau html.")
        stored, metrics = _store(request).export(run_id)
        headers = {**NO_STORE, "Content-Disposition": f'attachment; filename="{run_id}.{format}"',
                   "X-Content-Type-Options": "nosniff"}
        if format == "json":
            return Response(stored, media_type="application/json", headers=headers)
        bundle = json.loads(stored)
        if format == "csv":
            return StreamingResponse(csv_export(bundle, metrics), media_type="text/csv", headers=headers)
        headers["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'"
        return Response(html_export(bundle, metrics), media_type="text/html", headers=headers)

    return router
