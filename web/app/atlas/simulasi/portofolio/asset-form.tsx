"use client";

import { useState, type FormEvent } from "react";
import geography from "../../../../../contracts/county/geography-index.json";
import macroCatalogue from "../../../../../contracts/kendal/macro-2026-11-30.json";
import type { Asset, Facility, Project, Recommendation, Service } from "./contract";

const districts = new Map(geography.kecamatan.map(area => [area.id,area.nama]));
const locations = [{id:"33.24",label:"Kabupaten Kendal · 33.24"}, ...[...geography.kecamatan, ...geography.desa].map(area => ({
  id: area.id, label: "districtId" in area ? `${area.nama} · ${districts.get(area.districtId as string)} · ${area.id}` : `${area.nama} · ${area.id}`,
}))];
export function areaName(id?: string) { return locations.find(area => area.id === id)?.label ?? id ?? "Tapak koordinat"; }
const shareKeys = ["production","supplier","workers","household","service"] as const;
const shareLabels = ["Produksi","Asal pemasok","Domisili pekerja","Rumah tangga","Penerima layanan"];
const activity = [["activity_before","Aktivitas tanpa proyek"],["activity_after","Aktivitas dengan proyek"],["unit_price","Harga per unit aktivitas (Rp miliar)"]] as const;
const money = [["output_before","Output tanpa proyek"],["inputs_before","Input antara tanpa proyek"],["output_after","Output dengan proyek"],["inputs_after","Input antara dengan proyek"],["local_purchases","Tambahan pembelian dari pemasok Kendal"],["local_wages","Tambahan upah penduduk Kendal"],["displacement_va","nilai tambah bruto kegiatan yang tergeser"]] as const;
const shares = [["supplier_va_share","Rasio nilai tambah bruto pemasok"],["household_spend_share","Bagian pendapatan yang dibelanjakan"],["household_local_share","Bagian belanja dari pemasok lokal"],["household_va_share","Rasio nilai tambah bruto atas belanja lokal"]] as const;
const demand = [["existing_capacity","Kapasitas layanan yang masih tersedia"],["reference_served","Volume terlayani dalam asumsi output"],["va_per_extra_unit","nilai tambah bruto per tambahan unit terlayani"]] as const;

