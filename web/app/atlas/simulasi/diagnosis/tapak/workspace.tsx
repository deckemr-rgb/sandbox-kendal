"use client";
import { useEffect, useState } from "react";
import { Scale } from "lucide-react";
import {
  KIND_LABEL, WRITE_ROLES, affectedText, apiPost, indicatorLabel, num, reasonLabel, rupiah, useResource,
  type Alternative, type PreferenceName, type Role, type SiteComparisonResponse, type ToleranceSet,
} from "../v4-api";
import { Chip, ErrorBox, Loading, NotAvailable, PageHead, RolePicker, Scroller, SyntheticBanner, type Tone } from "../parts";

const PREFERENCE: Record<PreferenceName, { title: string; tone: Tone; text: string }> = {
  DAHULUKAN_A: { title: "Dahulukan A", tone: "ok", text: "A didahulukan; B tetap terlihat untuk dibandingkan." },
  TAMPILKAN_KEDUANYA: { title: "Tampilkan keduanya", tone: "info", text: "Selisih besar atau beban sosial nyata: kedua pilihan ditampilkan dengan selisih dan bebannya." },
  TELAAH: { title: "Perlu ditelaah", tone: "warn", text: "Hasil belum cukup pasti untuk mendahulukan satu pilihan; kedua pilihan perlu ditelaah manusia." },
  A_TUNGGAL: { title: "Hanya A tersedia", tone: "info", text: "Tidak ada kandidat B yang dapat dibandingkan." },
  DITOLAK: { title: "Perbandingan ditolak", tone: "bad", text: "Perbandingan tidak dijalankan karena syarat belum terpenuhi." },
};
const DEFAULT_ALTS = ["alt-a-sintetis", "alt-b-sintetis"];
const unitHint: Record<string, string> = { additional_people_served: "warga", travel_time_saving_min: "menit" };

