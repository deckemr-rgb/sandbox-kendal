
import { LockKeyhole } from "lucide-react";
import { formatValue, statusLabel, type Assumption, type Groups, type Json, type Program, type ProgramCase } from "./contract";

type FieldKind = "decimal" | "integer" | "date" | "json";
type Field = [label: string, unit?: string, kind?: FieldKind];
const fields: Record<string, Field> = {
  project_id: ["ID proyek"], proponent: ["Pengusul"], sector: ["Sektor"], admin_ids: ["Kode wilayah BIG", undefined, "json"],
  site: ["Lokasi tapak"], polygon: ["Poligon tapak"], effective_date: ["Tanggal berlaku", undefined, "date"],
  land_use: ["Penggunaan lahan"], zoning_document: ["Dokumen zonasi"], tenure: ["Status penguasaan lahan"],
  feature_id: ["ID objek"], phase_id: ["Fase objek"], operation: ["Aksi objek"], geometry: ["Geometri"],
  height_m: ["Tinggi objek", "m", "decimal"], floors: ["Jumlah lantai", "lantai", "integer"],
  elevation_m: ["Elevasi", "m", "decimal"], access: ["Jalan dan gerbang"], buffers: ["Zona penyangga"],
  horizontal_crs: ["Sistem koordinat horizontal"], vertical_datum: ["Datum vertikal"], design_source: ["Sumber desain"],
  depth_lws: ["Kedalaman Tahap 2", "m LWS", "decimal"], vessel: ["Kapal rencana"],
  capital_dredging_m3: ["Keruk awal", "m³", "decimal"], maintenance_dredging_m3: ["Keruk pemeliharaan", "m³/tahun", "decimal"],
  sediment_case: ["Mitigasi sedimentasi (none / breakwater / combined)"], disposal_site: ["Lokasi material keruk"], construction_schedule: ["Jadwal konstruksi", "tahun", "json"],
  operation_schedule: ["Awal operasi", "tahun", "integer"], capacity: ["Kapasitas", "ton/tahun", "decimal"],
  phase3_trigger: ["Pemicu utilisasi Tahap 3", "fraksi", "decimal"], replacement_schedule: ["Jadwal penggantian", "tahun", "json"],
  origin: ["Asal kargo"], destination: ["Tujuan kargo"], cargo_slice_id: ["ID potongan kargo"], teu: ["Arus peti kemas", "TEU/tahun", "decimal"],
  tonnes: ["Arus muatan", "ton/tahun", "decimal"], ship_calls: ["Panggilan kapal", "panggilan/tahun", "integer"],
  capture_share: ["Pangsa alih", "fraksi", "decimal"], tariff: ["Tarif", undefined, "decimal"], travel_time: ["Waktu tempuh", "menit", "decimal"],
  truck_trips: ["Ritase truk", "rit/hari", "decimal"], alternative_route: ["Rute alternatif"], worker_access: ["Akses pekerja"],
  conversion_basis: ["Basis konversi"], capex: ["Belanja modal", "IDR", "decimal"], opex: ["Biaya operasi", "IDR/tahun", "decimal"],
  revenue: ["Pendapatan", "IDR/tahun", "decimal"], contingency: ["Kontingensi", "IDR", "decimal"], price_basis: ["Basis harga"],
  exchange_rate: ["Kurs", "IDR/USD", "decimal"], discount_rate: ["Tingkat diskonto", "fraksi", "decimal"],
  financing_schedule: ["Jadwal pendanaan", undefined, "json"], debt: ["Utang", "IDR", "decimal"],
  tax: ["Tarif pajak", "fraksi", "decimal"], residual_value: ["Nilai sisa", "IDR", "decimal"], institution: ["Skenario kelembagaan"],
  fiscal_recipient: ["Penerima fiskal"], construction_fte_years: ["Pekerjaan konstruksi", "FTE-tahun", "decimal"],
  operation_fte: ["Pekerjaan operasi", "FTE", "decimal"], occupation: ["Keterampilan pekerja"],
  local_hires: ["Target pekerja lokal", "FTE", "decimal"], wages: ["Upah", "IDR/bulan", "decimal"],
  worker_origin: ["Asal pekerja"], supplier_sector: ["Sektor pemasok"], supplier_location: ["Lokasi pemasok"],
  local_share: ["Porsi pengadaan lokal", "fraksi", "decimal"], livelihood: ["Mata pencaharian terdampak"],
  alternative_public_spend: ["Belanja publik alternatif", "IDR", "decimal"], land_cover: ["Perubahan tutupan", "ha", "decimal"],
  water: ["Kebutuhan air", "m³/tahun", "decimal"], energy: ["Kebutuhan energi", "kWh/tahun", "decimal"],
  waste: ["Limbah", "ton/tahun", "decimal"], emissions: ["Emisi", "tCO₂e/tahun", "decimal"],
  vehicle_activity: ["Aktivitas kendaraan", "kendaraan-km/tahun", "decimal"], runoff: ["Limpasan", "m³", "decimal"],
  drainage: ["Drainase"], receptor: ["Penerima paparan"], flood: ["Bahaya banjir dan rob"], habitat: ["Habitat"],
  mitigation_cost: ["Biaya mitigasi", "IDR", "decimal"], mitigation_year: ["Tahun mitigasi", "tahun", "integer"],
  baseline_value: ["Nilai pembanding"], unit: ["Satuan"], lower: ["Batas bawah", undefined, "decimal"],
  upper: ["Batas atas", undefined, "decimal"], range_position: ["Posisi dalam rentang"], rationale: ["Alasan pemilihan"],
  evidence_class: ["Kelas bukti"], observed_at: ["Tanggal observasi", undefined, "date"], released_at: ["Tanggal publikasi", undefined, "date"],
  method: ["Metode"], comparator: ["Pembanding"], rights: ["Izin penggunaan"], owner: ["Penanggung jawab (PIC)"],
  verification: ["Langkah verifikasi"],
};

