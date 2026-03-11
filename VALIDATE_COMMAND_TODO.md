# Validate Command Implementation - TODO List

**Feature**: Issue #11 - Implement validate Command  
**Assignee**: AI Agent  
**Status**: Ready to Start  
**Estimated Time**: 4-6 hours

---

## 📋 Implementation Checklist

### Phase 1: Core Implementation (2 hours)

#### ✅ Step 1: Create validate.ts Command File

- [ ] Create file: `packages/cli/src/commands/validate.ts`
- [ ] Add imports: RecordingParser, Recording type, Zod, fs modules
- [ ] Implement `validate()` main function
  - [ ] Add file existence check
  - [ ] Add file extension validation
  - [ ] Add file size check with 50MB hard limit
  - [ ] Add RecordingParser.parseFile() call with try/catch
  - [ ] Add semantic validation call
  - [ ] Add console output logic
  - [ ] Add JSON output logic

#### ✅ Step 2: Implement Helper Functions

- [ ] Implement `getBasename()` - cross-platform path handling
- [ ] Implement `getFileExtension()` - extract file extension
- [ ] Implement `formatFileSize()` - human-readable size formatting
- [ ] Implement `extractErrors()` - parse Zod/SyntaxError/Error
- [ ] Implement `displayErrors()` - console error output
- [ ] Implement `outputJSON()` - JSON output formatter
- [ ] Implement `displaySuccess()` - console success output
- [ ] Implement `performSemanticValidation()` - additional checks

#### ✅ Step 3: Register Command in CLI

- [ ] Open file: `packages/cli/src/cli.ts`
- [ ] Import validate function: `import { validate } from './commands/validate.js';`
- [ ] Register command with Commander.js
  - [ ] Add `.command('validate <file>')`
  - [ ] Add `.description('Validate recording file structure without running it')`
  - [ ] Add `.option('--verbose', 'Show detailed validation information', false)`
  - [ ] Add `.option('--json', 'Output validation result as JSON', false)`
  - [ ] Add `.action(validate)`

#### ✅ Step 4: Build and Manual Test

- [ ] Run: `pnpm build --filter=@saveaction/cli`
- [ ] Test with valid file: `node packages/cli/bin/saveaction.js validate test_1768467712498.json`
- [ ] Test with invalid file: `node packages/cli/bin/saveaction.js validate fake.json`
- [ ] Test with wrong extension: `node packages/cli/bin/saveaction.js validate README.md`
- [ ] Test verbose flag: `node packages/cli/bin/saveaction.js validate test_1768467712498.json --verbose`
- [ ] Test JSON flag: `node packages/cli/bin/saveaction.js validate test_1768467712498.json --json`

---

### Phase 2: Testing (2 hours)

#### ✅ Step 5: Create Test File

- [ ] Create file: `packages/cli/src/commands/validate.test.ts`
- [ ] Add imports: vitest, validate, zod, fs, path, Recording type
- [ ] Set up test fixtures directory handling
- [ ] Set up beforeEach: create test directory, mock process.exit and console
- [ ] Set up afterEach: clean up test directory, restore mocks

#### ✅ Step 6: Implement Test Helpers

- [ ] Implement `createValidRecording()` - factory for valid test data
- [ ] Implement `createInvalidRecording()` - factory for invalid test data
- [ ] Implement `writeTestFile()` - write JSON to test directory

#### ✅ Step 7: Write File Validation Tests (6 tests)

- [ ] Test: should reject non-existent file
- [ ] Test: should reject non-JSON file extension
- [ ] Test: should warn for files > 10MB
- [ ] Test: should reject files > 50MB (hard limit)
- [ ] Test: should handle permission errors gracefully
- [ ] Test: should handle binary files (non-UTF-8) gracefully

#### ✅ Step 8: Write JSON Parsing Tests (4 tests)

- [ ] Test: should reject invalid JSON syntax
- [ ] Test: should reject empty file
- [ ] Test: should reject empty object {}
- [ ] Test: should provide position info for syntax errors

#### ✅ Step 9: Write Schema Validation Tests (10 tests)

- [ ] Test: should validate correct recording
- [ ] Test: should reject missing id field
- [ ] Test: should reject missing testName field
- [ ] Test: should reject missing url field
- [ ] Test: should reject missing version field
- [ ] Test: should reject invalid URL format
- [ ] Test: should reject invalid viewport dimensions
- [ ] Test: should reject missing actions array
- [ ] Test: should accept empty actions array (with warning)
- [ ] Test: should reject non-array actions

#### ✅ Step 10: Write Output Format Tests (5 tests)

- [ ] Test: should show success message for valid recording
- [ ] Test: should display recording details on success
- [ ] Test: should show verbose field list with --verbose
- [ ] Test: should output JSON format with --json
- [ ] Test: should format Zod errors user-friendly

#### ✅ Step 11: Write Edge Case Tests (4 tests)

