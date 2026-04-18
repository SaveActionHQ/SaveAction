'use client';

import * as React from 'react';
import Link from 'next/link';
import { Check, Loader2, X } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { useProjects, type Workspace } from '@/components/providers/project-provider';
import { useSlugCheck, slugify, isValidSlug } from '@/lib/hooks';
import type { Project } from '@/lib/api';
import { getProjectAccessLabel } from '@/lib/utils';

function PlusIcon({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M5 12h14" />
      <path d="M12 5v14" />
    </svg>
  );
}

function SearchIcon({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <circle cx="11" cy="11" r="8" />
      <path d="m21 21-4.3-4.3" />
    </svg>
  );
}

function formatDate(value?: string | null) {
  if (!value) return '—';
  return new Date(value).toLocaleDateString();
}

function FolderIcon({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />
    </svg>
  );
}

function CheckIcon({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

const PROJECT_COLORS = [
  '#5D5FEF',
  '#3B82F6',
  '#10B981',
  '#F59E0B',
  '#EF4444',
  '#8B5CF6',
  '#EC4899',
  '#06B6D4',
];

function SlugStatusIcon({ status }: { status: string }) {
  if (status === 'checking') {
    return <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />;
  }

  if (status === 'available') {
    return <Check className="h-4 w-4 text-emerald-500" />;
  }

  if (status === 'taken' || status === 'invalid') {
    return <X className="h-4 w-4 text-destructive" />;
  }

  return null;
}

interface ProjectDialogProps {
  open: boolean;
  onClose: () => void;
  defaultWorkspaceId: string;
  workspaces: Workspace[];
  onSubmit: (data: {
    name: string;
    orgId: string | null;
    slug: string;
    description: string;
    color: string;
  }) => Promise<void>;
  title: string;
  submitLabel: string;
}

function ProjectDialog({
  open,
  onClose,
  defaultWorkspaceId,
  workspaces,
  onSubmit,
  title,
  submitLabel,
}: ProjectDialogProps) {
  const [name, setName] = React.useState('');
  const [workspaceValue, setWorkspaceValue] = React.useState('personal');
  const [slugManuallyEdited, setSlugManuallyEdited] = React.useState(false);
  const [description, setDescription] = React.useState('');
  const [color, setColor] = React.useState(PROJECT_COLORS[0]);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const selectedOrgId = workspaceValue === 'personal' ? null : workspaceValue;
  const { slug, setSlugValue, slugStatus, slugError, slugBlocked } = useSlugCheck({
    orgId: selectedOrgId,
  });

  const workspaceOptions = React.useMemo(
    () => workspaces.map((workspace) => ({ value: workspace.id, label: workspace.name })),
    [workspaces]
  );

  React.useEffect(() => {
    if (!open) {
      return;
    }

    setName('');
    setSlugValue('');
    setWorkspaceValue(defaultWorkspaceId || PERSONAL_WORKSPACE_OPTION.value);
    setSlugManuallyEdited(false);
    setDescription('');
    setColor(PROJECT_COLORS[0]);
    setError(null);
  }, [defaultWorkspaceId, open, setSlugValue]);

  React.useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && open && !isSubmitting) {
        onClose();
      }
    };

    if (open) {
      document.addEventListener('keydown', handleEscape);
      document.body.style.overflow = 'hidden';
    }

    return () => {
      document.removeEventListener('keydown', handleEscape);
      document.body.style.overflow = '';
    };
  }, [isSubmitting, onClose, open]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();

    if (!name.trim()) {
      setError('Project name is required');
      return;
    }

    const finalSlug = slug || slugify(name);
    if (!isValidSlug(finalSlug)) {
      setError('Invalid slug. Use lowercase letters, numbers, and hyphens.');
      return;
    }

    if (slugBlocked) {
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      await onSubmit({
        name: name.trim(),
        orgId: selectedOrgId,
        slug: finalSlug,
        description: description.trim(),
        color,
      });
      onClose();
    } catch (submitError) {
      setError(
        submitError instanceof Error ? submitError.message : 'Failed to save project'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!open) {
    return null;
  }

  return (
    <>
      <div
        className="fixed inset-0 z-50 bg-background/80 backdrop-blur-sm"
        onClick={() => !isSubmitting && onClose()}
      />

      <div className="fixed left-1/2 top-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-lg border border-border bg-background p-6 shadow-lg">
        <h2 className="text-lg font-semibold">{title}</h2>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {error ? (
            <div className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              {error}
            </div>
          ) : null}

          <div className="space-y-2">
            <label htmlFor="project-name" className="text-sm font-medium">
              Project Name <span className="text-destructive">*</span>
            </label>
            <Input
              id="project-name"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (!slugManuallyEdited) {
                  setSlugValue(slugify(event.target.value));
                }
              }}
              placeholder="My Test Project"
              disabled={isSubmitting}
              autoFocus
            />
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium">Workspace</label>
            <Select
              value={workspaceValue}
              onValueChange={setWorkspaceValue}
              options={workspaceOptions}
              disabled={isSubmitting}
            />
            <p className="text-xs text-muted-foreground">
              Choose which workspace this project belongs to, including your personal workspace or a shared organization.
            </p>
          </div>

          <div className="space-y-2">
            <label htmlFor="project-slug" className="text-sm font-medium">
              Project Slug <span className="text-destructive">*</span>
            </label>
            <div className="flex items-center gap-2">
              <Input
                id="project-slug"
                value={slug}
                onChange={(event) => {
                  const cleaned = event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '');
                  setSlugValue(cleaned);
                  setSlugManuallyEdited(true);
                }}
                placeholder="my-test-project"
                disabled={isSubmitting}
                className={
                  slugError
                    ? 'border-destructive'
                    : slugStatus === 'available'
                      ? 'border-emerald-500'
                      : ''
                }
              />
              <div className="flex w-6 items-center justify-center">
                <SlugStatusIcon status={slugStatus} />
              </div>
            </div>
            {slugError ? (
              <p className="text-xs text-destructive">{slugError}</p>
            ) : slugStatus === 'available' ? (
              <p className="text-xs text-emerald-500">Slug is available.</p>
            ) : slugStatus === 'checking' ? (
              <p className="text-xs text-muted-foreground">Checking availability...</p>
            ) : (
              <p className="text-xs text-muted-foreground">
                Unique within the selected workspace. Auto-generated from the project name unless you override it.
              </p>
            )}
          </div>

          <div className="space-y-2">
            <label htmlFor="project-description" className="text-sm font-medium">
              Description
            </label>
            <Input
              id="project-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Optional description for the project"
              disabled={isSubmitting}
            />
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium">Color</label>
            <div className="flex flex-wrap gap-2">
              {PROJECT_COLORS.map((projectColor) => (
                <button
                  key={projectColor}
                  type="button"
                  onClick={() => setColor(projectColor)}
                  className="relative h-8 w-8 rounded-full transition-transform hover:scale-110 focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2"
                  style={{ backgroundColor: projectColor }}
                  disabled={isSubmitting}
                >
                  {color === projectColor ? (
                    <CheckIcon className="absolute inset-0 m-auto h-4 w-4 text-white" />
                  ) : null}
                </button>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-4">
            <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isSubmitting || slugBlocked || slugStatus === 'checking'}
            >
              {isSubmitting ? 'Saving...' : submitLabel}
            </Button>
          </div>
        </form>
      </div>
    </>
  );
}

