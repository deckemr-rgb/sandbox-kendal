"""Pengukur performa API v4 Sandbox Kendal (KS-27) lewat TestClient pada runtime SEMENTARA (bukan DB hidup).

Pemakaian (dari akar repo, setelah `. scripts/enter-env.ps1`):
    python scripts/bench-v4.py [--ulang N] [--json berkas]

Mengukur dashboard (GET katalog, cakupan, diagnosis, lembar) dan pekerjaan (diagnosis POST sampai selesai) dan mencetak
n, p50 dan p95 dalam milidetik. Ambang yang dicetak hanya yang tertulis di design.md bagian 10 (berlabel `usulan`):
p95 dashboard <= 3 detik dan pengakuan pekerjaan <= 2 detik. Tidak ada ambang lain yang dikarang; angka dilaporkan apa adanya.
Catatan: TestClient menjalankan tugas latar sesudah respons, sehingga "POST sampai selesai" mencakup pekerjaan diagnosis nyata
tanpa jaringan; angka ini BUKAN ukuran lewat HTTP sungguhan.
"""
from __future__ import annotations

import json
import math
import os
import shutil
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
AMBANG_DASHBOARD_P95_MS = 3000.0   # design.md bagian 10 (usulan)
AMBANG_PENGAKUAN_P95_MS = 2000.0   # design.md bagian 10 (usulan)


def persentil(nilai, q):
    """Persentil metode peringkat-terdekat: nilai ke-ceil(q*n) pada urutan naik."""
    urut = sorted(nilai)
    return urut[max(0, math.ceil(q * len(urut)) - 1)]


def ringkas(nama, nilai):
    return {"nama": nama, "n": len(nilai), "p50_ms": round(persentil(nilai, 0.5), 3), "p95_ms": round(persentil(nilai, 0.95), 3),
            "maks_ms": round(max(nilai), 3)}


def ukur(fn, ulang):
    hasil = []
    for i in range(ulang):
        mulai = time.perf_counter()
        fn(i)
        hasil.append((time.perf_counter() - mulai) * 1000)
    return hasil


def main(argv) -> int:
    ulang, keluar = 30, None
    args = list(argv)
    while args:
        a = args.pop(0)
        if a == "--ulang":
            ulang = int(args.pop(0))
        elif a == "--json":
            keluar = Path(args.pop(0))
        else:
            print(__doc__)
            return 2
    induk = Path(os.environ.get("SANDBOX_RUNTIME_DIR") or ROOT / ".runtime-bench")
    induk.mkdir(parents=True, exist_ok=True)
    runtime = Path(tempfile.mkdtemp(prefix="bench-v4-", dir=induk))
    os.environ["SANDBOX_RUNTIME_DIR"] = str(runtime)
    os.environ.setdefault("SANDBOX_DATA_DIR", str(ROOT / "data-kendal"))
    sys.path[:0] = [str(ROOT), str(ROOT / "engine" / "src")]
    try:
        return jalankan(runtime, ulang, keluar)
    finally:
        shutil.rmtree(runtime, ignore_errors=True)


