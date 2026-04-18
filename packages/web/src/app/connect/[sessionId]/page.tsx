'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { CheckCircle2, Loader2, Shield, XCircle } from 'lucide-react';
import { useAuth } from '@/components/providers/auth-provider';
import { useToast } from '@/components/providers/toast-provider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { api, type ExtensionAuthSessionPreview } from '@/lib/api';
import { getSafeRedirectPath } from '@/lib/utils';

function formatDate(value: string) {
  return new Date(value).toLocaleString();
}

export default function ConnectSessionPage() {
  const params = useParams();
  const { isAuthenticated, isLoading } = useAuth();
  const { success, error: toastError } = useToast();
  const sessionId = params.sessionId as string;
  const connectPath = getSafeRedirectPath(`/connect/${sessionId}`);
  const loginUrl = `/login?redirect=${encodeURIComponent(connectPath)}`;
  const registerUrl = `/register?redirect=${encodeURIComponent(connectPath)}`;

  const [preview, setPreview] = React.useState<ExtensionAuthSessionPreview | null>(null);
  const [pageError, setPageError] = React.useState<string | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = React.useState(true);
  const [isApproving, setIsApproving] = React.useState(false);
  const [isCancelling, setIsCancelling] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;

    async function loadPreview() {
      try {
        setIsLoadingPreview(true);
        const result = await api.getExtensionAuthSessionPreview(sessionId);
        if (!cancelled) {
          setPreview(result);
          setPageError(null);
        }
      } catch (error) {
        if (!cancelled) {
          setPageError(error instanceof Error ? error.message : 'Unable to load connection request');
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
  }, [sessionId]);

  const handleApprove = async () => {
    setIsApproving(true);
    try {
      const result = await api.approveExtensionAuthSession(sessionId);
      setPreview(result);
      success('Extension connected', 'Return to the extension to finish sign in.');
    } catch (error) {
      toastError(
        'Unable to approve connection',
        error instanceof Error ? error.message : 'Unknown error'
      );
    } finally {
      setIsApproving(false);
    }
  };

  const handleCancel = async () => {
    setIsCancelling(true);
    try {
      const result = await api.cancelExtensionAuthSession(sessionId);
      setPreview(result);
      success('Connection cancelled', 'The browser extension request has been cancelled.');
    } catch (error) {
      toastError(
        'Unable to cancel connection',
        error instanceof Error ? error.message : 'Unknown error'
      );
    } finally {
      setIsCancelling(false);
    }
  };

  if (isLoading || isLoadingPreview) {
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
              Connection unavailable
            </CardTitle>
            <CardDescription>
              {pageError ?? 'This extension connection request could not be loaded.'}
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

  return (
    <div className="mx-auto flex min-h-[calc(100vh-4rem)] max-w-2xl items-center px-4 py-12">
      <Card className="w-full">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-2xl">
            <Shield className="h-6 w-6 text-primary" />
            Connect Browser Extension
          </CardTitle>
          <CardDescription>
            Confirm this request to let your SaveAction browser extension use your account.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="grid gap-4 rounded-xl border border-border bg-muted/30 p-5 md:grid-cols-2">
            <div>
              <p className="text-sm text-muted-foreground">Verification code</p>
              <p className="mt-2 text-2xl font-semibold tracking-[0.2em]">{preview.verificationCode}</p>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Status</p>
              <div className="mt-2 flex items-center gap-2">
                <Badge variant="secondary">{preview.source}</Badge>
                <Badge variant="outline">{preview.status}</Badge>
              </div>
              <p className="mt-3 text-sm text-muted-foreground">Expires {formatDate(preview.expiresAt)}</p>
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-border p-5">
            <div className="flex items-center gap-2 text-sm font-medium">
              <Shield className="h-4 w-4 text-primary" />
              What approval grants
            </div>
            <p className="text-sm text-muted-foreground">
              The extension will receive an account session so it can list your organizations and projects, upload recordings, and refresh that session without cookies.
            </p>
          </div>

          {!isAuthenticated && preview.status === 'pending' ? (
            <div className="rounded-xl border border-dashed border-border p-5">
              <p className="text-sm text-muted-foreground">
                Sign in or create an account to approve this browser-extension connection.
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
          ) : preview.status === 'approved' ? (
            <div className="rounded-xl border border-border p-5">
              <div className="flex items-center gap-2 text-sm font-medium">
                <CheckCircle2 className="h-4 w-4 text-primary" />
                Extension approved
              </div>
              <p className="mt-2 text-sm text-muted-foreground">
                The connection has been approved. Return to the browser extension to continue.
              </p>
            </div>
          ) : preview.status === 'cancelled' ? (
            <div className="rounded-xl border border-border p-5">
              <div className="flex items-center gap-2 text-sm font-medium">
                <XCircle className="h-4 w-4 text-destructive" />
                Connection cancelled
              </div>
              <p className="mt-2 text-sm text-muted-foreground">
                This extension connection was cancelled. Start a new sign-in from the browser extension if you still want to connect it.
              </p>
            </div>
          ) : preview.status === 'expired' ? (
            <div className="rounded-xl border border-border p-5">
              <div className="flex items-center gap-2 text-sm font-medium">
                <XCircle className="h-4 w-4 text-destructive" />
                Connection expired
              </div>
              <p className="mt-2 text-sm text-muted-foreground">
                This request has expired. Start a new sign-in from the browser extension to continue.
              </p>
            </div>
          ) : (
            <div className="flex flex-wrap gap-3">
              <Button onClick={handleApprove} isLoading={isApproving} disabled={isCancelling}>
                Approve connection
              </Button>
              <Button
                variant="outline"
                onClick={handleCancel}
                isLoading={isCancelling}
                disabled={isApproving}
              >
                Cancel request
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}