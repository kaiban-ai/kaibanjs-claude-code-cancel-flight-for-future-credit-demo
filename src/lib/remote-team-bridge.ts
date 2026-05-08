'use client';

/**
 * RemoteTeamBridge — a minimal Team-shaped facade for KaibanBoard.
 *
 * KaibanBoard (see kaiban-board `store.jsx` → `setTeamAction`) expects
 * `teams[0].store` to be a Zustand store with the same surface the real
 * KaibanJS Team store exposes: tasks, agents, workflowLogs,
 * teamWorkflowStatus, startWorkflow, validateTask, provideFeedback, env,
 * inputs, setInputs, workflowResult, pause/resume/stop no-ops.
 *
 * Execution stays on the server (`/api/team/start` SSE + `/api/team/validate`).
 * This module only maintains client-side UI state and forwards actions.
 *
 * @see https://docs.kaibanjs.com/llms-full.txt — Teams, State, HITL
 */

import { shallow } from 'zustand/shallow';
import { createWithEqualityFn } from 'zustand/traditional';
import type { FlightInputs, SSEEvent } from '@/types';

/**
 * KaibanBoard Preview (`AgentCard`) expects each agent to expose
 * `agent.agentInstance.llmConfig.{provider,model}` (see kaiban-board source).
 * Values are display-only — real models run on the server.
 */
export type BoardAgent = {
  id: string;
  name: string;
  role: string;
  agentInstance: {
    name: string;
    llmConfig: { provider: string; model: string };
  };
};

/** Stable references — avoids `useSyncExternalStore` getSnapshot churn in KaibanBoard */
const AGENT_ELIGIBILITY: BoardAgent = {
  id: 'eligibility-evaluator',
  name: 'Eligibility Evaluator',
  role: 'Fare Rules & Cancellation Policy Specialist',
  agentInstance: {
    name: 'Eligibility Evaluator',
    llmConfig: { provider: 'anthropic', model: 'Claude Code (CLI)' },
  },
};

const AGENT_NOTIFICATION: BoardAgent = {
  id: 'customer-notification-agent',
  name: 'Customer Notification Agent',
  role: 'Customer Service Communication Specialist',
  agentInstance: {
    name: 'Customer Notification Agent',
    llmConfig: { provider: 'anthropic', model: 'claude-sonnet-4-6' },
  },
};

const AGENT_RESOLUTION: BoardAgent = {
  id: 'resolution-agent',
  name: 'Resolution Agent',
  role: 'Reservation Cancellation & Resolution Specialist',
  agentInstance: {
    name: 'Resolution Agent',
    llmConfig: { provider: 'anthropic', model: 'claude-sonnet-4-6' },
  },
};

const BOARD_AGENTS: BoardAgent[] = [
  AGENT_ELIGIBILITY,
  AGENT_NOTIFICATION,
  AGENT_RESOLUTION,
];

/** Maps SSE agentId (from server) → task id on the board */
const AGENT_ID_TO_TASK: Record<string, string> = {
  'eligibility-evaluator': 'eligibilityTask',
  'customer-notification-agent': 'notificationTask',
  'resolution-agent': 'resolutionTask',
};

function isAbortError(e: unknown): boolean {
  if (e == null || typeof e !== 'object') return false;
  const err = e as { name?: string; message?: string };
  if (err.name === 'AbortError' || err.name === 'DOMException') return true;
  const msg = err.message?.toLowerCase() ?? '';
  return msg.includes('abort') || msg.includes('unmount');
}

export type BoardTask = {
  id: string;
  title: string;
  description: string;
  status: string;
  agent: BoardAgent;
  result?: unknown;
  externalValidationRequired?: boolean;
};

export type WorkflowLogEntry =
  | string
  | {
      logType: string;
      taskStatus?: string;
      workflowStatus?: string;
      task?: { id?: string; title?: string };
      agentStatus?: string;
      agentName?: string;
      logDescription?: string;
      metadata?: Record<string, unknown>;
    };

export type BridgeStore = {
  name: string;
  agents: BoardAgent[];
  tasks: BoardTask[];
  workflowLogs: WorkflowLogEntry[];
  workflowResult: string | null;
  teamWorkflowStatus: string;
  inputs: Record<string, string>;
  env: Record<string, string>;
  sessionId: string | null;
  _abort: AbortController | null;

  setInputs: (next: Record<string, string>) => void;
  startWorkflow: () => Promise<void>;
  pauseWorkflow: () => void;
  resumeWorkflow: () => void;
  stopWorkflow: () => void;
  validateTask: (taskId: string) => Promise<void>;
  provideFeedback: (taskId: string, feedback: string) => Promise<void>;
};

