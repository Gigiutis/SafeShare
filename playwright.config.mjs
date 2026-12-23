import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.mjs',
  workers: 1,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  use: {
    browserName: process.env.SAFESHARE_BROWSER || 'chromium',
    baseURL: 'http://127.0.0.1:4173',
    viewport: { width: 1366, height: 860 },
    acceptDownloads: true,
    launchOptions: { executablePath: process.env.SAFESHARE_BROWSER ? undefined : process.env.CHROMIUM_PATH || undefined },
  },
  webServer: {
    command: 'node scripts/serve.mjs',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: false,
  },
})
