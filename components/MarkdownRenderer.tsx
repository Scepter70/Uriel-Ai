'use client';

import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, Copy } from 'lucide-react';

/**
 * Dependency-free syntax highlighter.
 * Produces tokenized HTML for common languages without bundling a heavy
 * library such as highlight.js — ideal for a static GitHub Pages build.
 */
const KEYWORDS =
  /\b(const|let|var|function|return|if|else|for|while|class|extends|import|from|export|default|async|await|new|try|catch|finally|throw|typeof|instanceof|null|undefined|true|false|interface|type|enum|public|private|protected|static|def|self|print|lambda|elif|None|True|False|package|func|struct|map|range|go|switch|case)\b/g;

function highlight(code: string, lang: string): string {
  let html = code
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  // Comments
  html = html.replace(/(\/\/[^\n]*|#[^\n]*|\/\*[\s\S]*?\*\/)/g, '<span class="tok-comment">$1</span>');
  // Strings
  html = html.replace(/("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)/g, '<span class="tok-string">$1</span>');
  // Numbers
  html = html.replace(/\b(\d+(?:\.\d+)?)\b/g, '<span class="tok-number">$1</span>');
  // Keywords
  html = html.replace(KEYWORDS, '<span class="tok-keyword">$1</span>');
  // Function-like calls
  html = html.replace(/\b([A-Za-z_]\w*)(?=\()/g, '<span class="tok-func">$1</span>');
  // Types (Capitalized identifiers)
  html = html.replace(/\b([A-Z][A-Za-z0-9_]*)\b/g, '<span class="tok-type">$1</span>');

  void lang; // reserved for future language-specific rules
  return html;
}

function CodeBlock({ value, language }: { value: string; language: string }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="group relative">
      <div className="flex items-center justify-between rounded-t-lg border border-b-0 border-[var(--border-subtle)] bg-[var(--bg-tertiary)] px-3 py-1.5">
        <span className="text-xs font-mono text-[var(--text-muted)]">
          {language || 'text'}
        </span>
        <button
          onClick={copy}
          className="flex items-center gap-1 text-xs text-[var(--text-secondary)] transition-colors hover:text-white"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-[var(--accent-emerald)]" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="!mt-0 rounded-b-lg">
        <code dangerouslySetInnerHTML={{ __html: highlight(value, language) }} />
      </pre>
    </div>
  );
}

/**
 * MarkdownRenderer — renders assistant responses as rich Markdown with GFM
 * (tables, task lists) and highlighted, copyable code blocks.
 */
export default function MarkdownRenderer({ content }: { content: string }) {
  return (
    <div className="markdown-body">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          code({ className, children, ...props }) {
            const match = /language-(\w+)/.exec(className || '');
            const text = String(children).replace(/\n$/, '');
            const isInline = !match && !text.includes('\n');
            if (isInline) {
              return (
                <code className={className} {...props}>
                  {children}
                </code>
              );
            }
            return <CodeBlock value={text} language={match?.[1] ?? ''} />;
          },
          pre({ children }) {
            return <>{children}</>;
          },
          a({ href, children }) {
            return (
              <a href={href} target="_blank" rel="noopener noreferrer">
                {children}
              </a>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
