'use client';

import { useState } from 'react';
import { KeyRound, ShieldAlert, X, Server, Globe } from 'lucide-react';
import { getStoredKeys, isServerMode, setStoredKeys } from '@/lib/cloud-llm-engine';
import type { EngineMode, StoredApiKeys } from '@/lib/types';

interface Props {
  mode: EngineMode;
  onClose: () => void;
}

/**
 * SettingsPanel — BYOK (Bring-Your-Own-Key) manager.
 *
 * On server deployments (Vercel/Render) keys live in `.env.local` and this
 * panel is informational. On static GitHub Pages builds there is no backend,
 * so keys are stored in the browser's localStorage and used for direct,
 * client-side streaming. Users are warned that BYOK exposes keys to the
 * client and should only use scoped, revocable keys.
 */
export default function SettingsPanel({ mode, onClose }: Props) {
  const serverMode = isServerMode();
  const [keys, setKeys] = useState<StoredApiKeys>(getStoredKeys());

  const save = () => {
    setStoredKeys(keys);
    onClose();
  };

  const field = (label: string, key: keyof StoredApiKeys, placeholder: string) => (
    <div>
      <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">{label}</label>
      <input
        type="password"
        value={keys[key] ?? ''}
        placeholder={placeholder}
        onChange={(e) => setKeys({ ...keys, [key]: e.target.value })}
        className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-tertiary)] px-3 py-2 text-sm text-white placeholder:text-[var(--text-muted)] focus:border-[var(--border-active)] focus:outline-none"
      />
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        className="panel w-full max-w-md p-5 shadow-2xl animate-fade-in-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-[var(--accent-indigo)]" />
            <h2 className="text-base font-semibold">Cloud Engine Settings</h2>
          </div>
          <button onClick={onClose} className="btn-ghost !p-1">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Deployment mode indicator */}
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-tertiary)] px-3 py-2 text-xs">
          {serverMode ? (
            <>
              <Server className="h-4 w-4 text-[var(--accent-emerald)]" />
              <span className="text-[var(--text-secondary)]">
                <b className="text-[var(--accent-emerald)]">Server Mode</b> detected — keys are managed securely
                via environment variables on your backend.
              </span>
            </>
          ) : (
            <>
              <Globe className="h-4 w-4 text-[var(--accent-cyan)]" />
              <span className="text-[var(--text-secondary)]">
                <b className="text-[var(--accent-cyan)]">Static / Pages Mode</b> — enter keys below; they are
                stored locally in this browser only.
              </span>
            </>
          )}
        </div>

        {!serverMode && (
          <div className="mb-4 flex items-start gap-2 rounded-lg border border-[var(--accent-amber)]/30 bg-[var(--accent-amber)]/10 px-3 py-2 text-xs text-[var(--accent-amber)]">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Security note: BYOK means your API key is visible to client-side JavaScript. Use a
              scoped, revocable key and rotate it regularly. For production, deploy to Vercel/Render.
            </span>
          </div>
        )}

        <div className="space-y-3">
          {field('OpenRouter API Key', 'openrouter', 'sk-or-v1-…')}
          {field('Groq API Key', 'groq', 'gsk_…')}
          {field('Tavily API Key (web search)', 'tavily', 'tvly-…')}
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button onClick={onClose} className="btn-ghost">Cancel</button>
          <button onClick={save} className="btn-primary">Save Keys</button>
        </div>

        <p className="mt-3 text-center text-[11px] text-[var(--text-muted)]">
          Active engine: <span className="text-[var(--text-secondary)]">{mode === 'cloud' ? 'Cloud' : 'Browser (WebGPU)'}</span>
        </p>
      </div>
    </div>
  );
}
