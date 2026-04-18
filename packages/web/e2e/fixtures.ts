import { test as base, expect } from '@playwright/test';

type SaveActionFixtures = {
  apiBaseUrl: string;
  runId: string;
  webhookBaseUrl: string;
};

export const test = base.extend<SaveActionFixtures>({
  apiBaseUrl: async ({}, use) => {
    await use(
      process.env.PLAYWRIGHT_API_URL ??
        process.env.NEXT_PUBLIC_API_URL ??
        'http://127.0.0.1:3001'
    );
  },
  runId: async ({}, use, testInfo) => {
    const uniqueId = `${Date.now()}-${testInfo.parallelIndex}-${Math.random()
      .toString(36)
      .slice(2, 8)}`;
    await use(uniqueId);
  },
  webhookBaseUrl: async ({}, use) => {
    await use(process.env.PLAYWRIGHT_WEBHOOK_URL ?? 'http://127.0.0.1:3010');
  },
});

export { expect };