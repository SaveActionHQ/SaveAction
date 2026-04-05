# Team / Organization Support — Implementation Plan

> **Created:** April 5, 2026  
> **Status:** ⏳ TODO  
> **Estimated Effort:** 5.5–8 days  
> **Roadmap Reference:** Step 12 in `roadto_be_real_e2e_platform.md`

---

## Overview

Add optional team/organization support to SaveAction. Organizations are opt-in — users continue to work solo with their personal projects by default. Creating an org and moving or assigning projects to it is a deliberate choice.

**Design philosophy:** Match GitHub/OneSignal model — personal workspace always exists, orgs are layered on top.

---

## Will This Break Existing Functionality?

**No — fully backward compatible by design.**

- `orgId` on `projects` is **nullable** — all existing projects keep `orgId = NULL`
- Permission check becomes an OR: `userId match (personal) OR org membership` — solo users always hit the first branch
- Everything below `projects` (`tests`, `suites`, `runs`, `schedules`, `recordings`) is already scoped by `projectId` — **zero changes needed there**
- Existing API clients, CLI, and integrations are unaffected

The only files that change in existing code are `ProjectRepository` (query update) and `ProjectService` (access check logic).

---

## Ownership Model

```
User account (always exists)
  └── Personal projects  (userId set, orgId = NULL)

Organization (optional, created separately)
  └── Members with roles  (owner / admin / member / viewer)
  └── Org projects        (orgId set, shared with all members who have access)
```

**Permission check logic:**
```
Access to a project if:
  project.orgId IS NULL AND project.userId = currentUser
  OR
  project.orgId IS NOT NULL AND currentUser is a member of that org
```

---

## Part 1: API — 3–4 days

### 1a. Database Schema (3 migrations)

**New table: `organizations`**
```ts
{
  id:        uuid PK,
  name:      varchar(255) NOT NULL,
  slug:      varchar(255) UNIQUE NOT NULL,
  ownerId:   uuid FK → users.id,
  plan:      varchar(50) DEFAULT 'free',
  createdAt: timestamp,
  updatedAt: timestamp,
  deletedAt: timestamp (soft delete)
}
```

**New table: `org_members`**
```ts
{
  id:       uuid PK,
  orgId:    uuid FK → organizations.id ON DELETE CASCADE,
  userId:   uuid FK → users.id ON DELETE CASCADE,
  role:     enum('owner', 'admin', 'member', 'viewer') NOT NULL,
  joinedAt: timestamp,
  UNIQUE(orgId, userId)
}
```

**Alter table: `projects`**
```ts
// Add nullable column — existing rows stay NULL (personal projects)
orgId: uuid FK → organizations.id ON DELETE CASCADE  NULL DEFAULT NULL
```

### 1b. New Files

| File | Purpose |
|------|---------|
| `src/db/schema/organizations.ts` | Drizzle table definitions for `organizations` + `org_members` |
| `src/repositories/OrgRepository.ts` | CRUD for organizations |
| `src/repositories/OrgMemberRepository.ts` | Member list, add, update role, remove |
| `src/services/OrgService.ts` | Business logic: create/update/delete org, member limits, role validation |
| `src/routes/orgs.ts` | REST routes (see below) |

### 1c. API Routes

```
POST   /api/v1/orgs                        Create organization
GET    /api/v1/orgs                        List orgs the current user belongs to
GET    /api/v1/orgs/:orgId                 Get org details
PATCH  /api/v1/orgs/:orgId                 Update org (name, slug)
DELETE /api/v1/orgs/:orgId                 Delete org (owner only)

GET    /api/v1/orgs/:orgId/members         List members
POST   /api/v1/orgs/:orgId/invites         Invite member by email
PATCH  /api/v1/orgs/:orgId/members/:userId Update member role
DELETE /api/v1/orgs/:orgId/members/:userId Remove member

POST   /api/v1/invites/:token/accept       Accept org invite
POST   /api/v1/invites/:token/decline      Decline org invite (or cancel via GET link)
```

**Note:** Invite flow reuses the existing `EmailService` (same infra as password reset tokens) — saves ~half the work.

### 1d. Modified Existing Files

| File | Change |
|------|--------|
| `ProjectRepository.ts` | `findById` and `list` queries: add LEFT JOIN `org_members` for the OR-access check |
| `ProjectService.ts` | Replace simple `userId` check with `requireProjectAccess()` helper |
| `ProjectService.ts` | `createProject()` accepts optional `orgId`; `moveProject()` new method to transfer ownership to/from org |
| `db/schema/projects.ts` | Add `orgId` nullable column + FK |
| `db/schema/index.ts` | Export new tables |
| `app.ts` | Register `orgs` route plugin |

### 1e. Tests

