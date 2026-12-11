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
import re

from fastapi import APIRouter, Request
from fastapi.responses import Response

from kendal import contract_v4
from kendal.contract import canonical_json
from kendal.decision import (RevisionConflict, compare_realization, make_review, realization_record,
                             trace_figure)
from kendal.regional import chain as regional_chain
from kendal.regional.flow_ledger import CrossStageSumForbidden, FlowLedgerError, sum_flows

from .facility_api import load_registry, v4_store
from .kendal_api import NO_STORE, _json, _require_local
from .store import ApiError
from .v4_schema import (CORRECTION_ROLES, PUBLIC_ROLES, REVIEW_ROLES, SHEET_ROLES, WRITE_ROLES, request_hash,
                        require_role, role_of, scan_personal, slug, suppress_public, validate)
from .v4_store import now

MAX_UNIT = 32
DECIMAL = re.compile(r"-?[0-9]{1,15}(\.[0-9]{1,15})?")
DISCLAIMER = ("Hasil ini bukan persetujuan resmi dan bukan pengganti kajian resmi. "
              "Inventaris OSM tak lengkap bila validasi silang tidak ada.")
OSM_ATTRIBUTION = "© OpenStreetMap contributors (https://www.openstreetmap.org/copyright)"
BANNER = "ILUSTRATIF — bukti sintetis atau diestimasi"
FORMATS = ("json", "csv", "html")


def _require_run(store, run_id):
    if store.latest("run", run_id) is None:
        raise ApiError(404, "run_not_found", "Run tidak ditemukan.", {"run_id": run_id})


def _flows_of(store, run_id):
    return [row for row in store.latest_all("flows") if row["key"].startswith(run_id + ":")]


def run_dict(store, run_id):
    """Kamus run untuk modul keputusan: run v4 tersimpan, alternatifnya, dan aliran yang tercatat."""
    row = store.latest("run", run_id)
    run = dict(row["payload"]) if row else {}
    run["run_id"] = run_id
    if not run.get("alternatives"):
        diagnosis = next((r["payload"]["result"] for r in store.latest_all("diagnosis")
                          if r["key"] == run_id and r["payload"].get("result")), None)
        run["alternatives"] = diagnosis["options"] if diagnosis else []
    flows = [f for r in _flows_of(store, run_id) for f in r["payload"].get("flows", [])]
    if flows:
        run["flows"] = flows
    return run


def compose_sheet(store, run_id, sheet_id, revision, body):
    from kendal.decision import compose_sheet as compose

    run = run_dict(store, run_id)
    try:
        return compose(run, body["inputs"], body["requested_decision"], body["follow_ups"],
                       sheet_id=sheet_id, revision=revision, authority=run.get("authority"),
                       parameters=run.get("parameters"))
    except ValueError as error:
        raise ApiError(422, "invalid_input", "Isian tidak sah.", {"inputs": str(error)[:240]}) from None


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


UNCLEAR_LICENSES = ("", "tidak_jelas", "unknown", "tidak diketahui", "none")


def lineage(store, sheet):
    """(data_version, sources, attribution, alasan) dari alternatif/run yang dipakai lembar dan snapshot fasilitas.

    Atribusi hanya dari lisensi sumber yang benar-benar dipakai; lineage tak diketahui -> sources kosong dengan alasan."""
    run = run_dict(store, sheet["run_id"])
    diagnosis = next((r["payload"].get("result") for r in store.latest_all("diagnosis")
                      if r["key"] == sheet["run_id"] and r["payload"].get("result")), None) or {}
    snapshot_id = run.get("snapshot_id") or diagnosis.get("snapshot_id")
    version = {"snapshot_id": snapshot_id, "rule_version": run.get("rule_version") or diagnosis.get("rule_version"),
               "policy_version": sheet["policy_version"], "data_date": None}
    sources, reason = [], None
    if snapshot_id is None:
        reason = "lineage_data_tidak_diketahui: run tidak membawa snapshot_id"
    else:
        try:
            registry = load_registry(snapshot_id)
        except ApiError:
            registry = None
            reason = f"lineage_data_tidak_diketahui: snapshot {snapshot_id} bukan snapshot fasilitas lokal"
        if registry is not None:
            for source in registry.sources.values():
                license_ = str(source.get("license") or "").strip()
                if license_.lower() in UNCLEAR_LICENSES:
                    continue  # lisensi tidak jelas dikecualikan dari ekspor
                sources.append({"source_id": source["source_id"], "title": source.get("title"),
                                "accessed_date": source.get("accessed_date"), "license": license_,
                                "publisher": source.get("publisher") or source.get("penerbit")})
            sources.sort(key=lambda s: s["source_id"])
            dates = [s["accessed_date"] for s in sources if s["accessed_date"]]
            version["data_date"] = max(dates) if dates else None
            if not sources:
                reason = "tidak_ada_sumber_berlisensi_jelas_pada_snapshot"
    attribution, seen = [], set()
    for s in sources:
        text = f"{s['title']} " + (f"({s['publisher']}) " if s["publisher"] else "") + f"- lisensi {s['license']}"
        if "odbl" in s["license"].lower() or "openstreetmap" in (s["title"] or "").lower():
            text = OSM_ATTRIBUTION
        if text not in seen:
            seen.add(text)
            attribution.append(text)
    return version, sources, attribution, reason


