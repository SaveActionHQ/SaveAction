'use client';

import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogContent,
  DialogFooter,
  ConfirmDialog,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/components/providers/toast-provider';
import {
  api,
  Webhook,
  WebhookDelivery,
  WebhookEventType,
  WEBHOOK_EVENT_TYPES,
  PaginatedResponse,
} from '@/lib/api';
import { cn } from '@/lib/utils';

// ============================================================
// Icons
// ============================================================

function WebhookIcon({ className }: { className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M18 16.98h-5.99c-1.1 0-1.95.94-2.48 1.9A4 4 0 0 1 2 17c.01-.7.2-1.4.57-2" />
      <path d="m6 17 3.13-5.78c.53-.97.1-2.18-.5-3.1a4 4 0 1 1 6.89-4.06" />
      <path d="m12 6 3.13 5.73C15.66 12.7 16.9 13 18 13a4 4 0 0 1 0 8" />
    </svg>
  );
}

function PlusIcon({ className }: { className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M5 12h14" />
      <path d="M12 5v14" />
    </svg>
  );
}

function EditIcon({ className }: { className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
      <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
    </svg>
  );
}

function TrashIcon({ className }: { className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M3 6h18" />
      <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
      <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
    </svg>
  );
}

function PlayIcon({ className }: { className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <polygon points="6 3 20 12 6 21 6 3" />
    </svg>
  );
}

function PauseIcon({ className }: { className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <rect x="14" y="4" width="4" height="16" rx="1" />
      <rect x="6" y="4" width="4" height="16" rx="1" />
    </svg>
  );
}

function ListIcon({ className }: { className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <line x1="8" x2="21" y1="6" y2="6" />
      <line x1="8" x2="21" y1="12" y2="12" />
      <line x1="8" x2="21" y1="18" y2="18" />
      <line x1="3" x2="3.01" y1="6" y2="6" />
      <line x1="3" x2="3.01" y1="12" y2="12" />
      <line x1="3" x2="3.01" y1="18" y2="18" />
    </svg>
  );
}

function SendIcon({ className }: { className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="m22 2-7 20-4-9-9-4Z" />
      <path d="M22 2 11 13" />
    </svg>
  );
}

function RefreshIcon({ className }: { className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
      <path d="M21 3v5h-5" />
      <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" />
      <path d="M8 16H3v5" />
    </svg>
  );
}

// ============================================================
// Event type display helpers
// ============================================================

const EVENT_LABELS: Record<WebhookEventType, string> = {
  'run.started': 'Run started',
  'run.completed': 'Run completed',
  'run.passed': 'Run passed',
  'run.failed': 'Run failed',
  'run.cancelled': 'Run cancelled',
  'recording.created': 'Recording created',
  'recording.updated': 'Recording updated',
  'recording.deleted': 'Recording deleted',
  'schedule.triggered': 'Schedule triggered',
  'schedule.failed': 'Schedule failed',
  'schedule.paused': 'Schedule paused',
  'api_token.created': 'API token created',
  'api_token.expired': 'API token expired',
};

const EVENT_GROUPS = [
  {
    label: 'Runs',
    events: ['run.started', 'run.completed', 'run.passed', 'run.failed', 'run.cancelled'] as WebhookEventType[],
  },
  {
    label: 'Recordings',
    events: ['recording.created', 'recording.updated', 'recording.deleted'] as WebhookEventType[],
  },
  {
    label: 'Schedules',
    events: ['schedule.triggered', 'schedule.failed', 'schedule.paused'] as WebhookEventType[],
  },
  {
    label: 'API Tokens',
    events: ['api_token.created', 'api_token.expired'] as WebhookEventType[],
  },
];

function formatDate(dateStr: string | null | undefined): string {
  if (!dateStr) return 'Never';
  return new Date(dateStr).toLocaleString();
}

function statusVariant(status: Webhook['status']): 'default' | 'secondary' | 'destructive' {
  if (status === 'active') return 'default';
  if (status === 'paused') return 'secondary';
  return 'destructive'; // suspended
}

// ============================================================
// Webhook Form Dialog
// ============================================================

interface WebhookFormData {
  name: string;
  url: string;
  description: string;
  secret: string;
  events: WebhookEventType[];
}

function defaultFormData(): WebhookFormData {
  return {
    name: '',
    url: '',
    description: '',
    secret: '',
    events: [],
  };
}

interface WebhookFormDialogProps {
  open: boolean;
  onClose: () => void;
  onSave: (data: WebhookFormData) => Promise<void>;
  webhook?: Webhook;
  loading: boolean;
}

