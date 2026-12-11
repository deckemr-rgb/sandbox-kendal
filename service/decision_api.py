"""Router v4 untuk FlowLedger per run, lembar pertimbangan, ulasan, ekspor, koreksi warga dan penelusuran angka.

`decision_router(json_body)` memakai prefix /v4/kendal. Penyusun lembar (KS-26) dipanggil lewat adaptor tipis;
tanpa fungsinya, lembar berstatus aman `verifikasi_lapangan` dengan penghalang `modul_keputusan_belum_tersedia`.
Semua format ekspor dibangun dari SATU paket hasil yang sama (hash paket tercantum di tiap format).
"""

import csv
from datetime import date, datetime, timedelta
from html import escape
import io
import os

from fastapi import APIRouter, Request
from fastapi.responses import Response

from kendal import contract_v4
from kendal.contract import canonical_json
from kendal.regional import chain as regional_chain
from kendal.regional.flow_ledger import CrossStageSumForbidden, FlowLedgerError, sum_flows

from .facility_api import v4_store
from .kendal_api import NO_STORE, _json, _require_local
from .store import ApiError
from .v4_schema import (CORRECTION_ROLES, PUBLIC_ROLES, REVIEW_ROLES, SHEET_ROLES, WRITE_ROLES, request_hash,
                        require_role, role_of, scan_personal, slug, suppress_small, validate)
from .v4_store import now

DISCLAIMER = ("Hasil ini bukan persetujuan resmi dan bukan pengganti kajian resmi. "
              "Inventaris OSM tak lengkap bila validasi silang tidak ada.")
OSM_ATTRIBUTION = "© OpenStreetMap contributors (https://www.openstreetmap.org/copyright)"
BANNER = "ILUSTRATIF — bukti sintetis atau diestimasi"
FORMATS = ("json", "csv", "html")
SHEET_ENTRIES = ("compose_sheet", "build_sheet", "draft_sheet")


def _require_run(store, run_id):
    if store.latest("run", run_id) is None:
        raise ApiError(404, "run_not_found", "Run tidak ditemukan.", {"run_id": run_id})


def _flows_of(store, run_id):
    return [row for row in store.latest_all("flows") if row["key"].startswith(run_id + ":")]


def compose_sheet(store, run_id, sheet_id, revision, body):
    import kendal.decision as module

    diagnosis = next((r["payload"]["result"] for r in store.latest_all("diagnosis")
                      if r["key"] == run_id and r["payload"].get("result")), None)
    options = diagnosis["options"] if diagnosis else []
    policy = diagnosis["policy_version"] if diagnosis else "belum_ditetapkan"
    for name in SHEET_ENTRIES:
        function = getattr(module, name, None)
        if function is not None:
            sheet = dict(function({"run_id": run_id, "inputs": body["inputs"], "options": options,
                                   "follow_ups": body["follow_ups"]}),
                         sheet_id=sheet_id, run_id=run_id, revision=revision,
                         requested_decision=body["requested_decision"], follow_ups=body["follow_ups"])
            if not contract_v4.schema_errors("DecisionSheet", sheet, api=True):
                return sheet
    status = module.decide_status({"run_id": run_id, "inputs": body["inputs"]})
    reason = (status.get("diagnostics") or {}).get("reason_codes", ["BELUM_DIIMPLEMENTASIKAN"])[0]
    return {"sheet_id": sheet_id, "run_id": run_id, "revision": revision,
            "requested_decision": body["requested_decision"], "status": "verifikasi_lapangan",
            "status_basis": [{"rule": "modul_keputusan_belum_tersedia", "metric_id": None,
                              "detail": f"aturan status belum dapat dijalankan ({reason})"}],
            "mode": "illustrative", "illustrative_reasons": ["modul keputusan belum tersedia"],
            "safe_next_steps": ["verifikasi bukti penentu di lapangan"],
            "blockers": ["modul_keputusan_belum_tersedia"], "options": options, "affected_parties": [],
            "reversal_evidence": [], "authority": "belum_ditetapkan", "follow_ups": body["follow_ups"],
            "objections": [], "realization_plan": None, "policy_version": policy}


def process_sheet_view(store, sheet_id, revision=None):
    rows = store.history("sheet", sheet_id)
    if not rows:
        raise ApiError(404, "sheet_not_found", "Lembar tidak ditemukan.")
    if revision is None:
        return rows[-1]
    for row in rows:
        if row["revision"] == revision:
            return row
    raise ApiError(404, "sheet_not_found", "Revisi lembar tidak ditemukan.", {"revision": str(revision)})