function initialTasks(inputs: FlightInputs): BoardTask[] {
  return [
    {
      id: 'eligibilityTask',
      title: 'Evaluate Cancellation Eligibility',
      description: [
        `Use Claude Code CLI to evaluate ${inputs.flightNumber} (${inputs.airline}, ${inputs.fareType}) for cancellation credit.`,
        '',
        'What this agent does:',
        `- Researches official ${inputs.airline} policy sources with Bash/curl.`,
        '- Detects blocked, empty, or JavaScript-only airline pages.',
        '- Applies the curated demo fallback only when web evidence is unavailable.',
        '- Calculates cancellation fee, future credit amount, expiration, and key eligibility conditions.',
        '',
        'Demo signal: this is the ExternalCodingAgent doing policy research outside the browser UI.',
      ].join('\n'),
      status: 'TODO',
      agent: AGENT_ELIGIBILITY,
    },
    {
      id: 'notificationTask',
      title: 'Prepare Customer Notification',
      description: [
        `Convert the eligibility findings into a customer-facing review card for ${inputs.passengerName}.`,
        '',
        'What this agent does:',
        '- Uses the eligibility output plus authoritative reservation data.',
        '- Presents the credit amount, fee, expiration, and top conditions in plain language.',
        '- Explains exactly what Accept vs Deny means.',
        '- Pauses the workflow for Human-in-the-Loop approval.',
        '',
        'Demo signal: KaibanJS stops the automation at the customer decision point.',
      ].join('\n'),
      status: 'TODO',
      agent: AGENT_NOTIFICATION,
      externalValidationRequired: true,
    },
    {
      id: 'resolutionTask',
      title: 'Execute Cancellation or Escalate',
      description: [
        'Finalize the case after the HITL decision.',
        '',
        'What this agent does:',
        '- If accepted, simulates cancellation and future flight credit issuance.',
        '- If denied, keeps the booking active and prepares an escalation path.',
        '- Produces operational notes, customer confirmation, and next steps.',
        '',
        'Demo signal: the final task branches based on the human decision, not only prior LLM output.',
      ].join('\n'),
      status: 'TODO',
      agent: AGENT_RESOLUTION,
    },
  ];
}

function pushLog(
  set: (fn: (s: BridgeStore) => Partial<BridgeStore>) => void,
  entry: WorkflowLogEntry
) {
  set(s => ({ workflowLogs: [...s.workflowLogs, entry] }));
}

function agentLabelForTaskId(taskId: string): string {
  if (taskId === 'eligibilityTask') return 'Eligibility Evaluator';
  if (taskId === 'notificationTask') return 'Customer Notification Agent';
  if (taskId === 'resolutionTask') return 'Resolution Agent';
  return 'Agent';
}

function hasUnresolvedPlaceholders(value: string): boolean {
  return (
    /\[[^\]]+\]/.test(value) ||
    /\b(?:Passenger Name|Flight Number|Departure Date|Booking Reference)\b/i.test(value)
  );
}

function getReviewEstimate(inputs: FlightInputs) {
  if (inputs.airlineCode === 'AA' && inputs.fareType === 'Basic Economy') {
    const fee = Math.min(99, inputs.ticketPrice);
    return {
      eligible: 'Conditional',
      fee,
      creditAmount: Math.max(inputs.ticketPrice - fee, 0),
      creditName: 'American Airlines Trip Credit',
      expiration: '12 months from the original ticket purchase date',
      summary:
        'This Basic Economy ticket may be cancelled for Trip Credit only if the reservation qualifies under American Airlines Basic Economy rules.',
      conditions: [
        'AAdvantage number must be in the reservation before cancellation.',
        'Ticket must have been booked in the U.S. directly through American.',
        'Flight must be American-marketed and operated, starting in the 50 U.S. states.',
        'Cancellation must be completed on aa.com or the American app before the first flight departs.',
      ],
    };
  }

  if (inputs.airlineCode === 'DL') {
    return {
      eligible: 'Eligible',
      fee: 0,
      creditAmount: inputs.ticketPrice,
      creditName: 'Delta eCredit',
      expiration: '1 year from the original ticket purchase/issue date',
      summary:
        'Main Cabin and higher fares originating in the U.S. or Canada generally have no cancellation fee and receive a Delta eCredit.',
      conditions: [
        'Cancellation must be completed before the scheduled departure.',
        'Credit is issued as a Delta eCredit, not a cash refund.',
        'The eCredit remains subject to Delta fare rules and expiration policy.',
      ],
    };
  }

  if (inputs.airlineCode === 'UA') {
    return {
      eligible: 'Eligible',
      fee: 0,
      creditAmount: inputs.ticketPrice,
      creditName: 'United future flight credit',
      expiration: '12 months from the original booking/ticket issue date',
      summary:
        'Standard Economy and higher fares can generally be cancelled before departure for a United future flight credit.',
      conditions: [
        'Cancellation must be completed before the scheduled departure.',
        'Future flight credit is generally used by the original named traveler.',
        'Credit use remains subject to United fare rules and expiration policy.',
      ],
    };
  }

  return {
    eligible: 'Conditional',
    fee: 0,
    creditAmount: inputs.ticketPrice,
    creditName: 'future flight credit',
    expiration: 'per airline fare rules',
    summary:
      'This reservation may qualify for future flight credit subject to airline fare rules.',
    conditions: [
      'Cancellation must be completed before departure.',
      'Credit amount and expiration remain subject to the airline fare rules.',
    ],
  };
}

