/**
 * Project Repository
 *
 * Data access layer for project CRUD operations and org-aware access checks.
 */

import { and, asc, desc, eq, ilike, isNull, sql } from 'drizzle-orm';
import { organizations, orgMembers } from '../db/schema/organizations.js';
import {
  projects,
  DEFAULT_PROJECT_NAME,
  DEFAULT_PROJECT_SLUG,
  type Project,
  type NewProject,
} from '../db/schema/projects.js';
import type { Database } from '../db/index.js';
import {
  anyProjectAccessCondition,
  deriveProjectAccessRole,
  hasProjectPermission,
  organizationWorkspaceCondition,
  personalWorkspaceCondition,
  projectScopeNameMatch,
  projectScopeSlugMatch,
  type ProjectAccessRole,
  type ProjectPermission,
} from './project-access.js';

export interface ProjectCreateData {
  userId: string;
  orgId?: string | null;
  name: string;
  slug: string;
  description?: string | null;
  color?: string | null;
  isDefault?: boolean;
}

export interface ProjectUpdateData {
  orgId?: string | null;
  name?: string;
  slug?: string;
  description?: string | null;
  color?: string | null;
}

export interface ProjectListFilters {
  userId: string;
  workspaceType?: 'all' | 'personal' | 'organization';
  orgId?: string;
  search?: string;
  includeDeleted?: boolean;
}

export interface PaginationOptions {
  page?: number;
  limit?: number;
  sortBy?: 'name' | 'createdAt' | 'updatedAt';
  sortOrder?: 'asc' | 'desc';
}

export interface PaginatedResult<T> {
  data: T[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNext: boolean;
    hasPrevious: boolean;
  };
}

export interface SafeProject {
  id: string;
  userId: string;
  orgId: string | null;
  orgName: string | null;
  orgSlug: string | null;
  name: string;
  slug: string;
  description: string | null;
  color: string | null;
  isDefault: boolean;
  accessRole: ProjectAccessRole;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ProjectWithStats extends SafeProject {
  recordingCount: number;
  runCount: number;
  lastRunAt: Date | null;
}

interface ProjectRow {
  project: Project;
  orgRole: ProjectAccessRole | null;
  orgName?: string | null;
  orgSlug?: string | null;
}

function toSafeProject(
  project: Project,
  orgRole?: ProjectAccessRole | null,
  orgName?: string | null,
  orgSlug?: string | null
): SafeProject {
  return {
    id: project.id,
    userId: project.userId,
    orgId: project.orgId ?? null,
    orgName: orgName ?? null,
    orgSlug: orgSlug ?? null,
    name: project.name,
    slug: project.slug,
    description: project.description,
    color: project.color,
    isDefault: project.isDefault,
    accessRole: deriveProjectAccessRole(project.orgId ?? null, orgRole),
    deletedAt: project.deletedAt,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
  };
}

function toSafeProjectFromRow(row: ProjectRow): SafeProject {
  return toSafeProject(row.project, row.orgRole, row.orgName, row.orgSlug);
}

function toSafeProjectFromUnknownRow(row: Project | ProjectRow): SafeProject {
  return 'project' in row ? toSafeProjectFromRow(row) : toSafeProject(row);
}

function supportsLeftJoin(query: unknown): query is { leftJoin: (...args: unknown[]) => unknown } {
  return Boolean(query && typeof query === 'object' && 'leftJoin' in query);
}

export class ProjectRepository {
  constructor(private readonly db: Database) {}

  async create(data: ProjectCreateData): Promise<SafeProject> {
    const newProject: NewProject = {
      userId: data.userId,
      orgId: data.orgId ?? null,
      name: data.name,
      slug: data.slug,
      description: data.description || null,
      color: data.color || null,
      isDefault: data.isDefault ?? false,
    };

    const result = await this.db.insert(projects).values(newProject).returning();
    return toSafeProject(result[0]);
  }

  async createDefaultProject(userId: string): Promise<SafeProject> {
    return this.create({
      userId,
      orgId: null,
      name: DEFAULT_PROJECT_NAME,
      slug: DEFAULT_PROJECT_SLUG,
      description: 'Your default project for test recordings',
      isDefault: true,
    });
  }

  async findById(id: string, includeDeleted = false): Promise<SafeProject | null> {
    const conditions = includeDeleted
      ? eq(projects.id, id)
      : and(eq(projects.id, id), isNull(projects.deletedAt));

    const result = await this.db
      .select({
        project: projects,
        orgRole: sql<ProjectAccessRole | null>`null`,
      })
      .from(projects)
      .where(conditions)
      .limit(1);

    return result[0] ? toSafeProjectFromUnknownRow(result[0] as Project | ProjectRow) : null;
  }