export function SiteWorkspace() {
  const [form, setForm] = useState({ alts: DEFAULT_ALTS.join(", "), people: "10", minutes: "2", limit: "0", agreedBy: "", role: "perencana" as Role });
  // ?alt_ids=a,b mengisi kode pilihan dari diagnosis nyata (kode di mock hanya contoh sintetis).
  useEffect(() => {
    const given = new URLSearchParams(window.location.search).get("alt_ids");
    if (given) { setForm(f => ({ ...f, alts: given })); setSubmitted(s => ({ ...s, alts: given })); }
  }, []);
  const [submitted, setSubmitted] = useState(form);
  const key = JSON.stringify(submitted);
  const result = useResource(signal => {
    const agreed = submitted.agreedBy.trim();
    const tolerance: ToleranceSet = {
      set_id: "tol-ui-1", version: "1",
      items: [{ indicator_id: "additional_people_served", tolerance: Number(submitted.people), unit: "warga" }, { indicator_id: "travel_time_saving_min", tolerance: Number(submitted.minutes), unit: "menit" }],
      group_limits: [{ group_id: "kelompok_rentan", limit: Number(submitted.limit), unit: "fraksi" }],
      agreed_by: agreed || null, agreed_at: agreed ? new Date().toISOString().slice(0, 10) : null, label: agreed ? "disepakati" : "usulan",
    };
    return apiPost<SiteComparisonResponse>("/site-comparisons", { alt_ids: submitted.alts.split(",").map(s => s.trim()).filter(Boolean), tolerance_set: tolerance }, signal, submitted.role);
  }, "tapak:" + key);

  return (
    <div className="k4-root" id="k4-root" data-testid="halaman-tapak">
      <PageHead active="/atlas/simulasi/diagnosis/tapak" title="Perbandingan tapak A dan B" lead="Dua kelompok kandidat berdampingan. Toleransi dan batas kelompok rentan disepakati sebelum pemeringkatan; hasilnya selalu disertai alasan." />
      <form className="k4-panel" aria-label="Toleransi perbandingan" onSubmit={event => { event.preventDefault(); setSubmitted(form); }}>
        <div className="k4-form">
          <label>Kode pilihan (pisahkan koma)<input value={form.alts} onChange={e => setForm({ ...form, alts: e.currentTarget.value })} required /></label>
          <label>Toleransi warga terlayani<small className="k4-hint">Selisih warga tambahan terlayani yang masih dianggap setara. Nilai awal 10 adalah usulan contoh.</small><input type="number" min={0} step="any" value={form.people} onChange={e => setForm({ ...form, people: e.currentTarget.value })} required /></label>
          <label>Toleransi waktu tempuh (menit)<small className="k4-hint">Selisih penghematan waktu tempuh yang masih dianggap setara. Nilai awal 2 adalah usulan contoh.</small><input type="number" min={0} step="any" value={form.minutes} onChange={e => setForm({ ...form, minutes: e.currentTarget.value })} required /></label>
          <label>Batas dampak kelompok rentan (fraksi 0–1)<small className="k4-hint">Bagian dampak tambahan yang boleh ditanggung kelompok rentan; 0 berarti tidak boleh ada dampak tambahan.</small><input type="number" step="any" value={form.limit} onChange={e => setForm({ ...form, limit: e.currentTarget.value })} required /></label>
          <label>Disepakati oleh (kosong = usulan)<small className="k4-hint">Isi hanya bila toleransi di atas sudah disepakati pihak berwenang. Kosong: hasil berlabel usulan dan paling jauh &ldquo;perlu ditelaah&rdquo;.</small><input value={form.agreedBy} onChange={e => setForm({ ...form, agreedBy: e.currentTarget.value })} /></label>
          <RolePicker value={form.role} roles={WRITE_ROLES} onChange={role => setForm({ ...form, role })} />
          <button type="submit" className="k4-primary" disabled={result.state.phase === "loading"}><Scale size={15} aria-hidden="true" /> Bandingkan</button>
        </div>
        {!submitted.agreedBy.trim() && <p className="k4-meta">Toleransi belum disepakati: hasil berlabel usulan dan tidak melampaui &ldquo;perlu ditelaah&rdquo;.</p>}
      </form>
      {result.state.phase === "loading" && <section className="k4-panel" data-state="loading" aria-label="Perbandingan"><Loading what="perbandingan tapak" /></section>}
      {result.state.phase === "error" && <>
        <ErrorBox error={result.state.error} onRetry={result.reload} what="Perbandingan tapak" roles={WRITE_ROLES} />
        {result.state.error.code === "alternative_not_found" && <p className="k4-meta" data-testid="petunjuk-opsi">Kode pilihan belum ada di layanan. Jalankan diagnosis yang menghasilkan pilihan intervensi, lalu buka halaman ini dengan ?alt_ids=kode1,kode2 atau isi kolom kode di atas.</p>}
      </>}
      {result.state.phase === "ok" && <Comparison r={result.state.data} agreed={submitted.agreedBy.trim() !== ""} tolerance={{ people: Number(submitted.people), minutes: Number(submitted.minutes) }} />}
    </div>
  );
}

