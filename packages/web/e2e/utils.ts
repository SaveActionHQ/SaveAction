import type { APIRequestContext, Locator, Page } from '@playwright/test';

import { expect } from './fixtures.js';

export interface E2ECredentials {
  email: string;
  name: string;
  password: string;
}

export interface E2EOrganization {
  name: string;
  slug: string;
}

export interface E2EProject {
  name: string;
  slug: string;
}

export interface ReceivedWebhookDelivery {
  body: {
    createdAt: string;
    data: {
      message: string;
      webhookId: string;
    };
    event: string;
    id: string;
  };
  headers: Record<string, string | string[] | undefined>;
  method: string;
  path: string;
  rawBody: string;
  receivedAt: string;
}

function getTextboxByVisualLabel(scope: Page | Locator, labelText: string): Locator {
  return scope.locator('label', { hasText: labelText }).locator('..').getByRole('textbox');
}

function toSlug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);
}

export function buildCredentials(runId: string): E2ECredentials {
  return {
    email: `e2e-${runId}@saveaction.test`,
    name: `E2E User ${runId}`,
    password: 'Test@12345A',
  };
}

export function buildOrganization(runId: string): E2EOrganization {
  const suffix = toSlug(runId).slice(0, 18);

  return {
    name: `Org ${suffix}`,
    slug: `org-${suffix}`,
  };
}

export function buildProject(runId: string): E2EProject {
  const suffix = toSlug(runId).slice(0, 18);

  return {
    name: `Project ${suffix}`,
    slug: `project-${suffix}`,
  };
}

export function buildWebhookTarget(webhookBaseUrl: string, runId: string): {
  captureId: string;
  name: string;
  url: string;
} {
  const captureId = `capture-${toSlug(runId).slice(0, 24)}`;

  return {
    captureId,
    name: `Webhook ${toSlug(runId).slice(0, 16)}`,
    url: `${webhookBaseUrl}/capture/${captureId}`,
  };
}

export async function registerUser(page: Page, credentials: E2ECredentials): Promise<void> {
  await page.goto('/register');

  await page.getByLabel('Full Name').fill(credentials.name);
  await page.getByLabel('Email').fill(credentials.email);
  await page.getByLabel('Password').fill(credentials.password);
  await page.getByRole('button', { name: 'Create account' }).click();

  await expect(page).toHaveURL(/\/projects/);
  await expect(page.getByRole('heading', { name: 'All Projects' })).toBeVisible();
}

export async function loginUser(page: Page, credentials: E2ECredentials): Promise<void> {
  await page.goto('/login');

  await page.getByLabel('Email').fill(credentials.email);
  await page.getByLabel('Password').fill(credentials.password);
  await page.getByRole('button', { name: 'Sign in' }).click();

  await expect(page).toHaveURL(/\/projects/);
  await expect(page.getByRole('heading', { name: 'All Projects' })).toBeVisible();
}

export async function logoutUser(page: Page, credentials: E2ECredentials): Promise<void> {
  await page.getByRole('button').filter({ hasText: credentials.name }).click();
  await page.getByRole('button', { name: 'Log out' }).click();

  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
}

export async function createOrganization(
  page: Page,
  organization: E2EOrganization
): Promise<void> {
  await page.goto('/organizations?new=true');
  await expect(page.getByRole('heading', { name: 'Organizations', exact: true })).toBeVisible();

  await expect(
    page.getByRole('heading', { name: 'New Organization', exact: true, level: 2 })
  ).toBeVisible();

  await getTextboxByVisualLabel(page, 'Organization name').fill(organization.name);
  await getTextboxByVisualLabel(page, 'Organization slug').fill(organization.slug);
  await page.getByRole('button', { name: 'Create Organization' }).click();

  await expect(page).toHaveURL(new RegExp(`/organizations/${organization.slug}`));
  await expect(
    page.getByRole('heading', { name: organization.name, exact: true, level: 1 })
  ).toBeVisible();
}

export async function createOrganizationProject(
  page: Page,
  organization: E2EOrganization,
  project: E2EProject
): Promise<void> {
  await page.getByRole('button', { name: 'New Project' }).first().click();

  await expect(page).toHaveURL(/\/projects\?new=true/);
  await expect(page.getByRole('heading', { name: 'Create Project', exact: true, level: 2 })).toBeVisible();

  await page.getByLabel('Project Name').fill(project.name);
  await page.getByLabel('Project Slug').fill(project.slug);
  await expect(page.getByRole('button', { name: organization.name })).toBeVisible();
  await page.locator('form').getByRole('button', { name: 'Create Project' }).click();

  await expect(page.locator('table')).toContainText(project.name);
  await expect(page.locator('table')).toContainText(organization.name);
}

export async function waitForWebhookDelivery(
  request: APIRequestContext,
  webhookBaseUrl: string,
  captureId: string
): Promise<ReceivedWebhookDelivery> {
  await expect
    .poll(async () => {
      const response = await request.get(`${webhookBaseUrl}/captures/${captureId}`);
      const data = (await response.json()) as { deliveries: ReceivedWebhookDelivery[] };
      return data.deliveries.length;
    }, {
      timeout: 15_000,
    })
    .toBe(1);

  const response = await request.get(`${webhookBaseUrl}/captures/${captureId}`);
  const data = (await response.json()) as { deliveries: ReceivedWebhookDelivery[] };
  const [delivery] = data.deliveries;

  expect(delivery).toBeTruthy();
  return delivery;
}