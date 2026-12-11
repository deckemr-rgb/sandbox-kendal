import { expect, test, type Request } from "../../web/node_modules/@playwright/test";

// Layanan nyata dengan snapshot registri fasilitas KS-12 dan katalog aturan teori yang masih kosong.
const v4 = (r: Request) => r.url().includes("/api/v4/kendal/");

test("data: coverage tanpa snapshot_id, kosong bukan nol, daftar fasilitas berhalaman", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", r => { if (v4(r)) requests.push(r.method() + " " + r.url().split("/api/v4/kendal")[1]); });
  await page.goto("/atlas/simulasi/data");
  await expect(page.getByTestId("matriks-cakupan")).toBeVisible();
  expect(requests.find(r => r.startsWith("GET /coverage"))).toBe("GET /coverage");
  await expect(page.getByText(/Snapshot fasilitas-/)).toBeVisible();
  await expect(page.getByRole("list", { name: "Keluarga layanan" }).getByRole("listitem")).toHaveCount(12);
  const cell = page.getByRole("button", { name: /Pendidikan.*Kapasitas: Belum tersedia/ }).first();
  await expect(cell).toBeVisible();
  expect(await cell.getAttribute("aria-label")).not.toMatch(/Belum tersedia, \d/);
  await expect(cell).not.toContainText("0");
  await cell.click();
  await expect(page.getByTestId("telusur-isi")).toContainText("kapasitas belum diketahui");
  // snapshot dari coverage dipakai pada panggilan berikutnya
  await expect.poll(() => requests.some(r => /^GET \/facilities\?limit=12&offset=0&snapshot_id=fasilitas-/.test(r))).toBe(true);
  await expect(page.getByRole("list", { name: "Daftar fasilitas" }).getByRole("listitem")).toHaveCount(12);
  await expect(page.getByTestId("detail-fasilitas").getByTestId("layanan").first()).toContainText("Belum tersedia");
  expect(requests.filter(r => r.includes("snap-sintetis"))).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
});

test("diagnosis: header peran analis, snapshot nyata, missing_input dijelaskan tanpa angka", async ({ page }) => {
  const posts: { body: any; role: string | undefined }[] = [];
  page.on("request", r => { if (v4(r) && r.method() === "POST") posts.push({ body: r.postDataJSON(), role: r.headers()["x-sandbox-role"] }); });
  await page.goto("/atlas/simulasi/diagnosis");
  await expect(page.getByTestId("belum-dihitung")).toContainText("Belum ada aturan teori yang disetujui");
  await expect(page.getByTestId("belum-dihitung")).toContainText("hasil belum bisa dihitung");
  await expect(page.getByTestId("tabel-padanan")).toContainText("belum dihitung");
  const cellValue = page.getByTestId("nilai-indikator");
  await expect(cellValue).toContainText("Belum tersedia");
  await expect(cellValue).not.toContainText(/\d/);
  await expect(page.getByTestId("prioritas")).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Pilihan intervensi" })).toContainText("Tanpa proyek (pembanding)");
  await expect(page.locator("#k4-root").getByRole("alert")).toHaveCount(0);
  expect(posts[0].role).toBe("analis");
  expect(posts[0].body.snapshot_id).toMatch(/^fasilitas-/);
  await expect(page.getByRole("heading", { name: "Indikator tertahan" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
});

test("tapak dan hunian: peran dikirim; pilihan tak ada di layanan dijelaskan, bukan 403", async ({ page }) => {
  const roles: Record<string, string | undefined> = {};
  page.on("request", r => { if (v4(r) && r.method() === "POST") roles[new URL(r.url()).pathname.split("/").pop()!] = r.headers()["x-sandbox-role"]; });
  await page.goto("/atlas/simulasi/diagnosis/tapak");
  await expect(page.locator("#k4-root").getByRole("alert")).toContainText("Alternatif tidak ditemukan");
  await expect(page.getByTestId("petunjuk-opsi")).toBeVisible();
  await page.goto("/atlas/simulasi/diagnosis/hunian");
  await expect(page.locator("#k4-root").getByRole("alert")).toContainText("Alternatif tidak ditemukan");
  expect(roles["site-comparisons"]).toBe("perencana");
  expect(roles["housing-checks"]).toBe("petugas_perumahan");
});
