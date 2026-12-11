"""Router v4 untuk diagnosis, perbandingan tapak, uji hunian, handoff dan selisih versi tapak.

`diagnosis_router(json_body)` memakai prefix /v4/kendal. Diagnosis tingkat tinggi (KS-22) dipanggil lewat adaptor
tipis: bila fungsinya belum ada, hasil sah berstatus `missing_input` dengan alasan, bukan angka karangan.
"""

from fastapi import APIRouter, BackgroundTasks, Request
from starlette.concurrency import run_in_threadpool

from kendal import contract_v4
from kendal.siting import check_housing, diff_versions, prefer

from .facility_api import v4_store
from .kendal_api import _json, _require_local
from .store import ApiError
from .v4_schema import (HOUSING_ROLES, PUBLIC_ROLES, WRITE_ROLES, request_hash, require_role, role_of, slug,
                        suppress_public, validate)
from .v4_store import JOB_LEASE_SECONDS



def _fallback(run_id, body, reason="BELUM_DIIMPLEMENTASIKAN"):
    causes = [{"zone_id": zone, "family_id": family, "cause_code": "penyebab_belum_dapat_ditentukan",
               "missing_fields": ["modul_diagnosis"], "measured": None, "comparator": None,
               "data_quality": "tidak_ada"} for zone in body["zone_ids"] for family in body["family_ids"]]
    return {"diagnosis_id": run_id, "snapshot_id": body["snapshot_id"], "zone_ids": body["zone_ids"],
            "family_ids": body["family_ids"], "rule_version": body["rule_version"],
            "policy_version": body["policy_version"], "mode": body["mode"], "status": "missing_input",
            "gaps": [], "causes": causes, "options": [], "priority_list": [],
            "held_indicators": [{"indicator_id": "diagnosis", "reason_codes": [reason]}],
            "evidence": [], "data_quality": "tidak_ada"}


def supply_report(body):
    """Ketersediaan data lokal untuk diagnosis (tanpa angka): penduduk desa KS-16 dan pita umur sasaran.

    Penduduk per desa (`kendal.data.penduduk.load_desa_population`) berlabel estimasi, jadi hasil turunannya
    illustrative. Kebutuhan per keluarga memerlukan pita umur sasaran yang belum ditetapkan pemilik dan akses
    efektif memerlukan kecepatan jalan yang masih `missing_input`; keduanya tidak dikarang, sehingga sel
    zona x keluarga tidak membawa kelompok dan kesenjangannya `missing_input` dengan alasan.
    """
    try:
        from kendal.data.penduduk import load_desa_population
        load_desa_population()
        population = {"status": "tersedia_estimasi", "reason_codes": []}
    except (ImportError, FileNotFoundError, OSError, ValueError) as error:
        population = {"status": "missing_input", "reason_codes": ["penduduk_desa_tidak_tersedia",
                                                                  type(error).__name__]}
    return {"population": population,
            "need": {"status": "missing_input", "reason_codes": ["pita_umur_sasaran_per_keluarga_belum_ditetapkan"]},
            "access": {"status": "missing_input", "reason_codes": ["kecepatan_jalan_belum_ditetapkan"]},
            "empty_zones": list(body["zone_ids"])}


def supply_data(body):
    """Masukan `diagnose`: kosong dengan alasan (lihat `supply_report`), bukan data karangan."""
    return {"zones": {}, "profiles": {}, "target_indicators": {}, "evidence": [body["snapshot_id"]]}


def compute_diagnosis(run_id, body):
    from kendal.diagnosis import diagnose

    try:
        result = diagnose(dict(body), supply_data(body), diagnosis_id=run_id)
    except Exception as error:
        return _fallback(run_id, body, f"GALAT_{type(error).__name__}".upper())
    if contract_v4.schema_errors("Diagnosis", result, api=True):
        return _fallback(run_id, body, "HASIL_MODUL_TIDAK_SESUAI_KONTRAK")
    return result


def process_diagnosis(store, run_id, *, lease_seconds=JOB_LEASE_SECONDS):
    """Hitung diagnosis setelah klaim atomik (satu pemenang); polling `running` tidak menghitung ulang."""
    claimed = store.claim("diagnosis", run_id, lease_seconds=lease_seconds)
    if claimed is None:
        return store.latest("diagnosis", run_id)
    request = claimed["payload"]["request"]
    try:
        result = compute_diagnosis(run_id, request)
    except Exception as error:  # modul hilir tidak boleh menjatuhkan antrean
        store.append("diagnosis", run_id, {"request": request, "job_status": "failed",
                                           "error": type(error).__name__, "result": None})
        return store.latest("diagnosis", run_id)
    store.append("diagnosis", run_id, {"request": request, "job_status": "done", "result": result,
                                       "supply": supply_report(request)})
    snapshot = {k: result[k] for k in ("snapshot_id", "rule_version", "policy_version")}
    for option in result.get("options", []):
        if store.latest("alternative", option["alt_id"]) is None:
            store.append("alternative", option["alt_id"],
                         {"alternative": option, "facts": {}, "diagnosis_id": run_id, **snapshot})
    return store.latest("diagnosis", run_id)


