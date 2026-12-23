# 🌐 Generative AI & Multi-Agent Platform

## 📜 Abstract & Project Overview
Welcome to the **Generative AI & Multi-Agent Platform**, a state-of-the-art, production-ready, browser-based artificial intelligence ecosystem. This repository provides a comprehensive, full-stack architecture designed to orchestrate heavy AI agent workflows seamlessly. It uniquely bridges the gap between localized, privacy-preserving browser inference and scalable, high-performance cloud computing. 

Designed with academic rigor and enterprise-grade engineering principles, this platform serves as an exceptional reference for university students, researchers, instructors, and senior software engineers exploring the frontiers of decentralized AI, Retrieval-Augmented Generation (RAG), and autonomous multi-agent systems.

## 🌟 Core Architectural Features
1. **Dual-Engine LLM Support**: 
   - **Browser Mode**: Leverages `@mlc-ai/web-llm` to execute lightweight, open-source Large Language Models directly within the user's web browser via WebGPU, ensuring absolute data privacy and zero-latency local inference.
   - **Heavy Cloud Mode**: Integrates the Vercel AI SDK with OpenRouter and Groq APIs, enabling the orchestration of massive, state-of-the-art models (e.g., Llama 3, Qwen, DeepSeek) for computationally intensive workloads.
2. **Advanced Multi-Agent System**: A sophisticated backend utilizing `LangGraph.js` to coordinate specialized agents (Researcher, Coder, Reviewer). These agents autonomously plan tasks, execute web searches via the Tavily API, and synthesize complex information.
3. **Client-Side RAG (Retrieval-Augmented Generation)**: A robust, browser-local memory system that parses uploaded PDFs and text files, generating local vector embeddings to provide agents with contextual, document-specific knowledge without transmitting sensitive data to external servers.
4. **Modern, Responsive UI**: A ChatGPT-inspired interface built with Next.js (App Router) and Tailwind CSS, featuring real-time streaming responses, Markdown/code syntax highlighting, and a live "Agent Workspace" panel that visualizes multi-agent cognitive processes and tool execution in real time.

---

## 🚀 Step-by-Step GitHub & Vercel Deployment Instructions

### Phase 1: Repository Initialization & GitHub Push
1. **Initialize the Repository**:
```bash
   mkdir generative-ai-multi-agent-platform
   cd generative-ai-multi-agent-platform
   git init
```
2. **Populate Files**: Copy all provided batch files into their respective directories as outlined in the repository tree.
3. **Install Dependencies**:
```bash
   npm install
```
4. **Configure Environment**: Duplicate `.env.example` to `.env.local` and populate it with your valid API keys (OpenRouter, Groq, Tavily).
5. **Commit and Push to GitHub**:
```bash
   git add .
   git commit -m "chore: initialize production-ready multi-agent AI platform"
   git branch -M main
   git remote add origin https://github.com/YOUR_USERNAME/generative-ai-multi-agent-platform.git
   git push -u origin main
```

### Phase 2: Vercel Deployment (Production)
1. Navigate to [Vercel Dashboard](https://vercel.com/dashboard) and log in.
2. Click **"Add New"** → **"Project"**.
3. Import the `generative-ai-multi-agent-platform` repository from your GitHub account.
4. In the **"Configure Project"** step, navigate to **Environment Variables** and add the following:
   - `OPENROUTER_API_KEY`
   - `GROQ_API_KEY`
   - `TAVILY_API_KEY`
5. Click **"Deploy"**. Vercel will automatically detect the Next.js framework, install dependencies, and build the optimized production bundle.
6. Upon successful deployment, Vercel will provide a live, publicly accessible URL (e.g., `https://generative-ai-multi-agent-platform.vercel.app`).

### Phase 3: Local Development (For Academic Research & Extension)
To run the platform locally for research, debugging, or feature extension:
```bash
npm run dev
```
Navigate to `http://localhost:3000` in a WebGPU-compatible browser (e.g., latest Chrome or Edge) to experience both local and cloud AI modalities.

---

## 📚 Academic & Research Citation
If this platform contributes to your academic research, coursework, or published literature, please consider referencing it as follows:

> *Chetachukwu.* (2026). *Generative AI & Multi-Agent Platform: A Dual-Engine, Browser-Based Architecture for Autonomous AI Workflows and Localized RAG*. GitHub Repository. https://github.com/YOUR_USERNAME/generative-ai-multi-agent-platform

---

## 📜 License
This project is licensed under the MIT License. See the `LICENSE` file for comprehensive details regarding usage, modification, and distribution rights.
