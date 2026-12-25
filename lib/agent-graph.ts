import { AGENT_PROMPTS, SYNTHESIS_PROMPT, makeEvent } from './agent-prompts';
import { cloudComplete, getStoredKeys, isServerMode, streamCloudChat } from './cloud-llm-engine';
import type { AgentEvent, AgentRole, ChatMessage } from './types';

interface AgentWorkflowOptions {
  prompt: string;
  history: ChatMessage[];
  mode: 'browser' | 'cloud';
  signal: AbortSignal;
  onToken: (token: string) => void;
  onAgentEvent: (event: AgentEvent) => void;
}

/**
 * runAgentWorkflow orchestrates a multi-agent pipeline:
 *   Planner -> Researcher -> Coder -> Reviewer -> Synthesis
 *
 * It is intentionally crash-proof: any failure inside the pipeline is caught
 * and the workflow falls back to a normal streamed answer, so toggling Agents
 * ON can never produce a blank/black "client-side exception" screen.
 */
export async function runAgentWorkflow(opts: AgentWorkflowOptions): Promise<void> {
  const { prompt, history, mode, signal, onToken, onAgentEvent } = opts;

  // One runAgent step. `agent` is typed loosely so it always satisfies makeEvent.
  const runAgent = async (
    agent: AgentRole,
    system: string,
    user: string,
    thinking: string
  ): Promise<string> => {
    const running = makeEvent(agent, 'thinking', thinking, 'running');
    onAgentEvent(running);
    const text = await cloudComplete(
      [
        { id: 'sys', role: 'system', content: system, createdAt: Date.now() },
        { id: 'usr', role: 'user', content: user, createdAt: Date.now() },
      ],
      { signal }
    );
    onAgentEvent({
      ...running,
      content: (text || '').trim() || 'No output.',
      status: 'completed',
      type: 'message',
    });
    return text || '';
  };

  try {
    const plan = await runAgent(
      'Planner',
      AGENT_PROMPTS.Planner,
      prompt,
      'Decomposing the request into an execution plan...'
    );
    if (signal.aborted) return;

    const research = await runAgent(
      'Researcher',
      AGENT_PROMPTS.Researcher,
      `User request:\n${prompt}\n\nPlan:\n${plan}`,
      'Searching for relevant information...'
    );
    if (signal.aborted) return;

    const code = await runAgent(
      'Coder',
      AGENT_PROMPTS.Coder,
      `Plan:\n${plan}\n\nResearch:\n${research}`,
      'Drafting the solution...'
    );
    if (signal.aborted) return;

    const review = await runAgent(
      'Reviewer',
      AGENT_PROMPTS.Reviewer,
      `Draft:\n${code}`,
      'Reviewing for correctness and clarity...'
    );
    if (signal.aborted) return;

    const synthesisPrompt = SYNTHESIS_PROMPT
      .replace('{{prompt}}', prompt)
      .replace('{{plan}}', plan)
      .replace('{{research}}', research)
      .replace('{{code}}', code)
      .replace('{{review}}', review);

    const synthesisMessages: ChatMessage[] = [
      { id: 'synth-sys', role: 'system', content: synthesisPrompt, createdAt: Date.now() },
    ];

    if (mode === 'cloud') {
      await streamCloudChat(synthesisMessages, { onToken, signal });
    } else {
      onAgentEvent(
        makeEvent('Synthesizer' as AgentRole, 'message', 'Synthesis complete (browser mode).', 'completed')
      );
    }
  } catch (err) {
    if (signal.aborted) return;
    const msg = err instanceof Error ? err.message : 'Unknown agent error';

    // Surface the failure as an event (never a thrown exception).
    onAgentEvent(
      makeEvent('Orchestrator' as AgentRole, 'error', msg, 'failed')
    );

    // Crash-proof fallback: try to still give the user a normal answer.
    try {
      await streamCloudChat(history, { onToken, signal });
    } catch {
      onToken(`\n\n⚠️ Agent workflow failed (${msg}). Switch to Cloud mode and add a Groq/Gemini key in Settings.`);
    }
  }
}
