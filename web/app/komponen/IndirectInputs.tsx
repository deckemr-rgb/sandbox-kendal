"use client";

import geography from "../../../contracts/county/geography-index.json";

const fields = {
  sme_share: "Porsi pengadaan ke UMKM (%)",
  supplier_va_share: "Porsi nilai tambah pemasok (%)",
  supplier_wage_share: "Porsi upah dari nilai tambah pemasok (%)",
  project_wage_share: "Porsi upah dari nilai tambah langsung (%)",
  household_local_spend_share: "Porsi pendapatan yang dibelanjakan kembali di Kendal (%)",
} as const;
type Factor = keyof typeof fields;
type Recipient = { id: string; supplier: string; household: string };
export type IndirectDraft = Record<Factor, string> & { note: string; recipients: Recipient[] };
export const emptyIndirect: IndirectDraft = {
  sme_share: "", supplier_va_share: "", supplier_wage_share: "", project_wage_share: "", household_local_spend_share: "",
  note: "", recipients: [],
};
export const portIndirectTest: IndirectDraft = {
  sme_share: "50", supplier_va_share: "40", supplier_wage_share: "50", project_wage_share: "40", household_local_spend_share: "60",
  note: "Ilustrasi uji Pelabuhan Kendal. Porsi transaksi dan domisili belum dikalibrasi dari data lapangan.",
  recipients: [{id: "33.24.08.2014", supplier: "60", household: "0"},
    {id: "33.24.08.2015", supplier: "30", household: "40"}, {id: "33.24.09.2010", supplier: "0", household: "40"}],
};
const percent = (value: string) => Number(value) / 100;
const factorKeys = Object.keys(fields) as Factor[];
const groups = geography.kecamatan.map(district => ({ district, villages: geography.desa.filter(item => item.districtId === district.id) }));
const total = (rows: Recipient[], key: "supplier" | "household") => rows.reduce((sum, row) => sum + Number(row[key]), 0);
const format = new Intl.NumberFormat("id-ID", {maximumFractionDigits: 4});

export function indirectInput(draft: IndirectDraft) {
  return {
    ...Object.fromEntries(factorKeys.map(key => [key, percent(draft[key])])),
    evidence_note: draft.note.trim() || undefined,
    distribution: draft.recipients.map(row => ({id: row.id, supplier_share: percent(row.supplier), household_share: percent(row.household)})),
  };
}

export function IndirectInputs({enabled, draft, onEnable, onChange, calibrated}: {
  enabled: boolean; draft: IndirectDraft; onEnable: (value: boolean) => void; onChange: (value: IndirectDraft) => void;
  calibrated?: boolean;
}) {
  const changeRecipient = (index: number, patch: Partial<Recipient>) => onChange({ ...draft,
    recipients: draft.recipients.map((row, item) => item === index ? {...row, ...patch} : row) });
  const supply = total(draft.recipients, "supplier");
  const household = total(draft.recipients, "household");
  return <fieldset className="km-fieldset" id="asumsi-dampak-lanjutan">
    <legend>Dampak tidak langsung</legend>
    <label className="km-indirect-toggle"><input type="checkbox" checked={enabled} onChange={event => onEnable(event.target.checked)}/> Hitung dampak tidak langsung</label>
    {enabled && <>
      <p className="km-explain">Masukkan porsi transaksi dan upah untuk satu putaran. Untuk isian mikro, pengadaan lokal dan upah langsung mengikuti perbandingan mikro.</p>
      <div className="km-controls">
        {factorKeys.filter(key => key !== "supplier_va_share" || !calibrated).map(key => <label key={key}>{fields[key]}<input type="number" min={0} max={100} step="any" required
          value={draft[key]} onChange={event => onChange({...draft, [key]: event.target.value})}/></label>)}
        <label>Dasar asumsi (opsional)<input type="text" maxLength={120} value={draft.note}
          onChange={event => onChange({...draft, note: event.target.value})}/></label>
      </div>
      {calibrated && <p className="km-explain">Porsi nilai tambah pemasok dihitung terpisah untuk konstruksi dan operasi dari Tabel I-O BPS Jawa Tengah.</p>}
      <h4>Lokasi pemasok dan domisili rumah tangga</h4>
      <p className="km-explain">Isi bobot dari total tiap jalur. Pemasok dan rumah tangga bisa berada di desa yang berbeda. Sisa bobot di bawah 100% tercatat sebagai belum teralokasi.</p>
      {draft.recipients.map((row, index) => <div className="km-controls km-recipients" key={index}>
        <label>Desa atau kelurahan penerima {index + 1}<select required value={row.id} onChange={event => changeRecipient(index, {id: event.target.value})}>
          <option value="">Pilih desa atau kelurahan</option>{groups.map(({district, villages}) => <optgroup key={district.id} label={district.nama}>
            {villages.map(village => <option key={village.id} value={village.id}
              disabled={draft.recipients.some((entry, item) => item !== index && entry.id === village.id)}>{village.nama}</option>)}
          </optgroup>)}
        </select></label>
        <label>Bobot pemasok {index + 1} (%)<input type="number" required min={0} max={100} step="any" value={row.supplier}
          onChange={event => changeRecipient(index, {supplier: event.target.value})}/></label>
        <label>Bobot rumah tangga {index + 1} (%)<input type="number" required min={0} max={100} step="any" value={row.household}
          onChange={event => changeRecipient(index, {household: event.target.value})}/></label>
        <button className="kd-button" type="button" onClick={() => onChange({...draft, recipients: draft.recipients.filter((_, item) => item !== index)})}>Hapus penerima {index + 1}</button>
      </div>)}
      <button className="kd-button" type="button" disabled={draft.recipients.length >= geography.desa.length}
        onClick={() => onChange({...draft, recipients: [...draft.recipients, {id: "", supplier: "0", household: "0"}]})}>Tambah desa penerima</button>
      <p className="km-explain">Bobot pemasok {format.format(supply)}% · Bobot rumah tangga {format.format(household)}%.
        {(supply > 100.00000001 || household > 100.00000001) && " Maksimum 100% untuk masing-masing jalur."}</p>
    </>}
  </fieldset>;
}
