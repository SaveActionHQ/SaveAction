/**
 * Test Run Worker Processor
 *
 * Processes test run jobs using @saveaction/core's PlaywrightRunner.
 * Handles the full lifecycle: start → execute → complete/fail.
 *
 * Real-time Progress Events:
 * - Publishes progress events to Redis pub/sub for SSE streaming
 * - Events: run:started, action:started, action:success, action:failed, run:completed
 */

import type { Job } from 'bullmq';
import type Redis from 'ioredis';
import type { TestRunJobData, TestRunJobResult, BrowserRunResult } from './types.js';
import type { Database } from '../db/index.js';
import { WebhookRepository } from '../repositories/WebhookRepository.js';
import { WebhookService } from '../services/WebhookService.js';
import { ProjectRepository } from '../repositories/ProjectRepository.js';
import { RunRepository } from '../repositories/RunRepository.js';
import { RecordingRepository } from '../repositories/RecordingRepository.js';
import { RunBrowserResultRepository } from '../repositories/RunBrowserResultRepository.js';
import { ScheduleRepository } from '../repositories/ScheduleRepository.js';
import { TestRepository } from '../repositories/TestRepository.js';
import { TestSuiteRepository } from '../repositories/TestSuiteRepository.js';
import { ScheduleService } from '../services/ScheduleService.js';
import { RunProgressPublisher } from '../services/RunProgressService.js';
import {
  PlaywrightRunner,
  isCheckpointAction,
  isDialogAction,
  isFileUploadAction,
  isDragDropAction,
  isNavigationAction,
  type RunOptions,
  type Reporter,
  type RunResult,
  type Action,
  type CheckpointAction,
  type DialogAction,
  type FileUploadAction,
  type DragDropAction,
  type NavigationAction,
  type Recording,
} from '@saveaction/core';
import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * Options for creating the test run processor
 */
export interface TestRunProcessorOptions {
  db: Database;
  /** Redis connection for publishing progress events */
  redis?: Redis;
  /** Storage service for uploading videos/screenshots */
  storage?: import('../storage/index.js').StorageService;
  videoStoragePath?: string;
  screenshotStoragePath?: string;
  /** Optional webhook service - when provided, dispatches run events to webhooks */
  webhookService?: WebhookService;
}

const MIN_OVERALL_RUN_TIMEOUT_MS = 60_000;
const MAX_OVERALL_RUN_TIMEOUT_MS = 2 * 60 * 60 * 1000;
const OVERALL_RUN_TIMEOUT_BUFFER_MS = 15_000;

function calculateOverallRunTimeoutMs(actionCount: number, stepTimeoutMs: number): number {
  const boundedActionCount = Math.max(actionCount, 1);
  const boundedStepTimeoutMs = Math.max(stepTimeoutMs, 1_000);
  const computedTimeoutMs =
    boundedActionCount * boundedStepTimeoutMs + OVERALL_RUN_TIMEOUT_BUFFER_MS;

  return Math.min(
    MAX_OVERALL_RUN_TIMEOUT_MS,
    Math.max(MIN_OVERALL_RUN_TIMEOUT_MS, computedTimeoutMs)
  );
}

/**
 * Custom reporter that tracks action results and publishes progress events
 */
class ProgressTrackingReporter implements Reporter {
  private readonly actionResults: Array<{
    actionId: string;
    actionType: string;
    actionIndex: number;
    status: 'success' | 'failed' | 'skipped';
    durationMs: number;
    startedAt: Date;
    completedAt: Date;
    selectorUsed?: string;
    selectorValue?: string;
    errorMessage?: string;
    errorStack?: string;
    screenshotPath?: string;
  }> = [];
  private currentActionStart: number = 0;

  /** Total number of actions in the recording */
  private totalActions: number = 0;

  /** Run ID for progress events */
  private readonly runId: string;

  /** Progress publisher (optional - only available if Redis is configured) */
  private readonly progressPublisher?: RunProgressPublisher;

  /** Browser name for progress events */
  private readonly browser?: string;

  /** Repository for incremental action persistence */
  private readonly runRepository: RunRepository;

  /** Page URL context for action records (updated on navigation actions) */
  private pageUrl?: string;

  /** Map of action ID to screenshot path (populated after execution) */
  private screenshotPaths: Map<string, string> = new Map();

  constructor(
    runId: string,
    runRepository: RunRepository,
    progressPublisher?: RunProgressPublisher,
    browser?: string,
    pageUrl?: string
  ) {
    this.runId = runId;
    this.runRepository = runRepository;
    this.progressPublisher = progressPublisher;
    this.browser = browser;
    this.pageUrl = pageUrl;
  }

  /**
   * Set screenshot paths after run execution
   * These come from RunResult.errors[].screenshotPath
   */
  setScreenshotPaths(paths: Map<string, string>): void {
    this.screenshotPaths = paths;
  }

  getResults() {
    // Merge screenshot paths into action results
    return this.actionResults.map((result) => ({
      ...result,
      screenshotPath: this.screenshotPaths.get(result.actionId) || result.screenshotPath,
    }));
  }

  onStart(recording: { testName: string; actionsTotal: number }): void {
    this.totalActions = recording.actionsTotal;
    // Note: run:started is published by the processor before execute() is called
  }

  onActionStart(action: Action, index: number): void {
    this.currentActionStart = Date.now();

    // Publish action started event (fire and forget)
    this.progressPublisher
      ?.publishActionStarted({
        runId: this.runId,
        actionId: action.id ?? `act_${index.toString().padStart(3, '0')}`,
        actionType: action.type,
        actionIndex: index - 1, // Convert to 0-based
        totalActions: this.totalActions,
        browser: this.browser,
      })
      .catch(() => {
        // Ignore publish errors - don't break test execution
      });
  }

