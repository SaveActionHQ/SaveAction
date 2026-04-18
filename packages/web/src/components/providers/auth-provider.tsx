'use client';

import * as React from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { api, User, ApiClientError } from '@/lib/api';
import { getSafeRedirectPath } from '@/lib/utils';

// Auth context state
interface AuthState {
  user: User | null;
  isLoading: boolean;
  isAuthenticated: boolean;
}

// Auth context actions
interface AuthActions {
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

// Combined context type
type AuthContextType = AuthState & AuthActions;

// Create context
const AuthContext = React.createContext<AuthContextType | undefined>(undefined);

const AUTH_CONTEXT_FALLBACK: AuthContextType = {
  user: null,
  isLoading: true,
  isAuthenticated: false,
  login: async () => {},
  register: async () => {},
  logout: async () => {},
  refreshUser: async () => {},
};

// Provider props
interface AuthProviderProps {
  children: React.ReactNode;
}

// Public routes that don't require authentication
const PUBLIC_ROUTES = [
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/invites',
  '/connect',
];

// Auth routes where logged-in users should be redirected to dashboard
const AUTH_ROUTES = ['/login', '/register'];

/**
 * Auth Provider Component
 *
 * Manages authentication state and provides auth methods to children.
 * Automatically redirects based on auth status.
 */
function AuthProviderContent({ children }: AuthProviderProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [state, setState] = React.useState<AuthState>({
    user: null,
    isLoading: true,
    isAuthenticated: false,
  });
  const authRedirectPath = React.useMemo(
    () =>
      typeof window === 'undefined'
        ? '/projects'
        : getSafeRedirectPath(new URLSearchParams(window.location.search).get('redirect')),
    [pathname]
  );

  // Subscribe to session expired events from API client
  React.useEffect(() => {
    const unsubscribe = api.onSessionExpired(() => {
      // Clear auth state and redirect to login
      setState({
        user: null,
        isLoading: false,
        isAuthenticated: false,
      });
      router.push(`/login?redirect=${encodeURIComponent(pathname || '/projects')}&expired=true`);
    });

    return unsubscribe;
  }, [router, pathname]);

  // Initialize auth state on mount
  React.useEffect(() => {
    const initAuth = async () => {
      try {
        const user = await api.restoreSession();

        if (user) {
          setState({
            user,
            isLoading: false,
            isAuthenticated: true,
          });
          return;
        }

        setState({
          user: null,
          isLoading: false,
          isAuthenticated: false,
        });
      } catch {
        setState({
          user: null,
          isLoading: false,
          isAuthenticated: false,
        });
      }
    };

    initAuth();
  }, []);

  // Handle route protection
  React.useEffect(() => {
    if (state.isLoading) return;

    const isPublicRoute = PUBLIC_ROUTES.some(
      (route) => pathname === route || pathname?.startsWith(`${route}/`)
    );

    const isAuthRoute = AUTH_ROUTES.some(
      (route) => pathname === route || pathname?.startsWith(`${route}/`)
    );

    if (!state.isAuthenticated && !isPublicRoute) {
      // Redirect to login if not authenticated and on protected route
      router.replace(`/login?redirect=${encodeURIComponent(pathname || '/projects')}`);
    } else if (state.isAuthenticated && isAuthRoute) {
      // Redirect authenticated users away from login/register, honoring any in-app redirect target.
      router.replace(authRedirectPath);
    }
  }, [state.isAuthenticated, state.isLoading, pathname, router, authRedirectPath]);

  // Login action
  const login = React.useCallback(async (email: string, password: string) => {
    try {
      const response = await api.login({ email, password });
      setState({
        user: response.user,
        isLoading: false,
        isAuthenticated: true,
      });
    } catch (error) {
      if (error instanceof ApiClientError) {
        throw error;
      }
      throw new ApiClientError({
        code: 'LOGIN_FAILED',
        message: 'Failed to login. Please try again.',
      });
    }
  }, []);

  // Register action
  const register = React.useCallback(
    async (name: string, email: string, password: string) => {
      try {
        const response = await api.register({ name, email, password });
        setState({
          user: response.user,
          isLoading: false,
          isAuthenticated: true,
        });
      } catch (error) {
        if (error instanceof ApiClientError) {
          throw error;
        }
        throw new ApiClientError({
          code: 'REGISTER_FAILED',
          message: 'Failed to register. Please try again.',
        });
      }
    },
    []
  );

  // Logout action
  const logout = React.useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // Ignore logout errors, still clear local state
    } finally {
      setState({
        user: null,
        isLoading: false,
        isAuthenticated: false,
      });
      router.push('/login');
    }
  }, [router]);

  // Refresh user data
  const refreshUser = React.useCallback(async () => {
    try {
      const user = await api.restoreSession();

      if (!user) {
        setState({
          user: null,
          isLoading: false,
          isAuthenticated: false,
        });
        return;
      }

      setState((prev) => ({
        ...prev,
        user,
        isAuthenticated: true,
      }));
    } catch {
      // Token might be invalid, trigger logout
      setState({
        user: null,
        isLoading: false,
        isAuthenticated: false,
      });
    }
  }, []);

  const value = React.useMemo(
    () => ({
      ...state,
      login,
      register,
      logout,
      refreshUser,
    }),
    [state, login, register, logout, refreshUser]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function AuthProvider({ children }: AuthProviderProps) {
  return (
    <React.Suspense
      fallback={<AuthContext.Provider value={AUTH_CONTEXT_FALLBACK}>{children}</AuthContext.Provider>}
    >
      <AuthProviderContent>{children}</AuthProviderContent>
    </React.Suspense>
  );
}

/**
 * Hook to access auth context
 *
 * @throws Error if used outside AuthProvider
 */
export function useAuth(): AuthContextType {
  const context = React.useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

/**
 * Hook to get the current user
 * Returns null if not authenticated
 */
export function useUser(): User | null {
  const { user } = useAuth();
  return user;
}

/**
 * Hook to check if user is authenticated
 */
export function useIsAuthenticated(): boolean {
  const { isAuthenticated } = useAuth();
  return isAuthenticated;
}
