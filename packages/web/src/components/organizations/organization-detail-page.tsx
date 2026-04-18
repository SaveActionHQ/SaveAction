'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  FolderOpen,
  Key,
  Loader2,
  MailPlus,
  Plus,
  RefreshCcw,
  Settings2,
  Trash2,
  Users,
  Webhook,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogContent,
  DialogFooter,
} from '@/components/ui/dialog';
import { Select } from '@/components/ui/select';
import { ApiTokensSettings, WebhooksSettings } from '@/components/settings';
import { useProjects, type Workspace } from '@/components/providers/project-provider';
import { useAuth } from '@/components/providers/auth-provider';
import { useToast } from '@/components/providers/toast-provider';
import {
  api,
  type OrganizationInvite,
  type OrganizationMember,
  type Organization,
  type OrganizationRole,
} from '@/lib/api';
import {
  slugify,
  useOrganizationFromSlug,
  useOrganizationSlugCheck,
  type SlugStatus,
} from '@/lib/hooks';
import { getProjectAccessLabel } from '@/lib/utils';

type OrganizationTab = 'projects' | 'members' | 'invitations' | 'tokens' | 'webhooks' | 'settings';

const tabs: Array<{ id: OrganizationTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'projects', label: 'Projects', icon: FolderOpen },
  { id: 'members', label: 'Members', icon: Users },
  { id: 'invitations', label: 'Invitations', icon: MailPlus },
  { id: 'tokens', label: 'API Tokens', icon: Key },
  { id: 'webhooks', label: 'Webhooks', icon: Webhook },
  { id: 'settings', label: 'Settings', icon: Settings2 },
];

const MEMBER_ROLE_OPTIONS = [
  { value: 'admin', label: 'Admin' },
  { value: 'member', label: 'Member' },
  { value: 'viewer', label: 'Viewer' },
] as const;

function formatDate(value?: string | null) {
  if (!value) return '—';
  return new Date(value).toLocaleString();
}

function roleBadgeVariant(role?: OrganizationRole) {
  switch (role) {
    case 'owner':
      return 'default' as const;
    case 'admin':
      return 'secondary' as const;
    default:
      return 'outline' as const;
  }
}

