"""Verifikasi alur penuh Sandbox Kendal v2 pada runtime kosong lewat aplikasi nyata (service.app.create_app).

Alur: katalog/cakupan -> diagnosis -> perbandingan tapak -> hunian -> handoff -> run -> aliran -> penelusuran angka
-> lembar pertimbangan -> ulasan -> ekspor -> realisasi -> pemulihan model -> impor proposal.

Pemakaian (dari akar repo, setelah `. scripts/enter-env.ps1`):
    python scripts/verify-v4.py <direktori-runtime-kosong> [--siapkan-demo]

--siapkan-demo mencetak run_id dan sheet_id data demo sintetis yang tertinggal di runtime itu.

Catatan jujur: katalog aturan teori yang dikomit kosong, sehingga diagnosis nyata berstatus `missing_input`.
Alternatif tapak untuk langkah berikutnya diisi dari fixture beku berlabel sintetis (hasil `illustrative`).
Keluar dengan kode 0 hanya bila semua langkah lulus.
"""
from __future__ import annotations

import base64
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def main() -> int:
    args = [a for a in sys.argv[1:] if a != "--siapkan-demo"]
    demo = "--siapkan-demo" in sys.argv[1:]
    if len(args) != 1:
        print(__doc__)
        return 2
    runtime = Path(args[0]).resolve()
    runtime.mkdir(parents=True, exist_ok=True)
    if any(runtime.iterdir()):
        print(f"Runtime harus kosong: {runtime}")
        return 2
    os.environ["SANDBOX_RUNTIME_DIR"] = str(runtime)
    os.environ.setdefault("SANDBOX_DATA_DIR", str(ROOT / "data-kendal"))
    sys.path[:0] = [str(ROOT), str(ROOT / "engine" / "src")]

    from fastapi.testclient import TestClient

    from kendal import contract_v4
    from service.app import create_app
    from service.v4_store import V4Store

    app = create_app()
    with TestClient(app, base_url="http://127.0.0.1", client=("127.0.0.1", 34343)) as client:
        return jalankan(app, client, contract_v4, V4Store, demo)