def build_package(store, row, role):
    """Paket hasil tunggal untuk semua format. Ekspor umum: sel kecil ditekan dan teks bebas dikeluarkan.

    `package_hash` dihitung dari konten saja: waktu sisip disimpan di `generated_at` di luar hash."""
    sheet = row["payload"]["sheet"]
    public = role in PUBLIC_ROLES
    shown = suppress_public(sheet) if public else dict(sheet)
    if public:
        shown["objections"] = []
        shown.pop("inputs", None)
    version, sources, attribution, reason = lineage(store, sheet)
    package = {"sheet": shown, "sheet_id": sheet["sheet_id"], "revision": sheet["revision"],
               "illustrative_banner": BANNER if sheet["mode"] == "illustrative" else None,
               "disclaimer": DISCLAIMER, "attribution": attribution, "sources": sources,
               "sources_reason": reason, "data_version": version,
               "audience": "umum" if public else role}
    package["package_hash"] = request_hash(package)
    package["generated_at"] = row["at"]
    return package


def _cell(value):
    """Cegah injeksi rumus CSV: sel string berawalan = + - @ TAB atau CR diberi awalan apostrof."""
    if isinstance(value, str) and value[:1] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + value
    return value


def render(package, fmt):
    sheet = package["sheet"]
    if fmt == "json":
        text = canonical_json(package)
        return (text.decode("utf-8") if isinstance(text, bytes) else text), "application/json"
    if fmt == "csv":
        out = io.StringIO()
        writer = csv.writer(out, lineterminator="\n")
        write = lambda *cells: writer.writerow([_cell(c) for c in cells])  # noqa: E731
        write("field", "value")
        for key in ("sheet_id", "run_id", "revision", "requested_decision", "status", "mode", "policy_version",
                    "authority"):
            write(key, sheet[key])
        for key in ("blockers", "safe_next_steps", "illustrative_reasons", "affected_parties", "reversal_evidence"):
            write(key, "; ".join(map(str, sheet[key])))
        for basis in sheet["status_basis"]:
            write("status_basis", f"{basis['rule']}: {basis['detail']}")
        for follow in sheet["follow_ups"]:
            write("follow_up", f"{follow['owner']} (jatuh tempo {follow['due']})")
        for option in sheet["options"]:
            write("option", f"{option['alt_id']}|{option['kind']}|{option['relocation']}")
        for source in package["sources"]:
            write("sumber", f"{source['title']} | {source['accessed_date']} | {source['license']}")
        for line in (package["disclaimer"], *package["attribution"], package["sources_reason"] or "",
                     "package_hash=" + package["package_hash"]):
            if line:
                write("catatan", line)
        return "\ufeff" + out.getvalue(), "text/csv; charset=utf-8"

    def ul(items):
        return "<ul>" + "".join(f"<li>{escape(str(i))}</li>" for i in items) + "</ul>"

    banner = f'<p class="banner"><strong>{escape(package["illustrative_banner"])}</strong></p>' \
        if package["illustrative_banner"] else ""
    rows = "".join(f"<tr><th>{escape(k)}</th><td>{escape(str(sheet[k]))}</td></tr>" for k in
                   ("sheet_id", "run_id", "revision", "requested_decision", "status", "mode", "policy_version",
                    "authority"))
    version = package["data_version"]
    meta = (f"<p>Tanggal data: {escape(str(version['data_date'] or 'tidak diketahui'))}; snapshot: "
            f"{escape(str(version['snapshot_id']))}; aturan: {escape(str(version['rule_version']))}; kebijakan: "
            f"{escape(str(version['policy_version']))}; disusun: {escape(str(package['generated_at']))}</p>")
    basis = ul(f"{b['rule']}: {b['detail']}" for b in sheet["status_basis"])
    follow = ul(f"{f['owner']} (jatuh tempo {f['due']})" for f in sheet["follow_ups"])
    options = ul(f"{o['alt_id']} ({o['kind']}, relokasi {o['relocation']})" for o in sheet["options"])
    lists = "".join(f"<h2>{escape(k)}</h2>{ul(sheet[k])}" for k in
                    ("blockers", "safe_next_steps", "illustrative_reasons", "affected_parties", "reversal_evidence"))
    sources = ul(f"{s['title']} - diakses {s['accessed_date']} - lisensi {s['license']}"
                 + (f" - {s['publisher']}" if s["publisher"] else "") for s in package["sources"])
    reason = f"<p>{escape(package['sources_reason'])}</p>" if package["sources_reason"] else ""
    attribution = "".join(
        ('<p>&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a></p>'
         if line == OSM_ATTRIBUTION else f"<p>{escape(line)}</p>") for line in package["attribution"])
    html = ("<!doctype html><html lang=\"id\"><head><meta charset=\"utf-8\">"
            f"<title>Lembar pertimbangan {escape(sheet['sheet_id'])}</title>"
            "<style>body{font:14px sans-serif;margin:2em}th{text-align:left;padding-right:1em}"
            ".banner{border:2px solid #b00;padding:.5em}@media print{a{color:inherit}}</style></head><body>"
            f"<h1>Lembar pertimbangan</h1>{banner}{meta}<table>{rows}</table>"
            f"<h2>status_basis</h2>{basis}<h2>follow_ups</h2>{follow}{lists}<h2>Opsi</h2>{options}"
            f"<h2>Sumber data</h2>{sources}{reason}{attribution}<p>{escape(package['disclaimer'])}</p>"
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
                flows = row["payload"]["flows"]
                step_flow = flows[steps.index(metric_id)]
                figure = {"value": values[metric_id], "parent": step_flow["flow_id"], "source_ids": [],
                          "assumptions": [f"{metric_id} = nilai aliran {step_flow['flow_id']}"]}
                trail = trace_figure({"flows": flows, "figures": {metric_id: figure}}, metric_id)
                return _json({"run_id": run_id, "metric_id": metric_id, "value": values[metric_id],
                              "status": "illustrative" if row["payload"].get("illustrative") else "computed",
                              "reason_codes": [], "trail": trail,
                              "evidence_ids": sorted({s for n in trail for s in n["source_ids"]}),
                              "formula": "nilai induk x rasio pada tiap langkah (FlowLedger)"})
        return _json({"run_id": run_id, "metric_id": metric_id, "value": None, "status": "missing_input",
                      "reason_codes": ["metrik_belum_tertelusur_untuk_run"], "trail": [], "evidence_ids": [],
                      "formula": None})

    @router.post("/runs", status_code=201)
    async def create_run(request: Request):
        """Run v4 dari alternatif tersimpan: {alt_ids, proposed_alt_id?, parameters?, evidence?, authority?}."""
        _require_local(request)
        require_role(request, WRITE_ROLES, "membuat run")
        body = await json_body(request)
        fields = {}
        if not isinstance(body, dict):
            raise ApiError(422, "invalid_input", "Isian tidak sah.", {"$": "objek JSON diperlukan"})
        ids = body.get("alt_ids")
        if not isinstance(ids, list) or not ids or not all(isinstance(i, str) and i for i in ids):
            fields["alt_ids"] = "daftar alt_id tidak kosong diperlukan"
        for name in ("parameters", "evidence"):
            if name in body and not isinstance(body[name], dict):
                fields[name] = "objek diperlukan"
        if body.get("proposed_alt_id") not in (None, *(ids if isinstance(ids, list) else [])):
            fields["proposed_alt_id"] = "harus salah satu alt_ids"
        extra = set(body) - {"alt_ids", "proposed_alt_id", "parameters", "evidence", "authority", "relocation"}
        fields.update({k: "tidak dikenal" for k in sorted(extra)})
        if fields:
            raise ApiError(422, "invalid_input", "Isian tidak sah.", fields)
        store = v4_store(request)
        rows = []
        for alt_id in ids:
            row = store.latest("alternative", alt_id)
            if row is None:
                raise ApiError(404, "alternative_not_found", "Alternatif tidak ditemukan.", {"alt_ids": alt_id})
            rows.append(row["payload"])
        locks = {(r.get("snapshot_id"), r.get("rule_version"), r.get("policy_version")) for r in rows}
        if len(locks) != 1 or None in next(iter(locks)):
            raise ApiError(422, "invalid_input", "Isian tidak sah.",
                           {"alt_ids": "alternatif harus berasal dari snapshot, aturan dan kebijakan yang sama"})
        snapshot_id, rule_version, policy_version = next(iter(locks))
        digest = request_hash(body)
        run_id = slug("run", digest)
        run = {"source": "alternatives", "alt_ids": ids, "snapshot_id": snapshot_id, "rule_version": rule_version,
               "policy_version": policy_version, "alternatives": [r["alternative"] for r in rows],
               "proposed_alt_id": body.get("proposed_alt_id"), "parameters": body.get("parameters") or {},
               "evidence": body.get("evidence") or {}, "authority": body.get("authority"),
               "relocation": any(r["alternative"]["relocation"] == "berpotensi" for r in rows)}
        row, created = store.idempotent("run", run_id, digest, lambda: run)
        return _json({"run_id": run_id, "alt_ids": ids, "snapshot_id": snapshot_id, "rule_version": rule_version,
                      "policy_version": policy_version, "status": "ready", "idempotent_replay": not created},
                     status=201 if created else 200)

    @router.post("/realizations", status_code=201)
    async def post_realization(request: Request):
        """Catatan realisasi (K17): {sheet_id, metric_id, target, unit, realized?, recorded_at?} dan pembandingannya."""
        _require_local(request)
        require_role(request, WRITE_ROLES, "mencatat realisasi")
        body = await json_body(request)
        if not isinstance(body, dict):
            raise ApiError(422, "invalid_input", "Isian tidak sah.", {"$": "objek JSON diperlukan"})
        fields = {}
        for name in ("sheet_id", "metric_id", "unit"):
            if not isinstance(body.get(name), str) or not body[name].strip():
                fields[name] = "teks wajib"
        if isinstance(body.get("unit"), str) and (len(body["unit"]) > MAX_UNIT or not body["unit"].isprintable()):
            fields["unit"] = f"maksimal {MAX_UNIT} karakter tercetak"
        for name in ("target", "realized"):
            value = body.get(name)
            if value is None and name == "realized":
                continue
            if isinstance(value, bool) or not isinstance(value, (str, int)) or not DECIMAL.fullmatch(str(value)):
                fields[name] = "bilangan desimal biasa diperlukan (tanpa eksponen/spasi/NaN, maksimal 15 digit bulat)"
        recorded = body.get("recorded_at")
        if recorded is not None:
            try:
                if not isinstance(recorded, str) or len(recorded) > 40:
                    raise ValueError
                datetime.fromisoformat(recorded)
            except ValueError:
                fields["recorded_at"] = "tanggal ISO 8601 diperlukan"
        if fields:
            raise ApiError(422, "invalid_input", "Isian tidak sah.", fields)
        body = dict(body, target=str(body["target"]), realized=None if body.get("realized") is None
                    else str(body["realized"]))
        store = v4_store(request)
        sheet = process_sheet_view(store, body["sheet_id"])["payload"]["sheet"]
        if body["metric_id"] not in {m["metric_id"] for m in contract_v4.metrics()}:
            raise ApiError(404, "metric_not_found", "Metrik tidak ada di katalog v4.", {"metric_id": body["metric_id"]})
        record = realization_record(sheet, body["metric_id"], body["target"], body["unit"],
                                    realized=body.get("realized"), recorded_at=body.get("recorded_at") or now())
        digest = request_hash(record)
        row, created = store.idempotent("realization", slug("realisasi", digest), digest, lambda: record)
        return _json({"record": row["payload"], "comparison": compare_realization(row["payload"]),
                      "idempotent_replay": not created}, status=201)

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
        store = v4_store(request)
        row = process_sheet_view(store, sheet_id, revision)
        role = role_of(request)
        return _json(build_package(store, row, role)["sheet"] if role in PUBLIC_ROLES
                     else row["payload"]["sheet"])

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
        digest = request_hash([sheet_id, body])
        existing = store.by_hash("review", digest)
        if existing is not None and body["expected_revision"] == sheet["revision"]:
            return _json(existing["payload"], status=201)
        try:
            record = make_review(sheet["payload"]["sheet"], role, body["decision"], body["reason"], now(),
                                 slug("tinjau", digest), body["expected_revision"])
        except RevisionConflict:
            raise ApiError(409, "revision_conflict", "Revisi lembar sudah berubah.",
                           {"expected_revision": "stale"}) from None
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
