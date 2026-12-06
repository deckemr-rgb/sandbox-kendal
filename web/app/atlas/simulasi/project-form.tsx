"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { MapPin } from "lucide-react";
import { countyExtent } from "../../wilayah-data/map-revc-contract";
import { calculateProject, defaultProjectInput, type ProjectInput, type ProjectSnapshot } from "./project-calculation";
import "./project-form.css";

export type ProjectLocation = { latitude: number; longitude: number };
export type SavedProject = ProjectLocation & { id: string; name: string; input: ProjectInput; snapshot: ProjectSnapshot };

type ProjectFormProps = {
  initialProject?: SavedProject;
  location: ProjectLocation | null;
  onRequestLocation: () => void;
  onCancel: () => void;
  onSaved: (project: SavedProject) => void;
};

type NumericKey = "investment" | "workers" | "year" | "localShare" | "valueAddedShare" | "smeShare"
  | "supplierValueAddedShare" | "supplierWageShare" | "projectWageShare" | "householdLocalSpendShare";
type CoordinateKey = keyof ProjectLocation;
type CoordinateDraft = Record<CoordinateKey, string>;
type LocationError = { field: CoordinateKey; message: string };

const numericFields = {
  investment: {
    label: "Nilai investasi",
    help: "Rp miliar harga konstan 2010. Gunakan koma atau titik untuk desimal, tanpa pemisah ribuan.",
    placeholder: "",
  },
  workers: {
    label: "Pekerja konstruksi",
    help: "Setara pekerja penuh waktu selama satu tahun.",
    placeholder: "",
  },
  year: {
    label: "Tahun belanja proyek",
    help: "Pilih satu tahun dalam rentang 2026–2070.",
    placeholder: defaultProjectInput.year,
  },
  localShare: {
    label: "Belanja di Kendal (%)",
    help: "Bagian investasi yang dibelanjakan di Kendal.",
    placeholder: "",
  },
  valueAddedShare: {
    label: "Nilai tambah langsung (%)",
    help: "Bagian belanja di Kendal yang menjadi nilai tambah langsung, termasuk upah dan laba.",
    placeholder: "",
  },
  smeShare: {
    label: "Bagian UMKM (%)",
    help: "Bagian penjualan pemasok Kendal yang diterima UMKM.",
    placeholder: "",
  },
  supplierValueAddedShare: {
    label: "Porsi nilai tambah pemasok (%)",
    help: "Bagian penjualan pemasok yang menjadi nilai tambah.",
    placeholder: "",
  },
  supplierWageShare: {
    label: "Porsi upah pemasok (%)",
    help: "Bagian nilai tambah pemasok yang dibayarkan sebagai upah.",
    placeholder: "",
  },
  projectWageShare: {
    label: "Porsi upah proyek (%)",
    help: "Bagian nilai tambah langsung proyek yang dibayarkan sebagai upah.",
    placeholder: "",
  },
  householdLocalSpendShare: {
    label: "Porsi belanja kembali di Kendal (%)",
    help: "Bagian pendapatan pekerja yang dibelanjakan di Kendal.",
    placeholder: "",
  },
} satisfies Record<NumericKey, { label: string; help: string; placeholder: string }>;

function coordinateDraft(location: ProjectLocation | null): CoordinateDraft {
  return {
    latitude: location?.latitude.toFixed(7) ?? "",
    longitude: location?.longitude.toFixed(7) ?? "",
  };
}

function decimalCoordinate(value: string) {
  const trimmed = value.trim();
  return /^-?\d+(?:[.,]\d+)?$/.test(trimmed) ? Number(trimmed.replace(",", ".")) : NaN;
}

