import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

/**
 * Merge class names with Tailwind CSS classes.
 * Uses clsx for conditional classes and tailwind-merge to handle conflicts.
 */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/**
 * Format a date to a human-readable string.
 */
export function formatDate(date: Date | string): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

/**
 * Format a date to a relative time string (e.g., "2 hours ago").
 */
export function formatRelativeTime(date: Date | string, allowFuture: boolean = false): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  const now = new Date();
  const diff = now.getTime() - d.getTime();
  const isFuture = diff < 0;
  const absDiff = Math.abs(diff);

  const seconds = Math.floor(absDiff / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);

  // Handle future dates
  if (isFuture && allowFuture) {
    if (days > 7) {
      return formatDate(d);
    } else if (days > 0) {
      return `in ${days}d`;
    } else if (hours > 0) {
      return `in ${hours}h`;
    } else if (minutes > 0) {
      return `in ${minutes}m`;
    } else {
      return 'in a moment';
    }
  }

  // Handle past dates
  if (days > 7) {
    return formatDate(d);
  } else if (days > 0) {
    return `${days}d ago`;
  } else if (hours > 0) {
    return `${hours}h ago`;
  } else if (minutes > 0) {
    return `${minutes}m ago`;
  } else {
    return 'Just now';
  }
}

/**
 * Format duration in milliseconds to human-readable string.
 */
export function formatDuration(ms: number): string {
  if (ms < 1000) {
    return `${ms}ms`;
  }

  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);

  if (hours > 0) {
    const remainingMinutes = minutes % 60;
    return `${hours}h ${remainingMinutes}m`;
  } else if (minutes > 0) {
    const remainingSeconds = seconds % 60;
    return `${minutes}m ${remainingSeconds}s`;
  } else {
    return `${seconds}s`;
  }
}

/**
 * Truncate a string to a maximum length with ellipsis.
 */
export function truncate(str: string, maxLength: number): string {
  if (str.length <= maxLength) return str;
  return `${str.slice(0, maxLength - 3)}...`;
}

/**
 * Capitalize the first letter of a string.
 */
export function capitalize(str: string): string {
  return str.charAt(0).toUpperCase() + str.slice(1);
}

/**
 * Generate a random ID for client-side use.
 */
export function generateId(): string {
  return Math.random().toString(36).substring(2, 9);
}

/**
 * Sleep for a specified number of milliseconds.
 */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Check if we're running on the server.
 */
export function isServer(): boolean {
  return typeof window === 'undefined';
}

/**
 * Check if we're running on the client.
 */
export function isClient(): boolean {
  return typeof window !== 'undefined';
}

/**
 * Allow redirects only to in-app relative paths.
 */
export function getSafeRedirectPath(
  redirect: string | null | undefined,
  fallback: string = '/projects'
): string {
  if (!redirect) {
    return fallback;
  }

  if (!redirect.startsWith('/') || redirect.startsWith('//')) {
    return fallback;
  }

  return redirect;
}

type ProjectAccessLike = {
  orgId?: string | null;
  accessRole?: 'owner' | 'admin' | 'contribute' | 'read' | 'member' | 'viewer' | null;
};

type RoleLike = ProjectAccessLike['accessRole'];

/**
 * Organization-scoped project settings require admin or owner access.
 */
export function canManageProject(
  project: ProjectAccessLike | null | undefined,
  fallbackRole?: RoleLike
): boolean {
  if (!project) {
    return false;
  }

  if (!project.orgId) {
    return true;
  }

  const resolvedRole = project.accessRole ?? fallbackRole;

  return resolvedRole === 'owner' || resolvedRole === 'admin';
}

/**
 * Avoid showing owner access for org projects when role data has not loaded yet.
 */
export function getProjectAccessLabel(
  project: ProjectAccessLike | null | undefined,
  fallbackRole?: RoleLike
): string {
  if (!project) {
    return '—';
  }

  if (project.accessRole) {
    return project.accessRole;
  }

  if (!project.orgId) {
    return 'owner';
  }

  return fallbackRole ?? '—';
}

/**
 * Get status badge variant based on run status.
 */
export function getStatusVariant(
  status: string
): 'default' | 'success' | 'destructive' | 'warning' | 'secondary' {
  switch (status.toLowerCase()) {
    case 'passed':
    case 'success':
    case 'completed':
      return 'success';
    case 'failed':
    case 'error':
      return 'destructive';
    case 'running':
    case 'pending':
    case 'queued':
      return 'warning';
    case 'skipped':
    case 'cancelled':
      return 'secondary';
    default:
      return 'default';
  }
}