function buildCustomerReviewCard(inputs: FlightInputs, agentText?: unknown): string {
  if (
    typeof agentText === 'string' &&
    !hasUnresolvedPlaceholders(agentText) &&
    agentText.includes(inputs.bookingReference) &&
    agentText.includes(inputs.flightNumber)
  ) {
    return agentText;
  }

  const rawAgentText =
    typeof agentText === 'string' && !hasUnresolvedPlaceholders(agentText)
      ? agentText.trim()
      : '';
  const ticketPrice = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
  }).format(inputs.ticketPrice);
  const estimate = getReviewEstimate(inputs);
  const creditAmount = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
  }).format(estimate.creditAmount);
  const fee = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
  }).format(estimate.fee);

  return [
    '# Customer Cancellation Review',
    '',
    '## Reservation',
    `- Passenger: **${inputs.passengerName}**`,
    `- Flight: **${inputs.flightNumber}** (${inputs.airline})`,
    `- Route: **${inputs.origin} → ${inputs.destination}**`,
    `- Travel date: **${inputs.travelDate}**`,
    `- Booking reference: **${inputs.bookingReference}**`,
    `- Fare: **${inputs.fareType}**`,
    `- Ticket price: **${ticketPrice}**`,
    '',
    '## Cancellation Terms',
    `- Eligibility: **${estimate.eligible}**`,
    `- Cancellation fee: **${fee}**`,
    `- Future credit amount: **${creditAmount}**`,
    `- Credit type: **${estimate.creditName}**`,
    `- Credit expiration: **${estimate.expiration}**`,
    '',
    '## Why This Applies',
    estimate.summary,
    '',
    '## Conditions To Review',
    ...estimate.conditions.map((condition) => `- ${condition}`),
    '',
    '## Customer Decision Needed',
    `- **Accept** to cancel ${inputs.flightNumber}, apply the ${fee} fee, and issue a ${estimate.creditName} for ${creditAmount}.`,
    `- **Deny** to keep booking ${inputs.bookingReference} active and send the case to a specialist for alternatives.`,
    '',
    '## Customer Message',
    `${inputs.passengerName}, please review these terms before deciding. If you accept, the booking will be cancelled and the future credit above will be issued subject to the listed conditions. If you deny, no cancellation will be processed and your current flight remains active.`,
    rawAgentText ? '' : '',
    rawAgentText ? '## Agent Prepared Terms' : '',
    rawAgentText,
  ]
    .filter((line, index, lines) => {
      if (line !== '') return true;
      return lines[index - 1] !== '' && lines[index + 1] !== '';
    })
    .join('\n');
}

