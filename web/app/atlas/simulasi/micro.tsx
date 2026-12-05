import { useId } from "react";

const activities = { without: "Tanpa skenario", with_scenario: "Dengan skenario" } as const;
const measures = {
  volume_units: { label: "Volume", unit: "", max: 1_000_000_000, required: true },
  unit_price_real_idr: { label: "Harga satuan", unit: "Rp", max: 1_000_000_000, required: true },
  inputs_real_idr_billion: { label: "Input antara", unit: "Rp miliar", max: 1_000_000, required: true },
  wages_real_idr_billion: { label: "Upah", unit: "Rp miliar", max: 1_000_000, required: true },
  local_input_share: { label: "Porsi input dari pemasok Kendal", unit: "%", max: 100, required: false },
  direct_fte: { label: "Pekerjaan langsung", unit: "FTE", max: 1_000_000, required: false },
  user_unit_price_real_idr: { label: "Tarif dibayar pengguna", unit: "Rp", max: 1_000_000_000, required: false },
} as const;

type ActivitySide = keyof typeof activities;
type Measure = keyof typeof measures;
type ActivityDraft = Record<Measure, string>;
export type MicroDraft = { year: string; unit: string; evidence: string } & Record<ActivitySide, ActivityDraft>;

const emptyActivity: ActivityDraft = {
  volume_units: "", unit_price_real_idr: "", inputs_real_idr_billion: "", wages_real_idr_billion: "",
  local_input_share: "", direct_fte: "", user_unit_price_real_idr: "",
};
export const emptyMicro = { year: "", unit: "", evidence: "", without: emptyActivity, with_scenario: emptyActivity };

function activityInput(activity: ActivityDraft) {
  return Object.fromEntries(Object.entries(activity).filter(([, value]) => value !== "").map(([key, value]) =>
    [key, Number(value) / (key === "local_input_share" ? 100 : 1)]));
}

export function microInput(draft: MicroDraft) {
  return {
    year: Number(draft.year), unit: draft.unit.trim(), evidence_note: draft.evidence.trim() || undefined,
    without: activityInput(draft.without), with_scenario: activityInput(draft.with_scenario),
  };
}

export function MicroInputs({ draft, onChange, enabled, onEnable }: {
  draft: MicroDraft; onChange: (draft: MicroDraft) => void; enabled: boolean; onEnable: (value: boolean) => void;
}) {
  const title = useId();
  const priceHelp = useId();
  return <section className="sim-micro" aria-labelledby={title}>
    <div className="sim-micro-head">
      <h3 id={title}>Dampak mikro</h3>
      <label><input type="checkbox" checked={enabled} onChange={event => onEnable(event.target.checked)}/> Hitung dampak mikro</label>
    </div>
    {enabled && <>
      <p>Bandingkan kegiatan produksi di Kendal selama satu tahun. Pakai satuan yang sama dan harga konstan 2010 untuk kedua kondisi. Isi 0 bila besaran memang nol.</p>
      <div className="sim-micro-meta">
        <label>Tahun dampak<input type="number" min={2026} max={2070} step={1} required value={draft.year}
          onChange={event => onChange({ ...draft, year: event.target.value })}/></label>
        <label>Satuan volume<input type="text" maxLength={120} required value={draft.unit} placeholder="Contoh: ton atau layanan"
          onChange={event => onChange({ ...draft, unit: event.target.value })}/></label>
        <label>Catatan sumber mikro (opsional)<input type="text" maxLength={120} value={draft.evidence}
          onChange={event => onChange({ ...draft, evidence: event.target.value })}/></label>
      </div>
      <p id={priceHelp}>Harga satuan menilai keluaran operator. Isi tarif pengguna secara terpisah bila berbeda, termasuk 0 untuk layanan gratis. Jika tarif kosong, model memakai harga satuan sebagai tarif. Input antara mencakup pembelian barang dan jasa dari pemasok. Catat upah secara terpisah.</p>
      <div className="sim-micro-pair">
        {(Object.keys(activities) as ActivitySide[]).map(side => <fieldset className="km-fieldset" key={side}>
          <legend>{activities[side]}</legend>
          <div className="sim-micro-fields">
            {(Object.keys(measures) as Measure[]).map(key => {
              const { label, unit, max, required } = measures[key];
              return <label key={key}>{label} {activities[side].toLowerCase()}{unit ? ` (${unit})` : ""}
                <input type="number" min={0} max={max} step="any" inputMode="decimal" required={required}
                  aria-describedby={key === "unit_price_real_idr" || key === "user_unit_price_real_idr" ? priceHelp : undefined}
                  value={draft[side][key]} onChange={event => onChange({ ...draft, [side]: { ...draft[side], [key]: event.target.value } })}/>
              </label>;
            })}
          </div>
        </fieldset>)}
      </div>
    </>}
  </section>;
}

