'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { CheckCircle2, Loader2, Mail, Shield, Users, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { api, type OrganizationInvitePreview } from '@/lib/api';
import { useAuth } from '@/components/providers/auth-provider';
import { useProjects } from '@/components/providers/project-provider';
import { useToast } from '@/components/providers/toast-provider';
import { getSafeRedirectPath } from '@/lib/utils';

function formatDate(value: string) {
  return new Date(value).toLocaleString();
}

export default function OrganizationInvitePage() {
  const params = useParams();
  const router = useRouter();
  const { isAuthenticated, isLoading, user } = useAuth();
  const { refreshProjects } = useProjects();
  const { success, error: toastError } = useToast();
  const token = params.token as string;
  const invitePath = getSafeRedirectPath(`/invites/${token}`);
  const loginUrl = `/login?redirect=${encodeURIComponent(invitePath)}`;
  const registerUrl = `/register?redirect=${encodeURIComponent(invitePath)}`;

  const [preview, setPreview] = React.useState<OrganizationInvitePreview | null>(null);
  const [pageError, setPageError] = React.useState<string | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = React.useState(true);
  const [isAccepting, setIsAccepting] = React.useState(false);
  const [isDeclining, setIsDeclining] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;

    async function loadPreview() {
      try {
        setIsLoadingPreview(true);
        const result = await api.getOrganizationInvitePreview(token);
        if (!cancelled) {
          setPreview(result);
          setPageError(null);
        }
      } catch (error) {
        if (!cancelled) {
          setPageError(error instanceof Error ? error.message : 'Unable to load invite');
        }
      } finally {
        if (!cancelled) {
          setIsLoadingPreview(false);
        }
      }
    }

    loadPreview();

    return () => {
      cancelled = true;
    };
  }, [token]);

  const handleAccept = async () => {
    setIsAccepting(true);
    try {
      const organization = await api.acceptOrganizationInvite(token);
      await refreshProjects();
      success('Invite accepted', `You joined ${organization.name}.`);
      router.push(`/organizations/${organization.slug}`);
    } catch (error) {
      toastError('Unable to accept invite', error instanceof Error ? error.message : 'Unknown error');
    } finally {
      setIsAccepting(false);
    }
  };

  const handleDecline = async () => {
    setIsDeclining(true);
    try {
      await api.declineOrganizationInvite(token);
      success('Invite declined', 'The organization invitation has been declined.');
      router.push('/projects');
    } catch (error) {
      toastError('Unable to decline invite', error instanceof Error ? error.message : 'Unknown error');
    } finally {
      setIsDeclining(false);
    }
  };

  if (isLoadingPreview || isLoading) {
    return (
      <div className="flex min-h-[calc(100vh-4rem)] items-center justify-center px-4">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (pageError || !preview) {
    return (
      <div className="mx-auto flex min-h-[calc(100vh-4rem)] max-w-xl items-center px-4 py-12">
        <Card className="w-full">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <XCircle className="h-5 w-5 text-destructive" />
              Invite unavailable
            </CardTitle>
            <CardDescription>
              {pageError ?? 'This invitation could not be loaded.'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button asChild>
              <Link href="/projects">Back to projects</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const inviteStatusIsFinal = preview.status !== 'pending';
  const emailMatchesUser = !user?.email || user.email.toLowerCase() === preview.email.toLowerCase();

  return (
    <div className="mx-auto flex min-h-[calc(100vh-4rem)] max-w-2xl items-center px-4 py-12">
      <Card className="w-full">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-2xl">
            <Users className="h-6 w-6 text-primary" />
            Organization Invitation
          </CardTitle>
          <CardDescription>
            Review the invitation details before accepting or declining.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="grid gap-4 rounded-xl border border-border bg-muted/30 p-5 md:grid-cols-2">
            <div>
              <p className="text-sm text-muted-foreground">Organization</p>
              <p className="mt-1 text-lg font-semibold">{preview.organizationName}</p>
              <p className="text-sm text-muted-foreground">{preview.organizationSlug}</p>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Role</p>
              <div className="mt-1 flex items-center gap-2">
                <Badge variant="secondary">{preview.role}</Badge>
                <Badge variant="outline">{preview.status}</Badge>
              </div>
              <p className="mt-3 text-sm text-muted-foreground">Expires {formatDate(preview.expiresAt)}</p>
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-border p-5">
            <div className="flex items-center gap-2 text-sm font-medium">
              <Mail className="h-4 w-4 text-primary" />
              Invited email
            </div>
            <p className="text-base">{preview.email}</p>
            {user?.email && !emailMatchesUser && (
              <p className="text-sm text-destructive">
                You are signed in as {user.email}. This invite was sent to {preview.email}.
              </p>
            )}
          </div>

          <div className="space-y-3 rounded-xl border border-border p-5">
            <div className="flex items-center gap-2 text-sm font-medium">
              <Shield className="h-4 w-4 text-primary" />
              What happens next
            </div>
            <p className="text-sm text-muted-foreground">
              Accepting adds you to the organization with the {preview.role} role and unlocks its shared projects and settings.
            </p>
          </div>

          {!isAuthenticated ? (
            <div className="rounded-xl border border-dashed border-border p-5">
              <p className="text-sm text-muted-foreground">
                Sign in with {preview.email} to accept or decline this invitation.
              </p>
              <div className="mt-4 flex flex-wrap gap-3">
                <Button asChild>
                  <Link href={loginUrl}>Sign in</Link>
                </Button>
                <Button variant="outline" asChild>
                  <Link href={registerUrl}>Create account</Link>
                </Button>
              </div>
            </div>
          ) : inviteStatusIsFinal ? (
            <div className="rounded-xl border border-border p-5">
              <div className="flex items-center gap-2 text-sm font-medium">
                <CheckCircle2 className="h-4 w-4 text-primary" />
                Invite already processed
              </div>
              <p className="mt-2 text-sm text-muted-foreground">
                This invite is currently marked as {preview.status}. No further action is needed.
              </p>
            </div>
          ) : (
            <div className="flex flex-wrap gap-3">
              <Button onClick={handleAccept} isLoading={isAccepting} disabled={!emailMatchesUser || isDeclining}>
                Accept invitation
              </Button>
              <Button
                variant="outline"
                onClick={handleDecline}
                isLoading={isDeclining}
                disabled={!emailMatchesUser || isAccepting}
              >
                Decline invitation
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}