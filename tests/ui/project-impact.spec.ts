import { test, expect } from "../../web/node_modules/@playwright/test";

type Values = {sme_sales:number|null; household_total_income:number|null};
type Indirect = {year:number; county:Values; districts:{id:string; values:Values}[]; villages:{id:string; district_id:string; values:Values}[]; unallocated:Values};
type Regional = {year:number; districts:{id:string; pdrb_delta:number|null; construction_fte_years:number|null}[]};
type Result = {years:{year:number}[]; spatial:{years:Regional[]}; indirect:{years:Indirect[]}};

test("titik Pelabuhan mewarnai dampak FS per kecamatan dan desa", async ({page}, info) => {
  await page.goto("/atlas/simulasi");
  const map = page.getByRole("region", {name:"Peta lokasi proyek Kabupaten Kendal"});
  const pin = map.getByRole("button", {name:"Pelabuhan Kendal", exact:true});
  const run = page.waitForResponse(res => res.url().endsWith("/macro/preview") &&
    res.request().postDataJSON()?.project_type === "pelabuhan");
  await pin.click();
  const response = await run;
  expect(response.ok(), await response.text()).toBe(true);
  const result:Result = await response.json();
  const choose = page.getByLabel("Indikator dampak peta", {exact:true});
  const yearSelect = page.getByLabel("Tahun dampak peta", {exact:true});
  await expect(yearSelect).toHaveValue("2027", {timeout:20000});
  const direct = result.spatial.years.find(row => row.year === 2027)!;
  const indirect = result.indirect.years.find(row => row.year === 2027)!;
  const d = direct.districts.find(item => item.id === "33.24.08")!;
  const region = (id:string, level="kecamatan") => page.locator('path[data-impact-level="' + level + '"][data-region-id="' + id + '"]');
  const value = async (id:string, level="kecamatan") => Number(await region(id,level).getAttribute("data-impact-value"));
  await expect(region(d.id)).toHaveCount(1);
  expect(d.pdrb_delta).toBeGreaterThan(0);
  expect(await value(d.id)).toBeCloseTo(d.pdrb_delta!, 5);
  await expect(page.locator('path[data-impact-level="kecamatan"]')).toHaveCount(20);
  const noData = page.locator('path[data-impact-level="kecamatan"][data-impact-value=""]').first();
  await expect(noData).toHaveAttribute("fill", /^url\(/);
  await expect(region(d.id)).toHaveAttribute("fill", /^#/);
  await choose.selectOption({label:"Pekerjaan konstruksi (FTE-tahun)"});
  await expect.poll(() => value(d.id)).toBeCloseTo(d.construction_fte_years!, 5);
  await choose.selectOption({label:"Penjualan UMKM"});
  const supplier = indirect.districts.find(item => item.id === d.id)!;
  await expect.poll(() => value(d.id)).toBeCloseTo(supplier.values.sme_sales!, 5);
  expect(indirect.unallocated.sme_sales).toBeGreaterThan(0);
  const other = indirect.districts.find(item => item.id !== d.id && item.values.sme_sales! > 0)!;
  expect(await value(other.id)).toBeCloseTo(other.values.sme_sales!, 5);
  // Compare both geography levels with the actual /preview response, including the unassigned share.
  await page.getByLabel("Kecamatan dampak", {exact:true}).selectOption(d.id);
  const desa = indirect.villages.find(item => item.district_id === d.id && item.values.sme_sales! > 0)!;
  await expect.poll(() => value(desa.id,"desa")).toBeCloseTo(desa.values.sme_sales!, 5);
  await expect(region(desa.id,"desa")).toHaveAttribute("fill", /^#/);
  const villageButton = map.locator('tr[data-village-id="' + desa.id + '"] button');
  await villageButton.press("Enter");
  await expect(region(desa.id,"desa")).toHaveAttribute("data-selected","true");
  await expect(map.locator(".sim-project-map__guide")).toContainText("Penjualan UMKM");
  await choose.selectOption({label:"Pendapatan rumah tangga"});
  await expect.poll(() => value(desa.id,"desa")).toBeCloseTo(desa.values.household_total_income!, 5);
  await yearSelect.selectOption("2029");
  await expect(page.getByLabel("Tahun dampak proyek",{exact:true})).toHaveValue("2029");
  await yearSelect.scrollIntoViewIfNeeded();
  await page.screenshot({path:info.outputPath("pelabuhan-sebaran-desa.png"),animations:"disabled"});
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
});
