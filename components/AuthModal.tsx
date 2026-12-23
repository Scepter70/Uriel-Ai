'use client';

import { useState } from 'react';
import { X, Github } from 'lucide-react';
import { supabase } from '@/lib/supabase';

interface Props {
  onClose: () => void;
}

export default function AuthModal({ onClose }: Props) {
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleOAuth = async (provider: 'google' | 'github' | 'linkedin') => {
    setLoading(provider);
    setError(null);

    // Always return to the page the user is actually on (deployed URL or
    // localhost dev server). Supabase's allow-list must contain this URL.
    const redirectTo =
      typeof window !== 'undefined'
        ? window.location.origin + window.location.pathname
        : '';

    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo },
    });

    if (error) {
      setError(error.message);
      setLoading(null);
    }
    // On success the browser navigates to the provider; no further action.
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div className="panel w-full max-w-md p-6 animate-fade-in-up" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-xl font-bold">Sign in to Uriel-AI</h2>
          <button onClick={onClose} className="btn-ghost !p-1"><X className="h-5 w-5" /></button>
        </div>

        <p className="text-sm text-[var(--text-secondary)] mb-6">
          Sign in to sync your chat history across all your devices.
        </p>

        {error && (
          <div className="mb-4 rounded-lg bg-[var(--accent-rose)]/10 border border-[var(--accent-rose)]/30 p-3 text-sm text-[var(--accent-rose)]">
            {error}
          </div>
        )}

        <div className="space-y-3">
          <button
            onClick={() => handleOAuth('google')}
            disabled={loading !== null}
            className="btn-primary w-full justify-center bg-white text-black hover:bg-gray-200"
          >
            {loading === 'google' ? 'Connecting...' : 'Continue with Google'}
          </button>
          <button
            onClick={() => handleOAuth('github')}
            disabled={loading !== null}
            className="btn-primary w-full justify-center bg-[#24292e] hover:bg-[#1b1f23]"
          >
            <Github className="h-4 w-4 mr-2" />
            {loading === 'github' ? 'Connecting...' : 'Continue with GitHub'}
          </button>
          <button
            onClick={() => handleOAuth('linkedin')}
            disabled={loading !== null}
            className="btn-primary w-full justify-center bg-[#0077b5] hover:bg-[#006097]"
          >
            {loading === 'linkedin' ? 'Connecting...' : 'Continue with LinkedIn'}
          </button>
        </div>
      </div>
    </div>
  );
}
