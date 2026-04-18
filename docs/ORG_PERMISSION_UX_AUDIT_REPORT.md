# Organization Permission UX Audit Report

## Scope

This pass focused on the permission and navigation issues reproduced in the running web app during owner/member browser testing, especially around organization pages, project settings, and organization API token UX.

## Issues Fixed

### 1. Organization admin tabs were exposed to members

- Members could reach organization-level `API Tokens`, `Invitations`, and `Settings` UI even though those actions are admin-only.
- The organization detail page now only renders `Projects` and `Members` for non-admin roles.
- Direct links such as `/organizations/rightbiz?tab=tokens` and `/organizations/rightbiz?tab=invitations` are normalized back to an allowed tab instead of leaving the user on a broken screen.

### 2. Organization API token page produced a 403 loop/toast storm

- The org token page used a fresh inline `organization` object on every render, which made the token loader unstable.
- Initial load failures were surfaced through repeated error toasts, creating a visible loop for non-admin users.
- The token page now keys its loading logic off a stable `organizationId`, stores initial load errors inline, clears invalid token state, and offers an explicit retry action instead of repeated toasts.

### 3. Organization project access badges were misleading

- Shared organization projects could display `owner` for members because the UI fell back to `owner` when `accessRole` was absent.
- Project access labels now avoid that fallback and instead use organization-role fallback data when needed.
- This was applied both on the organization detail page and on the global projects page.

### 4. Project settings were exposed to members

- Members could open project settings directly and see editable fields plus the delete-project danger zone.
- The project settings page now renders a restricted-access state for non-managers.
- Desktop and mobile project navigation now hide `Project Settings` unless the current user can actually manage the project.

### 5. Owner/admin access was preserved after the restriction fix

- Some org-scoped project payloads do not consistently include `project.accessRole`.
- The new permission guard was updated to fall back to the viewer's organization role, so org owners/admins still retain access to project settings and settings navigation when project-level role data is incomplete.

### 6. Member-only organization project UX was tightened

- Non-admin members no longer see organization project creation affordances that they cannot successfully use.
- Empty-state copy was adjusted so members are not prompted toward admin-only actions.

## Files Updated

- `packages/web/src/components/organizations/organization-detail-page.tsx`
- `packages/web/src/components/settings/api-tokens.tsx`
- `packages/web/src/lib/utils.ts`
- `packages/web/src/app/(global)/projects/page.tsx`
- `packages/web/src/app/(project)/projects/[projectSlug]/settings/page.tsx`
- `packages/web/src/components/layout/project-sidebar.tsx`
- `packages/web/src/components/layout/project-mobile-nav.tsx`

## Validation Performed

### Static verification

- Ran `npx tsc --noEmit` in `packages/web` successfully after the changes.
- Ran ESLint directly on the touched web files successfully.
- Note: `packages/web/package.json` still defines `lint` as `next lint`, which currently fails under the repo's Next 16 setup. That script issue predates this permission UX pass.

### Browser verification

Verified as **member**:

- `/organizations/rightbiz` shows only `Projects` and `Members`
- `/organizations/rightbiz?tab=tokens` redirects back to an allowed tab instead of showing token errors
- `/organizations/rightbiz?tab=invitations` redirects back to an allowed tab
- organization project access shows `member` instead of `owner`
- `/projects/rightbiz-web/settings` shows a restricted-access card instead of editable settings
- `/projects` shows the org project access as `member`

Verified as **owner**:

- `/organizations/rightbiz?tab=tokens` still shows full token management UI
- `/projects/rightbiz-web/settings` still shows the editable settings form and delete controls
- project sidebar still includes `Project Settings` for the authorized owner flow

## Remaining Risks / Follow-up

This pass intentionally focused on the web permission UX and the reproduced org token loop. It did **not** resolve the broader backend org-awareness gaps previously identified in repository/service-level paths such as tests, suites, runs, schedules, recordings, and dashboard aggregation. Those still need a deeper API authorization audit before treating the org model as fully launch-ready.

## Outcome

The reproduced permission UX defects are now fixed at the UI layer, the org token loop is removed, members no longer see broken admin surfaces, and owner/admin flows remain functional after the permission tightening.