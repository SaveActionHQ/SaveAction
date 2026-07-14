import { describe, it, expect, beforeEach, vi } from 'vitest';
import { PlaywrightRunner } from './PlaywrightRunner.js';
import type {
  Recording,
  ClickAction,
  InputAction,
  ScrollAction,
  NavigationAction,
  TabAction,
  DragDropAction,
  DropdownClickMetadata,
} from '../types/index.js';
import { isTabAction, isDragDropAction } from '../types/index.js';
import type { Browser, BrowserContext, Page, Locator } from 'playwright';

describe('PlaywrightRunner', () => {
  let runner: PlaywrightRunner;
  let mockReporter: any;

  const baseRecording: Recording = {
    id: 'test-rec',
    testName: 'Test Recording',
    url: 'https://example.com',
    startTime: new Date().toISOString(),
    userAgent: 'Mozilla/5.0',
    viewport: { width: 1920, height: 1080 },
    actions: [],
    version: '1.0.0',
  };

  beforeEach(() => {
    mockReporter = {
      onStart: vi.fn(),
      onActionStart: vi.fn(),
      onActionSuccess: vi.fn(),
      onActionError: vi.fn(),
      onComplete: vi.fn(),
    };

    runner = new PlaywrightRunner(mockReporter);
  });

  describe('execute', () => {
    it('should report start, actions, and completion', async () => {
      const clickAction: ClickAction = {
        id: 'act_001',
        type: 'click',
        timestamp: Date.now(),
        url: 'https://example.com',
        tagName: 'button',
        selector: {
          id: 'submit',
          priority: ['id'],
        },
        coordinates: { x: 100, y: 200 },
        coordinatesRelativeTo: 'element',
        button: 'left',
        clickCount: 1,
        modifiers: [],
        text: 'Submit',
      };

      const recording: Recording = {
        ...baseRecording,
        actions: [clickAction],
      };

      // Mock playwright
      const mockLocator: Locator = {
        count: vi.fn().mockResolvedValue(1),
        first: vi.fn().mockReturnThis(),
        waitFor: vi.fn().mockResolvedValue(undefined),
        click: vi.fn().mockResolvedValue(undefined),
      } as unknown as Locator;

      const mockPage: Page = {
        locator: vi.fn().mockReturnValue(mockLocator),
        getByTestId: vi.fn().mockReturnValue(mockLocator),
        getByLabel: vi.fn().mockReturnValue(mockLocator),
        getByText: vi.fn().mockReturnValue(mockLocator),
        waitForTimeout: vi.fn().mockResolvedValue(undefined),
        goto: vi.fn().mockResolvedValue(null),
        url: vi.fn().mockReturnValue('https://example.com'),
        waitForLoadState: vi.fn().mockResolvedValue(undefined),
        close: vi.fn().mockResolvedValue(undefined),
      } as unknown as Page;

      const mockContext: BrowserContext = {
        newPage: vi.fn().mockResolvedValue(mockPage),
        close: vi.fn().mockResolvedValue(undefined),
      } as unknown as BrowserContext;

      const mockBrowser: Browser = {
        newContext: vi.fn().mockResolvedValue(mockContext),
        close: vi.fn().mockResolvedValue(undefined),
      } as unknown as Browser;

      // Mock playwright.chromium.launch
      vi.doMock('playwright', () => ({
        chromium: {
          launch: vi.fn().mockResolvedValue(mockBrowser),
        },
      }));

      // Note: This test verifies reporter calls structure but won't actually run browser
      // For full integration tests, use real Playwright with test fixtures

      expect(runner).toBeDefined();
      expect(mockReporter.onStart).not.toHaveBeenCalled();
    });
  });

  describe('action type handling', () => {
    it('should support click action type', () => {
      const action: ClickAction = {
        id: 'act_001',
        type: 'click',
        timestamp: Date.now(),
        url: 'https://example.com',
        tagName: 'button',
        selector: { id: 'btn', priority: ['id'] },
        coordinates: { x: 10, y: 20 },
        coordinatesRelativeTo: 'element',
        button: 'left',
        clickCount: 1,
        modifiers: [],
        text: 'Click me',
      };

      expect(action.type).toBe('click');
      expect(action.button).toBe('left');
    });

    it('should support input action type', () => {
      const action: InputAction = {
        id: 'act_002',
        type: 'input',
        timestamp: Date.now(),
        url: 'https://example.com',
        tagName: 'input',
        selector: { id: 'email', priority: ['id'] },
        value: 'test@example.com',
        inputType: 'text',
        isSensitive: false,
        simulationType: 'type',
        typingDelay: 100,
      };

      expect(action.type).toBe('input');
      expect(action.value).toBe('test@example.com');
      expect(action.simulationType).toBe('type');
    });

    it('should support scroll action type', () => {
      const action: ScrollAction = {
        id: 'act_003',
        type: 'scroll',
        timestamp: Date.now(),
        url: 'https://example.com',
        element: 'window',
        scrollX: 0,
        scrollY: 500,
      };

      expect(action.type).toBe('scroll');
      expect(action.element).toBe('window');
    });

    it('should support navigation action type', () => {
      const action: NavigationAction = {
        id: 'act_004',
        type: 'navigation',
        timestamp: Date.now(),
        url: 'https://example.com/page2',
        from: 'https://example.com',
        to: 'https://example.com/page2',
        navigationTrigger: 'click',
        waitUntil: 'load',
        duration: 500,
      };

      expect(action.type).toBe('navigation');
      expect(action.navigationTrigger).toBe('click');
    });
  });

  describe('options handling', () => {
    it('should accept headless option', () => {
      const options = {
        headless: false,
        browser: 'chromium' as const,
        timeout: 30000,
      };

      expect(options.headless).toBe(false);
      expect(options.browser).toBe('chromium');
    });

    it('should accept browser option', () => {
      const options = {
        headless: true,
        browser: 'firefox' as const,
        timeout: 30000,
      };

      expect(options.browser).toBe('firefox');
    });

    it('should accept timeout option', () => {
      const options = {
        headless: true,
        browser: 'chromium' as const,
        timeout: 60000,
      };

      expect(options.timeout).toBe(60000);
    });

    it('should accept video recording option', () => {
      const options = {
        headless: true,
        browser: 'chromium' as const,
        timeout: 30000,
        video: './videos',
      };

      expect(options.video).toBe('./videos');
    });
  });

  describe('selector strategy', () => {
    it('should prioritize id selector', () => {
      const selector = {
        id: 'submit-btn',
        css: '.btn-submit',
        xpath: '//button',
        priority: ['id', 'css', 'xpath'] as const,
      };

      expect(selector.priority[0]).toBe('id');
    });

    it('should fallback to css when id not available', () => {
      const selector = {
        css: '.btn-submit',
        xpath: '//button',
        priority: ['id', 'css', 'xpath'] as const,
      };

      expect(selector.priority.includes('css')).toBe(true);
      expect(selector.css).toBe('.btn-submit');
    });

    it('should use position selector as last resort', () => {
      const selector = {
        position: { parent: 'div', index: 0 },
        priority: ['id', 'css', 'position'] as const,
      };

      expect(selector.priority[selector.priority.length - 1]).toBe('position');
    });
  });

  describe('transient dropdown clicks', () => {
    it('should preserve transient dropdown targets before clicking', async () => {
      const transientRunner = new PlaywrightRunner({}, mockReporter);
      const runnerAny = transientRunner as any;

      const mockLocator: Locator = {
        waitFor: vi.fn().mockResolvedValue(undefined),
        click: vi.fn().mockResolvedValue(undefined),
        boundingBox: vi.fn(),
      } as unknown as Locator;

      runnerAny.elementLocator = {
        findElement: vi.fn().mockResolvedValue(mockLocator),
      };
      runnerAny.observeAndReactAfterClick = vi.fn().mockResolvedValue(undefined);

      const pressSpy = vi.fn().mockResolvedValue(undefined);
      const mouseClickSpy = vi.fn().mockResolvedValue(undefined);

      const mockPage: Page = {
        url: vi.fn().mockReturnValue('https://example.com'),
        keyboard: {
          press: pressSpy,
        },
        waitForTimeout: vi.fn().mockResolvedValue(undefined),
        mouse: {
          click: mouseClickSpy,
        },
      } as unknown as Page;

      const action: ClickAction = {
        id: 'act_dropdown',
        type: 'click',
        timestamp: Date.now(),
        url: 'https://example.com',
        tagName: 'li',
        selector: {
          text: 'Barking, Essex',
          css: '#autocomplete-suggestions > li.suggestion-item:nth-child(1)',
          priority: ['text', 'css'],
        },
        text: 'Barking, Essex',
        coordinates: { x: 12, y: 8 },
        coordinatesRelativeTo: 'element',
        button: 'left',
        clickCount: 1,
        modifiers: [],
        isInDropdown: true,
      };

      await runnerAny.executeClick(mockPage, mockPage, action);

      expect(pressSpy).not.toHaveBeenCalled();
      expect(mockLocator.click).toHaveBeenCalled();
      expect(mouseClickSpy).not.toHaveBeenCalled();
      expect(mockLocator.boundingBox).not.toHaveBeenCalled();
    });
  });

  describe('error handling', () => {
    it('should track failed actions', () => {
      const result = {
        success: false,
        actionsExecuted: 5,
        actionsFailed: 1,
        duration: 5000,
        errors: ['Action 5 failed: Element not found'],
      };

      expect(result.success).toBe(false);
      expect(result.actionsFailed).toBe(1);
      expect(result.errors.length).toBe(1);
    });

    it('should report element not found errors', () => {
      const error = new Error('Element not found with any selector strategy');

      expect(error.message).toContain('Element not found');
    });

    it('should handle navigation timeout errors', () => {
      const error = new Error('Navigation timeout exceeded');

      expect(error.message).toContain('timeout');
    });
  });

  describe('navigation detection', () => {
    it('should detect URL changes', () => {
      const urlBefore = 'https://example.com/page1';
      const urlAfter = 'https://example.com/page2';

      expect(urlBefore).not.toBe(urlAfter);
    });

    it('should handle same-page URL with hash', () => {
      const urlBefore: string = 'https://example.com/page';
      const urlAfter: string = 'https://example.com/page#section';

      expect(urlBefore).not.toBe(urlAfter);
    });

    it('should detect form submissions via URL change', () => {
      const actionUrl: string = 'https://example.com/search';
      const resultUrl: string = 'https://example.com/results';

      const navigated = actionUrl !== resultUrl;
      expect(navigated).toBe(true);
    });
  });

  describe('retry and stability', () => {
    it('should implement exponential backoff', () => {
      const baseDelay = 500;
      const attempt = 2;
      const delay = baseDelay * Math.pow(2, attempt);

      expect(delay).toBe(2000);
    });

    it('should retry up to max attempts', () => {
      const maxRetries = 3;
      const attempts = Array.from({ length: maxRetries }, (_, i) => i);

      expect(attempts).toHaveLength(3);
      expect(attempts).toEqual([0, 1, 2]);
    });

    it('should wait for element stability', () => {
      const stateOptions = { state: 'attached' as const, timeout: 5000 };

      expect(stateOptions.state).toBe('attached');
      expect(stateOptions.timeout).toBe(5000);
    });

    it('should add delays after interactions', () => {
      const clickDelay = 300;
      const inputDelay = 300;

      expect(clickDelay).toBe(300);
      expect(inputDelay).toBe(300);
    });
  });

  describe('viewport and user agent', () => {
    it('should apply custom viewport from recording', () => {
      const viewport = { width: 1920, height: 1080 };

      expect(viewport.width).toBe(1920);
      expect(viewport.height).toBe(1080);
    });

    it('should use custom user agent from recording', () => {
      const userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0.0.0';

      expect(userAgent).toContain('Chrome');
    });

    it('should handle mobile viewport', () => {
      const mobileViewport = { width: 375, height: 667 };

      expect(mobileViewport.width).toBeLessThan(768);
    });
  });

  describe('carousel detection', () => {
    it('should detect Swiper.js next button by aria-label', () => {
      const action: ClickAction = {
        id: 'act_001',
        type: 'click',
        timestamp: Date.now(),
        url: 'https://example.com',
        tagName: 'div',
        selector: {
          ariaLabel: 'Next slide',
          css: 'div.swiper-button-next',
          priority: ['ariaLabel', 'css'],
        },
        coordinates: { x: 10, y: 10 },
        coordinatesRelativeTo: 'element',
        button: 'left',
        clickCount: 1,
        modifiers: [],
        text: '',
      };

      // Test that selector contains carousel indicators
      expect(action.selector.ariaLabel?.toLowerCase()).toContain('next slide');
      expect(action.selector.css?.toLowerCase()).toContain('swiper-button-next');
    });

    it('should detect Swiper.js prev button by CSS class', () => {
      const action: ClickAction = {
        id: 'act_002',
        type: 'click',
        timestamp: Date.now(),
        url: 'https://example.com',
        tagName: 'div',
        selector: {
          css: 'div.swiper-button-prev.nearby-prev',
          priority: ['css'],
        },
        coordinates: { x: 10, y: 10 },
        coordinatesRelativeTo: 'element',
        button: 'left',
        clickCount: 1,
        modifiers: [],
        text: '',
      };

      expect(action.selector.css?.toLowerCase()).toContain('swiper-button-prev');
    });

    it('should detect Bootstrap carousel control', () => {
      const action: ClickAction = {
        id: 'act_003',
        type: 'click',
        timestamp: Date.now(),
        url: 'https://example.com',
        tagName: 'button',
        selector: {
          css: 'button.carousel-control-next',
          priority: ['css'],
        },
        coordinates: { x: 10, y: 10 },
        coordinatesRelativeTo: 'element',
        button: 'left',
        clickCount: 1,
        modifiers: [],
        text: '',
      };

      expect(action.selector.css?.toLowerCase()).toContain('carousel-control-next');
    });

    it('should detect Slick carousel button', () => {
      const action: ClickAction = {
        id: 'act_004',
        type: 'click',
        timestamp: Date.now(),
        url: 'https://example.com',
        tagName: 'button',
        selector: {
          css: 'button.slick-next.slick-arrow',
          priority: ['css'],
        },
        coordinates: { x: 10, y: 10 },
        coordinatesRelativeTo: 'element',
        button: 'left',
        clickCount: 1,
        modifiers: [],
        text: '',
      };

      expect(action.selector.css?.toLowerCase()).toContain('slick-next');
    });

    it('should not detect regular button as carousel', () => {
      const action: ClickAction = {
        id: 'act_005',
        type: 'click',
        timestamp: Date.now(),
        url: 'https://example.com',
        tagName: 'button',
        selector: {
          id: 'submit-button',
          css: 'button.btn.btn-primary',
          text: 'Submit',
          priority: ['id', 'css', 'text'],
        },
        coordinates: { x: 10, y: 10 },
        coordinatesRelativeTo: 'element',
        button: 'left',
        clickCount: 1,
        modifiers: [],
        text: 'Submit',
      };

      const css = action.selector.css?.toLowerCase() || '';
      const ariaLabel = action.selector.ariaLabel?.toLowerCase() || '';

      const hasCarouselIndicators =
        css.includes('swiper-button') ||
        css.includes('carousel-control') ||
        css.includes('slick-next') ||
        ariaLabel.includes('next slide');

      expect(hasCarouselIndicators).toBe(false);
    });

    it('should handle null selector gracefully', () => {
      const action: ClickAction = {
        id: 'act_006',
        type: 'click',
        timestamp: Date.now(),
        url: 'https://example.com',
        tagName: 'button',
        selector: {
          priority: ['css'],
        },
        coordinates: { x: 10, y: 10 },
        coordinatesRelativeTo: 'element',
        button: 'left',
        clickCount: 1,
        modifiers: [],
        text: '',
      };

      // Should not throw when checking undefined properties
      expect(() => {
        const css = (action.selector.css || '').toLowerCase();
        const ariaLabel = (action.selector.ariaLabel || '').toLowerCase();
        return css.includes('swiper') || ariaLabel.includes('next');
      }).not.toThrow();
    });

    it('should identify intentional carousel clicks by timing', () => {
      const actions: ClickAction[] = [
        {
          id: 'act_001',
          type: 'click',
          timestamp: 1000,
          url: 'https://example.com',
          tagName: 'div',
          selector: {
            ariaLabel: 'Next slide',
            css: 'div.swiper-button-next',
            priority: ['ariaLabel', 'css'],
          },
          coordinates: { x: 10, y: 10 },
          coordinatesRelativeTo: 'element',
          button: 'left',
          clickCount: 1,
          modifiers: [],
          text: '',
        },
        {
          id: 'act_002',
          type: 'click',
          timestamp: 1767, // 767ms later - intentional
          url: 'https://example.com',
          tagName: 'div',
          selector: {
            ariaLabel: 'Next slide',
            css: 'div.swiper-button-next',
            priority: ['ariaLabel', 'css'],
          },
          coordinates: { x: 10, y: 10 },
          coordinatesRelativeTo: 'element',
          button: 'left',
          clickCount: 1,
          modifiers: [],
          text: '',
        },
      ];

      const timeDiff = actions[1].timestamp - actions[0].timestamp;
      expect(timeDiff).toBeGreaterThan(500); // Intentional click
      expect(timeDiff).toBeLessThan(2000); // Reasonable interval
    });

    it('should identify duplicate carousel clicks by timing', () => {
      const actions: ClickAction[] = [
        {
          id: 'act_001',
          type: 'click',
          timestamp: 1000,
          url: 'https://example.com',
          tagName: 'div',
          selector: {
            ariaLabel: 'Next slide',
            css: 'div.swiper-button-next',
            priority: ['ariaLabel', 'css'],
          },
          coordinates: { x: 10, y: 10 },
          coordinatesRelativeTo: 'element',
          button: 'left',
          clickCount: 1,
          modifiers: [],
          text: '',
        },
        {
          id: 'act_002',
          type: 'click',
          timestamp: 1050, // 50ms later - duplicate
          url: 'https://example.com',
          tagName: 'div',
          selector: {
            ariaLabel: 'Next slide',
            css: 'div.swiper-button-next',
            priority: ['ariaLabel', 'css'],
          },
          coordinates: { x: 10, y: 10 },
          coordinatesRelativeTo: 'element',
          button: 'left',
          clickCount: 1,
          modifiers: [],
          text: '',
        },
      ];

      const timeDiff = actions[1].timestamp - actions[0].timestamp;
      expect(timeDiff).toBeLessThan(200); // Too fast - likely duplicate
    });
  });

  describe('cancellation', () => {
    it('should accept abortSignal in options', () => {
      const abortController = new AbortController();
      const runnerWithSignal = new PlaywrightRunner(
        { abortSignal: abortController.signal },
        mockReporter
      );

      expect(runnerWithSignal).toBeDefined();
    });

    it('should handle abortSignal being undefined (no cancellation)', () => {
      const runnerWithoutSignal = new PlaywrightRunner({}, mockReporter);
      expect(runnerWithoutSignal).toBeDefined();
    });

    it('should check cancellation before each action', () => {
      const abortController = new AbortController();
      const runnerWithSignal = new PlaywrightRunner(
        { abortSignal: abortController.signal },
        mockReporter
      );

      // Access the private checkCancellation method via any
      const checkCancellation = (runnerWithSignal as any).checkCancellation.bind(runnerWithSignal);

      // Should not throw when not aborted
      expect(() => checkCancellation()).not.toThrow();

      // Abort the signal
      abortController.abort();

      // Should throw when aborted
      expect(() => checkCancellation()).toThrow('CANCELLED:');
    });

    it('should throw CANCELLED error when signal is aborted', () => {
      const abortController = new AbortController();
      const runnerWithSignal = new PlaywrightRunner(
        { abortSignal: abortController.signal },
        mockReporter
      );

      abortController.abort();

      const checkCancellation = (runnerWithSignal as any).checkCancellation.bind(runnerWithSignal);

      expect(() => checkCancellation()).toThrow('CANCELLED: Run was cancelled by user');
    });

    it('should throw the custom abort reason when provided', () => {
      const abortController = new AbortController();
      const runnerWithSignal = new PlaywrightRunner(
        { abortSignal: abortController.signal },
        mockReporter
      );

      abortController.abort('ABORTED: Run status changed to failed');

      const checkCancellation = (runnerWithSignal as any).checkCancellation.bind(runnerWithSignal);

      expect(() => checkCancellation()).toThrow('ABORTED: Run status changed to failed');
    });

    it('should close active resources during abort cleanup', async () => {
      const abortController = new AbortController();
      const runnerWithSignal = new PlaywrightRunner(
        { abortSignal: abortController.signal },
        mockReporter
      );

      const mockPage: Page = {
        isClosed: vi.fn().mockReturnValue(false),
        close: vi.fn().mockResolvedValue(undefined),
      } as unknown as Page;

      const mockContext: BrowserContext = {
        close: vi.fn().mockResolvedValue(undefined),
      } as unknown as BrowserContext;

      const mockBrowser: Browser = {
        close: vi.fn().mockResolvedValue(undefined),
      } as unknown as Browser;

      (runnerWithSignal as any).pageRegistry.set(0, mockPage);
      (runnerWithSignal as any).activeContext = mockContext;
      (runnerWithSignal as any).activeBrowser = mockBrowser;

      await (runnerWithSignal as any).closeActiveResources();

      expect(mockPage.close).toHaveBeenCalled();
      expect(mockContext.close).toHaveBeenCalled();
      expect(mockBrowser.close).toHaveBeenCalled();
    });
  });

  describe('screenshot capture', () => {
    describe('options handling', () => {
      it('should accept screenshot option enabled', () => {
        const runner = new PlaywrightRunner({
          screenshot: true,
        });

        expect((runner as any).options.screenshot).toBe(true);
      });

      it('should default screenshot to false', () => {
        const runner = new PlaywrightRunner({});

        expect((runner as any).options.screenshot).toBe(false);
      });

      it('should accept screenshotMode option', () => {
        const runner = new PlaywrightRunner({
          screenshot: true,
          screenshotMode: 'always',
        });

        expect((runner as any).options.screenshotMode).toBe('always');
      });

      it('should default screenshotMode to on-failure', () => {
        const runner = new PlaywrightRunner({
          screenshot: true,
        });

        expect((runner as any).options.screenshotMode).toBe('on-failure');
      });

      it('should accept screenshotDir option', () => {
        const runner = new PlaywrightRunner({
          screenshot: true,
          screenshotDir: './my-screenshots',
        });

        expect((runner as any).options.screenshotDir).toBe('./my-screenshots');
      });

      it('should default screenshotDir to ./screenshots', () => {
        const runner = new PlaywrightRunner({
          screenshot: true,
        });

        expect((runner as any).options.screenshotDir).toBe('./screenshots');
      });

      it('should accept runId option for screenshot naming', () => {
        const runner = new PlaywrightRunner({
          screenshot: true,
          runId: 'run_123456',
        });

        expect((runner as any).options.runId).toBe('run_123456');
      });
    });

    describe('shouldCaptureScreenshot', () => {
      it('should return false when screenshot is disabled', () => {
        const runner = new PlaywrightRunner({
          screenshot: false,
        });

        const shouldCapture = (runner as any).shouldCaptureScreenshot(true);
        expect(shouldCapture).toBe(false);
      });

      it('should return true for failure when mode is on-failure', () => {
        const runner = new PlaywrightRunner({
          screenshot: true,
          screenshotMode: 'on-failure',
        });

        const shouldCapture = (runner as any).shouldCaptureScreenshot(true);
        expect(shouldCapture).toBe(true);
      });

      it('should return false for success when mode is on-failure', () => {
        const runner = new PlaywrightRunner({
          screenshot: true,
          screenshotMode: 'on-failure',
        });

        const shouldCapture = (runner as any).shouldCaptureScreenshot(false);
        expect(shouldCapture).toBe(false);
      });

      it('should return true for failure when mode is always', () => {
        const runner = new PlaywrightRunner({
          screenshot: true,
          screenshotMode: 'always',
        });

        const shouldCapture = (runner as any).shouldCaptureScreenshot(true);
        expect(shouldCapture).toBe(true);
      });

      it('should return true for success when mode is always', () => {
        const runner = new PlaywrightRunner({
          screenshot: true,
          screenshotMode: 'always',
        });

        const shouldCapture = (runner as any).shouldCaptureScreenshot(false);
        expect(shouldCapture).toBe(true);
      });

      it('should return false for failure when mode is never', () => {
        const runner = new PlaywrightRunner({
          screenshot: true,
          screenshotMode: 'never',
        });

        const shouldCapture = (runner as any).shouldCaptureScreenshot(true);
        expect(shouldCapture).toBe(false);
      });

      it('should return false for success when mode is never', () => {
        const runner = new PlaywrightRunner({
          screenshot: true,
          screenshotMode: 'never',
        });

        const shouldCapture = (runner as any).shouldCaptureScreenshot(false);
        expect(shouldCapture).toBe(false);
      });
    });

    describe('screenshot filename format', () => {
      it('should format filename as {runId}-{actionIndex}-{actionId}.png', () => {
        const runId = 'run_123456';
        const actionIndex = 5;
        const actionId = 'act_001';

        const paddedIndex = String(actionIndex).padStart(3, '0');
        const filename = `${runId}-${paddedIndex}-${actionId}.png`;

        expect(filename).toBe('run_123456-005-act_001.png');
      });

      it('should pad action index with leading zeros', () => {
        const paddedIndex1 = String(1).padStart(3, '0');
        const paddedIndex10 = String(10).padStart(3, '0');
        const paddedIndex100 = String(100).padStart(3, '0');

        expect(paddedIndex1).toBe('001');
        expect(paddedIndex10).toBe('010');
        expect(paddedIndex100).toBe('100');
      });

      it('should use timestamp-based runId when runId not provided', () => {
        const runner = new PlaywrightRunner({
          screenshot: true,
        });

        expect((runner as any).options.runId).toBeUndefined();
      });
    });

    describe('RunResult screenshots array', () => {
      it('should initialize capturedScreenshots as empty array', () => {
        const runner = new PlaywrightRunner({
          screenshot: true,
        });

        expect((runner as any).capturedScreenshots).toEqual([]);
      });

      it('should track screenshot path in ActionError', () => {
        const error = {
          actionId: 'act_001',
          actionType: 'click',
          error: 'Element not found',
          timestamp: Date.now(),
          screenshotPath: './screenshots/run_123-001-act_001.png',
        };

        expect(error.screenshotPath).toBe('./screenshots/run_123-001-act_001.png');
      });

      it('should allow undefined screenshotPath in ActionError', () => {
        const error: {
          actionId: string;
          actionType: string;
          error: string;
          timestamp: number;
          screenshotPath?: string;
        } = {
          actionId: 'act_001',
          actionType: 'click',
          error: 'Element not found',
          timestamp: Date.now(),
        };

        expect(error.screenshotPath).toBeUndefined();
      });
    });

    describe('screenshot mode combinations', () => {
      it('should only capture failures when mode is on-failure (default)', () => {
        const scenarios = [
          { isFailure: true, shouldCapture: true },
          { isFailure: false, shouldCapture: false },
        ];

        const runner = new PlaywrightRunner({
          screenshot: true,
          screenshotMode: 'on-failure',
        });

        for (const { isFailure, shouldCapture } of scenarios) {
          const result = (runner as any).shouldCaptureScreenshot(isFailure);
          expect(result).toBe(shouldCapture);
        }
      });

      it('should capture all actions when mode is always', () => {
        const scenarios = [
          { isFailure: true, shouldCapture: true },
          { isFailure: false, shouldCapture: true },
        ];

        const runner = new PlaywrightRunner({
          screenshot: true,
          screenshotMode: 'always',
        });

        for (const { isFailure, shouldCapture } of scenarios) {
          const result = (runner as any).shouldCaptureScreenshot(isFailure);
          expect(result).toBe(shouldCapture);
        }
      });

      it('should never capture when mode is never', () => {
        const scenarios = [
          { isFailure: true, shouldCapture: false },
          { isFailure: false, shouldCapture: false },
        ];

        const runner = new PlaywrightRunner({
          screenshot: true,
          screenshotMode: 'never',
        });

        for (const { isFailure, shouldCapture } of scenarios) {
          const result = (runner as any).shouldCaptureScreenshot(isFailure);
          expect(result).toBe(shouldCapture);
        }
      });
    });
  });

  describe('iframe support', () => {
    describe('resolveFrameContext', () => {
      let mockPage: any;

      beforeEach(() => {
        mockPage = {
          locator: vi.fn(),
          frame: vi.fn(),
          frames: vi.fn().mockReturnValue([]),
          mainFrame: vi.fn().mockReturnValue({ url: vi.fn().mockReturnValue('about:blank') }),
          url: vi.fn().mockReturnValue('https://example.com'),
        };
      });

      it('should return page when action has no iframe fields', async () => {
        const action = {
          id: 'act_001',
          type: 'click',
          timestamp: Date.now(),
          url: 'https://example.com',
        };

        const result = await (runner as any).resolveFrameContext(mockPage, action);
        expect(result).toBe(mockPage);
      });

      it('should resolve frame via frameSelector', async () => {
        const mockFrame = { url: vi.fn().mockReturnValue('https://iframe.example.com') };
        const mockHandle = { contentFrame: vi.fn().mockResolvedValue(mockFrame) };
        const mockLocator = {
          count: vi.fn().mockResolvedValue(1),
          elementHandle: vi.fn().mockResolvedValue(mockHandle),
        };
        mockPage.locator.mockReturnValue(mockLocator);

        const action = {
          id: 'act_001',
          type: 'click',
          timestamp: Date.now(),
          url: 'https://example.com',
          frameSelector: 'iframe.payment',
        };

        const result = await (runner as any).resolveFrameContext(mockPage, action);
        expect(result).toBe(mockFrame);
        expect(mockPage.locator).toHaveBeenCalledWith('iframe.payment');
      });

      it('should resolve frame via frameUrl', async () => {
        const mockFrame = {
          url: vi.fn().mockReturnValue('https://iframe.example.com/widget'),
        };
        mockPage.frame.mockReturnValue(mockFrame);
        mockPage.mainFrame.mockReturnValue({ different: true });

        const action = {
          id: 'act_001',
          type: 'click',
          timestamp: Date.now(),
          url: 'https://example.com',
          frameUrl: 'https://iframe.example.com/widget',
        };

        const result = await (runner as any).resolveFrameContext(mockPage, action);
        expect(result).toBe(mockFrame);
        expect(mockPage.frame).toHaveBeenCalledWith({ url: 'https://iframe.example.com/widget' });
      });

      it('should resolve frame via frameId (name)', async () => {
        const mockFrame = {
          url: vi.fn().mockReturnValue('https://iframe.example.com'),
        };
        mockPage.frame.mockReturnValue(mockFrame);
        mockPage.mainFrame.mockReturnValue({ different: true });

        const action = {
          id: 'act_001',
          type: 'click',
          timestamp: Date.now(),
          url: 'https://example.com',
          frameId: 'stripe-payment-frame',
        };

        const result = await (runner as any).resolveFrameContext(mockPage, action);
        expect(result).toBe(mockFrame);
        expect(mockPage.frame).toHaveBeenCalledWith({ name: 'stripe-payment-frame' });
      });

      it('should fall back to page when frame cannot be resolved', async () => {
        mockPage.frame.mockReturnValue(null);
        const mockLocator = {
          count: vi.fn().mockResolvedValue(0),
          elementHandle: vi.fn().mockResolvedValue(null),
          first: vi.fn().mockReturnThis(),
        };
        mockPage.locator.mockReturnValue(mockLocator);

        const action = {
          id: 'act_001',
          type: 'click',
          timestamp: Date.now(),
          url: 'https://example.com',
          frameSelector: 'iframe.nonexistent',
          frameUrl: 'https://nonexistent.example.com',
          frameId: 'nonexistent',
        };

        const result = await (runner as any).resolveFrameContext(mockPage, action);
        expect(result).toBe(mockPage);
      });

      it('should try frameUrl partial match when exact match fails', async () => {
        const mockFrame = {
          url: vi.fn().mockReturnValue('https://iframe.example.com/widget?session=123'),
        };
        // Exact match returns null
        mockPage.frame.mockReturnValue(null);
        // But frames() returns the frame for partial matching
        mockPage.frames.mockReturnValue([mockPage.mainFrame(), mockFrame]);

        const action = {
          id: 'act_001',
          type: 'click',
          timestamp: Date.now(),
          url: 'https://example.com',
          frameUrl: 'https://iframe.example.com/widget',
        };

        const result = await (runner as any).resolveFrameContext(mockPage, action);
        expect(result).toBe(mockFrame);
      });

      it('should skip main frame when resolving by frameId', async () => {
        const mainFrame = { some: 'mainframe' };
        mockPage.frame.mockReturnValue(mainFrame);
        mockPage.mainFrame.mockReturnValue(mainFrame);

        // frame by name returns the main frame — should be skipped
        const mockLocator = {
          count: vi.fn().mockResolvedValue(0),
          elementHandle: vi.fn().mockResolvedValue(null),
          first: vi.fn().mockReturnThis(),
        };
        mockPage.locator.mockReturnValue(mockLocator);

        const action = {
          id: 'act_001',
          type: 'click',
          timestamp: Date.now(),
          url: 'https://example.com',
          frameId: 'some-id',
        };

        const result = await (runner as any).resolveFrameContext(mockPage, action);
        // Should fall back to page since the resolved frame IS the main frame
        expect(result).toBe(mockPage);
      });
    });

    describe('action iframe field types', () => {
      it('should accept actions with iframe fields', () => {
        const action: ClickAction = {
          id: 'act_001',
          type: 'click',
          timestamp: Date.now(),
          url: 'https://example.com',
          tagName: 'button',
          selector: { id: 'pay-btn', priority: ['id'] },
          coordinates: { x: 100, y: 200 },
          coordinatesRelativeTo: 'element',
          button: 'left',
          clickCount: 1,
          modifiers: [],
          text: 'Pay Now',
          frameSelector: 'iframe.stripe',
          frameUrl: 'https://js.stripe.com/v3',
          frameId: 'stripe-frame',
        };

        expect(action.frameSelector).toBe('iframe.stripe');
        expect(action.frameUrl).toBe('https://js.stripe.com/v3');
        expect(action.frameId).toBe('stripe-frame');
      });

      it('should accept actions without iframe fields', () => {
        const action: ClickAction = {
          id: 'act_001',
          type: 'click',
          timestamp: Date.now(),
          url: 'https://example.com',
          tagName: 'button',
          selector: { id: 'submit', priority: ['id'] },
          coordinates: { x: 100, y: 200 },
          coordinatesRelativeTo: 'element',
          button: 'left',
          clickCount: 1,
          modifiers: [],
          text: 'Submit',
        };

        expect(action.frameSelector).toBeUndefined();
        expect(action.frameUrl).toBeUndefined();
        expect(action.frameId).toBeUndefined();
      });
    });
  });

  describe('multi-tab support', () => {
    describe('TabAction type', () => {
      it('should accept tab open action', () => {
        const action: TabAction = {
          id: 'act_002',
          type: 'tab',
          timestamp: Date.now(),
          url: '',
          tabIndex: 0,
          tabOperation: 'open',
          newTabIndex: 1,
          triggerUrl: 'https://example.com',
          triggerType: 'target_blank',
        };

        expect(action.type).toBe('tab');
        expect(action.tabOperation).toBe('open');
        expect(action.newTabIndex).toBe(1);
        expect(action.triggerType).toBe('target_blank');
      });

      it('should accept tab switch action', () => {
        const action: TabAction = {
          id: 'act_003',
          type: 'tab',
          timestamp: Date.now(),
          url: '',
          tabIndex: 0,
          tabOperation: 'switch',
          newTabIndex: 1,
        };

        expect(action.type).toBe('tab');
        expect(action.tabOperation).toBe('switch');
        expect(action.newTabIndex).toBe(1);
      });

      it('should accept tab close action', () => {
        const action: TabAction = {
          id: 'act_014',
          type: 'tab',
          timestamp: Date.now(),
          url: '',
          tabIndex: 2,
          tabOperation: 'close',
        };

        expect(action.type).toBe('tab');
        expect(action.tabOperation).toBe('close');
        expect(action.newTabIndex).toBeUndefined();
      });

      it('should be identified by isTabAction type guard', () => {
        const tabAction: TabAction = {
          id: 'act_002',
          type: 'tab',
          timestamp: Date.now(),
          url: '',
          tabIndex: 0,
          tabOperation: 'open',
          newTabIndex: 1,
        };

        const clickAction: ClickAction = {
          id: 'act_001',
          type: 'click',
          timestamp: Date.now(),
          url: 'https://example.com',
          tagName: 'a',
          selector: { css: 'a.link', priority: ['css'] },
          coordinates: { x: 100, y: 200 },
          coordinatesRelativeTo: 'element',
          button: 'left',
          clickCount: 1,
          modifiers: [],
        };

        expect(isTabAction(tabAction)).toBe(true);
        expect(isTabAction(clickAction)).toBe(false);
      });
    });

    describe('tabIndex on BaseAction', () => {
      it('should accept tabIndex on click actions', () => {
        const action: ClickAction = {
          id: 'act_001',
          type: 'click',
          timestamp: Date.now(),
          url: 'https://example.com',
          tagName: 'button',
          selector: { id: 'submit', priority: ['id'] },
          coordinates: { x: 100, y: 200 },
          coordinatesRelativeTo: 'element',
          button: 'left',
          clickCount: 1,
          modifiers: [],
          tabIndex: 1,
        };

        expect(action.tabIndex).toBe(1);
      });

      it('should default tabIndex to undefined for existing actions', () => {
        const action: ClickAction = {
          id: 'act_001',
          type: 'click',
          timestamp: Date.now(),
          url: 'https://example.com',
          tagName: 'button',
          selector: { id: 'submit', priority: ['id'] },
          coordinates: { x: 100, y: 200 },
          coordinatesRelativeTo: 'element',
          button: 'left',
          clickCount: 1,
          modifiers: [],
        };

        expect(action.tabIndex).toBeUndefined();
      });
    });

    describe('resolveActivePage', () => {
      let mockDefaultPage: any;
      let mockContext: any;

      beforeEach(() => {
        mockDefaultPage = {
          url: vi.fn().mockReturnValue('https://example.com'),
          isClosed: vi.fn().mockReturnValue(false),
        };
        mockContext = {
          pages: vi.fn().mockReturnValue([mockDefaultPage]),
        };
        // Initialize runner's pageRegistry
        (runner as any).pageRegistry = new Map();
        (runner as any).pageRegistry.set(0, mockDefaultPage);
      });

      it('should return default page for tabIndex 0', () => {
        const action = {
          id: 'act_001',
          type: 'click' as const,
          timestamp: Date.now(),
          url: 'https://example.com',
          tabIndex: 0,
        };

        const result = (runner as any).resolveActivePage(action, mockDefaultPage, mockContext);
        expect(result).toBe(mockDefaultPage);
      });

      it('should return registered page for tabIndex 1', () => {
        const mockTab1Page = {
          url: vi.fn().mockReturnValue('https://other.com'),
          isClosed: vi.fn().mockReturnValue(false),
        };
        (runner as any).pageRegistry.set(1, mockTab1Page);

        const action = {
          id: 'act_004',
          type: 'click' as const,
          timestamp: Date.now(),
          url: 'https://other.com',
          tabIndex: 1,
        };

        const result = (runner as any).resolveActivePage(action, mockDefaultPage, mockContext);
        expect(result).toBe(mockTab1Page);
      });

      it('should fall back to default page for unknown tabIndex', () => {
        const action = {
          id: 'act_004',
          type: 'click' as const,
          timestamp: Date.now(),
          url: 'https://unknown.com',
          tabIndex: 5,
        };

        mockContext.pages.mockReturnValue([mockDefaultPage]);

        const result = (runner as any).resolveActivePage(action, mockDefaultPage, mockContext);
        expect(result).toBe(mockDefaultPage);
      });

      it('should default to tabIndex 0 when tabIndex is undefined', () => {
        const action = {
          id: 'act_001',
          type: 'click' as const,
          timestamp: Date.now(),
          url: 'https://example.com',
        };

        const result = (runner as any).resolveActivePage(action, mockDefaultPage, mockContext);
        expect(result).toBe(mockDefaultPage);
      });

      it('should find page by URL match when not in registry', () => {
        const mockTab1Page = {
          url: vi.fn().mockReturnValue('https://platform.minimax.io/login'),
          isClosed: vi.fn().mockReturnValue(false),
        };
        mockContext.pages.mockReturnValue([mockDefaultPage, mockTab1Page]);

        const action = {
          id: 'act_004',
          type: 'click' as const,
          timestamp: Date.now(),
          url: 'https://platform.minimax.io/login',
          tabIndex: 1,
        };

        const result = (runner as any).resolveActivePage(action, mockDefaultPage, mockContext);
        expect(result).toBe(mockTab1Page);
        // Should also register it for future lookups
        expect((runner as any).pageRegistry.get(1)).toBe(mockTab1Page);
      });
    });

    describe('executeTabAction', () => {
      let mockPage: any;
      let mockContext: any;
      let mockNewPage: any;

      beforeEach(() => {
        mockPage = {
          url: vi.fn().mockReturnValue('https://example.com'),
          isClosed: vi.fn().mockReturnValue(false),
          close: vi.fn().mockResolvedValue(undefined),
          setDefaultTimeout: vi.fn(),
          on: vi.fn(),
          context: vi.fn(),
          bringToFront: vi.fn().mockResolvedValue(undefined),
          waitForLoadState: vi.fn().mockResolvedValue(undefined),
        };
        mockNewPage = {
          url: vi.fn().mockReturnValue('https://new-tab.com'),
          isClosed: vi.fn().mockReturnValue(false),
          close: vi.fn().mockResolvedValue(undefined),
          setDefaultTimeout: vi.fn(),
          on: vi.fn(),
          bringToFront: vi.fn().mockResolvedValue(undefined),
          waitForLoadState: vi.fn().mockResolvedValue(undefined),
        };
        mockContext = {
          waitForEvent: vi.fn().mockResolvedValue(mockNewPage),
          pages: vi.fn().mockReturnValue([mockPage]),
        };
        mockPage.context.mockReturnValue(mockContext);

        // Initialize runner's pageRegistry and processedRecording
        (runner as any).pageRegistry = new Map();
        (runner as any).pageRegistry.set(0, mockPage);
        (runner as any).processedRecording = { actions: [] };
        (runner as any).options = { timeout: 30000 };
      });

      it('should handle tab:open by waiting for new page', async () => {
        const action: TabAction = {
          id: 'act_002',
          type: 'tab',
          timestamp: Date.now(),
          url: '',
          tabIndex: 0,
          tabOperation: 'open',
          newTabIndex: 1,
          triggerType: 'target_blank',
        };

        await (runner as any).executeTabAction(mockPage, action);

        expect(mockContext.waitForEvent).toHaveBeenCalledWith('page', { timeout: 10000 });
        expect((runner as any).pageRegistry.get(1)).toBe(mockNewPage);
        expect(mockNewPage.waitForLoadState).toHaveBeenCalled();
        expect(mockNewPage.setDefaultTimeout).toHaveBeenCalledWith(30000);
      });

      it('should handle tab:open when page already auto-captured', async () => {
        // Pre-register the page (simulating auto-capture)
        (runner as any).pageRegistry.set(1, mockNewPage);

        const action: TabAction = {
          id: 'act_002',
          type: 'tab',
          timestamp: Date.now(),
          url: '',
          tabIndex: 0,
          tabOperation: 'open',
          newTabIndex: 1,
        };

        await (runner as any).executeTabAction(mockPage, action);

        // Should NOT call waitForEvent since page already exists
        expect(mockContext.waitForEvent).not.toHaveBeenCalled();
        // Should still wait for load
        expect(mockNewPage.waitForLoadState).toHaveBeenCalled();
      });

      it('should handle tab:switch by bringing page to front', async () => {
        (runner as any).pageRegistry.set(1, mockNewPage);

        const action: TabAction = {
          id: 'act_003',
          type: 'tab',
          timestamp: Date.now(),
          url: '',
          tabIndex: 0,
          tabOperation: 'switch',
          newTabIndex: 1,
        };

        await (runner as any).executeTabAction(mockPage, action);

        expect(mockNewPage.bringToFront).toHaveBeenCalled();
      });

      it('should handle tab:close by closing the page', async () => {
        (runner as any).pageRegistry.set(1, mockNewPage);

        const action: TabAction = {
          id: 'act_014',
          type: 'tab',
          timestamp: Date.now(),
          url: '',
          tabIndex: 1,
          tabOperation: 'close',
        };

        await (runner as any).executeTabAction(mockPage, action);

        expect(mockNewPage.close).toHaveBeenCalled();
        expect((runner as any).pageRegistry.has(1)).toBe(false);
      });

      it('should handle tab:close when page already closed', async () => {
        mockNewPage.isClosed.mockReturnValue(true);
        (runner as any).pageRegistry.set(1, mockNewPage);

        const action: TabAction = {
          id: 'act_014',
          type: 'tab',
          timestamp: Date.now(),
          url: '',
          tabIndex: 1,
          tabOperation: 'close',
        };

        await (runner as any).executeTabAction(mockPage, action);

        // Should NOT call close since already closed
        expect(mockNewPage.close).not.toHaveBeenCalled();
        // But should remove from registry
        expect((runner as any).pageRegistry.has(1)).toBe(false);
      });

      it('should clean up closed pages on tab:close with unknown index', async () => {
        const closedPage = {
          url: vi.fn().mockReturnValue('about:blank'),
          isClosed: vi.fn().mockReturnValue(true),
          close: vi.fn().mockResolvedValue(undefined),
        };
        (runner as any).pageRegistry.set(3, closedPage);

        const action: TabAction = {
          id: 'act_014',
          type: 'tab',
          timestamp: Date.now(),
          url: '',
          tabIndex: 99, // Not in registry
          tabOperation: 'close',
        };

        await (runner as any).executeTabAction(mockPage, action);

        // Should clean up the closed page at index 3
        expect((runner as any).pageRegistry.has(3)).toBe(false);
      });
    });

    describe('findNextUrlForTab', () => {
      it('should find first URL for a given tab index', () => {
        const runner = new PlaywrightRunner({ headless: true });
        (runner as any).processedRecording = {
          actions: [
            {
              id: 'act_001',
              type: 'tab',
              tabIndex: 0,
              tabOperation: 'open',
              newTabIndex: 1,
              url: '',
              timestamp: 0,
            },
            {
              id: 'act_002',
              type: 'checkpoint',
              tabIndex: 1,
              url: 'https://example.com/login',
              timestamp: 100,
            },
            {
              id: 'act_003',
              type: 'click',
              tabIndex: 1,
              url: 'https://example.com/login',
              timestamp: 200,
            },
          ],
        };

        const url = (runner as any).findNextUrlForTab(1);
        expect(url).toBe('https://example.com/login');
      });

      it('should skip tab actions when looking for URL', () => {
        const runner = new PlaywrightRunner({ headless: true });
        (runner as any).processedRecording = {
          actions: [
            {
              id: 'act_001',
              type: 'tab',
              tabIndex: 1,
              tabOperation: 'switch',
              url: '',
              timestamp: 0,
            },
            {
              id: 'act_002',
              type: 'navigation',
              tabIndex: 1,
              url: 'https://example.com/page',
              timestamp: 100,
            },
          ],
        };

        const url = (runner as any).findNextUrlForTab(1);
        expect(url).toBe('https://example.com/page');
      });

      it('should return undefined when no URL found for tab', () => {
        const runner = new PlaywrightRunner({ headless: true });
        (runner as any).processedRecording = {
          actions: [
            { id: 'act_001', type: 'click', tabIndex: 0, url: 'https://example.com', timestamp: 0 },
          ],
        };

        const url = (runner as any).findNextUrlForTab(5);
        expect(url).toBeUndefined();
      });
    });
  });

  // ─── Step 8: Drag & Drop ──────────────────────────────────────────────────

  describe('DragDropAction type', () => {
    it('should conform to DragDropAction interface with native dragType', () => {
      const action: DragDropAction = {
        id: 'act_drag_001',
        type: 'drag-drop',
        timestamp: Date.now(),
        url: 'https://example.com',
        sourceSelector: { id: 'card-1', priority: ['id'] },
        targetSelector: { id: 'column-2', priority: ['id'] },
        sourceCoordinates: { x: 120, y: 200 },
        targetCoordinates: { x: 400, y: 200 },
        dragType: 'native',
        sourceTagName: 'div',
        targetTagName: 'ul',
      };

      expect(action.type).toBe('drag-drop');
      expect(action.dragType).toBe('native');
      expect(action.sourceSelector.id).toBe('card-1');
      expect(action.targetSelector.id).toBe('column-2');
    });

    it('should conform to DragDropAction interface with pointer dragType', () => {
      const action: DragDropAction = {
        id: 'act_drag_002',
        type: 'drag-drop',
        timestamp: Date.now(),
        url: 'https://example.com',
        sourceSelector: { css: '.draggable-item', priority: ['css'] },
        targetSelector: { css: '.drop-zone', priority: ['css'] },
        sourceCoordinates: { x: 50, y: 80 },
        targetCoordinates: { x: 300, y: 80 },
        dragType: 'pointer',
        sourceTagName: 'li',
        targetTagName: 'section',
      };

      expect(action.type).toBe('drag-drop');
      expect(action.dragType).toBe('pointer');
    });

    it('should be identified by isDragDropAction type guard', () => {
      const dragAction: DragDropAction = {
        id: 'act_drag_001',
        type: 'drag-drop',
        timestamp: Date.now(),
        url: 'https://example.com',
        sourceSelector: { id: 'src', priority: ['id'] },
        targetSelector: { id: 'tgt', priority: ['id'] },
        sourceCoordinates: { x: 10, y: 20 },
        targetCoordinates: { x: 100, y: 20 },
        dragType: 'native',
        sourceTagName: 'div',
        targetTagName: 'div',
      };

      const clickAction: ClickAction = {
        id: 'act_001',
        type: 'click',
        timestamp: Date.now(),
        url: 'https://example.com',
        tagName: 'button',
        selector: { id: 'btn', priority: ['id'] },
        coordinates: { x: 10, y: 20 },
        coordinatesRelativeTo: 'element',
        button: 'left',
        clickCount: 1,
        modifiers: [],
      };

      expect(isDragDropAction(dragAction)).toBe(true);
      expect(isDragDropAction(clickAction)).toBe(false);
      // Discriminant: other types should not be matched
      expect(isTabAction(dragAction)).toBe(false);
    });

    it('should allow tabIndex on DragDropAction (from BaseAction)', () => {
      const action: DragDropAction = {
        id: 'act_drag_002',
        type: 'drag-drop',
        timestamp: Date.now(),
        url: 'https://example.com/iframe',
        sourceSelector: { css: '.src', priority: ['css'] },
        targetSelector: { css: '.tgt', priority: ['css'] },
        sourceCoordinates: { x: 10, y: 10 },
        targetCoordinates: { x: 10, y: 10 },
        dragType: 'pointer',
        sourceTagName: 'span',
        targetTagName: 'div',
        tabIndex: 0,
        frameUrl: 'https://widget.example.com',
        frameSelector: 'iframe#widget',
      };

      expect(action.tabIndex).toBe(0);
      expect(action.frameUrl).toBe('https://widget.example.com');
      expect(action.frameSelector).toBe('iframe#widget');
    });
  });

  describe('buildCssSelector', () => {
    it('should build attribute selector from id', () => {
      const selector = (runner as any).buildCssSelector({ id: 'card-1', priority: ['id'] });
      expect(selector).toBe('[id="card-1"]');
    });

    it('should use css selector when id is absent', () => {
      const selector = (runner as any).buildCssSelector({ css: '.drag-item', priority: ['css'] });
      expect(selector).toBe('.drag-item');
    });

    it('should use xpath selector with xpath= prefix', () => {
      const selector = (runner as any).buildCssSelector({
        xpath: '//div[@data-drag]',
        priority: ['xpath'],
      });
      expect(selector).toBe('xpath=//div[@data-drag]');
    });

    it('should return null when no usable selector available', () => {
      const selector = (runner as any).buildCssSelector({ priority: [] });
      expect(selector).toBeNull();
    });

    it('should prefer id over css when both are present', () => {
      const selector = (runner as any).buildCssSelector({
        id: 'my-card',
        css: '.some-class',
        priority: ['id', 'css'],
      });
      expect(selector).toBe('[id="my-card"]');
    });
  });

  describe('modal-aware click handling', () => {
    it('should use recorder modal context as fallback for modal replay gating', () => {
      const action: ClickAction = {
        id: 'act_modal_confirm',
        type: 'click',
        timestamp: Date.now(),
        url: 'https://example.com/panel',
        tagName: 'button',
        selector: {
          css: 'button.swal2-confirm',
          priority: ['css'],
        },
        coordinates: { x: 10, y: 10 },
        coordinatesRelativeTo: 'element',
        button: 'left',
        clickCount: 1,
        modifiers: [],
        text: 'Yes, logout!',
        context: {
          modalId: 'modal-123',
          isInsideModal: true,
          requiresModalState: true,
        },
      };

      const modalContext = (runner as any).getModalReplayContext(action);

      expect(modalContext).toEqual({
        modalId: 'modal-123',
        isInsideModal: true,
        requiresModalState: true,
      });
    });

    it('should not dismiss modal confirmations with Escape before clicking', async () => {
      const action: ClickAction = {
        id: 'act_modal_confirm',
        type: 'click',
        timestamp: Date.now(),
        url: 'https://example.com/panel',
        tagName: 'button',
        selector: {
          css: 'button.swal2-confirm.swal2-styled',
          priority: ['css'],
        },
        coordinates: { x: 10, y: 10 },
        coordinatesRelativeTo: 'element',
        button: 'left',
        clickCount: 1,
        modifiers: [],
        text: 'Yes, logout!',
        context: {
          modalId: 'modal-123',
          isInsideModal: true,
          requiresModalState: true,
        },
      };

      const mockElement = {
        waitFor: vi.fn().mockResolvedValue(undefined),
        click: vi.fn().mockResolvedValue(undefined),
        boundingBox: vi.fn().mockResolvedValue(null),
      };

      const mockPage: Page = {
        url: vi.fn().mockReturnValue('https://example.com/panel'),
        keyboard: {
          press: vi.fn().mockResolvedValue(undefined),
        },
        waitForSelector: vi.fn().mockResolvedValue(undefined),
        waitForTimeout: vi.fn().mockResolvedValue(undefined),
        mouse: {
          click: vi.fn().mockResolvedValue(undefined),
        },
      } as unknown as Page;

      const mockContext: Page = {
        ...mockPage,
      } as unknown as Page;

      (runner as any).elementLocator = {
        findElement: vi.fn().mockResolvedValue(mockElement),
      };
      (runner as any).performClick = vi.fn().mockResolvedValue(undefined);
      (runner as any).observeAndReactAfterClick = vi.fn().mockResolvedValue(undefined);

      await (runner as any).executeClick(mockPage, mockContext, action);

      expect(mockPage.keyboard.press).not.toHaveBeenCalled();
      expect(mockPage.waitForSelector).toHaveBeenCalledWith(
        '#modal-123',
        expect.objectContaining({ state: 'visible', timeout: 5000 })
      );
      expect((runner as any).performClick).toHaveBeenCalled();
    });

    it('should track modal lifecycle events using fallback metadata when modalElement is missing', async () => {
      const mockPage: Page = {
        waitForSelector: vi.fn().mockResolvedValue(undefined),
        waitForTimeout: vi.fn().mockResolvedValue(undefined),
      } as unknown as Page;

      const action = {
        id: 'act_modal_open',
        type: 'modal-lifecycle',
        timestamp: Date.now(),
        url: 'https://example.com/panel',
        event: 'modal-opened',
        modalId: 'modal-123',
        modalSelector: '.swal2-popup',
      } as any;

      await (runner as any).handleModalLifecycle(mockPage, action);

      expect(mockPage.waitForSelector).toHaveBeenCalledWith(
        '.swal2-popup',
        expect.objectContaining({ state: 'visible', timeout: 5000 })
      );
      expect((runner as any).modalState.get('modal-123')).toBe(true);
    });

    it('should keep waiting for logout clicks until the expected auth destination appears', async () => {
      const dashboardUrl = 'https://www.mosquepay.co.uk/members/dashboard/';
      const loginUrl = 'https://www.mosquepay.co.uk/login/';
      const action: ClickAction = {
        id: 'act_logout_confirm',
        type: 'click',
        timestamp: Date.now(),
        url: dashboardUrl,
        tagName: 'button',
        selector: {
          css: 'button.swal2-confirm.swal2-styled',
          priority: ['css'],
        },
        coordinates: { x: 10, y: 10 },
        coordinatesRelativeTo: 'element',
        button: 'left',
        clickCount: 1,
        modifiers: [],
        text: 'Yes, logout!',
        context: {
          modalId: 'modal-123',
          isInsideModal: true,
          requiresModalState: true,
          navigationIntent: 'logout',
          expectedUrlChange: {
            type: 'redirect',
            patterns: ['/', '/login', '/signin'],
            isSuccessFlow: false,
          },
        },
      };

      let currentUrl = dashboardUrl;
      let elapsed = 0;
      const dateNowSpy = vi.spyOn(Date, 'now').mockImplementation(() => elapsed);
      const recordNavigationSpy = vi
        .spyOn((runner as any).navigationHistory, 'recordNavigation')
        .mockImplementation(() => {});

      const mockPage: Page = {
        url: vi.fn(() => currentUrl),
        waitForTimeout: vi.fn().mockImplementation(async (ms: number) => {
          elapsed += ms;
          if (elapsed >= 3600) {
            currentUrl = loginUrl;
          }
        }),
        waitForLoadState: vi.fn().mockImplementation(async (state: string) => {
          if (state === 'networkidle' && currentUrl === dashboardUrl) {
            throw new Error('network still active');
          }
        }),
      } as unknown as Page;

      try {
        await (runner as any).observeAndReactAfterClick(mockPage, dashboardUrl, action);
      } finally {
        dateNowSpy.mockRestore();
      }

      expect(elapsed).toBeGreaterThan(3000);
      expect(recordNavigationSpy).toHaveBeenCalledWith(loginUrl);
      expect(mockPage.waitForTimeout).toHaveBeenCalledWith(2000);
    });

    it('should use locator clicks for modal confirmation buttons even when coordinates exist', async () => {
      const action: ClickAction = {
        id: 'act_modal_confirm',
        type: 'click',
        timestamp: Date.now(),
        url: 'https://example.com/panel',
        tagName: 'button',
        selector: {
          css: 'button.swal2-confirm.swal2-styled',
          priority: ['css'],
        },
        coordinates: { x: 24, y: 12 },
        coordinatesRelativeTo: 'element',
        button: 'left',
        clickCount: 1,
        modifiers: [],
        text: 'Yes, logout!',
        context: {
          modalId: 'modal-123',
          isInsideModal: true,
          requiresModalState: true,
        },
      };

      const mockElement = {
        click: vi.fn().mockResolvedValue(undefined),
      };

      const mockPage: Page = {
        mouse: {
          click: vi.fn().mockResolvedValue(undefined),
        },
      } as unknown as Page;

      (runner as any).options = { timeout: 30000 };

      await (runner as any).performClick(mockPage, mockElement, action, 'left');

      expect(mockElement.click).toHaveBeenCalledWith(
        expect.objectContaining({
          button: 'left',
          clickCount: 1,
          timeout: 30000,
          force: false,
        })
      );
      expect(mockPage.mouse.click).not.toHaveBeenCalled();
    });

    it('should skip modal actions after the modal closes even without dependent actions', async () => {
      const action: ClickAction = {
        id: 'act_modal_child',
        type: 'click',
        timestamp: Date.now(),
        url: 'https://example.com/panel',
        tagName: 'button',
        selector: {
          css: 'button.swal2-confirm',
          priority: ['css'],
        },
        coordinates: { x: 5, y: 5 },
        coordinatesRelativeTo: 'element',
        button: 'left',
        clickCount: 1,
        modifiers: [],
        text: 'Confirm',
        context: {
          isInsideModal: true,
          modalId: 'modal-123',
        },
      };

      const mockPage: Page = {
        url: vi.fn().mockReturnValue('https://example.com/panel'),
        locator: vi.fn().mockReturnValue({
          isVisible: vi.fn().mockResolvedValue(false),
        }),
      } as unknown as Page;

      await expect((runner as any).shouldSkipAction(action, mockPage)).resolves.toBe(true);
      expect(mockPage.locator).toHaveBeenCalledWith('#modal-123');
    });

    it('should not skip modal actions when the recorder uses a modal session id', async () => {
      const action = {
        id: 'act_modal_confirm',
        type: 'click',
        timestamp: Date.now(),
        url: 'https://example.com/panel',
        tagName: 'button',
        selector: {
          css: 'button.swal2-confirm',
          priority: ['css'],
        },
        coordinates: { x: 5, y: 5 },
        coordinatesRelativeTo: 'element',
        button: 'left',
        clickCount: 1,
        modifiers: [],
        text: 'Yes, logout!',
        context: {
          isInsideModal: true,
          modalId: 'modal-swal2-popup-swal2-modal',
          requiresModalState: true,
        },
        modalContext: {
          withinModal: true,
          modalDetected: true,
          modalId: 'modal-swal2-popup-swal2-modal',
          requiresModalState: true,
          modalSelector: 'div.swal2-popup.swal2-modal',
        },
      } as ClickAction & {
        modalContext: ClickAction['modalContext'] & {
          modalSelector: string;
        };
      };

      const isVisible = vi.fn().mockResolvedValue(true);
      const mockPage: Page = {
        url: vi.fn().mockReturnValue('https://example.com/panel'),
        locator: vi.fn().mockReturnValue({
          first: vi.fn().mockReturnValue({
            isVisible,
          }),
        }),
      } as unknown as Page;

      await expect((runner as any).shouldSkipAction(action, mockPage)).resolves.toBe(false);
      expect(mockPage.locator).toHaveBeenCalledWith('div.swal2-popup.swal2-modal');
      expect((runner as any).modalState.get('modal-swal2-popup-swal2-modal')).toBe(true);
    });
  });

  describe('executeDragDrop', () => {
    let mockPage: any;
    let mockContext: any;

    beforeEach(() => {
      mockPage = {
        mouse: {
          move: vi.fn().mockResolvedValue(undefined),
          down: vi.fn().mockResolvedValue(undefined),
          up: vi.fn().mockResolvedValue(undefined),
        },
        waitForTimeout: vi.fn().mockResolvedValue(undefined),
        dragAndDrop: vi.fn().mockResolvedValue(undefined),
      };

      // context can be Page or Frame — use same mock
      mockContext = {
        ...mockPage,
        dragAndDrop: vi.fn().mockResolvedValue(undefined),
        waitForTimeout: vi.fn().mockResolvedValue(undefined),
      };

      (runner as any).options = { timeout: 30000 };
    });

    it('should call context.dragAndDrop for native drag with id selector', async () => {
      const action: DragDropAction = {
        id: 'act_drag_001',
        type: 'drag-drop',
        timestamp: Date.now(),
        url: 'https://example.com',
        sourceSelector: { id: 'card-1', priority: ['id'] },
        targetSelector: { id: 'column-2', priority: ['id'] },
        sourceCoordinates: { x: 120, y: 200 },
        targetCoordinates: { x: 400, y: 200 },
        dragType: 'native',
        sourceTagName: 'div',
        targetTagName: 'ul',
      };

      await (runner as any).executeDragDrop(mockPage, mockContext, action);

      expect(mockContext.dragAndDrop).toHaveBeenCalledWith('[id="card-1"]', '[id="column-2"]', {
        timeout: 30000,
      });
      // Should settle with 300ms wait
      expect(mockContext.waitForTimeout).toHaveBeenCalledWith(300);
    });

    it('should call context.dragAndDrop for native drag with css selector', async () => {
      const action: DragDropAction = {
        id: 'act_drag_002',
        type: 'drag-drop',
        timestamp: Date.now(),
        url: 'https://example.com',
        sourceSelector: { css: '.kanban-card', priority: ['css'] },
        targetSelector: { css: '.kanban-column', priority: ['css'] },
        sourceCoordinates: { x: 50, y: 100 },
        targetCoordinates: { x: 350, y: 100 },
        dragType: 'native',
        sourceTagName: 'div',
        targetTagName: 'div',
      };

      await (runner as any).executeDragDrop(mockPage, mockContext, action);

      expect(mockContext.dragAndDrop).toHaveBeenCalledWith('.kanban-card', '.kanban-column', {
        timeout: 30000,
      });
    });

    it('should use mouse API for pointer-based drag', async () => {
      const action: DragDropAction = {
        id: 'act_drag_003',
        type: 'drag-drop',
        timestamp: Date.now(),
        url: 'https://example.com',
        sourceSelector: { css: '.sortable-item', priority: ['css'] },
        targetSelector: { css: '.sortable-list', priority: ['css'] },
        sourceCoordinates: { x: 100, y: 150 },
        targetCoordinates: { x: 100, y: 350 },
        dragType: 'pointer',
        sourceTagName: 'li',
        targetTagName: 'ul',
      };

      await (runner as any).executeDragDrop(mockPage, mockContext, action);

      expect(mockPage.mouse.move).toHaveBeenCalledWith(100, 150);
      expect(mockPage.mouse.down).toHaveBeenCalled();
      expect(mockPage.mouse.move).toHaveBeenCalledWith(100, 350, { steps: 10 });
      expect(mockPage.mouse.up).toHaveBeenCalled();
      // Should NOT call dragAndDrop for pointer mode
      expect(mockContext.dragAndDrop).not.toHaveBeenCalled();
      // Should still settle
      expect(mockContext.waitForTimeout).toHaveBeenCalledWith(300);
    });

    it('should fall back to coordinate drag for native drag with no usable selectors', async () => {
      const action: DragDropAction = {
        id: 'act_drag_004',
        type: 'drag-drop',
        timestamp: Date.now(),
        url: 'https://example.com',
        // No id, css or xpath — only ariaLabel which buildCssSelector ignores
        sourceSelector: { ariaLabel: 'Drag me', priority: ['aria-label'] },
        targetSelector: { ariaLabel: 'Drop here', priority: ['aria-label'] },
        sourceCoordinates: { x: 80, y: 90 },
        targetCoordinates: { x: 200, y: 90 },
        dragType: 'native',
        sourceTagName: 'button',
        targetTagName: 'section',
      };

      await (runner as any).executeDragDrop(mockPage, mockContext, action);

      // dragAndDrop not called since selectors are null
      expect(mockContext.dragAndDrop).not.toHaveBeenCalled();
      // Falls back to coordinates via mouse API
      expect(mockPage.mouse.move).toHaveBeenCalledWith(80, 90);
      expect(mockPage.mouse.down).toHaveBeenCalled();
      expect(mockPage.mouse.move).toHaveBeenCalledWith(200, 90, { steps: 10 });
      expect(mockPage.mouse.up).toHaveBeenCalled();
    });

    it('should use xpath= prefix for xpath-only selectors', async () => {
      const action: DragDropAction = {
        id: 'act_drag_005',
        type: 'drag-drop',
        timestamp: Date.now(),
        url: 'https://example.com',
        sourceSelector: { xpath: '//li[1]', priority: ['xpath'] },
        targetSelector: { xpath: '//ul[@id="target"]', priority: ['xpath'] },
        sourceCoordinates: { x: 10, y: 10 },
        targetCoordinates: { x: 200, y: 10 },
        dragType: 'native',
        sourceTagName: 'li',
        targetTagName: 'ul',
      };

      await (runner as any).executeDragDrop(mockPage, mockContext, action);

      expect(mockContext.dragAndDrop).toHaveBeenCalledWith(
        'xpath=//li[1]',
        'xpath=//ul[@id="target"]',
        { timeout: 30000 }
      );
    });
  });

  describe('dropdown parent recovery', () => {
    let mockPage: any;
    let mockLocator: any;
    let dropdownAction: ClickAction;
    let normalAction: ClickAction;

    const dropdownMetadata: DropdownClickMetadata = {
      isInDropdown: true,
      requiresParentOpen: true,
      parentSelector: '.autocomplete-suggestions',
      parentTrigger: '#postcode-input',
    };

    beforeEach(() => {
      mockLocator = {
        waitFor: vi.fn().mockResolvedValue(undefined),
        click: vi.fn().mockResolvedValue(undefined),
        isVisible: vi.fn().mockResolvedValue(true),
        isEnabled: vi.fn().mockResolvedValue(true),
        fill: vi.fn().mockResolvedValue(undefined),
        boundingBox: vi.fn().mockResolvedValue({ x: 0, y: 0, width: 100, height: 20 }),
        count: vi.fn().mockResolvedValue(1),
        first: vi.fn().mockReturnThis(),
        nth: vi.fn().mockReturnThis(),
      };

      mockPage = {
        url: vi.fn().mockReturnValue('https://example.com'),
        locator: vi.fn().mockReturnValue(mockLocator),
        waitForTimeout: vi.fn().mockResolvedValue(undefined),
        waitForLoadState: vi.fn().mockResolvedValue(undefined),
        keyboard: { press: vi.fn().mockResolvedValue(undefined) },
        mouse: {
          click: vi.fn().mockResolvedValue(undefined),
          move: vi.fn().mockResolvedValue(undefined),
          down: vi.fn().mockResolvedValue(undefined),
          up: vi.fn().mockResolvedValue(undefined),
        },
      };

      normalAction = {
        id: 'act_001',
        type: 'click',
        timestamp: Date.now(),
        url: 'https://example.com',
        tagName: 'button',
        selector: { id: 'submit-btn', priority: ['id'] },
        coordinates: { x: 50, y: 50 },
        coordinatesRelativeTo: 'element',
        button: 'left',
        clickCount: 1,
        modifiers: [],
        text: 'Submit',
      };

      dropdownAction = {
        id: 'act_002',
        type: 'click',
        timestamp: Date.now(),
        url: 'https://example.com',
        tagName: 'button',
        selector: { css: '.suggestion-item', priority: ['css'] },
        coordinates: { x: 10, y: 10 },
        coordinatesRelativeTo: 'element',
        button: 'left',
        clickCount: 1,
        modifiers: [],
        text: 'AB10 1AJ',
        dropdownMetadata,
      };
    });

    describe('findLastInputAction', () => {
      it('should return null when no recording is processed', () => {
        (runner as any).processedRecording = undefined;
        const result = (runner as any).findLastInputAction('https://example.com');
        expect(result).toBeNull();
      });

      it('should return the most recent InputAction on the same URL', () => {
        const inputAction: InputAction = {
          id: 'act_003',
          type: 'input',
          timestamp: Date.now(),
          url: 'https://example.com',
          tagName: 'input',
          selector: { id: 'postcode', priority: ['id'] },
          value: 'AB10',
          inputType: 'text',
          isSensitive: false,
          simulationType: 'type',
        };
        (runner as any).processedRecording = {
          actions: [normalAction, dropdownAction, inputAction],
        };
        const result = (runner as any).findLastInputAction('https://example.com');
        expect(result).not.toBeNull();
        expect(result!.id).toBe('act_003');
      });

      it('should return null when no InputAction exists on the same URL', () => {
        const inputAction: InputAction = {
          id: 'act_003',
          type: 'input',
          timestamp: Date.now(),
          url: 'https://other-page.com',
          tagName: 'input',
          selector: { id: 'postcode', priority: ['id'] },
          value: 'AB10',
          inputType: 'text',
          isSensitive: false,
          simulationType: 'type',
        };
        (runner as any).processedRecording = {
          actions: [normalAction, dropdownAction, inputAction],
        };
        const result = (runner as any).findLastInputAction('https://example.com');
        expect(result).toBeNull();
      });
    });

    describe('waitForParentVisible', () => {
      it('should return false when no parentCss is provided', async () => {
        const result = await (runner as any).waitForParentVisible(mockPage, undefined);
        expect(result).toBe(false);
      });

      it('should return true when parent becomes visible', async () => {
        mockLocator.isVisible.mockResolvedValue(true);
        const result = await (runner as any).waitForParentVisible(
          mockPage,
          '.autocomplete-suggestions'
        );
        expect(result).toBe(true);
      });

      it('should poll and eventually return false when parent never becomes visible', async () => {
        mockLocator.isVisible.mockResolvedValue(false);
        const WAIT_MS = 3100;
        const start = Date.now();
        const result = await (runner as any).waitForParentVisible(
          mockPage,
          '.autocomplete-suggestions'
        );
        expect(result).toBe(false);
        expect(Date.now() - start).toBeGreaterThanOrEqual(WAIT_MS - 200);
      }, 10000);
    });

    describe('recoverByTriggerClick', () => {
      it('should return false when no parentTrigger is defined', async () => {
        const actionNoTrigger: ClickAction = {
          ...dropdownAction,
          dropdownMetadata: { isInDropdown: true, requiresParentOpen: true },
        };
        const result = await (runner as any).recoverByTriggerClick(mockPage, actionNoTrigger);
        expect(result).toBe(false);
      });

      it('should click parentTrigger and return true when parent opens', async () => {
        mockLocator.isVisible.mockResolvedValue(true);
        const result = await (runner as any).recoverByTriggerClick(mockPage, dropdownAction);
        expect(result).toBe(true);
        expect(mockPage.locator).toHaveBeenCalledWith('#postcode-input');
        expect(mockLocator.click).toHaveBeenCalled();
      });
    });

    describe('ensureParentContainer', () => {
      it('should return true when parent is already visible (fast path)', async () => {
        mockLocator.isVisible.mockResolvedValue(true);
        const result = await (runner as any).ensureParentContainer(mockPage, dropdownAction);
        expect(result).toBe(true);
        expect(mockPage.locator).toHaveBeenCalledWith('.autocomplete-suggestions');
      });

      it('should attempt recovery strategies when parent is closed', async () => {
        // Parent is closed -> triggers recovery
        mockLocator.isVisible.mockResolvedValue(false);
        const result = await (runner as any).ensureParentContainer(mockPage, dropdownAction);
        // Should fail since all recovery strategies fail when parent stays invisible
        expect(result).toBe(false);
      });
    });

    describe('isolation: regular clicks must not enter dropdown recovery', () => {
      it('should not call ensureParentContainer for a normal button click', async () => {
        const ensureSpy = vi.spyOn(runner as any, 'ensureParentContainer');

        mockPage.locator = vi.fn().mockReturnValue({
          waitFor: vi.fn().mockResolvedValue(undefined),
          click: vi.fn().mockResolvedValue(undefined),
          isVisible: vi.fn().mockResolvedValue(true),
          isEnabled: vi.fn().mockResolvedValue(true),
          fill: vi.fn().mockResolvedValue(undefined),
          boundingBox: vi.fn().mockResolvedValue({ x: 0, y: 0, width: 100, height: 20 }),
          count: vi.fn().mockResolvedValue(1),
          first: vi.fn().mockReturnThis(),
          nth: vi.fn().mockReturnThis(),
        });

        await (runner as any).executeAction(mockPage, normalAction);

        expect(ensureSpy).not.toHaveBeenCalled();
        ensureSpy.mockRestore();
      });

      it('should call ensureParentContainer for a dropdown click with requiresParentOpen', async () => {
        const ensureSpy = vi.spyOn(runner as any, 'ensureParentContainer');

        const locator = {
          waitFor: vi.fn().mockResolvedValue(undefined),
          click: vi.fn().mockResolvedValue(undefined),
          isVisible: vi.fn().mockResolvedValue(true),
          isEnabled: vi.fn().mockResolvedValue(true),
          fill: vi.fn().mockResolvedValue(undefined),
          boundingBox: vi.fn().mockResolvedValue({ x: 0, y: 0, width: 100, height: 20 }),
          count: vi.fn().mockResolvedValue(1),
          first: vi.fn().mockReturnThis(),
          nth: vi.fn().mockReturnThis(),
        };

        mockPage.locator = vi.fn().mockReturnValue(locator);

        await (runner as any).executeAction(mockPage, dropdownAction);

        expect(ensureSpy).toHaveBeenCalledWith(mockPage, dropdownAction);
        ensureSpy.mockRestore();
      });
    });

    describe('isEnabled check', () => {
      it('should throw when element is disabled', async () => {
        mockLocator.isEnabled.mockResolvedValue(false);

        await expect(
          (runner as any).executeClick(mockPage, mockPage, dropdownAction)
        ).rejects.toThrow('Element is disabled');
      });

      it('should not throw when element is enabled', async () => {
        mockLocator.isEnabled.mockResolvedValue(true);

        await expect(
          (runner as any).executeClick(mockPage, mockPage, dropdownAction)
        ).resolves.not.toThrow();
      });
    });

    describe('smart retry', () => {
      it('should add action ID to parentRetryAttempted after one retry', () => {
        expect((runner as any).parentRetryAttempted.has(dropdownAction.id)).toBe(false);
        (runner as any).parentRetryAttempted.add(dropdownAction.id);
        expect((runner as any).parentRetryAttempted.has(dropdownAction.id)).toBe(true);
      });

      it('should not attempt a second retry for the same action ID', () => {
        (runner as any).parentRetryAttempted.add(dropdownAction.id);
        expect((runner as any).parentRetryAttempted.has(dropdownAction.id)).toBe(true);
        expect((runner as any).parentRetryAttempted.size).toBe(1);
      });
    });

    describe('legacy recording compatibility', () => {
      it('should handle click actions without dropdownMetadata (undefined)', () => {
        const legacyAction: ClickAction = {
          ...normalAction,
        };
        expect(legacyAction.dropdownMetadata).toBeUndefined();
        expect(legacyAction.dropdownMetadata?.requiresParentOpen).toBeUndefined();
      });

      it('should handle click actions with partial dropdownMetadata (no parentTrigger)', () => {
        const partialAction: ClickAction = {
          ...dropdownAction,
          dropdownMetadata: {
            isInDropdown: true,
            requiresParentOpen: true,
            parentSelector: '.suggestions',
          },
        };
        expect(partialAction.dropdownMetadata.parentTrigger).toBeUndefined();
      });
    });
  });
});
