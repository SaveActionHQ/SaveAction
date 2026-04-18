import { test, expect } from '../fixtures.js';
import {
  buildCredentials,
  buildOrganization,
  buildProject,
  buildWebhookTarget,
  createOrganization,
  createOrganizationProject,
  loginUser,
  logoutUser,
  registerUser,
  waitForWebhookDelivery,
} from '../utils.js';

test.describe('SaveAction smoke journeys', () => {
  test('auth onboarding supports register, logout, and login @smoke', async ({ page, runId }) => {
    const credentials = buildCredentials(`${runId}-auth`);

    await test.step('register through the UI', async () => {
      await registerUser(page, credentials);
    });

    await test.step('log out from the global shell', async () => {
      await logoutUser(page, credentials);
    });

    await test.step('log back in with the same account', async () => {
      await loginUser(page, credentials);
    });
  });

  test('organization admin can create a project, token, and webhook @smoke', async ({
    page,
    request,
    runId,
    webhookBaseUrl,
  }) => {
    const credentials = buildCredentials(`${runId}-org`);
    const organization = buildOrganization(runId);
    const project = buildProject(runId);
    const tokenName = `Token ${runId.slice(0, 8)}`;
    const webhookTarget = buildWebhookTarget(webhookBaseUrl, runId);

    await test.step('register and create an organization', async () => {
      await registerUser(page, credentials);
      await createOrganization(page, organization);
    });

    await test.step('create an organization project', async () => {
      await createOrganizationProject(page, organization, project);
    });

    await test.step('create and revoke an organization token', async () => {
      await page.goto(`/organizations/${organization.slug}?tab=tokens`);
      await expect(page.getByRole('button', { name: 'Create Org Token' })).toBeVisible();

      await page.getByRole('button', { name: 'Create Org Token' }).click();
      await expect(
        page.getByRole('heading', { name: 'Create Organization Token', exact: true, level: 2 })
      ).toBeVisible();
      await page.locator('label', { hasText: 'Token Name' }).locator('..').getByRole('textbox').fill(tokenName);
      await page.getByRole('button', { name: 'Custom' }).click();
      await page.getByRole('button', { name: 'Full Access' }).click();
      const createTokenButton = page.getByRole('button', { name: 'Create Token' }).last();
      await createTokenButton.scrollIntoViewIfNeeded();
      await createTokenButton.click();

      await expect(page.getByRole('heading', { name: 'Token Created', exact: true, level: 2 })).toBeVisible();
      await expect(page.locator('p').filter({ hasText: `Name: ${tokenName}` })).toBeVisible();
      const doneButton = page.getByRole('button', { name: 'Done' });
      await doneButton.scrollIntoViewIfNeeded();
      await doneButton.click();

      const tokenCard = page
        .getByText(tokenName, { exact: true })
        .locator('xpath=ancestor::div[contains(@class,"p-4")][1]');
      await expect(tokenCard.getByText('All organization projects', { exact: true })).toBeVisible();
      const revokeButton = tokenCard.getByRole('button', { name: 'Revoke' });
      await revokeButton.scrollIntoViewIfNeeded();
      await revokeButton.click();

      const confirmRevokeButton = page.getByRole('button', { name: 'Revoke Token' });
      await confirmRevokeButton.scrollIntoViewIfNeeded();
      await confirmRevokeButton.click();

      await expect(page.getByText(/^Revoked Tokens/)).toBeVisible();
      await expect(page.getByText(tokenName, { exact: true })).toBeVisible();
    });

    await test.step('create an organization webhook and verify the test delivery payload', async () => {
      await page.goto(`/organizations/${organization.slug}?tab=webhooks`);
      await expect(page.getByRole('button', { name: 'Add Webhook' })).toBeVisible();

      await page.getByRole('button', { name: 'Add Webhook' }).first().click();
      await expect(page.getByRole('heading', { name: 'Add Webhook', exact: true, level: 2 })).toBeVisible();
      await page.getByLabel('Name').fill(webhookTarget.name);
      await page.getByLabel('Endpoint URL').fill(webhookTarget.url);
      const saveWebhookButton = page.locator('form').getByRole('button', { name: 'Add Webhook' });
      await saveWebhookButton.scrollIntoViewIfNeeded();
      await saveWebhookButton.click();

      const webhookCard = page.locator('div').filter({ hasText: webhookTarget.name }).filter({ hasText: webhookTarget.url }).first();
      await expect(webhookCard).toContainText(webhookTarget.url);
      await webhookCard.getByTitle('Send test delivery').click();

      const delivery = await waitForWebhookDelivery(request, webhookBaseUrl, webhookTarget.captureId);
      expect(delivery.body.event).toBe('ping');
      expect(delivery.body.data.message).toBe('This is a test delivery from SaveAction');
      expect(delivery.headers['x-saveaction-event']).toBe('ping');
      expect(delivery.headers['x-saveaction-signature']).toBeTruthy();
      await expect(webhookCard).toContainText('Deliveries: 1/1 succeeded');
    });
  });
});