- [ ] Test: should handle very large recordings (1000+ actions)
- [ ] Test: should handle Unicode in field values
- [ ] Test: should handle old schema versions
- [ ] Test: should handle missing optional fields

#### ✅ Step 12: Write Error Handling Tests (4 tests)

- [ ] Test: should exit with code 1 on validation failure
- [ ] Test: should exit with code 0 on validation success
- [ ] Test: should exit with code 1 on parsing errors
- [ ] Test: should exit with code 1 on files exceeding 50MB

#### ✅ Step 13: Run Tests and Verify Coverage

- [ ] Run: `cd packages/cli && pnpm exec vitest run`
- [ ] Run: `pnpm exec vitest run --coverage`
- [ ] Verify: validate.ts has 90%+ line coverage
- [ ] Verify: All branches covered
- [ ] Fix any failing tests

---

### Phase 3: Documentation (1 hour)

#### ✅ Step 14: Create Command Documentation

- [ ] Create file: `docs/VALIDATE_COMMAND.md`
- [ ] Add Overview section
- [ ] Add Usage section with examples
- [ ] Add Options documentation (--verbose, --json)
- [ ] Add Validation Checks section
- [ ] Add Output Formats section
- [ ] Add Error Messages reference
- [ ] Add Exit Codes documentation

#### ✅ Step 15: Update README.md

- [ ] Add validate command to CLI Commands section
- [ ] Add basic usage example
- [ ] Add verbose flag example
- [ ] Add JSON output example

#### ✅ Step 16: Update CHANGELOG.md

- [ ] Add entry under [Unreleased]
- [ ] List all features added
- [ ] Mention 90%+ test coverage

#### ✅ Step 17: Update TASKS.md

- [ ] Change status from `⏳ TODO` to `✅ DONE`
- [ ] Add completion notes

---

### Phase 4: Quality Assurance (1 hour)

#### ✅ Step 18: Code Review

- [ ] Check all imports use `.js` extensions (intra-package)
- [ ] Remove any console.log() debug statements
- [ ] Remove any TODO comments
- [ ] Add JSDoc comments on public functions
- [ ] Verify error messages are user-friendly
- [ ] Check no hardcoded file paths
- [ ] Verify cross-platform path handling

#### ✅ Step 19: Linting and Formatting

- [ ] Run: `pnpm lint`
- [ ] Fix any ESLint errors
- [ ] Verify Prettier formatting
- [ ] Run: `pnpm build`
- [ ] Verify TypeScript strict mode compliance

#### ✅ Step 20: Performance Testing

- [ ] Create large test file (1000+ actions)
- [ ] Run: `time node packages/cli/bin/saveaction.js validate large_test.json`
- [ ] Verify: < 200ms for 1000 actions

#### ✅ Step 21: Cross-Platform Testing

- [ ] Test on Windows (Git Bash)
- [ ] Test with Windows path (C:\Users\...)
- [ ] Test with Unix path (/home/...)
- [ ] Verify path handling works correctly

#### ✅ Step 22: Full Test Suite

- [ ] Run: `pnpm test` (all packages)
- [ ] Verify: All existing tests still pass
- [ ] Verify: No breaking changes

---

### Phase 5: Git Workflow (30 minutes)

#### ✅ Step 23: Stage and Commit

- [ ] Run: `git status`
- [ ] Stage: `git add packages/cli/src/commands/validate.ts`
- [ ] Stage: `git add packages/cli/src/commands/validate.test.ts`
- [ ] Stage: `git add packages/cli/src/cli.ts`
- [ ] Stage: `git add docs/VALIDATE_COMMAND.md`
- [ ] Stage: `git add README.md`
- [ ] Stage: `git add CHANGELOG.md`
- [ ] Stage: `git add TASKS.md`
- [ ] Commit with conventional commit message
- [ ] Verify commit message format

#### ✅ Step 24: Push and Create PR

- [ ] Run: `git push origin feature/validate-command`
- [ ] Create PR on GitHub
- [ ] Fill PR description with template
- [ ] Add screenshots of console output
- [ ] Link to Issue #11
- [ ] Request review

---

## 📊 Progress Tracking

**Total Tasks**: 96  
**Completed**: 0  
**In Progress**: 0  
**Remaining**: 96

**Estimated Time**: 4-6 hours  
**Time Spent**: 0 hours

---

## 🎯 Success Metrics

- [ ] All 28-32 tests passing
- [ ] 90%+ code coverage achieved
- [ ] No ESLint warnings
- [ ] Build succeeds
- [ ] Performance < 200ms for typical files
- [ ] Works on Windows, Linux, Mac
- [ ] All documentation updated
- [ ] PR approved and merged

---

## 🚨 Blockers

None identified. Ready to start.

---

## 📝 Notes

- Remember to test with real recording files from workspace
- Use `test_1768467712498.json` as primary test file
- Keep commits atomic and well-described
- Run full test suite before pushing
- Verify CI passes before requesting review
