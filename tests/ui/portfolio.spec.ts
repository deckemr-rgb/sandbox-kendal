import { test, expect, type Page } from "../../web/node_modules/@playwright/test";
import type { Version } from "../../web/app/atlas/simulasi/portofolio/contract";

const path = "/atlas/simulasi/portofolio";
const api = "/api/v3/kendal/portfolio";
function openPanel(page:Page, name:"Hasil dan peta"|"Proyek dan fasilitas"|"Data dasar"|"Riwayat") {
  return page.getByRole("link",{name,exact:true}).click();
}
async function expectFixture(page: Page) {
  const response = await page.request.get(api + "/state");
  expect(response.ok()).toBeTruthy();
  const state = await response.json();
  expect(state.snapshots.map((snapshot: { snapshot_id: string }) => snapshot.snapshot_id))
    .toEqual(["fixture-portfolio-browser"]);
}
async function input(page:Page,name:string,value:string) { await page.locator(`form [name="${name}"]`).fill(value); }
async function commit(page:Page) {
  await expectFixture(page);
  const received = page.waitForResponse(r=>r.url().endsWith(api+"/versions") && r.request().method()==="POST");
  await page.getByRole("button",{name:"Hitung dan simpan versi"}).click();
  const response = await received;
  expect(response.ok(),await response.text()).toBeTruthy();
  await expect(page.getByText("Versi tersimpan dan menjadi portofolio aktif.")).toBeVisible();
  return await response.json() as Version;
}
async function addProject(page:Page,type:"A"|"B") {
  const a = type==="A";
  await page.getByRole("button",{name:"Tambah proyek utama",exact:true}).click();
  for (const [name,value] of Object.entries({name:a ? "Pengolahan ikan A" : "Usaha angkut B",kind:a ? "Pengolahan hasil tangkap" : "Angkutan hasil nelayan",
    sector:a ? "C":"H",area:a?"33.24.01":"33.24.08",start_year:"2025",end_year:"2025",output_before:"0",inputs_before:"0",output_after:a?"30":"0",inputs_after:a?"18":"0",
    source:"Asumsi teknis untuk fixture browser"})) await input(page,name,value);
  if (a) {
    await page.getByText("Koordinat atau poligon tapak",{exact:true}).click();
    await input(page,"latitude","-7.10488");await input(page,"longitude","109.97524");
    await input(page,"local_purchases","10"); await input(page,"local_wages","5");
    await page.getByText("Pemasok dan rumah tangga",{exact:true}).click(); await input(page,"supplier_va_share","0.4");
    await page.getByText("Wilayah penerima dan alokasi",{exact:true}).click();await page.getByRole("button",{name:"Tambah wilayah penerima"}).click();
    await page.getByLabel("Wilayah penerima",{exact:true}).fill("33.24.01"); await page.getByLabel("Bagian alokasi (0–1)").fill("1");
  } else {
    await input(page,"activity_unit","ritase");
    await input(page,"activity_before","0");await input(page,"activity_after","3");
  }
  await page.getByLabel("Proyek membutuhkan layanan bersama").check();
  if (!a) await page.getByLabel("Dasar kebutuhan layanan").selectOption("activity");
  for (const [key,value] of Object.entries({service_id:"logistik",unit:"unit/tahun",existing_capacity:"10",[a?"demand":"units_per_activity"]:a?"14":"2",priority:a?"1":"2",reference_served:a?"10":"0",va_per_extra_unit:a?"1":"1.5"})) await input(page,key,value);
  await page.getByRole("button",{name:"Terapkan ke draf"}).click();
}
test("proyek A, pilihan S, proyek B, arsip dan replay melalui API lokal", async ({page,browser},info)=>{
  test.setTimeout(180_000);
  await page.goto(path);
  await openPanel(page,"Data dasar");
  await expect(page.getByText("Produk domestik regional bruto Kendal 2025",{exact:true})).toBeVisible();
  // Only the temporary fixture server may be used by this suite.
  await expect(page.getByLabel("Data dasar untuk simulasi")).toHaveValue("fixture-portfolio-browser");
  await openPanel(page,"Proyek dan fasilitas");
  await expect(page.getByLabel("Data dasar untuk simulasi")).toBeHidden();
  await page.goBack();
  await expect(page.getByLabel("Data dasar untuk simulasi")).toBeVisible();
  await page.goForward();
  await expect(page.getByRole("region",{name:"Komposisi portofolio"})).toBeVisible();
  const remove = page.getByRole("button",{name:/^Keluarkan .* dari draf$/});
  while (await remove.count()) await remove.first().click();
  const zero = await commit(page);
  expect(zero.result.annual.at(-1)?.scenario).toBe("1000");
  await addProject(page,"A");const a = await commit(page);
  await expect(page.getByText("Dengan proyek dalam portofolio",{exact:true})).toBeVisible();
  await expect(page.locator(".pf-outcome")).toContainText("1.016");expect(a.result.annual.at(-1)?.direct_va).toBe("12");
  const svg=page.locator(".pf-map-frame svg");
  const countyView=await svg.getAttribute("viewBox");
  await page.getByRole("combobox",{name:/^Lokasi proyek/}).selectOption({label:"Pengolahan ikan A"});
  await expect(svg).not.toHaveAttribute("viewBox",countyView!);
  await expect(page.locator(".pf-regional")).toContainText("Peta diperbesar ke koordinat tapak proyek.");
  await expect(page.getByRole("heading",{name:"Kebutuhan fasilitas pendukung"})).toBeVisible();
  await page.getByRole("button",{name:"Seluruh Kendal"}).click();
  await expect(svg).toHaveAttribute("viewBox",countyView!);
  await page.getByLabel("Kecamatan pada peta").selectOption("33.24.01");
  await expect(page.locator(".pf-regional")).toContainText("12 miliar rupiah");
  await page.getByRole("button",{name:"Pilih fasilitas · Tambahan kapasitas logistik"}).click();
  await expect(page.getByRole("region",{name:"Perbandingan fasilitas"})).toBeVisible();
  await expect(page.getByRole("button",{name:"Tambah alternatif fasilitas"})).toHaveCount(0);
  await openPanel(page,"Proyek dan fasilitas");
  await page.getByRole("button",{name:"Ubah Tambahan kapasitas logistik"}).click();
  for (const [name,value] of Object.entries({name:"Gudang bersama S",area:"33.24.08",added_capacity:"8",external_output:"2",external_inputs:"0",external_source:"Penjualan kepada pembeli eksternal"})) await input(page,name,value);
  await expect(page.getByLabel("Aktifkan fasilitas ini dalam simulasi")).toBeChecked();
  await page.getByRole("button",{name:"Terapkan ke draf"}).click();
  await page.getByRole("button",{name:"Pratinjau dampak"}).click();
  const comparison = page.getByRole("region",{name:"Perbandingan fasilitas"});
  await expect(comparison.getByRole("row",{name:/Proyek utama saja/})).toContainText("16");
  await expect(comparison.getByRole("row",{name:/Dengan fasilitas terpilih/})).toContainText("22");
  await expect(comparison.getByRole("row",{name:/Perubahan akibat pilihan fasilitas/})).toContainText("6");
  const s=await commit(page);
  await expect(comparison.getByRole("row",{name:/Perubahan akibat pilihan fasilitas/})).toContainText("6");
  const facilityArchive = await browser.newPage();
  const facilityUrl = new URL(path, page.url());
  facilityUrl.searchParams.set("versi", s.id);
  await facilityArchive.goto(facilityUrl.href);
  const archivedComparison = facilityArchive.getByRole("region",{name:"Perbandingan fasilitas"});
  await expect(archivedComparison).toContainText("Gudang bersama S");
  await expect(archivedComparison.getByRole("row",{name:/Perubahan akibat pilihan fasilitas/})).toContainText("6");
  await facilityArchive.close();
  expect(s.result.annual.at(-1)?.delta).toBe("22");expect(s.marginal_delta).toBe("6");
  await expect(page.locator(".pf-outcome")).toContainText("1.022");
  await addProject(page,"B");const b=await commit(page);
  expect(b.result.annual.at(-1)?.delta).toBe("28");expect(b.marginal_delta).toBe("6");
  expect(b.facilities).toHaveLength(1);expect(b.parent_id).toBe(s.id);
  await expect(page.locator(".pf-outcome")).toContainText("1.028");
  await openPanel(page,"Proyek dan fasilitas");
  await page.getByRole("button",{name:"Ubah Usaha angkut B"}).click();
  await input(page,"end_year","2026");await page.getByRole("button",{name:"Terapkan ke draf"}).click();
  await page.getByRole("button",{name:"Pratinjau dampak"}).click();
  await page.getByLabel("Tahun hasil").selectOption("2026");
  await expect(page.getByText("Nilai ekonomi tanpa proyek pada 2026 belum tersedia. Perubahan yang dapat dihitung ditampilkan terpisah.")).toBeVisible();
  await expect(page.locator(".pf-outcome")).not.toContainText("1.028");
  await expect(page.locator("svg[aria-label='Peta perubahan ekonomi kecamatan tahun 2026']")).toBeVisible();
  await page.getByRole("button",{name:"Tambah proyek utama",exact:true}).click();
  await expect(page.locator('form [name="start_year"]')).toHaveValue("2026");
  await page.getByRole("button",{name:"Batal",exact:true}).click();
  await openPanel(page,"Hasil dan peta");
  await page.getByLabel("Tahun hasil").selectOption("2025");
  await expect(page.locator(".pf-outcome")).toContainText("1.028");
  const old = await browser.newPage();
  const url = new URL(page.url());url.searchParams.set("versi",a.id);await old.goto(url.href);
  await expect(old.getByText("Arsip keputusan",{exact:true})).toBeVisible();
  await expect(old.locator(".pf-outcome")).toContainText("1.016");
  await expect(old.getByRole("button",{name:"Hitung dan simpan versi"})).toHaveCount(0);
  await openPanel(old,"Riwayat");
  await old.getByRole("button",{name:"Uji hitung ulang"}).click();
  await expect(old.getByText("Hash hasil hitung ulang cocok dengan arsip versi ini.")).toBeVisible();
  const exportUrl=await old.getByRole("link",{name:"Unduh data perhitungan"}).getAttribute("href");
  expect(await (await page.request.get(exportUrl!)).json()).toEqual(a);
  await info.attach("versions.json",{body:JSON.stringify({initial:zero.id,A:a.id,AS:s.id,ASB:b.id,scope:"synthetic observation; real API"},null,2),contentType:"application/json"});
  await old.close();
});
test("perubahan draf mengabaikan galat pratinjau terlambat dan menampilkan konflik versi", async ({page})=>{
  await page.goto(path);await openPanel(page,"Data dasar");
  await expect(page.getByLabel("Data dasar untuk simulasi")).toHaveValue("fixture-portfolio-browser");
  let sent!:()=>void;const started=new Promise<void>(resolve=>{sent=resolve;});
  let release!:()=>void;const delayed=new Promise<void>(resolve=>{release=resolve;});
  await page.route("**"+api+"/preview",async route=>{sent();await delayed;await route.fulfill({status:422,json:{message:"Galat permintaan lama"}}).catch(()=>{});});
  await page.getByRole("button",{name:"Pratinjau dampak"}).click();await started;
  await page.getByLabel("Ekonomi tanpa proyek pada tahun simulasi").selectOption("constant_real");release();
  await expect(page.getByRole("button",{name:"Pratinjau dampak"})).toBeEnabled();
  await page.route("**"+api+"/versions",route=>route.fulfill({status:409,json:{message:"Versi aktif sudah berubah."}}));
  await page.getByRole("button",{name:"Hitung dan simpan versi"}).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Versi aktif sudah berubah.");
  await expect(page.getByText("Galat permintaan lama")).toHaveCount(0);
  await expect(page.getByRole("link",{name:"Muat versi aktif dan mulai draf baru"})).toBeVisible();
});
test("status pengumpulan dan bukti snapshot pada layar sempit", async ({page})=>{
  await page.route(url=>url.pathname===api+"/collections",route=>{
    expect(new URL(route.request().url()).searchParams.get("cutoff")).toBe("2025-12-31");
    return route.fulfill({status:202,json:{id:"koleksi-uji",status:"running"}});
  });
  await page.route("**"+api+"/collections/koleksi-uji",route=>route.fulfill({json:{id:"koleksi-uji",status:"failed",message:"Sumber tabel 17 gagal diunduh."}}));
  await page.goto(path);await openPanel(page,"Data dasar");
  await page.getByLabel("Batas tanggal publikasi (opsional)").fill("2025-12-31");
  await page.getByRole("button",{name:"Ambil data Badan Pusat Statistik"}).click();
  await expect(page.getByText("Pengumpulan koleksi-uji · gagal · Sumber tabel 17 gagal diunduh.")).toBeVisible();
  await page.getByText("Bukti sumber dan cakupan",{exact:true}).click();
  await expect(page.getByRole("link",{name:"Matriks cakupan"})).toHaveAttribute("href",/cakupan\.csv$/);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth+1)).toBeTruthy();
});

