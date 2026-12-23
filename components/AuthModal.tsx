'use client';

import { useState } from 'react';
import { X, Mail, ArrowRight, ShieldCheck } from 'lucide-react';
import { supabase } from '@/lib/supabase';

interface Props {
  onClose: () => void;
}

/**
 * AuthModal — email + one-time code (OTP) sign-in.
 * No OAuth redirect, so it works reliably on mobile networks and static
 * GitHub Pages hosting. The user enters their email, receives a 6-digit
 * code, and types it back in.
 */
export default function AuthModal({ onClose }: Props) {
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const sendCode = async () => {
    const clean = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      setError('Please enter a valid email address.');
      return;
    }
    setLoading(true);
    setError(null);
    const { error } = await supabase.auth.signInWithOtp({
      email: clean,
      options: { shouldCreateUser: true },
    });
    setLoading(false);
    if (error) {
      setError(error.message);
      return;
    }
    setNote(`A 6-digit code was sent to ${clean}. Check your inbox (and spam).`);
    setStep('code');
  };

  const verifyCode = async () => {
    if (code.trim().length < 6) {
      setError('Enter the 6-digit code.');
      return;
    }
    setLoading(true);
    setError(null);
    const { error } = await supabase.auth.verifyOtp({
      email: email.trim().toLowerCase(),
      token: code.trim(),
      type: 'email',
    });
    setLoading(false);
    if (error) {
      setError(error.message);
      return;
    }
    // Success — onAuthStateChange in page.tsx will pick up the session.
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="panel w-full max-w-md p-6 animate-fade-in-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-5">
          <h2 className="text-xl font-bold">Sign in to Uriel-AI</h2>
          <button onClick={onClose} className="btn-ghost !p-1">
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="text-sm text-[var(--text-secondary)] mb-5">
          Enter your Gmail (or any email). We'll send a 6‑digit code — no password,
          no redirects. Your chats will sync across all your devices.
        </p>

        {error && (
          <div className="mb-4 rounded-lg bg-[var(--accent-rose)]/10 border border-[var(--accent-rose)]/30 p-3 text-sm text-[var(--accent-rose)]">
            {error}
          </div>
        )}
        {note && !error && (
          <div className="mb-4 rounded-lg bg-[var(--accent-emerald)]/10 border border-[var(--accent-emerald)]/30 p-3 text-sm text-[var(--accent-emerald)]">
            {note}
          </div>
        )}

        {step === 'email' ? (
          <div className="space-y-3">
            <label className="block text-xs text-[var(--text-muted)]">Email</label>
            <div className="panel flex items-center gap-2 px-3 py-2">
              <Mail className="h-4 w-4 text-[var(--text-muted)]" />
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@gmail.com"
                className="flex-1 bg-transparent text-[15px] focus:outline-none"
                autoFocus
              />
            </div>
            <button
              onClick={sendCode}
              disabled={loading}
              className="btn-primary w-full justify-center"
            >
              {loading ? 'Sending…' : 'Send code'}
              {!loading && <ArrowRight className="h-4 w-4" />}
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <label className="block text-xs text-[var(--text-muted)]">
              6-digit code sent to {email}
            </label>
            <div className="panel flex items-center gap-2 px-3 py-2">
              <ShieldCheck className="h-4 w-4 text-[var(--text-muted)]" />
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                placeholder="123456"
                className="flex-1 bg-transparent text-[15px] tracking-widest focus:outline-none"
                autoFocus
              />
            </div>
            <button
              onClick={verifyCode}
              disabled={loading}
              className="btn-primary w-full justify-center"
            >
              {loading ? 'Verifying…' : 'Verify & Sign in'}
            </button>
            <button
              onClick={() => {
                setStep('email');
                setCode('');
                setError(null);
                setNote(null);
              }}
              className="btn-ghost w-full text-xs"
            >
              Use a different email
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