- `OrgRepository.test.ts` — ~20 unit tests
- `OrgService.test.ts` — ~25 unit tests
- `orgs.test.ts` (routes) — ~20 unit tests
- Integration test updates for `ProjectRepository` (now needs OR logic coverage)
- Existing project route tests — must still pass (personal project path unchanged)

---

## Part 2: Web UI — 2–3 days

### 2a. Org Context (Global State)

Store selected workspace context in a cookie or `localStorage`:
- Value: `"personal"` (default) or an `orgId`
- Read in the global layout; project list + creation filtered by context
- No URL restructuring — context is a filter, not part of the route

### 2b. New/Modified Components

| Component | What |
|-----------|------|
| `global-sidebar.tsx` | Replace static nav with org switcher dropdown: Personal / Org A / Org B / + Create org |
| `components/orgs/org-switcher.tsx` | New dropdown component (shadcn Popover + Command) |
| `app/(global)/projects/page.tsx` | Filter project list by selected workspace context |
| `app/(global)/orgs/new/page.tsx` | Create org form |
| `app/(global)/settings/orgs/page.tsx` | Org settings: rename, delete, manage members, invite |
| `app/invites/[token]/page.tsx` | Accept/decline invite page (no auth required for viewing, auth required for accepting) |
| `components/orgs/member-table.tsx` | Table with role selector per member + remove button |
| `components/orgs/invite-dialog.tsx` | Invite by email dialog |

### 2c. API Client (`src/lib/api.ts`)

Add methods:
- `getOrgs()` → list user's orgs
- `createOrg(data)` → create org
- `updateOrg(orgId, data)` → update
- `deleteOrg(orgId)` → delete
- `getOrgMembers(orgId)` → list
- `inviteMember(orgId, email, role)` → invite
- `updateMemberRole(orgId, userId, role)` → update
- `removeMember(orgId, userId)` → remove
- `acceptInvite(token)` / `declineInvite(token)` → invite response

---

## Part 3: Browser Extension — 0.5–1 day

The extension popup's upload flow has a project dropdown. This is the **only part that needs changing** — no recording logic, no content script, no background script modifications.

### 3a. What Changes

1. On popup open, call `GET /api/v1/orgs` (via `PlatformClient`)
2. **If user has no orgs** → nothing changes, current UX preserved 100%
3. **If user has orgs** → show a "Workspace" `<select>` above the existing project dropdown
   - Options: Personal / Org A / Org B
   - When changed: refetch projects filtered to that workspace
4. Add `getOrgs()` to `PlatformClient`

### 3b. Files Changed

| File | Change |
|------|--------|
| `src/platform/PlatformClient.ts` | Add `getOrgs()` method — `GET /api/v1/orgs` |
| Extension popup HTML/JS | Add workspace selector above project selector |

### 3c. What Does NOT Change

- Content scripts
- Background script
- Recording logic
- Action types
- Event listeners
- Manifest permissions

---

## Move / Assign Project to Org

Users can move an existing personal project into an org, or move it back to personal:

**API:** `PATCH /api/projects/:id` — accept `orgId` (nullable) in the update payload  
**Web:** "Move to Organization" option in the project settings or kebab menu  
**Rule:** Only the project owner (or org admin/owner) can move a project

---

## Role Permissions Matrix

| Action | Viewer | Member | Admin | Owner |
|--------|--------|--------|-------|-------|
| View projects/tests/runs | ✅ | ✅ | ✅ | ✅ |
| Create tests/runs | ❌ | ✅ | ✅ | ✅ |
| Delete tests/runs | ❌ | ❌ | ✅ | ✅ |
| Create/delete projects | ❌ | ❌ | ✅ | ✅ |
| Invite members | ❌ | ❌ | ✅ | ✅ |
| Update member roles | ❌ | ❌ | ✅ | ✅ |
| Remove members | ❌ | ❌ | ✅ | ✅ |
| Update org settings | ❌ | ❌ | ✅ | ✅ |
| Delete org | ❌ | ❌ | ❌ | ✅ |

Initial implementation can simplify to **write access = admin+owner, read = all members** and refine roles later.

---

## Implementation Order

1. **DB migrations** (organizations, org_members, orgId on projects) — run `pnpm db:generate` + `pnpm db:migrate`
2. **OrgRepository + OrgMemberRepository** + unit tests
3. **OrgService** + unit tests  
4. **Org routes** (CRUD + invite flow)
5. **ProjectRepository / ProjectService** update (OR-access check)
6. Verify all existing project tests still pass
7. **Web UI** — org switcher → project filter → org settings page → invite accept page
8. **Extension** — workspace selector in popup
9. Integration tests for org-scoped project access

---

## Effort Summary

| Package | Effort |
|---------|--------|
| API (schema + repos + services + routes + tests) | 3–4 days |
| Web UI (switcher + settings + invite page) | 2–3 days |
| Browser Extension (popup workspace selector) | 0.5–1 day |
| **Total** | **5.5–8 days** |