type FieldProps = {name:string; label:string; initial?:string|number; type?:"number"|"text"; required?:boolean; max?: number; min?:number; step?:string; list?:string};
function Field({label,initial,type="text",step,...props}:FieldProps) {
  return <label>{label}<input {...props} type={type} defaultValue={initial ?? ""} step={type === "number" ? step ?? "any" : undefined} /></label>;
}
export type Editing = {kind:"project";asset?:Project} | {kind:"facility";asset?:Facility;recommendation?:Recommendation;year?:number};
export function AssetForm({editing,year,onCancel,onSave}:{editing:Editing;year:number;onCancel:()=>void;onSave:(asset:Project|Facility)=>void}) {
  const {asset} = editing;
  const project = editing.kind === "project" ? editing.asset : undefined;
  const facility = editing.kind === "facility" ? editing.asset : undefined;
  const suggestion = editing.kind === "facility" ? editing.recommendation : undefined;
  const start = asset?.start_year ?? (editing.kind === "facility" ? editing.year : undefined) ?? year;
  const [hasService,setHasService] = useState(!!project?.service);
  const [basis,setBasis] = useState(project?.service?.demand_by_year ? "annual" : project?.service?.units_per_activity != null ? "activity" : "fixed");
  const [weighted,setWeighted] = useState(!!project?.service?.ranking_weights);
  const [funding,setFunding] = useState(Object.entries(asset?.financing ?? {}).map(([y,value])=>({key:y,year:Number(y),value})));
  const [builds,setBuilds] = useState((asset?.construction ?? []).map((row,i) => ({key:String(i),...row})));
  const [regions,setRegions] = useState(Object.entries(asset?.allocations ?? {}).flatMap(([role,areas]) => Object.entries(areas).map(([id,value])=>({key:role+id,role,id,value:String(value)}))));
  const [error,setError] = useState("");
  function save(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const get = (key:string) => String(data.get(key) ?? "").trim();
    function optional(keys:readonly string[]) {
      return Object.fromEntries(keys.filter(k=>get(k) !== "").map(k=>[k,get(k)]));
    }
    const area = locations.find(row=>row.label === get("area") || row.id === get("area"));
    if (get("area") && !area) return setError("Pilih kecamatan atau desa yang tercantum pada daftar wilayah Kendal.");
    const lat = get("latitude"), lon = get("longitude");
    let geometry: Record<string,unknown>|undefined;
    if (get("geometry")) {
      try {geometry=JSON.parse(get("geometry"));} catch {return setError("Poligon tapak memerlukan GeoJSON yang sah.");}
      if (!geometry || !["Polygon","MultiPolygon"].includes(String(geometry.type)) || !Array.isArray(geometry.coordinates))
        return setError("Isi geometri Polygon atau MultiPolygon beserta koordinat WGS84.");
      if (lat || lon) return setError("Pilih salah satu bentuk tapak, titik atau poligon.");
    }
    if (!!lat !== !!lon || (!area && !lat && !geometry)) return setError("Pilih wilayah, poligon, atau isi pasangan lintang dan bujur lengkap.");
    if (Number(get("end_year")) < Number(get("start_year"))) return setError("Tahun akhir operasi harus sama dengan atau sesudah tahun mulai.");
    const allocations: NonNullable<Asset["allocations"]> = {};
    for (const row of regions) {
      const role = get("role"+row.key), value = get("share"+row.key), place = get("region"+row.key);
      const region = locations.find(item => item.label === place || item.id === place);
      if (!region) return setError("Pilih wilayah alokasi dari daftar Kendal.");
      const cells = allocations[role] ??= {};
      if (region.id in cells) return setError("Setiap wilayah hanya boleh diisi sekali untuk peran yang sama.");
      cells[region.id] = value;
    }
    const financing = Object.fromEntries(funding.map(row=>[get("fund_year"+row.key),get("fund_value"+row.key)]));
    if (funding.length !== Object.keys(financing).length) return setError("Gabungkan pembiayaan untuk tahun yang sama.");
    // Preserve archived fields beyond this editor, including per-sector orders, consumption baskets and future model extensions.
    const edited = new Set([...data.keys(),"construction","allocations","financing","service"]);
    const preserved = Object.fromEntries(Object.entries(asset ?? {}).filter(([key])=>!edited.has(key)));
    const common = {...preserved,id:asset?.id ?? suggestion?.facility_id ?? crypto.randomUUID(), name:get("name"),
      location:{...(area ? {area_id:area.id} : {}),...(lat ? {latitude:Number(lat),longitude:Number(lon)} : {}), ...(geometry ? {geometry} : {})},
      start_year:Number(get("start_year")), end_year:Number(get("end_year")), ...optional(["source","sector","labor_hours","operating_cost","local_production_share","supplier_sector","household_sector"]), ...(funding.length ? {financing} : {}),
      ...(regions.length ? {allocations} : {}), ...(builds.length ? { construction:builds.map(row => ({
        year:Number(get("build_year"+row.key)), capex:get("capex"+row.key), ...(row.source ? {source:row.source} : {}),
        ...(get("local"+row.key) ? {local_share:get("local"+row.key)} : {}),
        ...(get("va"+row.key) ? {va_share:get("va"+row.key)} : {}),
      })) } : {})};
    if (editing.kind === "project") {
      const catchment = locations.find(row=>row.id===get("catchment") || row.label===get("catchment"));
      if (hasService && get("catchment") && !catchment) return setError("Pilih wilayah jangkauan layanan dari daftar Kendal.");
      const service:Service|undefined = hasService ? { ...(project?.service?.production_area_id ? {production_area_id:project.service.production_area_id} : {}), id:get("service_id"),unit:get("unit"),priority:Number(get("priority")),
        existing_capacity:get("existing_capacity"), ...(basis==="annual" ? {demand_by_year:project?.service?.demand_by_year} : basis==="activity" ? {units_per_activity:get("units_per_activity")} : {demand:get("demand")}),reference_served:get("reference_served"),...optional(["va_per_extra_unit"]),
        ...(weighted ? {ranking_weights:{coverage:get("weight_coverage"),capex:get("weight_capex"),operating_cost:get("weight_operating_cost")}} : {}),
        ...(catchment ? {catchment_id:catchment.id} : {}),...(get("service_source") ? {source:get("service_source")} : {}) } : undefined;
      onSave({...common,kind:get("kind"), ...optional(["activity_unit",...[...activity,...money,...shares].map(([key])=>key)]), ...(service ? {service} : {})});
    } else {
      onSave({...common,service_id:get("service_id"),unit:get("unit"),added_capacity:get("added_capacity"),
        selected:get("selected") === "on", ...optional(["operating_cost","external_output","external_inputs","external_source"])});
    }
  }
  return <form className="pf-form" onSubmit={save}>
    <h3>{asset ? "Ubah" : "Tambah"} {editing.kind === "project" ? "proyek utama" : "fasilitas pendukung"}</h3>
    <div className="pf-fields">
      <Field label={editing.kind === "project" ? "Nama proyek" : "Nama fasilitas"} name="name" initial={asset?.name ?? suggestion?.name} required/>
      {editing.kind === "project" && <Field label="Jenis usulan" name="kind" initial={project?.kind} required/>}
      <Field label="Kode sektor ekonomi" name="sector" initial={asset?.sector} list="pf-sectors"/>
      <Field label="Kecamatan atau desa tapak" name="area" initial={asset?.location.area_id ? areaName(asset.location.area_id) : ""} list="pf-areas"/>
      <Field label="Mulai operasi" type="number" name="start_year" initial={start} step="1" required/>
      <Field label="Akhir operasi" type="number" name="end_year" initial={asset?.end_year ?? start} step="1" required/>
      <Field label="Sumber atau dasar asumsi" name="source" initial={asset?.source}/>
    </div>
    <datalist id="pf-areas">{locations.map(row=><option key={row.id} value={row.label}/>)}</datalist>
    <datalist id="pf-sectors">{macroCatalogue.baseline.sectors.map(row=><option key={row.id} value={row.id}>{row.title}</option>)}</datalist>
    <details open={!!asset?.location.latitude || !!asset?.location.geometry}><summary>Koordinat atau poligon tapak</summary><div className="pf-fields">
      <Field label="Lintang" name="latitude" type="number" initial={asset?.location.latitude} min={-90} max={90}/>
      <Field label="Bujur" name="longitude" type="number" initial={asset?.location.longitude} min={-180} max={180}/>
      <label>Geometri Polygon atau MultiPolygon (GeoJSON WGS84)<textarea name="geometry" defaultValue={asset?.location.geometry ? JSON.stringify(asset.location.geometry) : ""}/></label>
    </div></details>
    {editing.kind === "project" ? <>
      <details open><summary>Aktivitas dan nilai ekonomi tahunan</summary><p>Masukkan nilai uang dalam miliar rupiah harga konstan 2010. Isi nol untuk nilai yang diketahui nol. Kolom kosong menandai data yang belum diketahui.</p>
        <div className="pf-fields"><Field name="activity_unit" label="Satuan aktivitas fisik" initial={project?.activity_unit}/>
          {activity.map(([key,label])=><Field key={key} name={key} type="number" label={label} initial={project?.[key]}/>)}
          {money.map(([key,label])=><Field key={key} name={key} type="number" label={label} initial={project?.[key]}/>)}
        </div>
      </details>
      <details open={shares.some(([key])=>project?.[key] != null)}><summary>Pemasok dan rumah tangga</summary><p>Isi rasio 0–1 sesuai sumber.</p><div className="pf-fields">
        <Field label="Kode sektor pemasok" name="supplier_sector" list="pf-sectors" initial={asset?.supplier_sector}/>
        <Field label="Kode sektor belanja rumah tangga" name="household_sector" list="pf-sectors" initial={asset?.household_sector}/>
        {shares.map(([key,label])=><Field key={key} name={key} type="number" label={label} initial={project?.[key]} min={0} max={1}/>)}
      </div></details>
      <label className="pf-toggle"><input type="checkbox" checked={hasService} onChange={event=>setHasService(event.target.checked)}/>Proyek membutuhkan layanan bersama</label>
      {hasService && <div className="pf-fields">
        <Field name="service_id" label="Kode layanan bersama" initial={project?.service?.id} required/>
        <Field name="unit" label="Satuan layanan" initial={project?.service?.unit} required/>
        <Field name="catchment" label="Wilayah jangkauan layanan" list="pf-areas" initial={project?.service?.catchment_id ? areaName(project.service.catchment_id) : ""}/>
        <Field name="service_source" label="Sumber kebutuhan layanan" initial={project?.service?.source}/>
        <label>Dasar kebutuhan layanan<select value={basis} onChange={e=>setBasis(e.target.value)}>{project?.service?.demand_by_year && <option value="annual">Jadwal kebutuhan tahunan</option>}<option value="fixed">Kebutuhan tetap</option><option value="activity">Turunan aktivitas fisik</option></select></label>
        {basis==="annual" ? <dl>{Object.entries(project?.service?.demand_by_year ?? {}).map(([y,v])=><div key={y}><dt>{y}</dt><dd>{v} {project?.service?.unit}</dd></div>)}</dl> : basis==="activity" ? <Field key="derived" name="units_per_activity" label="Unit layanan per unit tambahan aktivitas" type="number" min={0} initial={project?.service?.units_per_activity} required/> :
          <Field key="fixed" name="demand" label="Kebutuhan layanan" type="number" min={0} initial={project?.service?.demand} required/>}
        {demand.map(([key,label])=><Field key={key} name={key} label={label} type="number" min={key==="va_per_extra_unit" ? undefined : 0} initial={project?.service?.[key]} required={key!=="va_per_extra_unit"}/>)}
        <Field name="priority" type="number" label="Urutan pelayanan (angka kecil lebih awal)" initial={project?.service?.priority ?? 1} step="1" min={0} required/>
        <label className="pf-toggle"><input type="checkbox" checked={weighted} onChange={e=>setWeighted(e.target.checked)}/>Gunakan bobot pemeringkatan fasilitas</label>
        {weighted && <><Field name="weight_coverage" label="Bobot cakupan (0–1)" type="number" min={0} max={1} initial={project?.service?.ranking_weights?.coverage} required/>
          <Field name="weight_capex" label="Bobot investasi (0–1)" type="number" min={0} max={1} initial={project?.service?.ranking_weights?.capex} required/>
          <Field name="weight_operating_cost" label="Bobot biaya operasi (0–1)" type="number" min={0} max={1} initial={project?.service?.ranking_weights?.operating_cost} required/></>}
      </div>}
    </> : <>
      <div className="pf-fields">
        <Field name="service_id" label="Kode layanan bersama" initial={facility?.service_id ?? suggestion?.service_id} required/>
        <Field name="unit" label="Satuan layanan" initial={facility?.unit ?? suggestion?.unit} required/>
        <Field name="added_capacity" type="number" min={0} label="Tambahan kapasitas" initial={facility?.added_capacity ?? suggestion?.added_capacity ?? suggestion?.covered} required/>
        <Field name="external_output" type="number" label="Output ke pembeli eksternal (Rp miliar)" initial={facility?.external_output}/>
        <Field name="external_inputs" type="number" label="Input antara penjualan eksternal (Rp miliar)" initial={facility?.external_inputs}/>
        <Field name="external_source" label="Bukti penjualan eksternal" initial={facility?.external_source}/>
      </div><label className="pf-toggle"><input type="checkbox" name="selected" defaultChecked={facility?.selected ?? !!suggestion}/>Aktifkan fasilitas ini dalam simulasi</label>
    </>}
    <details open={!!funding.length || asset?.operating_cost!=null}><summary>Pembiayaan, operasi dan tenaga kerja</summary>
      <div className="pf-fields"><Field name="operating_cost" type="number" min={0} label="Biaya operasi (Rp miliar/tahun)" initial={asset?.operating_cost}/>
        <Field name="labor_hours" type="number" min={0} label="Tambahan jam kerja per tahun" initial={asset?.labor_hours}/>
        <Field name="local_production_share" type="number" min={0} max={1} label="Pangsa produksi lokal (0–1)" initial={asset?.local_production_share}/></div>
      {funding.map(row=><div className="pf-fields" key={row.key}><Field name={"fund_year"+row.key} label="Tahun pembiayaan" type="number" step="1" initial={row.year} required/>
        <Field name={"fund_value"+row.key} label="Pembiayaan (Rp miliar)" type="number" min={0} initial={row.value} required/>
        <button type="button" onClick={()=>setFunding(funding.filter(item=>item.key!==row.key))}>Hapus pembiayaan</button></div>)}
      <button type="button" onClick={()=>setFunding([...funding,{key:crypto.randomUUID(),year:start,value:""}])}>Tambah tahun pembiayaan</button>
    </details>
    <details open={!!builds.length}><summary>Investasi konstruksi per tahun</summary>
      {builds.map(row=><div key={row.key} className="pf-fields pf-repeat">
        <Field label="Tahun konstruksi" type="number" name={"build_year"+row.key} initial={row.year} step="1" required/>
        <Field label="Investasi (Rp miliar)" type="number" name={"capex"+row.key} initial={row.capex} min={0} required/>
        <Field label="Porsi belanja lokal (0–1)" type="number" name={"local"+row.key} initial={row.local_share} min={0} max={1}/>
        <Field label="Rasio nilai tambah bruto konstruksi (0–1)" type="number" name={"va"+row.key} initial={row.va_share} min={0} max={1}/>
        <button type="button" onClick={()=>setBuilds(builds.filter(r=>r.key!==row.key))}>Hapus tahun</button>
      </div>)}
      <button type="button" onClick={()=>setBuilds([...builds,{key:crypto.randomUUID(),year:start-1,capex:""}])}>Tambah tahun konstruksi</button>
    </details>
    <details open={!!regions.length}><summary>Wilayah penerima dan alokasi</summary><p>Isi bagian yang diketahui untuk setiap peran. Sisa alokasi tetap dapat ditelusuri pada hasil.</p>
      {regions.map(row=><div key={row.key} className="pf-fields pf-repeat"><label>Peran wilayah<select name={"role"+row.key} defaultValue={row.role}>
        {shareKeys.map((role,i)=><option value={role} key={role}>{shareLabels[i]}</option>)}</select></label>
        <Field name={"region"+row.key} label="Wilayah penerima" initial={row.id ? areaName(row.id) : ""} list="pf-areas" required/>
        <Field name={"share"+row.key} label="Bagian alokasi (0–1)" initial={row.value} type="number" min={0} max={1} required/>
        <button type="button" onClick={()=>setRegions(regions.filter(item=>item.key!==row.key))}>Hapus alokasi</button>
      </div>)}
      <button type="button" onClick={()=>setRegions([...regions,{key:crypto.randomUUID(),role:"production",id:"",value:""}])}>Tambah wilayah penerima</button>
    </details>
    {error && <p role="alert" className="pf-error">{error}</p>}
    <div className="pf-actions"><button type="submit" className="pf-primary">Terapkan ke draf</button><button type="button" onClick={onCancel}>Batal</button></div>
  </form>;
}
