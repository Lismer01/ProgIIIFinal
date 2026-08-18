const { defineConfig } = require("@playwright/test");

module.exports = defineConfig({
  testDir: "./tests",
  timeout: 15000,
  fullyParallel: false, // las pruebas comparten la misma base de datos, deben correr en orden
  workers: 1,
  reporter: [["list"], ["html", { open: "never", outputFolder: "tests/report" }]],
  use: {
    baseURL: "http://localhost:3001",
    screenshot: "only-on-failure",
  },
  webServer: {
    command: "node server.js",
    url: "http://localhost:3001",
    reuseExistingServer: false,
    env: { DB_PATH: "./tests/test.db" },
    timeout: 10000,
  },
});