function Comparison({ r, tolerance, agreed }: { r: SiteComparisonResponse; tolerance: { people: number; minutes: number }; agreed: boolean }) {
  const p = r.preference;
  const info = PREFERENCE[p.result];
  const illustrative = [...r.a_group, ...r.b_group].length > 0 || p.label !== null;
  return (
    <>
      {illustrative && <SyntheticBanner>Pilihan pada halaman ini berasal dari fixture sintetis atau usulan; bukan rekomendasi keputusan.</SyntheticBanner>}
      <section className="k4-result" data-result={p.result} data-testid="hasil-preferensi" aria-labelledby="pref-h">
        <h2 id="pref-h">Hasil preferensi: {info.title}</h2>
        <p>{info.text}</p>
        <div className="k4-row">
          <Chip tone={info.tone}>{info.title}</Chip>
          {!agreed && <Chip tone="warn">Toleransi usulan, belum disepakati</Chip>}
          {p.label && <Chip tone="warn">{p.label}</Chip>}
          <Chip tone={p.a_shown ? "ok" : "na"}>A {p.a_shown ? "ditampilkan" : "disembunyikan"}</Chip>
          <Chip tone={p.b_shown ? "ok" : "na"}>B {p.b_shown ? "ditampilkan" : "tidak ditampilkan"}</Chip>
        </div>
        <dl className="k4-dl">
          <dt>Alasan</dt><dd data-testid="alasan">{p.reason_codes.length ? p.reason_codes.map(reasonLabel).join("; ") : "Tidak ada kode alasan tambahan: selisih dinilai terhadap toleransi yang diberikan."}</dd>
          {p.uncapped_result && <><dt>Hasil tanpa batas usulan</dt><dd>{p.uncapped_result}</dd></>}
          <dt>Beban sosial</dt><dd>{p.social_burden ? p.social_burden.households + " rumah tangga berpotensi direlokasi" : <NotAvailable>tidak ada beban sosial tercatat</NotAvailable>}</dd>
        </dl>
        <Scroller label="Selisih antar pilihan (dapat digulir)">
          <table className="k4-table">
            <caption>Selisih B terhadap A per indikator (rentang bawah–atas)</caption>
            <thead><tr><th scope="col">Indikator</th><th scope="col" className="k4-num">Selisih</th><th scope="col">Toleransi</th><th scope="col">Terhadap toleransi</th></tr></thead>
            <tbody>
              {p.deltas.length === 0 && <tr><td colSpan={4}><NotAvailable>tidak ada selisih yang dihitung</NotAvailable></td></tr>}
              {p.deltas.map(d => {
                const tol = d.indicator_id === "additional_people_served" ? tolerance.people : d.indicator_id === "travel_time_saving_min" ? tolerance.minutes : null;
                const within = tol === null ? null : d.lo >= -tol && d.hi <= tol;
                const range = d.lo === d.hi ? num(d.lo, 1) : "[" + num(d.lo, 1) + "; " + num(d.hi, 1) + "]";
                return (
                  <tr key={d.indicator_id}>
                    <th scope="row">{indicatorLabel(d.indicator_id)}</th><td className="k4-num">{range} {unitHint[d.indicator_id] ?? ""}</td>
                    <td>{tol === null ? <NotAvailable>belum ditetapkan</NotAvailable> : "± " + num(tol, 1) + " " + (unitHint[d.indicator_id] ?? "")}</td>
                    <td>{within === null ? <Chip tone="na">Belum tersedia</Chip> : within ? <Chip tone="ok">Dalam toleransi</Chip> : <Chip tone="warn">Melampaui toleransi</Chip>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Scroller>
      </section>
      <div className="k4-grid2">
        <Panel title="Kelompok A" group={r.a_group} empty="Belum ada kandidat A." />
        <Panel title="Kelompok B" group={r.b_group} empty={r.panel_b_reason ?? "Kelompok B kosong; alasan tidak diberikan layanan."} reason={r.panel_b_reason} />
      </div>
    </>
  );
}

function Panel({ title, group, empty, reason }: { title: string; group: Alternative[]; empty: string; reason?: string | null }) {
  return (
    <section className="k4-panel" aria-label={title} data-testid={"panel-" + title.slice(-1).toLowerCase()}>
      <h2>{title}</h2>
      {group.length === 0 ? <p data-testid="panel-kosong"><NotAvailable>{reason ?? empty}</NotAvailable></p> : group.map(o => (
        <article key={o.alt_id} className="k4-card">
          <h3>{KIND_LABEL[o.kind]}</h3>
          {o.kind === "tanpa_proyek" && <p className="k4-meta" data-testid="catatan-baseline">Bernilai nol karena tanpa proyek (baseline), bukan data kosong.</p>}
          <p className="k4-meta">{o.alt_id}{o.site_candidate_id ? " · tapak " + o.site_candidate_id : ""}</p>
          <p><Chip tone={o.relocation === "tanpa" ? "ok" : "warn"}>{o.relocation === "tanpa" ? "Tanpa relokasi" : "Berpotensi relokasi"}</Chip></p>
          <dl className="k4-dl">
            {Object.entries(o.costs).map(([k, v]) => <div key={"c" + k} style={{ display: "contents" }}><dt>{indicatorLabel(k)}</dt><dd>{rupiah(v) ?? <NotAvailable>belum tersedia</NotAvailable>}</dd></div>)}
            {Object.entries(o.benefits).map(([k, v]) => <div key={"b" + k} style={{ display: "contents" }}><dt>{indicatorLabel(k)}</dt><dd>{v === null ? <NotAvailable>belum tersedia</NotAvailable> : num(v, 1) + " " + (unitHint[k] ?? "")}</dd></div>)}
            {o.affected && <><dt>Terdampak</dt><dd>{affectedText(o.affected)}</dd></>}
          </dl>
          {o.excluded_reasons.length > 0 && <p className="k4-meta">Dikeluarkan karena: {o.excluded_reasons.map(reasonLabel).join(", ")}</p>}
        </article>
      ))}
    </section>
  );
}
