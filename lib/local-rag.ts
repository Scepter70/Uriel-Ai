async function extractPdfText(file: File): Promise<string> {
  const pdfjs = await import('pdfjs-dist');

  // Strategy 1: bundled worker (works on Vercel/Render/local dev)
  try {
    const worker = new Worker(
      new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url),
      { type: 'module' }
    );
    pdfjs.GlobalWorkerOptions.workerPort = worker;
  } catch {
    // Strategy 2: CDN fallback (works on GitHub Pages, same-origin CORS enabled)
    pdfjs.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`;
  }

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