const indicators = {
  output_real_idr_billion: "Nilai keluaran operator",
  operator_residual_real_idr_billion: "Sisa operasi setelah input dan upah",
  worker_wages_real_idr_billion: "Upah pekerja",
  worker_fte: "Pekerjaan langsung (FTE)",
  local_supplier_receipts_real_idr_billion: "Pembayaran ke pemasok Kendal",
  inputs_outside_kendal_real_idr_billion: "Pembelian input dari luar Kendal",
  consumer_spend_real_idr_billion: "Pengeluaran pengguna",
  direct_value_added_real_idr_billion: "Nilai tambah langsung kegiatan Kendal",
} as const;
type Indicator = keyof typeof indicators;
type Values = Record<Indicator, number | null>;
export type MicroResult = {
  year: number; unit: string; evidence_note?: string | null; without: Values; with_scenario: Values; delta: Values;
  common_volume_units: number; common_volume_user_saving_real_idr_billion: number;
};

const formatter = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 6 });
const format = (value: number | null) => value === null ? "—" : formatter.format(value);

export function MicroResults({ result }: { result: MicroResult }) {
  const title = useId();
  return <section className="sim-micro-results" aria-labelledby={title}>
    <h4 id={title}>Hasil mikro tahunan</h4>
    <p className="km-explain">{result.year} · Simulasi berdasarkan asumsi pengusul · {result.evidence_note || "Sumber angka belum dicatat."}</p>
    <div className="km-scroll" role="region" tabIndex={0} aria-label="Gulir tabel dampak mikro">
      <table aria-label="Tabel dampak mikro tahunan">
        <caption>Dampak mikro {result.year} dalam Rp miliar harga konstan 2010, kecuali FTE.</caption>
        <thead><tr><th scope="col">Indikator</th><th scope="col">Tanpa skenario</th><th scope="col">Dengan skenario</th><th scope="col">Perubahan</th></tr></thead>
        <tbody>{(Object.keys(indicators) as Indicator[]).map(key => <tr key={key}>
          <th scope="row">{indicators[key]}</th><td>{format(result.without[key])}</td><td>{format(result.with_scenario[key])}</td><td>{format(result.delta[key])}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <p className="km-explain">{result.common_volume_units > 0 ?
      `Penghematan tarif pada ${format(result.common_volume_units)} ${result.unit} yang sama mencapai ${format(result.common_volume_user_saving_real_idr_billion)} Rp miliar. Angka negatif berarti tarif naik.` :
      "Salah satu kondisi memiliki volume nol. Perubahan pengeluaran pengguna mencerminkan perubahan transaksi, tanpa volume bersama untuk menghitung penghematan tarif."}</p>
    <p className="km-explain">Selisih nilai tambah langsung, yaitu nilai keluaran dikurangi input antara, masuk sekali ke PDRB pada {result.year}. Upah termasuk dalam nilai tambah. Pembayaran pemasok mengukur pengadaan, dan penghematan tarif hanya mengukur perubahan harga pada volume bersama. Tanda — berarti asumsi belum cukup.</p>
  </section>;
}
