import { test, expect } from "../../web/node_modules/@playwright/test";

test("uji UI dan API v1 aktual serta rekonsiliasi NPV unduhan", async ({ page, request }, info) => {
  test.setTimeout(300_000);
  expect((await request.get("/api/health")).ok()).toBe(true);
  await page.goto("/riwayat/pelabuhan");
  await expect(page.getByRole("heading", { name: "Bandingkan skenario" })).toBeVisible();
  await page.getByRole("button", { name: "Jalankan perbandingan" }).click();
  const decisions = page.getByRole("heading", { name: "Lima dimensi keputusan" });
  const resume = page.getByRole("button", { name: "Periksa status lagi" });
  for (let attempt = 0; attempt < 3; attempt++) {
    await expect(decisions.or(resume).first()).toBeVisible({ timeout: 100_000 });
    if (await decisions.isVisible()) break;
    await resume.click();
  }
  await expect(decisions).toBeVisible({ timeout: 100_000 });
  await expect(page.locator(".decision-card")).toHaveCount(5);
  const selected = await page.getByLabel("Opsi ringkasan").inputValue();
  const npv = page.locator(".kpi").filter({ has: page.getByRole("button", { name: "NPV finansial", exact: true }) }).locator("strong");
  const shown = (await npv.textContent())?.trim();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath("live-bandingkan.png"), fullPage: true, animations: "disabled" });

  await page.getByRole("button", { name: "Bukti", exact: true }).click();
  const models = page.locator("section").filter({ has: page.getByRole("heading", { name: "Kartu model prakiraan" }) });
  await models.locator("summary").first().click();
  await expect(models.getByRole("heading", { name: "Kasus proyek · TEU" })).toBeVisible();
  await page.getByRole("button", { name: "Unduh", exact: true }).click();
  for (const format of ["JSON", "CSV", "HTML"]) {
    const href = await page.getByRole("link", { name: new RegExp(format) }).getAttribute("href");
    expect(href).toMatch(/^\/api\//);
    const exportResponse = await request.get(href!);
    expect(exportResponse.ok()).toBe(true);
    if (format === "JSON") {
      const result = await exportResponse.json();
      const comparison = result.comparisons.find((item: { scenario_ref: string }) => item.scenario_ref === selected);
      const point = comparison.decision_metrics.find((item: { metric_id: string }) => item.metric_id === "fnpv");
      const formatter = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 });
      expect(shown).toBe((formatter.format as (value: string) => string)(point.value));
    }
  }
  const pendingDownload = page.waitForEvent("download");
  await page.getByRole("link", { name: "Unduh JSON" }).click();
  const download = await pendingDownload;
  await download.saveAs(info.outputPath("live-export.json"));
  await page.screenshot({ path: info.outputPath("live-unduh.png"), fullPage: true, animations: "disabled" });
});
