import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { defineConfig, devices } from '@playwright/test';

const currentFilePath = fileURLToPath(import.meta.url);
const currentDir = path.dirname(currentFilePath);
const workspaceRoot = path.resolve(currentDir, '../..');

const appPort = Number(process.env.PLAYWRIGHT_APP_PORT ?? 3000);
const apiPort = Number(process.env.PLAYWRIGHT_API_PORT ?? 3001);
const webhookPort = Number(process.env.PLAYWRIGHT_WEBHOOK_PORT ?? 3010);

const appBaseUrl = process.env.PLAYWRIGHT_BASE_URL ?? `http://127.0.0.1:${appPort}`;
const apiBaseUrl =
  process.env.PLAYWRIGHT_API_URL ??
  process.env.NEXT_PUBLIC_API_URL ??
  `http://127.0.0.1:${apiPort}`;
const webhookBaseUrl =
  process.env.PLAYWRIGHT_WEBHOOK_URL ?? `http://127.0.0.1:${webhookPort}`;

const useExternalServers = process.env.SAVEACTION_E2E_EXTERNAL_SERVERS === '1';

export default defineConfig({
  testDir: './e2e',
  testMatch: ['**/*.spec.ts'],
  fullyParallel: false,
  workers: 1,
  timeout: 90_000,
  expect: {
    timeout: 15_000,
  },
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [
    ['list'],
    [
      'html',
      {
        open: 'never',
        outputFolder: path.resolve(workspaceRoot, 'playwright-report'),
      },
    ],
  ],
  outputDir: path.resolve(workspaceRoot, 'test-results'),
  use: {
    baseURL: appBaseUrl,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
      },
    },
  ],
  webServer: useExternalServers
    ? undefined
    : [
        {
          command: 'pnpm dev:e2e:api',
          cwd: path.resolve(currentDir, '../api'),
          url: `${apiBaseUrl}/api/health/live`,
          timeout: 120_000,
          reuseExistingServer: !process.env.CI,
          env: {
            ...process.env,
            API_PORT: String(apiPort),
            NODE_ENV: 'test',
          },
        },
        {
          command: 'node e2e/mock-webhook-server.mjs',
          cwd: currentDir,
          url: `${webhookBaseUrl}/health`,
          timeout: 30_000,
          reuseExistingServer: !process.env.CI,
          env: {
            ...process.env,
            PORT: String(webhookPort),
          },
        },
        {
          command: 'pnpm dev',
          cwd: currentDir,
          url: `${appBaseUrl}/login`,
          timeout: 120_000,
          reuseExistingServer: !process.env.CI,
          env: {
            ...process.env,
            NEXT_PUBLIC_API_URL: apiBaseUrl,
          },
        },
      ],
});