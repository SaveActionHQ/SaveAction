'use client';

import * as React from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

export default function WorkspacesPage() {
  const router = useRouter();
  const searchParams = useSearchParams();

  React.useEffect(() => {
    const query = searchParams.toString();
    router.replace(query ? `/organizations?${query}` : '/organizations');
  }, [router, searchParams]);

  return null;
}