import { AGENT_PROMPTS, SYNTHESIS_PROMPT, makeEvent } from './agent-prompts';
import { cloudComplete, getStoredKeys, isServerMode, streamCloudChat } from './cloud-llm-engine';
import type { AgentEvent, ChatMessage, SendOptions } from './types';

interface SearchResult {
  title: string;
  url: string;
  content: string;
}

async function tavilyDirect(query: string): Promise<SearchResult[]> {
  const key = getStoredKeys().tavily?.trim();
  if (!key) throw new Error('No Tavily key configured (Settings -> Tavily API Key).');
  const res = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({ query, search_depth: 'advanced', max_results: 5, include_answer: true }),
  });
  if (!res.ok) throw new Error(`Tavily error ${res.status}`);
  const data = await res.json();
  const results: SearchResult[] = (data.results ?? []).map((r: { title?: string; url?: string; content?: string }) => ({
    title: r.title ?? 'Untitled',
    url: r.url ?? '',
    content: (r.content ?? '').slice(0, 1200),
  }));
  if (data.answer) results.unshift({ title: 'Tavily Direct Answer', url: '', content: data.answer });
  return results;
}

async function relayServerAgent(opts: SendOptions): Promise<void> {
  const res = await fetch('/api/agent', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: opts.prompt, history: opts.history }),
    signal: opts.signal,
  });
  if (!res.ok || !res.body) throw new Error(`Agent route failed (${res.status})`);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    if (opts.signal.aborted) { await reader.cancel(); return; }
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const evt = JSON.parse(trimmed) as { t: 'agent'; e: AgentEvent } | { t: 'token'; d: string } | { t: 'error'; m: string };
        if (evt.t === 'token') opts.onToken(evt.d);
        else if (evt.t === 'agent') opts.onAgentEvent(evt.e);
        else if (evt.t === 'error') throw new Error(evt.m);
      } catch (err) {
        if (err instanceof Error && err.message && !err.message.includes('JSON')) throw err;
      }
    }
  }
}

async function runClientAgent(opts: SendOptions): Promise<void> {
  const { prompt, history, signal, onToken, onAgentEvent } = opts;
  const priorContext = history.filter((m) => m.role !== 'system').slice(-6).map((m) => `${m.role}: ${m.content}`).join('\n');

  const step = async (agent: AgentEvent['agent'], system: string, user: string, thinking: string, maxTokens = 1024): Promise<string> => {
    const running = makeEvent(agent, 'thinking', thinking, 'running');
    onAgentEvent(running);
    const text = await cloudComplete([{ id: 'sys', role: 'system', content: system, createdAt: Date.now() }, { id: 'usr', role: 'user', content: user, createdAt: Date.now() }], signal);
    onAgentEvent({ ...running, content: text.trim() || 'No output.', status: 'completed', type: 'message' });
    return text;
  };

  const plan = await step('Planner', AGENT_PROMPTS.Planner, `Context:\n${priorContext}\n\nRequest: ${prompt}`, 'Decomposing the request into an execution plan…', 512);

  const searchRunning = makeEvent('Researcher', 'thinking', 'Gathering external evidence via web search…', 'running');
  onAgentEvent(searchRunning);
  let researchText = '';
  try {
    const query = await cloudComplete([{ id: 'sys', role: 'system', content: 'Output ONLY a single concise web-search query string for the task. No quotes, no explanation.', createdAt: Date.now() }, { id: 'usr', role: 'user', content: `Plan:\n${plan}\n\nRequest: ${prompt}`, createdAt: Date.now() }], signal);
    const q = query.trim().replace(/^["']|["']$/g, '').slice(0, 200) || prompt.slice(0, 120);
    const toolEvent = makeEvent('Researcher', 'tool', `Searching: ${q}`, 'running', { toolName: 'tavily_web_search', toolInput: q });
    onAgentEvent(toolEvent);
    const results = await tavilyDirect(q);
    onAgentEvent({ ...toolEvent, content: `Found ${results.length} sources`, status: 'completed' });
    const digest = results.map((r, i) => `[${i + 1}] ${r.title}\n${r.content}`).join('\n\n');
    researchText = await cloudComplete([{ id: 'sys', role: 'system', content: AGENT_PROMPTS.Researcher, createdAt: Date.now() }, { id: 'usr', role: 'user', content: `Search results:\n${digest}\n\nSynthesize a briefing for:\n${prompt}`, createdAt: Date.now() }], signal);
    onAgentEvent({ ...searchRunning, content: researchText.trim() || 'No external data retrieved.', status: 'completed', type: 'message' });
  } catch (err) {
    onAgentEvent({ ...searchRunning, content: `Search skipped: ${err instanceof Error ? err.message : 'error'}`, status: 'failed', type: 'message' });
  }

  const code = await step('Coder', AGENT_PROMPTS.Coder, `Plan:\n${plan}\n\nResearch:\n${researchText}\n\nRequest: ${prompt}`, 'Drafting the implementation / artifact…', 2048);
  const review = await step('Reviewer', AGENT_PROMPTS.Reviewer, `Plan:\n${plan}\n\nCode:\n${code}`, 'Auditing correctness, security and clarity…', 768);

  await streamCloudChat([{ id: 'sys', role: 'system', content: SYNTHESIS_PROMPT, createdAt: Date.now() }, { id: 'ctx', role: 'user', content: `Plan:\n${plan}\n\nResearch:\n${researchText}\n\nCode:\n${code}\n\nReview:\n${review}\n\nProduce the final answer.`, createdAt: Date.now() }], { onToken, signal });
  onAgentEvent(makeEvent('Planner', 'status', 'Workflow complete.', 'completed'));
}

export async function runAgentWorkflow(opts: SendOptions): Promise<void> {
  if (isServerMode()) await relayServerAgent(opts);
  else await runClientAgent(opts);
}
