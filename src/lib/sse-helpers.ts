import type { SSEEvent } from '@/types';

export function sseMessage(event: SSEEvent): string {
  return `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
}

// Statuses that mean the task is genuinely running
const WORKING_TASK_STATUSES = new Set([
  'DOING', 'IN_PROGRESS', 'running', 'RUNNING',
]);

// Statuses that mean the task finished successfully
const DONE_TASK_STATUSES = new Set([
  'DONE', 'done', 'completed', 'COMPLETED', 'VALIDATED',
]);

// AWAITING_VALIDATION means HITL pause — NOT an error
const HITL_TASK_STATUSES = new Set([
  'AWAITING_VALIDATION', 'awaiting_validation',
]);

// Only these are genuine errors (BLOCKED alone may just mean HITL)
const ERROR_TASK_STATUSES = new Set([
  'ERROR', 'error', 'failed', 'FAILED', 'ERRORED',
]);

type KaibanTask = {
  id?: string;
  title?: string;
  status?: string;
  agent?: { name?: string };
  result?: unknown;
};

/**
 * Subscribes to a KaibanJS team's Zustand store and streams task/log
 * changes via `enqueue`. Returns the unsubscribe callback.
 */
export function subscribeToTeamStore(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  useTeamStore: any,
  enqueue: (event: SSEEvent) => void
): () => void {
  let lastLogCount = 0;
  const lastTaskStatuses: Record<string, string> = {};

  return useTeamStore.subscribe(
    (state: {
      teamWorkflowStatus?: string;
      workflowLogs?: unknown[];
      tasks?: KaibanTask[];
    }) => {
      // Stream new logs (only new ones)
      if (Array.isArray(state.workflowLogs)) {
        const newLogs = state.workflowLogs.slice(lastLogCount);
        lastLogCount = state.workflowLogs.length;
        for (const entry of newLogs) {
          const msg =
            typeof entry === 'string'
              ? entry
              : (entry as { message?: string }).message ||
                JSON.stringify(entry);
          if (msg) enqueue({ type: 'LOG', log: msg });
        }
      }

      // Stream task status transitions
      if (Array.isArray(state.tasks)) {
        for (const task of state.tasks) {
          const taskId = task.id || task.title || 'unknown';
          const status = task.status || 'PENDING';
          if (lastTaskStatuses[taskId] === status) continue;
          lastTaskStatuses[taskId] = status;

          const agentName = task.agent?.name || 'Unknown Agent';
          const agentId = agentName.toLowerCase().replace(/\s+/g, '-');

          if (WORKING_TASK_STATUSES.has(status)) {
            enqueue({
              type: 'AGENT_UPDATE',
              agentId,
              status: 'WORKING',
              log: `${agentName} started: ${task.title}`,
            });
          } else if (DONE_TASK_STATUSES.has(status)) {
            enqueue({
              type: 'AGENT_UPDATE',
              agentId,
              status: 'DONE',
              taskResult: task.result != null ? String(task.result) : undefined,
              log: `${agentName} completed: ${task.title}`,
            });
          } else if (HITL_TASK_STATUSES.has(status)) {
            // Human-in-the-loop pause — surface the agent's output so far
            enqueue({
              type: 'AGENT_UPDATE',
              agentId,
              status: 'DONE', // show as done, workflow-level shows HITL
              taskResult: task.result != null ? String(task.result) : undefined,
              log: `${agentName} is awaiting customer decision`,
            });
            enqueue({
              type: 'AWAITING_VALIDATION',
              agentId,
              notification: task.result != null ? String(task.result) : undefined,
            });
          } else if (ERROR_TASK_STATUSES.has(status)) {
            enqueue({
              type: 'AGENT_UPDATE',
              agentId,
              status: 'ERROR',
              log: `${agentName} encountered an error on: ${task.title}`,
            });
            enqueue({
              type: 'ERROR',
              message: extractTaskError(task),
            });
          } else if (status === 'BLOCKED') {
            // BLOCKED can be either an error OR a HITL pause.
            // Check if any task is AWAITING_VALIDATION.
            const isHitl = state.tasks?.some(
              (t) => t.status === 'AWAITING_VALIDATION'
            );
            if (!isHitl) {
              // Genuine workflow error
              enqueue({
                type: 'AGENT_UPDATE',
                agentId,
                status: 'ERROR',
                log: `${agentName} was blocked on: ${task.title}`,
              });
              enqueue({
                type: 'ERROR',
                message: extractTaskError(task),
              });
            }
          }
        }
      }
    }
  );
}

function extractTaskError(task: KaibanTask): string {
  if (task.result != null) {
    const raw = String(task.result);
    if (raw.includes('Not logged in'))
      return 'Claude Code is not logged in. Run `claude login` in your terminal and retry.';
    if (raw.includes('CLI exited with code 1'))
      return 'Claude Code CLI exited unexpectedly. Ensure `claude` is installed and authenticated.';
    return raw.slice(0, 300);
  }
  return `Task "${task.title}" failed (status: ${task.status})`;
}

export function humaniseError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  if (raw.includes('Not logged in') || raw.includes('/login'))
    return 'Claude Code is not logged in. Run `claude login` in your terminal, then retry.';
  if (raw.includes('CLI exited with code 1'))
    return 'Claude Code CLI exited unexpectedly. Check that `claude` is installed and authenticated.';
  if (raw.includes('ENOENT') || raw.includes('not found'))
    return 'Claude Code CLI not found. Install it and ensure it is on your PATH.';
  return raw.slice(0, 400);
}
