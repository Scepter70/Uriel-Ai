'use client';

import { useCallback, useRef, useState } from 'react';
import { FileText, Loader2, Trash2, Upload, Database } from 'lucide-react';
import { clearMemory, processAndEmbedFile } from '@/lib/local-rag';
import type { MemoryDocument } from '@/lib/types';

interface Props {
  memoryDocs: MemoryDocument[];
  onMemoryChange: (docs: MemoryDocument[]) => void;
}

const ACCEPTED = '.pdf,.txt,.md,.csv,.json';

/**
 * FileUpload — the entry point for the client-side RAG pipeline.
 * Parsed documents are embedded entirely within the browser; no file bytes
 * ever leave the user's device, preserving confidentiality for research use.
 */
export default function FileUpload({ memoryDocs, onMemoryChange }: Props) {
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFiles = useCallback(
    async (files: FileList | null) => {
      if (!files || files.length === 0) return;
      setIsProcessing(true);
      const collected: MemoryDocument[] = [];
      for (const file of Array.from(files)) {
        setProgress(`Embedding ${file.name}…`);
        try {
          const doc = await processAndEmbedFile(file);
          collected.push(doc);
        } catch (err) {
          setProgress(`⚠️ ${file.name}: ${err instanceof Error ? err.message : 'failed'}`);
        }
      }
      onMemoryChange([...memoryDocs, ...collected]);
      setIsProcessing(false);
      setProgress('');
    },
    [memoryDocs, onMemoryChange]
  );

  const handleClear = async () => {
    await clearMemory();
    onMemoryChange([]);
  };

  const totalChunks = memoryDocs.reduce((sum, d) => sum + d.chunkCount, 0);
  const totalBytes = memoryDocs.reduce((sum, d) => sum + d.sizeBytes, 0);

  return (
    <div className="border-t border-[var(--border-subtle)] px-4 py-3">
      <div className="mx-auto max-w-3xl">
        {/* Dropzone */}
        <label
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            handleFiles(e.dataTransfer.files);
          }}
          className={`flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed px-4 py-3 text-sm transition-all ${
            isDragging
              ? 'border-[var(--accent-indigo)] bg-[var(--accent-indigo)]/10 text-white'
              : 'border-[var(--border-subtle)] text-[var(--text-muted)] hover:border-[var(--border-active)]'
          }`}
        >
          <input
            ref={inputRef}
            type="file"
            multiple
            accept={ACCEPTED}
            className="hidden"
            onChange={(e) => handleFiles(e.target.files)}
          />
          {isProcessing ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" /> {progress}
            </>
          ) : (
            <>
              <Upload className="h-4 w-4" /> Upload PDF / TXT / MD for local RAG memory
            </>
          )}
        </label>

        {/* Memory status */}
        {memoryDocs.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="flex items-center gap-1.5 rounded-full bg-[var(--bg-elevated)] px-3 py-1 text-xs text-[var(--text-secondary)]">
              <Database className="h-3.5 w-3.5 text-[var(--accent-emerald)]" />
              {memoryDocs.length} doc{memoryDocs.length > 1 ? 's' : ''} · {totalChunks} chunks ·{' '}
              {(totalBytes / 1024).toFixed(1)} KB
            </span>
            {memoryDocs.map((d) => (
              <span
                key={d.id}
                className="flex items-center gap-1 rounded-full bg-[var(--bg-tertiary)] px-2.5 py-1 text-xs text-[var(--text-muted)]"
              >
                <FileText className="h-3 w-3" /> {d.name}
              </span>
            ))}
            <button onClick={handleClear} className="btn-ghost !py-1 text-xs text-[var(--accent-rose)]">
              <Trash2 className="h-3.5 w-3.5" /> Clear memory
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
