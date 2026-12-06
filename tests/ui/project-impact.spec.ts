import { test, expect } from "../../web/node_modules/@playwright/test";

test("peta Pelabuhan membedakan data penduduk terbitan dan dampak yang belum terbukti", async ({page}) => {
  await page.goto("/atlas/simulasi");
  const map = page.getByRole("region", {name:"Peta lokasi proyek Kabupaten Kendal"});
  await map.getByRole("button", {name:"Pelabuhan Kendal",exact:true}).click();
  await expect(map.getByLabel("Kecamatan dampak")).toHaveValue("33.24.08");
  const indicator = map.getByLabel("Indikator dampak peta");
  await expect(indicator).toHaveValue("population2024");
  await expect(map.locator('path[data-impact-level="desa"][data-region-id="33.24.08.2014"]')).toHaveAttribute("data-impact-value","4730");
  await indicator.selectOption("smeSales");
  const desa = map.locator('tr[data-village-id="33.24.08.2014"]');
  const shape = map.locator('path[data-impact-level="desa"][data-region-id="33.24.08.2014"]');
  await expect(shape).toHaveAttribute("data-impact-value","");
  await expect(shape).toHaveAttribute("fill",/^url\(/);
  const dialog = page.getByRole("dialog");
  await desa.getByRole("button", {name:/4.730 jiwa/}).click();
  await expect(dialog).toContainText("Dispendukcapil");
  await expect(dialog).toContainText("33.24.08.2014");
  await dialog.getByRole("button",{name:"Tutup panel sumber"}).click();
  await desa.getByRole("button",{name:/Wonorejo/}).press("Enter");
  await expect(shape).toHaveAttribute("data-selected","true");
  await map.getByLabel("Tahun dampak peta").selectOption("2029");
  await expect(map.getByLabel("Tahun dampak proyek")).toHaveValue("2029");
  await indicator.selectOption("householdIncome");
  await expect(shape).toHaveAttribute("data-impact-value","");
  await desa.getByRole("button",{name:/Belum tersedia/}).click();
  await expect(dialog).toContainText("Bukti belum tersedia");
  await page.keyboard.press("Escape");
  await map.getByRole("button", {name:"Lihat seluruh kabupaten"}).click();
  await expect(map.locator('path[data-impact-level="kecamatan"]')).toHaveCount(20);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
});

test("klik Pelabuhan langsung memusatkan dan memperbesar peta sebelum proyeksi tersedia", async ({page}, info) => {
  let releasePreview!: () => void;
  const gate = new Promise<void>(resolve => {releasePreview = resolve;});
  await page.route("**/macro/preview", async route => {
    if (route.request().postDataJSON()?.project_type === "pelabuhan") await gate;
    await route.continue();
  });
  await page.goto("/atlas/simulasi?wilayah=33.24.15.1019");
  const map = page.getByRole("region", {name:"Peta lokasi proyek Kabupaten Kendal"});
  const marker = map.getByRole("button", {name:"Pelabuhan Kendal", exact:true});
  const kaliwungu = map.locator('path[data-region-id="33.24.08"]');
  const width = () => kaliwungu.evaluate(path => (path as SVGGraphicsElement).getBBox().width);
  const original = await width();
  const verifyCenter = async () => {
    await expect.poll(() => marker.evaluate(button => {
      const stage = button.closest(".sim-project-map__stage")!.getBoundingClientRect();
      const pin = button.getBoundingClientRect();
      return Math.hypot(pin.x + pin.width / 2 - stage.x - stage.width / 2, pin.y + pin.height / 2 - stage.y - stage.height / 2);
    })).toBeLessThan(2);
  };
  try {
    if (info.project.name === "390px") await marker.tap();
    else await marker.click();
    await verifyCenter();
    await expect.poll(width).toBeGreaterThan(original * 3);
    await expect(map.getByText("Sekitar Pelabuhan Kendal")).toBeVisible();
  } finally { releasePreview(); }
  await expect(map.locator('path[data-impact-level="desa"]').first()).toBeVisible();
  await map.getByLabel("Indikator dampak peta").selectOption("smeSales");
  await map.getByRole("button", {name:"Lihat seluruh kabupaten"}).click();
  await expect.poll(width).toBeLessThan(original * 1.4);
  await expect(marker).toHaveAttribute("aria-pressed","true");
  await page.getByRole("button", {name:/Pelabuhan Kendal Contoh bawaan/}).press("Enter");
  await verifyCenter();
  await expect(map.getByLabel("Indikator dampak peta")).toHaveValue("smeSales");
});
