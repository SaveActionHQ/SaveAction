/**
 * Project Service
 *
 * Business logic for project CRUD operations.
 * Handles validation, transformation, and coordination.
 */

import { z } from 'zod';
import type { OrganizationRepository } from '../repositories/OrganizationRepository.js';
import type {
  ProjectRepository,
  ProjectCreateData,
  ProjectUpdateData,
  ProjectListFilters,
  SafeProject,
} from '../repositories/ProjectRepository.js';
import { DEFAULT_PROJECT_NAME, generateSlug, SLUG_REGEX } from '../db/schema/projects.js';

/**
 * Project Service Error
 */
export class ProjectError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly statusCode: number = 400
  ) {
    super(message);
    this.name = 'ProjectError';
  }
}

/**
 * Predefined Project errors
 */
export const ProjectErrors = {
  NOT_FOUND: new ProjectError('Project not found', 'PROJECT_NOT_FOUND', 404),
  NOT_AUTHORIZED: new ProjectError('Not authorized to access this project', 'NOT_AUTHORIZED', 403),
  NAME_TAKEN: new ProjectError(
    'A project with this name already exists',
    'PROJECT_NAME_TAKEN',
    409
  ),
  SLUG_TAKEN: new ProjectError(
    'A project with this slug already exists',
    'PROJECT_SLUG_TAKEN',
    409
  ),
  SLUG_INVALID: new ProjectError(
    'Slug must contain only lowercase letters, numbers, and hyphens, and must start/end with a letter or number',
    'PROJECT_SLUG_INVALID',
    400
  ),
  CANNOT_DELETE_DEFAULT: new ProjectError(
    'Default project cannot be deleted. Create another project first.',
    'CANNOT_DELETE_DEFAULT_PROJECT',
    400
  ),
  CANNOT_RENAME_DEFAULT: new ProjectError(
    'Default project cannot be renamed',
    'CANNOT_RENAME_DEFAULT_PROJECT',
    400
  ),
  ALREADY_DELETED: new ProjectError('Project is already deleted', 'ALREADY_DELETED', 400),
  PROJECT_ID_REQUIRED: new ProjectError(
    'projectId query parameter is required',
    'PROJECT_ID_REQUIRED',
    400
  ),
  ORG_ID_REQUIRED: new ProjectError(
    'orgId is required when workspaceType is organization',
    'ORG_ID_REQUIRED',
    400
  ),
  ORG_NOT_FOUND: new ProjectError('Organization not found', 'ORG_NOT_FOUND', 404),
  ORG_ADMIN_REQUIRED: new ProjectError(
    'Organization admin or owner access is required',
    'ORG_ADMIN_REQUIRED',
    403
  ),
  CANNOT_MOVE_DEFAULT: new ProjectError(
    'Default personal project cannot be moved to an organization',
    'CANNOT_MOVE_DEFAULT_PROJECT',
    400
  ),
} as const;

/**
 * Hex color validation regex
 */
const hexColorRegex = /^#[0-9A-Fa-f]{6}$/;

/**
 * Create project request schema
 */
export const createProjectSchema = z.object({
  name: z.string().min(1).max(255),
  orgId: z.string().uuid().optional().nullable(),
  slug: z
    .string()
    .min(1)
    .max(255)
    .regex(SLUG_REGEX, 'Slug must contain only lowercase letters, numbers, and hyphens')
    .optional(),
  description: z.string().max(2000).optional().nullable(),
  color: z
    .string()
    .regex(hexColorRegex, 'Color must be a valid hex color (e.g., #FF5733)')
    .optional()
    .nullable(),
});

/**
 * Update project request schema
 */
export const updateProjectSchema = z.object({
  orgId: z.string().uuid().optional().nullable(),
  name: z.string().min(1).max(255).optional(),
  slug: z
    .string()
    .min(1)
    .max(255)
    .regex(SLUG_REGEX, 'Slug must contain only lowercase letters, numbers, and hyphens')
    .optional(),
  description: z.string().max(2000).optional().nullable(),
  color: z
    .string()
    .regex(hexColorRegex, 'Color must be a valid hex color (e.g., #FF5733)')
    .optional()
    .nullable(),
});

/**
 * List projects query schema
 */