MAX_KEYS, MAX_DEPTH = 200, 6


def _too_big(value, depth=1, counter=None):
    """True bila JSON melebihi batas jumlah kunci atau kedalaman."""
    counter = counter if counter is not None else [0]
    if depth > MAX_DEPTH:
        return True
    items = value.values() if isinstance(value, dict) else value if isinstance(value, list) else ()
    if isinstance(value, dict):
        counter[0] += len(value)
    return counter[0] > MAX_KEYS or any(_too_big(v, depth + 1, counter) for v in items)


def _alternatives(store, alt_ids):
    found, missing = [], []
    for alt_id in alt_ids:
        row = store.latest("alternative", alt_id)
        (found if row else missing).append(row or alt_id)
    if missing:
        raise ApiError(404, "alternative_not_found", "Alternatif tidak ditemukan.", {"alt_ids": ",".join(missing)})
    return found


def _best(group, indicator):
    values = [a["alternative"]["benefits"][indicator] for a in group if indicator in a["alternative"]["benefits"]]
    return max(values) if values else None


def diagnosis_router(json_body):
    router = APIRouter(prefix="/v4/kendal")

    @router.post("/diagnoses", status_code=202)
    async def post_diagnosis(request: Request, background: BackgroundTasks):
        _require_local(request)
        require_role(request, WRITE_ROLES, "menjalankan diagnosis")
        body = validate("DiagnosisRequest", await json_body(request))
        store = v4_store(request)
        core = {k: v for k, v in body.items() if k != "idempotency_key"}
        digest = request_hash(core)
        key = body.get("idempotency_key")
        run_id = slug("diag", request_hash(["kunci", key]) if key else digest)
        row, created = await run_in_threadpool(lambda: store.idempotent(
            "diagnosis", run_id, digest, lambda: {"request": core, "job_status": "queued", "result": None}))
        if row["payload"]["job_status"] in ("queued", "running"):
            background.add_task(process_diagnosis, store, run_id)
        return _json({"run_id": run_id, "status": "queued", "idempotent_replay": not created}, status=202)

    @router.get("/diagnoses/{diagnosis_id}")
    def get_diagnosis(request: Request, diagnosis_id: str):
        _require_local(request)
        store = v4_store(request)
        row = store.latest("diagnosis", diagnosis_id)
        if row is None:
            raise ApiError(404, "diagnosis_not_found", "Diagnosis tidak ditemukan.")
        if row["payload"]["job_status"] in ("queued", "running"):
            row = process_diagnosis(store, diagnosis_id)  # klaim atomik; running dalam lease: no-op
        payload = row["payload"]
        if payload["job_status"] == "failed":
            raise ApiError(500, "diagnosis_failed", "Diagnosis gagal dihitung.", run_id=diagnosis_id)
        if payload["job_status"] != "done":
            return _json({"run_id": diagnosis_id, "status": payload["job_status"], "idempotent_replay": False},
                         status=202)
        result = payload["result"]
        return _json(suppress_public(result) if role_of(request) in PUBLIC_ROLES else result)

    @router.post("/site-comparisons")
    async def site_comparisons(request: Request):
        _require_local(request)
        body = validate("SiteComparisonRequest", await json_body(request))
        store = v4_store(request)
        alts = _alternatives(store, body["alt_ids"])
        a_group = [a for a in alts if a["payload"]["alternative"]["relocation"] == "tanpa"]
        b_group = [a for a in alts if a["payload"]["alternative"]["relocation"] == "berpotensi"]
        a_group = [a["payload"] for a in a_group]
        b_group = [a["payload"] for a in b_group]
        tolerance = body["tolerance_set"]
        facts = [a["facts"] for a in a_group + b_group]

        def flag(group, key):
            values = [f.get(key) for f in (a["facts"] for a in group)]
            return None if not values or any(v is None for v in values) else all(values)

        delta = {}
        for item in (tolerance or {}).get("items", []):
            a_best, b_best = _best(a_group, item["indicator_id"]), _best(b_group, item["indicator_id"])
            if a_best is not None and b_best is not None:
                delta[item["indicator_id"]] = b_best - a_best
        households = [a["alternative"].get("affected", {}).get("households") for a in b_group]
        known = all(f.get("group_impact_known") is True for f in facts) and bool(facts)
        data = {"tolerance_set": tolerance, "b_candidates_empty": not b_group,
                "a_feasible": flag(a_group, "feasible"), "b_feasible": flag(b_group, "feasible"),
                "group_impact_known": known,
                "a_violates_group_limit": flag(a_group, "violates_group_limit"),
                "b_violates_group_limit": flag(b_group, "violates_group_limit"),
                "delta": delta, "relocation_households_b": max([h for h in households if isinstance(h, int)],
                                                                default=None)}
        try:
            preference = prefer(data)
        except ValueError as error:
            raise ApiError(422, "invalid_input", "Isian tidak sah.", {"tolerance_set": str(error)[:200]}) from None
        shown_b = preference["b_shown"]
        response = {"a_group": [a["alternative"] for a in a_group] if preference["a_shown"] else [],
                    "b_group": [b["alternative"] for b in b_group] if shown_b else [],
                    "preference": preference,
                    "panel_b_reason": None if shown_b else (preference["reason_codes"] or ["disembunyikan"])[0]}
        digest = request_hash(body)
        store.idempotent("site_comparison", slug("banding", digest), digest, lambda: response)
        return _json(suppress_public(response) if role_of(request) in PUBLIC_ROLES else response)

    @router.post("/housing-checks")
    async def housing_checks(request: Request):
        _require_local(request)
        require_role(request, HOUSING_ROLES, "rincian hunian")
        body = validate("HousingCheckRequest", await json_body(request))
        store = v4_store(request)
        _alternatives(store, [body["alt_id"]])
        try:
            result = check_housing(body)
        except ValueError as error:
            raise ApiError(422, "invalid_input", "Isian tidak sah.", {"candidates": str(error)[:200]}) from None
        digest = request_hash(body)
        store.idempotent("housing_check", slug("hunian", digest), digest, lambda: result)
        return _json(result)

    @router.post("/handoff", status_code=201)
    async def handoff(request: Request):
        _require_local(request)
        require_role(request, WRITE_ROLES, "serah terima ke portofolio")
        body = validate("HandoffRequest", await json_body(request))
        store = v4_store(request)
        alts = _alternatives(store, body["alt_ids"])
        locks = {(a["payload"]["snapshot_id"], a["payload"]["rule_version"], a["payload"]["policy_version"])
                 for a in alts if a["payload"].get("snapshot_id")}
        if len(locks) != 1 or any(not a["payload"].get("snapshot_id") for a in alts):
            raise ApiError(422, "invalid_input", "Isian tidak sah.",
                           {"alt_ids": "alternatif harus berasal dari snapshot, aturan dan kebijakan yang sama"})
        snapshot_id, rule_version, policy_version = next(iter(locks))
        digest = request_hash({"alt_ids": body["alt_ids"]})
        draft_ref = slug("draf-portofolio", digest)
        response = {"target": "portfolio", "draft_ref": draft_ref, "snapshot_id": snapshot_id,
                    "rule_version": rule_version, "policy_version": policy_version,
                    "alt_ids": body["alt_ids"], "locked": True}
        store.idempotent("handoff", draft_ref, digest, lambda: {
            **response, "draft": {"projects": [a["payload"]["alternative"] for a in alts]}})
        return _json(response, status=201)

    @router.post("/runs/{run_id}/versions", status_code=201)
    async def add_version(request: Request, run_id: str):
        _require_local(request)
        require_role(request, WRITE_ROLES, "mencatat versi tapak")
        body = await json_body(request)
        if not isinstance(body, dict) or not isinstance(body.get("version_id"), str) or not body["version_id"]:
            raise ApiError(422, "invalid_input", "Isian tidak sah.", {"version_id": "wajib"})
        if _too_big(body):
            raise ApiError(422, "invalid_input", "Isian tidak sah.",
                           {"$": f"maksimal {MAX_KEYS} kunci dan kedalaman {MAX_DEPTH}"})
        digest = request_hash(body)
        row, _ = v4_store(request).idempotent("site_version", f"{run_id}:{body['version_id']}", digest,
                                              lambda: body)
        return _json({"run_id": run_id, "version_id": body["version_id"], "revision": row["revision"]}, status=201)

    @router.get("/runs/{run_id}/versions/diff")
    def versions_diff(request: Request, run_id: str, before: str, after: str):
        _require_local(request)
        store = v4_store(request)
        rows = []
        for name, version in (("before", before), ("after", after)):
            row = store.latest("site_version", f"{run_id}:{version}")
            if row is None:
                raise ApiError(404, "version_not_found", "Versi tapak tidak ditemukan.", {name: version})
            rows.append(row["payload"])
        out = {"run_id": run_id, "before": before, "after": after, "report": diff_versions(*rows)}
        return _json(suppress_public(out) if role_of(request) in PUBLIC_ROLES else out)

    return router