function getWorkspaceLabel(project: Project, organizationNames: Map<string, string>) {
  return project.orgId ? organizationNames.get(project.orgId) ?? 'Organization' : 'Personal';
}

function accessBadgeVariant(accessRole?: Project['accessRole']) {
  switch (accessRole) {
    case 'owner':
      return 'default' as const;
    case 'admin':
      return 'secondary' as const;
    default:
      return 'outline' as const;
  }
}

function ProjectRow({
  project,
  workspaceLabel,
  accessLabel,
}: {
  project: Project;
  workspaceLabel: string;
  accessLabel: string;
}) {
  return (
    <tr className="border-t border-border transition-colors hover:bg-muted/20">
      <td className="px-5 py-4">
        <div className="flex items-start gap-3">
          <div
            className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
            style={{ backgroundColor: project.color || '#5D5FEF' }}
          >
            <FolderIcon className="h-5 w-5 text-white" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Link href={`/projects/${project.slug}`} className="font-medium text-foreground hover:text-primary">
                {project.name}
              </Link>
              {project.isDefault ? <Badge variant="secondary">Default</Badge> : null}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">{project.slug}</p>
            {project.description ? (
              <p className="mt-2 max-w-xl text-sm text-muted-foreground">{project.description}</p>
            ) : null}
          </div>
        </div>
      </td>
      <td className="px-5 py-4 text-muted-foreground">{workspaceLabel}</td>
      <td className="px-5 py-4">
        <Badge variant={accessBadgeVariant(project.accessRole)}>{accessLabel}</Badge>
      </td>
      <td className="px-5 py-4 text-muted-foreground">{formatDate(project.createdAt)}</td>
      <td className="px-5 py-4 text-right">
        <Link href={`/projects/${project.slug}`} className="text-sm font-medium text-primary hover:underline">
          Open
        </Link>
      </td>
    </tr>
  );
}

