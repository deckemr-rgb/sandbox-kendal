import { expect, test } from "@playwright/test";

// Menu Atlas memuat "Ikhtisar" dan modul Atlas lain. Di Sandbox ini hanya halaman simulasi dan Ikhtisar yang dilayani;
// tautan menu tidak boleh berakhir di halaman 404 hitam polos tanpa jalan kembali.
const bukaMenu = async (page: import("@playwright/test").Page) => {
  await page.getByRole("button", { name: /Jelajahi Atlas/ }).click();
  return page.getByRole("navigation", { name: "Navigasi Atlas" });
};

test("Ikhtisar terbuka di dalam kerangka Atlas dan bertanda halaman aktif", async ({ page }) => {
  const r = await page.goto("/atlas/ikhtisar");
  expect(r?.status()).toBe(200);
  await expect(page.locator("#isi-utama h1").first()).toBeVisible();
  await expect(page.locator("#isi-utama")).not.toContainText("could not be found");
  const nav = await bukaMenu(page);
  await expect(nav.getByRole("link", { name: "Ikhtisar" })).toHaveAttribute("aria-current", "page");
});

test("Merek Sandbox Kendal membuka Ikhtisar, bukan 404", async ({ page }) => {
  await page.goto("/atlas/simulasi");
  const href = await page.locator("header .merek").first().getAttribute("href");
  const r = await page.goto(href!);
  expect(r?.status()).toBe(200);
});

test("Modul Atlas yang belum dipasang menampilkan penjelasan dan jalan kembali", async ({ page }) => {
  const r = await page.goto("/atlas/momentum");
  expect(r?.status()).toBe(404);
  const isi = page.locator("#isi-utama");
  await expect(isi).toContainText("belum dipasang");
  await expect(isi.getByRole("link", { name: "Ikhtisar" })).toBeVisible();
  await expect(isi.getByRole("link", { name: "Simulasi" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Jelajahi Atlas/ })).toBeVisible();
});

test("Peta 3D Kendal (modul Atlas) juga tidak jatuh ke 404 polos", async ({ page }) => {
  const r = await page.goto("/atlas/peta");
  expect(r?.status()).toBe(404);
  await expect(page.locator("#isi-utama")).toContainText("belum dipasang");
});

test("Semua tautan menu Atlas membuka halaman yang punya kerangka Atlas", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto("/atlas/simulasi");
  const nav = await bukaMenu(page);
  const hrefs = await nav.locator("a").evaluateAll(a => a.map(x => (x as HTMLAnchorElement).getAttribute("href")!));
  expect(hrefs.length).toBeGreaterThan(20);
  for (const h of hrefs) {
    await page.goto(h);
    await expect(page.locator("#isi-utama"), `${h} harus memakai kerangka Atlas`).toBeVisible();
    await expect(page.getByRole("button", { name: /Jelajahi Atlas/ }), h).toBeVisible();
    await expect(page.locator("#isi-utama"), h).not.toContainText("could not be found");
  }
});
