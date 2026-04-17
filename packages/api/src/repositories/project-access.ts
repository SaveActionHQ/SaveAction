import { and, eq, isNull, or, sql, type AnyColumn, type SQL } from 'drizzle-orm';
import { orgMembers, organizations } from '../db/schema/organizations.js';
import { projects } from '../db/schema/projects.js';

export type ProjectAccessRole = 'owner' | 'admin' | 'member' | 'viewer';
export type ProjectPermission = 'read' | 'contribute' | 'admin' | 'owner';

const permissionRank: Record<ProjectPermission, number> = {
  read: 1,
  contribute: 2,
  admin: 3,
  owner: 4,
};

const roleRank: Record<ProjectAccessRole, number> = {
  viewer: 1,
  member: 2,
  admin: 3,
  owner: 4,
};

export function hasProjectPermission(
  role: ProjectAccessRole,
  permission: ProjectPermission
): boolean {
  return roleRank[role] >= permissionRank[permission];
}

export function deriveProjectAccessRole(
  orgId: string | null,
  memberRole: ProjectAccessRole | null | undefined
): ProjectAccessRole {
  if (!orgId) {
    return 'owner';
  }

  return memberRole ?? 'viewer';
}

export function personalProjectAccessCondition(userId: string): SQL {
  return and(isNull(projects.orgId), eq(projects.userId, userId))!;
}

export function organizationProjectAccessCondition(userId: string): SQL {
  return and(eq(orgMembers.userId, userId), isNull(organizations.deletedAt))!;
}

export function anyProjectAccessCondition(userId: string): SQL {
  return or(personalProjectAccessCondition(userId), organizationProjectAccessCondition(userId))!;
}

export function personalWorkspaceCondition(userId: string): SQL {
  return and(eq(projects.userId, userId), isNull(projects.orgId))!;
}

export function organizationWorkspaceCondition(userId: string, orgId: string): SQL {
  return and(
    eq(projects.orgId, orgId),
    eq(orgMembers.userId, userId),
    isNull(organizations.deletedAt)
  )!;
}

export function projectScopeSlugMatch(slug: string): SQL {
  return sql`LOWER(${projects.slug}) = LOWER(${slug})`;
}

export function projectScopeNameMatch(name: string): SQL {
  return sql`LOWER(${projects.name}) = LOWER(${name})`;
}

export function projectIdAccessExistsCondition(userId: string, projectIdColumn: AnyColumn): SQL {
  return sql`exists (
    select 1
    from ${projects}
    left join ${organizations}
      on ${projects.orgId} = ${organizations.id}
    left join ${orgMembers}
      on ${orgMembers.orgId} = ${projects.orgId}
      and ${orgMembers.userId} = ${userId}
    where ${projects.id} = ${projectIdColumn}
      and ${projects.deletedAt} is null
      and (
        (${projects.orgId} is null and ${projects.userId} = ${userId})
        or (${orgMembers.userId} = ${userId} and ${organizations.deletedAt} is null)
      )
  )`;
}