  async findByIdAndUser(
    id: string,
    userId: string,
    includeDeleted = false,
    permission: ProjectPermission = 'read'
  ): Promise<SafeProject | null> {
    const conditions = [eq(projects.id, id), anyProjectAccessCondition(userId)];

    if (!includeDeleted) {
      conditions.push(isNull(projects.deletedAt));
    }

    const legacyQuery = this.db.select().from(projects);

    if (!supportsLeftJoin(legacyQuery)) {
      const legacyConditions = includeDeleted
        ? and(eq(projects.id, id), eq(projects.userId, userId))
        : and(eq(projects.id, id), eq(projects.userId, userId), isNull(projects.deletedAt));

      const legacyResult = await legacyQuery.where(legacyConditions).limit(1);
      return legacyResult[0] ? toSafeProject(legacyResult[0]) : null;
    }

    const selectQuery = this.db
      .select({
        project: projects,
        orgRole: orgMembers.role,
      })
      .from(projects);

    const result = await selectQuery
      .leftJoin(organizations, eq(organizations.id, projects.orgId))
      .leftJoin(
        orgMembers,
        and(eq(orgMembers.orgId, projects.orgId), eq(orgMembers.userId, userId))
      )
      .where(and(...conditions))
      .limit(1);

    if (!result[0]) {
      return null;
    }

    const project = toSafeProjectFromRow(result[0]);
    return hasProjectPermission(project.accessRole, permission) ? project : null;
  }

  async findByNameAndUser(
    name: string,
    userId: string,
    orgId?: string | null
  ): Promise<SafeProject | null> {
    const conditions = [projectScopeNameMatch(name), isNull(projects.deletedAt)];

    if (orgId) {
      conditions.push(organizationWorkspaceCondition(userId, orgId));
    } else {
      conditions.push(personalWorkspaceCondition(userId));
    }

    const selectQuery = this.db
      .select({
        project: projects,
        orgRole: orgMembers.role,
      })
      .from(projects);

    if (!supportsLeftJoin(selectQuery)) {
      const legacyResult = await this.db
        .select()
        .from(projects)
        .where(
          and(eq(projects.userId, userId), projectScopeNameMatch(name), isNull(projects.deletedAt))
        )
        .limit(1);

      return legacyResult[0] ? toSafeProject(legacyResult[0]) : null;
    }

    const result = await selectQuery
      .leftJoin(organizations, eq(organizations.id, projects.orgId))
      .leftJoin(
        orgMembers,
        and(eq(orgMembers.orgId, projects.orgId), eq(orgMembers.userId, userId))
      )
      .where(and(...conditions))
      .limit(1);

    return result[0] ? toSafeProjectFromUnknownRow(result[0] as Project | ProjectRow) : null;
  }

  async findDefaultProject(userId: string): Promise<SafeProject | null> {
    const result = await this.db
      .select({
        project: projects,
        orgRole: sql<ProjectAccessRole | null>`null`,
      })
      .from(projects)
      .where(
        and(
          eq(projects.userId, userId),
          isNull(projects.orgId),
          eq(projects.isDefault, true),
          isNull(projects.deletedAt)
        )
      )
      .limit(1);

    return result[0] ? toSafeProjectFromUnknownRow(result[0] as Project | ProjectRow) : null;
  }

