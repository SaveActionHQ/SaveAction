import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Page } from 'playwright';
import { PlaywrightRunner } from './PlaywrightRunner.js';
import type { InputAction, NavigationAction } from '../types/index.js';

describe('PlaywrightRunner auth replay protection', () => {
  let runner: PlaywrightRunner;

  beforeEach(() => {
    runner = new PlaywrightRunner({ headless: true });
  });

  it('should keep only the final same-field input snapshot for replay', () => {
    const firstInput: InputAction = {
      id: 'act_001',
      type: 'input',
      timestamp: 1_000,
      url: 'https://example.com/login',
      tagName: 'input',
      selector: { id: 'email', priority: ['id'] },
      value: 'nay',
      inputType: 'email',
      isSensitive: false,
      simulationType: 'type',
      typingDelay: 25,
    };

    const finalInput: InputAction = {
      ...firstInput,
      id: 'act_002',
      timestamp: 2_000,
      value: 'nayem.csevu@gmail.com',
    };

    const deduplicated = (runner as any).deduplicateInputActions([firstInput, finalInput]);

    expect(deduplicated).toHaveLength(1);
    expect(deduplicated[0].id).toBe('act_002');
    expect((deduplicated[0] as InputAction).value).toBe('nayem.csevu@gmail.com');
  });

  it('should classify inline login errors as failed authentication', async () => {
    const mockBodyLocator = {
      innerText: vi.fn().mockResolvedValue('Login details are incorrect. Please try again.'),
    };

    const mockPage = {
      url: vi.fn().mockReturnValue('https://example.com/login'),
      waitForTimeout: vi.fn().mockResolvedValue(undefined),
      waitForLoadState: vi.fn().mockResolvedValue(undefined),
      locator: vi.fn().mockImplementation((selector: string) => {
        if (selector === 'body') {
          return mockBodyLocator;
        }

        throw new Error(`Unexpected selector: ${selector}`);
      }),
    } as unknown as Page;

    const outcome = await (runner as any).evaluateAuthSubmissionOutcome(
      mockPage,
      'https://example.com/login'
    );

    expect(outcome.status).toBe('failed');
    expect(outcome.reason).toContain('Inline authentication error detected');
    expect(outcome.reason).toContain('incorrect');
  });

  it('should block page auto-correction into protected routes after failed auth', async () => {
    const navigate = vi.fn();
    (runner as any).navigationHistory = { navigate };
    (runner as any).authFlowState = {
      status: 'failed',
      sourceActionId: 'act_login',
      sourceUrl: 'https://example.com/login',
      finalUrl: 'https://example.com/login',
      reason: 'Authentication did not succeed; remained on auth page',
      recordedAt: Date.now(),
    };

    const mockPage = {
      url: vi.fn().mockReturnValue('https://example.com/login'),
      goto: vi.fn().mockResolvedValue(undefined),
      waitForLoadState: vi.fn().mockResolvedValue(undefined),
    } as unknown as Page;

    const protectedAction: InputAction = {
      id: 'act_dashboard_input',
      type: 'input',
      timestamp: 3_000,
      url: 'https://example.com/dashboard',
      tagName: 'input',
      selector: { id: 'search', priority: ['id'] },
      value: 'query',
      inputType: 'text',
      isSensitive: false,
      simulationType: 'type',
      typingDelay: 0,
    };

    const result = await (runner as any).validateAndCorrectPageState(mockPage, protectedAction, 1);

    expect(result).toBe(false);
    expect(navigate).not.toHaveBeenCalled();
    expect(mockPage.goto).not.toHaveBeenCalled();
  });

  it('should refuse to force protected navigation when auth submit stayed on login', async () => {
    (runner as any).authFlowState = {
      status: 'failed',
      sourceActionId: 'act_login',
      sourceUrl: 'https://example.com/login',
      finalUrl: 'https://example.com/login',
      reason: 'Authentication did not succeed; remained on auth page https://example.com/login',
      recordedAt: Date.now(),
    };

    const mockPage = {
      url: vi.fn().mockReturnValue('https://example.com/login'),
      waitForLoadState: vi.fn().mockResolvedValue(undefined),
    } as unknown as Page;

    const navigationAction: NavigationAction = {
      id: 'act_nav',
      type: 'navigation',
      timestamp: 4_000,
      url: 'https://example.com/dashboard',
      from: 'https://example.com/login',
      to: 'https://example.com/dashboard',
      navigationTrigger: 'form-submit',
      waitUntil: 'load',
      duration: 0,
    };

    await expect((runner as any).executeNavigation(mockPage, navigationAction)).rejects.toThrow(
      'AUTH_FAILED'
    );
  });
});
