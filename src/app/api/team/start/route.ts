/**
 * POST /api/team/start
 *
 * Starts the single cancellation team server-side and streams task/log
 * updates to the client via Server-Sent Events.
 *
 * The team has three tasks:
 *  1. Eligibility Evaluator   (ExternalCodingAgent + Claude Code)
 *  2. Customer Notification   (ReactChampionAgent + Anthropic) — HITL pause
 *  3. Resolution Agent        (ReactChampionAgent + Anthropic)
 *
 * The SSE stream stays open while the team is running. When task 2 finishes
 * and goes to AWAITING_VALIDATION the client receives an AWAITING_VALIDATION
 * event. POST /api/team/validate then resumes the run.
 */
import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import {
  buildDeterministicCustomerReviewCard,
  buildDeterministicResolution,
  createCancellationTeam,
} from '@/lib/team/cancellation-team';
import {
  getTeam,
  markAutoValidationHandled,
  registerTeam,
  removeTeam,
  setPendingTask,
  shouldAutoValidateNextAwaiting,
} from '@/lib/active-teams';
import { sseMessage, humaniseError } from '@/lib/sse-helpers';
import type { FlightInputs, SSEEvent } from '@/types';
import type { Team } from 'kaibanjs';

/** After `team.start()` resolves on BLOCKED (HITL), the workflow is not done yet. */
function isServerWorkflowDone(team: Team): boolean {
  const s = team.useStore().getState() as {
    teamWorkflowStatus?: string;
    tasks?: { status?: string }[];
  };
  const st = s.teamWorkflowStatus;
  if (st === 'FINISHED' || st === 'ERRORED') return true;
  if (st === 'BLOCKED') {
    const awaiting = s.tasks?.some((t) => t.status === 'AWAITING_VALIDATION');
    return !awaiting;
  }
  return false;
}

function waitUntilServerWorkflowDone(team: Team): Promise<void> {
  if (isServerWorkflowDone(team)) return Promise.resolve();
  return new Promise((resolve) => {
    const unsub = team.useStore().subscribe(() => {
      if (isServerWorkflowDone(team)) {
        unsub();
        resolve();
      }
    });
  });
}

function parseFinalAnswerJson(value: string): string | undefined {
  try {
    const parsed = JSON.parse(value) as { finalAnswer?: unknown };
    if (typeof parsed.finalAnswer === 'string') return parsed.finalAnswer;
    if (typeof (parsed as { result?: unknown }).result === 'string') {
      return parseFinalAnswerJson((parsed as { result: string }).result);
    }
  } catch {
    /* not JSON */
  }
  return undefined;
}

function extractJsonObjectAt(value: string, start: number): string | undefined {
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < value.length; i += 1) {
    const char = value[i];

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (char === '\\') {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }

    if (char === '"') {
      inString = true;
    } else if (char === '{') {
      depth += 1;
    } else if (char === '}') {
      depth -= 1;
      if (depth === 0) return value.slice(start, i + 1);
    }
  }

  return undefined;
}

