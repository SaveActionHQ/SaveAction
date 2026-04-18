'use client';

import * as React from 'react';
import { OrganizationsListPage } from '@/components/organizations/organizations-list-page';

export default function OrganizationsPage() {
  return (
    <React.Suspense fallback={null}>
      <OrganizationsListPage />
    </React.Suspense>
  );
}