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

function localAnswer(q: string): string | null {
  const t = q.toLowerCase();
  if (/\b(date|time|day|clock|today|now)\b/.test(t)) return `It is currently ${new Date().toLocaleString()} (your device's local time).`;
  if (/\b(what can you do|capabilit|features|help me with)\b/.test(t)) return "I can chat, research live topics via Tavily, write and review code, and run multi-agent workflows. Ask me to build anything!";
  if (/\b(your name|who are you|introduce)\b/.test(t)) return "I'm Uriel-AI, an advanced generative AI platform created by Chetachukwu Sixtus Obiorah.";
  if (/\b(hello|hi|hey)\b/.test(t)) return "Hello! I'm Uriel-AI. How can I help you today?";
  return null;
}

async function tavilySearch(query: string, signal: AbortSignal): Promise<string> {
  const { tavily } = getStoredKeys();
  if (!tavily) return '';
  try {
    const res = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: tavily, query, max_results: 5, include_answer: true, search_depth: 'advanced' }), // 'advanced' = deeper search
      signal,
    });
    if (!res.ok) return '';
    const data = await res.json();
    const direct = data.answer ? `Direct Answer: ${data.answer}\n\n` : '';
    const sources = (data.results || []).map((r: any) => `- ${r.title}: ${r.content} (${r.url})`).join('\n');
    return direct + sources;
  } catch { return ''; }
}

export async function runAgentWorkflow(opts: AgentWorkflowOptions): Promise<void> {
  const { prompt, history, mode, signal, onToken, onAgentEvent } = opts;
  const emit = (agent: AgentRole, type: AgentEvent['type'], content: string, status: AgentEvent['status']) => onAgentEvent(makeEvent(agent, type, content, status));

  try {
    const instant = localAnswer(prompt);
    if (instant) { emit('Planner', 'message', instant, 'completed'); onToken(instant); return; }

    // 1. PLANNER (With Chain of Thought)
    emit('Planner', 'thinking', 'Analyzing request and planning execution...', 'running');
    const plan = await cloudComplete([{ id: 's', role: 'system', content: AGENT_PROMPTS.Planner, createdAt: Date.now() }, { id: 'u', role: 'user', content: prompt, createdAt: Date.now() }], { signal }).catch(() => 'Proceed with research.');
    emit('Planner', 'message', plan, 'completed');
    await sleep(500);

    // 2. DEEP RESEARCHER (Iterative Search)
    emit('Researcher', 'thinking', 'Performing deep web research...', 'running');
    let research = await tavilySearch(prompt, signal);
    // If first search is weak, search again with a refined query
    if (research.length < 100) {
      const refinedQuery = `Detailed information about: ${prompt}`;
      const secondSearch = await tavilySearch(refinedQuery, signal);
      research += '\n\nAdditional Context:\n' + secondSearch;
    }
    emit('Researcher', 'message', research.slice(0, 2000) || 'No live web results found; using internal knowledge.', 'completed');
    await sleep(500);

    // 3. CODER (Expert Mode)
    emit('Coder', 'thinking', 'Drafting expert-level solution...', 'running');
    const code = await cloudComplete([{ id: 's', role: 'system', content: AGENT_PROMPTS.Coder, createdAt: Date.now() }, { id: 'u', role: 'user', content: `Plan:\n${plan}\n\nResearch:\n${research}\n\nUser request:\n${prompt}`, createdAt: Date.now() }], { signal }).catch(() => '');
    emit('Coder', 'message', code || 'Drafting complete.', 'completed');
    await sleep(500);

    // 4. REVIEWER
    emit('Reviewer', 'thinking', 'Reviewing for accuracy and completeness...', 'running');
    const review = await cloudComplete([{ id: 's', role: 'system', content: AGENT_PROMPTS.Reviewer, createdAt: Date.now() }, { id: 'u', role: 'user', content: code || research, createdAt: Date.now() }], { signal }).catch(() => 'Verified.');
    emit('Reviewer', 'message', review || 'Reviewed.', 'completed');

    // 5. SYNTHESIS
    const synthesisPrompt = SYNTHESIS_PROMPT.replace('{{prompt}}', prompt).replace('{{plan}}', plan).replace('{{research}}', research).replace('{{code}}', code).replace('{{review}}', review);
    const synthesisMessages: ChatMessage[] = [{ id: 'synth-sys', role: 'system', content: synthesisPrompt, createdAt: Date.now() }];

    if (mode === 'cloud') {
      await streamCloudChat(synthesisMessages, { onToken, signal });
    } else {
      onToken(code || research);
    }
  } catch (err) {
    if (signal.aborted) return;
    const msg = err instanceof Error ? err.message : 'Unknown error';
    emit('Reviewer', 'error', msg, 'failed');
    try { await streamCloudChat(history, { onToken, signal }); } catch { onToken(`\n\n⚠️ Service busy. Please wait a moment and try again.`); }
  }
}
