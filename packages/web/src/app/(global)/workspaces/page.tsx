'use client';

import * as React from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

function WorkspacesPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  React.useEffect(() => {
    const query = searchParams.toString();
    router.replace(query ? `/organizations?${query}` : '/organizations');
  }, [router, searchParams]);

  return null;
}

export default function WorkspacesPage() {
  return (
    <React.Suspense fallback={null}>
      <WorkspacesPageContent />
    </React.Suspense>
  );
}