  async findMany(
    filters: ProjectListFilters,
    options: PaginationOptions = {}
  ): Promise<PaginatedResult<SafeProject>> {
    const { page = 1, limit = 50, sortBy = 'name', sortOrder = 'asc' } = options;
    const offset = (page - 1) * limit;

    const conditions = [] as Array<
      | ReturnType<typeof eq>
      | ReturnType<typeof sql>
      | ReturnType<typeof and>
      | ReturnType<typeof ilike>
      | ReturnType<typeof anyProjectAccessCondition>
    >;

    if (!filters.includeDeleted) {
      conditions.push(isNull(projects.deletedAt));
    }

    if (filters.search) {
      conditions.push(ilike(projects.name, `%${filters.search}%`));
    }

    if (filters.workspaceType === 'personal') {
      conditions.push(personalWorkspaceCondition(filters.userId));
    } else if (filters.workspaceType === 'organization' && filters.orgId) {
      conditions.push(organizationWorkspaceCondition(filters.userId, filters.orgId));
    } else {
      conditions.push(anyProjectAccessCondition(filters.userId));
    }

    const whereClause = and(...conditions);
    const sortColumn = {
      name: projects.name,
      createdAt: projects.createdAt,
      updatedAt: projects.updatedAt,
    }[sortBy];
    const orderFn = sortOrder === 'asc' ? asc : desc;

    const countQuery = this.db
      .select({ count: sql<number>`count(distinct ${projects.id})::int` })
      .from(projects);

    if (!supportsLeftJoin(countQuery)) {
      const legacyConditions = [eq(projects.userId, filters.userId)];

      if (!filters.includeDeleted) {
        legacyConditions.push(isNull(projects.deletedAt));
      }

      if (filters.search) {
        legacyConditions.push(ilike(projects.name, `%${filters.search}%`));
      }

      const legacyWhereClause = and(...legacyConditions);
      const legacyCountResult = await this.db
        .select({ count: sql<number>`count(*)::int` })
        .from(projects)
        .where(legacyWhereClause);

      const legacyTotal = legacyCountResult[0]?.count || 0;
      const legacyResult = await this.db
        .select()
        .from(projects)
        .where(legacyWhereClause)
        .orderBy(desc(projects.isDefault), orderFn(sortColumn))
        .limit(limit)
        .offset(offset);

      const totalPages = Math.ceil(legacyTotal / limit);

      return {
        data: legacyResult.map((row) => toSafeProject(row)),
        pagination: {
          page,
          limit,
          total: legacyTotal,
          totalPages,
          hasNext: page < totalPages,
          hasPrevious: page > 1,
        },
      };
    }

    const countResult = await countQuery
      .leftJoin(organizations, eq(organizations.id, projects.orgId))
      .leftJoin(
        orgMembers,
        and(eq(orgMembers.orgId, projects.orgId), eq(orgMembers.userId, filters.userId))
      )
      .where(whereClause);

    const total = countResult[0]?.count || 0;

    const result = await this.db
      .select({
        project: projects,
        orgRole: orgMembers.role,
        orgName: organizations.name,
        orgSlug: organizations.slug,
      })
      .from(projects)
      .leftJoin(organizations, eq(organizations.id, projects.orgId))
      .leftJoin(
        orgMembers,
        and(eq(orgMembers.orgId, projects.orgId), eq(orgMembers.userId, filters.userId))
      )
      .where(whereClause)
      .orderBy(desc(projects.isDefault), orderFn(sortColumn))
      .limit(limit)
      .offset(offset);

    const totalPages = Math.ceil(total / limit);

    return {
      data: result.map((row) => toSafeProjectFromUnknownRow(row as Project | ProjectRow)),
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasNext: page < totalPages,
        hasPrevious: page > 1,
      },
    };
  }

  async findAllByUser(
    userId: string,
    workspaceType: 'all' | 'personal' | 'organization' = 'all',
    orgId?: string
  ): Promise<SafeProject[]> {
    const filters: ProjectListFilters = {
      userId,
      workspaceType,
      orgId,
      includeDeleted: false,
    };

    const result = await this.findMany(filters, {
      page: 1,
      limit: 1000,
      sortBy: 'name',
      sortOrder: 'asc',
    });

    return result.data;
  }

  async update(
    id: string,
    userId: string,
    data: ProjectUpdateData,
    permission: ProjectPermission = 'admin'
  ): Promise<SafeProject | null> {
    const existing = await this.findByIdAndUser(id, userId, false, permission);
    if (!existing) {
      return null;
    }

    const result = await this.db
      .update(projects)
      .set({
        ...(data.orgId !== undefined && { orgId: data.orgId }),
        ...(data.name !== undefined && { name: data.name }),
        ...(data.slug !== undefined && { slug: data.slug }),
        ...(data.description !== undefined && { description: data.description }),
        ...(data.color !== undefined && { color: data.color }),
      })
      .where(and(eq(projects.id, id), isNull(projects.deletedAt)))
      .returning();

    return result[0] ? toSafeProject(result[0], existing.accessRole) : null;
  }

  async softDelete(
    id: string,
    userId: string,
    permission: ProjectPermission = 'admin'
  ): Promise<boolean> {
    const existing = await this.findByIdAndUser(id, userId, false, permission);
    if (!existing || existing.isDefault) {
      return false;
    }

    const result = await this.db
      .update(projects)
      .set({ deletedAt: new Date() })
      .where(and(eq(projects.id, id), eq(projects.isDefault, false), isNull(projects.deletedAt)))
      .returning({ id: projects.id });

    return result.length > 0;
  }

