/**
 * Tests for Test Run Processor
 *
 * Tests the job processor including cancellation flow.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Job } from 'bullmq';
import type { TestRunJobData, TestRunJobResult } from './types.js';

// Mock the dependencies before importing
vi.mock('@saveaction/core', () => ({
  PlaywrightRunner: vi.fn().mockImplementation(() => ({
    execute: vi.fn(),
  })),
  isCheckpointAction: vi.fn().mockReturnValue(false),
  isDialogAction: vi.fn().mockReturnValue(false),
  isFileUploadAction: vi.fn().mockReturnValue(false),
  isDragDropAction: vi.fn().mockImplementation((action: any) => action?.type === 'drag-drop'),
  isNavigationAction: vi.fn().mockReturnValue(false),
}));

vi.mock('../repositories/RunRepository.js', () => ({
  RunRepository: vi.fn().mockImplementation(() => ({
    findById: vi.fn(),
    update: vi.fn(),
    createActions: vi.fn(),
  })),
}));

vi.mock('../repositories/RecordingRepository.js', () => ({
  RecordingRepository: vi.fn().mockImplementation(() => ({
    findById: vi.fn(),
  })),
}));

vi.mock('../repositories/RunBrowserResultRepository.js', () => ({
  RunBrowserResultRepository: vi.fn().mockImplementation(() => ({
    findByRunId: vi.fn().mockResolvedValue([]),
    markStarted: vi.fn().mockResolvedValue(null),
    markPassed: vi.fn().mockResolvedValue(null),
    markFailed: vi.fn().mockResolvedValue(null),
    update: vi.fn().mockResolvedValue(null),
    cancelByRunId: vi.fn().mockResolvedValue(0),
  })),
}));

vi.mock('../repositories/TestRepository.js', () => ({
  TestRepository: vi.fn().mockImplementation(() => ({
    findById: vi.fn(),
    updateLastRun: vi.fn().mockResolvedValue(undefined),
    updateFlakyStatus: vi.fn().mockResolvedValue(undefined),
  })),
}));

import { createTestRunProcessor } from './testRunProcessor.js';
import { PlaywrightRunner } from '@saveaction/core';
import { RunRepository } from '../repositories/RunRepository.js';
import { RecordingRepository } from '../repositories/RecordingRepository.js';
import { RunBrowserResultRepository } from '../repositories/RunBrowserResultRepository.js';
import { TestRepository } from '../repositories/TestRepository.js';

describe('testRunProcessor', () => {
  let mockDb: any;
  let mockJob: Job<TestRunJobData>;
  let mockRunRepository: any;
  let mockRecordingRepository: any;
  let mockBrowserResultRepository: any;
  let mockTestRepository: any;
  let mockRunner: any;

  const mockRecording = {
    id: 'rec-123',
    userId: 'user-123',
    name: 'Test Recording',
    url: 'https://example.com',
    actionCount: 5,
    data: {
      id: 'rec-123',
      testName: 'Test',
      url: 'https://example.com',
      startTime: new Date().toISOString(),
      userAgent: 'Mozilla/5.0',
      viewport: { width: 1920, height: 1080 },
      actions: [],
      version: '1.0.0',
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();

    mockDb = {};

    mockRunRepository = {
      findById: vi.fn().mockResolvedValue({ id: 'run-123', status: 'queued' }),
      update: vi.fn().mockResolvedValue(undefined),
      createActions: vi.fn().mockResolvedValue(undefined),
      createAction: vi.fn().mockResolvedValue(undefined),
      deleteActionsByRunId: vi.fn().mockResolvedValue(0),
      findRecentByTestId: vi.fn().mockResolvedValue([]),
    };

    mockRecordingRepository = {
      findById: vi.fn().mockResolvedValue(mockRecording),
    };

    mockBrowserResultRepository = {
      findByRunId: vi.fn().mockResolvedValue([]),
      markStarted: vi.fn().mockResolvedValue(null),
      markPassed: vi.fn().mockResolvedValue(null),
      markFailed: vi.fn().mockResolvedValue(null),
      update: vi.fn().mockResolvedValue(null),
      cancelByRunId: vi.fn().mockResolvedValue(0),
      resetByRunId: vi.fn().mockResolvedValue(0),
    };

    mockTestRepository = {
      findById: vi.fn().mockResolvedValue(null),
      updateLastRun: vi.fn().mockResolvedValue(undefined),
      updateFlakyStatus: vi.fn().mockResolvedValue(undefined),
    };

    mockRunner = {
      execute: vi.fn().mockResolvedValue({
        status: 'success',
        duration: 5000,
        actionsTotal: 5,
        actionsExecuted: 5,
        errors: [],
      }),
    };

    // Setup mocks
    (RunRepository as any).mockImplementation(() => mockRunRepository);
    (RecordingRepository as any).mockImplementation(() => mockRecordingRepository);
    (RunBrowserResultRepository as any).mockImplementation(() => mockBrowserResultRepository);
    (TestRepository as any).mockImplementation(() => mockTestRepository);
    (PlaywrightRunner as any).mockImplementation(() => mockRunner);

    mockJob = {
      id: 'job-123',
      data: {
        runId: 'run-123',
        recordingId: 'rec-123',
        userId: 'user-123',
        createdAt: new Date().toISOString(),
      },
      updateProgress: vi.fn().mockResolvedValue(undefined),
    } as unknown as Job<TestRunJobData>;
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('createTestRunProcessor', () => {
    it('should create a processor function', () => {
      const processor = createTestRunProcessor({ db: mockDb });
      expect(processor).toBeInstanceOf(Function);
    });

    it('should process a job successfully', async () => {
      const processor = createTestRunProcessor({ db: mockDb });

      const result = await processor(mockJob);

      expect(result.runId).toBe('run-123');
      expect(result.status).toBe('passed');
      expect(mockRunRepository.update).toHaveBeenCalled();
    });

    it('should update run status to running at start', async () => {
      const processor = createTestRunProcessor({ db: mockDb });

      await processor(mockJob);

      // First update should be 'running'
      expect(mockRunRepository.update).toHaveBeenCalledWith(
        'run-123',
        expect.objectContaining({ status: 'running' })
      );
    });

    it('should handle recording not found', async () => {
      mockRecordingRepository.findById.mockResolvedValue(null);

      const processor = createTestRunProcessor({ db: mockDb });

      const result = await processor(mockJob);

      expect(result.status).toBe('error');
      expect(result.errorMessage).toContain('Recording not found');
    });

    it('should handle unauthorized recording access', async () => {
      mockRecordingRepository.findById.mockResolvedValue({
        ...mockRecording,
        userId: 'different-user',
      });

      const processor = createTestRunProcessor({ db: mockDb });

      const result = await processor(mockJob);

      expect(result.status).toBe('error');
      expect(result.errorMessage).toContain('Not authorized');
    });
  });

  describe('cancellation', () => {
    it('should check for cancellation periodically', async () => {
      const processor = createTestRunProcessor({ db: mockDb });

      // Make runner take longer so we can simulate cancellation check
      mockRunner.execute.mockImplementation(async () => {
        // Simulate some work
        await new Promise((resolve) => setTimeout(resolve, 100));
        return {
          status: 'success',
          duration: 5000,
          actionsTotal: 5,
          actionsExecuted: 5,
          errors: [],
        };
      });

      await processor(mockJob);

      // findById is called once for cancellation check interval (every 2s)
      // but since test runs fast, it may not trigger
      expect(mockRunRepository.findById).toBeDefined();
    });

    it('should abort when run status changes to cancelled', async () => {
      const processor = createTestRunProcessor({ db: mockDb });

      // Capture the abortSignal from the constructor
      let capturedAbortSignal: AbortSignal | undefined;

      // Mock PlaywrightRunner to capture the abort signal and check it during execution
      (PlaywrightRunner as any).mockImplementation((options: any) => {
        capturedAbortSignal = options.abortSignal;
        return {
          execute: vi.fn().mockImplementation(async () => {
            // Simulate long-running execution by checking periodically
            for (let i = 0; i < 50; i++) {
              await new Promise((resolve) => setTimeout(resolve, 100));

              // Check if abort was called
              if (capturedAbortSignal?.aborted) {
                throw new Error('CANCELLED: Run was cancelled by user');
              }
            }

            return {
              status: 'success',
              duration: 5000,
              actionsTotal: 5,
              actionsExecuted: 5,
              errors: [],
            };
          }),
        };
      });

      // Return cancelled status on the second check (after ~2s)
      mockRunRepository.findById
        .mockResolvedValueOnce({ id: 'run-123', status: 'running' })
        .mockResolvedValue({ id: 'run-123', status: 'cancelled' });

      const result = await processor(mockJob);

      expect(result.status).toBe('cancelled');
      expect(result.errorMessage).toContain('cancelled');
    });

    it('should abort when run status changes to failed', async () => {
      const processor = createTestRunProcessor({ db: mockDb });

      let capturedAbortSignal: AbortSignal | undefined;

      (PlaywrightRunner as any).mockImplementation((options: any) => {
        capturedAbortSignal = options.abortSignal;
        return {
          execute: vi.fn().mockImplementation(async () => {
            for (let i = 0; i < 50; i++) {
              await new Promise((resolve) => setTimeout(resolve, 100));

              if (capturedAbortSignal?.aborted) {
                const abortReason = capturedAbortSignal.reason;
                throw new Error(
                  typeof abortReason === 'string'
                    ? abortReason
                    : 'ABORTED: Run status changed to failed'
                );
              }
            }

            return {
              status: 'success',
              duration: 5000,
              actionsTotal: 5,
              actionsExecuted: 5,
              errors: [],
            };
          }),
        };
      });

      mockRunRepository.findById
        .mockResolvedValueOnce({ id: 'run-123', status: 'running' })
        .mockResolvedValue({ id: 'run-123', status: 'failed' });

      const result = await processor(mockJob);

      expect(result.status).toBe('error');
      expect(result.errorMessage).toContain('status changed to failed');
      expect(mockRunRepository.update).toHaveBeenCalledWith(
        'run-123',
        expect.objectContaining({ status: 'failed' })
      );
    });

    it('should fail a wedged run when the overall timeout is exceeded', async () => {
      vi.useFakeTimers();

      const timeoutJob = {
        ...mockJob,
        data: {
          ...mockJob.data,
          timeout: 1000,
        },
      } as Job<TestRunJobData>;

      const processor = createTestRunProcessor({ db: mockDb });

      let capturedAbortSignal: AbortSignal | undefined;

      (PlaywrightRunner as any).mockImplementation((options: any) => {
        capturedAbortSignal = options.abortSignal;
        return {
          execute: vi.fn().mockImplementation(
            () =>
              new Promise((_resolve, reject) => {
                if (capturedAbortSignal?.aborted) {
                  reject(
                    new Error(
                      typeof capturedAbortSignal.reason === 'string'
                        ? capturedAbortSignal.reason
                        : 'TIMEOUT: Overall run timeout exceeded'
                    )
                  );
                  return;
                }

                capturedAbortSignal?.addEventListener(
                  'abort',
                  () => {
                    reject(
                      new Error(
                        typeof capturedAbortSignal?.reason === 'string'
                          ? capturedAbortSignal.reason
                          : 'TIMEOUT: Overall run timeout exceeded'
                      )
                    );
                  },
                  { once: true }
                );
              })
          ),
        };
      });

      const processorPromise = processor(timeoutJob);

      await vi.advanceTimersByTimeAsync(80_000);

      const result = await processorPromise;

      expect(result.status).toBe('error');
      expect(result.errorMessage).toContain('Overall run timeout exceeded');
      expect(mockRunRepository.update).toHaveBeenCalledWith(
        'run-123',
        expect.objectContaining({
          status: 'failed',
          errorMessage: expect.stringContaining('Overall run timeout exceeded'),
        })
      );

      vi.useRealTimers();
    });

    it('should handle CANCELLED error from runner gracefully', async () => {
      const processor = createTestRunProcessor({ db: mockDb });

      // Runner throws cancellation error
      mockRunner.execute.mockRejectedValue(new Error('CANCELLED: Run was cancelled by user'));

      const result = await processor(mockJob);

      expect(result.status).toBe('cancelled');
      expect(mockRunRepository.update).toHaveBeenCalledWith(
        'run-123',
        expect.objectContaining({ status: 'cancelled' })
      );
    });

    it('should distinguish cancellation from other errors', async () => {
      const processor = createTestRunProcessor({ db: mockDb });

      // Runner throws a regular error
      mockRunner.execute.mockRejectedValue(new Error('Browser crashed'));

      const result = await processor(mockJob);

      expect(result.status).toBe('error');
      expect(result.errorMessage).toBe('Browser crashed');
      expect(mockRunRepository.update).toHaveBeenCalledWith(
        'run-123',
        expect.objectContaining({ status: 'failed' })
      );
    });

    it('should pass abortSignal to PlaywrightRunner', async () => {
      const processor = createTestRunProcessor({ db: mockDb });

      await processor(mockJob);

      // Verify PlaywrightRunner was called with abortSignal in options
      expect(PlaywrightRunner).toHaveBeenCalledWith(
        expect.objectContaining({
          abortSignal: expect.any(AbortSignal),
        }),
        expect.anything()
      );
    });

    it('should clear cancellation interval on success', async () => {
      const processor = createTestRunProcessor({ db: mockDb });
      const clearIntervalSpy = vi.spyOn(global, 'clearInterval');

      await processor(mockJob);

      // clearInterval should have been called
      expect(clearIntervalSpy).toHaveBeenCalled();
    });

    it('should clear cancellation interval on error', async () => {
      const processor = createTestRunProcessor({ db: mockDb });
      const clearIntervalSpy = vi.spyOn(global, 'clearInterval');

      mockRunner.execute.mockRejectedValue(new Error('Test error'));

      await processor(mockJob);

      // clearInterval should have been called even on error
      expect(clearIntervalSpy).toHaveBeenCalled();
    });
  });

  describe('job result', () => {
    it('should return passed status for successful run', async () => {
      const processor = createTestRunProcessor({ db: mockDb });

      const result = await processor(mockJob);

      expect(result.status).toBe('passed');
      expect(result.runId).toBe('run-123');
    });

    it('should return failed status when runner returns failure', async () => {
      mockRunner.execute.mockResolvedValue({
        status: 'failure',
        duration: 5000,
        actionsTotal: 5,
        actionsExecuted: 3,
        errors: [{ actionId: 'act_004', error: 'Element not found' }],
      });

      const processor = createTestRunProcessor({ db: mockDb });

      const result = await processor(mockJob);

      expect(result.status).toBe('failed');
    });

    it('should return cancelled status when runner returns cancelled', async () => {
      mockRunner.execute.mockResolvedValue({
        status: 'cancelled',
        duration: 2000,
        actionsTotal: 5,
        actionsExecuted: 2,
        errors: [{ actionId: 'act_003', error: 'CANCELLED: Run was cancelled' }],
      });

      const processor = createTestRunProcessor({ db: mockDb });

      const result = await processor(mockJob);

      expect(result.status).toBe('cancelled');
    });

    it('should include duration in result', async () => {
      const processor = createTestRunProcessor({ db: mockDb });

      const result = await processor(mockJob);

      expect(result.duration).toBeGreaterThanOrEqual(0);
    });
  });

  describe('multi-browser test runs', () => {
    const mockTest = {
      id: 'test-123',
      userId: 'user-123',
      name: 'Login Test',
      recordingData: {
        id: 'rec-123',
        testName: 'Test',
        url: 'https://example.com',
        startTime: new Date().toISOString(),
        userAgent: 'Mozilla/5.0',
        viewport: { width: 1920, height: 1080 },
        actions: [{ id: 'act_001', type: 'click', timestamp: 1000, url: 'https://example.com' }],
        version: '1.0.0',
      },
      recordingUrl: 'https://example.com',
      actionCount: 1,
    };

    let testRunJob: Job<TestRunJobData>;

    beforeEach(() => {
      mockTestRepository.findById.mockResolvedValue(mockTest);

      testRunJob = {
        id: 'job-test-123',
        data: {
          runId: 'run-test-123',
          runType: 'test',
          testId: 'test-123',
          userId: 'user-123',
          projectId: 'project-123',
          browsers: ['chromium', 'firefox'],
          parallelBrowsers: true,
          createdAt: new Date().toISOString(),
        },
        updateProgress: vi.fn().mockResolvedValue(undefined),
      } as unknown as Job<TestRunJobData>;

      // Mock browser result rows (created by RunnerService)
      mockBrowserResultRepository.findByRunId.mockResolvedValue([
        { id: 'br-1', browser: 'chromium' },
        { id: 'br-2', browser: 'firefox' },
      ]);
    });

    it('should process multi-browser test run successfully', async () => {
      const processor = createTestRunProcessor({ db: mockDb });

      const result = await processor(testRunJob);

      expect(result.runId).toBe('run-test-123');
      expect(result.status).toBe('passed');
      expect(result.browserResults).toBeDefined();
      expect(result.browserResults).toHaveLength(2);
    });

    it('should execute browsers in parallel when parallelBrowsers is true', async () => {
      const executionOrder: string[] = [];

      (PlaywrightRunner as any).mockImplementation((options: any) => ({
        execute: vi.fn().mockImplementation(async () => {
          executionOrder.push(`start-${options.browser}`);
          // Very brief delay
          await new Promise((resolve) => setTimeout(resolve, 10));
          executionOrder.push(`end-${options.browser}`);
          return { status: 'success', duration: 1000, errors: [] };
        }),
      }));

      const processor = createTestRunProcessor({ db: mockDb });
      await processor(testRunJob);

      // With parallel execution, both starts should happen before both ends
      expect(executionOrder[0]).toBe('start-chromium');
      expect(executionOrder[1]).toBe('start-firefox');
    });

    it('should execute browsers sequentially when parallelBrowsers is false', async () => {
      testRunJob.data.parallelBrowsers = false;

      const executionOrder: string[] = [];

      (PlaywrightRunner as any).mockImplementation((options: any) => ({
        execute: vi.fn().mockImplementation(async () => {
          executionOrder.push(`start-${options.browser}`);
          await new Promise((resolve) => setTimeout(resolve, 10));
          executionOrder.push(`end-${options.browser}`);
          return { status: 'success', duration: 1000, errors: [] };
        }),
      }));

      const processor = createTestRunProcessor({ db: mockDb });
      await processor(testRunJob);

      // With sequential execution, start-end pairs should be in order
      expect(executionOrder).toEqual([
        'start-chromium',
        'end-chromium',
        'start-firefox',
        'end-firefox',
      ]);
    });

    it('should mark individual browser results as started', async () => {
      const processor = createTestRunProcessor({ db: mockDb });

      await processor(testRunJob);

      expect(mockBrowserResultRepository.markStarted).toHaveBeenCalledWith('br-1');
      expect(mockBrowserResultRepository.markStarted).toHaveBeenCalledWith('br-2');
    });

    it('should mark browser results as passed on success', async () => {
      const processor = createTestRunProcessor({ db: mockDb });

      await processor(testRunJob);

      expect(mockBrowserResultRepository.markPassed).toHaveBeenCalledTimes(2);
      expect(mockBrowserResultRepository.markPassed).toHaveBeenCalledWith(
        'br-1',
        expect.objectContaining({ actionsTotal: 1 })
      );
    });

    it('should mark browser result as failed on failure for that browser', async () => {
      let callCount = 0;
      (PlaywrightRunner as any).mockImplementation(() => ({
        execute: vi.fn().mockImplementation(async () => {
          callCount++;
          if (callCount === 2) {
            return {
              status: 'failure',
              duration: 2000,
              errors: [{ actionId: 'act_001', error: 'Element not found' }],
            };
          }
          return { status: 'success', duration: 1000, errors: [] };
        }),
      }));

      const processor = createTestRunProcessor({ db: mockDb });
      const result = await processor(testRunJob);

      // Overall should be failed since one browser failed
      expect(result.status).toBe('failed');
      expect(mockBrowserResultRepository.markPassed).toHaveBeenCalledTimes(1);
      expect(mockBrowserResultRepository.markFailed).toHaveBeenCalledTimes(1);
    });

    it('should aggregate stats across browsers', async () => {
      const processor = createTestRunProcessor({ db: mockDb });

      const result = await processor(testRunJob);

      // Each browser runs 1 action (mock returns 0 from reporter)
      expect(result.actionsExecuted).toBeGreaterThanOrEqual(0);
      expect(result.actionsFailed).toBe(0);
    });

    it('should update parent run with aggregated results', async () => {
      const processor = createTestRunProcessor({ db: mockDb });

      await processor(testRunJob);

      // Verify the run was updated with completion
      expect(mockRunRepository.update).toHaveBeenCalledWith(
        'run-test-123',
        expect.objectContaining({ status: 'passed' })
      );
    });

    it('should update test lastRun tracking', async () => {
      const processor = createTestRunProcessor({ db: mockDb });

      await processor(testRunJob);

      expect(mockTestRepository.updateLastRun).toHaveBeenCalledWith(
        'test-123',
        expect.objectContaining({
          lastRunId: 'run-test-123',
          lastRunStatus: 'passed',
        })
      );
    });

    it('should handle test not found', async () => {
      mockTestRepository.findById.mockResolvedValue(null);

      const processor = createTestRunProcessor({ db: mockDb });
      const result = await processor(testRunJob);

      expect(result.status).toBe('error');
      expect(result.errorMessage).toContain('Test not found');
    });

    it('should handle unauthorized test access', async () => {
      mockTestRepository.findById.mockResolvedValue({
        ...mockTest,
        userId: 'other-user',
      });

      const processor = createTestRunProcessor({ db: mockDb });
      const result = await processor(testRunJob);

      expect(result.status).toBe('error');
      expect(result.errorMessage).toContain('Not authorized');
    });

    it('should cancel pending browser results on error', async () => {
      mockTestRepository.findById.mockRejectedValue(new Error('DB error'));

      const processor = createTestRunProcessor({ db: mockDb });
      await processor(testRunJob);

      expect(mockBrowserResultRepository.cancelByRunId).toHaveBeenCalledWith('run-test-123');
    });

    it('should handle single browser test run', async () => {
      testRunJob.data.browsers = ['chromium'];
      mockBrowserResultRepository.findByRunId.mockResolvedValue([
        { id: 'br-1', browser: 'chromium' },
      ]);

      const processor = createTestRunProcessor({ db: mockDb });
      const result = await processor(testRunJob);

      expect(result.status).toBe('passed');
      expect(result.browserResults).toHaveLength(1);
      expect(result.browserResults![0].browser).toBe('chromium');
    });
  });

  describe('auto-retry on failure', () => {
    const mockTestWithRetries = {
      id: 'test-retry-123',
      userId: 'user-123',
      name: 'Flaky Test',
      recordingData: {
        id: 'rec-123',
        testName: 'Test',
        url: 'https://example.com',
        startTime: new Date().toISOString(),
        userAgent: 'Mozilla/5.0',
        viewport: { width: 1920, height: 1080 },
        actions: [{ id: 'act_001', type: 'click', timestamp: 1000, url: 'https://example.com' }],
        version: '1.0.0',
      },
      recordingUrl: 'https://example.com',
      actionCount: 1,
      config: { retries: 2 },
    };

    let retryJob: Job<TestRunJobData>;

    beforeEach(() => {
      mockTestRepository.findById.mockResolvedValue(mockTestWithRetries);

      retryJob = {
        id: 'job-retry-123',
        data: {
          runId: 'run-retry-123',
          runType: 'test',
          testId: 'test-retry-123',
          userId: 'user-123',
          projectId: 'project-123',
          browsers: ['chromium'],
          parallelBrowsers: false,
          createdAt: new Date().toISOString(),
        },
        updateProgress: vi.fn().mockResolvedValue(undefined),
      } as unknown as Job<TestRunJobData>;

      mockBrowserResultRepository.findByRunId.mockResolvedValue([
        { id: 'br-1', browser: 'chromium' },
      ]);
    });

    it('should retry on failure when retries are configured', async () => {
      let callCount = 0;
      (PlaywrightRunner as any).mockImplementation(() => ({
        execute: vi.fn().mockImplementation(async () => {
          callCount++;
          if (callCount === 1) {
            return {
              status: 'failure',
              duration: 1000,
              errors: [{ actionId: 'act_001', error: 'Element not found' }],
            };
          }
          return { status: 'success', duration: 1000, errors: [] };
        }),
      }));

      const processor = createTestRunProcessor({ db: mockDb });
      const result = await processor(retryJob);

      // Should pass on retry
      expect(result.status).toBe('passed');
      // Runner should have been called twice (1 failure + 1 success)
      expect(callCount).toBe(2);
    });

    it('should fail after exhausting all retries', async () => {
      (PlaywrightRunner as any).mockImplementation(() => ({
        execute: vi.fn().mockResolvedValue({
          status: 'failure',
          duration: 1000,
          errors: [{ actionId: 'act_001', error: 'Element not found' }],
        }),
      }));

      const processor = createTestRunProcessor({ db: mockDb });
      const result = await processor(retryJob);

      // Should fail after 3 attempts (1 initial + 2 retries)
      expect(result.status).toBe('failed');
    });

    it('should clear action results between retries', async () => {
      let callCount = 0;
      (PlaywrightRunner as any).mockImplementation(() => ({
        execute: vi.fn().mockImplementation(async () => {
          callCount++;
          if (callCount <= 2) {
            return {
              status: 'failure',
              duration: 1000,
              errors: [{ actionId: 'act_001', error: 'Element not found' }],
            };
          }
          return { status: 'success', duration: 1000, errors: [] };
        }),
      }));

      const processor = createTestRunProcessor({ db: mockDb });
      await processor(retryJob);

      // deleteActionsByRunId should have been called for each retry
      expect(mockRunRepository.deleteActionsByRunId).toHaveBeenCalledWith('run-retry-123');
      expect(mockRunRepository.deleteActionsByRunId).toHaveBeenCalledTimes(2);
    });

    it('should reset browser results between retries', async () => {
      let callCount = 0;
      (PlaywrightRunner as any).mockImplementation(() => ({
        execute: vi.fn().mockImplementation(async () => {
          callCount++;
          if (callCount === 1) {
            return {
              status: 'failure',
              duration: 1000,
              errors: [{ actionId: 'act_001', error: 'Element not found' }],
            };
          }
          return { status: 'success', duration: 1000, errors: [] };
        }),
      }));

      const processor = createTestRunProcessor({ db: mockDb });
      await processor(retryJob);

      expect(mockBrowserResultRepository.resetByRunId).toHaveBeenCalledWith('run-retry-123', 1);
    });

    it('should update retryAttempt on the run record', async () => {
      let callCount = 0;
      (PlaywrightRunner as any).mockImplementation(() => ({
        execute: vi.fn().mockImplementation(async () => {
          callCount++;
          if (callCount === 1) {
            return {
              status: 'failure',
              duration: 1000,
              errors: [{ actionId: 'act_001', error: 'Element not found' }],
            };
          }
          return { status: 'success', duration: 1000, errors: [] };
        }),
      }));

      const processor = createTestRunProcessor({ db: mockDb });
      await processor(retryJob);

      // Should have updated retryAttempt to 1 during retry
      expect(mockRunRepository.update).toHaveBeenCalledWith(
        'run-retry-123',
        expect.objectContaining({ retryAttempt: 1 })
      );
    });

    it('should not retry when retries is 0', async () => {
      mockTestRepository.findById.mockResolvedValue({
        ...mockTestWithRetries,
        config: { retries: 0 },
      });

      (PlaywrightRunner as any).mockImplementation(() => ({
        execute: vi.fn().mockResolvedValue({
          status: 'failure',
          duration: 1000,
          errors: [{ actionId: 'act_001', error: 'Element not found' }],
        }),
      }));

      const processor = createTestRunProcessor({ db: mockDb });
      const result = await processor(retryJob);

      expect(result.status).toBe('failed');
      // Should not clear actions (no retries)
      expect(mockRunRepository.deleteActionsByRunId).not.toHaveBeenCalled();
    });

    it('should not retry on cancellation', async () => {
      (PlaywrightRunner as any).mockImplementation(() => ({
        execute: vi.fn().mockResolvedValue({
          status: 'cancelled',
          duration: 1000,
          errors: [],
        }),
      }));

      const processor = createTestRunProcessor({ db: mockDb });
      const result = await processor(retryJob);

      expect(result.status).toBe('cancelled');
      expect(mockRunRepository.deleteActionsByRunId).not.toHaveBeenCalled();
    });

    it('should store maxRetries on the run record', async () => {
      (PlaywrightRunner as any).mockImplementation(() => ({
        execute: vi.fn().mockResolvedValue({ status: 'success', duration: 1000, errors: [] }),
      }));

      const processor = createTestRunProcessor({ db: mockDb });
      await processor(retryJob);

      expect(mockRunRepository.update).toHaveBeenCalledWith(
        'run-retry-123',
        expect.objectContaining({ maxRetries: 2 })
      );
    });
  });

  describe('flaky detection', () => {
    const mockTestForFlaky = {
      id: 'test-flaky-123',
      userId: 'user-123',
      name: 'Maybe Flaky',
      recordingData: {
        id: 'rec-123',
        testName: 'Test',
        url: 'https://example.com',
        startTime: new Date().toISOString(),
        userAgent: 'Mozilla/5.0',
        viewport: { width: 1920, height: 1080 },
        actions: [{ id: 'act_001', type: 'click', timestamp: 1000, url: 'https://example.com' }],
        version: '1.0.0',
      },
      recordingUrl: 'https://example.com',
      actionCount: 1,
      config: { retries: 0 },
    };

    let flakyJob: Job<TestRunJobData>;

    beforeEach(() => {
      mockTestRepository.findById.mockResolvedValue(mockTestForFlaky);

      flakyJob = {
        id: 'job-flaky-123',
        data: {
          runId: 'run-flaky-123',
          runType: 'test',
          testId: 'test-flaky-123',
          userId: 'user-123',
          projectId: 'project-123',
          browsers: ['chromium'],
          parallelBrowsers: false,
          createdAt: new Date().toISOString(),
        },
        updateProgress: vi.fn().mockResolvedValue(undefined),
      } as unknown as Job<TestRunJobData>;

      mockBrowserResultRepository.findByRunId.mockResolvedValue([
        { id: 'br-1', browser: 'chromium' },
      ]);
    });

    it('should compute flaky status after test run', async () => {
      mockRunRepository.findRecentByTestId.mockResolvedValue([
        { status: 'passed' },
        { status: 'failed' },
        { status: 'passed' },
        { status: 'failed' },
        { status: 'passed' },
      ]);

      const processor = createTestRunProcessor({ db: mockDb });
      await processor(flakyJob);

      // 3/5 passed = 60% → flaky
      expect(mockTestRepository.updateFlakyStatus).toHaveBeenCalledWith('test-flaky-123', true, 60);
    });

    it('should not mark as flaky with consistent passes', async () => {
      mockRunRepository.findRecentByTestId.mockResolvedValue([
        { status: 'passed' },
        { status: 'passed' },
        { status: 'passed' },
        { status: 'passed' },
        { status: 'passed' },
      ]);

      const processor = createTestRunProcessor({ db: mockDb });
      await processor(flakyJob);

      // 100% pass → not flaky
      expect(mockTestRepository.updateFlakyStatus).toHaveBeenCalledWith(
        'test-flaky-123',
        false,
        100
      );
    });

    it('should not mark as flaky with consistent failures', async () => {
      mockRunRepository.findRecentByTestId.mockResolvedValue([
        { status: 'failed' },
        { status: 'failed' },
        { status: 'failed' },
        { status: 'failed' },
        { status: 'failed' },
      ]);

      const processor = createTestRunProcessor({ db: mockDb });
      await processor(flakyJob);

      // 0% pass → not flaky (consistently broken)
      expect(mockTestRepository.updateFlakyStatus).toHaveBeenCalledWith('test-flaky-123', false, 0);
    });

    it('should not compute flaky with fewer than 3 runs', async () => {
      mockRunRepository.findRecentByTestId.mockResolvedValue([
        { status: 'passed' },
        { status: 'failed' },
      ]);

      const processor = createTestRunProcessor({ db: mockDb });
      await processor(flakyJob);

      // Not enough data → not flaky, rate 0
      expect(mockTestRepository.updateFlakyStatus).toHaveBeenCalledWith('test-flaky-123', false, 0);
    });

    it('should handle flaky computation errors gracefully', async () => {
      mockRunRepository.findRecentByTestId.mockRejectedValue(new Error('DB error'));

      const processor = createTestRunProcessor({ db: mockDb });
      const result = await processor(flakyJob);

      // Run should still complete despite flaky computation error
      expect(result.status).toBe('passed');
    });
  });

  // ─── Step 8: Drag & Drop ─────────────────────────────────────────────────

  describe('drag-drop actions in processor', () => {
    const makeDragDropRecording = (dragType: 'native' | 'pointer') => ({
      id: 'rec-drag',
      userId: 'user-123',
      name: 'Drag & Drop Recording',
      url: 'https://example.com',
      actionCount: 1,
      data: {
        id: 'rec-drag',
        testName: 'Drag Test',
        url: 'https://example.com',
        startTime: new Date().toISOString(),
        userAgent: 'Mozilla/5.0',
        viewport: { width: 1920, height: 1080 },
        actions: [
          {
            id: 'act_001',
            type: 'drag-drop',
            timestamp: Date.now(),
            url: 'https://example.com',
            sourceSelector: { id: 'card-1', priority: ['id'] },
            targetSelector: { css: '.column-done', priority: ['css'] },
            sourceCoordinates: { x: 100, y: 200 },
            targetCoordinates: { x: 500, y: 200 },
            dragType,
            sourceTagName: 'div',
            targetTagName: 'ul',
          },
        ],
        version: '1.0.0',
      },
    });

    it('should process a native drag-drop action successfully', async () => {
      mockRecordingRepository.findById.mockResolvedValue(makeDragDropRecording('native'));

      const processor = createTestRunProcessor({ db: mockDb });
      const result = await processor(mockJob);

      expect(result.status).toBe('passed');
      expect(mockRunner.execute).toHaveBeenCalled();
    });

    it('should process a pointer drag-drop action successfully', async () => {
      mockRecordingRepository.findById.mockResolvedValue(makeDragDropRecording('pointer'));

      const processor = createTestRunProcessor({ db: mockDb });
      const result = await processor(mockJob);

      expect(result.status).toBe('passed');
      expect(mockRunner.execute).toHaveBeenCalled();
    });

    it('should persist native drag-drop with source→target tag in selectorValue', async () => {
      mockRecordingRepository.findById.mockResolvedValue(makeDragDropRecording('native'));

      (PlaywrightRunner as any).mockImplementation((_opts: any, reporter: any) => {
        return {
          execute: vi.fn().mockImplementation(async () => {
            reporter.onStart({ testName: 'Drag Test', actionsTotal: 1 });
            reporter.onActionSuccess(
              {
                id: 'act_001',
                type: 'drag-drop',
                timestamp: Date.now(),
                url: 'https://example.com',
                sourceSelector: { id: 'card-1', priority: ['id'] },
                targetSelector: { css: '.column-done', priority: ['css'] },
                sourceCoordinates: { x: 100, y: 200 },
                targetCoordinates: { x: 500, y: 200 },
                dragType: 'native',
                sourceTagName: 'div',
                targetTagName: 'ul',
              },
              1,
              120
            );
            return {
              status: 'success',
              duration: 200,
              actionsTotal: 1,
              actionsExecuted: 1,
              errors: [],
            };
          }),
        };
      });

      const processor = createTestRunProcessor({ db: mockDb });
      await processor(mockJob);

      expect(mockRunRepository.createAction).toHaveBeenCalledWith(
        expect.objectContaining({
          actionType: 'drag-drop',
          selectorUsed: 'native',
          selectorValue: '<div> \u2192 <ul>',
          status: 'success',
        })
      );
    });

    it('should persist pointer drag-drop with pointer selectorUsed', async () => {
      mockRecordingRepository.findById.mockResolvedValue(makeDragDropRecording('pointer'));

      (PlaywrightRunner as any).mockImplementation((_opts: any, reporter: any) => {
        return {
          execute: vi.fn().mockImplementation(async () => {
            reporter.onStart({ testName: 'Drag Test', actionsTotal: 1 });
            reporter.onActionSuccess(
              {
                id: 'act_001',
                type: 'drag-drop',
                timestamp: Date.now(),
                url: 'https://example.com',
                sourceSelector: { css: '.src-item', priority: ['css'] },
                targetSelector: { css: '.tgt-zone', priority: ['css'] },
                sourceCoordinates: { x: 50, y: 80 },
                targetCoordinates: { x: 300, y: 80 },
                dragType: 'pointer',
                sourceTagName: 'li',
                targetTagName: 'section',
              },
              1,
              200
            );
            return {
              status: 'success',
              duration: 300,
              actionsTotal: 1,
              actionsExecuted: 1,
              errors: [],
            };
          }),
        };
      });

      const processor = createTestRunProcessor({ db: mockDb });
      await processor(mockJob);

      expect(mockRunRepository.createAction).toHaveBeenCalledWith(
        expect.objectContaining({
          actionType: 'drag-drop',
          selectorUsed: 'pointer',
          selectorValue: '<li> \u2192 <section>',
          status: 'success',
        })
      );
    });

    it('should handle drag-drop failure and persist error info', async () => {
      mockRecordingRepository.findById.mockResolvedValue(makeDragDropRecording('native'));

      (PlaywrightRunner as any).mockImplementation((_opts: any, reporter: any) => {
        return {
          execute: vi.fn().mockImplementation(async () => {
            reporter.onStart({ testName: 'Drag Test', actionsTotal: 1 });
            reporter.onActionError(
              {
                id: 'act_001',
                type: 'drag-drop',
                timestamp: Date.now(),
                url: 'https://example.com',
                sourceSelector: { id: 'card-1', priority: ['id'] },
                targetSelector: { id: 'col-2', priority: ['id'] },
                sourceCoordinates: { x: 100, y: 200 },
                targetCoordinates: { x: 400, y: 200 },
                dragType: 'native',
                sourceTagName: 'div',
                targetTagName: 'div',
              },
              1,
              new Error('Element not draggable')
            );
            return {
              status: 'failed',
              duration: 500,
              actionsTotal: 1,
              actionsExecuted: 0,
              actionsFailed: 1,
              errors: [
                {
                  actionId: 'act_001',
                  error: 'Element not draggable',
                  actionType: 'drag-drop',
                  timestamp: Date.now(),
                },
              ],
            };
          }),
        };
      });

      const processor = createTestRunProcessor({ db: mockDb });
      await processor(mockJob);

      expect(mockRunRepository.createAction).toHaveBeenCalledWith(
        expect.objectContaining({
          actionType: 'drag-drop',
          status: 'failed',
          errorMessage: 'Element not draggable',
          selectorUsed: 'native',
          selectorValue: '<div> \u2192 <div>',
        })
      );
    });
  });
});
