'use client';

import * as React from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowRight, Building2, Plus, RefreshCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useProjects } from '@/components/providers/project-provider';
import { CreateOrganizationDialog } from './create-organization-dialog';

function formatDate(value?: string | null) {
  if (!value) return '—';
  return new Date(value).toLocaleDateString();
}

function roleBadgeVariant(role?: string) {
  switch (role) {
    case 'owner':
      return 'default' as const;
    case 'admin':
      return 'secondary' as const;
    default:
      return 'outline' as const;
  }
}

export function OrganizationsListPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { organizations, allProjects, isLoading, refreshProjects } = useProjects();
  const isCreateDialogOpen = searchParams.get('new') === 'true';

  const projectCountByOrganization = React.useMemo(() => {
    const counts = new Map<string, number>();
    allProjects.forEach((project) => {
      if (!project.orgId) {
        return;
      }
      counts.set(project.orgId, (counts.get(project.orgId) ?? 0) + 1);
    });
    return counts;
  }, [allProjects]);

  const navigateWithParams = React.useCallback(
    (nextParams: URLSearchParams) => {
      const query = nextParams.toString();
      router.replace(query ? `/organizations?${query}` : '/organizations', { scroll: false });
    },
    [router]
  );

  const openCreateDialog = React.useCallback(() => {
    const nextParams = new URLSearchParams(searchParams.toString());
    nextParams.set('new', 'true');
    navigateWithParams(nextParams);
  }, [navigateWithParams, searchParams]);

  const closeCreateDialog = React.useCallback(() => {
    const nextParams = new URLSearchParams(searchParams.toString());
    nextParams.delete('new');
    navigateWithParams(nextParams);
  }, [navigateWithParams, searchParams]);

  const handleCreated = React.useCallback(
    (organization: { slug: string }) => {
      router.push(`/organizations/${organization.slug}`);
    },
    [router]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Organizations</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Shared organizations for teams, clients, and environments. Your personal area stays separate.
          </p>
        </div>

        <Button className="gap-2" onClick={openCreateDialog}>
          <Plus className="h-4 w-4" />
          New Organization
        </Button>
      </div>

      <CreateOrganizationDialog
        open={isCreateDialogOpen}
        onClose={closeCreateDialog}
        onCreated={handleCreated}
      />

      <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
        <div className="flex flex-col gap-3 border-b border-border px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2 text-sm font-medium text-foreground">
              <Building2 className="h-4 w-4 text-muted-foreground" />
              Your Organizations
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              Select an organization to manage projects, members, invitations, and settings.
            </p>
          </div>

          <Button variant="outline" size="sm" className="gap-2" onClick={refreshProjects}>
            <RefreshCcw className="h-4 w-4" />
            Refresh
          </Button>
        </div>

        {isLoading ? (
          <div className="p-10 text-sm text-muted-foreground">Loading organizations...</div>
        ) : organizations.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-4 px-6 py-16 text-center">
            <div className="rounded-2xl bg-muted p-4 text-muted-foreground">
              <Building2 className="h-7 w-7" />
            </div>
            <div>
              <h2 className="text-lg font-semibold">No organizations yet</h2>
              <p className="mt-2 max-w-md text-sm text-muted-foreground">
                Create your first organization to group shared projects, invite teammates, and keep client work separated.
              </p>
            </div>
            <Button className="gap-2" onClick={openCreateDialog}>
              <Plus className="h-4 w-4" />
              New Organization
            </Button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-5 py-3 font-medium">Name</th>
                  <th className="px-5 py-3 font-medium">Role</th>
                  <th className="px-5 py-3 font-medium">Plan</th>
                  <th className="px-5 py-3 font-medium">Projects</th>
                  <th className="px-5 py-3 font-medium">Created</th>
                  <th className="px-5 py-3 font-medium text-right">Open</th>
                </tr>
              </thead>
              <tbody>
                {organizations.map((organization) => {
                  const projectCount = projectCountByOrganization.get(organization.id) ?? 0;

                  return (
                    <tr
                      key={organization.id}
                      className="cursor-pointer border-t border-border transition-colors hover:bg-muted/30"
                      onClick={() => router.push(`/organizations/${organization.slug}`)}
                    >
                      <td className="px-5 py-4">
                        <div>
                          <p className="font-medium text-foreground">{organization.name}</p>
                          <p className="mt-1 text-xs text-muted-foreground">{organization.slug}</p>
                        </div>
                      </td>
                      <td className="px-5 py-4">
                        <Badge variant={roleBadgeVariant(organization.role)}>{organization.role}</Badge>
                      </td>
                      <td className="px-5 py-4 text-muted-foreground">{organization.plan}</td>
                      <td className="px-5 py-4 text-muted-foreground">{projectCount}</td>
                      <td className="px-5 py-4 text-muted-foreground">{formatDate(organization.createdAt)}</td>
                      <td className="px-5 py-4 text-right">
                        <button
                          type="button"
                          className="inline-flex items-center gap-1 text-sm font-medium text-primary"
                          onClick={(event) => {
                            event.stopPropagation();
                            router.push(`/organizations/${organization.slug}`);
                          }}
                        >
                          Open
                          <ArrowRight className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}