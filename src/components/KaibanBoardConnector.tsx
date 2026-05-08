'use client';

/**
 * Embeds KaibanBoard with a RemoteTeamBridge.
 *
 * kaiban-board: (1) `PlaygroundProvider` used to recreate the playground store every render
 *    — patched via `patch-package` to create it once per mount (`useRef`).
 * (2) The board bootstrap component used `useStore(s => ({ teamStore, initAction }))`, which
 *    returns a **new object every getSnapshot** → `useSyncExternalStore` infinite loop /
 *    "Maximum update depth". Patched upstream bundle to use an identity selector for that hook.
 * We still memoize KaibanBoard and keep stable `teams` / `uiSettings` references.
 */

import KaibanBoard from 'kaiban-board';
import 'kaiban-board/dist/index.css';
import type { Team } from 'kaibanjs';
import { memo, useEffect, useMemo, useState } from 'react';
import type { FlightInputs } from '@/types';
import {
  createRemoteCancellationTeamBridge,
  type BoardTask,
  type BridgeStore,
} from '@/lib/remote-team-bridge';

/** Stable — must not be recreated each render */
const KAIIBAN_UI_SETTINGS = {
  showFullScreen: false,
  showExampleMenu: false,
  showShareOption: false,
  showSimpleShareOption: false,
  showSettingsOption: false,
  showWelcomeInfo: false,
  showExampleTeams: false,
  isPreviewMode: false,
  selectedTab: 1,
} as const;

const MemoKaibanBoard = memo(
  KaibanBoard,
  (prev, next) =>
    prev.teams === next.teams &&
    prev.uiSettings === next.uiSettings &&
    prev.code === next.code &&
    prev.keys === next.keys &&
    prev.project === next.project &&
    prev.defaultEnvVars === next.defaultEnvVars &&
    prev.exampleTeams === next.exampleTeams
);

function isAbortLike(e: unknown): boolean {
  if (e == null || typeof e !== 'object') return false;
  const err = e as Error;
  if (err.name === 'AbortError' || err.name === 'DOMException') return true;
  const msg = err.message?.toLowerCase() ?? '';
  return msg.includes('abort') || msg.includes('unmount');
}

interface Props {
  inputs: FlightInputs;
  onError?: (msg: string) => void;
  onWorkflowSettled?: () => void;
}

type DemoSnapshot = {
  tasks: BoardTask[];
  teamWorkflowStatus: string;
};

function creditEstimate(inputs: FlightInputs) {
  if (inputs.airlineCode === 'AA' && inputs.fareType === 'Basic Economy') {
    const fee = Math.min(99, inputs.ticketPrice);
    return {
      fee,
      credit: Math.max(inputs.ticketPrice - fee, 0),
      creditName: 'American Airlines Trip Credit',
      policyBasis: 'AA Basic Economy voluntary cancellation fee',
      sourcePlan: 'AA Basic Economy and optional service fee pages',
    };
  }

  if (inputs.airlineCode === 'DL') {
    return {
      fee: 0,
      credit: inputs.ticketPrice,
      creditName: 'Delta eCredit',
      policyBasis: 'Main Cabin / Classic no-fee cancellation',
      sourcePlan: 'Delta change and cancel fee table',
    };
  }

  if (inputs.airlineCode === 'UA') {
    return {
      fee: 0,
      credit: inputs.ticketPrice,
      creditName: 'United future flight credit',
      policyBasis: 'Standard Economy / non-Basic Economy credit rules',
      sourcePlan: 'United change, travel credit, and refund pages',
    };
  }

  return {
    fee: 0,
    credit: inputs.ticketPrice,
    creditName: 'future flight credit',
    policyBasis: 'Airline fare rules',
    sourcePlan: 'Official airline cancellation policy',
  };
}

function statusLabel(status?: string) {
  if (status === 'DONE' || status === 'VALIDATED') return 'Done';
  if (status === 'DOING' || status === 'IN_PROGRESS') return 'Working';
  if (status === 'AWAITING_VALIDATION') return 'Customer decision';
  if (status === 'BLOCKED') return 'Paused';
  if (status === 'ERROR' || status === 'ERRORED') return 'Needs attention';
  return 'Queued';
}

function hasTaskResult(task?: BoardTask) {
  return task?.result != null && String(task.result).trim().length > 0;
}