function ProjectListCard({
  project,
  workspaceLabel,
  accessLabel,
}: {
  project: Project;
  workspaceLabel: string;
  accessLabel: string;
}) {
  return (
    <Link href={`/projects/${project.slug}`} className="block rounded-2xl border border-border bg-card p-4 transition-colors hover:bg-muted/20">
      <div className="flex items-start gap-3">
        <div
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
          style={{ backgroundColor: project.color || '#5D5FEF' }}
        >
          <FolderIcon className="h-5 w-5 text-white" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="truncate font-medium text-foreground">{project.name}</p>
            {project.isDefault ? <Badge variant="secondary">Default</Badge> : null}
          </div>
          <p className="mt-1 text-xs text-muted-foreground">{workspaceLabel}</p>
          {project.description ? (
            <p className="mt-2 text-sm text-muted-foreground">{project.description}</p>
          ) : null}
          <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
            <Badge variant={accessBadgeVariant(project.accessRole)}>{accessLabel}</Badge>
            <span>{formatDate(project.createdAt)}</span>
          </div>
        </div>
      </div>
    </Link>
  );
}

function EmptyState({
  title,
  description,
  onCreateClick,
}: {
  title: string;
  description: string;
  onCreateClick: () => void;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border py-16">
      <div className="flex h-16 w-16 items-center justify-center rounded-full bg-muted">
        <FolderIcon className="h-8 w-8 text-muted-foreground" />
      </div>
      <h3 className="mt-4 text-lg font-semibold">{title}</h3>
      <p className="mt-2 max-w-sm text-center text-sm text-muted-foreground">
        {description}
      </p>
      <Button onClick={onCreateClick} className="mt-6">
        <PlusIcon className="mr-2 h-4 w-4" />
        Create Project
      </Button>
    </div>
  );
}

function ProjectsSkeleton() {
  return (
    <div className="rounded-2xl border border-border bg-card p-5">
      <div className="space-y-3">
        {[1, 2, 3, 4].map((item) => (
          <div key={item} className="flex items-center gap-3 rounded-xl border border-border p-4">
            <div className="h-10 w-10 rounded-xl bg-muted" />
            <div className="flex-1 space-y-2">
              <div className="h-4 w-40 rounded bg-muted" />
              <div className="h-3 w-24 rounded bg-muted" />
            </div>
            <div className="hidden h-4 w-20 rounded bg-muted md:block" />
            <div className="hidden h-4 w-16 rounded bg-muted md:block" />
          </div>
        ))}
      </div>
    </div>
  );
}

const PERSONAL_WORKSPACE_OPTION = {
  value: 'personal',
  label: 'Personal',
};

