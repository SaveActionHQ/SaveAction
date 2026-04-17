'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Building2, Check, Plus, Search, Settings2, UserRound } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Dialog, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useProjects, type Workspace } from '@/components/providers/project-provider';

interface WorkspaceSwitcherProps {
  open: boolean;
  onClose: () => void;
}

function getWorkspaceProjectCount(workspace: Workspace, projectCount: Map<string, number>): number {
  return projectCount.get(workspace.id) ?? 0;
}

export function WorkspaceSwitcher({ open, onClose }: WorkspaceSwitcherProps) {
  const router = useRouter();
  const { activeWorkspace, allProjects, setActiveWorkspace, workspaces } = useProjects();
  const [search, setSearch] = React.useState('');
  const inputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (!open) {
      return;
    }

    setSearch('');
    const timer = setTimeout(() => {
      inputRef.current?.focus();
    }, 100);

    return () => clearTimeout(timer);
  }, [open]);

  const projectCount = React.useMemo(() => {
    const counts = new Map<string, number>([['personal', 0]]);

    allProjects.forEach((project) => {
      const workspaceId = project.orgId ?? 'personal';
      counts.set(workspaceId, (counts.get(workspaceId) ?? 0) + 1);
    });

    return counts;
  }, [allProjects]);

  const filteredWorkspaces = React.useMemo(() => {
    if (!search.trim()) {
      return workspaces;
    }

    const query = search.toLowerCase();
    return workspaces.filter(
      (workspace) =>
        workspace.name.toLowerCase().includes(query) || workspace.slug.toLowerCase().includes(query)
    );
  }, [search, workspaces]);

  const handleSelect = (workspace: Workspace) => {
    setActiveWorkspace(workspace);
    onClose();
    router.push('/projects');
  };

  const handleManage = () => {
    onClose();
    router.push('/organizations');
  };

  const handleCreate = () => {
    onClose();
    router.push('/organizations?new=true');
  };

  return (
    <Dialog open={open} onClose={onClose} className="max-w-md">
      <DialogHeader onClose={onClose}>
        <DialogTitle>Switch Workspace</DialogTitle>
      </DialogHeader>

      <div className="relative mb-3">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          ref={inputRef}
          type="text"
          placeholder="Search workspaces..."
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className={cn(
            'w-full rounded-lg border border-border bg-background py-2 pl-9 pr-3 text-sm',
            'placeholder:text-muted-foreground',
            'focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/50'
          )}
        />
      </div>

      <div className="max-h-85 space-y-1 overflow-y-auto px-1">
        {filteredWorkspaces.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border px-4 py-8 text-center">
            <p className="text-sm text-muted-foreground">No workspaces match your search.</p>
          </div>
        ) : (
          filteredWorkspaces.map((workspace) => {
            const isCurrent = workspace.id === activeWorkspace.id;
            const WorkspaceIcon = workspace.type === 'personal' ? UserRound : Building2;

            return (
              <button
                key={workspace.id}
                type="button"
                onClick={() => handleSelect(workspace)}
                className={cn(
                  'flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left transition-colors',
                  isCurrent ? 'bg-primary/10 text-primary' : 'hover:bg-muted'
                )}
              >
                <div
                  className={cn(
                    'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg',
                    workspace.type === 'personal'
                      ? 'bg-primary/10 text-primary'
                      : 'bg-sky-500/10 text-sky-600 dark:text-sky-400'
                  )}
                >
                  <WorkspaceIcon className="h-4 w-4" />
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="truncate text-sm font-medium">{workspace.name}</p>
                    <Badge variant="outline" className="text-[10px] capitalize">
                      {workspace.type}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {getWorkspaceProjectCount(workspace, projectCount)} project
                    {getWorkspaceProjectCount(workspace, projectCount) === 1 ? '' : 's'}
                    {workspace.type === 'organization' ? ` • ${workspace.role}` : ''}
                  </p>
                </div>

                {isCurrent && <Check className="h-4 w-4 shrink-0 text-primary" />}
              </button>
            );
          })
        )}
      </div>

      <div className="mt-4 flex gap-3 border-t border-border pt-4">
        <Button variant="outline" className="flex-1 gap-2" onClick={handleManage}>
          <Settings2 className="h-4 w-4" />
          Organizations
        </Button>
        <Button className="flex-1 gap-2" onClick={handleCreate}>
          <Plus className="h-4 w-4" />
          New Organization
        </Button>
      </div>
    </Dialog>
  );
}