export const listProjectsQuerySchema = z
  .object({
    workspaceType: z.enum(['all', 'personal', 'organization']).optional().default('all'),
    orgId: z.string().uuid().optional(),
    organizationId: z.string().uuid().optional(),
    page: z.coerce.number().int().positive().optional().default(1),
    limit: z.coerce.number().int().positive().max(100).optional().default(50),
    search: z.string().max(255).optional(),
    sortBy: z.enum(['name', 'createdAt', 'updatedAt']).optional().default('name'),
    sortOrder: z.enum(['asc', 'desc']).optional().default('asc'),
    includeDeleted: z.coerce.boolean().optional().default(false),
  })
  .transform((query) => ({
    workspaceType: query.workspaceType,
    orgId: query.orgId ?? query.organizationId,
    page: query.page,
    limit: query.limit,
    search: query.search,
    sortBy: query.sortBy,
    sortOrder: query.sortOrder,
    includeDeleted: query.includeDeleted,
  }));

export type CreateProjectRequest = z.infer<typeof createProjectSchema>;
export type UpdateProjectRequest = z.infer<typeof updateProjectSchema>;
export type ListProjectsQuery = z.infer<typeof listProjectsQuerySchema>;

/**
 * Service configuration
 */
export interface ProjectServiceConfig {
  /** Maximum projects per user (0 = unlimited) */
  maxProjectsPerUser: number;
}

const DEFAULT_CONFIG: ProjectServiceConfig = {
  maxProjectsPerUser: 100,
};

/**
 * Project Service response types
 */
export interface ProjectResponse {
  id: string;
  orgId: string | null;
  orgName: string | null;
  orgSlug: string | null;
  name: string;
  slug: string;
  description: string | null;
  color: string | null;
  isDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Convert SafeProject to ProjectResponse
 */
function toResponse(project: SafeProject): ProjectResponse {
  return {
    id: project.id,
    orgId: project.orgId,
    orgName: project.orgName,
    orgSlug: project.orgSlug,
    name: project.name,
    slug: project.slug,
    description: project.description,
    color: project.color,
    isDefault: project.isDefault,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
  };
}

/**
 * Project Service class
 */
export class ProjectService {
  private readonly config: ProjectServiceConfig;

  constructor(
    private readonly projectRepository: ProjectRepository,
    private readonly organizationRepository?: OrganizationRepository,
    config?: Partial<ProjectServiceConfig>
  ) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  private async isProjectNameAvailable(
    userId: string,
    name: string,
    excludeId?: string,
    orgId?: string | null
  ): Promise<boolean> {
    if (orgId !== undefined && orgId !== null) {
      return this.projectRepository.isNameAvailable(userId, name, excludeId, orgId);
    }

    if (excludeId !== undefined) {
      return this.projectRepository.isNameAvailable(userId, name, excludeId);
    }

    return this.projectRepository.isNameAvailable(userId, name);
  }

  private async isProjectSlugAvailable(
    userId: string,
    slug: string,
    excludeId?: string,
    orgId?: string | null
  ): Promise<boolean> {
    if (orgId !== undefined && orgId !== null) {
      return this.projectRepository.isSlugAvailable(userId, slug, excludeId, orgId);
    }

    if (excludeId !== undefined) {
      return this.projectRepository.isSlugAvailable(userId, slug, excludeId);
    }

    return this.projectRepository.isSlugAvailable(userId, slug);
  }

  private async verifyOrganizationAdminAccess(userId: string, orgId: string): Promise<void> {
    if (!this.organizationRepository) {
      throw ProjectErrors.ORG_NOT_FOUND;
    }

    const membership = await this.organizationRepository.findByIdForUser(userId, orgId);
    if (!membership) {
      throw ProjectErrors.ORG_NOT_FOUND;
    }

    if (membership.role !== 'owner' && membership.role !== 'admin') {
      throw ProjectErrors.ORG_ADMIN_REQUIRED;
    }
  }

  /**
   * Create default project for a new user (called on signup)
   */
  async createDefaultProject(userId: string): Promise<ProjectResponse> {
    const project = await this.projectRepository.createDefaultProject(userId);
    return toResponse(project);
  }