function checkLocation(draft: CoordinateDraft): ProjectLocation | LocationError {
  const [west, south, east, north] = countyExtent;
  const latitude = decimalCoordinate(draft.latitude);
  const longitude = decimalCoordinate(draft.longitude);
  if (!Number.isFinite(latitude) || latitude < south || latitude > north) {
    return { field: "latitude", message: "Isi lintang proyek di area peta Kendal atau pilih titik langsung di peta." };
  }
  if (!Number.isFinite(longitude) || longitude < west || longitude > east) {
    return { field: "longitude", message: "Isi bujur proyek di area peta Kendal atau pilih titik langsung di peta." };
  }
  return { latitude, longitude };
}

export default function ProjectForm({ initialProject, location, onRequestLocation, onCancel, onSaved }: ProjectFormProps) {
  const id = useId();
  const [draft, setDraft] = useState<ProjectInput>(() => initialProject?.input ?? defaultProjectInput);
  const mapLocation = location ?? initialProject ?? null;
  const [manualLocation, setManualLocation] = useState<{ source: ProjectLocation | null; draft: CoordinateDraft }>();
  const coordinates = manualLocation && manualLocation.source === mapLocation
    ? manualLocation.draft
    : coordinateDraft(mapLocation);
  const [locationError, setLocationError] = useState<LocationError>();
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const pending = useRef<AbortController | null>(null);

  useEffect(() => () => pending.current?.abort(), []);

  function update(field: "name" | NumericKey, value: string) {
    setDraft(previous => ({ ...previous, [field]: value }));
    setMessage("");
  }

  function updateCoordinate(field: CoordinateKey, value: string) {
    setManualLocation({ source: mapLocation, draft: { ...coordinates, [field]: value } });
    setLocationError(undefined);
    setMessage("");
  }

  function pickLocation() {
    setLocationError(undefined);
    setMessage("");
    onRequestLocation();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;

    const form = event.currentTarget;
    const name = draft.name.trim();
    if (!name) {
      setMessage("Isi nama proyek.");
      const nameField = form.elements.namedItem("name");
      if (nameField instanceof HTMLInputElement) nameField.focus();
      return;
    }
    const point = checkLocation(coordinates);
    if ("field" in point) {
      setLocationError(point);
      const input = form.elements.namedItem(point.field);
      if (input instanceof HTMLInputElement) input.focus();
      return;
    }
    setLocationError(undefined);
    setMessage("");
    setSaving(true);

    const controller = new AbortController();
    pending.current = controller;
    const input = { ...draft, name, ...point };
    let snapshot: ProjectSnapshot;
    try {
      snapshot = await calculateProject(input, controller.signal);
    } catch (cause) {
      if (!controller.signal.aborted) {
        setMessage(cause instanceof Error ? cause.message : "Perhitungan gagal. Coba simpan lagi.");
      }
      return;
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setSaving(false);
    }
    if (!controller.signal.aborted) {
      onSaved({ id: initialProject?.id ?? crypto.randomUUID(), name, ...point, input, snapshot });
    }
  }

  function renderNumeric(field: NumericKey, required = false) {
    const { label, help, placeholder } = numericFields[field];
    const inputId = `${id}-${field}`;
    return <div className="sim-project-field">
      <label htmlFor={inputId}>{label}</label>
      <input id={inputId} name={field} inputMode={field === "year" ? "numeric" : "decimal"} value={draft[field] ?? ""}
        required={required} placeholder={placeholder} aria-describedby={`${inputId}-help`}
        onChange={event => update(field, event.target.value)}/>
      <p id={`${inputId}-help`}>{help}</p>
    </div>;
  }

  return <section className="sim-project-form kd-card" aria-labelledby={`${id}-title`}>
    <header>
      <h2 id={`${id}-title`}>{initialProject ? "Ubah proyek" : "Tambah proyek"}</h2>
      <p>Isi data proyek untuk memperkirakan dampak ekonominya di Kendal.</p>
    </header>
    <form onSubmit={submit}>
      <fieldset disabled={saving} className="sim-project-form-fields" aria-label="Data proyek">
        <div className="sim-project-field">
          <label htmlFor={`${id}-name`}>Nama proyek</label>
          <input id={`${id}-name`} name="name" value={draft.name} onChange={event => update("name", event.target.value)}
            maxLength={120} placeholder="Misalnya Pembangunan pasar desa" required/>
        </div>
        <div className="sim-project-location">
          <div className="sim-project-location-head">
            <div>
              <h3>Lokasi proyek</h3>
              <p id={`${id}-location-help`}>Tandai lokasi di peta atau masukkan koordinat dalam derajat desimal.</p>
            </div>
            <button type="button" className="kd-button" onClick={pickLocation}>
              <MapPin size={17} aria-hidden="true"/> Pilih di peta
            </button>
          </div>
          <div className="sim-project-form-grid">
            {(["latitude", "longitude"] as const).map(field => <div className="sim-project-field" key={field}>
              <label htmlFor={`${id}-${field}`}>{field === "latitude" ? "Lintang" : "Bujur"}</label>
              <input id={`${id}-${field}`} name={field} value={coordinates[field]} inputMode={field === "latitude" ? "text" : "decimal"}
                placeholder={field === "latitude" ? "-6.950" : "110.220"} aria-required="true"
                aria-invalid={locationError?.field === field || undefined}
                aria-describedby={locationError?.field === field ? `${id}-location-error` : `${id}-location-help`}
                onChange={event => updateCoordinate(field, event.target.value)}/>
            </div>)}
          </div>
          {locationError && <p className="sim-project-error" role="alert" id={`${id}-location-error`}>{locationError.message}</p>}
        </div>
        <div className="sim-project-economy">
          <div>
            <h3>Perkiraan saat pembangunan</h3>
            <p>Perhitungan memakai belanja dan tenaga kerja untuk satu tahun.</p>
          </div>
          <div className="sim-project-form-grid">
            <div className="sim-project-assumption">
              <span>Wajib diisi</span>
              {renderNumeric("investment", true)}
            </div>
            <div className="sim-project-assumption">
              <span>Wajib diisi</span>
              {renderNumeric("year", true)}
            </div>
            <div className="sim-project-assumption">
              <span>Disarankan jika angkanya tersedia</span>
              {renderNumeric("workers")}
            </div>
          </div>
        </div>
        <details className="sim-project-advanced">
          <summary>Asumsi perhitungan lanjutan{/^\d{4}$/.test(draft.year) && <span> · Tahun {draft.year}</span>}</summary>
          <p>Isi porsi yang didukung data proyek. Isian kosong menunjukkan data belum tersedia. Angka yang Anda masukkan dipakai sebagai asumsi skenario.</p>
          <div className="sim-project-form-grid">
            {renderNumeric("localShare")}
            {renderNumeric("valueAddedShare")}
            {renderNumeric("smeShare")}
          </div>
          <div className="sim-project-household">
            <h3>Dampak rumah tangga (opsional)</h3>
            <p>Isi tiga porsi pertama untuk memperkirakan pendapatan rumah tangga. Tambahkan porsi belanja kembali untuk memperkirakan belanjanya di Kendal.</p>
            <div className="sim-project-form-grid">
              {renderNumeric("supplierValueAddedShare")}
              {renderNumeric("supplierWageShare")}
              {renderNumeric("projectWageShare")}
              {renderNumeric("householdLocalSpendShare")}
            </div>
          </div>
        </details>
      </fieldset>
      {message && <p className="sim-project-error" role="alert">{message}</p>}
      <div className="sim-project-form-actions">
        <button type="button" className="kd-button" onClick={onCancel} disabled={saving}>Batal</button>
        <button type="submit" className="kd-button kd-primary" disabled={saving}>
          {saving ? "Menghitung dampak…" : "Simpan dan lihat dampak"}
        </button>
      </div>
      {saving && <p className="sim-project-saving" role="status">Sedang menghitung dampak proyek.</p>}
    </form>
  </section>;
}
