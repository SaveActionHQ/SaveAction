import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ConsoleReporter } from './ConsoleReporter.js';
import type {
  ClickAction,
  DialogAction,
  DragDropAction,
  FileUploadAction,
} from '../types/index.js';
import type { RunResult } from '../types/runner.js';

describe('ConsoleReporter', () => {
  let reporter: ConsoleReporter;
  let consoleLogSpy: any;
  let consoleErrorSpy: any;

  beforeEach(() => {
    reporter = new ConsoleReporter();
    consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleLogSpy.mockRestore();
    consoleErrorSpy.mockRestore();
  });

  const sampleClickAction: ClickAction = {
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

  const sampleDialogAction: DialogAction = {
    id: 'act_dialog',
    type: 'dialog',
    timestamp: Date.now(),
    url: 'https://example.com',
    dialogType: 'confirm',
    message: 'Are you sure?',
    response: 'accept',
  };

  const sampleFileUploadAction: FileUploadAction = {
    id: 'act_upload',
    type: 'file-upload',
    timestamp: Date.now(),
    url: 'https://example.com',
    tagName: 'input',
    selector: { id: 'file-input', priority: ['id'] },
    files: [
      { name: 'photo.jpg', type: 'image/jpeg', size: 12345, lastModified: Date.now() },
      { name: 'doc.pdf', type: 'application/pdf', size: 67890, lastModified: Date.now() },
    ],
    multiple: true,
  };

  describe('onStart', () => {
    it('should log test name and action count', () => {
      reporter.onStart({ testName: 'Test Recording', actionsTotal: 5 });

      expect(consoleLogSpy).toHaveBeenCalled();
      const logCalls = consoleLogSpy.mock.calls.map((call: any) => call.join(' '));
      const hasTestName = logCalls.some((log: string) => log.includes('Test Recording'));
      expect(hasTestName).toBe(true);
    });

    it('should handle plural actions correctly', () => {
      reporter.onStart({ testName: 'Test', actionsTotal: 1 });
      expect(consoleLogSpy).toHaveBeenCalled();
    });
  });

  describe('onActionStart', () => {
    it('should log action start message', () => {
      reporter.onActionStart(sampleClickAction, 1);

      expect(consoleLogSpy).toHaveBeenCalled();
      const logCalls = consoleLogSpy.mock.calls.map((call: any) => call.join(' '));
      const hasClick = logCalls.some((log: string) => log.toLowerCase().includes('click'));
      expect(hasClick).toBe(true);
    });

    it('should display action number', () => {
      reporter.onActionStart(sampleClickAction, 5);

      expect(consoleLogSpy).toHaveBeenCalled();
      const logCalls = consoleLogSpy.mock.calls.map((call: any) => call.join(' '));
      const hasNumber = logCalls.some((log: string) => log.includes('5'));
      expect(hasNumber).toBe(true);
    });

    describe('dialog action reporting', () => {
      it('should show dialog type and message in onActionStart', () => {
        reporter.onActionStart(sampleDialogAction, 3);

        const logCalls = consoleLogSpy.mock.calls.map((call: any) => call.join(' '));
        const hasDialogInfo = logCalls.some(
          (log: string) => log.includes('confirm') && log.includes('Are you sure?')
        );
        expect(hasDialogInfo).toBe(true);
      });

      it('should show dialog response in onActionSuccess', () => {
        reporter.onActionSuccess(sampleDialogAction, 3, 50);

        const logCalls = consoleLogSpy.mock.calls.map((call: any) => call.join(' '));
        const hasResponse = logCalls.some(
          (log: string) => log.includes('confirm') && log.includes('Accepted')
        );
        expect(hasResponse).toBe(true);
      });

      it('should show Dismissed for dismiss response', () => {
        const dismissAction: DialogAction = {
          ...sampleDialogAction,
          response: 'dismiss',
        };
        reporter.onActionSuccess(dismissAction, 3, 50);

        const logCalls = consoleLogSpy.mock.calls.map((call: any) => call.join(' '));
        const hasDismissed = logCalls.some((log: string) => log.includes('Dismissed'));
        expect(hasDismissed).toBe(true);
      });

      it('should show promptValue when present', () => {
        const promptAction: DialogAction = {
          ...sampleDialogAction,
          dialogType: 'prompt',
          message: 'Enter name:',
          promptValue: 'John',
        };
        reporter.onActionSuccess(promptAction, 4, 30);

        const logCalls = consoleLogSpy.mock.calls.map((call: any) => call.join(' '));
        const hasPromptValue = logCalls.some((log: string) => log.includes('John'));
        expect(hasPromptValue).toBe(true);
      });

      it('should truncate long dialog messages in onActionStart', () => {
        const longMsgAction: DialogAction = {
          ...sampleDialogAction,
          message: 'A'.repeat(100),
        };
        reporter.onActionStart(longMsgAction, 1);

        const logCalls = consoleLogSpy.mock.calls.map((call: any) => call.join(' '));
        const hasTruncated = logCalls.some((log: string) => log.includes('...'));
        expect(hasTruncated).toBe(true);
      });

      it('should handle alert dialog type', () => {
        const alertAction: DialogAction = {
          ...sampleDialogAction,
          dialogType: 'alert',
          message: 'Warning!',
        };
        reporter.onActionStart(alertAction, 1);

        const logCalls = consoleLogSpy.mock.calls.map((call: any) => call.join(' '));
        const hasAlert = logCalls.some((log: string) => log.includes('alert'));
        expect(hasAlert).toBe(true);
      });
    });

    describe('file-upload action reporting', () => {
      it('should show file count and names in onActionStart', () => {
        reporter.onActionStart(sampleFileUploadAction, 5);

        const logCalls = consoleLogSpy.mock.calls.map((call: any) => call.join(' '));
        const hasUploadInfo = logCalls.some(
          (log: string) => log.includes('2') && (log.includes('photo.jpg') || log.includes('file'))
        );
        expect(hasUploadInfo).toBe(true);
      });

      it('should show file-upload in onActionSuccess', () => {
        reporter.onActionSuccess(sampleFileUploadAction, 5, 200);

        const logCalls = consoleLogSpy.mock.calls.map((call: any) => call.join(' '));
        const hasSuccess = logCalls.some(
          (log: string) => log.includes('200ms') && (log.includes('file') || log.includes('upload'))
        );
        expect(hasSuccess).toBe(true);
      });

      it('should handle single file upload', () => {
        const singleFile: FileUploadAction = {
          ...sampleFileUploadAction,
          files: [
            { name: 'resume.pdf', type: 'application/pdf', size: 1024, lastModified: Date.now() },
          ],
          multiple: false,
        };
        reporter.onActionStart(singleFile, 1);

        const logCalls = consoleLogSpy.mock.calls.map((call: any) => call.join(' '));
        const hasFile = logCalls.some(
          (log: string) => log.includes('1') && (log.includes('resume.pdf') || log.includes('file'))
        );
        expect(hasFile).toBe(true);
      });
    });
  });

  describe('onActionSuccess', () => {
    it('should log success message with duration', () => {
      reporter.onActionSuccess(sampleClickAction, 1, 250);

      expect(consoleLogSpy).toHaveBeenCalled();
      const logCalls = consoleLogSpy.mock.calls.map((call: any) => call.join(' '));
      const hasSuccess = logCalls.some((log: string) => log.includes('250ms'));
      expect(hasSuccess).toBe(true);
    });

    it('should handle zero duration', () => {
      reporter.onActionSuccess(sampleClickAction, 1, 0);
      expect(consoleLogSpy).toHaveBeenCalled();
    });
  });

  describe('onActionError', () => {
    it('should log error message', () => {
      const error = new Error('Element not found');
      reporter.onActionError(sampleClickAction, 1, error);

      expect(consoleErrorSpy).toHaveBeenCalled();
      const logCalls = consoleErrorSpy.mock.calls.map((call: any) => call.join(' '));
      const hasError = logCalls.some(
        (log: string) => log.includes('Element not found') || log.toLowerCase().includes('failed')
      );
      expect(hasError).toBe(true);
    });

    it('should include action number in error', () => {
      const error = new Error('Test error');
      reporter.onActionError(sampleClickAction, 3, error);

      expect(consoleErrorSpy).toHaveBeenCalled();
      const logCalls = consoleErrorSpy.mock.calls.map((call: any) => call.join(' '));
      const hasNumber = logCalls.some((log: string) => log.includes('3'));
      expect(hasNumber).toBe(true);
    });
  });

  describe('onComplete', () => {
    it('should log success summary when all actions pass', () => {
      const result: RunResult = {
        status: 'success',
        duration: 5000,
        actionsTotal: 10,
        actionsExecuted: 10,
        actionsFailed: 0,
        errors: [],
      };

      reporter.onComplete(result);

      expect(consoleLogSpy).toHaveBeenCalled();
      const logCalls = consoleLogSpy.mock.calls.map((call: any) => call.join(' '));
      const hasSuccess = logCalls.some(
        (log: string) => log.toLowerCase().includes('success') || log.includes('✅')
      );
      expect(hasSuccess).toBe(true);
    });

    it('should log failure summary when actions fail', () => {
      const result: RunResult = {
        status: 'failed',
        duration: 5000,
        actionsTotal: 10,
        actionsExecuted: 10,
        actionsFailed: 2,
        errors: [
          {
            actionId: 'act_005',
            error: 'Element not found',
            actionType: 'click',
            timestamp: Date.now(),
          },
          {
            actionId: 'act_008',
            error: 'Timeout exceeded',
            actionType: 'input',
            timestamp: Date.now(),
          },
        ],
      };

      reporter.onComplete(result);

      expect(consoleLogSpy).toHaveBeenCalled();
      const logCalls = consoleLogSpy.mock.calls.map((call: any) => call.join(' '));
      const hasFailure = logCalls.some(
        (log: string) => log.toLowerCase().includes('fail') || log.includes('❌')
      );
      expect(hasFailure).toBe(true);
    });

    it('should handle partial status', () => {
      const result: RunResult = {
        status: 'partial',
        duration: 5000,
        actionsTotal: 10,
        actionsExecuted: 8,
        actionsFailed: 2,
        errors: [
          {
            actionId: 'act_005',
            error: 'Element not found',
            actionType: 'click',
            timestamp: Date.now(),
          },
        ],
      };

      reporter.onComplete(result);

      expect(consoleLogSpy).toHaveBeenCalled();
      const logCalls = consoleLogSpy.mock.calls.map((call: any) => call.join(' '));
      const hasPartial = logCalls.some(
        (log: string) => log.toLowerCase().includes('partial') || log.includes('⚠️')
      );
      expect(hasPartial).toBe(true);
    });

    it('should display execution duration', () => {
      const result: RunResult = {
        status: 'success',
        duration: 12345,
        actionsTotal: 5,
        actionsExecuted: 5,
        actionsFailed: 0,
        errors: [],
      };

      reporter.onComplete(result);

      expect(consoleLogSpy).toHaveBeenCalled();
      const logCalls = consoleLogSpy.mock.calls.map((call: any) => call.join(' '));
      const hasDuration = logCalls.some(
        (log: string) => log.includes('12.') // Should be formatted as 12.35s
      );
      expect(hasDuration).toBe(true);
    });

    it('should list all errors when present', () => {
      const result: RunResult = {
        status: 'failed',
        duration: 5000,
        actionsTotal: 10,
        actionsExecuted: 10,
        actionsFailed: 3,
        errors: [
          { actionId: 'act_001', error: 'Error 1', actionType: 'click', timestamp: Date.now() },
          { actionId: 'act_002', error: 'Error 2', actionType: 'input', timestamp: Date.now() },
          { actionId: 'act_003', error: 'Error 3', actionType: 'scroll', timestamp: Date.now() },
        ],
      };

      reporter.onComplete(result);

      expect(consoleLogSpy).toHaveBeenCalled();
      const logCalls = consoleLogSpy.mock.calls.map((call: any) => call.join(' '));
      const hasErrors = logCalls.some(
        (log: string) => log.includes('Error 1') && log.includes('act_001')
      );
      expect(hasErrors).toBe(true);
    });

    it('should show video path when present', () => {
      const result: RunResult = {
        status: 'success',
        duration: 5000,
        actionsTotal: 5,
        actionsExecuted: 5,
        actionsFailed: 0,
        errors: [],
        video: './videos/test-recording.webm',
      };

      reporter.onComplete(result);

      expect(consoleLogSpy).toHaveBeenCalled();
      const logCalls = consoleLogSpy.mock.calls.map((call: any) => call.join(' '));
      const hasVideo = logCalls.some(
        (log: string) => log.includes('test-recording.webm') || log.includes('🎥')
      );
      expect(hasVideo).toBe(true);
    });

    it('should show executed vs total actions', () => {
      const result: RunResult = {
        status: 'success',
        duration: 5000,
        actionsTotal: 15,
        actionsExecuted: 15,
        actionsFailed: 0,
        errors: [],
      };

      reporter.onComplete(result);

      expect(consoleLogSpy).toHaveBeenCalled();
      const logCalls = consoleLogSpy.mock.calls.map((call: any) => call.join(' '));
      const hasActionCount = logCalls.some((log: string) => log.includes('15'));
      expect(hasActionCount).toBe(true);
    });
  });

  describe('drag-drop action reporting', () => {
    const sampleNativeDragAction: DragDropAction = {
      id: 'act_drag',
      type: 'drag-drop',
      timestamp: Date.now(),
      url: 'https://example.com',
      sourceSelector: { id: 'card-1', priority: ['id'] },
      targetSelector: { id: 'column-2', priority: ['id'] },
      sourceCoordinates: { x: 100, y: 200 },
      targetCoordinates: { x: 400, y: 200 },
      dragType: 'native',
      sourceTagName: 'div',
      targetTagName: 'ul',
    };

    const samplePointerDragAction: DragDropAction = {
      ...sampleNativeDragAction,
      id: 'act_drag_ptr',
      dragType: 'pointer',
      sourceTagName: 'li',
      targetTagName: 'section',
    };

    it('should display native drag start with source and target tags', () => {
      reporter.onActionStart(sampleNativeDragAction, 3);

      const logCalls = consoleLogSpy.mock.calls.map((call: any) => call.join(' '));
      const hasDragInfo = logCalls.some(
        (log: string) =>
          log.includes('div') &&
          log.includes('ul') &&
          (log.includes('Native') || log.includes('drag'))
      );
      expect(hasDragInfo).toBe(true);
    });

    it('should display pointer drag start with source and target tags', () => {
      reporter.onActionStart(samplePointerDragAction, 4);

      const logCalls = consoleLogSpy.mock.calls.map((call: any) => call.join(' '));
      const hasDragInfo = logCalls.some(
        (log: string) =>
          log.includes('li') &&
          log.includes('section') &&
          (log.includes('Pointer') || log.includes('drag'))
      );
      expect(hasDragInfo).toBe(true);
    });

    it('should display native drag success with duration', () => {
      reporter.onActionSuccess(sampleNativeDragAction, 3, 150);

      const logCalls = consoleLogSpy.mock.calls.map((call: any) => call.join(' '));
      const hasSuccess = logCalls.some(
        (log: string) => log.includes('150ms') && (log.includes('native') || log.includes('drag'))
      );
      expect(hasSuccess).toBe(true);
    });

    it('should display pointer drag success with duration', () => {
      reporter.onActionSuccess(samplePointerDragAction, 4, 200);

      const logCalls = consoleLogSpy.mock.calls.map((call: any) => call.join(' '));
      const hasSuccess = logCalls.some(
        (log: string) => log.includes('200ms') && (log.includes('pointer') || log.includes('drag'))
      );
      expect(hasSuccess).toBe(true);
    });

    it('should include source tag in success message', () => {
      reporter.onActionSuccess(sampleNativeDragAction, 3, 100);

      const logCalls = consoleLogSpy.mock.calls.map((call: any) => call.join(' '));
      const hasTags = logCalls.some((log: string) => log.includes('div') && log.includes('ul'));
      expect(hasTags).toBe(true);
    });
  });

  describe('reporter interface', () => {
    it('should implement all required reporter methods', () => {
      expect(typeof reporter.onStart).toBe('function');
      expect(typeof reporter.onActionStart).toBe('function');
      expect(typeof reporter.onActionSuccess).toBe('function');
      expect(typeof reporter.onActionError).toBe('function');
      expect(typeof reporter.onComplete).toBe('function');
    });

    it('should not throw when called in sequence', () => {
      expect(() => {
        reporter.onStart({ testName: 'Test', actionsTotal: 1 });
        reporter.onActionStart(sampleClickAction, 1);
        reporter.onActionSuccess(sampleClickAction, 1, 100);
        reporter.onComplete({
          status: 'success',
          duration: 100,
          actionsTotal: 1,
          actionsExecuted: 1,
          actionsFailed: 0,
          errors: [],
        });
      }).not.toThrow();
    });

    it('should handle error flow without throwing', () => {
      expect(() => {
        reporter.onStart({ testName: 'Test', actionsTotal: 1 });
        reporter.onActionStart(sampleClickAction, 1);
        reporter.onActionError(sampleClickAction, 1, new Error('Test'));
        reporter.onComplete({
          status: 'failed',
          duration: 100,
          actionsTotal: 1,
          actionsExecuted: 1,
          actionsFailed: 1,
          errors: [
            { actionId: 'act_001', error: 'Test', actionType: 'click', timestamp: Date.now() },
          ],
        });
      }).not.toThrow();
    });
  });
});