def build_package(store, row, role):
    """Paket hasil tunggal untuk semua format. Ekspor umum: sel kecil ditekan dan teks bebas dikeluarkan."""
    sheet = row["payload"]["sheet"]
    public = role in PUBLIC_ROLES
    shown = suppress_small(sheet) if public else dict(sheet)
    if public:
        shown["objections"] = []
        shown.pop("inputs", None)
    package = {"sheet": shown, "sheet_id": sheet["sheet_id"], "revision": sheet["revision"],
               "illustrative_banner": BANNER if sheet["mode"] == "illustrative" else None,
               "disclaimer": DISCLAIMER, "attribution": OSM_ATTRIBUTION,
               "sources": [], "data_version": {"policy_version": sheet["policy_version"], "at": row["at"]},
               "audience": "umum" if public else role}
    package["package_hash"] = request_hash(package)
    return package


def render(package, fmt):
    sheet = package["sheet"]
    if fmt == "json":
        text = canonical_json(package)
        return (text.decode("utf-8") if isinstance(text, bytes) else text), "application/json"
    if fmt == "csv":
        out = io.StringIO()
        writer = csv.writer(out, lineterminator="\n")
        writer.writerow(["field", "value"])
        for key in ("sheet_id", "run_id", "revision", "requested_decision", "status", "mode", "policy_version",
                    "authority"):
            writer.writerow([key, sheet[key]])
        for key in ("blockers", "safe_next_steps", "illustrative_reasons", "affected_parties"):
            writer.writerow([key, "; ".join(map(str, sheet[key]))])
        for option in sheet["options"]:
            writer.writerow(["option", f"{option['alt_id']}|{option['kind']}|{option['relocation']}"])
        for line in (package["disclaimer"], package["attribution"], "package_hash=" + package["package_hash"]):
            writer.writerow(["catatan", line])
        return "﻿" + out.getvalue(), "text/csv; charset=utf-8"
    banner = f'<p class="banner"><strong>{escape(package["illustrative_banner"])}</strong></p>' \
        if package["illustrative_banner"] else ""
    rows = "".join(f"<tr><th>{escape(k)}</th><td>{escape(str(sheet[k]))}</td></tr>" for k in
                   ("sheet_id", "run_id", "revision", "requested_decision", "status", "mode", "policy_version",
                    "authority"))
    options = "".join(f"<li>{escape(o['alt_id'])} ({escape(o['kind'])}, relokasi {escape(o['relocation'])})</li>"
                      for o in sheet["options"])
    lists = "".join(f"<h2>{escape(k)}</h2><ul>" + "".join(f"<li>{escape(str(v))}</li>" for v in sheet[k]) + "</ul>"
                    for k in ("blockers", "safe_next_steps", "illustrative_reasons"))
    html = ("<!doctype html><html lang=\"id\"><head><meta charset=\"utf-8\">"
            f"<title>Lembar pertimbangan {escape(sheet['sheet_id'])}</title>"
            "<style>body{font:14px sans-serif;margin:2em}th{text-align:left;padding-right:1em}"
            ".banner{border:2px solid #b00;padding:.5em}@media print{a{color:inherit}}</style></head><body>"
            f"<h1>Lembar pertimbangan</h1>{banner}<table>{rows}</table>{lists}<h2>Opsi</h2><ul>{options}</ul>"
            f"<p>{escape(package['disclaimer'])}</p>"
            "<p>© <a href=\"https://www.openstreetmap.org/copyright\">OpenStreetMap contributors</a></p>"
            f"<p><small>paket {escape(package['package_hash'])}</small></p></body></html>")
    return html, "text/html; charset=utf-8"