const fractions = new Set(["phase3_trigger", "capture_share", "discount_rate", "tax", "local_share"]);
const projectGroups = new Set(["design", "engineering", "market", "finance", "regional", "environment"]);
const locked: Record<string, string> = {
  project_id: "Identitas Program Pelabuhan Kendal.",
  polygon: "Sunting poligon melalui editor tapak.",
  geometry: "Sunting geometri melalui editor tapak.",
  feature_id: "Editor menyediakan ID untuk setiap objek.",
  phase_id: "Pilih fase melalui editor tapak.",
  operation: "Pilih aksi melalui editor tapak.",
  height_m: "Isi tinggi melalui editor tapak.",
  elevation_m: "Isi elevasi melalui editor tapak.",
  vertical_datum: "Datum sumber dikunci. Datum perubahan ditetapkan di editor.",
  depth_lws: "Kedalaman mengikuti pilihan kasus program.",
};
export type Edits = Record<string, Record<string, string>>;
const fieldInfo = (key: string): Field => fields[key] ?? [key.replaceAll("_", " ")];

const editText = (value: Json) => typeof value === "object" && value !== null ? JSON.stringify(value) : String(value ?? "");
export function editValues(groups: Groups): Edits {
  return Object.fromEntries(Object.entries(groups).map(([group, values]) =>
    [group, Object.fromEntries(Object.entries(values).map(([key, value]) => [key, editText(value)]))]));
}

function parseValue(key: string, text: string): Json {
  const [label, , kind] = fieldInfo(key);
  if (kind === "integer") {
    if (!/^\d+$/.test(text) || !Number.isSafeInteger(Number(text))) throw new Error(label + " harus bilangan bulat.");
    return Number(text);
  }
  if (kind === "decimal") {
    const normalized = text.replace(",", ".");
    if (!/^-?\d+(\.\d+)?$/.test(normalized)) throw new Error(label + " harus berupa angka desimal.");
    if (normalized.length > 96) throw new Error(label + " melampaui panjang desimal yang didukung.");
    if (fractions.has(key) && (Number(normalized) < 0 || Number(normalized) > 1)) {
      throw new Error(label + " harus berupa fraksi antara 0 dan 1.");
    }
    const [whole, fraction] = normalized.split(".");
    const decimals = fraction?.replace(/0+$/, "");
    return (whole.startsWith("-") && (Number(whole) || decimals) ? "-" : "") +
      BigInt(whole).toString().replace("-", "") + (decimals ? "." + decimals : "");
  }
  if (kind === "json") {
    try {
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed !== "object") throw new Error();
      return parsed;
    } catch { throw new Error(label + " harus berupa daftar atau objek JSON yang sah."); }
  }
  if (kind === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(text)) throw new Error(label + " harus berupa tanggal yang sah.");
  return text;
}

function activeField(group: string, key: string, selection: ProgramCase) {
  if (projectGroups.has(group) && !selection.phase_ids.length) return false;
  if (key === "phase3_trigger") return selection.phase_ids.includes("PH3");
  if (key === "tariff" || key === "teu") return selection.phase_ids.includes("PH2");
  return true;
}