function DemoActivityPanel({
  inputs,
  snapshot,
}: {
  inputs: FlightInputs;
  snapshot: DemoSnapshot;
}) {
  const estimate = creditEstimate(inputs);
  const eligibility = snapshot.tasks.find((task) => task.id === 'eligibilityTask');
  const notification = snapshot.tasks.find((task) => task.id === 'notificationTask');
  const resolution = snapshot.tasks.find((task) => task.id === 'resolutionTask');

  let focus = 'Preparing the cancellation workflow.';
  let evidence = `Targeting ${estimate.sourcePlan}.`;
  let handoff = 'Next: Claude Code evaluates policy evidence and credit eligibility.';

  if (eligibility?.status === 'DOING') {
    focus = 'Claude Code is researching fare rules with Bash/curl.';
    evidence = `Looking for ${estimate.policyBasis}; fallback rules are used only if airline pages are blocked.`;
    handoff = `Expected calculation: $${inputs.ticketPrice} ticket - $${estimate.fee} fee = $${estimate.credit} ${estimate.creditName}.`;
  } else if (hasTaskResult(eligibility) && notification?.status !== 'DONE') {
    focus = 'Eligibility is ready; policy findings are being translated for the customer.';
    evidence = `${estimate.policyBasis}: fee $${estimate.fee}, estimated credit $${estimate.credit}.`;
    handoff = 'Next: generate the customer review card and pause for approval.';
  }

  if (notification?.status === 'DOING') {
    focus = 'Customer Notification Agent is drafting the HITL review card.';
    evidence = `Using reservation ${inputs.bookingReference}, ${inputs.fareType}, and the verified credit estimate.`;
    handoff = 'Next: customer accepts to cancel, or denies to keep the booking active.';
  } else if (notification?.status === 'AWAITING_VALIDATION') {
    focus = 'Workflow is paused for Human-in-the-Loop approval.';
    evidence = `Customer is reviewing $${estimate.credit} ${estimate.creditName} with a $${estimate.fee} fee.`;
    handoff = 'Waiting on Accept & Cancel or Decline.';
  } else if (notification?.status === 'DONE' && resolution?.status !== 'DONE') {
    focus = 'Customer decision was recorded; final resolution is being prepared.';
    evidence = 'The final agent branches from the HITL decision, not from an automatic assumption.';
    handoff = 'Next: issue simulated credit confirmation or prepare escalation.';
  }

  if (resolution?.status === 'DOING') {
    focus = 'Resolution Agent is finalizing the post-HITL outcome.';
    evidence = `Booking ${inputs.bookingReference} is handled according to the customer decision.`;
    handoff = 'Next: produce confirmation, voucher-style reference, and operational notes.';
  } else if (resolution?.status === 'DONE') {
    focus = 'Workflow complete.';
    evidence = `Final output includes booking ${inputs.bookingReference}, credit handling, and next steps.`;
    handoff = 'Demo complete: policy research, HITL, and resolution ran as one KaibanJS workflow.';
  }

  const activeTask =
    snapshot.tasks.find((task) => task.status === 'DOING') ||
    snapshot.tasks.find((task) => task.status === 'AWAITING_VALIDATION') ||
    [...snapshot.tasks].reverse().find((task) => task.status === 'DONE') ||
    snapshot.tasks[0];

  return (
    <section className="demo-activity-panel shrink-0 border-t border-slate-800/80 bg-slate-950/95 px-4 py-3 text-slate-200">
      <div className="mb-2 flex items-center justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">
            Demo Observability
          </p>
          <p className="mt-0.5 text-sm font-semibold text-slate-100">
            {focus}
          </p>
        </div>
        <span className="shrink-0 rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-300">
          {activeTask?.title ?? 'Workflow'}: {statusLabel(activeTask?.status)}
        </span>
      </div>

      <div className="grid gap-2 md:grid-cols-3">
        <div className="rounded-md border border-slate-800 bg-slate-900/70 px-3 py-2">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            External Agent
          </p>
          <p className="mt-1 text-xs leading-5 text-slate-300">
            Claude Code CLI researches policy sources for {inputs.airlineCode} using tool access.
          </p>
        </div>
        <div className="rounded-md border border-slate-800 bg-slate-900/70 px-3 py-2">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            Evidence
          </p>
          <p className="mt-1 text-xs leading-5 text-slate-300">{evidence}</p>
        </div>
        <div className="rounded-md border border-slate-800 bg-slate-900/70 px-3 py-2">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            Handoff
          </p>
          <p className="mt-1 text-xs leading-5 text-slate-300">{handoff}</p>
        </div>
      </div>
    </section>
  );
}

export function KaibanBoardConnector({
  inputs,
  onError,
  onWorkflowSettled,
}: Props) {
  const { teamLike, store } = useMemo(
    () => createRemoteCancellationTeamBridge(inputs, { onError }),
    [inputs, onError]
  );

  const teams = useMemo(
    () => [teamLike as unknown as Team],
    [teamLike]
  );
  const [snapshot, setSnapshot] = useState<DemoSnapshot>(() => {
    const state = store.getState() as BridgeStore;
    return {
      tasks: state.tasks,
      teamWorkflowStatus: state.teamWorkflowStatus,
    };
  });

  useEffect(() => {
    let cancelled = false;
    let didSettle = false;

    const settleOnce = () => {
      if (didSettle || cancelled) return;
      didSettle = true;
      onWorkflowSettled?.();
    };

    const unsubscribe = store.subscribe((state) => {
      const status = state.teamWorkflowStatus;
      if (status === 'FINISHED' || status === 'ERRORED' || status === 'STOPPED') {
        settleOnce();
      }
    });

    const timer = window.setTimeout(() => {
      if (cancelled) return;
      const run = store.getState().startWorkflow();
      void run.catch((e: unknown) => {
        if (!isAbortLike(e)) console.error(e);
      }).finally(() => {
        const status = store.getState().teamWorkflowStatus;
        if (status === 'FINISHED' || status === 'ERRORED' || status === 'STOPPED') {
          settleOnce();
        }
      });
    }, 100);

    return () => {
      cancelled = true;
      unsubscribe();
      window.clearTimeout(timer);
      const ac = store.getState()._abort;
      if (!ac) return;
      try {
        ac.abort(new DOMException('KaibanBoardConnector unmount', 'AbortError'));
      } catch {
        /* ignore */
      }
    };
  }, [store, onWorkflowSettled]);

  useEffect(() => {
    return store.subscribe((state) => {
      setSnapshot({
        tasks: state.tasks,
        teamWorkflowStatus: state.teamWorkflowStatus,
      });
    });
  }, [store]);

  return (
    <div className="relative flex h-full min-h-0 w-full flex-col">
      <div className="min-h-0 flex-1">
        <MemoKaibanBoard teams={teams} uiSettings={KAIIBAN_UI_SETTINGS} />
      </div>
      <DemoActivityPanel inputs={inputs} snapshot={snapshot} />
    </div>
  );
}
