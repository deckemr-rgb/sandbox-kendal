"use client";
import { useEffect, useMemo, useState } from "react";
import {
  COLUMN_LABEL, COVERAGE_COLUMNS, DAY_LABEL, EVIDENCE_CLASS, GEO_LABEL, OBSERVED_LABEL, SERVICE_STATUS,
  apiGet, familyLabel, num, reasonLabel, supportLabel, useResource, withSnapshot,
  type CatalogResponse, type CoverageCell, type CoverageColumn, type CoverageResponse, type CoverageRow, type FacilitiesResponse, type FacilityDetail, type Family, type ServiceUnit,
} from "../diagnosis/v4-api";
import { Chip, InfoNote, NotAvailable, PageHead, PartialNotice, Scroller, Section, SyntheticBanner, type Tone } from "../diagnosis/parts";

const PAGE = 12;
const FAMILY_ORDER: Family[] = ["pendidikan", "kesehatan", "pasar_rakyat", "pemerintahan", "pelayanan_sosial", "budaya", "olahraga", "keselamatan", "kebencanaan", "transportasi", "utilitas", "rth"];
const cellTone = (status: CoverageCell["status"]): Tone => (status === "tersedia" ? "ok" : status === "sebagian" ? "warn" : "na");
const cellCount = (cell: CoverageCell) => (cell.status !== "belum_tersedia" && cell.count !== null ? cell.count : null);
const cellText = (cell: CoverageCell) => (cell.status === "tersedia" ? "Tersedia" : cell.status === "sebagian" ? "Sebagian" : "Belum tersedia");
const supportTone = (level: number): Tone => (level >= 2 ? "ok" : level === 1 ? "info" : "na");

type Selected = { row: CoverageRow; column: CoverageColumn } | null;

