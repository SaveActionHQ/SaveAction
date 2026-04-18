'use client';

import * as React from 'react';
import { Check, Loader2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useToast } from '@/components/providers/toast-provider';
import { useProjects } from '@/components/providers/project-provider';
import { api, type Organization } from '@/lib/api';
import { isValidSlug, slugify, useOrganizationSlugCheck, type SlugStatus } from '@/lib/hooks';

interface CreateOrganizationDialogProps {
  open: boolean;
  onClose: () => void;
  onCreated?: (organization: Organization) => void;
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

export function CreateOrganizationDialog({ open, onClose, onCreated }: CreateOrganizationDialogProps) {
  const { success, error: toastError } = useToast();
  const { refreshProjects } = useProjects();
  const [name, setName] = React.useState('');
  const [slugManuallyEdited, setSlugManuallyEdited] = React.useState(false);
  const [createError, setCreateError] = React.useState<string | null>(null);
  const [isCreating, setIsCreating] = React.useState(false);
  const {
    slug,
    setSlugValue,
    slugStatus,
    slugError,
    slugBlocked,
  } = useOrganizationSlugCheck();

  React.useEffect(() => {
    if (!open) {
      return;
    }

    setName('');
    setSlugValue('');
    setSlugManuallyEdited(false);
    setCreateError(null);
  }, [open, setSlugValue]);

  const createSubmitDisabled =
    isCreating || !name.trim() || slugStatus === 'checking' || slugBlocked;

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!name.trim()) {
      setCreateError('Organization name is required.');
      return;
    }

    const finalSlug = slug || slugify(name);
    if (!isValidSlug(finalSlug)) {
      setCreateError('Invalid slug. Use lowercase letters, numbers, and hyphens.');
      return;
    }

    if (slugBlocked) {
      setCreateError(slugError || 'Please choose a different slug.');
      return;
    }

    setIsCreating(true);
    setCreateError(null);

    try {
      const organization = await api.createOrganization({
        name: name.trim(),
        slug: finalSlug,
      });
      await refreshProjects();
      success('Organization created', `${organization.name} is ready.`);
      if (onCreated) {
        onCreated(organization);
      } else {
        onClose();
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      setCreateError(message);
      toastError('Failed to create organization', message);
    } finally {
      setIsCreating(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} className="max-w-lg">
      <DialogHeader onClose={onClose}>
        <div>
          <DialogTitle>New Organization</DialogTitle>
          <DialogDescription>
            Create a shared organization for a team, client, or environment.
          </DialogDescription>
        </div>
      </DialogHeader>

      <form className="space-y-4" onSubmit={handleSubmit}>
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
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  setCreateError(null);
                  if (!slugManuallyEdited) {
                    setSlugValue(slugify(event.target.value));
                  }
                }}
                placeholder="Dummy"
                disabled={isCreating}
                autoFocus
              />
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium">Organization slug</label>
              <div className="flex items-center gap-2">
                <Input
                  value={slug}
                  onChange={(event) => {
                    setSlugValue(event.target.value);
                    setSlugManuallyEdited(true);
                    setCreateError(null);
                  }}
                  placeholder="dummy"
                  disabled={isCreating}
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
          <Button variant="outline" type="button" onClick={onClose} disabled={isCreating}>
            Cancel
          </Button>
          <Button type="submit" isLoading={isCreating} disabled={createSubmitDisabled}>
            Create Organization
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}