  async restore(id: string, userId: string): Promise<SafeProject | null> {
    const existing = await this.findByIdAndUser(id, userId, true, 'admin');
    if (!existing) {
      return null;
    }

    const result = await this.db
      .update(projects)
      .set({ deletedAt: null })
      .where(eq(projects.id, id))
      .returning();

    return result[0] ? toSafeProject(result[0], existing.accessRole) : null;
  }

  async countByUser(userId: string): Promise<number> {
    const result = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(projects)
      .where(and(eq(projects.userId, userId), isNull(projects.orgId), isNull(projects.deletedAt)));

    return result[0]?.count || 0;
  }

  async countByOrg(orgId: string): Promise<number> {
    const result = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(projects)
      .where(and(eq(projects.orgId, orgId), isNull(projects.deletedAt)));

    return result[0]?.count || 0;
  }

  async isNameAvailable(
    userId: string,
    name: string,
    excludeId?: string,
    orgId?: string | null
  ): Promise<boolean> {
    const conditions = [projectScopeNameMatch(name), isNull(projects.deletedAt)];

    if (orgId) {
      conditions.push(eq(projects.orgId, orgId));
    } else {
      conditions.push(personalWorkspaceCondition(userId));
    }

    if (excludeId) {
      conditions.push(sql`${projects.id} != ${excludeId}`);
    }

    const result = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(projects)
      .where(and(...conditions));

    return (result[0]?.count || 0) === 0;
  }

  async findBySlugAndUser(
    slug: string,
    userId: string,
    orgId?: string | null
  ): Promise<SafeProject | null> {
    const conditions = [projectScopeSlugMatch(slug), isNull(projects.deletedAt)];

    if (orgId) {
      conditions.push(organizationWorkspaceCondition(userId, orgId));
    } else {
      conditions.push(anyProjectAccessCondition(userId));
    }

    const selectQuery = this.db
      .select({
        project: projects,
        orgRole: orgMembers.role,
      })
      .from(projects);

    if (!supportsLeftJoin(selectQuery)) {
      const legacyResult = await this.db
        .select()
        .from(projects)
        .where(
          and(eq(projects.userId, userId), projectScopeSlugMatch(slug), isNull(projects.deletedAt))
        )
        .limit(1);

      return legacyResult[0] ? toSafeProject(legacyResult[0]) : null;
    }

    const result = await selectQuery
      .leftJoin(organizations, eq(organizations.id, projects.orgId))
      .leftJoin(
        orgMembers,
        and(eq(orgMembers.orgId, projects.orgId), eq(orgMembers.userId, userId))
      )
      .where(and(...conditions))
      .orderBy(desc(projects.isDefault), asc(projects.createdAt))
      .limit(1);

    return result[0] ? toSafeProjectFromUnknownRow(result[0] as Project | ProjectRow) : null;
  }

  async isSlugAvailable(
    userId: string,
    slug: string,
    excludeId?: string,
    orgId?: string | null
  ): Promise<boolean> {
    const conditions = [projectScopeSlugMatch(slug), isNull(projects.deletedAt)];

    if (orgId) {
      conditions.push(eq(projects.orgId, orgId));
    } else {
      conditions.push(personalWorkspaceCondition(userId));
    }

    if (excludeId) {
      conditions.push(sql`${projects.id} != ${excludeId}`);
    }

    const result = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(projects)
      .where(and(...conditions));

    return (result[0]?.count || 0) === 0;
  }

  async listAccessibleProjectIds(userId: string): Promise<string[]> {
    const result = await this.db
      .select({ id: projects.id })
      .from(projects)
      .leftJoin(organizations, eq(organizations.id, projects.orgId))
      .leftJoin(
        orgMembers,
        and(eq(orgMembers.orgId, projects.orgId), eq(orgMembers.userId, userId))
      )
      .where(and(isNull(projects.deletedAt), anyProjectAccessCondition(userId)));

    return result.map((row) => row.id);
  }

  async listPersonalProjectIds(userId: string): Promise<string[]> {
    const result = await this.db
      .select({ id: projects.id })
      .from(projects)
      .where(and(eq(projects.userId, userId), isNull(projects.orgId), isNull(projects.deletedAt)));

    return result.map((row) => row.id);
  }

  async listProjectIdsByOrg(orgId: string): Promise<string[]> {
    const result = await this.db
      .select({ id: projects.id })
      .from(projects)
      .where(and(eq(projects.orgId, orgId), isNull(projects.deletedAt)));

    return result.map((row) => row.id);
  }
}
