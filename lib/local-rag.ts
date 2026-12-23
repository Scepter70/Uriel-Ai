/**
 * local-rag.ts
 * ----------------------------------------------------------------------------
 * Browser/Local Memory (Retrieval-Augmented Generation).
 *
 * Pipeline:  File → Parse (pdf.js / FileReader) → Chunk → Hashed TF-IDF
 *            Embedding → IndexedDB persistence → Cosine top-k retrieval.
 *
 * All computation occurs on-device. Uploaded documents never leave the
 * browser, satisfying confidentiality requirements for academic research.
 * ----------------------------------------------------------------------------
 */
import type { MemoryDocument } from './types';

const DB_NAME = 'uriel-rag';
const DB_VERSION = 1;
const VECTOR_DIM = 384;
const CHUNK_SIZE = 500; // words
const CHUNK_OVERLAP = 80;
const TOP_K = 4;

interface StoredChunk {
  id: string;
  docId: string;
  docName: string;
  text: string;
  vector: number[];
}

let chunkCache: StoredChunk[] | null = null;
let idfMap: Map<string, number> | null = null;

/* ------------------------------- IndexedDB -------------------------------- */

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('chunks')) db.createObjectStore('chunks', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('docs')) db.createObjectStore('docs', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txAll<T>(
  store: string,
  mode: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest
): Promise<T> {
  return openDB().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(store, mode);
        const req = fn(tx.objectStore(store));
        req.onsuccess = () => resolve(req.result as T);
        req.onerror = () => reject(req.error);
      })
  );
}

/* ------------------------------ Tokenization ------------------------------ */

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 2);
}

/** FNV-1a hash → stable bucket index for the hashed embedding space. */
function hashToken(token: string): number {
  let h = 2166136261;
  for (let i = 0; i < token.length; i++) {
    h ^= token.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h) % VECTOR_DIM;
}

function buildEmbedding(tokens: string[]): number[] {
  const vec = new Array(VECTOR_DIM).fill(0);
  for (const t of tokens) {
    const idf = idfMap?.get(t) ?? 1;
    vec[hashToken(t)] += 1 + Math.log(idf);
  }
  const norm = Math.sqrt(vec.reduce((s, v) => s + v * v, 0)) || 1;
  return vec.map((v) => v / norm);
}

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return dot; // vectors are pre-normalized
}

/* ------------------------------ Document parse ---------------------------- */

async function extractPdfText(file: File): Promise<string> {
  const pdfjs = await import('pdfjs-dist');
  // CDN worker avoids webpack's build-time `new URL(..., import.meta.url)`
  // resolution failure, which breaks `output: export` (GitHub Pages builds).
  pdfjs.GlobalWorkerOptions.workerSrc =
    `https://unpkg.com/pdfjs-dist@4.5.13/build/pdf.worker.min.mjs`;
  const data = new Uint8Array(await file.arrayBuffer());
  const doc = await pdfjs.getDocument({ data }).promise;
  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    pages.push(content.items.map((it) => ('str' in it ? it.str : '')).join(' '));
  }
  return pages.join('\n');
}

async function extractText(file: File): Promise<string> {
  const ext = file.name.split('.').pop()?.toLowerCase();
  if (ext === 'pdf') return extractPdfText(file);
  return file.text(); // txt, md, csv, json
}

/* ------------------------------- Chunking --------------------------------- */

function chunkText(text: string): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const chunks: string[] = [];
  for (let i = 0; i < words.length; i += CHUNK_SIZE - CHUNK_OVERLAP) {
    chunks.push(words.slice(i, i + CHUNK_SIZE).join(' '));
    if (i + CHUNK_SIZE >= words.length) break;
  }
  return chunks.length ? chunks : [text];
}

function rebuildIdf() {
  const docs = new Map<string, Set<string>>();
  for (const c of chunkCache ?? []) {
    const seen = new Set<string>();
    for (const t of tokenize(c.text)) seen.add(t);
    docs.set(c.docId, new Set([...(docs.get(c.docId) ?? []), ...seen]));
  }
  const N = Math.max(docs.size, 1);
  const df = new Map<string, number>();
  for (const set of docs.values()) for (const t of set) df.set(t, (df.get(t) ?? 0) + 1);
  idfMap = new Map([...df].map(([t, d]) => [t, Math.log(1 + N / d)]));
}

/* ------------------------------ Public API -------------------------------- */

/** Loads persisted chunks from IndexedDB into the in-memory cache. */
async function ensureLoaded(): Promise<void> {
  if (chunkCache) return;
  chunkCache = (await txAll<StoredChunk[]>('chunks', 'readonly', (s) => s.getAll())) ?? [];
  rebuildIdf();
}

/**
 * Parses, chunks, embeds, and persists a single file.
 * Returns the metadata object surfaced in the FileUpload UI.
 */
export async function processAndEmbedFile(file: File): Promise<MemoryDocument> {
  await ensureLoaded();
  const text = await extractText(file);
  if (!text.trim()) throw new Error('No extractable text found in file.');

  const docId = crypto.randomUUID();
  const chunks = chunkText(text);
  const now = Date.now();

  const records: StoredChunk[] = chunks.map((chunkText, idx) => ({
    id: `${docId}:${idx}`,
    docId,
    docName: file.name,
    text: chunkText,
    vector: buildEmbedding(tokenize(chunkText)),
  }));

  const doc: MemoryDocument = {
    id: docId,
    name: file.name,
    sizeBytes: file.size,
    chunkCount: chunks.length,
    embeddedAt: now,
  };

  await Promise.all([
    ...records.map((r) => txAll('chunks', 'readwrite', (s) => s.put(r))),
    txAll('docs', 'readwrite', (s) => s.put(doc)),
  ]);

  chunkCache = [...(chunkCache ?? []), ...records];
  rebuildIdf();
  return doc;
}

/**
 * Retrieves the most semantically relevant document snippets for a query,
 * formatted for injection into the LLM context window.
 */
export async function retrieveContext(query: string): Promise<string> {
  await ensureLoaded();
  if (!chunkCache?.length) return '';

  const qVec = buildEmbedding(tokenize(query));
  const scored = chunkCache
    .map((c) => ({ chunk: c, score: cosine(qVec, c.vector) }))
    .filter((x) => x.score > 0.05)
    .sort((a, b) => b.score - a.score)
    .slice(0, TOP_K);

  if (!scored.length) return '';
  return scored
    .map((x, i) => `[Source ${i + 1}: ${x.chunk.docName}]\n${x.chunk.text.slice(0, 700)}`)
    .join('\n\n');
}

/** Wipes all persisted RAG memory (documents + embeddings). */
export async function clearMemory(): Promise<void> {
  await Promise.all([
    txAll('chunks', 'readwrite', (s) => s.clear()),
    txAll('docs', 'readwrite', (s) => s.clear()),
  ]);
  chunkCache = [];
  idfMap = null;
}
