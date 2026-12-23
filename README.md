# 🌐 Uriel-AI — Generative AI & Multi-Agent Platform

> **Created by Chetachukwu Sixtus Obiorah**
> Personal Project · Open Source

## 📜 Abstract & Project Overview
**Uriel-AI** is a state-of-the-art, production-ready, browser-based artificial
intelligence ecosystem. It provides a comprehensive, full-stack architecture
designed to orchestrate heavy AI agent workflows seamlessly, uniquely bridging
the gap between localized, privacy-preserving browser inference and scalable,
high-performance cloud computing.

Designed with enterprise-grade engineering principles, this platform serves as
a powerful personal tool and reference implementation for exploring the
frontiers of decentralized AI, Retrieval-Augmented Generation (RAG), and
autonomous multi-agent systems.

🔗 **Live Demo:** https://scepter70.github.io/Uriel-Ai/

## 🌟 Core Architectural Features
1. **Dual-Engine LLM Support**
   - **Browser Mode:** `@mlc-ai/web-llm` executes open-source LLMs (Llama 3.2,
     Qwen 2.5, Phi-3.5) directly in the browser via WebGPU — zero API costs,
     complete data privacy.
   - **Heavy Cloud Mode:** Vercel AI SDK + OpenRouter/Groq for massive models
     (Llama 3.1, Qwen, DeepSeek) on demanding workloads.
2. **Advanced Multi-Agent System** — A Planner → Researcher → Coder → Reviewer
   pipeline with live web search (Tavily) and a real-time **Agent Workspace**
   telemetry panel visualizing every thought and tool call.
3. **Client-Side RAG** — PDF/TXT/MD documents are parsed, chunked, embedded,
   and retrieved entirely on-device via IndexedDB. No file ever leaves the browser.
4. **Persistent Chat History** — ChatGPT-style conversation sidebar saved in
   localStorage; multiple threads survive reloads, with create/select/delete.
5. **Modern Responsive UI** — Next.js (App Router) + Tailwind CSS, streaming
   responses, Markdown with syntax-highlighted, copyable code blocks.

## 🚀 Deployment Targets (One Codebase, Everywhere)

### GitHub Pages (Static, BYOK mode) — already deployed
1. Push to `main`.
2. Settings → Pages → Source: **GitHub Actions**.
3. The `.github/workflows/deploy.yml` builds a static export automatically.
4. Open the site → ⚙️ Settings → paste your OpenRouter/Groq/Tavily keys (stored
   only in your browser's localStorage).

### Vercel / Render (Server mode, secure keys)
1. Import the repo; set environment variables `OPENROUTER_API_KEY`,
   `GROQ_API_KEY`, `TAVILY_API_KEY` in the platform dashboard.
2. Deploy — the app automatically switches to secure `/api/chat` + `/api/agent`
   proxies; keys never reach the browser.

### Android / iPhone / Desktop (planned wrappers)
Because the entire platform is a responsive WebGPU web app, it wraps natively
with **Capacitor** (Android/iOS) or **Tauri** (desktop) without code changes.

## 🧪 Quick Verification Checklist
- [ ] Chat persists after page reload; sidebar lists previous conversations.
- [ ] "New Chat" starts a fresh thread; delete removes it.
- [ ] Cloud mode streams tokens; Agent mode fills the Agent Workspace.
- [ ] Uploading a PDF enables RAG answers citing that document.
- [ ] WebGPU mode runs Llama 3.2 1B fully offline after first download.

## 📜 License
MIT License — free for personal use, research, and commercial extension.