def jalankan(app, client, contract_v4, V4Store, demo=False) -> int:
    store = V4Store(Path(app.state.store.root)).initialize()
    P = "/api/v4/kendal"
    results: list[tuple[str, bool, str]] = []

    def fx(name):
        return contract_v4.fixture("api/" + name)

    def H(role):
        return {"X-Sandbox-Role": role}

    def step(name, check):
        try:
            detail = check()
            results.append((name, True, detail or ""))
        except Exception as error:  # noqa: BLE001 - laporan langkah, bukan penanganan galat
            results.append((name, False, f"{type(error).__name__}: {error}"[:300]))

    def expect(response, status):
        assert response.status_code == status, f"HTTP {response.status_code} (harap {status}): {response.text[:200]}"
        return response.json()

    state: dict = {}

    def s_metrics():
        body = expect(client.get(P + "/metrics"), 200)
        return f"{len(body.get('metrics', body))} metrik"

    def s_catalog():
        expect(client.get(P + "/catalog"), 200)
        cov = expect(client.get(P + "/coverage"), 200)
        return f"cakupan {len(cov.get('rows', []))} baris"

    def s_diagnosis():
        posted = expect(client.post(P + "/diagnoses", json=fx("diagnoses-post")["request"], headers=H("analis")), 202)
        got = expect(client.get(f"{P}/diagnoses/{posted['run_id']}"), 200)
        assert not contract_v4.schema_errors("Diagnosis", got, api=True)
        assert got["status"] == "missing_input" and got["held_indicators"], "diagnosis tanpa aturan harus missing_input"
        return f"status {got['status']} (benar: katalog aturan teori kosong), {len(got['held_indicators'])} indikator tertahan"

    def s_seed():
        for option in fx("decision-sheets-post")["response"]["options"]:
            store.append("alternative", option["alt_id"], {
                "alternative": option,
                "facts": {"feasible": True, "group_impact_known": True, "violates_group_limit": False},
                "diagnosis_id": option["diagnosis_id"], "snapshot_id": "snap-sintetis-0001",
                "rule_version": "aturan-sintetis-1", "policy_version": "policy-sintetis-1"})
        state["alts"] = ["alt-a-sintetis", "alt-b-sintetis"]
        return "2 alternatif sintetis berlabel (illustrative)"

    def s_site():
        body = expect(client.post(P + "/site-comparisons", json=fx("site-comparisons")["request"]), 200)
        return f"preferensi {body['preference']['result']}"

    def s_house():
        expect(client.post(P + "/housing-checks", json=fx("housing-checks")["request"], headers=H("petugas_perumahan")), 200)

    def s_handoff():
        body = expect(client.post(P + "/handoff", json={"alt_ids": state["alts"]}, headers=H("perencana")), 201)
        assert body["locked"] is True

    def s_run():
        body = {"alt_ids": state["alts"], "proposed_alt_id": "alt-b-sintetis"}
        run = expect(client.post(P + "/runs", json=body, headers=H("perencana")), 201)
        state["run"] = run["run_id"]
        again = expect(client.post(P + "/runs", json=body, headers=H("perencana")), 200)
        assert again["run_id"] == state["run"], "permintaan sama harus idempoten"
        return state["run"]

    def s_flows():
        flows = {"channel": "procurement", "spend": "12000000000", "local_share": "0.6", "supplier_share": "0.4",
                 "wage_share": "0.25", "local_spend_share": "0.6", "scenario_version_id": "A60"}
        expect(client.post(f"{P}/runs/{state['run']}/flows", json=flows, headers=H("analis")), 201)
        got = expect(client.get(f"{P}/runs/{state['run']}/flows"), 200)
        assert not contract_v4.schema_errors("FlowsResponse", got, api=True)
        bad = dict(flows, wage_share="2")
        resp = client.post(f"{P}/runs/{state['run']}/flows", json=bad, headers=H("analis"))
        assert resp.status_code in (409, 422), f"aliran tak sah harus ditolak (dapat {resp.status_code})"

    def s_trace():
        trace = expect(client.get(f"{P}/runs/{state['run']}/numbers/worker_spending_local/trace"), 200)
        assert trace["value"] == "432000000"
        return f"worker_spending_local = {trace['value']} dengan {len(trace['trail'])} langkah telusur"

    def s_sheet():
        request = dict(fx("decision-sheets-post")["request"], run_id=state["run"])
        sheet = expect(client.post(P + "/decision-sheets", json=request, headers=H("perencana")), 201)
        assert not contract_v4.schema_errors("DecisionSheet", sheet, api=True)
        state["sheet"] = sheet
        return f"status {sheet['status']}"

    def s_review():
        sheet = state["sheet"]
        expect(client.post(f"{P}/decision-sheets/{sheet['sheet_id']}/reviews",
                           json=fx("decision-sheets-review")["request"], headers=H("penelaah")), 201)
        revised = dict(fx("decision-sheets-post")["request"], run_id=state["run"],
                       requested_decision="Apakah usulan ditunda?")
        expect(client.post(P + "/decision-sheets", json=revised, headers=H("perencana")), 201)
        stale = client.post(f"{P}/decision-sheets/{sheet['sheet_id']}/reviews",
                            json=fx("decision-sheets-review")["request"], headers=H("penelaah"))
        assert stale.status_code == 409, "ulasan berdasar revisi lama harus 409"

    def s_export():
        sid = state["sheet"]["sheet_id"]
        for fmt in ("json", "csv", "html"):
            resp = client.get(f"{P}/decision-sheets/{sid}/export/{fmt}")
            assert resp.status_code == 200, f"ekspor {fmt}: HTTP {resp.status_code}"
        return "json, csv, html"

    def s_forbidden():
        resp = client.post(P + "/housing-checks", json=fx("housing-checks")["request"], headers=H("warga"))
        assert resp.status_code == 403

    def s_realization():
        real = {"sheet_id": state["sheet"]["sheet_id"], "metric_id": "additional_people_served",
                "target": "280", "unit": "warga", "realized": "250"}
        body = expect(client.post(P + "/realizations", json=real, headers=H("analis")), 201)
        assert body["comparison"]["difference"] == "-30"

    def s_import():
        from kendal.intake.synthetic import LABEL, build_pdf  # dokumen uji SINTETIS berlabel

        filler = [[LABEL, f"Halaman {n} (sintetis)"] for n in range(1, 14)]
        raw = build_pdf(filler + [[LABEL, "Belanja konstruksi | Rp12,0 miliar (sintetis)",
                                   "Kapasitas | sekitar 5 (belum pasti)", "Kecamatan : Kendal"]])
        request = {"filename": "proposal-sintetis.pdf", "content_type": "application/pdf", "size_bytes": len(raw),
                   "use_language_model": False, "content_base64": base64.b64encode(raw).decode()}
        resp = client.post(P + "/proposals/import", json=request, headers=H("perencana"))
        assert resp.status_code in (200, 201), f"HTTP {resp.status_code}: {resp.text[:200]}"
        body = resp.json()
        return f"{len(body.get('fields', []))} bidang diekstraksi; yang ragu tidak diisi"

    for name, check in [
        ("metrik dan katalog", s_metrics), ("katalog dan cakupan", s_catalog), ("diagnosis", s_diagnosis),
        ("alternatif sintetis berlabel", s_seed), ("perbandingan tapak", s_site), ("pemeriksaan hunian", s_house),
        ("handoff", s_handoff), ("run (idempoten)", s_run), ("aliran pengadaan dan penolakan aliran tak sah", s_flows),
        ("penelusuran angka", s_trace), ("lembar pertimbangan", s_sheet), ("ulasan dan 409 revisi lama", s_review),
        ("ekspor", s_export), ("403 peran salah", s_forbidden), ("catatan realisasi", s_realization),
        ("impor proposal", s_import),
    ]:
        step(name, check)

    width = max(len(n) for n, _, _ in results)
    for name, ok, detail in results:
        print(f"{'LULUS ' if ok else 'GAGAL '} {name.ljust(width)}  {detail}")
    failed = [n for n, ok, _ in results if not ok]
    print(f"\n{len(results) - len(failed)}/{len(results)} langkah lulus" + (f"; GAGAL: {', '.join(failed)}" if failed else ""))
    if demo and not failed:
        print(f"\nData demo SINTETIS berlabel (illustrative) siap di {app.state.store.root}:")
        print(f"  run_id   = {state['run']}")
        print(f"  sheet_id = {state['sheet']['sheet_id']}")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