def decision_router(json_body):
    router = APIRouter(prefix="/v4/kendal")

    @router.post("/runs/{run_id}/flows", status_code=201)
    async def add_flows(request: Request, run_id: str):
        _require_local(request)
        require_role(request, WRITE_ROLES, "mencatat aliran")
        body = await json_body(request)
        if not isinstance(body, dict):
            raise ApiError(422, "invalid_input", "Isian tidak sah.", {"$": "objek JSON diperlukan"})
        try:
            result = regional_chain.run_flows(body)
        except FlowLedgerError as error:
            raise ApiError(422, "invalid_input", "Isian tidak sah.", {"flows": str(error)[:200]}) from None
        store = v4_store(request)
        digest = request_hash(body)
        if store.latest("run", run_id) is None:
            store.append("run", run_id, {"source": "flows"})
        key = f"{run_id}:{body['channel']}"
        row, created = store.idempotent("flows", key, digest, lambda: result)
        return _json({"run_id": run_id, "channel": body["channel"], "status": result["status"],
                      "flow_count": len(result["flows"]), "idempotent_replay": not created}, status=201)

    @router.get("/runs/{run_id}/flows")
    def get_flows(request: Request, run_id: str, phase_id: str | None = None, payee: str | None = None,
                  channel: str | None = None, aggregate: str | None = None):
        _require_local(request)
        store = v4_store(request)
        _require_run(store, run_id)
        flows = [f for row in _flows_of(store, run_id) for f in row["payload"]["flows"]]
        flows = [f for f in flows if (phase_id is None or f["phase_id"] == phase_id)
                 and (payee is None or f["payee"] == payee) and (channel is None or f["channel"] == channel)]
        if aggregate == "sum":
            try:
                return _json({"run_id": run_id, "aggregate": {"value": sum_flows(flows), "count": len(flows)}})
            except CrossStageSumForbidden:
                raise ApiError(422, "cross_stage_sum_forbidden", "Agregat lintas kanal atau tahap ditolak.",
                               {"flows": "cross_stage"}, run_id=run_id) from None
            except FlowLedgerError as error:
                raise ApiError(422, "invalid_input", "Isian tidak sah.", {"flows": str(error)[:200]}) from None
        elif aggregate is not None:
            raise ApiError(422, "invalid_input", "Isian tidak sah.", {"aggregate": "hanya sum"})
        by_id = {f["flow_id"]: f for f in flows}
        reconciliation = [{"flow_id": f["flow_id"], "parent_flow_id": f.get("parent_flow_id"),
                           "child_base_equals_parent_value":
                               None if f.get("parent_flow_id") is None else (
                                   f["parent_flow_id"] in by_id and by_id[f["parent_flow_id"]]["value"] == f["base_value"])}
                          for f in flows]
        return _json({"run_id": run_id, "flows": flows, "reconciliation": reconciliation,
                      "cross_stage_sum_forbidden": True})

    @router.get("/runs/{run_id}/numbers/{metric_id}/trace")
    def trace(request: Request, run_id: str, metric_id: str):
        _require_local(request)
        store = v4_store(request)
        _require_run(store, run_id)
        if metric_id not in {m["metric_id"] for m in contract_v4.metrics()}:
            raise ApiError(404, "metric_not_found", "Metrik tidak ada di katalog v4.", {"metric_id": metric_id})
        steps = [step[1] for step in regional_chain.CHAIN_STEPS]
        for row in _flows_of(store, run_id):
            values = row["payload"].get("values", {})
            if metric_id in values:
                index = steps.index(metric_id)
                trail = row["payload"]["flows"][:index + 1]
                return _json({"run_id": run_id, "metric_id": metric_id, "value": values[metric_id],
                              "status": "illustrative" if row["payload"].get("illustrative") else "computed",
                              "reason_codes": [], "trail": trail,
                              "evidence_ids": sorted({e for f in trail for e in f["evidence_ids"]}),
                              "formula": "nilai induk x rasio pada tiap langkah (FlowLedger)"})
        return _json({"run_id": run_id, "metric_id": metric_id, "value": None, "status": "missing_input",
                      "reason_codes": ["metrik_belum_tertelusur_untuk_run"], "trail": [], "evidence_ids": [],
                      "formula": None})

    @router.post("/decision-sheets", status_code=201)
    async def post_sheet(request: Request):
        _require_local(request)
        require_role(request, SHEET_ROLES, "menyusun lembar pertimbangan")
        body = validate("DecisionSheetRequest", await json_body(request))
        store = v4_store(request)
        _require_run(store, body["run_id"])
        digest = request_hash(body)
        sheet_id = slug("lembar", request_hash(["lembar", body["run_id"]]))
        latest = store.latest("sheet", sheet_id)
        if latest is not None and latest["request_hash"] == digest:
            return _json(latest["payload"]["sheet"], status=200)
        revision = (latest["revision"] if latest else 0) + 1
        sheet = compose_sheet(store, body["run_id"], sheet_id, revision, body)
        row = store.append("sheet", sheet_id, {"sheet": sheet, "inputs": body["inputs"]},
                           request_hash=digest, expected_revision=latest["revision"] if latest else 0)
        return _json(row["payload"]["sheet"], status=201)

    @router.get("/decision-sheets/{sheet_id}")
    def get_sheet(request: Request, sheet_id: str, revision: int | None = None):
        _require_local(request)
        return _json(process_sheet_view(v4_store(request), sheet_id, revision)["payload"]["sheet"])

    @router.get("/decision-sheets/{sheet_id}/reviews")
    def list_reviews(request: Request, sheet_id: str):
        _require_local(request)
        require_role(request, SHEET_ROLES, "riwayat ulasan")
        store = v4_store(request)
        process_sheet_view(store, sheet_id)
        return _json({"reviews": [r["payload"] for r in store.history("review", sheet_id)]})

    @router.post("/decision-sheets/{sheet_id}/reviews", status_code=201)
    async def post_review(request: Request, sheet_id: str):
        _require_local(request)
        role = require_role(request, REVIEW_ROLES, "menelaah lembar")
        body = validate("ReviewRequest", await json_body(request))
        if body["role"] != role:
            raise ApiError(403, "forbidden_role", "Peran pada isi tidak cocok dengan peran sesi.")
        scan_personal(body["reason"], "reason")
        store = v4_store(request)
        sheet = process_sheet_view(store, sheet_id)
        if body["expected_revision"] != sheet["revision"]:
            raise ApiError(409, "revision_conflict", "Revisi lembar sudah berubah.", {"expected_revision": "stale"})
        digest = request_hash([sheet_id, body])
        existing = store.by_hash("review", digest)
        if existing is not None:
            return _json(existing["payload"], status=201)
        review_id = slug("tinjau", digest)
        record = {"review_id": review_id, "sheet_id": sheet_id, "revision": body["expected_revision"],
                  "role": role, "decision": body["decision"], "reason": body["reason"], "at": now()}
        store.append("review", sheet_id, record, request_hash=digest)
        return _json(record, status=201)

    @router.get("/decision-sheets/{sheet_id}/export/{format}")
    def export(request: Request, sheet_id: str, format: str, revision: int | None = None, raw: bool = False):
        _require_local(request)
        if format not in FORMATS:
            raise ApiError(404, "export_format_not_found", "Pilih format json, csv atau html.")
        role = role_of(request)
        store = v4_store(request)
        row = process_sheet_view(store, sheet_id, revision)
        package = build_package(store, row, role)
        body, media = render(package, format)
        retention = os.environ.get("SANDBOX_DOWNLOAD_RETENTION_DAYS") or contract_v4.default("download_retention_days")
        until = (date.today() + timedelta(days=int(retention))).isoformat() if retention else None
        store.append("download_log", sheet_id, {
            "export_id": slug("unduh", request_hash([sheet_id, row["revision"], format, now(), role])),
            "role": role, "run_id": row["payload"]["sheet"]["run_id"], "format": format, "at": now(),
            "retention_until": until,
            "retention_reason": None if until else "download_retention_days_missing_input"})
        if raw or format == "csv":
            return Response(body, media_type=media.split(";")[0], headers=NO_STORE | {
                "Content-Disposition": f'attachment; filename="{sheet_id}-r{row["revision"]}.{format}"',
                "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox"})
        return _json({"sheet_id": sheet_id, "revision": row["revision"], "format": format,
                      "content_type": media, "illustrative_banner": package["illustrative_banner"], "body": body})

    @router.post("/corrections", status_code=201)
    async def post_correction(request: Request):
        _require_local(request)
        require_role(request, CORRECTION_ROLES, "menerima koreksi warga (hanya via fasilitator)")
        body = validate("CorrectionRequest", await json_body(request))
        scan_personal(body["text"], "text")
        store = v4_store(request)
        digest = request_hash(body)
        key = slug("koreksi", digest)
        row, created = store.idempotent("correction", key, digest, lambda: {
            "correction_id": key, "submitted_via": body["submitted_via"], "subject_ref": body["subject_ref"],
            "status": "diterima", "referenced_in_sheet": None, "at": now(), "text": body["text"]})
        public = {k: v for k, v in row["payload"].items() if k != "text"}
        return _json(public, status=201 if created else 200)

    @router.get("/corrections/{correction_id}")
    def get_correction(request: Request, correction_id: str):
        _require_local(request)
        require_role(request, WRITE_ROLES, "melihat koreksi")
        row = v4_store(request).latest("correction", correction_id)
        if row is None:
            raise ApiError(404, "correction_not_found", "Koreksi tidak ditemukan.")
        return _json({k: v for k, v in row["payload"].items() if k != "text"})

    return router
