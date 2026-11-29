import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  timeout: 30000,
  use: {
    baseURL: process.env['BASE_URL'] || 'http://localhost:4200',
    headless: true,
    screenshot: 'only-on-failure',
  },
});