function SlugStatusIcon({ status }: { status: SlugStatus }) {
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

function toWorkspace(organization: {
  id: string;
  name: string;
  slug: string;
  role?: OrganizationRole;
}): Workspace {
  return {
    id: organization.id,
    orgId: organization.id,
    type: 'organization',
    name: organization.name,
    slug: organization.slug,
    role: organization.role ?? 'member',
  };
}

export function OrganizationDetailPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user } = useAuth();
  const { success, error: toastError } = useToast();
  const { allProjects, setActiveWorkspace, refreshProjects, isLoading } = useProjects();
  const {
    organizationSlug: routeOrganizationSlug,
    organizationId,
    organization: resolvedOrganization,
  } = useOrganizationFromSlug();
  const tabParam = searchParams.get('tab');
  const requestedTab: OrganizationTab = tabs.some((tab) => tab.id === tabParam)
    ? (tabParam as OrganizationTab)
    : 'projects';

  const [organizationFallback, setOrganizationFallback] = React.useState<Organization | null>(null);

  React.useEffect(() => {
    setOrganizationFallback((current) => {
      if (!current) {
        return current;
      }

      return current.id === routeOrganizationSlug || current.slug === routeOrganizationSlug
        ? current
        : null;
    });
  }, [routeOrganizationSlug]);

  React.useEffect(() => {
    if (resolvedOrganization) {
      setOrganizationFallback(resolvedOrganization);
    }
  }, [resolvedOrganization]);

  const organization = resolvedOrganization ?? organizationFallback;
  const currentOrganizationId = organization?.id ?? organizationId;
  const currentOrganizationPath = organization?.slug ?? routeOrganizationSlug;
  const projects = React.useMemo(
    () => allProjects.filter((project) => project.orgId === currentOrganizationId),
    [allProjects, currentOrganizationId]
  );

  const [members, setMembers] = React.useState<OrganizationMember[]>([]);
  const [invites, setInvites] = React.useState<OrganizationInvite[]>([]);
  const [isLoadingMembers, setIsLoadingMembers] = React.useState(false);
  const [isLoadingInvites, setIsLoadingInvites] = React.useState(false);
  const [busyMemberId, setBusyMemberId] = React.useState<string | null>(null);
  const [busyInviteId, setBusyInviteId] = React.useState<string | null>(null);
  const [inviteEmail, setInviteEmail] = React.useState('');
  const [inviteRole, setInviteRole] = React.useState<Exclude<OrganizationRole, 'owner'>>('member');
  const [isInvitingMember, setIsInvitingMember] = React.useState(false);
  const [organizationName, setOrganizationName] = React.useState('');
  const [slugManuallyEdited, setSlugManuallyEdited] = React.useState(false);
  const {
    slug: organizationSlug,
    setSlugValue: setOrganizationSlug,
    setSlug: setOrganizationSlugDirect,
    slugStatus,
    slugError,
    slugBlocked,
  } = useOrganizationSlugCheck({
    excludeOrganizationId: currentOrganizationId || undefined,
    originalSlug: organization?.slug,
  });
  const [isSavingOrganization, setIsSavingOrganization] = React.useState(false);
  const [showDeleteOrgDialog, setShowDeleteOrgDialog] = React.useState(false);
  const [deleteOrgConfirmText, setDeleteOrgConfirmText] = React.useState('');
  const [isDeletingOrganization, setIsDeletingOrganization] = React.useState(false);

  React.useEffect(() => {
    setOrganizationName(organization?.name ?? '');
    setOrganizationSlugDirect(organization?.slug ?? '');
    setSlugManuallyEdited(false);
  }, [organization, setOrganizationSlugDirect]);

  React.useEffect(() => {
    if (!resolvedOrganization || routeOrganizationSlug === resolvedOrganization.slug) {
      return;
    }

    const query = searchParams.toString();
    router.replace(query ? `/organizations/${resolvedOrganization.slug}?${query}` : `/organizations/${resolvedOrganization.slug}`, {
      scroll: false,
    });
  }, [resolvedOrganization, routeOrganizationSlug, router, searchParams]);

  const buildOrganizationHref = React.useCallback(
    (tab: OrganizationTab, slugOverride?: string) => {
      const nextParams = new URLSearchParams(searchParams.toString());
      if (tab === 'projects') {
        nextParams.delete('tab');
      } else {
        nextParams.set('tab', tab);
      }

      const query = nextParams.toString();
      const path = `/organizations/${slugOverride ?? currentOrganizationPath}`;
      return query ? `${path}?${query}` : path;
    },
    [currentOrganizationPath, searchParams]
  );

  const canManageOrganization =
    organization?.role === 'owner' || organization?.role === 'admin';
  const canDeleteOrganization = organization?.role === 'owner';
  const visibleTabs = tabs.filter((tab) => {
    if (tab.id === 'projects' || tab.id === 'members') {
      return true;
    }

    return canManageOrganization;
  });
  const activeTab: OrganizationTab = visibleTabs.some((tab) => tab.id === requestedTab)
    ? requestedTab
    : 'projects';

  React.useEffect(() => {
    if (!currentOrganizationPath || requestedTab === activeTab) {
      return;
    }

    router.replace(buildOrganizationHref(activeTab), { scroll: false });
  }, [activeTab, buildOrganizationHref, currentOrganizationPath, requestedTab, router]);

  const loadMembers = React.useCallback(async () => {
    if (!currentOrganizationId) {
      return;
    }

    try {
      setIsLoadingMembers(true);
      const result = await api.listOrganizationMembers(currentOrganizationId);
      setMembers(result);
    } catch (error) {
      toastError(
        'Failed to load members',
        error instanceof Error ? error.message : 'Unknown error'
      );
    } finally {
      setIsLoadingMembers(false);
    }
  }, [currentOrganizationId, toastError]);

  const loadInvites = React.useCallback(async () => {
    if (!currentOrganizationId) {
      return;
    }

    try {
      setIsLoadingInvites(true);
      const result = await api.listOrganizationInvites(currentOrganizationId);
      setInvites(result);
    } catch (error) {
      toastError(
        'Failed to load invitations',
        error instanceof Error ? error.message : 'Unknown error'
      );
    } finally {
      setIsLoadingInvites(false);
    }
  }, [currentOrganizationId, toastError]);

  React.useEffect(() => {
    if (activeTab === 'members' || activeTab === 'settings') {
      void loadMembers();
    }
    if (activeTab === 'invitations') {
      void loadInvites();
    }
  }, [activeTab, loadInvites, loadMembers]);

  const setActiveTab = (tab: OrganizationTab) => {
    router.replace(buildOrganizationHref(tab), { scroll: false });
  };

  const handleCreateProject = () => {
    if (!organization || !canManageOrganization) {
      return;
    }
    setActiveWorkspace(toWorkspace(organization));
    router.push('/projects?new=true');
  };

  const handleUpdateOrganization = async () => {
    if (!organization || slugBlocked || slugStatus === 'checking') {
      return;
    }

    setIsSavingOrganization(true);
    try {
      const updated = await api.updateOrganization(organization.id, {
        name: organizationName.trim() || undefined,
        slug: organizationSlug.trim() || undefined,
      });
      setOrganizationFallback(updated);
      router.replace(buildOrganizationHref(activeTab, updated.slug), { scroll: false });
      await refreshProjects();
      success('Organization updated', `${updated.name} has been updated.`);
    } catch (error) {
      toastError(
        'Failed to update organization',
        error instanceof Error ? error.message : 'Unknown error'
      );
    } finally {
      setIsSavingOrganization(false);
    }
  };

  const handleDeleteOrganization = async () => {
    if (!organization) return;

    setIsDeletingOrganization(true);
    try {
      await api.deleteOrganization(organization.id);
      await refreshProjects();
      success('Organization deleted', `${organization.name} has been permanently deleted.`);
      router.push('/organizations');
    } catch (error) {
      toastError(
        'Failed to delete organization',
        error instanceof Error ? error.message : 'Unknown error'
      );
    } finally {
      setIsDeletingOrganization(false);
      setShowDeleteOrgDialog(false);
    }
  };

  const canDeleteOrgConfirmed = deleteOrgConfirmText === organization?.name;

  const handleInviteMember = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!organization) {
      return;
    }

    setIsInvitingMember(true);
    try {
      await api.inviteOrganizationMember(organization.id, {
        email: inviteEmail.trim(),
        role: inviteRole,
      });
      setInviteEmail('');
      setInviteRole('member');
      await loadInvites();
      success('Invitation sent', 'Organization invitation sent successfully.');
    } catch (error) {
      toastError(
        'Failed to send invite',
        error instanceof Error ? error.message : 'Unknown error'
      );
    } finally {
      setIsInvitingMember(false);
    }
  };

  const handleChangeMemberRole = async (
    member: OrganizationMember,
    role: Exclude<OrganizationRole, 'owner'>
  ) => {
    if (!organization) {
      return;
    }

    setBusyMemberId(member.userId);
    try {
      await api.updateOrganizationMemberRole(organization.id, member.userId, role);
      await loadMembers();
      success('Role updated', `${member.email} is now ${role}.`);
    } catch (error) {
      toastError(
        'Failed to update member',
        error instanceof Error ? error.message : 'Unknown error'
      );
    } finally {
      setBusyMemberId(null);
    }
  };

  const handleRemoveMember = async (member: OrganizationMember) => {
    if (!organization) {
      return;
    }

    const confirmed = window.confirm(`Remove ${member.email} from ${organization.name}?`);
    if (!confirmed) {
      return;
    }

    setBusyMemberId(member.userId);
    try {
      await api.removeOrganizationMember(organization.id, member.userId);
      await loadMembers();
      success('Member removed', `${member.email} has been removed.`);
    } catch (error) {
      toastError(
        'Failed to remove member',
        error instanceof Error ? error.message : 'Unknown error'
      );
    } finally {
      setBusyMemberId(null);
    }
  };

  const handleRevokeInvite = async (invite: OrganizationInvite) => {
    if (!organization) {
      return;
    }

    const confirmed = window.confirm(`Revoke the invitation for ${invite.email}?`);
    if (!confirmed) {
      return;
    }

    setBusyInviteId(invite.id);
    try {
      await api.revokeOrganizationInvite(organization.id, invite.id);
      await loadInvites();
      success('Invitation revoked', `${invite.email} has been revoked.`);
    } catch (error) {
      toastError(
        'Failed to revoke invite',
        error instanceof Error ? error.message : 'Unknown error'
      );
    } finally {
      setBusyInviteId(null);
    }
  };

  const organizationHasChanges =
    organization !== null &&
    (organizationName !== organization.name || organizationSlug !== organization.slug);

  const organizationSaveDisabled =
    !canManageOrganization ||
    !organizationHasChanges ||
    isSavingOrganization ||
    slugStatus === 'checking' ||
    slugBlocked;

  if (!organization && isLoading) {
    return (
      <Card className="rounded-2xl border-border">
        <CardContent className="flex items-center justify-center p-8">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </CardContent>
      </Card>
    );
  }

  if (!organization) {
    return (
      <Card className="rounded-2xl border-border">
        <CardContent className="flex flex-col gap-4 p-8">
          <div>
            <h1 className="text-xl font-semibold">Organization not found</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              The selected organization could not be found in your accessible organizations.
            </p>
          </div>
          <div>
            <Button asChild variant="outline">
              <Link href="/organizations">Back to organizations</Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Link href="/organizations" className="hover:text-foreground">
          Organizations
        </Link>
        <span>/</span>
        <span>{organization.name}</span>
      </div>

      <div className="flex flex-col gap-4 border-b border-border pb-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-3xl font-semibold tracking-tight">{organization.name}</h1>
            <Badge variant="outline">{organization.plan}</Badge>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">
            Manage projects, collaborators, invitations, and organization settings.
          </p>
        </div>
      </div>

      <div className="grid gap-6 md:grid-cols-[220px_minmax(0,1fr)]">
        <aside className="h-fit rounded-2xl border border-border bg-card p-3 md:sticky md:top-6">
          <div className="flex gap-2 overflow-x-auto pb-1 md:block md:space-y-2 md:overflow-visible md:pb-0">
            {visibleTabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;

              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={
                    active
                      ? 'flex shrink-0 items-center gap-3 rounded-xl bg-primary/10 px-3 py-2.5 text-sm font-medium text-primary md:w-full'
                      : 'flex shrink-0 items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground md:w-full'
                  }
                >
                  <Icon className="h-4 w-4" />
                  <span className="whitespace-nowrap">{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="mt-3 border-t border-border pt-3">
            <Button variant="ghost" className="w-full justify-start gap-2" asChild>
              <Link href="/organizations">
                <ArrowLeft className="h-4 w-4" />
                Back to list
              </Link>
            </Button>
          </div>
        </aside>

        <section className="min-w-0 rounded-2xl border border-border bg-card p-5">
          {activeTab === 'projects' ? (
            <div className="space-y-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-xl font-semibold">Projects</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Projects that belong to {organization.name}.
                  </p>
                </div>

                <div className="flex gap-3">
                  <Button variant="outline" size="sm" className="gap-2" onClick={refreshProjects}>
                    <RefreshCcw className="h-4 w-4" />
                    Refresh
                  </Button>
                  {canManageOrganization ? (
                    <Button size="sm" className="gap-2" onClick={handleCreateProject}>
                      <Plus className="h-4 w-4" />
                      New Project
                    </Button>
                  ) : null}
                </div>
              </div>

              {projects.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-border px-6 py-12 text-center">
                  <FolderOpen className="mx-auto h-8 w-8 text-muted-foreground" />
                  <h3 className="mt-4 text-lg font-semibold">No projects yet</h3>
                  <p className="mt-2 text-sm text-muted-foreground">
                    {canManageOrganization
                      ? 'Create the first project for this organization to start grouping recordings, runs, and suites.'
                      : 'No projects have been created for this organization yet.'}
                  </p>
                  {canManageOrganization ? (
                    <Button className="mt-5 gap-2" onClick={handleCreateProject}>
                      <Plus className="h-4 w-4" />
                      New Project
                    </Button>
                  ) : null}
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-border">
                  <table className="min-w-full text-sm">
                    <thead className="bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                      <tr>
                        <th className="px-4 py-3 font-medium">Name</th>
                        <th className="px-4 py-3 font-medium">Slug</th>
                        <th className="px-4 py-3 font-medium">Access</th>
                        <th className="px-4 py-3 font-medium">Created</th>
                      </tr>
                    </thead>
                    <tbody>
                      {projects.map((project) => (
                        <tr key={project.id} className="border-t border-border hover:bg-muted/20">
                          <td className="px-4 py-3 font-medium">
                            <Link href={`/projects/${project.slug}`} className="hover:text-primary">
                              {project.name}
                            </Link>
                          </td>
                          <td className="px-4 py-3 text-muted-foreground">{project.slug}</td>
                          <td className="px-4 py-3 text-muted-foreground">
                            {getProjectAccessLabel(project, organization.role)}
                          </td>
                          <td className="px-4 py-3 text-muted-foreground">{formatDate(project.createdAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : null}

          {activeTab === 'members' ? (
            <div className="space-y-5">
              <div>
                <h2 className="text-xl font-semibold">Members</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Review who has access to this organization and update roles where allowed.
                </p>
              </div>

              {isLoadingMembers ? (
                <div className="text-sm text-muted-foreground">Loading members...</div>
              ) : members.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border px-6 py-10 text-sm text-muted-foreground">
                  No members found.
                </div>
              ) : (
                <div className="space-y-3">
                  {members.map((member) => {
                    const isCurrentUser = member.userId === user?.id;
                    const isOwner = member.role === 'owner';
                    const canEditMember = canManageOrganization && !isOwner;
                    const isBusy = busyMemberId === member.userId;

                    return (
                      <div
                        key={member.userId}
                        className="flex flex-col gap-4 rounded-xl border border-border px-4 py-4 lg:flex-row lg:items-center lg:justify-between"
                      >
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-medium">{member.name || member.email}</p>
                            {isCurrentUser ? <Badge variant="outline">You</Badge> : null}
                            <Badge variant={roleBadgeVariant(member.role)}>{member.role}</Badge>
                          </div>
                          <p className="mt-1 text-sm text-muted-foreground">{member.email}</p>
                          <p className="mt-1 text-xs text-muted-foreground">Joined {formatDate(member.joinedAt)}</p>
                        </div>

                        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                          {isOwner ? (
                            <Badge variant="default">Owner</Badge>
                          ) : (
                            <Select
                              value={member.role}
                              onValueChange={(value) =>
                                handleChangeMemberRole(member, value as Exclude<OrganizationRole, 'owner'>)
                              }
                              options={MEMBER_ROLE_OPTIONS.map((option) => ({
                                value: option.value,
                                label: option.label,
                              }))}
                              disabled={!canEditMember || isBusy}
                              className="min-w-35"
                            />
                          )}

                          <Button
                            variant="outline"
                            className="gap-2"
                            disabled={!canEditMember || isBusy}
                            onClick={() => handleRemoveMember(member)}
                          >
                            <Trash2 className="h-4 w-4" />
                            Remove
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : null}

          {activeTab === 'invitations' ? (
            <div className="space-y-5">
              <div>
                <h2 className="text-xl font-semibold">Invitations</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Invite teammates and manage pending organization access.
                </p>
              </div>

              <form className="grid gap-3 rounded-xl border border-border p-4 lg:grid-cols-[1.4fr,180px,auto]" onSubmit={handleInviteMember}>
                <Input
                  type="email"
                  value={inviteEmail}
                  onChange={(event) => setInviteEmail(event.target.value)}
                  placeholder="teammate@example.com"
                  disabled={!canManageOrganization || isInvitingMember}
                />
                <Select
                  value={inviteRole}
                  onValueChange={(value) => setInviteRole(value as Exclude<OrganizationRole, 'owner'>)}
                  options={MEMBER_ROLE_OPTIONS.map((option) => ({
                    value: option.value,
                    label: option.label,
                  }))}
                  disabled={!canManageOrganization || isInvitingMember}
                />
                <Button type="submit" isLoading={isInvitingMember} disabled={!canManageOrganization}>
                  Send Invite
                </Button>
              </form>

              {isLoadingInvites ? (
                <div className="text-sm text-muted-foreground">Loading invitations...</div>
              ) : invites.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border px-6 py-10 text-sm text-muted-foreground">
                  No invitations yet.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-border">
                  <table className="min-w-full text-sm">
                    <thead className="bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                      <tr>
                        <th className="px-4 py-3 font-medium">Email</th>
                        <th className="px-4 py-3 font-medium">Role</th>
                        <th className="px-4 py-3 font-medium">Status</th>
                        <th className="px-4 py-3 font-medium">Expires</th>
                        <th className="px-4 py-3 font-medium text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {invites.map((invite) => {
                        const isBusy = busyInviteId === invite.id;

                        return (
                          <tr key={invite.id} className="border-t border-border hover:bg-muted/20">
                            <td className="px-4 py-3 font-medium">{invite.email}</td>
                            <td className="px-4 py-3">
                              <Badge variant={roleBadgeVariant(invite.role)}>{invite.role}</Badge>
                            </td>
                            <td className="px-4 py-3 text-muted-foreground">{invite.status}</td>
                            <td className="px-4 py-3 text-muted-foreground">{formatDate(invite.expiresAt)}</td>
                            <td className="px-4 py-3 text-right">
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={!canManageOrganization || invite.status !== 'pending' || isBusy}
                                onClick={() => handleRevokeInvite(invite)}
                              >
                                Revoke
                              </Button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : null}

          {activeTab === 'settings' ? (
            <div className="space-y-5">
              <div>
                <h2 className="text-xl font-semibold">Settings</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Update organization metadata and delete the organization when necessary.
                </p>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <div className="space-y-2">
                  <label className="text-sm font-medium">Organization name</label>
                  <Input
                    value={organizationName}
                    onChange={(event) => {
                      setOrganizationName(event.target.value);
                      if (!slugManuallyEdited) {
                        setOrganizationSlug(slugify(event.target.value));
                      }
                    }}
                    disabled={!canManageOrganization || isSavingOrganization}
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-medium">Organization slug</label>
                  <div className="flex items-center gap-2">
                    <Input
                      value={organizationSlug}
                      onChange={(event) => {
                        setOrganizationSlug(event.target.value);
                        setSlugManuallyEdited(true);
                      }}
                      disabled={!canManageOrganization || isSavingOrganization}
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
                      Auto-generated from the organization name unless you override it.
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                <Badge variant={roleBadgeVariant(organization.role)}>{organization.role}</Badge>
                <span>Plan: {organization.plan}</span>
                <span>Created: {formatDate(organization.createdAt)}</span>
              </div>

              <div className="flex flex-wrap gap-3">
                <Button
                  onClick={handleUpdateOrganization}
                  disabled={organizationSaveDisabled}
                  isLoading={isSavingOrganization}
                >
                  Save Organization
                </Button>
              </div>

              {canDeleteOrganization ? (
                <Card className="border-destructive/50 mt-6">
                  <CardHeader>
                    <CardTitle className="text-destructive flex items-center gap-2">
                      <AlertTriangle className="h-5 w-5" />
                      Danger Zone
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="rounded-lg border border-destructive/30 p-4">
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <h3 className="text-sm font-semibold">Delete this organization</h3>
                          <p className="text-sm text-muted-foreground mt-1">
                            Once you delete an organization, there is no going back. This will
                            permanently delete the{' '}
                            <span className="font-medium text-foreground">
                              {organization.name}
                            </span>{' '}
                            organization, all its projects, test suites, tests, recordings, runs,
                            and schedules associated with it.
                          </p>
                        </div>
                        <Button
                          variant="destructive"
                          size="sm"
                          className="shrink-0"
                          onClick={() => setShowDeleteOrgDialog(true)}
                        >
                          Delete organization
                        </Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ) : null}
            </div>
          ) : null}

          {activeTab === 'tokens' ? (
            <ApiTokensSettings
              organization={{
                id: organization.id,
                name: organization.name,
                slug: organization.slug,
              }}
            />
          ) : null}

          {activeTab === 'webhooks' ? (
            <WebhooksSettings organizationId={organization.id} />
          ) : null}
        </section>
      </div>

      {/* ─── Delete Organization Confirmation Dialog ─────────── */}
      <Dialog
        open={showDeleteOrgDialog}
        onClose={() => {
          setShowDeleteOrgDialog(false);
          setDeleteOrgConfirmText('');
        }}
      >
        <DialogHeader
          onClose={() => {
            setShowDeleteOrgDialog(false);
            setDeleteOrgConfirmText('');
          }}
        >
          <DialogTitle>Delete organization</DialogTitle>
          <DialogDescription>This action cannot be undone.</DialogDescription>
        </DialogHeader>
        <DialogContent>
          <div className="space-y-4">
            <div className="rounded-lg bg-destructive/10 border border-destructive/20 p-3">
              <p className="text-sm text-muted-foreground">
                This will permanently delete the{' '}
                <strong className="text-foreground">{organization?.name}</strong>{' '}
                organization and all of its data including projects, test suites, tests,
                recordings, runs, and schedules.
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="delete-org-confirm">
                To confirm, type{' '}
                <span className="font-mono font-semibold text-foreground">
                  {organization?.name}
                </span>{' '}
                below:
              </Label>
              <Input
                id="delete-org-confirm"
                value={deleteOrgConfirmText}
                onChange={(e) => setDeleteOrgConfirmText(e.target.value)}
                placeholder={organization?.name}
                autoComplete="off"
              />
            </div>
          </div>
        </DialogContent>
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => {
              setShowDeleteOrgDialog(false);
              setDeleteOrgConfirmText('');
            }}
            disabled={isDeletingOrganization}
          >
            Cancel
          </Button>
          <Button
            variant="destructive"
            onClick={handleDeleteOrganization}
            disabled={!canDeleteOrgConfirmed}
            isLoading={isDeletingOrganization}
          >
            Delete this organization
          </Button>
        </DialogFooter>
      </Dialog>
    </div>
  );
}