test("pilihan simulasi masuk sekali ke draf dan dapat disimpan sesudah muat ulang", async ({page}, info) => {
  test.setTimeout(150_000);
  const year = info.project.name === "chromium-desktop" ? 2033 : 2032;
  await page.goto("/atlas/kalkulator-makro");
  await expect(page).toHaveURL(/\/atlas\/simulasi$/);
  await page.locator(".sp-project-list").getByRole("button",{name:/Pelabuhan Kendal/}).click();
  await page.getByLabel("Tahun dampak proyek").selectOption(String(year));
  await page.getByRole("button",{name:"Tambahkan ke draf portofolio"}).click();
  const importedProject = page.locator(".pf-import").filter({hasText:"Tahun pilihan " + year});
  await expect(importedProject).toHaveCount(1);
  await expect(importedProject).toBeVisible();
  await page.reload();
  await expect(importedProject).toHaveCount(1);
  await expect(importedProject).toBeVisible();
  await page.getByRole("button",{name:"Pratinjau dampak"}).click();
  await expect(page.getByLabel("Tahun hasil")).toHaveValue(String(year));
  await expect(page.getByRole("heading",{name:"Apa yang berubah bagi Kendal?"})).toBeVisible();
  const optionName = "Lapangan konsolidasi muatan Pelabuhan Kendal";
  const shortage = year === 2033 ? "83.040" : "49.736";
  await expect(page.locator(".pf-service-list")).toContainText(shortage);
  await page.getByRole("button",{name:"Pilih fasilitas · " + optionName}).click();
  const comparison = page.getByRole("region",{name:"Perbandingan fasilitas"});
  const incremental = (year === 2033 ? 83040 : 49736) * 0.000010239031894;
  const displayed = new Intl.NumberFormat("id-ID",{maximumFractionDigits:4}).format(incremental);
  await expect(comparison.getByRole("row",{name:/Perubahan akibat pilihan fasilitas/})).toContainText(displayed);
  const record = await commit(page);
  const ports = record.projects.filter(project => project.name.includes("Pelabuhan Kendal") && project.simulation);
  expect(ports).toHaveLength(1);
  const imported = ports[0];
  expect(imported.simulation).toMatchObject({selected_year:year,valuation:"portfolio_inputs"});
  expect(record.facilities.find(item => item.name === optionName)?.selected).toBe(true);
  const annual = record.result.annual.find(row => row.year === year)!;
  expect(Number(annual.capacity_enabled_va)).toBeCloseTo(incremental,9);
  const direct = annual.ledger.find(row => row.project_id === imported.id && row.mechanism === "capacity_va");
  expect(Number(direct?.delta)).toBeCloseTo(2.5597579735 + incremental,9);
});