  onActionSuccess(action: Action, index: number, duration: number): void {
    const startedAt = new Date(Date.now() - duration);
    const completedAt = new Date();
    const selector = this.extractSelector(action);
    const actionId = action.id ?? `act_${index.toString().padStart(3, '0')}`;
    const actionIndex = index - 1; // Convert to 0-based

    // Extract assertion data for checkpoint actions
    const isCheckpoint = isCheckpointAction(action);
    const checkpoint = isCheckpoint ? (action as CheckpointAction) : null;

    // Handle navigation actions: use destination URL as pageUrl
    let actionPageUrl = this.pageUrl;
    if (isNavigationAction(action)) {
      const navigation = action as NavigationAction;
      actionPageUrl = navigation.to;
      // Update current pageUrl for subsequent actions
      this.pageUrl = navigation.to;
    } else if (action.url) {
      // Use the action's own URL (captures correct tab context for multi-tab recordings)
      actionPageUrl = action.url;
      this.pageUrl = action.url;
    }

    this.actionResults.push({
      actionId,
      actionType: action.type,
      actionIndex,
      status: 'success',
      durationMs: duration,
      startedAt,
      completedAt,
      selectorUsed: selector?.type,
      selectorValue: selector?.value,
    });
    this.currentActionStart = 0;

    // Persist action to DB immediately (fire and forget)
    this.runRepository
      .createAction({
        runId: this.runId,
        actionId,
        actionType: action.type,
        actionIndex,
        browser: this.browser,
        status: 'success',
        durationMs: duration,
        startedAt,
        completedAt,
        selectorUsed: selector?.type,
        selectorValue: selector?.value,
        elementFound: true,
        elementVisible: true,
        pageUrl: actionPageUrl,
        assertionPassed: checkpoint ? true : undefined,
        assertionExpected: checkpoint?.expectedValue ?? checkpoint?.expectedUrl ?? undefined,
        assertionActual: checkpoint?.actualValue ?? checkpoint?.actualUrl ?? undefined,
        assertionCheckType: checkpoint?.checkType ?? undefined,
      })
      .catch((err) => {
        console.error(`[Worker] Failed to persist action ${actionId}:`, err);
      });

    // Publish action success event (fire and forget)
    this.progressPublisher
      ?.publishActionSuccess({
        runId: this.runId,
        actionId,
        actionType: action.type,
        actionIndex,
        totalActions: this.totalActions,
        durationMs: duration,
        selectorUsed: selector?.type,
        browser: this.browser,
      })
      .catch(() => {
        // Ignore publish errors
      });
  }

  onActionError(action: Action, index: number, error: Error): void {
    const duration = this.currentActionStart ? Date.now() - this.currentActionStart : 0;
    const startedAt = new Date(Date.now() - duration);
    const completedAt = new Date();
    const selector = this.extractSelector(action);
    const actionId = action.id ?? `act_${index.toString().padStart(3, '0')}`;
    const actionIndex = index - 1; // Convert to 0-based

    // Extract assertion data for checkpoint actions
    const isCheckpoint = isCheckpointAction(action);
    const checkpoint = isCheckpoint ? (action as CheckpointAction) : null;

    this.actionResults.push({
      actionId,
      actionType: action.type,
      actionIndex,
      status: 'failed',
      durationMs: duration,
      startedAt,
      completedAt,
      selectorUsed: selector?.type,
      selectorValue: selector?.value,
      errorMessage: error.message,
      errorStack: error.stack,
    });
    this.currentActionStart = 0;

    // Persist action to DB immediately (fire and forget)
    this.runRepository
      .createAction({
        runId: this.runId,
        actionId,
        actionType: action.type,
        actionIndex,
        browser: this.browser,
        status: 'failed',
        durationMs: duration,
        startedAt,
        completedAt,
        selectorUsed: selector?.type,
        selectorValue: selector?.value,
        errorMessage: error.message,
        errorStack: error.stack,
        elementFound: false,
        elementVisible: false,
        pageUrl: this.pageUrl,
        assertionPassed: checkpoint ? false : undefined,
        assertionExpected: checkpoint?.expectedValue ?? checkpoint?.expectedUrl ?? undefined,
        assertionActual: checkpoint?.actualValue ?? checkpoint?.actualUrl ?? undefined,
        assertionCheckType: checkpoint?.checkType ?? undefined,
      })
      .catch((err) => {
        console.error(`[Worker] Failed to persist action ${actionId}:`, err);
      });

    // Publish action failed event (fire and forget)
    this.progressPublisher
      ?.publishActionFailed({
        runId: this.runId,
        actionId,
        actionType: action.type,
        actionIndex,
        totalActions: this.totalActions,
        errorMessage: error.message,
        durationMs: duration,
        browser: this.browser,
      })
      .catch(() => {
        // Ignore publish errors
      });
  }

  // Called for skipped actions (if the reporter has this method)
  onActionSkipped(action: Action, index: number, reason: string): void {
    const selector = this.extractSelector(action);
    const actionId = action.id ?? `act_${index.toString().padStart(3, '0')}`;
    const actionIndex = index - 1; // Convert to 0-based
    const now = new Date();

    this.actionResults.push({
      actionId,
      actionType: action.type,
      actionIndex,
      status: 'skipped',
      durationMs: 0,
      startedAt: now,
      completedAt: now,
      selectorUsed: selector?.type,
      selectorValue: selector?.value,
      errorMessage: reason,
    });

    // Persist action to DB immediately (fire and forget)
    this.runRepository
      .createAction({
        runId: this.runId,
        actionId,
        actionType: action.type,
        actionIndex,
        browser: this.browser,
        status: 'skipped',
        durationMs: 0,
        startedAt: now,
        completedAt: now,
        selectorUsed: selector?.type,
        selectorValue: selector?.value,
        errorMessage: reason,
        pageUrl: this.pageUrl,
      })
      .catch((err) => {
        console.error(`[Worker] Failed to persist action ${actionId}:`, err);
      });

    // Publish action skipped event (fire and forget)
    this.progressPublisher
      ?.publishActionSkipped({
        runId: this.runId,
        actionId,
        actionType: action.type,
        actionIndex,
        totalActions: this.totalActions,
        reason,
        browser: this.browser,
      })
      .catch(() => {
        // Ignore publish errors
      });
  }

  onComplete(_result: RunResult): void {
    // Note: run:completed is published by the processor after execute() completes
  }

