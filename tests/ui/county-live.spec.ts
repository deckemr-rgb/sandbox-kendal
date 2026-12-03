import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test } from "../../web/node_modules/@playwright/test";

test("kabupaten memakai run tersimpan untuk peta, ekspor dan replay", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  const jsErrors: string[] = [];
  page.on("pageerror", (error) => jsErrors.push(error.message));
  const geoResponse = page.waitForResponse((response) =>
    response.url().endsWith("/wilayah-data/indeks") && response.ok());
  await page.goto("/riwayat/kabupaten");
  const { kecamatan, desa } = await (await geoResponse).json();
  expect(kecamatan).toHaveLength(20);
  expect(desa).toHaveLength(286);
  await expect(page.getByRole("heading", { name: "Dampak investasi Kendal" })).toBeVisible();
  const portLink = page.getByRole("link", { name: /pelabuhan/i }).first();
  await expect(portLink).toHaveAttribute("href", "/pelabuhan");

  const project = page.getByLabel("Proyek pembanding");
  const submit = page.getByRole("button", { name: "Jalankan perbandingan" });
  await project.selectOption("kopi-sukorejo");
  const runResponse = page.waitForResponse((response) =>
    response.url().endsWith("/api/v2/county/runs") && response.request().method() === "POST");
  await submit.click();
  const response = await runResponse;
  expect(response.ok()).toBe(true);
  await response.finished();
  await expect(page).toHaveURL(/[?&]run=county-[0-9a-f]{64}/);
  const id = new URL(page.url()).searchParams.get("run");
  // Full geographical bundles can exceed Chromium's DevTools response buffer.
  const stored = await page.request.get("/api/v2/county/runs/" + id);
  expect(stored.ok()).toBe(true);
  const storedBody = await stored.body();
  const run = JSON.parse(storedBody.toString("utf8"));
  expect(run.run_id).toBe(id);
  expect(run.baseline_ref).toBe("kopi-sukorejo-baseline@1");
  expect(run.comparisons.map((entry: { scenario_ref: string }) => entry.scenario_ref).sort()).toEqual([
    "kopi-sukorejo-plan@1", "kopi-sukorejo-stress@1",
  ]);
  await expect(page.getByText(run.run_id, { exact: true }).first()).toBeVisible();
  await page.getByRole("button", { name: "Lingkungan", exact: true }).click();
  const district = page.getByRole("button", { name: "Buka kecamatan Sukorejo", exact: true });
  await district.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Kecamatan Sukorejo", exact: true })).toBeFocused();
  const village = page.getByRole("button", { name: "Pilih desa Sukorejo", exact: true });
  await village.press("Enter");
  await expect(page.getByRole("heading", { name: "Desa Sukorejo", exact: true })).toBeFocused();
  await expect(page.getByLabel("Legenda peta")).toContainText("tCO₂e");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    await page.evaluate(() => document.documentElement.clientWidth + 1));
  await page.screenshot({ path: testInfo.outputPath("kabupaten-kopi.png"), animations: "disabled" });

  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Unduh JSON" }).click();
  const download = await downloadPromise;
  const path = await download.path();
  expect(path).not.toBeNull();
  const digest = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
  expect(digest(await readFile(path!))).toBe(digest(storedBody));

  await page.getByRole("button", { name: "Ulangi run tersimpan" }).click();
  await expect(page.getByText(/Replay cocok/)).toBeVisible({ timeout: 45_000 });
  await page.reload();
  await expect(page.getByText(run.run_id, { exact: true }).first()).toBeVisible({timeout: 30000});
  await project.selectOption("energi-plantaran");
  const energyResponse = page.waitForResponse((res) =>
    res.url().endsWith("/api/v2/county/runs") && res.request().method() === "POST");
  await submit.click();
  expect((await energyResponse).ok()).toBe(true);
  await expect.poll(() => new URL(page.url()).searchParams.get("run")).not.toBe(id);
  const energyId = new URL(page.url()).searchParams.get("run");
  await expect(page.getByText(energyId!, { exact: true }).first()).toBeVisible();
  await page.getByLabel("Skenario hasil").selectOption("energi-plantaran-stress@1");
  await expect(page.getByRole("heading", { name: "Energi surya Plantaran · Uji tekanan" })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("kabupaten-energi.png"), animations: "disabled" });
  expect(jsErrors).toEqual([]);

  await portLink.click();
  await expect(page).toHaveURL(/\/pelabuhan\/?$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});
