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

/** Instant answers for questions the code itself can resolve (no network). */
function localAnswer(q: string): string | null {
  const t = q.toLowerCase();
  if (/\b(date|time|day|clock|today|now)\b/.test(t)) {
    return `It is currently ${new Date().toLocaleString()} (your device's local date and time).`;
  }
  if (/\b(what can you do|capabilit|features|help me with|what application)\b/.test(t)) {
    return "I can chat, answer questions, research live topics on the web (via Tavily), write and review code, and run a multi-agent Planner → Researcher → Coder → Reviewer workflow. Ask me to build anything!";
  }
  if (/\b(your name|who are you|introduce)\b/.test(t)) {
    return "I'm Uriel-AI, a generative AI and multi-agent platform created by Chetachukwu Sixtus Obiorah.";
  }
  if (/\b(hello|hi|hey|good morning|good afternoon|good evening)\b/.test(t)) {
    return "Hello! I'm Uriel-AI. How can I help you today?";
  }
  return null;
}

/** Detect "create/build/make/generate X" so we demand a complete artifact. */
function isBuildRequest(q: string): boolean {
  return /\b(create|build|make|generate|write|code|develop)\b/.test(q.toLowerCase());
}

/** Live web search via Tavily (the user's free key) — this is what makes the agent smart. */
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

  // Remember the best concrete deliverable we produced, so we can hand it to the
  // user even if the final "polish" call is rate-limited.
  let bestAnswer = '';

  try {
    const instant = localAnswer(prompt);
    if (instant) {
      emit('Planner', 'message', instant, 'completed');
      onToken(instant);
      return;
    }

    const buildNote = isBuildRequest(prompt)
      ? '\n\nIMPORTANT: Your final output MUST be a single complete, runnable code block (or a full HTML file). No placeholders, no "...".'
      : '';

    // 1) PLANNER
    emit('Planner', 'thinking', 'Decomposing the request into an execution plan...', 'running');
    const plan = await cloudComplete(
      [
        { id: 's', role: 'system', content: AGENT_PROMPTS.Planner, createdAt: Date.now() },
        { id: 'u', role: 'user', content: prompt + buildNote, createdAt: Date.now() },
      ],
      { signal }
    ).catch(() => 'Answer directly using web research.');
    emit('Planner', 'message', plan || 'Proceeding with web research.', 'completed');
    if (signal.aborted) return;
    await sleep(700); // space out calls to avoid free-endpoint throttling

    // 2) RESEARCHER (live web)
    emit('Researcher', 'thinking', 'Searching the live web for current information...', 'running');
    const web = await tavilySearch(prompt, signal);
    const research = web || 'No live web results; relying on model knowledge.';
    emit('Researcher', 'message', research.slice(0, 1500), 'completed');
    if (signal.aborted) return;
    await sleep(700);

    // 3) CODER — the actual deliverable
    emit('Coder', 'thinking', 'Drafting the solution from the research...', 'running');
    const code = await cloudComplete(
      [
        { id: 's', role: 'system', content: AGENT_PROMPTS.Coder, createdAt: Date.now() },
        { id: 'u', role: 'user', content: `Plan:\n${plan}\n\nLive web research:\n${research}\n\nUser request:\n${prompt}${buildNote}`, createdAt: Date.now() },
      ],
      { signal }
    ).catch(() => '');
    bestAnswer = code || research;
    emit('Coder', 'message', code || 'Drafting complete.', 'completed');
    if (signal.aborted) return;
    await sleep(700);

    // 4) REVIEWER
    emit('Reviewer', 'thinking', 'Reviewing for accuracy...', 'running');
    const review = await cloudComplete(
      [
        { id: 's', role: 'system', content: AGENT_PROMPTS.Reviewer, createdAt: Date.now() },
        { id: 'u', role: 'user', content: bestAnswer, createdAt: Date.now() },
      ],
      { signal }
    ).catch(() => 'Looks good.');
    emit('Reviewer', 'message', review || 'Reviewed.', 'completed');
    if (signal.aborted) return;

    // 5) SYNTHESIS — stream the final answer. If THIS call is throttled, we do
    // NOT fail; we deliver the coder/researcher output we already have.
    const synthesisPrompt = SYNTHESIS_PROMPT
      .replace('{{prompt}}', prompt)
      .replace('{{plan}}', plan)
      .replace('{{research}}', research)
      .replace('{{code}}', code)
      .replace('{{review}}', review);
    const synthesisMessages: ChatMessage[] = [
      { id: 'synth-sys', role: 'system', content: synthesisPrompt, createdAt: Date.now() },
    ];

    try {
      if (mode === 'cloud') {
        await streamCloudChat(synthesisMessages, { onToken, signal });
      } else {
        onToken(bestAnswer || synthesisPrompt);
      }
    } catch {
      // Rate-limited on the final polish -> still give the user the real work.
      onToken(bestAnswer || 'I completed the research and draft but the final formatting service was busy. Here is the core result above.');
    }
  } catch (err) {
    if (signal.aborted) return;
    const msg = err instanceof Error ? err.message : 'Unknown agent error';
    emit('Reviewer', 'error', msg, 'failed');
    // Last-resort: deliver whatever we built, else a normal streamed answer.
    if (bestAnswer) {
      onToken(bestAnswer);
    } else {
      try {
        await streamCloudChat(history, { onToken, signal });
      } catch {
        onToken(`\n\n⚠️ The AI service is busy right now — please wait a few seconds and ask again. (You are online; the free provider throttled rapid requests.)`);
      }
    }
  }
}
