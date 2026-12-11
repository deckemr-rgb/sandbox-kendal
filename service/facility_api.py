"""Router v4 untuk katalog, cakupan, fasilitas, koleksi data, kartu model dan metrik (design.md bagian 6).

`facility_router(json_body)` memakai prefix /v4/kendal; koordinator mendaftarkannya juga di /api/v4/kendal.
Inventaris dibaca dari snapshot registri KS-12 (`SANDBOX_DATA_DIR/standar/fasilitas-*/fasilitas.json`), baca-saja.
"""

from functools import lru_cache
import json
import os
from pathlib import Path

from fastapi import APIRouter, BackgroundTasks, Request
from starlette.concurrency import run_in_threadpool

from kendal import contract_v4
from kendal.facility import catalog as facility_catalog
from kendal.facility.registry import Registry, RegistryEntry

from . import collector_runner
from .kendal_api import _json, _require_local
from .store import ApiError
from .v4_schema import request_hash, require_role, role_of, slug, validate, WRITE_ROLES
from .v4_store import JOB_LEASE_SECONDS, V4Store

INTERNAL = ("family_ids", "restored_from", "restore_reason")
FAMILIES = tuple(facility_catalog.FAMILY_ORDER)


def data_dir():
    return Path(os.environ.get("SANDBOX_DATA_DIR") or "E:/sandbox-kendal/data-kendal")


def v4_store(request):
    root = request.app.state.store.root
    return _stores(str(root)).initialize()


@lru_cache(maxsize=8)
def _stores(root):
    return V4Store(root)


def _registry_from(raw):
    return Registry(
        snapshot_id=raw["snapshot_id"],
        entries=[RegistryEntry(asset=e["asset"], services=e["services"], merged_from=e.get("merged_from", []),
                               notes=e.get("catatan", {})) for e in raw["aset"]],
        dikeluarkan=raw.get("dikeluarkan", []), tanpa_koordinat=raw.get("tanpa_koordinat", []),
        luar_katalog=raw.get("luar_katalog", {}), duplikat_object_ref=raw.get("duplikat_object_ref", []),
        sources=raw.get("sumber", {}), conflation_distance_m=raw.get("jarak_konflasi_m", 150),
        boundary_source=raw.get("batas", ""), catalog_version=raw.get("katalog_versi", facility_catalog.CATALOG_VERSION),
        total_kandidat=raw.get("total_kandidat", 0))


@lru_cache(maxsize=4)
def _load(path, mtime):
    return _registry_from(json.loads(Path(path).read_text(encoding="utf-8")))


def load_registry(snapshot_id=None):
    """Registri dari snapshot terbaru (atau yang diminta). 404 bila belum ada: tidak mengarang inventaris."""
    base = data_dir() / "standar"
    if snapshot_id is not None:
        candidates = [base / snapshot_id / "fasilitas.json"]
    else:
        candidates = sorted(base.glob("fasilitas-*/fasilitas.json"), key=lambda p: p.stat().st_mtime, reverse=True)
    for path in candidates:
        if path.is_file():
            return _load(str(path), path.stat().st_mtime_ns)
    raise ApiError(404, "snapshot_not_found", "Snapshot inventaris fasilitas belum tersedia.",
                   {"snapshot_id": snapshot_id or "belum_ada"})


def _family(value):
    if value is not None and value not in FAMILIES:
        raise ApiError(422, "invalid_input", "Isian tidak sah.", {"family_id": "keluarga tidak dikenal"})
    return value


def collection_state(row):
    payload = row["payload"]
    return {"collection_id": row["key"], "run_id": row["key"], "group": payload["group"],
            "status": payload["status"], "manifest": payload.get("manifest"), "gaps": payload.get("gaps", [])}


def process_collection(store, run_id, collector=None, *, lease_seconds=JOB_LEASE_SECONDS):
    """Jalankan satu koleksi dari antrean setelah klaim atomik; hanya satu pemenang yang memanggil kolektor.

    Polling status `running` tidak menjalankan ulang pekerjaan; `running` lebih lama dari lease dianggap macet."""
    claimed = store.claim("collection", run_id, lease_seconds=lease_seconds)
    if claimed is None:
        return store.latest("collection", run_id)
    payload = claimed["payload"]
    try:
        result = (collector or collector_runner.run_group)(payload["group"], payload.get("period"))
    except Exception as error:  # kolektor tidak boleh meninggalkan pekerjaan menggantung
        result = {"status": "failed", "manifest": None,
                  "gaps": [{"source": f"{payload['group']} [galat_{type(error).__name__}]", "status": "gagal",
                            "requested_from": "pemilik data"}]}
    done = dict(payload, status=result["status"], manifest=result.get("manifest"),
                gaps=[collector_runner.normalize_gap(g) for g in result.get("gaps", [])], job_status="done")
    store.append("collection", run_id, done)
    return store.latest("collection", run_id)


def recover_all(root, *, collector=None, lease_seconds=0):
    """Pemulihan startup: proses semua koleksi dan diagnosis `queued` atau `running` (lease 0 = semua `running`
    dianggap macet karena prosesnya sudah mati). Mengembalikan jumlah yang diproses."""
    from .diagnosis_api import process_diagnosis

    store = V4Store(root).initialize()
    counts = {"collections": 0, "diagnoses": 0}
    for row in store.pending("collection"):
        after = process_collection(store, row["key"], collector, lease_seconds=lease_seconds)
        counts["collections"] += int(after is not None and after["revision"] != row["revision"])
    for row in store.pending("diagnosis"):
        after = process_diagnosis(store, row["key"], lease_seconds=lease_seconds)
        counts["diagnoses"] += int(after is not None and after["revision"] != row["revision"])
    return counts


