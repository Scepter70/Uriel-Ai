'use client';

import { useState } from 'react';
import { X, KeyRound, Zap } from 'lucide-react';
import type { EngineMode } from '@/lib/types';

interface Props {
  mode: EngineMode;
  onClose: () => void;
}

export default function SettingsPanel({ mode, onClose }: Props) {
  const [groq, setGroq] = useState(localStorage.getItem('uriel-groq-key') || '');
  const [gemini, setGemini] = useState(localStorage.getItem('uriel-gemini-key') || '');
  const [tavily, setTavily] = useState(localStorage.getItem('uriel-tavily-key') || '');
  const [saved, setSaved] = useState(false);

  const save = () => {
    localStorage.setItem('uriel-groq-key', groq.trim());
    localStorage.setItem('uriel-gemini-key', gemini.trim());
    localStorage.setItem('uriel-tavily-key', tavily.trim());
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4" onClick={onClose}>
      <div className="panel w-full max-w-md p-6" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-bold flex items-center gap-2"><KeyRound className="h-4 w-4" /> Cloud Engine Settings</h2>
          <button onClick={onClose} className="btn-ghost !p-1"><X className="h-5 w-5" /></button>
        </div>

        <div className="mb-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-tertiary)] p-3 text-xs text-[var(--text-secondary)]">
          Keys are stored locally in this browser only. Use free, no-card providers: <b>Groq</b> or <b>Google Gemini</b>.
        </div>

        <label className="block text-xs text-[var(--text-muted)] mb-1">Groq API Key (free, no card)</label>
        <input value={groq} onChange={(e) => setGroq(e.target.value)} placeholder="gsk_..." className="panel w-full px-3 py-2 mb-3 text-sm focus:outline-none" />

        <label className="block text-xs text-[var(--text-muted)] mb-1">Google Gemini API Key (free, no card)</label>
        <input value={gemini} onChange={(e) => setGemini(e.target.value)} placeholder="AIza..." className="panel w-full px-3 py-2 mb-3 text-sm focus:outline-none" />

        <label className="block text-xs text-[var(--text-muted)] mb-1">Tavily API Key (web search, optional)</label>
        <input value={tavily} onChange={(e) => setTavily(e.target.value)} placeholder="tvly-..." className="panel w-full px-3 py-2 mb-4 text-sm focus:outline-none" />

        <div className="flex items-center justify-between">
          <button onClick={save} className="btn-primary"><Zap className="h-4 w-4" /> {saved ? 'Saved ✓' : 'Save Keys'}</button>
          <button onClick={onClose} className="btn-ghost">Close</button>
        </div>
        <p className="mt-3 text-center text-[11px] text-[var(--text-muted)]">Active engine: {mode === 'cloud' ? 'Cloud (Groq/Gemini)' : 'Browser (WebGPU)'}</p>
      </div>
    </div>
  );
}
