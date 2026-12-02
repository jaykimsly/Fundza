'use client';

import { useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import AppLoader from '@/components/AppLoader';

export default function AuthCallback() {
  const router = useRouter();
  const searchParams = useSearchParams();

  useEffect(() => {
    let active = true;

    const resolveSession = async () => {
      // The browser client exchanges ?code= itself (detectSessionInUrl), and getSession() waits
      // for that. Exchanging it again here fails because the PKCE verifier is already used.
      const authError = searchParams.get('error_description');
      if (authError) console.error('Auth callback failed:', authError);

      const { data: { session } } = await supabase.auth.getSession();

      if (!active) return;

      router.replace(session ? '/' : '/login');
    };

    resolveSession();

    return () => {
      active = false;
    };
  }, [router, searchParams]);

  return <AppLoader message="Verifying your account..." />;
}