def facility_router(json_body, *, collector=None):
    router = APIRouter(prefix="/v4/kendal")

    @router.get("/catalog")
    def catalog(request: Request, family_id: str | None = None):
        _require_local(request)
        _family(family_id)
        try:
            result = load_registry().catalog_response()
        except ApiError:
            counts = {"families": [{"family_id": f, "label": facility_catalog.family_label(f).lower(),
                                    "support_level": 0, "subtypes": [s.subtype_id for s in facility_catalog.subtypes_of(f)],
                                    "source_ids": []} for f in FAMILIES]}
            result = counts
        if family_id:
            result = {"families": [f for f in result["families"] if f["family_id"] == family_id]}
        return _json(result)

    @router.get("/coverage")
    def coverage(request: Request, snapshot_id: str | None = None, family_id: str | None = None):
        _require_local(request)
        _family(family_id)
        return _json(load_registry(snapshot_id).coverage_response(family_id))

    @router.get("/facilities")
    def facilities(request: Request, family_id: str | None = None, subtype: str | None = None,
                   zone: str | None = None, snapshot_id: str | None = None, limit: int = 200, offset: int = 0):
        _require_local(request)
        _family(family_id)
        if not 1 <= limit <= 1000 or offset < 0:
            raise ApiError(422, "invalid_input", "Isian tidak sah.", {"limit": "1..1000", "offset": ">= 0"})
        result = load_registry(snapshot_id).facilities_response(family_id, subtype, zone)
        return _json({"items": result["items"][offset:offset + limit], "total": result["total"]})

    @router.get("/facilities/{asset_id}")
    def facility(request: Request, asset_id: str, snapshot_id: str | None = None):
        _require_local(request)
        try:
            return _json(load_registry(snapshot_id).facility_detail(asset_id))
        except KeyError:
            raise ApiError(404, "facility_not_found", "Aset fasilitas tidak ditemukan.") from None

    @router.post("/collections", status_code=202)
    async def post_collection(request: Request, background: BackgroundTasks):
        _require_local(request)
        require_role(request, WRITE_ROLES, "menjalankan koleksi data")
        body = validate("CollectionRequest", await json_body(request))
        store = v4_store(request)
        digest = request_hash({"group": body["group"], "period": body.get("period")})
        run_id = slug("koleksi", digest)
        row, created = await run_in_threadpool(lambda: store.idempotent(
            "collection", run_id, digest, lambda: {"group": body["group"], "period": body.get("period"),
                                                    "status": "queued", "job_status": "queued",
                                                    "manifest": None, "gaps": []}))
        if created or row["payload"]["status"] in ("queued", "running"):
            background.add_task(process_collection, store, run_id, collector)
        return _json({"run_id": run_id, "status": "queued", "idempotent_replay": not created}, status=202)

    @router.get("/collections/{collection_id}")
    def get_collection(request: Request, collection_id: str):
        _require_local(request)
        store = v4_store(request)
        row = store.latest("collection", collection_id)
        if row is None:
            raise ApiError(404, "collection_not_found", "Koleksi tidak ditemukan.")
        if row["payload"]["job_status"] == "queued" or row["payload"]["status"] == "running":
            row = process_collection(store, collection_id, collector)  # klaim atomik; running dalam lease: no-op
        return _json(collection_state(row))

    @router.get("/models")
    def models(request: Request, family_id: str | None = None):
        _require_local(request)
        cards = [row["payload"] for row in v4_store(request).latest_all("model_card")]
        if family_id:
            cards = [c for c in cards if family_id in (c.get("family_ids") or [family_id])]
        return _json({"cards": [{k: v for k, v in c.items() if k not in INTERNAL} for c in cards]})

    @router.get("/models/{card_id}")
    def model(request: Request, card_id: str):
        _require_local(request)
        row = v4_store(request).latest("model_card", card_id)
        if row is None:
            raise ApiError(404, "model_not_found", "Kartu model tidak ditemukan.")
        return _json({k: v for k, v in row["payload"].items() if k not in INTERNAL})

    @router.post("/models/{card_id}/restore", status_code=201)
    async def restore_model(request: Request, card_id: str):
        """Pulihkan revisi lama kartu model sebagai revisi baru (append-only): {revision, reason}."""
        _require_local(request)
        require_role(request, WRITE_ROLES, "memulihkan versi model")
        body = await json_body(request)
        fields = {}
        if not isinstance(body, dict) or not isinstance(body.get("revision"), int) or isinstance(body.get("revision"), bool):
            fields["revision"] = "bilangan bulat diperlukan"
        if not isinstance(body, dict) or not isinstance(body.get("reason"), str) or not body["reason"].strip():
            fields["reason"] = "wajib"
        if fields:
            raise ApiError(422, "invalid_input", "Isian tidak sah.", fields)
        store = v4_store(request)
        history = store.history("model_card", card_id)
        if not history:
            raise ApiError(404, "model_not_found", "Kartu model tidak ditemukan.")
        source = next((r for r in history if r["revision"] == body["revision"]), None)
        if source is None:
            raise ApiError(404, "model_revision_not_found", "Revisi kartu model tidak ditemukan.",
                           {"revision": str(body["revision"])})
        row = store.append("model_card", card_id, dict(source["payload"], restored_from=source["revision"],
                                                       restore_reason=body["reason"]),
                           expected_revision=history[-1]["revision"])
        return _json({"card_id": card_id, "restored_from": source["revision"], "revision": row["revision"]}, status=201)

    @router.get("/metrics")
    def metrics(request: Request):
        _require_local(request)
        data = contract_v4.metrics()
        return _json(data if isinstance(data, dict) and "metrics" in data else {"metrics": data})

    return router
