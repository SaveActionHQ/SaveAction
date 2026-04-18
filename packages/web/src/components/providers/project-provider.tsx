'use client';

import * as React from 'react';
import { useAuth } from '@/components/providers/auth-provider';
import {
  api,
  ApiClientError,
  type Organization,
  type OrganizationRole,
  type Project,
  type Workspace as ApiWorkspace,
} from '@/lib/api';

export interface Workspace {
  id: string;
  orgId: string | null;
  type: 'personal' | 'organization';
  name: string;
  slug: string;
  role: OrganizationRole;
}

interface ProjectState {
  allProjects: Project[];
  projects: Project[];
  organizations: Organization[];
  workspaces: Workspace[];
  activeWorkspace: Workspace;
  activeProject: Project | null;
  isLoading: boolean;
  error: string | null;
}

interface ProjectActions {
  setActiveWorkspace: (workspace: Workspace) => void;
  setActiveProject: (project: Project) => void;
  refreshProjects: () => Promise<void>;
  createProject: (data: {
    name: string;
    orgId?: string | null;
    slug?: string;
    description?: string;
    color?: string;
  }) => Promise<Project>;
  updateProject: (
    id: string,
    data: {
      name?: string;
      orgId?: string | null;
      slug?: string;
      description?: string;
      color?: string;
    }
  ) => Promise<Project>;
  deleteProject: (id: string) => Promise<void>;
}

type ProjectContextType = ProjectState & ProjectActions;

const ProjectContext = React.createContext<ProjectContextType | undefined>(undefined);

const ACTIVE_PROJECT_KEY = 'saveaction_active_project_id';
const ACTIVE_WORKSPACE_KEY = 'saveaction_active_workspace_id';
const PERSONAL_WORKSPACE_ID = 'personal';

interface ProjectProviderProps {
  children: React.ReactNode;
}

function createPersonalWorkspace(): Workspace {
  return {
    id: PERSONAL_WORKSPACE_ID,
    orgId: null,
    type: 'personal',
    name: 'Personal',
    slug: 'personal',
    role: 'owner',
  };
}

function createInitialState(isLoading = true): ProjectState {
  const personalWorkspace = createPersonalWorkspace();

  return {
    allProjects: [],
    projects: [],
    organizations: [],
    workspaces: [personalWorkspace],
    activeWorkspace: personalWorkspace,
    activeProject: null,
    isLoading,
    error: null,
  };
}

function toWorkspace(organization: Organization): Workspace {
  return {
    id: organization.id,
    orgId: organization.id,
    type: 'organization',
    name: organization.name,
    slug: organization.slug,
    role: organization.role ?? 'member',
  };
}

function toWorkspaceFromApi(workspace: ApiWorkspace): Workspace {
  return {
    id: workspace.id,
    orgId: workspace.orgId,
    type: workspace.type,
    name: workspace.name,
    slug: workspace.slug,
    role: workspace.role,
  };
}

function buildWorkspaces(organizations: Organization[]): Workspace[] {
  return [createPersonalWorkspace(), ...organizations.map(toWorkspace)];
}

function buildWorkspaceStateFromOrganizations(organizations: Organization[]): {
  organizations: Organization[];
  workspaces: Workspace[];
} {
  return {
    organizations,
    workspaces: buildWorkspaces(organizations),
  };
}

function buildWorkspaceStateFromApi(workspaces: ApiWorkspace[]): {
  organizations: Organization[];
  workspaces: Workspace[];
} {
  const personalWorkspace = workspaces.find((workspace) => workspace.type === 'personal');
  const organizationWorkspaces = workspaces.filter(
    (workspace): workspace is Extract<ApiWorkspace, { type: 'organization' }> =>
      workspace.type === 'organization'
  );

  return {
    organizations: organizationWorkspaces.map((workspace) => ({
      id: workspace.orgId,
      ownerId: workspace.ownerId,
      name: workspace.name,
      slug: workspace.slug,
      plan: workspace.plan,
      role: workspace.role,
      createdAt: workspace.createdAt,
      updatedAt: workspace.updatedAt,
    })),
    workspaces: [
      personalWorkspace ? toWorkspaceFromApi(personalWorkspace) : createPersonalWorkspace(),
      ...organizationWorkspaces.map(toWorkspaceFromApi),
    ],
  };
}

function findWorkspaceById(
  workspaces: Workspace[],
  workspaceId?: string | null
): Workspace | null {
  if (!workspaceId) {
    return null;
  }

  return workspaces.find((workspace) => workspace.id === workspaceId) ?? null;
}

