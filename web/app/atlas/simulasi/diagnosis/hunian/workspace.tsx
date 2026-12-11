"use client";
import { useEffect, useState } from "react";
import { ClipboardCheck } from "lucide-react";
import {
  CHECK_LABEL, CHECK_STATUS_LABEL, HOUSING_CHECKS, HOUSING_ROLES, apiPost, num, useResource,
  type Role, type CheckStatus, type HousingCandidate, type HousingCheck, type HousingCheckKey, type HousingCheckResult,
} from "../v4-api";
import { Chip, ErrorBox, Loading, NotAvailable, PageHead, RolePicker, Scroller, SyntheticBanner, type Tone } from "../parts";

const tone = (s: CheckStatus): Tone => (s === "lolos" ? "ok" : s === "gagal" ? "bad" : "warn");
const pending: HousingCheck = { status: "perlu_verifikasi", evidence: [], reviewer: null, checked_at: null };
const passed: HousingCheck = { status: "lolos", evidence: ["bukti sintetis"], reviewer: "verifikator-sintetis", checked_at: "2026-12-11" };

// Contoh sintetis F-HOUSE: H1 gagal uji bahaya, H2 belum punya bukti. Data nyata datang dari verifikator, bukan dari halaman ini.
function sampleCandidates(): HousingCandidate[] {
  const all = (value: HousingCheck, over: Partial<Record<HousingCheckKey, HousingCheck>> = {}) =>
    Object.fromEntries(HOUSING_CHECKS.map(k => [k, over[k] ?? value])) as Record<HousingCheckKey, HousingCheck>;
  const ids = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => prefix + "-" + String(i + 1).padStart(2, "0"));
  return [
    { candidate_id: "H1", potential_units: 20, verified_units: 0, unit_ids: ids("h1", 20), verified_unit_ids: [], distance_km: 1.2, time_min: 6, keeps_community_proximity: null,
      checks: all(passed, { bahaya: { ...passed, status: "gagal" } }), overall: "gagal", label: "sintetis" },
    { candidate_id: "H2", potential_units: 24, verified_units: 0, unit_ids: ids("h2", 24), verified_unit_ids: [], distance_km: 2.1, time_min: 11, keeps_community_proximity: null,
      checks: all(pending), overall: "perlu_verifikasi", label: "sintetis" },
  ];
}

export function HousingWorkspace() {
  const [need, setNeed] = useState("18");
  const [role, setRole] = useState<Role>("petugas_perumahan");
  const [altId, setAltId] = useState("alt-b-sintetis"); // ?alt_id= memakai pilihan dari diagnosis nyata
  useEffect(() => { const given = new URLSearchParams(window.location.search).get("alt_id"); if (given) setAltId(given); }, []);
  const [submitted, setSubmitted] = useState({ need: "18", role: "petugas_perumahan" as Role });
  const [candidates] = useState(sampleCandidates);
  const result = useResource(signal => apiPost<HousingCheckResult>("/housing-checks", {
    alt_id: altId, need_households: Number(submitted.need), access_mode: "motor", tolerance_min: 2, candidates,
  }, signal, submitted.role), "hunian:" + altId + JSON.stringify(submitted));

  return (
    <div className="k4-root" id="k4-root" data-testid="halaman-hunian">
      <PageHead active="/atlas/simulasi/diagnosis/hunian" title="Pemeriksaan kelayakan hunian" lead="Calon hunian pengganti diperiksa pada sepuluh syarat. Calon yang gagal atau belum diperiksa tidak pernah diberi label layak. Halaman ini hanya menampilkan jumlah, bukan data rumah tangga perseorangan." />
      <form className="k4-panel" aria-label="Kebutuhan hunian" onSubmit={event => { event.preventDefault(); setSubmitted({ need, role }); }}>
        <div className="k4-form">
          <label>Kebutuhan (rumah tangga)<input type="number" min={0} step={1} value={need} onChange={e => setNeed(e.currentTarget.value)} required /></label>
          <RolePicker value={role} roles={HOUSING_ROLES} onChange={setRole} />
          <button type="submit" className="k4-primary" disabled={result.state.phase === "loading"}><ClipboardCheck size={15} aria-hidden="true" /> Periksa</button>
        </div>
      </form>
      {result.state.phase === "loading" && <section className="k4-panel" data-state="loading" aria-label="Pemeriksaan"><Loading what="pemeriksaan hunian" /></section>}
      {result.state.phase === "error" && <>
        <ErrorBox error={result.state.error} onRetry={result.reload} what="Pemeriksaan hunian" roles={HOUSING_ROLES} />
        {result.state.error.code === "alternative_not_found" && <p className="k4-meta">Pilihan intervensi {altId} belum ada di layanan; buka halaman ini dengan ?alt_id=kode dari hasil diagnosis.</p>}
      </>}
      {result.state.phase === "ok" && <Outcome r={result.state.data} candidates={candidates} />}
    </div>
  );
}