  /**
   * Create a new project
   */
  async createProject(userId: string, request: CreateProjectRequest): Promise<ProjectResponse> {
    const validatedData = createProjectSchema.parse(request);
    const targetOrgId = validatedData.orgId ?? null;

    if (targetOrgId) {
      await this.verifyOrganizationAdminAccess(userId, targetOrgId);
    }

    if (!targetOrgId && this.config.maxProjectsPerUser > 0) {
      const count = await this.projectRepository.countByUser(userId);
      if (count >= this.config.maxProjectsPerUser) {
        throw new ProjectError(
          `Maximum number of projects (${this.config.maxProjectsPerUser}) reached`,
          'PROJECT_LIMIT_REACHED',
          400
        );
      }
    }

    const isAvailable = await this.isProjectNameAvailable(
      userId,
      validatedData.name,
      undefined,
      targetOrgId
    );
    if (!isAvailable) {
      throw ProjectErrors.NAME_TAKEN;
    }

    const slug = validatedData.slug || generateSlug(validatedData.name);
    if (!SLUG_REGEX.test(slug)) {
      throw ProjectErrors.SLUG_INVALID;
    }

    let finalSlug = slug;
    const isSlugAvailable = await this.isProjectSlugAvailable(
      userId,
      finalSlug,
      undefined,
      targetOrgId
    );
    if (!isSlugAvailable) {
      if (validatedData.slug) {
        throw ProjectErrors.SLUG_TAKEN;
      }

      for (let i = 2; i <= 100; i++) {
        finalSlug = `${slug}-${i}`;
        const available = await this.isProjectSlugAvailable(
          userId,
          finalSlug,
          undefined,
          targetOrgId
        );
        if (available) break;
        if (i === 100) throw ProjectErrors.SLUG_TAKEN;
      }
    }

    const createData: ProjectCreateData = {
      userId,
      orgId: targetOrgId,
      name: validatedData.name,
      slug: finalSlug,
      description: validatedData.description || null,
      color: validatedData.color || null,
      isDefault: false,
    };

    const project = await this.projectRepository.create(createData);
    return toResponse(project);
  }

  /**
   * Get a project by ID
   */
  async getProject(userId: string, projectId: string): Promise<ProjectResponse> {
    const project = await this.projectRepository.findByIdAndUser(projectId, userId);

    if (!project) {
      throw ProjectErrors.NOT_FOUND;
    }

    return toResponse(project);
  }

  /**
   * Get a project by name (case-insensitive)
   */
  async getProjectByName(userId: string, name: string): Promise<ProjectResponse> {
    const project = await this.projectRepository.findByNameAndUser(name, userId, null);

    if (!project) {
      throw ProjectErrors.NOT_FOUND;
    }

    return toResponse(project);
  }

  /**
   * Get a project by slug (case-insensitive)
   */
  async getProjectBySlug(userId: string, slug: string, orgId?: string): Promise<ProjectResponse> {
    const project = await this.projectRepository.findBySlugAndUser(slug, userId, orgId ?? null);

    if (!project) {
      throw ProjectErrors.NOT_FOUND;
    }

    return toResponse(project);
  }

  /**
   * Get the default project for a user
   */
  async getDefaultProject(userId: string): Promise<ProjectResponse> {
    const project = await this.projectRepository.findDefaultProject(userId);

    if (!project) {
      // This shouldn't happen - create default project if missing
      return this.createDefaultProject(userId);
    }

    return toResponse(project);
  }

  /**
   * Get or create default project (called during operations that require projectId)
   */
  async ensureDefaultProject(userId: string): Promise<ProjectResponse> {
    const project = await this.projectRepository.findDefaultProject(userId);

    if (project) {
      return toResponse(project);
    }

    // Create default project if it doesn't exist
    return this.createDefaultProject(userId);
  }

  /**
   * List all projects for a user (simple list, no pagination)
   */
  async listAllProjects(userId: string): Promise<ProjectResponse[]> {
    const projects = await this.projectRepository.findAllByUser(userId);
    return projects.map(toResponse);
  }

  /**
   * List projects with pagination
   */
  async listProjects(
    userId: string,
    query: ListProjectsQuery
  ): Promise<{
    data: ProjectResponse[];
    pagination: {
      page: number;
      limit: number;
      total: number;
      totalPages: number;
      hasNext: boolean;
      hasPrevious: boolean;
    };
  }> {
    const validatedQuery = listProjectsQuerySchema.parse(query);

    if (validatedQuery.workspaceType === 'organization' && !validatedQuery.orgId) {
      throw ProjectErrors.ORG_ID_REQUIRED;
    }

    if (validatedQuery.orgId) {
      const membership = this.organizationRepository
        ? await this.organizationRepository.findByIdForUser(userId, validatedQuery.orgId)
        : null;

      if (!membership) {
        throw ProjectErrors.ORG_NOT_FOUND;
      }
    }

    const filters: ProjectListFilters = {
      userId,
      workspaceType: validatedQuery.workspaceType,
      orgId: validatedQuery.orgId,
      search: validatedQuery.search,
      includeDeleted: validatedQuery.includeDeleted,
    };

    const result = await this.projectRepository.findMany(filters, {
      page: validatedQuery.page,
      limit: validatedQuery.limit,
      sortBy: validatedQuery.sortBy,
      sortOrder: validatedQuery.sortOrder,
    });

    return {
      data: result.data.map(toResponse),
      pagination: result.pagination,
    };
  }