  /**
   * Extract selector info from action (selector structure varies by action type)
   */
  private extractSelector(action: Action): { type?: string; value?: string } | undefined {
    // Dialog actions: store dialogType + message in selector columns
    if (isDialogAction(action)) {
      const dialog = action as DialogAction;
      return {
        type: dialog.dialogType,
        value: dialog.message
          ? `${dialog.response}: ${dialog.message}${dialog.promptValue ? ` [input: ${dialog.promptValue}]` : ''}`
          : dialog.response,
      };
    }

    // File upload actions: store file count + names
    if (isFileUploadAction(action)) {
      const upload = action as FileUploadAction;
      const fileNames = upload.files.map((f) => f.name).join(', ');
      return {
        type: 'file-upload',
        value: `${upload.files.length} file(s): ${fileNames}`,
      };
    }

    // Drag and drop actions: store source → target tag info
    if (isDragDropAction(action)) {
      const drag = action as DragDropAction;
      return {
        type: drag.dragType,
        value: `<${drag.sourceTagName}> → <${drag.targetTagName}>`,
      };
    }

    // Check if action has selector property (click, input, etc.)
    if ('selector' in action && action.selector) {
      const sel = action.selector;
      // Get the first available selector type
      if (sel.id) return { type: 'id', value: sel.id };
      if (sel.dataTestId) return { type: 'dataTestId', value: sel.dataTestId };
      if (sel.ariaLabel) return { type: 'ariaLabel', value: sel.ariaLabel };
      if (sel.name) return { type: 'name', value: sel.name };
      if (sel.css) return { type: 'css', value: sel.css };
      if (sel.xpath) return { type: 'xpath', value: sel.xpath };
      if (sel.text) return { type: 'text', value: sel.text };
    }
    return undefined;
  }
}

/**
 * Create a test run processor function
 *
 * Supports two modes:
 * 1. Legacy recording runs: Single recording, single browser (runType === 'recording' or undefined)
 * 2. Test-based runs: Uses test's recordingData, supports multi-browser execution (runType === 'test')
 *
 * @param options - Processor configuration
 * @returns Job processor function for BullMQ worker
 */
