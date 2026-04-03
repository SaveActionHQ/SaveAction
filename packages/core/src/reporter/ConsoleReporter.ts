import type { Action } from '../types/index.js';
import { isDialogAction, isDragDropAction, isFileUploadAction } from '../types/index.js';
import type { Reporter, RunResult } from '../types/runner.js';

/**
 * Enhanced console reporter with detailed error context
 */
export class ConsoleReporter implements Reporter {
  onStart(recording: { testName: string; actionsTotal: number }): void {
    console.log(`\n🎬 Starting test: ${recording.testName}`);
    console.log(`📊 Total actions: ${recording.actionsTotal}\n`);
  }

  onActionStart(action: Action, index: number): void {
    const timing = action.timestamp ? ` (at ${(action.timestamp / 1000).toFixed(1)}s)` : '';

    if (isDialogAction(action)) {
      const preview = action.message?.substring(0, 40) ?? '';
      const truncated = action.message && action.message.length > 40 ? '...' : '';
      console.log(
        `⏳ [${index}] Expecting ${action.dialogType} dialog("${preview}${truncated}")${timing}...`
      );
      return;
    }

    if (isFileUploadAction(action)) {
      const fileCount = action.files?.length ?? 0;
      const fileNames = action.files?.map((f) => f.name).join(', ') ?? '';
      const preview = fileNames.length > 40 ? fileNames.substring(0, 40) + '...' : fileNames;
      console.log(
        `⏳ [${index}] Uploading ${fileCount} file${fileCount !== 1 ? 's' : ''}: ${preview}${timing}...`
      );
      return;
    }

    if (isDragDropAction(action)) {
      const dragLabel = action.dragType === 'native' ? 'Native drag' : 'Pointer drag';
      console.log(
        `⏳ [${index}] ${dragLabel} <${action.sourceTagName}> → <${action.targetTagName}>${timing}...`
      );
      return;
    }

    console.log(`⏳ [${index}] Executing ${action.type}${timing}...`);
  }

  onActionSuccess(action: Action, index: number, duration: number): void {
    let strategyInfo = '';

    // Phase 2: Show which selector strategy was used
    if (action.selectors && action.selectors.length > 0) {
      const primaryStrategy = action.selectors[0].strategy;
      strategyInfo = ` [${primaryStrategy}]`;
    }

    if (isDialogAction(action)) {
      const response = action.response === 'accept' ? 'Accepted' : 'Dismissed';
      const promptInfo = action.promptValue ? ` with "${action.promptValue}"` : '';
      console.log(
        `✅ [${index}] ${action.dialogType} dialog → ${response}${promptInfo} (${duration}ms)`
      );
      return;
    }

    if (isFileUploadAction(action)) {
      const fileCount = action.files?.length ?? 0;
      const fileNames = action.files?.map((f) => f.name).join(', ') ?? '';
      const preview = fileNames.length > 40 ? fileNames.substring(0, 40) + '...' : fileNames;
      console.log(
        `✅ [${index}] file-upload → ${fileCount} file${fileCount !== 1 ? 's' : ''}: ${preview} (${duration}ms)`
      );
      return;
    }

    if (isDragDropAction(action)) {
      const dragLabel = action.dragType === 'native' ? 'native drag' : 'pointer drag';
      console.log(
        `✅ [${index}] drag-drop [${dragLabel}] <${action.sourceTagName}> → <${action.targetTagName}> (${duration}ms)`
      );
      return;
    }

    console.log(`✅ [${index}] ${action.type}${strategyInfo} completed (${duration}ms)`);
  }

  /**
   * Phase 2: Handle skipped actions
   */
  onActionSkipped(action: Action, index: number, reason: string): void {
    console.log(`⏭️  [${index}] ${action.type} skipped (${reason})`);
  }

  onActionError(action: Action, index: number, error: Error): void {
    console.error(`❌ [${index}] ${action.type} failed: ${error.message}`);
  }

  onComplete(result: RunResult): void {
    const duration = (result.duration / 1000).toFixed(2);
    console.log(`\n${'='.repeat(50)}`);

    if (result.status === 'success') {
      console.log(`✅ Test completed successfully!`);
    } else if (result.status === 'partial') {
      console.log(`⚠️  Test partially completed with errors`);
    } else {
      console.log(`❌ Test failed`);
    }

    const timingMode = result.timingEnabled ? 'realistic timing' : 'instant mode';

    console.log(`\n📊 Summary:`);
    console.log(`   Duration: ${duration}s (${timingMode})`);
    console.log(`   Total actions: ${result.actionsTotal}`);
    console.log(`   Executed: ${result.actionsExecuted}`);
    console.log(`   Failed: ${result.actionsFailed}`);

    // Phase 2: Show skipped actions
    if (result.skippedActions && result.skippedActions.length > 0) {
      console.log(`   Skipped: ${result.skippedActions.length} (optional actions)`);
    }

    if (result.errors.length > 0) {
      console.log(`\n🐛 Errors:`);
      result.errors.forEach((error, index) => {
        console.log(`   ${index + 1}. [${error.actionId}] ${error.error}`);
      });

      // Add helpful suggestions
      console.log(`\n💡 Troubleshooting tips:`);
      console.log(`   - Run with --headless false to observe browser behavior`);
      console.log(`   - Check if earlier actions completed as expected`);
      console.log(`   - Increase timeout with --timeout 60000 if elements load slowly`);
      console.log(`   - Review failed action selectors for accuracy`);
    }

    if (result.video) {
      console.log(`\n🎥 Video: ${result.video}`);
    }

    console.log(`${'='.repeat(50)}\n`);
  }
}
