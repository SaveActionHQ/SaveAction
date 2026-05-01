# Auth Replay Fix Todo

## Suggested Issue Title

Fix auth replay misclassification and protected-route auto-navigation after failed login

## Branch

- `fix/auth-replay-submit-gating`

## Goal

Make auth-related replay safe and deterministic.

The runner must not treat a login flow as successful just because a click happened or a transient redirect occurred. It must classify submit intent correctly, wait for the real final outcome, and avoid forcing protected-page navigation when authentication has not been proven.

## Root Cause Summary

- Navigation classification is too narrow and relies too heavily on literal `submit` actions.
- Auth replay does not apply a strong success/failure gate after submit.
- Page auto-correction can force navigation toward recorded protected URLs even when login failed.
- Regression coverage is missing for repeated input snapshots and failed-auth redirect behavior.

## Todo List

### 1. Tighten submit classification

- [ ] Update navigation classification so submit-like click actions are treated as auth/form-submit candidates.
- [ ] Use click metadata during classification, including `clickType`, `clickIntent`, and `context.navigationIntent`.
- [ ] Preserve existing behavior for normal link clicks and non-auth redirects.
- [ ] Add unit coverage for click-driven submit classification.

### 2. Add auth outcome gating after submit

- [ ] Add a dedicated post-submit evaluation path for auth pages.
- [ ] Classify the final stable result as one of: authenticated success, inline error, still on login page, redirect back to login.
- [ ] Prefer final stable URL and visible page state over transient intermediate redirects.
- [ ] Fail early with a clear replay error when auth does not succeed.

### 3. Stop forced protected navigation after uncertain auth

- [ ] Prevent follow-up protected navigation from executing when the previous auth step is unresolved or failed.
- [ ] Ensure navigation actions immediately after auth submit are treated as observed outcomes, not blind browser instructions.
- [ ] Keep non-auth navigation flows working as they do today.

### 4. Restrict page auto-correction around auth flows

- [ ] Block or heavily limit generic page auto-correction immediately after auth submit.
- [ ] Avoid `goto` recovery into protected routes when auth state is not confirmed.
- [ ] Keep auto-correction available for non-auth recovery cases.

### 5. Add regression tests

- [ ] Add a runner test proving repeated same-field input snapshots end at the exact final value.
- [ ] Add a runner test proving failed login does not trigger forced protected navigation.
- [ ] Add a runner test proving auth redirect bounce is treated as failure, not success.
- [ ] Add a runner test proving inline login error stops the flow with a precise diagnostic.

### 6. Validate the fix

- [ ] Run focused core runner unit tests.
- [ ] Run focused core integration tests for input and submit/navigation behavior.
- [ ] If the exact MosquePay recording is available, replay it as a final proof check.
- [ ] Verify logs clearly show auth outcome classification.

## Acceptance Criteria

- The runner recognizes submit intent from both `submit` actions and submit-like clicks.
- A failed login cannot silently continue into protected-route replay.
- A transient redirect that settles back on login is reported as auth failure.
- Repeated input snapshots on the same field still produce the exact final field value.
- The fix is covered by regression tests in `packages/core/src/runner`.

## Implementation Notes

- Keep the change localized to the core runner and nearby tests.
- Do not weaken existing navigation recovery for unrelated flows.
- Do not rely on site-specific MosquePay selectors for the generic fix.
- Prefer explicit runner state for auth submit handling over heuristic-only URL correction.