function getProjectWorkspaceId(project?: Project | null): string {
  return project?.orgId ?? PERSONAL_WORKSPACE_ID;
}

function filterProjectsByWorkspace(projects: Project[], workspace: Workspace): Project[] {
  if (workspace.type === 'personal') {
    return projects.filter((project) => !project.orgId);
  }

  return projects.filter((project) => project.orgId === workspace.orgId);
}

function pickWorkspaceProject(
  projects: Project[],
  workspace: Workspace,
  preferredProjectId?: string | null
): Project | null {
  const workspaceProjects = filterProjectsByWorkspace(projects, workspace);

  if (preferredProjectId) {
    const preferredProject = workspaceProjects.find((project) => project.id === preferredProjectId);
    if (preferredProject) {
      return preferredProject;
    }
  }

  return workspaceProjects.find((project) => project.isDefault) ?? workspaceProjects[0] ?? null;
}

function persistWorkspaceSelection(workspace: Workspace, project: Project | null): void {
  if (typeof window === 'undefined') {
    return;
  }

  localStorage.setItem(ACTIVE_WORKSPACE_KEY, workspace.id);

  if (project) {
    localStorage.setItem(ACTIVE_PROJECT_KEY, project.id);
    return;
  }

  localStorage.removeItem(ACTIVE_PROJECT_KEY);
}

function resolveInitialSelection(
  allProjects: Project[],
  workspaces: Workspace[],
  preferredWorkspaceId: string | null,
  preferredProjectId: string | null
): { activeWorkspace: Workspace; activeProject: Project | null } {
  const savedProject = preferredProjectId
    ? allProjects.find((project) => project.id === preferredProjectId) ?? null
    : null;

  let activeWorkspace =
    findWorkspaceById(workspaces, preferredWorkspaceId) ??
    findWorkspaceById(workspaces, getProjectWorkspaceId(savedProject)) ??
    workspaces[0] ??
    createPersonalWorkspace();

  let activeProject = pickWorkspaceProject(allProjects, activeWorkspace, preferredProjectId);

  if (!activeProject && savedProject) {
    activeWorkspace =
      findWorkspaceById(workspaces, getProjectWorkspaceId(savedProject)) ?? activeWorkspace;
    activeProject = savedProject;
  }

  return { activeWorkspace, activeProject };
}