function ProjectsPageContent() {
  const searchParams = useSearchParams();
  const {
    activeWorkspace,
    allProjects,
    workspaces,
    isLoading,
    error,
    createProject,
    refreshProjects,
  } = useProjects();

  const [showCreateDialog, setShowCreateDialog] = React.useState(false);
  const [searchQuery, setSearchQuery] = React.useState('');
  const [workspaceFilter, setWorkspaceFilter] = React.useState('all');

  React.useEffect(() => {
    if (searchParams.get('new') === 'true') {
      setShowCreateDialog(true);
    }
  }, [searchParams]);

  const organizationWorkspaces = React.useMemo(
    () => workspaces.filter((workspace) => workspace.type === 'organization'),
    [workspaces]
  );
  const organizationNames = React.useMemo(
    () =>
      new Map(
        organizationWorkspaces.map((workspace) => [workspace.orgId ?? workspace.id, workspace.name])
      ),
    [organizationWorkspaces]
  );
  const organizationRoles = React.useMemo(
    () =>
      new Map(
        organizationWorkspaces.map((workspace) => [workspace.orgId ?? workspace.id, workspace.role])
      ),
    [organizationWorkspaces]
  );

  const workspaceOptions = React.useMemo(
    () => [
      { value: 'all', label: 'All Workspaces' },
      ...workspaces.map((workspace) => ({
        value: workspace.id,
        label: workspace.name,
      })),
    ],
    [workspaces]
  );

  const filteredProjects = React.useMemo(() => {
    const query = searchQuery.toLowerCase();
    return allProjects.filter((project) => {
      const matchesWorkspace =
        workspaceFilter === 'all'
          ? true
          : workspaceFilter === PERSONAL_WORKSPACE_OPTION.value
            ? !project.orgId
            : project.orgId === workspaceFilter;

      if (!matchesWorkspace) {
        return false;
      }

      if (!query.trim()) {
        return true;
      }

      return (
        project.name.toLowerCase().includes(query) ||
        project.slug.toLowerCase().includes(query) ||
        project.description?.toLowerCase().includes(query)
      );
    });
  }, [allProjects, searchQuery, workspaceFilter]);

  const currentWorkspaceLabel =
    activeWorkspace.type === 'personal' ? 'Personal' : activeWorkspace.name;

  const handleCreateProject = React.useCallback(
    async (data: {
      name: string;
      orgId: string | null;
      slug: string;
      description: string;
      color: string;
    }) => {
      await createProject({
        name: data.name,
        orgId: data.orgId,
        slug: data.slug,
        description: data.description || undefined,
        color: data.color,
      });
    },
    [createProject]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">All Projects</h1>
          <p className="text-sm text-muted-foreground">
            Review every project across your personal and organization workspaces from one place.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="outline" asChild>
            <Link href="/organizations">Manage Organizations</Link>
          </Button>
          <Button onClick={() => setShowCreateDialog(true)}>
            <PlusIcon className="mr-2 h-4 w-4" />
            New Project
          </Button>
        </div>
      </div>

      <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
        <div className="flex flex-col gap-3 border-b border-border px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2 text-sm font-medium text-foreground">
              <FolderIcon className="h-4 w-4 text-muted-foreground" />
              Project Directory
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              Filter by workspace when needed. New projects default to {currentWorkspaceLabel}.
            </p>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="min-w-52">
              <Select value={workspaceFilter} onValueChange={setWorkspaceFilter} options={workspaceOptions} />
            </div>
            <div className="relative min-w-0 sm:w-72">
              <SearchIcon className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Search projects"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                className="pl-9"
              />
            </div>
          </div>
        </div>

        {error ? (
          <div className="border-b border-destructive/30 bg-destructive/10 px-5 py-4">
            <p className="text-sm text-destructive">{error}</p>
            <Button
              variant="ghost"
              onClick={refreshProjects}
              className="mt-2 h-auto p-0 text-destructive hover:text-destructive"
            >
              Try again
            </Button>
          </div>
        ) : null}

        <div className="p-5">
          {isLoading ? <ProjectsSkeleton /> : null}

          {!isLoading && !error && allProjects.length === 0 ? (
            <EmptyState
              title="No projects yet"
              description="Create your first project to organize recordings, runs, suites, and schedules across your personal and organization workspaces."
              onCreateClick={() => setShowCreateDialog(true)}
            />
          ) : null}

          {!isLoading && !error && allProjects.length > 0 && filteredProjects.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border py-12 text-center">
              <p className="text-sm text-muted-foreground">
                No projects match the current filters.
              </p>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSearchQuery('');
                  setWorkspaceFilter('all');
                }}
                className="mt-2"
              >
                Reset filters
              </Button>
            </div>
          ) : null}

          {!isLoading && !error && filteredProjects.length > 0 ? (
            <>
              <div className="space-y-3 md:hidden">
                {filteredProjects.map((project) => (
                  <ProjectListCard
                    key={project.id}
                    project={project}
                    workspaceLabel={getWorkspaceLabel(project, organizationNames)}
                    accessLabel={getProjectAccessLabel(
                      project,
                      project.orgId ? organizationRoles.get(project.orgId) : undefined
                    )}
                  />
                ))}
              </div>

              <div className="hidden overflow-x-auto md:block">
                <table className="min-w-full text-sm">
                  <thead className="bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="px-5 py-3 font-medium">Name</th>
                      <th className="px-5 py-3 font-medium">Workspace</th>
                      <th className="px-5 py-3 font-medium">Access</th>
                      <th className="px-5 py-3 font-medium">Created</th>
                      <th className="px-5 py-3 text-right font-medium">Open</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredProjects.map((project) => (
                      <ProjectRow
                        key={project.id}
                        project={project}
                        workspaceLabel={getWorkspaceLabel(project, organizationNames)}
                        accessLabel={getProjectAccessLabel(
                          project,
                          project.orgId ? organizationRoles.get(project.orgId) : undefined
                        )}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : null}
        </div>
      </section>

      <ProjectDialog
        open={showCreateDialog}
        onClose={() => setShowCreateDialog(false)}
        defaultWorkspaceId={activeWorkspace.id}
        workspaces={workspaces}
        onSubmit={handleCreateProject}
        title="Create Project"
        submitLabel="Create Project"
      />
    </div>
  );
}

export default function ProjectsPage() {
  return (
    <React.Suspense fallback={<ProjectsSkeleton />}>
      <ProjectsPageContent />
    </React.Suspense>
  );
}