function Outcome({ r, candidates }: { r: HousingCheckResult; candidates: HousingCandidate[] }) {
  const found = r.feasible_ids.length > 0;
  const headline = found ? "Calon hunian layak terdekat: " + (r.ranking[0] ?? r.feasible_ids[0]) : (r.headline ?? "Belum ada hunian layak terverifikasi");
  const c = r.combination;
  return (
    <>
      <SyntheticBanner>Calon H1 dan H2 adalah contoh sintetis (F-HOUSE); status pemeriksaan bukan hasil verifikasi lapangan.</SyntheticBanner>
      <section className="k4-headline" data-found={found} data-testid="headline-hunian" aria-labelledby="hl-h">
        <h2 id="hl-h">{headline}</h2>
        <p data-testid="kapasitas">{c.need_met
          ? "Kebutuhan " + r.need_households + " rumah tangga terpenuhi oleh " + c.unit_count + " unit terverifikasi."
          : "Kebutuhan " + r.need_households + " rumah tangga belum terpenuhi: " + c.unit_count + " unit terverifikasi, sisa kebutuhan " + c.remaining_need + " rumah tangga."}</p>
        <div className="k4-row">
          <Chip tone={found ? "ok" : "warn"}>{found ? "Ada calon layak" : "Tidak ada calon layak"}</Chip>
          <Chip tone={c.need_met ? "ok" : "warn"}>{c.need_met ? "Kebutuhan terpenuhi" : "Kebutuhan belum terpenuhi"}</Chip>
        </div>
        <h3>Urutan calon layak</h3>
        {r.ranking.length === 0 ? <p><NotAvailable>belum ada calon yang lolos semua syarat, sehingga belum ada urutan</NotAvailable></p> : (
          <ol className="k4-list" data-testid="urutan">{r.ranking.map(id => <li key={id}>{id}</li>)}</ol>
        )}
      </section>
      <div className="k4-grid2">
        {candidates.map(cand => {
          const overall = r.overall[cand.candidate_id] ?? cand.overall;
          return (
            <section key={cand.candidate_id} className="k4-panel k4-cand" data-overall={overall} data-testid="calon" aria-label={"Calon " + cand.candidate_id}>
              <div className="k4-row"><h2>Calon {cand.candidate_id}</h2><Chip tone={tone(overall)}>{CHECK_STATUS_LABEL[overall]}</Chip>
                {overall !== "lolos" && <Chip tone="na">Belum berlabel layak</Chip>}</div>
              <dl className="k4-dl">
                <dt>Unit</dt><dd>{cand.potential_units} potensial · {cand.verified_units} terverifikasi</dd>
                <dt>Jarak dan waktu</dt><dd>{cand.distance_km === null ? <NotAvailable>belum dihitung</NotAvailable> : num(cand.distance_km, 1) + " km"} · {cand.time_min === null ? "belum tersedia" : num(cand.time_min, 0) + " menit"}</dd>
                <dt>Dekat komunitas</dt><dd>{cand.keeps_community_proximity === null ? <NotAvailable>preferensi warga belum diperiksa</NotAvailable> : cand.keeps_community_proximity ? "Ya" : "Tidak"}</dd>
              </dl>
              <Scroller label={"Daftar periksa calon " + cand.candidate_id + " (dapat digulir)"}>
                <table className="k4-table">
                  <caption>Daftar periksa sepuluh syarat</caption>
                  <thead><tr><th scope="col">Syarat</th><th scope="col">Status</th><th scope="col">Bukti dan pemeriksa</th></tr></thead>
                  <tbody>
                    {HOUSING_CHECKS.map(k => {
                      const check = cand.checks[k];
                      return (
                        <tr key={k}>
                          <th scope="row">{CHECK_LABEL[k]}</th>
                          <td><Chip tone={tone(check.status)}>{CHECK_STATUS_LABEL[check.status]}</Chip></td>
                          <td>{check.evidence.length ? check.evidence.length + " bukti · " + (check.reviewer ?? "pemeriksa belum tercatat") + " · " + (check.checked_at ?? "tanggal belum tercatat") : <NotAvailable>belum ada bukti</NotAvailable>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </Scroller>
            </section>
          );
        })}
      </div>
    </>
  );
}
