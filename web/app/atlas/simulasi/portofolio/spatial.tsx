"use client";
import {useEffect,useState} from "react";
import type {Polygon, MultiPolygon, Position} from "geojson";
import type {Boundaries} from "../../../katalog/spatial";
import {countyExtent} from "../../../wilayah-data/map-revc-contract";
import {areaName} from "./asset-form";
import {number,type Amount,type Project,type Annual,type Snapshot} from "./contract";

const [west,south,east,north]=countyExtent;
const projectPoint=([lon,lat]:Position)=>[(lon-west)*700,(north-lat)*700];
type Box=[number,number,number,number];
const county:Box=[-4,-4,(east-west)*700+8,(north-south)*700+8];
function outline(geometry:Polygon|MultiPolygon) {
  const rings=geometry.type==="Polygon"?geometry.coordinates:geometry.coordinates.flat();
  let xmin=Infinity,ymin=Infinity,xmax=-Infinity,ymax=-Infinity;
  const path=rings.map(r=>r.map((position,i)=>{
    const [x,y]=projectPoint(position);
    xmin=Math.min(xmin,x);xmax=Math.max(xmax,x);ymin=Math.min(ymin,y);ymax=Math.max(ymax,y);
    return (i?"L":"M")+x.toFixed(4)+" "+y.toFixed(4);
  }).join("")+"Z").join("");
  const size=Math.max(xmax-xmin,ymax-ymin,0.8)*1.25;
  const box:Box=[(xmin+xmax-size)/2,(ymin+ymax-size)/2,size,size];
  return {path,box};
}
function useShapes(level:string,enabled:boolean) {
  const [rows,setRows]=useState<(ReturnType<typeof outline>&{id:string})[]>([]);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    if (!enabled) return;
    const controller=new AbortController();
    fetch("/wilayah-data/"+level+".geojson",{signal:controller.signal}).then(async res=>{
      if(!res.ok) throw Error();
      const data:Boundaries=await res.json();
      if(!controller.signal.aborted){setRows(data.features.map(f=>({id:String(f.id),...outline(f.geometry)})));setFailed(false);}
    }).catch(()=>{if(!controller.signal.aborted)setFailed(true);});
    return ()=>controller.abort();
  },[level,enabled]);
  return {rows,failed};
}
export function RegionalMap({values,year,annual,projects,snapshot,previous}:{values:Record<string,Amount>;year:number;annual?:Annual;projects:Project[];snapshot?:Snapshot;previous?:{id:string; change?:Amount|null}}) {
  const [district,setDistrict]=useState(""),[siteId,setSite]=useState(""),[zoom,setZoom]=useState(1);
  const sites=projects.map(p=>{
    const l=p.location;
    const coord=l.longitude!=null && l.latitude!=null ? projectPoint([l.longitude,l.latitude]):null;
    const geom=l.geometry?.type==="Polygon" || l.geometry?.type==="MultiPolygon" ? outline(l.geometry as unknown as Polygon|MultiPolygon):null;
    return {p,coord,geom};
  });
  const active=sites.find(s=>s.p.id===siteId);
  const districts=useShapes("kecamatan",true),villages=useShapes("desa",!!active||!!district);
  const region=active?.p.location.area_id??district;
  const boundary=[...districts.rows,...villages.rows].find(row=>row.id===region);
  const [x,y,width,height]=active?.geom?.box ?? (active?.coord ? [active.coord[0]-1.7,active.coord[1]-1.7,3.4,3.4] : boundary?.box??county);
  const w=width/zoom,h=height/zoom;
  const totals:Record<string,number>={};
  for(const [id,value] of Object.entries(values)) {
    if(value == null || value === "" || !Number.isFinite(Number(value)) || !/^33\.24\.\d{2}(\.|$)/.test(id)) continue;
    const key=id.slice(0,8);
    totals[key]=(totals[key]??0)+Number(value);
  }
  const magnitude=Math.max(1,...Object.values(totals).map(Math.abs));
  const districtKey = region?.slice(0,8);
  const regionalValue = districtKey ? totals[districtKey] : undefined;
  const name = (id:string) => areaName(id).split(" · ")[0];
  const ordered = Object.entries(totals).sort((a,b)=>Math.abs(b[1])-Math.abs(a[1]));
  function selectSite(id:string){setSite(id);setDistrict("");setZoom(1);}
  function selectDistrict(id:string){setDistrict(id);setSite("");setZoom(1);}
  function color(id:string) {
    const value = totals[id];
    if(value == null) return "#e4e9e5";
    if(value === 0) return "#f8f6e9";
    const lightness=79-38*Math.abs(value)/magnitude;
    return value>0 ? `hsl(165 44% ${lightness}%)` : `hsl(21 67% ${lightness}%)`;
  }
  return <section id="peta-dampak" className="pf-regional" aria-label="Peta dampak ekonomi Kendal">
    <div className="pf-map-heading"><h3>Perubahan ekonomi menurut kecamatan</h3>
      <p>Warna menunjukkan perubahan nilai ekonomi yang dapat ditempatkan di setiap kecamatan pada {year}.</p></div>
    <div className="pf-map-frame">
      <div className="pf-map-impact"><span>Seluruh portofolio dibanding kondisi tanpa proyek · {year}</span><strong>{annual?.delta == null ? "Belum diketahui" : (Number(annual.delta) > 0 ? "+" : "") + number(annual.delta) + " miliar rupiah"}</strong>{annual?.delta_status === "partial" && <small>Sebagian dampak sudah terhitung</small>}</div>
      {previous && <div className="pf-map-impact pf-map-change"><span>Perubahan dibanding <a href={"?versi="+encodeURIComponent(previous.id)+"#peta-dampak"}>portofolio sebelumnya</a> · {year}</span>
        <strong>{previous.change==null ? "Belum dapat dibandingkan" : (Number(previous.change)>0 ? "+" : "")+number(previous.change)+" miliar rupiah"}</strong></div>}
      <svg viewBox={[x+(width-w)/2,y+(height-h)/2,w,h].join(" ")} aria-label={"Peta perubahan ekonomi kecamatan tahun "+year}>
        {districts.rows.map(r=><path key={r.id} d={r.path} fill={color(r.id)} stroke={districtKey===r.id?"#153e33":"white"} strokeWidth={districtKey===r.id?2:1} vectorEffect="non-scaling-stroke" fillRule="evenodd" onClick={()=>selectDistrict(r.id)}>
          <title>{name(r.id)+" · "+(totals[r.id]==null?"Alokasi belum diketahui":number(totals[r.id])+" miliar rupiah")}</title></path>)}
        {(active||district) && villages.rows.map(r=><path key={r.id} d={r.path} fill="none" stroke="#829387" strokeWidth=".5" vectorEffect="non-scaling-stroke" pointerEvents="none"/>)}
        {sites.map(s=><g key={s.p.id} onClick={()=>selectSite(s.p.id)}><title>{s.p.name}</title>{s.geom && <path d={s.geom.path} fill="#e2ad53" fillOpacity=".55" stroke="#503812" vectorEffect="non-scaling-stroke"/>}{s.coord && <circle cx={s.coord[0]} cy={s.coord[1]} r={w/70} fill="#482541" stroke="white" vectorEffect="non-scaling-stroke"/>}{s.coord && (sites.length===1 || active?.p.id===s.p.id) && <text x={s.coord[0]} y={s.coord[1]-w/37} textAnchor="middle" fontSize={w/36} fontWeight="650" fill="#24352e" stroke="#fff" strokeWidth={w/180} paintOrder="stroke">{s.p.name}</text>}</g>)}
      </svg>
      <div className="pf-actions"><button type="button" aria-label="Perbesar peta" disabled={zoom>=64} onClick={()=>setZoom(v=>v*2)}>＋</button><button type="button" aria-label="Perkecil peta" disabled={zoom<=0.5} onClick={()=>setZoom(v=>v/2)}>−</button><button type="button" onClick={()=>selectDistrict("")}>Seluruh Kendal</button></div>
    </div>
    <div className="pf-map-inspector"><label>Lokasi proyek<select value={active?.p.id??""} onChange={e=>selectSite(e.target.value)}><option value="">Lihat seluruh proyek</option>{projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      {active && <p>{active.geom?"Peta menunjukkan batas tapak proyek.":active.coord?"Peta diperbesar ke koordinat tapak proyek.":region?"Lokasi tercatat di "+name(region)+". Koordinat tapak belum tersedia.":"Wilayah dan koordinat proyek belum diketahui."}</p>}
      <label>Kecamatan pada peta<select value={district} onChange={e=>selectDistrict(e.target.value)}><option value="">Pilih kecamatan</option>{districts.rows.map(r=><option key={r.id} value={r.id}>{name(r.id)}</option>)}</select></label>
      {districtKey && /^33\.24\.\d{2}$/.test(districtKey) && <p className="pf-area-reading" aria-live="polite"><strong>{name(districtKey)}</strong>{regionalValue==null?"Alokasi belum diketahui":number(regionalValue)+" miliar rupiah"}</p>}
      <ul className="pf-map-key">{[["#4e9a85","Bertambah"],["#c08059","Berkurang"],["#f8f6e9","Tidak berubah"],["#e4e9e5","Belum diketahui"]].map(([shade,label])=><li key={label}><i style={{background:shade}}/>{label}</li>)}</ul>
      {annual ? <p className="pf-note">{ordered.length ? "Pembagian dampak diketahui untuk "+ordered.length+" kecamatan." : "Belum tersedia pembagian dampak hingga tingkat kecamatan."}
        {values["33.24"] != null && " Sebesar "+number(values["33.24"])+" miliar rupiah baru diketahui di tingkat kabupaten."}
        {annual.unallocated_va != null && Number(annual.unallocated_va)!==0 && " Wilayah penerima untuk "+number(annual.unallocated_va)+" miliar rupiah masih belum diketahui."}</p>
        : <p className="pf-note">Hitung proyek untuk melihat perubahan ekonomi pada peta.</p>}
      {snapshot && <p className="pf-note">Sumber nilai ekonomi kabupaten · <a href={snapshot.source_url} target="_blank" rel="noreferrer">Badan Pusat Statistik {snapshot.year}</a> · {number(snapshot.baseline)} miliar rupiah pada harga tahun 2010.</p>}
      {(districts.failed||villages.failed) && <p role="status">Batas wilayah gagal dimuat. Ringkasan angka tetap tersedia.</p>}
    </div>
  </section>;
}

