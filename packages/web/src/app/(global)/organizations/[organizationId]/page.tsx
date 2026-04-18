'use client';

import * as React from 'react';
import { OrganizationDetailPage } from '@/components/organizations/organization-detail-page';

export default function OrganizationPage() {
  return (
    <React.Suspense fallback={null}>
      <OrganizationDetailPage />
    </React.Suspense>
  );
}