import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:4319'
export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  outputDir: 'output/playwright/results',
  workers: 1,
  projects: [
    {
      name: 'mediainspector',
      use: { browserName: 'chromium', channel: process.env.MI_BROWSER || 'chrome' },
    },
  ],
  use: { baseURL, locale: 'en-US', screenshot: 'only-on-failure' },
  webServer: { command: 'npm run build && npm run preview', url: baseURL, reuseExistingServer: true },
})
