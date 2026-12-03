import { test, expect } from "../../web/node_modules/@playwright/test";

test("uji asap UI dan API v1 melalui origin yang sama", async ({ page, request }, info) => {
  expect((await request.get("/api/health")).ok()).toBe(true);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Bandingkan skenario" })).toBeVisible();
  await page.getByRole("button", { name: "Jalankan perbandingan" }).click();
  await expect(page.getByRole("heading", { name: "Lima dimensi keputusan" })).toBeVisible({ timeout: 42000 });
  await expect(page.locator(".decision-card")).toHaveCount(5);
  await page.getByRole("button", { name: "Unduh", exact: true }).click();
  for (const format of ["JSON", "CSV", "HTML"]) {
    const href = await page.getByRole("link", { name: new RegExp(format) }).getAttribute("href");
    expect(href).toMatch(/^\/api\//);
    expect((await request.get(href!)).ok()).toBe(true);
  }
  await page.screenshot({ path: info.outputPath("live-unduh.png"), fullPage: true, animations: "disabled" });
});