def jalankan(runtime, ulang, keluar) -> int:
    from fastapi.testclient import TestClient

    from kendal import contract_v4
    from service.app import create_app
    from service.v4_store import V4Store

    P = "/api/v4/kendal"
    fx = lambda n: contract_v4.fixture("api/" + n)  # noqa: E731
    app = create_app()
    with TestClient(app, base_url="http://127.0.0.1", client=("127.0.0.1", 34343)) as client:
        def harus(resp, kode):
            assert resp.status_code == kode, f"HTTP {resp.status_code} (harap {kode}): {resp.text[:200]}"
            return resp.json()

        analis = {"X-Sandbox-Role": "analis"}
        perencana = {"X-Sandbox-Role": "perencana"}
        # Persiapan lembar: alternatif sintetis berlabel seperti scripts/verify-v4.py (bukan bagian yang diukur).
        store = V4Store(Path(app.state.store.root)).initialize()
        for opsi in fx("decision-sheets-post")["response"]["options"]:
            store.append("alternative", opsi["alt_id"], {
                "alternative": opsi, "facts": {"feasible": True, "group_impact_known": True, "violates_group_limit": False},
                "diagnosis_id": opsi["diagnosis_id"], "snapshot_id": "snap-sintetis-0001",
                "rule_version": "aturan-sintetis-1", "policy_version": "policy-sintetis-1"})
        alts = ["alt-a-sintetis", "alt-b-sintetis"]
        harus(client.post(P + "/handoff", json={"alt_ids": alts}, headers=perencana), 201)
        run = harus(client.post(P + "/runs", json={"alt_ids": alts, "proposed_alt_id": "alt-b-sintetis"}, headers=perencana), 201)["run_id"]
        sheet = harus(client.post(P + "/decision-sheets", json=dict(fx("decision-sheets-post")["request"], run_id=run),
                                  headers=perencana), 201)["sheet_id"]
        diag_id = harus(client.post(P + "/diagnoses", json=fx("diagnoses-post")["request"], headers=analis), 202)["run_id"]

        dasar = fx("diagnoses-post")["request"]
        pengakuan, selesai = [], []

        def pekerjaan(i):
            badan = dict(dasar, idempotency_key=f"bench-{i}-{time.time_ns()}")
            mulai = time.perf_counter()
            resp = client.post(P + "/diagnoses", json=badan, headers=analis)
            pengakuan.append((time.perf_counter() - mulai) * 1000)
            assert resp.status_code == 202, resp.text[:200]
            rid = resp.json()["run_id"]
            for _ in range(200):
                got = client.get(f"{P}/diagnoses/{rid}")
                if got.status_code == 200:
                    selesai.append((time.perf_counter() - mulai) * 1000)
                    return
                time.sleep(0.01)
            raise AssertionError("diagnosis tidak selesai")

        def dapat(path):
            return lambda i: harus(client.get(path), 200)

        for path in (P + "/catalog", P + "/coverage"):  # pemanasan, tidak dihitung
            client.get(path)
        hasil = [
            ringkas("GET katalog", ukur(dapat(P + "/catalog"), ulang)),
            ringkas("GET cakupan", ukur(dapat(P + "/coverage"), ulang)),
            ringkas("GET diagnosis", ukur(dapat(f"{P}/diagnoses/{diag_id}"), ulang)),
            ringkas("GET lembar", ukur(dapat(f"{P}/decision-sheets/{sheet}"), ulang)),
        ]
        ukur(pekerjaan, ulang)
        pekerjaan_hasil = [ringkas("POST diagnosis (pengakuan 202)", pengakuan), ringkas("POST diagnosis sampai selesai", selesai)]

    dashboard_p95 = max(h["p95_ms"] for h in hasil)
    print(f"{'titik ukur':36} {'n':>4} {'p50 ms':>10} {'p95 ms':>10} {'maks ms':>10}")
    for h in hasil + pekerjaan_hasil:
        print(f"{h['nama']:36} {h['n']:>4} {h['p50_ms']:>10.3f} {h['p95_ms']:>10.3f} {h['maks_ms']:>10.3f}")
    ambang = {
        "dashboard_p95_maks_ms": dashboard_p95, "ambang_dashboard_ms": AMBANG_DASHBOARD_P95_MS,
        "dashboard_dalam_ambang": dashboard_p95 <= AMBANG_DASHBOARD_P95_MS,
        "pengakuan_p95_ms": pekerjaan_hasil[0]["p95_ms"], "ambang_pengakuan_ms": AMBANG_PENGAKUAN_P95_MS,
        "pengakuan_dalam_ambang": pekerjaan_hasil[0]["p95_ms"] <= AMBANG_PENGAKUAN_P95_MS,
        "sumber_ambang": "design.md bagian 10 (usulan, belum disetujui)"}
    print(f"\ndashboard p95 terburuk {dashboard_p95:.3f} ms vs usulan {AMBANG_DASHBOARD_P95_MS:.0f} ms: "
          f"{'DALAM' if ambang['dashboard_dalam_ambang'] else 'MELEBIHI'}")
    print(f"pengakuan pekerjaan p95 {ambang['pengakuan_p95_ms']:.3f} ms vs usulan {AMBANG_PENGAKUAN_P95_MS:.0f} ms: "
          f"{'DALAM' if ambang['pengakuan_dalam_ambang'] else 'MELEBIHI'}")
    if keluar:
        keluar.write_text(json.dumps({"ulang": ulang, "dashboard": hasil, "pekerjaan": pekerjaan_hasil, "ambang": ambang},
                                     ensure_ascii=False, indent=2), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
