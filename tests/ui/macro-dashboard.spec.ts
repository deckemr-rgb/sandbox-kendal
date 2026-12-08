import { expect, test } from "../../web/node_modules/@playwright/test";

test("alamat kalkulator lama membuka simulasi", async ({page}) => {
  await page.goto("/atlas/kalkulator-makro#simulasi-terakhir");
  await expect(page.getByRole("heading", {name:"Simulasi dampak proyek"})).toBeVisible();
  await expect(page.getByRole("link", {name:/Kalkulator Makro/})).toHaveCount(0);
});