function WebhookFormDialog({ open, onClose, onSave, webhook, loading }: WebhookFormDialogProps) {
  const [form, setForm] = React.useState<WebhookFormData>(defaultFormData);

  // Reset form when dialog opens/closes or webhook changes
  React.useEffect(() => {
    if (open) {
      if (webhook) {
        setForm({
          name: webhook.name,
          url: webhook.url,
          description: webhook.description ?? '',
          secret: '',
          events: webhook.events,
        });
      } else {
        setForm(defaultFormData());
      }
    }
  }, [open, webhook]);

  const isEditing = !!webhook;

  const toggleEvent = (event: WebhookEventType) => {
    setForm((prev) => ({
      ...prev,
      events: prev.events.includes(event)
        ? prev.events.filter((e) => e !== event)
        : [...prev.events, event],
    }));
  };

  const allSelected = form.events.length === WEBHOOK_EVENT_TYPES.length;
  const toggleAll = () => {
    setForm((prev) => ({
      ...prev,
      events: allSelected ? [] : [...WEBHOOK_EVENT_TYPES],
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSave(form);
  };

  return (
    <Dialog open={open} onClose={onClose} className="max-w-lg max-h-[90vh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle>{isEditing ? 'Edit Webhook' : 'Add Webhook'}</DialogTitle>
        <DialogDescription>
          {isEditing
            ? 'Update webhook configuration.'
            : 'Configure a webhook to receive event notifications.'}
        </DialogDescription>
      </DialogHeader>

      <DialogContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Name */}
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="wh-name">
              Name <span className="text-destructive">*</span>
            </label>
            <Input
              id="wh-name"
              placeholder="My Webhook"
              value={form.name}
              onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
              required
            />
          </div>

          {/* URL */}
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="wh-url">
              Endpoint URL <span className="text-destructive">*</span>
            </label>
            <Input
              id="wh-url"
              type="url"
              placeholder="https://example.com/webhook"
              value={form.url}
              onChange={(e) => setForm((p) => ({ ...p, url: e.target.value }))}
              required
            />
          </div>

          {/* Description */}
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="wh-desc">
              Description
            </label>
            <Input
              id="wh-desc"
              placeholder="Optional description"
              value={form.description}
              onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
            />
          </div>

          {/* Secret */}
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor="wh-secret">
              Secret
            </label>
            <Input
              id="wh-secret"
              type="password"
              placeholder={isEditing ? 'Leave blank to keep current secret' : 'Auto-generated if blank'}
              value={form.secret}
              onChange={(e) => setForm((p) => ({ ...p, secret: e.target.value }))}
              autoComplete="new-password"
            />
            <p className="text-xs text-muted-foreground">
              Used to sign payloads with HMAC-SHA256. Sent as{' '}
              <code className="font-mono">X-SaveAction-Signature</code>.
            </p>
          </div>

          {/* Events */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-sm font-medium">Events</label>
              <button
                type="button"
                className="text-xs text-primary hover:underline"
                onClick={toggleAll}
              >
                {allSelected ? 'Deselect all' : 'Select all'}
              </button>
            </div>
            <p className="text-xs text-muted-foreground">
              Leave all unchecked to receive all events.
            </p>
            <div className="border rounded-md divide-y divide-border">
              {EVENT_GROUPS.map((group) => (
                <div key={group.label} className="p-3 space-y-2">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                    {group.label}
                  </p>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {group.events.map((event) => (
                      <label
                        key={event}
                        className="flex items-center gap-2 text-sm cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          className="h-4 w-4 rounded border-border accent-primary"
                          checked={form.events.includes(event)}
                          onChange={() => toggleEvent(event)}
                        />
                        {EVENT_LABELS[event]}
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={loading}>
              Cancel
            </Button>
            <Button type="submit" disabled={loading || !form.name || !form.url}>
              {loading ? 'Saving…' : isEditing ? 'Save Changes' : 'Add Webhook'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ============================================================
// Deliveries Dialog
// ============================================================

interface DeliveriesDialogProps {
  open: boolean;
  onClose: () => void;
  webhook: Webhook;
  organizationId?: string;
}

function DeliveriesDialog({ open, onClose, webhook, organizationId }: DeliveriesDialogProps) {
  const { success: showSuccess, error: showError } = useToast();
  const [deliveries, setDeliveries] = React.useState<WebhookDelivery[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [redelivering, setRedelivering] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (open) {
      void loadDeliveries();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function loadDeliveries() {
    setLoading(true);
    try {
      const res: PaginatedResponse<WebhookDelivery> = organizationId
        ? await api.listOrganizationWebhookDeliveries(organizationId, webhook.id, { limit: 20 })
        : await api.listWebhookDeliveries(webhook.id, { limit: 20 });
      setDeliveries(res.data);
    } catch {
      showError('Failed to load deliveries');
    } finally {
      setLoading(false);
    }
  }

  async function handleRedeliver(delivery: WebhookDelivery) {
    setRedelivering(delivery.id);
    try {
      if (organizationId) {
        await api.redeliverOrganizationWebhook(organizationId, webhook.id, delivery.id);
      } else {
        await api.redeliverWebhook(webhook.id, delivery.id);
      }
      showSuccess('Redelivery queued');
      void loadDeliveries();
    } catch {
      showError('Failed to redeliver');
    } finally {
      setRedelivering(null);
    }
  }

  return (
    <Dialog open={open} onClose={onClose} className="max-w-2xl max-h-[80vh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle>Delivery Log — {webhook.name}</DialogTitle>
        <DialogDescription>Recent webhook deliveries (last 20)</DialogDescription>
      </DialogHeader>

      <DialogContent>
        {loading ? (
          <div className="py-8 text-center text-sm text-muted-foreground">Loading…</div>
        ) : deliveries.length === 0 ? (
          <div className="py-8 text-center text-sm text-muted-foreground">No deliveries yet.</div>
        ) : (
          <div className="divide-y divide-border border rounded-md">
            {deliveries.map((d) => (
              <div key={d.id} className="flex items-center justify-between p-3 gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <Badge variant={d.success ? 'default' : 'destructive'} className="text-xs shrink-0">
                      {d.responseCode ?? (d.success ? '2xx' : 'err')}
                    </Badge>
                    <span className="text-sm font-mono truncate">{d.eventType}</span>
                    <span className="text-xs text-muted-foreground shrink-0">
                      #{d.attemptNumber}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {formatDate(d.deliveredAt)}
                    {d.responseTimeMs != null && ` · ${d.responseTimeMs}ms`}
                    {d.errorMessage && ` · ${d.errorMessage}`}
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="shrink-0 gap-1"
                  disabled={redelivering === d.id}
                  onClick={() => handleRedeliver(d)}
                >
                  <RefreshIcon className="h-3 w-3" />
                  Redeliver
                </Button>
              </div>
            ))}
          </div>
        )}
      </DialogContent>

      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          Close
        </Button>
      </DialogFooter>
    </Dialog>
  );
}

// ============================================================
// Webhook Card
// ============================================================

interface WebhookCardProps {
  webhook: Webhook;
  onEdit: (w: Webhook) => void;
  onDelete: (w: Webhook) => void;
  onTogglePause: (w: Webhook) => void;
  onTest: (w: Webhook) => void;
  onViewDeliveries: (w: Webhook) => void;
  testing: boolean;
  toggling: boolean;
}

function WebhookCard({
  webhook,
  onEdit,
  onDelete,
  onTogglePause,
  onTest,
  onViewDeliveries,
  testing,
  toggling,
}: WebhookCardProps) {
  const eventsLabel =
    webhook.events.length === 0
      ? 'All events'
      : webhook.events.length <= 3
        ? webhook.events.map((e) => EVENT_LABELS[e] ?? e).join(', ')
        : `${webhook.events.length} events`;

  const isPaused = webhook.status === 'paused';
  const isSuspended = webhook.status === 'suspended';

  return (
    <Card className={cn('transition-opacity', isSuspended && 'opacity-60')}>
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <CardTitle className="text-base">{webhook.name}</CardTitle>
              <Badge variant={statusVariant(webhook.status)} className="text-xs">
                {webhook.status}
              </Badge>
              {webhook.lastDeliveryStatus && (
                <Badge
                  variant={webhook.lastDeliveryStatus === 'success' ? 'default' : 'destructive'}
                  className="text-xs"
                >
                  Last: {webhook.lastDeliveryStatus}
                </Badge>
              )}
            </div>
            <CardDescription className="font-mono text-xs truncate mt-0.5">
              {webhook.url}
            </CardDescription>
          </div>

          {/* Actions */}
          <div className="flex items-center gap-1 shrink-0">
            <Button
              variant="ghost"
              size="sm"
              className="h-8 w-8 p-0"
              title="View deliveries"
              onClick={() => onViewDeliveries(webhook)}
            >
              <ListIcon className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 w-8 p-0"
              title="Send test delivery"
              disabled={testing || isSuspended}
              onClick={() => onTest(webhook)}
            >
              <SendIcon className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 w-8 p-0"
              title={isPaused ? 'Resume webhook' : 'Pause webhook'}
              disabled={toggling || isSuspended}
              onClick={() => onTogglePause(webhook)}
            >
              {isPaused ? <PlayIcon className="h-4 w-4" /> : <PauseIcon className="h-4 w-4" />}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 w-8 p-0"
              title="Edit webhook"
              onClick={() => onEdit(webhook)}
            >
              <EditIcon className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 w-8 p-0 text-destructive hover:text-destructive"
              title="Delete webhook"
              onClick={() => onDelete(webhook)}
            >
              <TrashIcon className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="pt-0">
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span>Events: {eventsLabel}</span>
          {webhook.totalDeliveries > 0 && (
            <span>
              Deliveries: {webhook.successfulDeliveries}/{webhook.totalDeliveries} succeeded
            </span>
          )}
          {webhook.lastDeliveryAt && <span>Last delivery: {formatDate(webhook.lastDeliveryAt)}</span>}
          {webhook.description && <span className="text-foreground/60">{webhook.description}</span>}
        </div>
        {isSuspended && (
          <p className="text-xs text-destructive mt-1.5">
            Suspended after {webhook.consecutiveFailures} consecutive failures. Edit and resume to reactivate.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

// ============================================================
// Main WebhooksSettings
// ============================================================

export function WebhooksSettings({ organizationId }: { organizationId?: string }) {
  const { success: showSuccess, error: showError } = useToast();
  const [webhooks, setWebhooks] = React.useState<Webhook[]>([]);
  const [loading, setLoading] = React.useState(true);

  // Dialog state
  const [formOpen, setFormOpen] = React.useState(false);
  const [editingWebhook, setEditingWebhook] = React.useState<Webhook | undefined>(undefined);
  const [savingForm, setSavingForm] = React.useState(false);

  // Delivery log dialog
  const [deliveryWebhook, setDeliveryWebhook] = React.useState<Webhook | undefined>(undefined);

  // Delete confirm
  const [deletingWebhook, setDeletingWebhook] = React.useState<Webhook | undefined>(undefined);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);

  // Per-webhook action state
  const [testingId, setTestingId] = React.useState<string | null>(null);
  const [togglingId, setTogglingId] = React.useState<string | null>(null);

  React.useEffect(() => {
    void loadWebhooks();
  }, [organizationId]);

  const loadWebhooks = React.useEffectEvent(async () => {
    setLoading(true);
    try {
      const res = organizationId
        ? await api.listOrganizationWebhooks(organizationId, { limit: 50 })
        : await api.listWebhooks({ limit: 50 });
      setWebhooks(res.data);
    } catch {
      showError('Failed to load webhooks');
    } finally {
      setLoading(false);
    }
  });

  // ---- Create / Edit ----
  function openCreate() {
    setEditingWebhook(undefined);
    setFormOpen(true);
  }

  function openEdit(webhook: Webhook) {
    setEditingWebhook(webhook);
    setFormOpen(true);
  }

  async function handleSaveForm(data: WebhookFormData) {
    setSavingForm(true);
    try {
      if (editingWebhook) {
        const updated = organizationId
          ? await api.updateOrganizationWebhook(organizationId, editingWebhook.id, {
              name: data.name,
              url: data.url,
              description: data.description || undefined,
              secret: data.secret || undefined,
              events: data.events,
            })
          : await api.updateWebhook(editingWebhook.id, {
              name: data.name,
              url: data.url,
              description: data.description || undefined,
              secret: data.secret || undefined,
              events: data.events,
            });
        setWebhooks((prev) => prev.map((w) => (w.id === updated.id ? updated : w)));
        showSuccess('Webhook updated');
      } else {
        const created = organizationId
          ? await api.createOrganizationWebhook(organizationId, {
              name: data.name,
              url: data.url,
              description: data.description || undefined,
              secret: data.secret || undefined,
              events: data.events,
            })
          : await api.createWebhook({
              name: data.name,
              url: data.url,
              description: data.description || undefined,
              secret: data.secret || undefined,
              events: data.events,
            });
        setWebhooks((prev) => [created, ...prev]);
        showSuccess('Webhook created');
      }
      setFormOpen(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to save webhook';
      showError(msg);
    } finally {
      setSavingForm(false);
    }
  }

  // ---- Delete ----
  function openDelete(webhook: Webhook) {
    setDeletingWebhook(webhook);
    setConfirmDeleteOpen(true);
  }

  async function handleConfirmDelete() {
    if (!deletingWebhook) return;
    setDeleting(true);
    try {
      if (organizationId) {
        await api.deleteOrganizationWebhook(organizationId, deletingWebhook.id);
      } else {
        await api.deleteWebhook(deletingWebhook.id);
      }
      setWebhooks((prev) => prev.filter((w) => w.id !== deletingWebhook.id));
      showSuccess('Webhook deleted');
      setConfirmDeleteOpen(false);
      setDeletingWebhook(undefined);
    } catch {
      showError('Failed to delete webhook');
    } finally {
      setDeleting(false);
    }
  }

  // ---- Toggle pause / resume ----
  async function handleTogglePause(webhook: Webhook) {
    setTogglingId(webhook.id);
    try {
      const newStatus = webhook.status === 'paused' ? 'active' : 'paused';
      const updated = organizationId
        ? await api.updateOrganizationWebhook(organizationId, webhook.id, { status: newStatus })
        : await api.updateWebhook(webhook.id, { status: newStatus });
      setWebhooks((prev) => prev.map((w) => (w.id === updated.id ? updated : w)));
      showSuccess(`Webhook ${newStatus === 'active' ? 'resumed' : 'paused'}`);
    } catch {
      showError('Failed to update webhook');
    } finally {
      setTogglingId(null);
    }
  }

  // ---- Test delivery ----
  async function handleTest(webhook: Webhook) {
    setTestingId(webhook.id);
    try {
      if (organizationId) {
        await api.testOrganizationWebhookDelivery(organizationId, webhook.id);
      } else {
        await api.testWebhookDelivery(webhook.id);
      }
      showSuccess('Test delivery sent');
      // Refresh to update delivery stats
      void loadWebhooks();
    } catch {
      showError('Test delivery failed');
    } finally {
      setTestingId(null);
    }
  }

  // ---- Delivery log ----
  function openDeliveries(webhook: Webhook) {
    setDeliveryWebhook(webhook);
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <WebhookIcon className="h-5 w-5" />
            Webhooks
          </h2>
          <p className="text-sm text-muted-foreground mt-1">
            Receive HTTP POST notifications when events occur in SaveAction.
          </p>
        </div>
        <Button onClick={openCreate} className="gap-2 shrink-0">
          <PlusIcon className="h-4 w-4" />
          Add Webhook
        </Button>
      </div>

      {/* Webhook list */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2].map((i) => (
            <Card key={i} className="animate-pulse">
              <CardHeader>
                <div className="h-4 bg-muted rounded w-1/3" />
                <div className="h-3 bg-muted rounded w-2/3 mt-1" />
              </CardHeader>
            </Card>
          ))}
        </div>
      ) : webhooks.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <WebhookIcon className="h-10 w-10 mx-auto text-muted-foreground/40 mb-3" />
            <p className="text-sm font-medium">No webhooks yet</p>
            <p className="text-xs text-muted-foreground mt-1">
              Add a webhook to receive event notifications.
            </p>
            <Button onClick={openCreate} variant="outline" className="mt-4 gap-2">
              <PlusIcon className="h-4 w-4" />
              Add Webhook
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {webhooks.map((w) => (
            <WebhookCard
              key={w.id}
              webhook={w}
              onEdit={openEdit}
              onDelete={openDelete}
              onTogglePause={handleTogglePause}
              onTest={handleTest}
              onViewDeliveries={openDeliveries}
              testing={testingId === w.id}
              toggling={togglingId === w.id}
            />
          ))}
        </div>
      )}

      {/* Create / Edit dialog */}
      <WebhookFormDialog
        open={formOpen}
        onClose={() => setFormOpen(false)}
        onSave={handleSaveForm}
        webhook={editingWebhook}
        loading={savingForm}
      />

      {/* Delivery log dialog */}
      {deliveryWebhook && (
        <DeliveriesDialog
          open={!!deliveryWebhook}
          onClose={() => setDeliveryWebhook(undefined)}
          webhook={deliveryWebhook}
          organizationId={organizationId}
        />
      )}

      {/* Delete confirm */}
      <ConfirmDialog
        open={confirmDeleteOpen}
        onClose={() => {
          setConfirmDeleteOpen(false);
          setDeletingWebhook(undefined);
        }}
        onConfirm={() => { void handleConfirmDelete(); }}
        title="Delete Webhook"
        description={`Are you sure you want to delete "${deletingWebhook?.name}"? This cannot be undone.`}
        confirmLabel="Delete"
        isLoading={deleting}
        variant="destructive"
      />
    </div>
  );
}
