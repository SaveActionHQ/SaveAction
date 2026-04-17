'use client';

import * as React from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Check,
  Loader2,
  MailPlus,
  Plus,
  RefreshCcw,
  Shield,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useToast } from '@/components/providers/toast-provider';
import { useAuth } from '@/components/providers/auth-provider';
import {
  api,
  type Organization,
  type OrganizationInvite,
  type OrganizationMember,
  type OrganizationRole,
} from '@/lib/api';
import { isValidSlug, slugify, useOrganizationSlugCheck, type SlugStatus } from '@/lib/hooks';

const MEMBER_ROLE_OPTIONS = [
  { value: 'admin', label: 'Admin' },
  { value: 'member', label: 'Member' },
  { value: 'viewer', label: 'Viewer' },
] as const;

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

function formatDate(value?: string | null) {
  if (!value) return '—';
  return new Date(value).toLocaleString();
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

export function OrganizationsSettings() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user } = useAuth();
  const { success, error: toastError } = useToast();

  const [organizations, setOrganizations] = React.useState<Organization[]>([]);
  const [selectedOrgId, setSelectedOrgId] = React.useState('');
  const [members, setMembers] = React.useState<OrganizationMember[]>([]);
  const [invites, setInvites] = React.useState<OrganizationInvite[]>([]);
  const [isLoadingOrganizations, setIsLoadingOrganizations] = React.useState(true);
  const [isLoadingDetails, setIsLoadingDetails] = React.useState(false);
  const [isCreatingOrganization, setIsCreatingOrganization] = React.useState(false);
  const [isSavingOrganization, setIsSavingOrganization] = React.useState(false);
  const [isInvitingMember, setIsInvitingMember] = React.useState(false);
  const [busyMemberId, setBusyMemberId] = React.useState<string | null>(null);
  const [busyInviteId, setBusyInviteId] = React.useState<string | null>(null);

  const [newOrganizationName, setNewOrganizationName] = React.useState('');
  const [slugManuallyEdited, setSlugManuallyEdited] = React.useState(false);
  const [organizationName, setOrganizationName] = React.useState('');
  const [organizationSlug, setOrganizationSlug] = React.useState('');
  const [inviteEmail, setInviteEmail] = React.useState('');
  const [inviteRole, setInviteRole] = React.useState<Exclude<OrganizationRole, 'owner'>>('member');
  const [createError, setCreateError] = React.useState<string | null>(null);

  const {
    slug: newOrganizationSlug,
    setSlugValue: setNewOrganizationSlug,
    slugStatus,
    slugError,
    slugBlocked,
  } = useOrganizationSlugCheck();

  const selectedOrganization = React.useMemo(
    () => organizations.find((organization) => organization.id === selectedOrgId) ?? null,
    [organizations, selectedOrgId]
  );
  const isCreateDialogOpen = searchParams.get('new') === 'true';

  const canManageSelectedOrganization =
    selectedOrganization?.role === 'owner' || selectedOrganization?.role === 'admin';
  const canDeleteSelectedOrganization = selectedOrganization?.role === 'owner';

  const navigateToOrganizations = React.useCallback(
    (nextParams: URLSearchParams) => {
      const query = nextParams.toString();
      router.replace(query ? `/organizations?${query}` : '/organizations', { scroll: false });
    },
    [router]
  );

  const openCreateDialog = React.useCallback(() => {
    const nextParams = new URLSearchParams(searchParams.toString());
    nextParams.set('new', 'true');
    navigateToOrganizations(nextParams);
  }, [navigateToOrganizations, searchParams]);

  const closeCreateDialog = React.useCallback(() => {
    setNewOrganizationName('');
    setNewOrganizationSlug('');
    setSlugManuallyEdited(false);
    setCreateError(null);

    const nextParams = new URLSearchParams(searchParams.toString());
    nextParams.delete('new');
    navigateToOrganizations(nextParams);
  }, [navigateToOrganizations, searchParams, setNewOrganizationSlug]);

  const loadOrganizations = React.useCallback(async () => {
    try {
      setIsLoadingOrganizations(true);
      const result = await api.listOrganizations();
      setOrganizations(result);
      setSelectedOrgId((current) => {
        if (current && result.some((organization) => organization.id === current)) {
          return current;
        }
        return result[0]?.id ?? '';
      });
    } catch (error) {
      toastError(
        'Failed to load organizations',
        error instanceof Error ? error.message : 'Unknown error'
      );
    } finally {
      setIsLoadingOrganizations(false);
    }
  }, [toastError]);

  const loadOrganizationDetails = React.useCallback(
    async (orgId: string) => {
      if (!orgId) {
        setMembers([]);
        setInvites([]);
        return;
      }

      try {
        setIsLoadingDetails(true);
        const [memberResults, inviteResults] = await Promise.all([
          api.listOrganizationMembers(orgId),
          api.listOrganizationInvites(orgId),
        ]);
        setMembers(memberResults);
        setInvites(inviteResults);
      } catch (error) {
        toastError(
          'Failed to load organization details',
          error instanceof Error ? error.message : 'Unknown error'
        );
      } finally {
        setIsLoadingDetails(false);
      }
    },
    [toastError]
  );

  React.useEffect(() => {
    loadOrganizations();
  }, [loadOrganizations]);

  React.useEffect(() => {
    if (selectedOrgId) {
      loadOrganizationDetails(selectedOrgId);
    } else {
      setMembers([]);
      setInvites([]);
    }
  }, [loadOrganizationDetails, selectedOrgId]);

  React.useEffect(() => {
    setOrganizationName(selectedOrganization?.name ?? '');
    setOrganizationSlug(selectedOrganization?.slug ?? '');
  }, [selectedOrganization]);

  const handleCreateOrganization = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!newOrganizationName.trim()) {
      toastError('Organization name required', 'Enter an organization name before creating it.');
      return;
    }

    const finalSlug = newOrganizationSlug || slugify(newOrganizationName);
    if (!isValidSlug(finalSlug)) {
      setCreateError('Invalid slug. Use lowercase letters, numbers, and hyphens.');
      return;
    }

    if (slugBlocked) {
      setCreateError(slugError || 'Please choose a different slug.');
      return;
    }

    setIsCreatingOrganization(true);
    setCreateError(null);
    try {
      const organization = await api.createOrganization({
        name: newOrganizationName.trim(),
        slug: finalSlug,
      });
      success('Organization created', `${organization.name} is ready.`);
      await loadOrganizations();
      setSelectedOrgId(organization.id);
      closeCreateDialog();
    } catch (error) {
      setCreateError(error instanceof Error ? error.message : 'Failed to create organization');
      toastError(
        'Failed to create organization',
        error instanceof Error ? error.message : 'Unknown error'
      );
    } finally {
      setIsCreatingOrganization(false);
    }
  };

  const handleSaveOrganization = async () => {
    if (!selectedOrganization) {
      return;
    }

    setIsSavingOrganization(true);
    try {
      const updated = await api.updateOrganization(selectedOrganization.id, {
        name: organizationName.trim() || undefined,
        slug: organizationSlug.trim() || undefined,
      });
      success('Organization updated', `${updated.name} has been updated.`);
      await loadOrganizations();
      setSelectedOrgId(updated.id);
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
    if (!selectedOrganization) {
      return;
    }

    const confirmed = window.confirm(
      `Delete ${selectedOrganization.name}? This removes the organization and cannot be undone.`
    );
    if (!confirmed) {
      return;
    }

    try {
      await api.deleteOrganization(selectedOrganization.id);
      success('Organization deleted', `${selectedOrganization.name} has been deleted.`);
      await loadOrganizations();
    } catch (error) {
      toastError(
        'Failed to delete organization',
        error instanceof Error ? error.message : 'Unknown error'
      );
    }
  };

  const handleInviteMember = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!selectedOrganization) {
      return;
    }

    setIsInvitingMember(true);
    try {
      await api.inviteOrganizationMember(selectedOrganization.id, {
        email: inviteEmail.trim(),
        role: inviteRole,
      });
      success('Invitation sent', `An invitation was sent to ${inviteEmail.trim()}.`);
      setInviteEmail('');
      setInviteRole('member');
      await loadOrganizationDetails(selectedOrganization.id);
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
    if (!selectedOrganization) {
      return;
    }

    setBusyMemberId(member.userId);
    try {
      await api.updateOrganizationMemberRole(selectedOrganization.id, member.userId, role);
      success('Role updated', `${member.email} is now ${role}.`);
      await loadOrganizationDetails(selectedOrganization.id);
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
    if (!selectedOrganization) {
      return;
    }

    const confirmed = window.confirm(`Remove ${member.email} from ${selectedOrganization.name}?`);
    if (!confirmed) {
      return;
    }

    setBusyMemberId(member.userId);
    try {
      await api.removeOrganizationMember(selectedOrganization.id, member.userId);
      success('Member removed', `${member.email} has been removed.`);
      await loadOrganizationDetails(selectedOrganization.id);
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
    if (!selectedOrganization) {
      return;
    }

    const confirmed = window.confirm(`Revoke the invitation for ${invite.email}?`);
    if (!confirmed) {
      return;
    }

    setBusyInviteId(invite.id);
    try {
      await api.revokeOrganizationInvite(selectedOrganization.id, invite.id);
      success('Invite revoked', `${invite.email} will no longer be able to join from that invite.`);
      await loadOrganizationDetails(selectedOrganization.id);
    } catch (error) {
      toastError(
        'Failed to revoke invite',
        error instanceof Error ? error.message : 'Unknown error'
      );
    } finally {
      setBusyInviteId(null);
    }
  };

  const selectedOrganizationHasChanges =
    selectedOrganization !== null &&
    (organizationName !== selectedOrganization.name || organizationSlug !== selectedOrganization.slug);
  const createSubmitDisabled =
    isCreatingOrganization ||
    !newOrganizationName.trim() ||
    slugStatus === 'checking' ||
    slugBlocked;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Organizations</h1>
          <p className="text-sm text-muted-foreground">
            Your personal area stays separate. Create and manage organizations here for shared team access.
          </p>
        </div>
        <Button className="shrink-0" onClick={openCreateDialog}>
          <Plus className="mr-2 h-4 w-4" />
          New Organization
        </Button>
      </div>

      <Dialog open={isCreateDialogOpen} onClose={closeCreateDialog} className="max-w-lg">
        <DialogHeader onClose={closeCreateDialog}>
          <div>
            <DialogTitle>New Organization</DialogTitle>
            <DialogDescription>
              Create a shared organization for a team, client, or environment.
            </DialogDescription>
          </div>
        </DialogHeader>

        <form className="space-y-4" onSubmit={handleCreateOrganization}>
          <DialogContent>
            <div className="grid gap-4">
              {createError ? (
                <div className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
                  {createError}
                </div>
              ) : null}

              <div className="space-y-2">
                <label className="text-sm font-medium">Organization name</label>
                <Input
                  value={newOrganizationName}
                  onChange={(event) => {
                    setNewOrganizationName(event.target.value);
                    setCreateError(null);
                    if (!slugManuallyEdited) {
                      setNewOrganizationSlug(slugify(event.target.value));
                    }
                  }}
                  placeholder="Dummy"
                  disabled={isCreatingOrganization}
                  autoFocus
                />
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium">Organization slug</label>
                <div className="flex items-center gap-2">
                  <Input
                    value={newOrganizationSlug}
                    onChange={(event) => {
                      setNewOrganizationSlug(event.target.value);
                      setSlugManuallyEdited(true);
                      setCreateError(null);
                    }}
                    placeholder="dummy"
                    disabled={isCreatingOrganization}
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
          </DialogContent>

          <DialogFooter>
            <Button variant="outline" type="button" onClick={closeCreateDialog} disabled={isCreatingOrganization}>
              Cancel
            </Button>
            <Button type="submit" isLoading={isCreatingOrganization} disabled={createSubmitDisabled}>
              Create Organization
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      <div className="grid gap-6 xl:grid-cols-[320px,1fr]">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Users className="h-4 w-4" />
              Your Organizations
            </CardTitle>
            <CardDescription>Select an organization to manage members, invites, and settings.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Button variant="outline" size="sm" className="w-full gap-2" onClick={loadOrganizations}>
              <RefreshCcw className="h-4 w-4" />
              Refresh
            </Button>

            {isLoadingOrganizations ? (
              <div className="flex items-center justify-center py-8 text-muted-foreground">
                <Loader2 className="h-5 w-5 animate-spin" />
              </div>
            ) : organizations.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
                No organizations yet. Create one to start collaborating.
              </div>
            ) : (
              <div className="space-y-2">
                {organizations.map((organization) => (
                  <button
                    key={organization.id}
                    type="button"
                    onClick={() => setSelectedOrgId(organization.id)}
                    className={`w-full rounded-lg border px-3 py-3 text-left transition-colors ${
                      organization.id === selectedOrgId
                        ? 'border-primary bg-primary/5'
                        : 'border-border hover:bg-muted/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-medium text-sm">{organization.name}</p>
                        <p className="text-xs text-muted-foreground mt-1">{organization.slug}</p>
                      </div>
                      <Badge variant={roleBadgeVariant(organization.role)}>{organization.role}</Badge>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {selectedOrganization ? (
          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Shield className="h-5 w-5" />
                  Organization Details
                </CardTitle>
                <CardDescription>
                  Manage organization profile, access, and collaboration for {selectedOrganization.name}.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Name</label>
                    <Input
                      value={organizationName}
                      onChange={(event) => setOrganizationName(event.target.value)}
                      disabled={!canManageSelectedOrganization || isSavingOrganization}
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Slug</label>
                    <Input
                      value={organizationSlug}
                      onChange={(event) => setOrganizationSlug(slugify(event.target.value))}
                      disabled={!canManageSelectedOrganization || isSavingOrganization}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                  <Badge variant={roleBadgeVariant(selectedOrganization.role)}>{selectedOrganization.role}</Badge>
                  <span>Plan: {selectedOrganization.plan}</span>
                  <span>Created: {formatDate(selectedOrganization.createdAt)}</span>
                </div>

                <div className="flex flex-wrap gap-3">
                  <Button
                    onClick={handleSaveOrganization}
                    disabled={!canManageSelectedOrganization || !selectedOrganizationHasChanges}
                    isLoading={isSavingOrganization}
                  >
                    Save Organization
                  </Button>
                  {canDeleteSelectedOrganization && (
                    <Button variant="destructive" onClick={handleDeleteOrganization}>
                      Delete Organization
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Users className="h-5 w-5" />
                  Members
                </CardTitle>
                <CardDescription>Review roles and remove members when needed.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {isLoadingDetails ? (
                  <div className="flex items-center justify-center py-8 text-muted-foreground">
                    <Loader2 className="h-5 w-5 animate-spin" />
                  </div>
                ) : members.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No members found.</p>
                ) : (
                  members.map((member) => {
                    const isCurrentUser = member.userId === user?.id;
                    const isOwner = member.role === 'owner';
                    const canEditMember = canManageSelectedOrganization && !isOwner;
                    const isBusy = busyMemberId === member.userId;

                    return (
                      <div
                        key={member.userId}
                        className="flex flex-col gap-3 rounded-lg border border-border p-4 lg:flex-row lg:items-center lg:justify-between"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <p className="font-medium text-sm">{member.name || member.email}</p>
                            {isCurrentUser && <Badge variant="outline">You</Badge>}
                            <Badge variant={roleBadgeVariant(member.role)}>{member.role}</Badge>
                          </div>
                          <p className="text-sm text-muted-foreground mt-1">{member.email}</p>
                          <p className="text-xs text-muted-foreground mt-1">
                            Joined {formatDate(member.joinedAt)}
                          </p>
                        </div>

                        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                          {isOwner ? (
                            <Badge variant="default">Owner</Badge>
                          ) : (
                            <Select
                              value={member.role}
                              onValueChange={(value) =>
                                handleChangeMemberRole(
                                  member,
                                  value as Exclude<OrganizationRole, 'owner'>
                                )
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
                            {isBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                            Remove
                          </Button>
                        </div>
                      </div>
                    );
                  })
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <MailPlus className="h-5 w-5" />
                  Invitations
                </CardTitle>
                <CardDescription>Invite teammates and manage pending access requests.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <form className="grid gap-3 md:grid-cols-[1.2fr,180px,auto]" onSubmit={handleInviteMember}>
                  <Input
                    type="email"
                    value={inviteEmail}
                    onChange={(event) => setInviteEmail(event.target.value)}
                    placeholder="teammate@example.com"
                    disabled={!canManageSelectedOrganization || isInvitingMember}
                  />
                  <Select
                    value={inviteRole}
                    onValueChange={(value) => setInviteRole(value as Exclude<OrganizationRole, 'owner'>)}
                    options={MEMBER_ROLE_OPTIONS.map((option) => ({
                      value: option.value,
                      label: option.label,
                    }))}
                    disabled={!canManageSelectedOrganization || isInvitingMember}
                  />
                  <Button type="submit" disabled={!canManageSelectedOrganization} isLoading={isInvitingMember}>
                    Send Invite
                  </Button>
                </form>

                {isLoadingDetails ? (
                  <div className="flex items-center justify-center py-8 text-muted-foreground">
                    <Loader2 className="h-5 w-5 animate-spin" />
                  </div>
                ) : invites.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No invites yet.</p>
                ) : (
                  <div className="space-y-3">
                    {invites.map((invite) => {
                      const isBusy = busyInviteId === invite.id;
                      return (
                        <div
                          key={invite.id}
                          className="flex flex-col gap-3 rounded-lg border border-border p-4 lg:flex-row lg:items-center lg:justify-between"
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              <p className="font-medium text-sm">{invite.email}</p>
                              <Badge variant={roleBadgeVariant(invite.role)}>{invite.role}</Badge>
                              <Badge variant="outline">{invite.status}</Badge>
                            </div>
                            <p className="text-xs text-muted-foreground mt-1">
                              Expires {formatDate(invite.expiresAt)}
                            </p>
                          </div>

                          <Button
                            variant="outline"
                            className="gap-2"
                            disabled={!canManageSelectedOrganization || invite.status !== 'pending' || isBusy}
                            onClick={() => handleRevokeInvite(invite)}
                          >
                            {isBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                            Revoke
                          </Button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        ) : (
          <Card>
            <CardHeader>
              <CardTitle>Select an organization</CardTitle>
              <CardDescription>
                Choose an organization from the list to manage members, invitations, and settings.
              </CardDescription>
            </CardHeader>
          </Card>
        )}
      </div>
    </div>
  );
}