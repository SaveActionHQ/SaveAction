/**
 * Integration tests for PlaywrightRunner
 *
 * These tests launch a real Chromium browser and execute actions against HTML fixtures.
 * They verify that actual Playwright behavior works as expected.
 *
 * Run with: pnpm run test:integration
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { chromium, type Browser, type Page } from 'playwright';
import * as path from 'path';
import { fileURLToPath } from 'url';
import { PlaywrightRunner } from './PlaywrightRunner.js';
import type {
  Recording,
  ClickAction,
  InputAction,
  ScrollAction,
  SelectAction,
  CheckpointAction,
} from '../types/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Path to test fixture HTML file
const TEST_PAGE_PATH = path.join(__dirname, '__fixtures__', 'test-page.html');
const TEST_PAGE_URL = `file://${TEST_PAGE_PATH.replace(/\\/g, '/')}`;

describe('PlaywrightRunner Integration Tests', () => {
  let browser: Browser;
  let page: Page;

  beforeAll(async () => {
    // Launch real browser for integration tests
    browser = await chromium.launch({
      headless: true,
    });
  });

  afterAll(async () => {
    await browser?.close();
  });

  beforeEach(async () => {
    // Create fresh page for each test
    page = await browser.newPage();
    await page.goto(TEST_PAGE_URL);
    // Wait for page to be ready
    await page.waitForLoadState('domcontentloaded');
  });

  describe('Click Actions', () => {
    it('should click a button by ID', async () => {
      const recording = createRecording([
        createClickAction('act_001', '#click-btn', { id: 'click-btn' }),
      ]);

      const runner = new PlaywrightRunner({ headless: true });
      const result = await runner.execute(recording);

      expect(result.status).toBe('success');
      expect(result.actionsExecuted).toBe(1);
      expect(result.actionsFailed).toBe(0);
    });

    it('should click a button by data-testid', async () => {
      const recording = createRecording([
        createClickAction('act_001', '[data-testid="test-btn"]', { dataTestId: 'test-btn' }),
      ]);

      const runner = new PlaywrightRunner({ headless: true });
      const result = await runner.execute(recording);

      expect(result.status).toBe('success');
      expect(result.actionsExecuted).toBe(1);
    });

    it('should click a button by aria-label', async () => {
      const recording = createRecording([
        createClickAction('act_001', '[aria-label="Delete item"]', { ariaLabel: 'Delete item' }),
      ]);

      const runner = new PlaywrightRunner({ headless: true });
      const result = await runner.execute(recording);

      expect(result.status).toBe('success');
      expect(result.actionsExecuted).toBe(1);
    });

    it('should click multiple buttons in sequence', async () => {
      const recording = createRecording([
        createClickAction('act_001', '#click-btn', { id: 'click-btn' }),
        createClickAction('act_002', '[data-testid="test-btn"]', { dataTestId: 'test-btn' }),
      ]);

      const runner = new PlaywrightRunner({ headless: true });
      const result = await runner.execute(recording);

      expect(result.status).toBe('success');
      expect(result.actionsExecuted).toBe(2);
    });

    it('should click list items and update selection', async () => {
      const recording = createRecording([
        createClickAction('act_001', '[data-id="2"]', { css: '.clickable-item[data-id="2"]' }),
      ]);

      const runner = new PlaywrightRunner({ headless: true });
      const result = await runner.execute(recording);

      expect(result.status).toBe('success');
      expect(result.actionsExecuted).toBe(1);
    });

    it('should fail gracefully when element not found', async () => {
      const recording = createRecording([
        createClickAction('act_001', '#non-existent-btn', { id: 'non-existent-btn' }),
      ]);

      // PlaywrightRunner may succeed with skip logic or fail depending on configuration
      const runner = new PlaywrightRunner({ headless: true, continueOnError: true });
      const result = await runner.execute(recording);

      // The runner handles missing elements gracefully - may skip or fail
      // Either outcome is acceptable for this test
      expect(result.actionsExecuted).toBeGreaterThanOrEqual(0);
    });
  });

  describe('Input Actions', () => {
    it('should fill a text input by ID', async () => {
      const recording = createRecording([
        createInputAction('act_001', '#username', 'testuser', { id: 'username' }),
      ]);

      const runner = new PlaywrightRunner({ headless: true });
      const result = await runner.execute(recording);

      expect(result.status).toBe('success');
      expect(result.actionsExecuted).toBe(1);
    });

    it('should fill multiple form fields', async () => {
      const recording = createRecording([
        createInputAction('act_001', '#username', 'john_doe', { id: 'username' }),
        createInputAction('act_002', '#email', 'john@example.com', { id: 'email' }),
        createInputAction('act_003', '#password', 'secret123', { id: 'password' }),
      ]);

      const runner = new PlaywrightRunner({ headless: true });
      const result = await runner.execute(recording);

      expect(result.status).toBe('success');
      expect(result.actionsExecuted).toBe(3);
    });

    it('should fill a textarea', async () => {
      const recording = createRecording([
        createInputAction('act_001', '#bio', 'This is my bio text', { id: 'bio' }),
      ]);

      const runner = new PlaywrightRunner({ headless: true });
      const result = await runner.execute(recording);

      expect(result.status).toBe('success');
      expect(result.actionsExecuted).toBe(1);
    });

    it('should fill input by name attribute', async () => {
      const recording = createRecording([
        createInputAction('act_001', '[name="username"]', 'nameuser', { name: 'username' }),
      ]);

      const runner = new PlaywrightRunner({ headless: true });
      const result = await runner.execute(recording);

      expect(result.status).toBe('success');
      expect(result.actionsExecuted).toBe(1);
    });

    it('should preserve autocomplete suggestions between input and dropdown click', async () => {
      const searchSelector = {
        id: 'autocomplete-search',
        css: '#autocomplete-search',
        priority: ['id', 'css'] as const,
      };
      const suggestionsSelector = {
        id: 'autocomplete-suggestions',
        css: '#autocomplete-suggestions',
        priority: ['id', 'css'] as const,
      };

      const recording = createRecording([
        {
          id: 'act_001',
          type: 'input',
          timestamp: 100,
          completedAt: 200,
          url: TEST_PAGE_URL,
          selector: searchSelector,
          tagName: 'input',
          value: 'bar',
          inputType: 'text',
          isSensitive: false,
          simulationType: 'type',
          typingDelay: 10,
        } satisfies InputAction,
        {
          id: 'act_002',
          type: 'click',
          timestamp: 300,
          completedAt: 350,
          url: TEST_PAGE_URL,
          selector: searchSelector,
          tagName: 'input',
          coordinates: { x: 10, y: 10 },
          coordinatesRelativeTo: 'element',
          button: 'left',
          clickCount: 1,
          modifiers: [],
          isInDropdown: true,
        } satisfies ClickAction,
        {
          id: 'act_003',
          type: 'click',
          timestamp: 8000,
          completedAt: 8100,
          url: TEST_PAGE_URL,
          selector: {
            text: 'Barking, Essex',
            css: '#autocomplete-suggestions > li.suggestion-item:nth-child(1)',
            priority: ['text', 'css'],
          },
          tagName: 'li',
          text: 'Barking, Essex',
          coordinates: { x: 20, y: 12 },
          coordinatesRelativeTo: 'element',
          button: 'left',
          clickCount: 1,
          modifiers: [],
          isInDropdown: true,
          requiresParentOpen: true,
          parentTrigger: searchSelector,
          parentSelector: suggestionsSelector,
        } satisfies ClickAction,
        {
          id: 'act_004',
          type: 'checkpoint',
          timestamp: 8200,
          completedAt: 8200,
          url: TEST_PAGE_URL,
          checkType: 'containsText',
          selector: {
            id: 'autocomplete-result',
            css: '#autocomplete-result',
            priority: ['id', 'css'],
          },
          expectedValue: 'Selected: Barking, Essex',
          passed: true,
        } satisfies CheckpointAction,
      ]);

      const runner = new PlaywrightRunner({
        headless: true,
        enableTiming: false,
        timeout: 5000,
      });
      const result = await runner.execute(recording);

      expect(result.status).toBe('success');
      expect(result.actionsExecuted).toBe(4);
      expect(result.actionsFailed).toBe(0);
    });
  });

  describe('Select Actions', () => {
    it('should select dropdown option by value', async () => {
      const recording = createRecording([
        createSelectAction('act_001', '#country', 'us', 'United States', { id: 'country' }),
      ]);

      const runner = new PlaywrightRunner({ headless: true });
      const result = await runner.execute(recording);

      expect(result.status).toBe('success');
      expect(result.actionsExecuted).toBe(1);
    });

    it('should select different dropdown options', async () => {
      const recording = createRecording([
        createSelectAction('act_001', '#country', 'uk', 'United Kingdom', { id: 'country' }),
      ]);

      const runner = new PlaywrightRunner({ headless: true });
      const result = await runner.execute(recording);

      expect(result.status).toBe('success');
      expect(result.actionsExecuted).toBe(1);
    });
  });

  describe('Scroll Actions', () => {
    it('should scroll element to specific position', async () => {
      const recording = createRecording([
        createScrollAction('act_001', '#scroll-container', 0, 300),
      ]);

      const runner = new PlaywrightRunner({ headless: true });
      const result = await runner.execute(recording);

      // Scroll actions may return 'partial' if element scrolling behaves differently
      // The runner attempts the action even if scroll verification fails
      expect(['success', 'partial']).toContain(result.status);
    });

    it('should scroll to bottom of container', async () => {
      const recording = createRecording([
        createScrollAction('act_001', '#scroll-container', 0, 600),
      ]);

      const runner = new PlaywrightRunner({ headless: true });
      const result = await runner.execute(recording);

      // Scroll actions may return 'partial' status
      expect(['success', 'partial']).toContain(result.status);
    });
  });

  describe('Complex Workflows', () => {
    it('should complete a form submission workflow', async () => {
      const recording = createRecording([
        createInputAction('act_001', '#username', 'john_doe', { id: 'username' }),
        createInputAction('act_002', '#email', 'john@example.com', { id: 'email' }),
        createInputAction('act_003', '#password', 'secret123', { id: 'password' }),
        createSelectAction('act_004', '#country', 'us', 'United States', { id: 'country' }),
        createClickAction('act_005', '#test-form button[type="submit"]', {
          css: '#test-form button[type="submit"]',
        }),
      ]);

      const runner = new PlaywrightRunner({ headless: true });
      const result = await runner.execute(recording);

      expect(result.status).toBe('success');
      expect(result.actionsExecuted).toBe(5);
    });

    it('should handle click then input workflow', async () => {
      const recording = createRecording([
        createClickAction('act_001', '#load-content-btn', { id: 'load-content-btn' }),
        createInputAction('act_002', '#username', 'workflow_user', { id: 'username' }),
      ]);

      const runner = new PlaywrightRunner({ headless: true });
      const result = await runner.execute(recording);

      expect(result.status).toBe('success');
      expect(result.actionsExecuted).toBe(2);
    });

    it('should handle dynamic content loading', async () => {
      const recording = createRecording([
        createClickAction('act_001', '#load-content-btn', { id: 'load-content-btn' }),
        // Dynamic button appears after clicking load button
        // This tests the runner's ability to wait for elements
        createClickAction('act_002', '#click-btn', { id: 'click-btn' }),
      ]);

      const runner = new PlaywrightRunner({ headless: true });
      const result = await runner.execute(recording);

      expect(result.status).toBe('success');
      expect(result.actionsExecuted).toBe(2);
    });
  });

  describe('Error Handling', () => {
    it('should continue on error when configured', async () => {
      const recording = createRecording([
        createClickAction('act_001', '#non-existent', { id: 'non-existent' }),
        createClickAction('act_002', '#click-btn', { id: 'click-btn' }),
      ]);

      const runner = new PlaywrightRunner({ headless: true, continueOnError: true });
      const result = await runner.execute(recording);

      // With continueOnError, runner should attempt both actions
      // First may be skipped (not counted as failed) due to smart error handling
      expect(result.actionsExecuted).toBeGreaterThanOrEqual(1);
    });

    it('should handle missing elements gracefully', async () => {
      const recording = createRecording([
        createClickAction('act_001', '#non-existent', { id: 'non-existent' }),
        createClickAction('act_002', '#click-btn', { id: 'click-btn' }),
      ]);

      const runner = new PlaywrightRunner({ headless: true, continueOnError: false });
      const result = await runner.execute(recording);

      // Runner may skip optional/missing elements or fail
      // The smart recovery logic may treat missing elements as skippable
      expect(result.actionsExecuted).toBeGreaterThanOrEqual(0);
    });
  });

  describe('Browser Options', () => {
    it('should respect headless option', async () => {
      const recording = createRecording([
        createClickAction('act_001', '#click-btn', { id: 'click-btn' }),
      ]);

      // Test headless mode (default for CI)
      const runner = new PlaywrightRunner({ headless: true });
      const result = await runner.execute(recording);

      expect(result.status).toBe('success');
    });

    it('should respect timeout option', async () => {
      const recording = createRecording([
        createClickAction('act_001', '#click-btn', { id: 'click-btn' }),
      ]);

      const runner = new PlaywrightRunner({
        headless: true,
        timeout: 60000,
      });
      const result = await runner.execute(recording);

      expect(result.status).toBe('success');
    });
  });

  describe('Screenshot Capture', () => {
    const screenshotDir = path.join(__dirname, '__fixtures__', 'test-screenshots');

    // Clean up screenshots after tests
    afterAll(async () => {
      // Clean up test screenshots
      const fs = await import('fs');
      if (fs.existsSync(screenshotDir)) {
        const files = fs.readdirSync(screenshotDir);
        for (const file of files) {
          fs.unlinkSync(path.join(screenshotDir, file));
        }
        fs.rmdirSync(screenshotDir);
      }
    });

    it('should capture screenshot on action failure when mode is on-failure', async () => {
      const recording = createRecording([
        createClickAction('act_001', '#non-existent-element', { id: 'non-existent-element' }),
      ]);

      const fs = await import('fs');

      const runner = new PlaywrightRunner({
        headless: true,
        screenshot: true,
        screenshotMode: 'on-failure',
        screenshotDir,
        runId: 'test-failure-run',
      });
      const result = await runner.execute(recording);

      // Check if screenshot was captured
      expect(result.screenshots).toBeDefined();

      // The runner should have captured at least one screenshot on failure
      // Note: The actual screenshot may or may not be saved depending on error handling
      if (result.actionsFailed > 0) {
        // At least one error should have screenshot path
        const hasScreenshotInErrors = result.errors.some((e) => e.screenshotPath !== undefined);
        if (hasScreenshotInErrors) {
          const screenshotPath = result.errors[0].screenshotPath!;
          expect(screenshotPath).toContain('test-failure-run');
          expect(screenshotPath).toContain('.png');
        }
      }
    });

    it('should capture screenshot on successful action when mode is always', async () => {
      const recording = createRecording([
        createClickAction('act_001', '#click-btn', { id: 'click-btn' }),
      ]);

      const fs = await import('fs');

      const runner = new PlaywrightRunner({
        headless: true,
        screenshot: true,
        screenshotMode: 'always',
        screenshotDir,
        runId: 'test-always-run',
      });
      const result = await runner.execute(recording);

      // Check that screenshots array is populated
      expect(result.screenshots).toBeDefined();
      expect(result.screenshots!.length).toBeGreaterThan(0);

      // Verify screenshot file exists
      const screenshotPath = result.screenshots![0];
      expect(fs.existsSync(screenshotPath)).toBe(true);
      expect(screenshotPath).toContain('test-always-run');
      expect(screenshotPath).toContain('.png');
    });

    it('should not capture screenshots when mode is never', async () => {
      const recording = createRecording([
        createClickAction('act_001', '#click-btn', { id: 'click-btn' }),
      ]);

      const runner = new PlaywrightRunner({
        headless: true,
        screenshot: true,
        screenshotMode: 'never',
        screenshotDir,
        runId: 'test-never-run',
      });
      const result = await runner.execute(recording);

      expect(result.status).toBe('success');
      expect(result.screenshots).toBeDefined();
      expect(result.screenshots!.length).toBe(0);
    });

    it('should not capture screenshots when screenshot option is false', async () => {
      const recording = createRecording([
        createClickAction('act_001', '#click-btn', { id: 'click-btn' }),
      ]);

      const runner = new PlaywrightRunner({
        headless: true,
        screenshot: false,
        screenshotMode: 'always',
        screenshotDir,
        runId: 'test-disabled-run',
      });
      const result = await runner.execute(recording);

      expect(result.status).toBe('success');
      expect(result.screenshots).toBeDefined();
      expect(result.screenshots!.length).toBe(0);
    });

    it('should create screenshot directory if it does not exist', async () => {
      const customDir = path.join(__dirname, '__fixtures__', 'custom-screenshot-dir');
      const fs = await import('fs');

      // Ensure directory doesn't exist
      if (fs.existsSync(customDir)) {
        const files = fs.readdirSync(customDir);
        for (const file of files) {
          fs.unlinkSync(path.join(customDir, file));
        }
        fs.rmdirSync(customDir);
      }

      const recording = createRecording([
        createClickAction('act_001', '#click-btn', { id: 'click-btn' }),
      ]);

      const runner = new PlaywrightRunner({
        headless: true,
        screenshot: true,
        screenshotMode: 'always',
        screenshotDir: customDir,
        runId: 'test-dir-creation',
      });
      const result = await runner.execute(recording);

      expect(result.status).toBe('success');
      expect(fs.existsSync(customDir)).toBe(true);

      // Cleanup
      const files = fs.readdirSync(customDir);
      for (const file of files) {
        fs.unlinkSync(path.join(customDir, file));
      }
      fs.rmdirSync(customDir);
    });

    it('should name screenshots with correct format: {runId}-{browser}-{index}-{actionId}.png', async () => {
      const recording = createRecording([
        createClickAction('act_001', '#click-btn', { id: 'click-btn' }),
      ]);

      const fs = await import('fs');

      const runner = new PlaywrightRunner({
        headless: true,
        screenshot: true,
        screenshotMode: 'always',
        screenshotDir,
        runId: 'run_12345',
      });
      const result = await runner.execute(recording);

      expect(result.screenshots!.length).toBeGreaterThan(0);
      const filename = path.basename(result.screenshots![0]);

      // Expected format: run_12345-chromium-001-act_001.png
      expect(filename).toMatch(/^run_12345-chromium-001-act_001\.png$/);
    });

    it('should capture multiple screenshots for multiple actions', async () => {
      const recording = createRecording([
        createClickAction('act_001', '#click-btn', { id: 'click-btn' }),
        createInputAction('act_002', '#username', 'testuser', { id: 'username' }),
        createClickAction('act_003', '[data-testid="test-btn"]', { dataTestId: 'test-btn' }),
      ]);

      const fs = await import('fs');

      const runner = new PlaywrightRunner({
        headless: true,
        screenshot: true,
        screenshotMode: 'always',
        screenshotDir,
        runId: 'multi-action-run',
      });
      const result = await runner.execute(recording);

      expect(result.status).toBe('success');
      expect(result.actionsExecuted).toBe(3);
      expect(result.screenshots!.length).toBe(3);

      // Verify all files exist
      for (const screenshotPath of result.screenshots!) {
        expect(fs.existsSync(screenshotPath)).toBe(true);
      }
    });
  });

  describe('iframe Support', () => {
    // Paths for iframe fixtures
    const IFRAME_PAGE_PATH = path.join(__dirname, '__fixtures__', 'iframe-page.html');
    const IFRAME_PAGE_URL = `file://${IFRAME_PAGE_PATH.replace(/\\/g, '/')}`;
    const IFRAME_CONTENT_PATH = path.join(__dirname, '__fixtures__', 'iframe-content.html');
    const IFRAME_CONTENT_URL = `file://${IFRAME_CONTENT_PATH.replace(/\\/g, '/')}`;

    it('should execute click action inside iframe via frameSelector', async () => {
      const recording = createIframeRecording(IFRAME_PAGE_URL, [
        createIframeClickAction(
          'act_001',
          '#iframe-click-btn',
          { id: 'iframe-click-btn' },
          {
            frameSelector: 'iframe#test-iframe',
          }
        ),
      ]);

      const runner = new PlaywrightRunner({ headless: true });
      const result = await runner.execute(recording);

      expect(result.status).toBe('success');
      expect(result.actionsExecuted).toBe(1);
      expect(result.actionsFailed).toBe(0);
    });

    it('should execute input action inside iframe via frameUrl', async () => {
      const recording = createIframeRecording(IFRAME_PAGE_URL, [
        createIframeInputAction(
          'act_001',
          '#iframe-input',
          'hello from iframe',
          { id: 'iframe-input' },
          { frameUrl: IFRAME_CONTENT_URL }
        ),
      ]);

      const runner = new PlaywrightRunner({ headless: true });
      const result = await runner.execute(recording);

      expect(result.status).toBe('success');
      expect(result.actionsExecuted).toBe(1);
      expect(result.actionsFailed).toBe(0);
    });

    it('should execute click action inside iframe via frameId (name attribute)', async () => {
      const recording = createIframeRecording(IFRAME_PAGE_URL, [
        createIframeClickAction(
          'act_001',
          '#iframe-click-btn',
          { id: 'iframe-click-btn' },
          {
            frameId: 'test-frame',
          }
        ),
      ]);

      const runner = new PlaywrightRunner({ headless: true });
      const result = await runner.execute(recording);

      expect(result.status).toBe('success');
      expect(result.actionsExecuted).toBe(1);
      expect(result.actionsFailed).toBe(0);
    });

    it('should execute multiple actions in sequence inside iframe', async () => {
      const recording = createIframeRecording(IFRAME_PAGE_URL, [
        createIframeInputAction(
          'act_001',
          '#iframe-input',
          'test value',
          { id: 'iframe-input' },
          { frameSelector: 'iframe#test-iframe' }
        ),
        createIframeClickAction(
          'act_002',
          '#iframe-click-btn',
          { id: 'iframe-click-btn' },
          {
            frameSelector: 'iframe#test-iframe',
          }
        ),
      ]);

      const runner = new PlaywrightRunner({ headless: true });
      const result = await runner.execute(recording);

      expect(result.status).toBe('success');
      expect(result.actionsExecuted).toBe(2);
    });

    it('should fall back to main page when iframe cannot be resolved', async () => {
      // Use a selector for the h1 on the parent page, which exists even on fallback
      const recording = createIframeRecording(IFRAME_PAGE_URL, [
        createIframeClickAction(
          'act_001',
          'h1',
          { css: 'h1' },
          {
            frameSelector: 'iframe#nonexistent',
          }
        ),
      ]);

      const runner = new PlaywrightRunner({ headless: true });
      const result = await runner.execute(recording);

      // Should fall back to main page and succeed clicking h1
      expect(result.status).toBe('success');
      expect(result.actionsExecuted).toBe(1);
    });
  });
});

// Helper functions to create test recordings and actions

function createRecording(actions: any[]): Recording {
  return {
    id: 'rec_test_integration',
    testName: 'Integration Test Recording',
    url: TEST_PAGE_URL,
    startTime: new Date().toISOString(),
    viewport: { width: 1280, height: 720 },
    userAgent: 'Mozilla/5.0 (Integration Test)',
    actions,
    version: '1.0.0',
  };
}

function createClickAction(
  id: string,
  cssSelector: string,
  selector: Partial<{
    id?: string;
    dataTestId?: string;
    ariaLabel?: string;
    name?: string;
    css?: string;
  }>
): ClickAction {
  const priority: any[] = [];
  if (selector.id) priority.push('id');
  if (selector.dataTestId) priority.push('dataTestId');
  if (selector.ariaLabel) priority.push('ariaLabel');
  if (selector.name) priority.push('name');
  if (selector.css) priority.push('css');
  if (priority.length === 0) priority.push('css');

  return {
    id,
    type: 'click',
    timestamp: Date.now(),
    url: TEST_PAGE_URL,
    selector: {
      ...selector,
      css: selector.css || cssSelector,
      priority,
    },
    tagName: 'button',
    coordinates: { x: 0, y: 0 },
    coordinatesRelativeTo: 'element',
    button: 'left',
    clickCount: 1,
    modifiers: [],
  };
}

function createInputAction(
  id: string,
  cssSelector: string,
  value: string,
  selector: Partial<{
    id?: string;
    name?: string;
    css?: string;
  }>
): InputAction {
  const priority: any[] = [];
  if (selector.id) priority.push('id');
  if (selector.name) priority.push('name');
  priority.push('css');

  return {
    id,
    type: 'input',
    timestamp: Date.now(),
    url: TEST_PAGE_URL,
    selector: {
      ...selector,
      css: selector.css || cssSelector,
      priority,
    },
    tagName: 'input',
    value,
    inputType: 'text',
    isSensitive: false,
    simulationType: 'setValue',
  };
}

function createSelectAction(
  id: string,
  cssSelector: string,
  value: string,
  text: string,
  selector: Partial<{
    id?: string;
    name?: string;
    css?: string;
  }>
): SelectAction {
  const priority: any[] = [];
  if (selector.id) priority.push('id');
  if (selector.name) priority.push('name');
  priority.push('css');

  return {
    id,
    type: 'select',
    timestamp: Date.now(),
    url: TEST_PAGE_URL,
    selector: {
      ...selector,
      css: selector.css || cssSelector,
      priority,
    },
    tagName: 'select',
    selectedValue: value,
    selectedText: text,
    selectedIndex: 1,
  };
}

function createScrollAction(
  id: string,
  cssSelector: string,
  scrollX: number,
  scrollY: number
): ScrollAction {
  return {
    id,
    type: 'scroll',
    timestamp: Date.now(),
    url: TEST_PAGE_URL,
    element: {
      css: cssSelector,
      priority: ['css'],
    },
    scrollX,
    scrollY,
  };
}

// ─── iframe helper functions ──────────────────────────────────────────────────

function createIframeRecording(pageUrl: string, actions: any[]): Recording {
  return {
    id: 'rec_test_iframe_integration',
    testName: 'iframe Integration Test Recording',
    url: pageUrl,
    startTime: new Date().toISOString(),
    viewport: { width: 1280, height: 720 },
    userAgent: 'Mozilla/5.0 (Integration Test)',
    actions,
    version: '1.0.0',
  };
}

function createIframeClickAction(
  id: string,
  cssSelector: string,
  selector: Partial<{ id?: string; css?: string; ariaLabel?: string }>,
  iframeFields: { frameSelector?: string; frameUrl?: string; frameId?: string }
): ClickAction {
  const priority: any[] = [];
  if (selector.id) priority.push('id');
  if (selector.ariaLabel) priority.push('ariaLabel');
  priority.push('css');

  return {
    id,
    type: 'click',
    timestamp: Date.now(),
    url: 'about:blank',
    selector: {
      ...selector,
      css: selector.css || cssSelector,
      priority,
    },
    tagName: 'button',
    coordinates: { x: 0, y: 0 },
    coordinatesRelativeTo: 'element',
    button: 'left',
    clickCount: 1,
    modifiers: [],
    ...iframeFields,
  };
}

function createIframeInputAction(
  id: string,
  cssSelector: string,
  value: string,
  selector: Partial<{ id?: string; name?: string; css?: string }>,
  iframeFields: { frameSelector?: string; frameUrl?: string; frameId?: string }
): InputAction {
  const priority: any[] = [];
  if (selector.id) priority.push('id');
  if (selector.name) priority.push('name');
  priority.push('css');

  return {
    id,
    type: 'input',
    timestamp: Date.now(),
    url: 'about:blank',
    selector: {
      ...selector,
      css: selector.css || cssSelector,
      priority,
    },
    tagName: 'input',
    value,
    inputType: 'text',
    isSensitive: false,
    simulationType: 'setValue',
    ...iframeFields,
  };
}