export function ProjectProvider({ children }: ProjectProviderProps) {
  const { isAuthenticated, isLoading: isAuthLoading } = useAuth();
  const [state, setState] = React.useState<ProjectState>(() => createInitialState(true));

  const loadProjects = React.useCallback(async () => {
    try {
      setState((prev) => ({ ...prev, isLoading: true, error: null }));

      const [projectResponse, workspaceState] = await Promise.all([
        api.listProjects({ limit: 100, workspaceType: 'all' }),
        (async () => {
          try {
            const workspaces = await api.listWorkspaces();
            return buildWorkspaceStateFromApi(workspaces);
          } catch {
            const organizations = await api.listOrganizations().catch(() => [] as Organization[]);
            return buildWorkspaceStateFromOrganizations(organizations);
          }
        })(),
      ]);

      let preferredProjectId: string | null = null;
      let preferredWorkspaceId: string | null = null;

      if (typeof window !== 'undefined') {
        preferredProjectId = localStorage.getItem(ACTIVE_PROJECT_KEY);
        preferredWorkspaceId = localStorage.getItem(ACTIVE_WORKSPACE_KEY);
      }

      const allProjects = projectResponse.data;
      const { organizations, workspaces } = workspaceState;
      const { activeWorkspace, activeProject } = resolveInitialSelection(
        allProjects,
        workspaces,
        preferredWorkspaceId,
        preferredProjectId
      );
      const projects = filterProjectsByWorkspace(allProjects, activeWorkspace);

      persistWorkspaceSelection(activeWorkspace, activeProject);

      setState({
        allProjects,
        projects,
        organizations,
        workspaces,
        activeWorkspace,
        activeProject,
        isLoading: false,
        error: null,
      });
    } catch (error) {
      console.error('Failed to load projects:', error);
      setState((prev) => ({
        ...prev,
        isLoading: false,
        error: error instanceof ApiClientError ? error.message : 'Failed to load projects',
      }));
    }
  }, []);

  React.useEffect(() => {
    if (isAuthLoading) {
      return;
    }

    if (!isAuthenticated) {
      setState(createInitialState(false));
      return;
    }

    void loadProjects();
  }, [isAuthenticated, isAuthLoading, loadProjects]);

  const setActiveWorkspace = React.useCallback((workspace: Workspace) => {
    setState((prev) => {
      const nextWorkspace = findWorkspaceById(prev.workspaces, workspace.id) ?? workspace;
      const projects = filterProjectsByWorkspace(prev.allProjects, nextWorkspace);
      const activeProject =
        prev.activeProject && getProjectWorkspaceId(prev.activeProject) === nextWorkspace.id
          ? prev.activeProject
          : pickWorkspaceProject(prev.allProjects, nextWorkspace);

      persistWorkspaceSelection(nextWorkspace, activeProject);

      return {
        ...prev,
        projects,
        activeWorkspace: nextWorkspace,
        activeProject,
      };
    });
  }, []);

  const setActiveProject = React.useCallback((project: Project) => {
    setState((prev) => {
      const canonicalProject = prev.allProjects.find((item) => item.id === project.id) ?? project;
      const nextWorkspace =
        findWorkspaceById(prev.workspaces, getProjectWorkspaceId(canonicalProject)) ??
        prev.activeWorkspace;
      const projects = filterProjectsByWorkspace(prev.allProjects, nextWorkspace);

      persistWorkspaceSelection(nextWorkspace, canonicalProject);

      return {
        ...prev,
        projects,
        activeWorkspace: nextWorkspace,
        activeProject: canonicalProject,
      };
    });
  }, []);

  const refreshProjects = React.useCallback(async () => {
    await loadProjects();
  }, [loadProjects]);

  const createProject = React.useCallback(
    async (data: {
      name: string;
      orgId?: string | null;
      slug?: string;
      description?: string;
      color?: string;
    }): Promise<Project> => {
      const project = await api.createProject(data);

      setState((prev) => {
        const allProjects = [...prev.allProjects, project];
        const nextWorkspace =
          findWorkspaceById(prev.workspaces, getProjectWorkspaceId(project)) ?? prev.activeWorkspace;
        const projects = filterProjectsByWorkspace(allProjects, nextWorkspace);

        persistWorkspaceSelection(nextWorkspace, project);

        return {
          ...prev,
          allProjects,
          projects,
          activeWorkspace: nextWorkspace,
          activeProject: project,
        };
      });

      return project;
    },
    []
  );

  const updateProject = React.useCallback(
    async (
      id: string,
      data: {
        name?: string;
        orgId?: string | null;
        slug?: string;
        description?: string;
        color?: string;
      }
    ): Promise<Project> => {
      const updated = await api.updateProject(id, data);

      setState((prev) => {
        const allProjects = prev.allProjects.map((project) =>
          project.id === id ? updated : project
        );
        const activeProject = prev.activeProject?.id === id ? updated : prev.activeProject;
        const activeWorkspace = activeProject
          ? findWorkspaceById(prev.workspaces, getProjectWorkspaceId(activeProject)) ??
            prev.activeWorkspace
          : prev.activeWorkspace;
        const projects = filterProjectsByWorkspace(allProjects, activeWorkspace);

        persistWorkspaceSelection(activeWorkspace, activeProject);

        return {
          ...prev,
          allProjects,
          projects,
          activeWorkspace,
          activeProject,
        };
      });

      return updated;
    },
    []
  );

  const deleteProject = React.useCallback(async (id: string): Promise<void> => {
    await api.deleteProject(id);

    setState((prev) => {
      const allProjects = prev.allProjects.filter((project) => project.id !== id);
      const activeProject =
        prev.activeProject?.id === id
          ? pickWorkspaceProject(allProjects, prev.activeWorkspace)
          : prev.activeProject;
      const projects = filterProjectsByWorkspace(allProjects, prev.activeWorkspace);

      persistWorkspaceSelection(prev.activeWorkspace, activeProject);

      return {
        ...prev,
        allProjects,
        projects,
        activeProject,
      };
    });
  }, []);

  const value = React.useMemo(
    () => ({
      ...state,
      setActiveWorkspace,
      setActiveProject,
      refreshProjects,
      createProject,
      updateProject,
      deleteProject,
    }),
    [
      state,
      setActiveWorkspace,
      setActiveProject,
      refreshProjects,
      createProject,
      updateProject,
      deleteProject,
    ]
  );

  return <ProjectContext.Provider value={value}>{children}</ProjectContext.Provider>;
}

export function useProjects(): ProjectContextType {
  const context = React.useContext(ProjectContext);

  if (context === undefined) {
    throw new Error('useProjects must be used within a ProjectProvider');
  }

  return context;
}

export function useActiveProject(): Project | null {
  const { activeProject } = useProjects();
  return activeProject;
}

export function useActiveWorkspace(): Workspace {
  const { activeWorkspace } = useProjects();
  return activeWorkspace;
}
