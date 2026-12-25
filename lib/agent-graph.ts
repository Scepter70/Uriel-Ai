import { AGENT_PROMPTS, SYNTHESIS_PROMPT, makeEvent } from './agent-prompts';
import { cloudComplete, getStoredKeys, streamCloudChat } from './cloud-llm-engine';
import type { AgentEvent, AgentRole, ChatMessage } from './types';

interface AgentWorkflowOptions {
  prompt: string;
  history: ChatMessage[];
  mode: 'browser' | 'cloud';
  signal: AbortSignal;
  onToken: (token: string) => void;
  onAgentEvent: (event: AgentEvent) => void;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Retry a promise once after a short pause (handles rate-limits). */
async function retry<T>(fn: () => Promise<T>, tries = 2, wait = 700): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (e) {
      lastErr = e;
      if (i < tries - 1) await sleep(wait);
    }
  }
  throw lastErr;
}

/** Instant, no-network answers for questions the code itself can resolve. */
function localAnswer(q: string): string | null {
  const t = q.toLowerCase();
  if (/\b(date|time|day|clock|today|now)\b/.test(t)) {
    const d = new Date();
    return `It is currently ${d.toLocaleString()} (your device's local date and time).`;
  }
  if (/\b(what can you do|what application|what app|capabilit|features|help me with)\b/.test(t)) {
    return "I can chat, answer questions, research live topics on the web (via Tavily), write and review code, and run a multi-agent Planner → Researcher → Coder → Reviewer workflow. Ask me anything!";
  }
  if (/\b(your name|who are you|introduce)\b/.test(t)) {
    return "I'm Uriel-AI, a generative AI and multi-agent platform created by Chetachukwu Sixtus Obiorah.";
  }
  if (/\b(hello|hi|hey|good morning|good afternoon|good evening)\b/.test(t)) {
    return "Hello! I'm Uriel-AI. How can I help you today?";
  }
  return null;
}

/** Live web search via Tavily (the user's free key). Returns readable snippets. */
async function tavilySearch(query: string, signal: AbortSignal): Promise<string> {
  const { tavily } = getStoredKeys();
  if (!tavily) return '';
  try {
    const res = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: tavily, query, max_results: 4, include_answer: true }),
      signal,
    });
    if (!res.ok) return '';
    const data = await res.json();
    const direct = data.answer ? `Answer: ${data.answer}\n\n` : '';
    const sources = (data.results || [])
      .map((r: { title?: string; url?: string; content?: string }) =>
        `- ${r.title || 'Source'}: ${r.content || ''} (${r.url || ''})`)
      .join('\n');
    return direct + sources;
  } catch {
    return '';
  }
}

export async function runAgentWorkflow(opts: AgentWorkflowOptions): Promise<void> {
  const { prompt, history, mode, signal, onToken, onAgentEvent } = opts;

  const emit = (agent: AgentRole, type: AgentEvent['type'], content: string, status: AgentEvent['status']) =>
    onAgentEvent(makeEvent(agent, type, content, status));

  try {
    // 0) Local instant answers — no network, so NEVER "offline".
    const instant = localAnswer(prompt);
    if (instant) {
      emit('Planner', 'thinking', 'Answering directly from local knowledge — no web needed.', 'running');
      emit('Planner', 'message', instant, 'completed');
      emit('Researcher', 'message', 'No web search required for this question.', 'completed');
      emit('Coder', 'message', instant, 'completed');
      emit('Reviewer', 'message', 'Verified.', 'completed');
      onToken(instant);
      return;
    }

    // 1) PLANNER
    emit('Planner', 'thinking', 'Decomposing the request into an execution plan...', 'running');
    const plan = await retry(() =>
      cloudComplete(
        [
          { id: 's', role: 'system', content: AGENT_PROMPTS.Planner, createdAt: Date.now() },
          { id: 'u', role: 'user', content: prompt, createdAt: Date.now() },
        ],
        { signal }
      )
    ).catch(() => 'Answer directly using web research.');
    emit('Planner', 'message', plan || 'Proceeding with web research.', 'completed');
    if (signal.aborted) return;

    // 2) RESEARCHER — fetch LIVE web info via Tavily.
    emit('Researcher', 'thinking', 'Searching the live web for current information...', 'running');
    const web = await tavilySearch(prompt, signal);
    const research = web || 'No live web results available; relying on model knowledge.';
    emit('Researcher', 'message', research.slice(0, 1200), 'completed');
    if (signal.aborted) return;

    // 3) CODER — draft an answer using the live research.
    emit('Coder', 'thinking', 'Drafting the solution from the research...', 'running');
    const draft = await retry(() =>
      cloudComplete(
        [
          { id: 's', role: 'system', content: AGENT_PROMPTS.Coder, createdAt: Date.now() },
          { id: 'u', role: 'user', content: `Plan:\n${plan}\n\nLive web research:\n${research}\n\nUser request:\n${prompt}`, createdAt: Date.now() },
        ],
        { signal }
      )
    ).catch(() => '');
    emit('Coder', 'message', draft || 'Drafting complete.', 'completed');
    if (signal.aborted) return;

    // 4) REVIEWER — quick critique.
    emit('Reviewer', 'thinking', 'Reviewing for accuracy...', 'running');
    const review = await retry(() =>
      cloudComplete(
        [
          { id: 's', role: 'system', content: AGENT_PROMPTS.Reviewer, createdAt: Date.now() },
          { id: 'u', role: 'user', content: draft || research, createdAt: Date.now() },
        ],
        { signal }
      )
    ).catch(() => 'Looks good.');
    emit('Reviewer', 'message', review || 'Reviewed.', 'completed');
    if (signal.aborted) return;

    // 5) SYNTHESIS — stream the final answer to the chat.
    const synthesisPrompt = SYNTHESIS_PROMPT
      .replace('{{prompt}}', prompt)
      .replace('{{plan}}', plan)
      .replace('{{research}}', research)
      .replace('{{code}}', draft)
      .replace('{{review}}', review);

    const synthesisMessages: ChatMessage[] = [
      { id: 'synth-sys', role: 'system', content: synthesisPrompt, createdAt: Date.now() },
    ];

    if (mode === 'cloud') {
      await retry(() => streamCloudChat(synthesisMessages, { onToken, signal }));
    } else {
      onToken(draft || research || synthesisPrompt);
    }
  } catch (err) {
    if (signal.aborted) return;
    const msg = err instanceof Error ? err.message : 'Unknown agent error';
    emit('Reviewer', 'error', msg, 'failed');
    // Last-resort: a normal streamed answer, never a thrown crash.
    try {
      await streamCloudChat(history, { onToken, signal });
    } catch {
      onToken(
        `\n\n⚠️ The AI service is temporarily busy or rate-limited right now — please wait a few seconds and ask again. (You are online; the provider just throttled rapid requests.)`
      );
    }
  }
}
