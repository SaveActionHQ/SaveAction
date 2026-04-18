'use client';

import * as React from 'react';
import Link from 'next/link';
import { LogOut, Menu, Settings } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { ThemeToggleDropdown } from '@/components/ui/theme-toggle';
import { useAuth, useUser } from '@/components/providers/auth-provider';

interface HeaderProps {
  className?: string;
  onMenuClick?: () => void;
}

export function Header({ className, onMenuClick }: HeaderProps) {
  const [userMenuOpen, setUserMenuOpen] = React.useState(false);
  const user = useUser();
  const { logout } = useAuth();
  const userMenuRef = React.useRef<HTMLDivElement>(null);
  const userName = user?.name?.trim() ?? '';
  const userNameParts = userName.split(/\s+/).filter(Boolean);
  const userInitials =
    userNameParts.length === 0
      ? 'U'
      : userNameParts.length >= 2
        ? `${userNameParts[0][0]}${userNameParts[1][0]}`.toUpperCase()
        : userNameParts[0].substring(0, 2).toUpperCase();

  // Close user menu when clicking outside
  React.useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target as Node)) {
        setUserMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleLogout = async () => {
    setUserMenuOpen(false);
    await logout();
  };

  return (
    <header
      className={cn(
        'flex h-16 items-center justify-between border-b border-border bg-background px-4 lg:px-6',
        className
      )}
    >
      <div className="flex min-w-0 items-center gap-3">
        <Button
          variant="ghost"
          size="icon"
          className="lg:hidden"
          onClick={onMenuClick}
        >
          <Menu className="h-5 w-5" />
          <span className="sr-only">Toggle menu</span>
        </Button>

        <div className="hidden lg:block">
          <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            SaveAction
          </p>
          <p className="text-sm font-medium text-foreground">Automation Console</p>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <ThemeToggleDropdown />

        <div className="relative ml-2" ref={userMenuRef}>
          <Button 
            variant="ghost" 
            className="flex items-center gap-2 px-2"
            onClick={() => setUserMenuOpen(!userMenuOpen)}
          >
            <Avatar size="sm">
              <AvatarFallback>{userInitials}</AvatarFallback>
            </Avatar>
            <span className="hidden text-sm font-medium lg:inline-block">
              {user?.name || 'User'}
            </span>
          </Button>

          {userMenuOpen && (
            <div className="absolute right-0 top-full mt-2 w-56 rounded-lg border border-border bg-background py-1 shadow-lg z-50">
              <div className="px-4 py-3 border-b border-border">
                <p className="text-sm font-medium">{user?.name}</p>
                <p className="text-xs text-muted-foreground truncate">{user?.email}</p>
              </div>
              <Link
                href="/settings"
                className="flex items-center gap-2 px-4 py-2 text-sm hover:bg-muted transition-colors"
                onClick={() => setUserMenuOpen(false)}
              >
                <Settings className="h-4 w-4" />
                Settings
              </Link>
              <div className="border-t border-border mt-1 pt-1">
                <button
                  onClick={handleLogout}
                  className="flex w-full items-center gap-2 px-4 py-2 text-sm text-destructive hover:bg-muted transition-colors"
                >
                  <LogOut className="h-4 w-4" />
                  Log out
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