export function createRemoteCancellationTeamBridge(
  inputs: FlightInputs,
  options: { onError?: (msg: string) => void } = {}
) {
  const store = createWithEqualityFn<BridgeStore>()((set, get) => ({
    name: 'Flight Cancellation for Future Credit',
    agents: BOARD_AGENTS,
    tasks: initialTasks(inputs),
    workflowLogs: [],
    workflowResult: null,
    teamWorkflowStatus: 'IDLE',
    inputs: {
      airline: inputs.airline,
      flightNumber: inputs.flightNumber,
      fareType: inputs.fareType,
    },
    // Satisfy KaibanBoard `checkApiKeys` — execution uses server env / Claude Code
    env: {
      OPENAI_API_KEY: '__server_execution__',
      ANTHROPIC_API_KEY: '__server_execution__',
    },
    sessionId: null,
    _abort: null,

    setInputs: next => set({ inputs: next }),

    pauseWorkflow: () => {
      pushLog(set, {
        logType: 'WorkflowStatusUpdate',
        workflowStatus: 'BLOCKED',
        agentName: 'Workflow',
        logDescription: 'Paused (remote demo)',
      });
      set({ teamWorkflowStatus: 'PAUSED' });
    },
    resumeWorkflow: () => {
      pushLog(set, {
        logType: 'AgentStatusUpdate',
        agentStatus: 'OBSERVATION',
        agentName: 'Workflow',
        metadata: { output: { observation: 'Resumed (remote demo).' } },
      });
      set({ teamWorkflowStatus: 'RUNNING' });
    },
    stopWorkflow: () => {
      get()._abort?.abort();
      set({ teamWorkflowStatus: 'STOPPED' });
      pushLog(set, {
        logType: 'WorkflowStatusUpdate',
        workflowStatus: 'BLOCKED',
        agentName: 'Workflow',
        logDescription: 'Stop requested',
      });
    },

    startWorkflow: async () => {
      const { onError } = options;
      try {
        const current = get();
        if (
          current._abort ||
          current.teamWorkflowStatus === 'RUNNING' ||
          current.teamWorkflowStatus === 'BLOCKED'
        ) {
          return;
        }
        get()._abort?.abort();
        const abort = new AbortController();
        set({
          _abort: abort,
          sessionId: null,
          tasks: initialTasks(inputs),
          workflowLogs: [],
          workflowResult: null,
          teamWorkflowStatus: 'RUNNING',
        });

        let res: Response;
        try {
          res = await fetch('/api/team/start', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(inputs),
            signal: abort.signal,
          });
        } catch (e) {
          if (isAbortError(e)) return;
          onError?.('Could not reach the server.');
          set({ teamWorkflowStatus: 'ERRORED' });
          return;
        }

        if (!res.ok || !res.body) {
          onError?.(`Server error ${res.status}`);
          set({ teamWorkflowStatus: 'ERRORED' });
          return;
        }

        const sid = res.headers.get('X-Session-Id');
        if (sid) set({ sessionId: sid });

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buf = '';

        const applyEvent = (event: SSEEvent) => {
          switch (event.type) {
          case 'SESSION_ID':
            if (event.sessionId) set({ sessionId: event.sessionId });
            break;

          case 'LOG':
            if (event.log)
              pushLog(set, {
                logType: 'AgentStatusUpdate',
                agentStatus: 'OBSERVATION',
                agentName: 'Server',
                metadata: { output: { observation: event.log } },
              });
            break;

          case 'AGENT_UPDATE': {
            const aid = event.agentId || '';
            const taskId = AGENT_ID_TO_TASK[aid];
            if (!taskId) break;
            const st = event.status;
            if (st === 'WORKING') {
              set(s => ({
                teamWorkflowStatus: 'RUNNING',
                tasks: s.tasks.map(t =>
                  t.id === taskId
                    ? { ...t, status: 'DOING', result: undefined }
                    : t
                ),
              }));
              pushLog(set, {
                logType: 'TaskStatusUpdate',
                taskStatus: 'DOING',
                task: { id: taskId },
                agentName: agentLabelForTaskId(taskId),
              });
            } else if (st === 'DONE') {
              set(s => ({
                tasks: s.tasks.map(t =>
                  t.id === taskId
                    ? {
                        ...t,
                        status: 'DONE',
                        result: event.taskResult ?? t.result,
                      }
                    : t
                ),
              }));
              pushLog(set, {
                logType: 'TaskStatusUpdate',
                taskStatus: 'DONE',
                task: { id: taskId },
                agentName: agentLabelForTaskId(taskId),
              });
            } else if (st === 'ERROR') {
              set(s => ({
                tasks: s.tasks.map(t =>
                  t.id === taskId ? { ...t, status: 'BLOCKED' } : t
                ),
                teamWorkflowStatus: 'ERRORED',
              }));
            }
            break;
          }

          case 'AWAITING_VALIDATION': {
            const taskId =
              AGENT_ID_TO_TASK[event.agentId || ''] || 'notificationTask';
            const notification = buildCustomerReviewCard(
              inputs,
              event.notification
            );
            set(s => ({
              tasks: s.tasks.map(t =>
                t.id === taskId
                  ? {
                      ...t,
                      status: 'AWAITING_VALIDATION',
                      result: notification,
                    }
                  : t
              ),
              teamWorkflowStatus: 'BLOCKED',
            }));
            // KaibanBoard `isAwaitingValidation` expects this log pair (see kaiban-board helper.js)
            pushLog(set, {
              logType: 'TaskStatusUpdate',
              taskStatus: 'AWAITING_VALIDATION',
              task: { id: taskId, title: 'Prepare Customer Notification' },
              agentName: agentLabelForTaskId(taskId),
            });
            pushLog(set, {
              logType: 'WorkflowStatusUpdate',
              workflowStatus: 'BLOCKED',
              task: { id: taskId, title: 'Prepare Customer Notification' },
              agentName: 'Workflow',
              logDescription: 'Awaiting customer validation',
            });
            break;
          }

          case 'WORKFLOW_COMPLETE':
          case 'TEAM_COMPLETE':
            set(s => {
              const resolution = s.tasks.find(t => t.id === 'resolutionTask');
              const lastText =
                resolution?.result != null ? String(resolution.result) : null;
              return {
                teamWorkflowStatus: 'FINISHED',
                workflowResult: lastText,
              };
            });
            break;

          case 'ERROR':
            set({ teamWorkflowStatus: 'ERRORED' });
            onError?.(event.message ?? 'Workflow error');
            break;
          }
        };

        try {
          while (true) {
            let chunk: ReadableStreamReadResult<Uint8Array>;
            try {
              chunk = await reader.read();
            } catch (e) {
              if (isAbortError(e)) break;
              throw e;
            }
            if (chunk.done) break;
            buf += decoder.decode(chunk.value, { stream: true });
            const parts = buf.split('\n\n');
            buf = parts.pop() ?? '';
            for (const part of parts) {
              const dataLine = part.split('\n').find(l => l.startsWith('data:'));
              if (!dataLine) continue;
              try {
                applyEvent(JSON.parse(dataLine.slice(5).trim()) as SSEEvent);
              } catch {
                /* ignore */
              }
            }
          }
        } finally {
          try {
            await reader.cancel();
          } catch {
            /* ignore */
          }
          set({ _abort: null });
        }
      } catch (e) {
        if (!isAbortError(e)) {
          onError?.(e instanceof Error ? e.message : String(e));
          set({ teamWorkflowStatus: 'ERRORED' });
        }
      }
    },

    validateTask: async () => {
      const { onError } = options;
      const sid = get().sessionId;
      if (!sid) {
        onError?.('No active validation session was found. Please start the workflow again.');
        return;
      }
      const res = await fetch('/api/team/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: sid,
          approved: true,
          finalDecision: 'ACCEPT',
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        onError?.(
          typeof body?.error === 'string'
            ? body.error
            : `Validation failed with HTTP ${res.status}.`
        );
        return;
      }
      set(s => ({
        tasks: s.tasks.map(t =>
          t.id === 'notificationTask' ? { ...t, status: 'DONE' } : t
        ),
        teamWorkflowStatus: 'RUNNING',
      }));
      pushLog(set, {
        logType: 'TaskStatusUpdate',
        taskStatus: 'VALIDATED',
        task: { id: 'notificationTask' },
        agentName: agentLabelForTaskId('notificationTask'),
      });
    },

    provideFeedback: async (_taskId: string, feedback: string) => {
      const { onError } = options;
      const sid = get().sessionId;
      if (!sid) {
        onError?.('No active validation session was found. Please start the workflow again.');
        return;
      }
      const res = await fetch('/api/team/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: sid,
          approved: false,
          finalDecision: 'REJECT',
          feedback:
            feedback ||
            'Customer denied the cancellation terms. Do not cancel the booking. Keep the reservation active and escalate for alternatives.',
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        onError?.(
          typeof body?.error === 'string'
            ? body.error
            : `Validation failed with HTTP ${res.status}.`
        );
        return;
      }
      set(s => ({
        tasks: s.tasks.map(t =>
          t.id === 'notificationTask'
            ? { ...t, status: 'DOING', result: feedback || t.result }
            : t
        ),
        teamWorkflowStatus: 'RUNNING',
      }));
      pushLog(set, {
        logType: 'TaskStatusUpdate',
        taskStatus: 'REVISE',
        task: { id: 'notificationTask' },
        agentName: agentLabelForTaskId('notificationTask'),
        metadata: {
          feedback: { content: feedback || 'Customer declined.' },
        },
      });
    },
  }), shallow);

  /** KaibanBoard reads `teams[0].store` — not `useStore` on the Team instance */
  const teamLike = { store };

  return { teamLike, store };
}