  /**
   * Update a project
   */
  async updateProject(
    userId: string,
    projectId: string,
    request: UpdateProjectRequest
  ): Promise<ProjectResponse> {
    const validatedData = updateProjectSchema.parse(request);

    const existing = await this.projectRepository.findByIdAndUser(
      projectId,
      userId,
      false,
      'admin'
    );
    if (!existing) {
      throw ProjectErrors.NOT_FOUND;
    }

    const targetOrgId = validatedData.orgId !== undefined ? validatedData.orgId : existing.orgId;

    if (existing.isDefault && targetOrgId !== existing.orgId) {
      throw ProjectErrors.CANNOT_MOVE_DEFAULT;
    }

    if (targetOrgId) {
      await this.verifyOrganizationAdminAccess(userId, targetOrgId);
    }

    if (validatedData.name && existing.isDefault) {
      throw ProjectErrors.CANNOT_RENAME_DEFAULT;
    }

    if (validatedData.name && validatedData.name !== existing.name) {
      const isAvailable = await this.isProjectNameAvailable(
        userId,
        validatedData.name,
        projectId,
        targetOrgId
      );
      if (!isAvailable) {
        throw ProjectErrors.NAME_TAKEN;
      }
    }

    if (validatedData.slug && validatedData.slug !== existing.slug) {
      if (!SLUG_REGEX.test(validatedData.slug)) {
        throw ProjectErrors.SLUG_INVALID;
      }
      const isSlugAvailable = await this.isProjectSlugAvailable(
        userId,
        validatedData.slug,
        projectId,
        targetOrgId
      );
      if (!isSlugAvailable) {
        throw ProjectErrors.SLUG_TAKEN;
      }
    }

    const updateData: ProjectUpdateData = {};
    if (validatedData.orgId !== undefined) updateData.orgId = validatedData.orgId;
    if (validatedData.name !== undefined) updateData.name = validatedData.name;
    if (validatedData.slug !== undefined) updateData.slug = validatedData.slug;
    if (validatedData.description !== undefined) updateData.description = validatedData.description;
    if (validatedData.color !== undefined) updateData.color = validatedData.color;

    const updated = await this.projectRepository.update(projectId, userId, updateData, 'admin');
    if (!updated) {
      throw ProjectErrors.NOT_FOUND;
    }

    return toResponse(updated);
  }

  /**
   * Delete a project (soft delete)
   */
  async deleteProject(userId: string, projectId: string): Promise<void> {
    const existing = await this.projectRepository.findByIdAndUser(
      projectId,
      userId,
      false,
      'admin'
    );
    if (!existing) {
      throw ProjectErrors.NOT_FOUND;
    }

    // Cannot delete default project
    if (existing.isDefault) {
      throw ProjectErrors.CANNOT_DELETE_DEFAULT;
    }

    const deleted = await this.projectRepository.softDelete(projectId, userId);
    if (!deleted) {
      throw ProjectErrors.NOT_FOUND;
    }

    // Note: Cascading to recordings, runs, schedules will be handled by:
    // 1. Recording queries filter by project.deletedAt IS NULL
    // 2. A background job can clean up orphaned records later
    // For now, we keep the child records but they become inaccessible
  }

  /**
   * Verify user has access to a project
   */
  async verifyProjectAccess(userId: string, projectId: string): Promise<SafeProject> {
    const project = await this.projectRepository.findByIdAndUser(projectId, userId);

    if (!project) {
      throw ProjectErrors.NOT_FOUND;
    }

    return project;
  }

  /**
   * Count projects for a user
   */
  async countProjects(userId: string): Promise<number> {
    return this.projectRepository.countByUser(userId);
  }

  /**
   * Check if a slug is available for a user
   */
  async checkSlugAvailability(
    userId: string,
    slug: string,
    orgId?: string | null,
    excludeProjectId?: string
  ): Promise<boolean> {
    return this.isProjectSlugAvailable(userId, slug, excludeProjectId, orgId);
  }
}

// Re-export for convenience
export { DEFAULT_PROJECT_NAME };