export function createTestRunProcessor(
  options: TestRunProcessorOptions
): (job: Job<TestRunJobData>) => Promise<TestRunJobResult> {
  const { db, redis } = options;

  // Use provided webhook service, or create one if db is available
  const webhookService: WebhookService | undefined =
    options.webhookService ?? new WebhookService(new WebhookRepository(db));

  const runRepository = new RunRepository(db);
  const projectRepository = new ProjectRepository(db);
  const recordingRepository = new RecordingRepository(db);
  const browserResultRepository = new RunBrowserResultRepository(db);
  const scheduleRepository = new ScheduleRepository(db);
  const testRepository = new TestRepository(db);
  const testSuiteRepository = new TestSuiteRepository(db);
  const scheduleService = new ScheduleService(
    scheduleRepository,
    recordingRepository,
    testRepository,
    testSuiteRepository
  );

  async function getRunWebhookScope(
    runId: string,
    userId: string
  ): Promise<{ userId: string; orgId?: string }> {
    try {
      const run = await runRepository.findById(runId);
      if (!run?.projectId) {
        return { userId };
      }

      const project = await projectRepository.findById(run.projectId);
      return project?.orgId ? { userId, orgId: project.orgId } : { userId };
    } catch (error) {
      console.warn(
        `[Worker] Failed to resolve webhook scope for run ${runId}, falling back to personal scope`,
        error
      );
      return { userId };
    }
  }

  // Create progress publisher if Redis is available
  const progressPublisher = redis ? new RunProgressPublisher(redis) : undefined;

  /**
   * Compute flaky status for a test based on recent run history.
   * A test is considered flaky if its pass rate is between 20% and 80%
   * over its last 10 completed runs.
   */
  async function computeFlakyStatus(testId: string): Promise<void> {
    try {
      const recentRuns = await runRepository.findRecentByTestId(testId, 10);

      if (recentRuns.length < 3) {
        // Not enough data to determine flakiness
        await testRepository.updateFlakyStatus(testId, false, 0);
        return;
      }

      const passed = recentRuns.filter((r) => r.status === 'passed').length;
      const total = recentRuns.length;
      const passRate = (passed / total) * 100;

      // Flaky = inconsistent results (20-80% pass rate)
      const isFlaky = passRate >= 20 && passRate <= 80;
      const flakyRate = Math.round(passRate * 10) / 10;

      await testRepository.updateFlakyStatus(testId, isFlaky, flakyRate);

      if (isFlaky) {
        console.log(
          `[Worker] Test ${testId} marked as flaky (pass rate: ${flakyRate}% over ${total} runs)`
        );
      }
    } catch (error) {
      // Non-critical: don't fail the run if flaky detection errors
      console.error(`[Worker] Error computing flaky status for test ${testId}:`, error);
    }
  }

  /**
   * Check if all child runs of a parent suite run are complete,
   * and if so, update the parent suite run's status accordingly.
   */
  async function checkAndUpdateParentSuiteRun(runId: string): Promise<void> {
    try {
      const run = await runRepository.findById(runId);
      if (!run?.parentRunId) return;

      const parentRunId = run.parentRunId;
      const children = await runRepository.findChildrenStatuses(parentRunId);

      if (children.length === 0) return;

      const terminalStatuses = new Set(['passed', 'failed', 'cancelled']);
      const allDone = children.every((c) => terminalStatuses.has(c.status));

      if (!allDone) return;

      // Determine parent status
      const hasFailed = children.some((c) => c.status === 'failed');
      const hasCancelled = children.some((c) => c.status === 'cancelled');
      let parentStatus: 'passed' | 'failed' | 'cancelled';
      if (hasFailed) {
        parentStatus = 'failed';
      } else if (hasCancelled) {
        parentStatus = 'cancelled';
      } else {
        parentStatus = 'passed';
      }

      // Aggregate stats
      let totalDuration = 0;
      let totalActionsTotal = 0;
      let totalActionsExecuted = 0;
      let totalActionsFailed = 0;
      let totalActionsSkipped = 0;
      let totalAssertionsTotal = 0;
      let totalAssertionsPassed = 0;
      let totalAssertionsFailed = 0;
      const errors: string[] = [];

      for (const child of children) {
        totalDuration += child.durationMs ? parseInt(child.durationMs, 10) : 0;
        totalActionsTotal += child.actionsTotal ? parseInt(child.actionsTotal, 10) : 0;
        totalActionsExecuted += child.actionsExecuted ? parseInt(child.actionsExecuted, 10) : 0;
        totalActionsFailed += child.actionsFailed ? parseInt(child.actionsFailed, 10) : 0;
        totalActionsSkipped += child.actionsSkipped ? parseInt(child.actionsSkipped, 10) : 0;
        totalAssertionsTotal += (child as any).assertionsTotal
          ? parseInt((child as any).assertionsTotal, 10)
          : 0;
        totalAssertionsPassed += (child as any).assertionsPassed
          ? parseInt((child as any).assertionsPassed, 10)
          : 0;
        totalAssertionsFailed += (child as any).assertionsFailed
          ? parseInt((child as any).assertionsFailed, 10)
          : 0;
        if (child.errorMessage) errors.push(child.errorMessage);
      }

      await runRepository.update(parentRunId, {
        status: parentStatus,
        completedAt: new Date(),
        durationMs: totalDuration,
        actionsTotal: totalActionsTotal,
        actionsExecuted: totalActionsExecuted,
        actionsFailed: totalActionsFailed,
        actionsSkipped: totalActionsSkipped,
        assertionsTotal: totalAssertionsTotal,
        assertionsPassed: totalAssertionsPassed,
        assertionsFailed: totalAssertionsFailed,
        errorMessage: errors.length > 0 ? errors.join('; ') : undefined,
      });

      // Publish suite run completed event
      await progressPublisher?.publishRunCompleted({
        runId: parentRunId,
        status: parentStatus,
        durationMs: totalDuration,
        actionsExecuted: totalActionsExecuted,
        actionsFailed: totalActionsFailed,
        actionsSkipped: totalActionsSkipped,
      });

      console.log(
        `[Worker] Parent suite run ${parentRunId} completed with status: ${parentStatus}`
      );
    } catch (error) {
      console.error(`[Worker] Error updating parent suite run for child ${runId}:`, error);
    }
  }

  /**
   * Execute a single browser run and return results.
   * Shared between legacy recording runs and multi-browser test runs.
   */
  async function executeSingleBrowserRun(params: {
    runId: string;
    browser: 'chromium' | 'firefox' | 'webkit';
    recordingData: Recording;
    actionCount: number;
    recordingUrl: string;
    headless: boolean;
    timeout: number;
    recordVideo: boolean;
    recordScreenshots: boolean;
    screenshotMode: 'on-failure' | 'always' | 'never';
    abortSignal: AbortSignal;
    recordingId?: string;
    recordingName?: string | null;
    variables?: Record<string, string>;
    testFilesDir?: string;
  }): Promise<{
    status: 'passed' | 'failed' | 'cancelled';
    duration: number;
    actionsExecuted: number;
    actionsFailed: number;
    actionsSkipped: number;
    assertionsTotal: number;
    assertionsPassed: number;
    assertionsFailed: number;
    videoPath?: string;
    screenshotPaths?: string[];
    errorMessage?: string;
    errorActionId?: string;
    actionResults: Array<{
      actionId: string;
      actionType: string;
      actionIndex: number;
      status: 'success' | 'failed' | 'skipped';
      durationMs: number;
      startedAt: Date;
      completedAt: Date;
      selectorUsed?: string;
      selectorValue?: string;
      errorMessage?: string;
      errorStack?: string;
      screenshotPath?: string;
    }>;
  }> {
    const startTime = Date.now();
    const overallRunTimeoutMs = calculateOverallRunTimeoutMs(params.actionCount, params.timeout);
    const reporter = new ProgressTrackingReporter(
      params.runId,
      runRepository,
      progressPublisher,
      params.browser,
      params.recordingUrl
    );
    const executionAbortController = new AbortController();
    const forwardAbort = () => {
      executionAbortController.abort(
        params.abortSignal.reason ?? 'CANCELLED: Run was cancelled by user'
      );
    };

    if (params.abortSignal.aborted) {
      forwardAbort();
    } else {
      params.abortSignal.addEventListener('abort', forwardAbort, { once: true });
    }

    const overallTimeoutHandle = setTimeout(() => {
      if (!executionAbortController.signal.aborted) {
        console.warn(
          `[Worker] Run ${params.runId} on ${params.browser} exceeded overall timeout (${overallRunTimeoutMs}ms), aborting execution...`
        );
        executionAbortController.abort(
          `TIMEOUT: Overall run timeout exceeded after ${overallRunTimeoutMs}ms`
        );
      }
    }, overallRunTimeoutMs);

    // Build actions summary for SSE (so frontend knows all actions up front)
    const actionsSummary =
      params.recordingData.actions?.map((a, i) => ({
        id: a.id ?? `act_${(i + 1).toString().padStart(3, '0')}`,
        type: a.type,
      })) ?? [];

    // Publish run started event
    await progressPublisher?.publishRunStarted({
      runId: params.runId,
      recordingId: params.recordingId ?? '',
      recordingName: params.recordingName ?? null,
      totalActions: params.actionCount,
      browser: params.browser,
      actions: actionsSummary,
    });

    // Build run options
    const runOptions: RunOptions = {
      browser: params.browser,
      headless: params.headless,
      timeout: params.timeout,
      video: params.recordVideo,
      videoDir: options.videoStoragePath ?? './storage/videos',
      screenshot: params.recordScreenshots,
      screenshotMode: params.screenshotMode,
      screenshotDir: options.screenshotStoragePath ?? './storage/screenshots',
      runId: params.runId,
      abortSignal: executionAbortController.signal,
      variables: params.variables,
      testFilesDir: params.testFilesDir,
    };

    // Execute
    const runner = new PlaywrightRunner(runOptions, reporter);
    try {
      const result = await runner.execute(params.recordingData);

      // Upload video and screenshots to storage service (if S3, moves from local disk to object storage)
      const storage = options.storage;
      if (storage) {
        // Upload video
        if (result.video) {
          try {
            const videoBuffer = await fs.readFile(result.video);
            const videoFilename = path.basename(result.video);
            const videoKey = `videos/${videoFilename}`;
            await storage.upload(videoKey, videoBuffer, 'video/webm');
            result.video = videoKey;
          } catch {
            // Non-critical: video upload failure shouldn't fail the run
            console.warn(`Failed to upload video to storage: ${result.video}`);
          }
        }

        // Upload screenshots
        if (result.screenshots && result.screenshots.length > 0) {
          const uploadedScreenshots: string[] = [];
          for (const screenshotLocalPath of result.screenshots) {
            try {
              const screenshotBuffer = await fs.readFile(screenshotLocalPath);
              const screenshotFilename = path.basename(screenshotLocalPath);
              const screenshotKey = `screenshots/${screenshotFilename}`;
              await storage.upload(screenshotKey, screenshotBuffer, 'image/png');
              uploadedScreenshots.push(screenshotKey);
            } catch {
              // Keep original path as fallback
              uploadedScreenshots.push(screenshotLocalPath);
            }
          }
          result.screenshots = uploadedScreenshots;
        }

        // Upload error screenshots
        if (result.errors) {
          for (const error of result.errors) {
            if (error.screenshotPath) {
              try {
                const buf = await fs.readFile(error.screenshotPath);
                const filename = path.basename(error.screenshotPath);
                const key = `screenshots/${filename}`;
                await storage.upload(key, buf, 'image/png');
                error.screenshotPath = key;
              } catch {
                // Keep original path
              }
            }
          }
        }
      }

      // Extract screenshot paths
      const screenshotPathsMap = new Map<string, string>();
      if (result.errors) {
        for (const error of result.errors) {
          if (error.screenshotPath) {
            screenshotPathsMap.set(error.actionId, error.screenshotPath);
          }
        }
      }
      if (result.screenshots && result.screenshots.length > 0) {
        for (const screenshotPath of result.screenshots) {
          const filename = screenshotPath.split(/[/\\]/).pop() || '';
          // Match both old format: {runId}-{index}-{actionId}.png
          // and new format: {runId}-{browser}-{index}-{actionId}.png
          const match = filename.match(/-(act_\d+)\.png$/);
          if (match) {
            screenshotPathsMap.set(match[1], screenshotPath);
          }
        }
      }
      reporter.setScreenshotPaths(screenshotPathsMap);

      const duration = Date.now() - startTime;
      const actionResults = reporter.getResults();
      const actionsExecuted = actionResults.filter((a) => a.status !== 'skipped').length;
      const actionsFailed = actionResults.filter((a) => a.status === 'failed').length;

      let finalStatus: 'passed' | 'failed' | 'cancelled';
      if (result.status === 'cancelled') {
        finalStatus = 'cancelled';
      } else if (result.status === 'success') {
        finalStatus = 'passed';
      } else {
        finalStatus = 'failed';
      }

      return {
        status: finalStatus,
        duration,
        actionsExecuted,
        actionsFailed,
        actionsSkipped: params.actionCount - actionsExecuted,
        assertionsTotal: result.assertionsTotal ?? 0,
        assertionsPassed: result.assertionsPassed ?? 0,
        assertionsFailed: result.assertionsFailed ?? 0,
        videoPath: result.video,
        screenshotPaths: result.screenshots,
        errorMessage: result.errors?.[0]?.error,
        errorActionId: result.errors?.[0]?.actionId,
        actionResults,
      };
    } finally {
      clearTimeout(overallTimeoutHandle);
      params.abortSignal.removeEventListener('abort', forwardAbort);
    }
  }

  /**
   * Process a legacy recording-based run (single browser)
   */
  async function processRecordingRun(
    job: Job<TestRunJobData>,
    abortController: AbortController,
    cancellationCheckInterval: ReturnType<typeof setInterval>
  ): Promise<TestRunJobResult> {
    const {
      runId,
      recordingId,
      userId,
      browser,
      headless,
      recordVideo,
      recordScreenshots,
      screenshotMode,
      timeout,
    } = job.data;

    const startTime = Date.now();

    try {
      // Mark run as started
      await runRepository.update(runId, {
        status: 'running',
        startedAt: new Date(),
      });

      await job.updateProgress(5);

      // Get the recording data
      const recording = await recordingRepository.findById(recordingId!);
      if (!recording) {
        throw new Error(`Recording not found: ${recordingId}`);
      }

      if (recording.userId !== userId) {
        throw new Error('Not authorized to run this recording');
      }

      const recordingData = recording.data as Recording;

      await job.updateProgress(10);

      // Execute single browser run
      const result = await executeSingleBrowserRun({
        runId,
        browser: (browser ?? 'chromium') as 'chromium' | 'firefox' | 'webkit',
        recordingData,
        actionCount: recording.actionCount,
        recordingUrl: recording.url,
        headless: headless ?? true,
        timeout: timeout ?? 30000,
        recordVideo: recordVideo ?? false,
        recordScreenshots: recordScreenshots ?? false,
        screenshotMode: screenshotMode ?? 'on-failure',
        abortSignal: abortController.signal,
        recordingId: recording.id,
        recordingName: recording.name,
      });

      clearInterval(cancellationCheckInterval);
      await job.updateProgress(90);

      // Update run with results
      await runRepository.update(runId, {
        status: result.status,
        completedAt: new Date(),
        durationMs: result.duration,
        actionsTotal: recording.actionCount,
        actionsExecuted: result.actionsExecuted,
        actionsFailed: result.actionsFailed,
        actionsSkipped: result.actionsSkipped,
        assertionsTotal: result.assertionsTotal,
        assertionsPassed: result.assertionsPassed,
        assertionsFailed: result.assertionsFailed,
        videoPath: result.videoPath,
        errorMessage: result.errorMessage,
        errorStack: undefined,
        errorActionId: result.errorActionId,
        screenshotPaths: result.screenshotPaths,
      });

      // Save action results
      // Actions are already persisted incrementally during execution.
      // Update screenshot paths that are only available after execution completes.
      if (result.actionResults.length > 0) {
        for (const action of result.actionResults) {
          if (action.screenshotPath) {
            await runRepository
              .updateActionScreenshot(runId, action.actionId, action.screenshotPath)
              .catch(() => {
                /* ignore */
              });
          }
        }
      }

      // Publish run completed event
      await progressPublisher?.publishRunCompleted({
        runId,
        status: result.status,
        durationMs: result.duration,
        actionsExecuted: result.actionsExecuted,
        actionsFailed: result.actionsFailed,
        actionsSkipped: result.actionsSkipped,
        videoPath: result.videoPath,
      });

      // Update schedule tracking if triggered by schedule
      const run = await runRepository.findById(runId);
      if (run?.scheduleId && (result.status === 'passed' || result.status === 'failed')) {
        await scheduleService.updateAfterRun(run.scheduleId, runId, result.status);
      }

      // Dispatch webhook events (fire-and-forget)
      const webhookScope = await getRunWebhookScope(runId, userId);
      webhookService?.dispatchScopedEvent(webhookScope, 'run.completed', runId, {
        run: {
          id: runId,
          status: result.status,
          durationMs: result.duration,
          actionsExecuted: result.actionsExecuted,
          actionsFailed: result.actionsFailed,
        },
      });
      if (result.status === 'passed' || result.status === 'failed') {
        webhookService?.dispatchScopedEvent(webhookScope, `run.${result.status}`, runId, {
          run: {
            id: runId,
            status: result.status,
            durationMs: result.duration,
            actionsExecuted: result.actionsExecuted,
            actionsFailed: result.actionsFailed,
          },
        });
      }

      // Check if parent suite run should be completed
      await checkAndUpdateParentSuiteRun(runId);

      await job.updateProgress(100);

      return {
        runId,
        status: result.status,
        duration: result.duration,
        actionsExecuted: result.actionsExecuted,
        actionsFailed: result.actionsFailed,
        errorMessage: result.errorMessage,
        videoPath: result.videoPath,
        screenshotPaths: result.screenshotPaths,
      };
    } catch (error) {
      clearInterval(cancellationCheckInterval);

      const duration = Date.now() - startTime;
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      const errorStack = error instanceof Error ? error.stack : undefined;
      const isCancelled = errorMessage.startsWith('CANCELLED:');

      await runRepository.update(runId, {
        status: isCancelled ? 'cancelled' : 'failed',
        completedAt: new Date(),
        durationMs: duration,
        errorMessage: isCancelled ? 'Run cancelled by user' : errorMessage,
        errorStack: isCancelled ? undefined : errorStack,
      });

      if (isCancelled) {
        await progressPublisher?.publishRunCompleted({
          runId,
          status: 'cancelled',
          durationMs: duration,
          actionsExecuted: 0,
          actionsFailed: 0,
          actionsSkipped: 0,
        });
      } else {
        await progressPublisher?.publishRunError({
          runId,
          errorMessage,
          errorStack,
        });
      }

      // Dispatch webhook events (fire-and-forget)
      const recordingRunFinalStatus = isCancelled ? 'cancelled' : 'failed';
      const recordingWebhookScope = await getRunWebhookScope(runId, userId);
      webhookService?.dispatchScopedEvent(recordingWebhookScope, 'run.completed', runId, {
        run: { id: runId, status: recordingRunFinalStatus, durationMs: duration },
      });
      if (isCancelled) {
        webhookService?.dispatchScopedEvent(recordingWebhookScope, 'run.cancelled', runId, {
          run: { id: runId, status: 'cancelled', durationMs: duration },
        });
      } else {
        webhookService?.dispatchScopedEvent(recordingWebhookScope, 'run.failed', runId, {
          run: { id: runId, status: 'failed', durationMs: duration, errorMessage },
        });
      }

      // Check if parent suite run should be completed
      await checkAndUpdateParentSuiteRun(runId);

      return {
        runId,
        status: isCancelled ? 'cancelled' : 'error',
        duration,
        actionsExecuted: 0,
        actionsFailed: 0,
        errorMessage: isCancelled ? 'Run cancelled by user' : errorMessage,
      };
    }
  }

  /**
   * Process a test-based run with multi-browser support.
   * Runs the test on each browser (parallel or sequential),
   * storing results per-browser in run_browser_results.
   */
  async function processTestRun(
    job: Job<TestRunJobData>,
    abortController: AbortController,
    cancellationCheckInterval: ReturnType<typeof setInterval>
  ): Promise<TestRunJobResult> {
    const {
      runId,
      testId,
      userId,
      browsers = ['chromium'],
      parallelBrowsers = true,
      headless,
      recordVideo,
      recordScreenshots,
      screenshotMode,
      timeout,
    } = job.data;

    const startTime = Date.now();

    try {
      // Mark run as started
      await runRepository.update(runId, {
        status: 'running',
        startedAt: new Date(),
      });

      await job.updateProgress(5);

      // Get test data from the run (test's recordingData is passed via the run)
      // We need to get the test from the DB to access its recordingData
      const { TestRepository } = await import('../repositories/TestRepository.js');
      const testRepository = new TestRepository(db);
      const testRecord = await testRepository.findById(testId!);

      if (!testRecord) {
        throw new Error(`Test not found: ${testId}`);
      }

      if (testRecord.userId !== userId) {
        throw new Error('Not authorized to run this test');
      }

      const recordingData = testRecord.recordingData as unknown as Recording;
      const actionCount = testRecord.actionCount ?? recordingData.actions?.length ?? 0;
      const testVariables = (testRecord.variables as Record<string, string> | null) ?? {};
      const testConfig = testRecord.config as { retries?: number } | null;
      const maxRetries = testConfig?.retries ?? 0;

      // Store max retries on the run record
      if (maxRetries > 0) {
        await runRepository.update(runId, { maxRetries });
      }

      await job.updateProgress(10);

      // Get existing browser result rows (created by RunnerService.queueTestRun)
      let browserResults = await browserResultRepository.findByRunId(runId);

      // Execute on each browser
      const browsersToRun = browsers as Array<'chromium' | 'firefox' | 'webkit'>;

      /**
       * Execute all browsers for one attempt.
       * Returns aggregate results.
       */
      const executeAttempt = async (
        _attempt: number
      ): Promise<{
        overallStatus: 'passed' | 'failed' | 'cancelled';
        totalDuration: number;
        totalActionsExecuted: number;
        totalActionsFailed: number;
        totalAssertionsTotal: number;
        totalAssertionsPassed: number;
        totalAssertionsFailed: number;
        firstError?: { errorMessage?: string };
        browserRunResults: BrowserRunResult[];
        allBrowserActionResults: Map<
          string,
          Array<{
            actionId: string;
            screenshotPath?: string;
          }>
        >;
      }> => {
        const attemptStartTime = Date.now();
        const browserRunResults: BrowserRunResult[] = [];
        const allBrowserActionResults: Map<
          string,
          Array<{
            actionId: string;
            screenshotPath?: string;
          }>
        > = new Map();

        // Refresh browser results for this attempt
        browserResults = await browserResultRepository.findByRunId(runId);

        const executeBrowser = async (
          browser: 'chromium' | 'firefox' | 'webkit'
        ): Promise<BrowserRunResult> => {
          const browserResult = browserResults.find((br) => br.browser === browser);

          if (browserResult) {
            await browserResultRepository.markStarted(browserResult.id);
          }

          try {
            const testFilesDir = testId ? `./storage/test-files/${testId}` : undefined;

            const result = await executeSingleBrowserRun({
              runId,
              browser,
              recordingData,
              actionCount,
              recordingUrl: testRecord.recordingUrl ?? recordingData.url,
              headless: headless ?? true,
              timeout: timeout ?? 30000,
              recordVideo: recordVideo ?? false,
              recordScreenshots: recordScreenshots ?? false,
              screenshotMode: screenshotMode ?? 'on-failure',
              abortSignal: abortController.signal,
              recordingName: testRecord.name,
              variables: testVariables,
              testFilesDir,
            });

            if (result.actionResults.length > 0) {
              allBrowserActionResults.set(browser, result.actionResults);
            }

            const firstScreenshot = result.screenshotPaths?.[0];

            if (browserResult) {
              if (result.status === 'passed') {
                await browserResultRepository.markPassed(browserResult.id, {
                  durationMs: result.duration,
                  actionsTotal: actionCount,
                  actionsExecuted: result.actionsExecuted,
                  videoPath: result.videoPath,
                  screenshotPath: firstScreenshot,
                });
              } else if (result.status === 'failed') {
                await browserResultRepository.markFailed(browserResult.id, {
                  durationMs: result.duration,
                  actionsTotal: actionCount,
                  actionsExecuted: result.actionsExecuted,
                  actionsFailed: result.actionsFailed,
                  actionsSkipped: result.actionsSkipped,
                  errorMessage: result.errorMessage ?? 'Unknown error',
                  errorActionId: result.errorActionId,
                  videoPath: result.videoPath,
                  screenshotPath: firstScreenshot,
                });
              } else {
                await browserResultRepository.update(browserResult.id, {
                  status: 'cancelled',
                  completedAt: new Date(),
                  durationMs: result.duration,
                });
              }
            }

            return {
              browser,
              browserResultId: browserResult?.id ?? '',
              status: result.status,
              duration: result.duration,
              actionsExecuted: result.actionsExecuted,
              actionsFailed: result.actionsFailed,
              assertionsTotal: result.assertionsTotal,
              assertionsPassed: result.assertionsPassed,
              assertionsFailed: result.assertionsFailed,
              errorMessage: result.errorMessage,
              videoPath: result.videoPath,
              screenshotPaths: result.screenshotPaths,
            };
          } catch (error) {
            const errorMessage = error instanceof Error ? error.message : 'Unknown error';

            if (browserResult) {
              await browserResultRepository.markFailed(browserResult.id, {
                durationMs: Date.now() - attemptStartTime,
                actionsTotal: actionCount,
                actionsExecuted: 0,
                actionsFailed: 0,
                errorMessage,
              });
            }

            return {
              browser,
              browserResultId: browserResult?.id ?? '',
              status: 'error' as const,
              duration: Date.now() - attemptStartTime,
              actionsExecuted: 0,
              actionsFailed: 0,
              errorMessage,
            };
          }
        };

        // Execute browsers in parallel or sequential
        if (parallelBrowsers && browsersToRun.length > 1) {
          const results = await Promise.all(browsersToRun.map(executeBrowser));
          browserRunResults.push(...results);
        } else {
          for (const browser of browsersToRun) {
            const result = await executeBrowser(browser);
            browserRunResults.push(result);
          }
        }

        const totalDuration = Date.now() - attemptStartTime;
        const allPassed = browserRunResults.every((r) => r.status === 'passed');
        const anyCancelled = browserRunResults.some((r) => r.status === 'cancelled');
        const totalActionsExecuted = browserRunResults.reduce(
          (sum, r) => sum + r.actionsExecuted,
          0
        );
        const totalActionsFailed = browserRunResults.reduce((sum, r) => sum + r.actionsFailed, 0);
        const totalAssertionsTotal = browserRunResults.reduce(
          (sum, r) => sum + (r.assertionsTotal ?? 0),
          0
        );
        const totalAssertionsPassed = browserRunResults.reduce(
          (sum, r) => sum + (r.assertionsPassed ?? 0),
          0
        );
        const totalAssertionsFailed = browserRunResults.reduce(
          (sum, r) => sum + (r.assertionsFailed ?? 0),
          0
        );

        let overallStatus: 'passed' | 'failed' | 'cancelled';
        if (anyCancelled) {
          overallStatus = 'cancelled';
        } else if (allPassed) {
          overallStatus = 'passed';
        } else {
          overallStatus = 'failed';
        }

        return {
          overallStatus,
          totalDuration,
          totalActionsExecuted,
          totalActionsFailed,
          totalAssertionsTotal,
          totalAssertionsPassed,
          totalAssertionsFailed,
          firstError: browserRunResults.find((r) => r.errorMessage),
          browserRunResults,
          allBrowserActionResults,
        };
      };

      // ── Retry loop ──────────────────────────────────────────────
      let currentAttempt = 0;
      let lastResult = await executeAttempt(currentAttempt);

      while (
        lastResult.overallStatus === 'failed' &&
        currentAttempt < maxRetries &&
        !abortController.signal.aborted
      ) {
        currentAttempt++;
        console.log(
          `[Worker] Run ${runId} failed, retrying (attempt ${currentAttempt + 1}/${maxRetries + 1})...`
        );

        // Publish retry event
        await progressPublisher?.publishRunRetrying({
          runId,
          attempt: currentAttempt,
          maxRetries,
          previousStatus: 'failed',
        });

        // Update run with current retry attempt
        await runRepository.update(runId, {
          retryAttempt: currentAttempt,
          status: 'running',
        });

        // Clear previous attempt's action results and reset browser results
        await runRepository.deleteActionsByRunId(runId);
        await browserResultRepository.resetByRunId(runId, currentAttempt);

        // Brief pause before retry (2 seconds)
        await new Promise((resolve) => setTimeout(resolve, 2000));

        // Re-execute
        lastResult = await executeAttempt(currentAttempt);
      }
      // ── End retry loop ──────────────────────────────────────────

      clearInterval(cancellationCheckInterval);

      const totalDuration = Date.now() - startTime;
      const {
        overallStatus,
        totalActionsExecuted,
        totalActionsFailed,
        totalAssertionsTotal,
        totalAssertionsPassed,
        totalAssertionsFailed,
        firstError,
        browserRunResults,
        allBrowserActionResults,
      } = lastResult;

      // Update parent run with final results
      await runRepository.update(runId, {
        status: overallStatus,
        completedAt: new Date(),
        durationMs: totalDuration,
        retryAttempt: currentAttempt,
        actionsTotal: actionCount * browsersToRun.length,
        actionsExecuted: totalActionsExecuted,
        actionsFailed: totalActionsFailed,
        actionsSkipped: actionCount * browsersToRun.length - totalActionsExecuted,
        assertionsTotal: totalAssertionsTotal,
        assertionsPassed: totalAssertionsPassed,
        assertionsFailed: totalAssertionsFailed,
        errorMessage: firstError?.errorMessage,
        videoPath: browserRunResults.find((r) => r.videoPath)?.videoPath,
        screenshotPaths: browserRunResults.flatMap((r) => r.screenshotPaths ?? []),
      });

      // Action results are already persisted incrementally during execution.
      // Update screenshot paths that are only available after execution completes.
      for (const [, actionResults] of allBrowserActionResults) {
        if (actionResults && actionResults.length > 0) {
          for (const action of actionResults) {
            if (action.screenshotPath) {
              await runRepository
                .updateActionScreenshot(runId, action.actionId, action.screenshotPath)
                .catch(() => {
                  /* ignore */
                });
            }
          }
        }
      }

      // Update test's last run tracking
      await testRepository.updateLastRun(testId!, {
        lastRunId: runId,
        lastRunAt: new Date(),
        lastRunStatus: overallStatus,
      });

      // Compute flaky status for this test
      await computeFlakyStatus(testId!);

      // Publish run completed event
      await progressPublisher?.publishRunCompleted({
        runId,
        status: overallStatus,
        durationMs: totalDuration,
        actionsExecuted: totalActionsExecuted,
        actionsFailed: totalActionsFailed,
        actionsSkipped: actionCount * browsersToRun.length - totalActionsExecuted,
      });

      // Update schedule tracking if triggered by schedule
      const completedRun = await runRepository.findById(runId);
      if (completedRun?.scheduleId && (overallStatus === 'passed' || overallStatus === 'failed')) {
        await scheduleService.updateAfterRun(completedRun.scheduleId, runId, overallStatus);
      }

      // Dispatch webhook events (fire-and-forget)
      const multiBrowserWebhookScope = await getRunWebhookScope(runId, userId);
      webhookService?.dispatchScopedEvent(multiBrowserWebhookScope, 'run.completed', runId, {
        run: {
          id: runId,
          status: overallStatus,
          durationMs: totalDuration,
          actionsExecuted: totalActionsExecuted,
          actionsFailed: totalActionsFailed,
        },
        test: testId ? { id: testId, name: testRecord.name } : null,
      });
      if (overallStatus === 'passed' || overallStatus === 'failed') {
        webhookService?.dispatchScopedEvent(
          multiBrowserWebhookScope,
          `run.${overallStatus}`,
          runId,
          {
            run: {
              id: runId,
              status: overallStatus,
              durationMs: totalDuration,
              actionsExecuted: totalActionsExecuted,
              actionsFailed: totalActionsFailed,
            },
            test: testId ? { id: testId, name: testRecord.name } : null,
          }
        );
      }

      await job.updateProgress(100);

      // Check if parent suite run should be completed
      await checkAndUpdateParentSuiteRun(runId);

      return {
        runId,
        status: overallStatus,
        duration: totalDuration,
        actionsExecuted: totalActionsExecuted,
        actionsFailed: totalActionsFailed,
        errorMessage: firstError?.errorMessage,
        browserResults: browserRunResults,
      };
    } catch (error) {
      clearInterval(cancellationCheckInterval);

      const duration = Date.now() - startTime;
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      const errorStack = error instanceof Error ? error.stack : undefined;
      const isCancelled = errorMessage.startsWith('CANCELLED:');

      // Cancel any pending browser results
      await browserResultRepository.cancelByRunId(runId);

      await runRepository.update(runId, {
        status: isCancelled ? 'cancelled' : 'failed',
        completedAt: new Date(),
        durationMs: duration,
        errorMessage: isCancelled ? 'Run cancelled by user' : errorMessage,
        errorStack: isCancelled ? undefined : errorStack,
      });

      if (isCancelled) {
        await progressPublisher?.publishRunCompleted({
          runId,
          status: 'cancelled',
          durationMs: duration,
          actionsExecuted: 0,
          actionsFailed: 0,
          actionsSkipped: 0,
        });
      } else {
        await progressPublisher?.publishRunError({
          runId,
          errorMessage,
          errorStack,
        });
      }

      // Update schedule tracking if triggered by schedule
      if (!isCancelled) {
        const failedRun = await runRepository.findById(runId);
        if (failedRun?.scheduleId) {
          await scheduleService.updateAfterRun(failedRun.scheduleId, runId, 'failed');
        }
      }

      // Dispatch webhook events (fire-and-forget)
      const testRunFinalStatus = isCancelled ? 'cancelled' : 'failed';
      const testWebhookScope = await getRunWebhookScope(runId, userId);
      webhookService?.dispatchScopedEvent(testWebhookScope, 'run.completed', runId, {
        run: { id: runId, status: testRunFinalStatus, durationMs: duration },
      });
      if (isCancelled) {
        webhookService?.dispatchScopedEvent(testWebhookScope, 'run.cancelled', runId, {
          run: { id: runId, status: 'cancelled', durationMs: duration },
        });
      } else {
        webhookService?.dispatchScopedEvent(testWebhookScope, 'run.failed', runId, {
          run: { id: runId, status: 'failed', durationMs: duration, errorMessage },
        });
      }

      // Check if parent suite run should be completed
      await checkAndUpdateParentSuiteRun(runId);

      return {
        runId,
        status: isCancelled ? 'cancelled' : 'error',
        duration,
        actionsExecuted: 0,
        actionsFailed: 0,
        errorMessage: isCancelled ? 'Run cancelled by user' : errorMessage,
      };
    }
  }

  // Main processor function
  return async (job: Job<TestRunJobData>): Promise<TestRunJobResult> => {
    const { runId } = job.data;
    const runType = job.data.runType ?? 'recording';

    // Create abort controller for cancellation support
    const abortController = new AbortController();

    // Periodic cancellation check (every 2 seconds)
    const cancellationCheckInterval = setInterval(async () => {
      try {
        const run = await runRepository.findById(runId);
        if (run?.status === 'cancelled') {
          console.log(`[Worker] Run ${runId} was cancelled, aborting...`);
          abortController.abort('CANCELLED: Run was cancelled by user');
          return;
        }

        if (run && run.status !== 'queued' && run.status !== 'running') {
          console.log(
            `[Worker] Run ${runId} moved to terminal status '${run.status}', aborting active execution...`
          );
          abortController.abort(`ABORTED: Run status changed to ${run.status}`);
        }
      } catch {
        // Ignore errors during cancellation check
      }
    }, 2000);

    // Route to appropriate processor based on run type
    if (runType === 'test') {
      return processTestRun(job, abortController, cancellationCheckInterval);
    }

    // Default: legacy recording-based run
    return processRecordingRun(job, abortController, cancellationCheckInterval);
  };
}
