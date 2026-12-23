import { createOpenAI } from '@ai-sdk/openai';
import { generateText, streamText, tool } from 'ai';
import { z } from 'zod';
import type { ChatMessage } from '@/lib/types';
import { AGENT_PROMPTS, SYNTHESIS_PROMPT, encodeLine, makeEvent } from '@/lib/agent-prompts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

interface SearchResult { title: string; url: string; content: string; }

async function tavilySearch(query: string): Promise<SearchResult[]> {
  const apiKey = process.env.TAVILY_API_KEY;
  if (!apiKey) throw new Error('TAVILY_API_KEY is not configured on the server.');
  const res = await fetch('https://api.tavily.com/search', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` }, body: JSON.stringify({ query, search_depth: 'advanced', max_results: 5, include_answer: true }) });
  if (!res.ok) throw new Error(`Tavily error ${res.status}`);
  const data = await res.json();
  const results: SearchResult[] = (data.results ?? []).map((r: { title?: string; url?: string; content?: string }) => ({ title: r.title ?? 'Untitled', url: r.url ?? '', content: (r.content ?? '').slice(0, 1200) }));
  if (data.answer) results.unshift({ title: 'Tavily Direct Answer', url: '', content: data.answer });
  return results;
}

function getProvider() {
  if (process.env.OPENROUTER_API_KEY) return { client: createOpenAI({ apiKey: process.env.OPENROUTER_API_KEY, baseURL: 'https://openrouter.ai/api/v1', headers: { 'HTTP-Referer': 'https://github.com/Scepter70/Uriel-Ai', 'X-Title': 'Uriel-AI Platform' } }), model: process.env.AGENT_MODEL ?? 'meta-llama/llama-3.1-8b-instruct' };
  if (process.env.GROQ_API_KEY) return { client: createOpenAI({ apiKey: process.env.GROQ_API_KEY, baseURL: 'https://api.groq.com/openai/v1' }), model: process.env.AGENT_MODEL ?? 'llama-3.1-70b-versatile' };
  throw new Error('No cloud provider configured for the agent engine.');
}

export async function POST(req: Request) {
  let body: { prompt?: string; history?: ChatMessage[] };
  try { body = await req.json(); } catch { return new Response('Invalid JSON body', { status: 400 }); }
  const prompt = (body.prompt ?? '').trim();
  const history = Array.isArray(body.history) ? body.history : [];
  if (!prompt) return new Response('No prompt provided', { status: 400 });

  let provider;
  try { provider = getProvider(); } catch (err) { return new Response(err instanceof Error ? err.message : 'Provider error', { status: 500 }); }
  const model = provider.client(provider.model);

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (line: string) => controller.enqueue(encoder.encode(line));
      try {
        const priorContext = history.filter((m) => m.role !== 'system').slice(-6).map((m) => `${m.role}: ${m.content}`).join('\n');

        emit(encodeLine({ t: 'agent', e: makeEvent('Planner', 'thinking', 'Decomposing the request into an execution plan…', 'running') }));
        const plan = await generateText({ model, system: AGENT_PROMPTS.Planner, prompt: `Conversation context:\n${priorContext}\n\nUser request: ${prompt}`, temperature: 0.3, maxTokens: 512 });
        emit(encodeLine({ t: 'agent', e: makeEvent('Planner', 'message', plan.text.trim(), 'completed') }));

        emit(encodeLine({ t: 'agent', e: makeEvent('Researcher', 'thinking', 'Gathering external evidence via web search…', 'running') }));
        const webSearchTool = tool({ description: 'Search the live web for current, factual information about a query.', parameters: z.object({ query: z.string().describe('A focused search query') }), execute: async ({ query }) => {
          emit(encodeLine({ t: 'agent', e: makeEvent('Researcher', 'tool', `Searching: ${query}`, 'running', { toolName: 'tavily_web_search', toolInput: query }) }));
          const results = await tavilySearch(query);
          emit(encodeLine({ t: 'agent', e: makeEvent('Researcher', 'tool', `Found ${results.length} sources`, 'completed', { toolName: 'tavily_web_search' }) }));
          return results;
        }});

        const research = await streamText({ model, system: AGENT_PROMPTS.Researcher, prompt: `Plan:\n${plan.text}\n\nOriginal request: ${prompt}`, tools: { webSearch: webSearchTool }, maxSteps: 3, temperature: 0.4, abortSignal: req.signal });
        let researchText = '';
        for await (const part of research.fullStream) { if (part.type === 'text-delta') researchText += part.textDelta; }
        emit(encodeLine({ t: 'agent', e: makeEvent('Researcher', 'message', researchText.trim() || 'No external data retrieved.', 'completed') }));

        emit(encodeLine({ t: 'agent', e: makeEvent('Coder', 'thinking', 'Drafting the implementation / artifact…', 'running') }));
        const code = await generateText({ model, system: AGENT_PROMPTS.Coder, prompt: `Plan:\n${plan.text}\n\nResearch briefing:\n${researchText}\n\nRequest: ${prompt}`, temperature: 0.5, maxTokens: 2048 });
        emit(encodeLine({ t: 'agent', e: makeEvent('Coder', 'message', code.text.trim(), 'completed') }));

        emit(encodeLine({ t: 'agent', e: makeEvent('Reviewer', 'thinking', 'Auditing correctness, security and clarity…', 'running') }));
        const review = await generateText({ model, system: AGENT_PROMPTS.Reviewer, prompt: `Plan:\n${plan.text}\n\nCode:\n${code.text}`, temperature: 0.3, maxTokens: 768 });
        emit(encodeLine({ t: 'agent', e: makeEvent('Reviewer', 'message', review.text.trim(), 'completed') }));

        const synthesis = streamText({ model, system: SYNTHESIS_PROMPT, prompt: `Plan:\n${plan.text}\n\nResearch:\n${researchText}\n\nCode:\n${code.text}\n\nReview:\n${review.text}\n\nProduce the final answer.`, temperature: 0.6, maxTokens: 2048, abortSignal: req.signal });
        for await (const part of synthesis.fullStream) { if (part.type === 'text-delta') emit(encodeLine({ t: 'token', d: part.textDelta })); }

        emit(encodeLine({ t: 'agent', e: makeEvent('Planner', 'status', 'Workflow complete.', 'completed') }));
        controller.close();
      } catch (err) {
        emit(encodeLine({ t: 'error', m: err instanceof Error ? err.message : 'Agent workflow failed' }));
        controller.close();
      }
    },
  });

  return new Response(stream, { headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-cache' } });
}