export function DataWorkspace() {
  // Snapshot terbaru ditentukan server: tanpa ?snapshot= kita tidak mengirim snapshot_id; hasil coverage menyebut snapshot yang dipakai.
  const [requested] = useState(() => (typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("snapshot")));
  const [page, setPage] = useState(0);
  const catalog = useResource(signal => apiGet<CatalogResponse>("/catalog", signal), "catalog");
  const coverage = useResource(signal => apiGet<CoverageResponse>(withSnapshot("/coverage", requested), signal), "coverage:" + requested);
  const snapshot = coverage.state.phase === "ok" ? coverage.state.data.snapshot_id : requested;
  const facilities = useResource(coverage.state.phase === "loading" ? null : signal => apiGet<FacilitiesResponse>(withSnapshot("/facilities?limit=" + PAGE + "&offset=" + page * PAGE, snapshot), signal), "facilities:" + snapshot + coverage.state.phase + page);
  const [assetId, setAssetId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Selected>(null);

  useEffect(() => {
    if (assetId === null && facilities.state.phase === "ok" && facilities.state.data.items[0]) setAssetId(facilities.state.data.items[0].asset_id);
  }, [assetId, facilities.state]);
  const detail = useResource(assetId ? signal => apiGet<FacilityDetail>(withSnapshot("/facilities/" + encodeURIComponent(assetId), snapshot), signal) : null, "detail:" + assetId + ":" + snapshot);

  const failed = [["katalog", catalog.state], ["cakupan", coverage.state], ["fasilitas", facilities.state], ["detail fasilitas", detail.state]]
    .filter(([, state]) => (state as { phase: string }).phase === "error").map(([name]) => name as string);
  const synthetic = coverage.state.phase === "ok" && coverage.state.data.rows.some(row => row.evidence_class === "synthetic");
  const sources = detail.state.phase === "ok" ? detail.state.data.sources : [];

  return (
    <div className="k4-root" id="k4-root" data-testid="halaman-data">
      <PageHead active="/atlas/simulasi/data" title="Data dan cakupan fasilitas" lead="Katalog 12 keluarga layanan, cakupan data per subjenis, dan registri fasilitas. Setiap sel yang kosong menyebut alasannya; kosong tidak pernah ditulis sebagai nol." />
      <PartialNotice failed={failed} />
      <InfoNote testId="catatan-status"><strong>Apa yang nyata:</strong> inventaris fasilitas berasal dari sumber terbuka dan belum dicek di lapangan. <strong>Arti status:</strong> Teramati = tercatat langsung di sumber; Diestimasi = diturunkan atau dihitung; Asumsi = belum diverifikasi lapangan. Hanya baris berlabel &ldquo;Sintetis (ilustratif)&rdquo; yang berupa contoh demo.</InfoNote>
      {synthetic && <SyntheticBanner>Cakupan di bawah memuat baris berkelas bukti sintetis (fixture); angka bukan hasil pengumpulan data nyata.</SyntheticBanner>}

      <Section id="katalog" title="Katalog 12 keluarga layanan" state={catalog.state} reload={catalog.reload}>
        {data => {
          const byId = new Map(data.families.map(family => [family.family_id, family]));
          return (
            <>
              <p className="k4-meta">{data.families.length} keluarga terdaftar. Tingkat dukungan: 0 belum tersedia · 1 inventaris tersedia · 2 perhitungan berbasis aturan · 3 prediksi lolos uji.</p>
              <ul className="k4-cards" aria-label="Keluarga layanan">
                {FAMILY_ORDER.map(id => {
                  const family = byId.get(id);
                  return (
                    <li key={id} className="k4-card" data-family={id}>
                      <h3>{family?.label ? familyLabel(id) : familyLabel(id)}</h3>
                      {family ? <>
                        <p><Chip tone={supportTone(family.support_level)}>Dukungan katalog {family.support_level}: {supportLabel(family.support_level)}</Chip></p>
                        <p>{family.subtypes.length ? "Subjenis: " + family.subtypes.map(s => s.replace(/_/g, " ")).join(", ") : <NotAvailable>belum ada subjenis terdaftar</NotAvailable>}</p>
                        <p className="k4-meta">{family.source_ids.length ? "Sumber: " + family.source_ids.join(", ") : "Sumber katalog belum terdaftar"}</p>
                      </> : <p><NotAvailable>keluarga tidak ada dalam respons katalog</NotAvailable></p>}
                    </li>
                  );
                })}
              </ul>
            </>
          );
        }}
      </Section>

      <Section id="cakupan" title="Matriks cakupan: keluarga × subjenis" state={coverage.state} reload={coverage.reload}
        aside={<span className="k4-meta">Snapshot {data_snapshot(coverage.state)}</span>}>
        {data => {
          const covered = new Set(data.rows.map(row => row.family_id));
          const missing = FAMILY_ORDER.filter(id => !covered.has(id));
          return (
            <>
              <Scroller label="Matriks cakupan data (dapat digulir)">
                <table className="k4-table" data-testid="matriks-cakupan">
                  <caption>Status data per keluarga dan subjenis. Pilih sel untuk menelusur alasan dan sumbernya.</caption>
                  <thead><tr><th scope="col">Keluarga</th><th scope="col">Subjenis</th>{COVERAGE_COLUMNS.map(c => <th key={c} scope="col">{COLUMN_LABEL[c]}</th>)}<th scope="col">Dukungan</th><th scope="col">Kelas bukti</th></tr></thead>
                  <tbody>
                    {data.rows.map(row => (
                      <tr key={row.family_id + row.subtype}>
                        <th scope="row">{familyLabel(row.family_id)}</th>
                        <td>{row.subtype.replace(/_/g, " ")}</td>
                        {COVERAGE_COLUMNS.map(column => {
                          const cell = row[column];
                          const active = selected?.row === row && selected.column === column;
                          return (
                            <td key={column}>
                              <button type="button" aria-pressed={active} aria-label={`${familyLabel(row.family_id)} ${row.subtype}, ${COLUMN_LABEL[column]}: ${cellText(cell)}${cellCount(cell) !== null ? ", " + cellCount(cell) : ""}. Lihat sumber dan alasan`} onClick={() => setSelected({ row, column })}>
                                <Chip tone={cellTone(cell.status)}>{cellText(cell)}{cellCount(cell) !== null ? " · " + num(cellCount(cell), 0) : ""}</Chip>
                              </button>
                            </td>
                          );
                        })}
                        <td><Chip tone={supportTone(row.support_level)}>{row.support_level} · {supportLabel(row.support_level)}</Chip></td>
                        <td><Chip tone={row.evidence_class === "synthetic" ? "synthetic" : "info"}>{EVIDENCE_CLASS[row.evidence_class] ?? row.evidence_class}</Chip></td>
                      </tr>
                    ))}
                    {missing.map(id => (
                      <tr key={"kosong-" + id} data-testid="baris-kosong">
                        <th scope="row">{familyLabel(id)}</th>
                        <td colSpan={COVERAGE_COLUMNS.length + 3}><NotAvailable>belum ada subjenis dengan data cakupan untuk keluarga ini</NotAvailable></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Scroller>
              <div aria-live="polite" data-testid="telusur-sel">
                {selected ? <CellTrace selected={selected} sources={sources} /> : <p className="k4-meta">Belum ada sel dipilih.</p>}
              </div>
            </>
          );
        }}
      </Section>

      <Section id="fasilitas" title="Registri fasilitas" state={facilities.state} reload={facilities.reload}>
        {data => (
          <div className="k4-grid2">
            <div>
              <h3>{data.total} fasilitas{data.total > data.items.length ? " (menampilkan " + (page * PAGE + 1) + "–" + (page * PAGE + data.items.length) + ")" : ""}</h3>
              <div className="k4-row">
                <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>Sebelumnya</button>
                <button type="button" disabled={(page + 1) * PAGE >= data.total} onClick={() => setPage(page + 1)}>Berikutnya</button>
              </div>
              {data.items.length === 0 ? <p><NotAvailable>belum ada fasilitas tercatat pada snapshot ini</NotAvailable></p> : (
                <ul className="k4-cards" aria-label="Daftar fasilitas">
                  {data.items.map(item => (
                    <li key={item.asset_id} className="k4-card">
                      <h3>{item.name}</h3>
                      <p><Chip tone={item.observed_status === "teramati" ? "ok" : item.observed_status === "diestimasi" ? "warn" : "synthetic"}>{OBSERVED_LABEL[item.observed_status]}</Chip></p>
                      <p className="k4-meta">{GEO_LABEL[item.geo_status] ?? item.geo_status} · zona {item.admin_code}</p>
                      <button type="button" aria-pressed={assetId === item.asset_id} onClick={() => setAssetId(item.asset_id)}>Lihat layanan dan sumber</button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div aria-live="polite" data-testid="detail-fasilitas">
              {detail.state.phase === "loading" && assetId && <p role="status">Memuat detail fasilitas…</p>}
              {detail.state.phase === "error" && <div className="k4-error" role="alert"><p><strong>Detail fasilitas gagal dimuat.</strong> {detail.state.error.message}</p><button type="button" onClick={detail.reload}>Coba lagi</button></div>}
              {detail.state.phase === "ok" && <FacilityPanel detail={detail.state.data} />}
            </div>
          </div>
        )}
      </Section>
    </div>
  );
}

function CellTrace({ selected, sources }: { selected: NonNullable<Selected>; sources: { source_id: string; title: string; accessed_date: string; license: string }[] }) {
  const { row, column } = selected;
  const cell = row[column];
  const known = new Map(sources.map(source => [source.source_id, source]));
  return (
    <div className="k4-card" data-testid="telusur-isi">
      <h3>{familyLabel(row.family_id)} · {row.subtype} · {COLUMN_LABEL[column]}</h3>
      <p><Chip tone={cellTone(cell.status)}>{cellText(cell)}</Chip> {cellCount(cell) !== null ? <>Jumlah: {num(cellCount(cell), 0)}</> : <NotAvailable reasons={cell.reason_codes} />}</p>
      {cell.reason_codes.length > 0 && cellCount(cell) !== null && <p className="k4-meta">Catatan: {cell.reason_codes.map(reasonLabel).join(", ")}</p>}
      <dl className="k4-dl">
        <dt>Hambatan</dt><dd>{row.blockers.length ? row.blockers.map(reasonLabel).join("; ") : "Tidak ada hambatan tercatat"}</dd>
        <dt>Sumber alternatif</dt><dd>{row.alt_sources.length ? row.alt_sources.join("; ") : "Belum ada"}</dd>
        <dt>Sumber rekaman</dt>
        <dd>{row.source_ids.length === 0 ? <NotAvailable>sumber belum terdaftar</NotAvailable> : (
          <ul className="k4-list">{row.source_ids.map(id => {
            const source = known.get(id);
            return <li key={id}><code>{id}</code>{source ? <> · {source.title} · diakses {source.accessed_date} · lisensi {source.license}</> : <span className="k4-meta"> · rincian sumber (judul, tanggal, lisensi) belum dimuat dari API</span>}</li>;
          })}</ul>
        )}</dd>
      </dl>
    </div>
  );
}

function FacilityPanel({ detail }: { detail: FacilityDetail }) {
  const { asset, services, sources } = detail;
  const families = useMemo(() => [...new Set(services.map(s => familyLabel(s.family_id)))], [services]);
  return (
    <article className="k4-card" aria-label={"Fasilitas " + asset.name}>
      <h3>{asset.name}</h3>
      <p><strong>1 bangunan · {services.length} layanan</strong>{services.length > 1 ? " (" + families.join(" dan ") + ")" : ""}</p>
      <dl className="k4-dl">
        <dt>Status data</dt><dd><Chip tone={asset.observed_status === "teramati" ? "ok" : asset.observed_status === "diestimasi" ? "warn" : "synthetic"}>{OBSERVED_LABEL[asset.observed_status]}</Chip></dd>
        <dt>Lokasi</dt><dd>{GEO_LABEL[asset.geo_status] ?? asset.geo_status} · zona {asset.admin_code}</dd>
        <dt>Pintu masuk</dt><dd>{asset.entrance_points.map((p, i) => <span key={i}>{p.lat.toFixed(4)}, {p.lon.toFixed(4)} (keyakinan geokode {p.geocode_confidence === null ? "belum tersedia" : num(p.geocode_confidence, 2)})</span>)}</dd>
      </dl>
      <ul className="k4-prio" aria-label="Layanan dalam bangunan">
        {services.map(service => <li key={service.service_id}><ServiceView service={service} /></li>)}
      </ul>
      <h3>Sumber</h3>
      {sources.length === 0 ? <NotAvailable>sumber belum terdaftar</NotAvailable> : (
        <ul className="k4-list">{sources.map(s => <li key={s.source_id}><strong>{s.title}</strong> · diakses {s.accessed_date} · lisensi {s.license}</li>)}</ul>
      )}
    </article>
  );
}

function ServiceView({ service }: { service: ServiceUnit }) {
  const cap = service.capacity;
  return (
    <div data-testid="layanan">
      <h3>{familyLabel(service.family_id)} · {service.subtype}</h3>
      <dl className="k4-dl">
        <dt>Status layanan</dt><dd><Chip tone={service.status === "aktif" ? "ok" : service.status === "tidak_diketahui" ? "na" : "warn"}>{SERVICE_STATUS[service.status]}</Chip></dd>
        <dt>Kapasitas</dt><dd>{cap ? `${cap.value} ${cap.unit} per ${cap.period.replace(/_/g, " ")} (sejak ${cap.effective_from})` : <NotAvailable reasons={service.reason_codes} />}</dd>
        <dt>Jadwal</dt><dd>{service.schedule?.length ? service.schedule.map(s => `${DAY_LABEL[s.day] ?? s.day} ${s.open}–${s.close}`).join(", ") : <NotAvailable>jadwal belum dicatat</NotAvailable>}</dd>
        <dt>Kelompok sasaran</dt><dd>{service.target_groups.length ? service.target_groups.join(", ") : <NotAvailable>belum dicatat</NotAvailable>}</dd>
        <dt>Terverifikasi</dt><dd>{service.verified_at ?? <NotAvailable>belum pernah diverifikasi</NotAvailable>}</dd>
      </dl>
    </div>
  );
}

const data_snapshot = (state: { phase: string; data?: CoverageResponse }) => (state.phase === "ok" && state.data ? state.data.snapshot_id : "belum tersedia");