export function changedGroups(program: Program, selection: ProgramCase, edits: Edits): Groups {
  const result: Groups = {};
  for (const {id, fields} of program.groups) {
    for (const key of fields) {
      const text = edits[id]?.[key]?.trim();
      if (!text || locked[key] || !activeField(id, key, selection)) continue;
      const value = parseValue(key, text);
      const source = program.prefill?.[key]?.value;
      if (source != null && (editText(source) === editText(value) ||
          fieldInfo(key)[2] === "decimal" && !fractions.has(key) &&
          /^-?\d+(\.\d+)?$/.test(String(source)) && parseValue(key, String(source)) === value)) continue;
      (result[id] ??= {})[key] = value;
    }
  }
  return result;
}

function SourceValue({source, unit, lockedReason}: {source?: Assumption; unit?: string; lockedReason?: string}) {
  const sourceId = source?.source_id ?? source?.evidence?.[0]?.source_id ?? source?.source_ids?.[0];
  const hasSource = source?.value != null;
  const range = source?.lower != null || source?.upper != null
    ? formatValue(source.lower) + " – " + formatValue(source.upper) + (unit ? " " + unit : "") : "Belum tercatat";
  return <div className="kd-field-source">
    <div className="kd-field-value"><LockKeyhole size={14} /><span>{hasSource ? formatValue(source?.value) : "Belum tersedia"}</span></div>
    <dl className="kd-field-facts">
      <div><dt>Sumber</dt><dd>{sourceId ?? "Belum tercatat"}{source?.evidence_class ? " · " + statusLabel(source.evidence_class) : ""}</dd></div>
      {source?.evidence?.[0]?.locator && <div><dt>Rujukan</dt><dd>{source.evidence[0].locator}</dd></div>}
      <div><dt>Satuan</dt><dd>{unit ?? "—"}</dd></div>
      <div><dt>Rentang</dt><dd>{range}{source?.range_label ? " · " + source.range_label : ""}
        {source?.range_position != null ? " · posisi " + formatValue(source.range_position) + " (fraksi)" : ""}</dd></div>
      <div><dt>Alasan</dt><dd>{source?.reason || source?.rationale || lockedReason ||
        (hasSource ? "Belum tercantum pada sumber." : "Katalog belum menyediakan nilai terverifikasi.")}</dd></div>
      <div><dt>PIC</dt><dd>{source?.owner ?? source?.pic ?? "Belum ditetapkan"}</dd></div>
      {(source?.verification || source?.method || source?.phase_id || source?.case_id) &&
        <div><dt>Metode / batas</dt><dd>{[source.verification, source.method, source.phase_id, source.case_id].filter(Boolean).join(" · ")}</dd></div>}
    </dl>
  </div>;
}

export function ProposalFields({program, selection, edits, update}: {
  program: Program; selection: ProgramCase; edits: Edits; update: (group: string, key: string, value: string) => void;
}) {
  return <div className="kd-groups">
    {program.groups.map(group => <details className="kd-group" key={group.id}>
      <summary>{group.title}</summary>
      <div className="kd-field-grid">{group.fields.map(key => {
        const [label, fallbackUnit, kind] = fieldInfo(key);
        const ref = key === "depth_lws" && selection.depth_lws != null
          ? {value: selection.depth_lws, unit: "m LWS", source_id: program.version} : program.prefill?.[key];
        const unit = ref?.unit ?? fallbackUnit;
        const labelText = label + " · nilai usulan";
        const id = "input-" + group.id + "-" + key;
        return <div className="kd-input-card" key={key}>
          <h3>{label}</h3>
          <SourceValue source={ref} unit={unit} lockedReason={locked[key]} />
          {!activeField(group.id, key, selection) ? <small className="kd-inactive">Di luar fase kasus terpilih.</small> : !locked[key] &&
            <div className="kd-override">
              <label htmlFor={id}>{labelText}</label>
              {fractions.has(key) && <small className="kd-muted">Gunakan fraksi 0–1.</small>}
              {kind === "json" ? <textarea id={id} maxLength={4096} rows={2} placeholder="Daftar atau objek JSON"
                value={edits[group.id]?.[key] ?? ""} onChange={event => update(group.id, key, event.target.value)} /> :
                <input id={id} type={kind === "date" ? "date" : "text"} maxLength={1000}
                  inputMode={kind === "decimal" ? "decimal" : kind === "integer" ? "numeric" : undefined}
                  placeholder={ref?.value == null ? "Isi bila tersedia" : "Ikuti nilai sumber"}
                  value={edits[group.id]?.[key] ?? ""} onChange={event => update(group.id, key, event.target.value)} />}
            </div>}
        </div>;
      })}</div>
    </details>)}
  </div>;
}
