const { defineConfig } = require("../../web/node_modules/@playwright/test");

module.exports = defineConfig({
  testDir: ".",
  testMatch: "katalog-model.spec.ts",
  outputDir: "../../.evidence/katalog/model-tests",
  workers: 1,
});