function extractFinalAnswerFromText(raw: string): string | undefined {
  const trimmed = raw.trim();
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const direct = parseFinalAnswerJson(unfenced) ?? parseFinalAnswerJson(trimmed);
  if (direct) return direct;

  const starts = [...raw.matchAll(/\{\s*"finalAnswer"\s*:/g)]
    .map((match) => match.index)
    .filter((index): index is number => typeof index === 'number');

  for (const start of starts) {
    const candidate = extractJsonObjectAt(raw, start);
    if (!candidate) continue;
    const finalAnswer = parseFinalAnswerJson(candidate);
    if (finalAnswer) return finalAnswer;
  }

  return undefined;
}

function normalizeTaskResult(result: unknown): string | undefined {
  if (result == null) return undefined;
  if (typeof result === 'object') {
    const finalAnswer = (result as { finalAnswer?: unknown }).finalAnswer;
    if (typeof finalAnswer === 'string') return finalAnswer;
    const nestedResult = (result as { result?: unknown }).result;
    if (typeof nestedResult === 'string') {
      return extractFinalAnswerFromText(nestedResult) ?? nestedResult;
    }
    return JSON.stringify(result);
  }

  const raw = String(result);
  return extractFinalAnswerFromText(raw) ?? raw;
}

function replaceTaskResult(team: Team, taskId: string, result: string) {
  type MutableTeamStore = {
    setState: (
      updater: (state: { tasks?: Array<Record<string, unknown>> }) => {
        tasks?: Array<Record<string, unknown>>;
      }
    ) => void;
  };
  const store = team.useStore() as unknown as MutableTeamStore;
  store.setState((state) => ({
    tasks: state.tasks?.map((task) =>
      task.id === taskId ? { ...task, result } : task
    ),
  }));
}

function normalizeStreamingTaskResult(
  inputs: FlightInputs,
  sessionId: string,
  agentId: string,
  result: unknown
): string | undefined {
  const normalized = normalizeTaskResult(result);

  if (agentId === 'customer-notification-agent') {
    return buildDeterministicCustomerReviewCard(inputs, normalized);
  }

  if (agentId === 'resolution-agent') {
    const decision = getTeam(sessionId)?.customerDecision ?? 'ACCEPT';
    return buildDeterministicResolution(inputs, decision);
  }

  return normalized;
}

export const runtime = 'nodejs';
export const maxDuration = 700;

export async function POST(req: NextRequest) {
  let inputs: FlightInputs;
  try {
    inputs = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const sessionId = randomUUID();
  const team = createCancellationTeam(inputs);
  registerTeam(sessionId, team);
  let clientAborted = false;
  const abortHandler = () => {
    clientAborted = true;
    void Promise.resolve(team.stop()).catch(() => {
      /* workflow may already be blocked, stopped, or finished */
    });
  };
  req.signal.addEventListener('abort', abortHandler, { once: true });

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const enqueue = (event: SSEEvent) => {
        try {
          controller.enqueue(encoder.encode(sseMessage(event)));
        } catch {
          // stream already closed
        }
      };

      // Send session ID so client can call /api/team/validate later
      enqueue({ type: 'SESSION_ID', sessionId });

      // Helper to derive a stable agentId from a KaibanJS task snapshot
      type KaibanTask = {
        id?: string;
        title?: string;
        status?: string;
        result?: unknown;
        agent?: { name?: string };
      };

      let lastLogCount = 0;
      const lastTaskStatuses: Record<string, string> = {};

      // Subscribe to store changes BEFORE starting the team
      const unsubscribe = team.useStore().subscribe(
        (state: {
          teamWorkflowStatus?: string;
          workflowLogs?: unknown[];
          tasks?: KaibanTask[];
        }) => {
          // ── New logs ────────────────────────────────────────────────────────
          if (Array.isArray(state.workflowLogs)) {
            const newEntries = state.workflowLogs.slice(lastLogCount);
            lastLogCount = state.workflowLogs.length;
            for (const entry of newEntries) {
              const msg =
                typeof entry === 'string'
                  ? entry
                  : (entry as { message?: string }).message ||
                    JSON.stringify(entry);
              if (msg) enqueue({ type: 'LOG', log: msg });
            }
          }

          // ── Task status transitions ─────────────────────────────────────────
          if (Array.isArray(state.tasks)) {
            for (const task of state.tasks) {
              const taskKey = task.id || task.title || 'unknown';
              const status = task.status || 'PENDING';
              if (lastTaskStatuses[taskKey] === status) continue;
              lastTaskStatuses[taskKey] = status;

              const agentName = task.agent?.name || 'Unknown Agent';
              const agentId = agentName.toLowerCase().replace(/\s+/g, '-');

              switch (status) {
                case 'DOING':
                case 'IN_PROGRESS':
                  enqueue({
                    type: 'AGENT_UPDATE',
                    agentId,
                    status: 'WORKING',
                    log: `${agentName}: started`,
                  });
                  break;

                case 'DONE':
                case 'VALIDATED': {
                  const taskResult = normalizeStreamingTaskResult(
                    inputs,
                    sessionId,
                    agentId,
                    task.result
                  );
                  if (taskResult && task.result !== taskResult) {
                    replaceTaskResult(team, taskKey, taskResult);
                  }
                  enqueue({
                    type: 'AGENT_UPDATE',
                    agentId,
                    status: 'DONE',
                    taskResult,
                    log: `${agentName}: completed`,
                  });
                  break;
                }

                case 'AWAITING_VALIDATION': {
                  // Store the pending task ID so validate route can use it
                  const pendingId = task.id || task.title || taskKey;
                  setPendingTask(sessionId, pendingId);
                  const autoValidate = shouldAutoValidateNextAwaiting(sessionId);
                  const taskResult = buildDeterministicCustomerReviewCard(
                    inputs,
                    normalizeTaskResult(task.result)
                  );
                  replaceTaskResult(team, pendingId, taskResult);
                  if (autoValidate) {
                    markAutoValidationHandled(sessionId);
                    enqueue({
                      type: 'LOG',
                      log: 'Customer denied the review card. The revised denial acknowledgement was recorded and the workflow will continue to escalation.',
                    });
                    setTimeout(() => {
                      void Promise.resolve(team.validateTask(pendingId)).catch(
                        (err) =>
                          enqueue({
                            type: 'ERROR',
                            message: humaniseError(err),
                          })
                      );
                    }, 75);
                    break;
                  }
                  enqueue({
                    type: 'AWAITING_VALIDATION',
                    agentId,
                    notification: taskResult,
                  });
                  break;
                }

                case 'ERROR':
                case 'ERRORED':
                case 'FAILED':
                  enqueue({
                    type: 'AGENT_UPDATE',
                    agentId,
                    status: 'ERROR',
                    log: `${agentName}: error`,
                  });
                  enqueue({
                    type: 'ERROR',
                    message: extractError(task),
                  });
                  break;

                case 'BLOCKED': {
                  const isHitl = state.tasks?.some(
                    (t) => t.status === 'AWAITING_VALIDATION'
                  );
                  if (!isHitl) {
                    enqueue({
                      type: 'AGENT_UPDATE',
                      agentId,
                      status: 'ERROR',
                      log: `${agentName}: blocked`,
                    });
                    enqueue({
                      type: 'ERROR',
                      message: extractError(task),
                    });
                  }
                  break;
                }
              }
            }
          }
        }
      );

      try {
        await team.start({ ...inputs });
        if (clientAborted) return;
        // `start()` can resolve while status is BLOCKED (HITL). Keep streaming
        // until FINISHED / ERRORED, or BLOCKED without a validation task.
        await waitUntilServerWorkflowDone(team);
        if (clientAborted) return;
        enqueue({ type: 'WORKFLOW_COMPLETE' });
      } catch (err) {
        if (!clientAborted) {
          enqueue({
            type: 'ERROR',
            message: humaniseError(err),
          });
        }
      } finally {
        unsubscribe();
        removeTeam(sessionId);
        req.signal.removeEventListener('abort', abortHandler);
        try {
          controller.close();
        } catch {
          /* stream already closed */
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Session-Id': sessionId,
    },
  });
}

function extractError(task: {
  title?: string;
  status?: string;
  result?: unknown;
}): string {
  if (task.result) {
    const raw = String(task.result);
    if (raw.includes('Not logged in'))
      return 'Claude Code is not logged in. Run `claude login` in your terminal.';
    if (raw.includes('CLI exited with code 1'))
      return 'Claude Code CLI exited unexpectedly. Ensure it is installed and authenticated.';
    return raw.slice(0, 400);
  }
  return `Task "${task.title}" failed (${task.status})`;
}
