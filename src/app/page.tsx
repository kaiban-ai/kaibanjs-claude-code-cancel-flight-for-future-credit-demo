'use client';

import { useCallback, useState } from 'react';
import dynamic from 'next/dynamic';
import type { FlightInputs } from '@/types';
import { FlightForm } from '@/components/FlightForm';

// KaibanBoard and kaibanjs use browser-only APIs — load client-side only
const KaibanBoardConnector = dynamic(
  () =>
    import('@/components/KaibanBoardConnector').then(
      (m) => m.KaibanBoardConnector
    ),
  { ssr: false, loading: () => <BoardPlaceholder message="Loading Kaiban Board…" /> }
);

// ─── Placeholder shown before a flight is selected or while loading ────────────
function BoardPlaceholder({ message }: { message?: string }) {
  return (
    <div className="flex h-full min-h-0 flex-col rounded-2xl border border-dashed border-slate-200 bg-white/70 p-6 text-slate-500 shadow-sm">
      <div className="flex items-center justify-between border-b border-slate-100 pb-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Workflow Preview
          </p>
          <h2 className="mt-1 text-lg font-semibold text-slate-900">
            Flight cancellation team
          </h2>
        </div>
        <span className="rounded-xl bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-600">
          Ready
        </span>
      </div>

      <div className="grid flex-1 place-items-center py-6">
        <div className="max-w-md text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-2xl">
            ▦
          </div>
          <p className="text-sm font-medium text-slate-700">
            {message ?? 'Select a flight and start the workflow from the left panel.'}
          </p>
          <p className="mt-2 text-xs leading-5 text-slate-400">
            The Kaiban board will appear here with task status, HITL approval,
            activity, and final results.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3 border-t border-slate-100 pt-4">
        {[
          ['1', 'Eligibility', 'Claude Code'],
          ['2', 'Review', 'HITL approval'],
          ['3', 'Resolution', 'Credit or escalation'],
        ].map(([step, title, desc]) => (
          <div key={step} className="rounded-xl bg-slate-50 p-3">
            <span className="text-xs font-bold text-indigo-500">{step}</span>
            <p className="mt-1 text-xs font-semibold text-slate-800">{title}</p>
            <p className="text-[11px] text-slate-400">{desc}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Error banner ──────────────────────────────────────────────────────────────
function ErrorBanner({
  message,
  onDismiss,
}: {
  message: string;
  onDismiss: () => void;
}) {
  const needsLogin =
    message.includes('claude login') ||
    message.includes('Not logged in') ||
    message.includes('not logged in');

  return (
    <div className="bg-red-50 border border-red-200 rounded-2xl p-4 mb-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="text-red-500 text-lg mt-0.5">⚠️</span>
          <div className="space-y-1">
            <p className="text-sm font-semibold text-red-800">Workflow Error</p>
            <p className="text-sm text-red-700">{message}</p>
            {needsLogin && (
              <div className="mt-2 bg-red-100 rounded-xl px-3 py-2">
                <p className="text-xs font-mono text-red-900 font-semibold">
                  $ claude login
                </p>
                <p className="text-xs text-red-700 mt-0.5">
                  Run this in your terminal, then try again.
                </p>
              </div>
            )}
          </div>
        </div>
        <button
          onClick={onDismiss}
          className="text-red-400 hover:text-red-600 transition-colors flex-shrink-0 mt-0.5"
          aria-label="Dismiss error"
        >
          ✕
        </button>
      </div>
    </div>
  );
}

// ─── Page ──────────────────────────────────────────────────────────────────────
export default function Home() {
  const [activeInputs, setActiveInputs] = useState<FlightInputs | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [boardKey, setBoardKey] = useState(0);

  const handleStart = (inputs: FlightInputs) => {
    setError(null);
    setIsRunning(true);
    setBoardKey((k) => k + 1);
    setActiveInputs(inputs);
  };

  const handleError = useCallback((msg: string) => {
    setError(msg);
    setIsRunning(false);
  }, []);

  const handleWorkflowSettled = useCallback(() => {
    setIsRunning(false);
  }, []);

  return (
    <main className="h-screen overflow-hidden bg-gradient-to-br from-slate-50 via-blue-50/20 to-indigo-50/30">
      {/* ── Header ─────────────────────────────────────────────────────── */}
      <header className="h-14 border-b border-slate-200/80 bg-white/85 backdrop-blur-sm">
        <div className="mx-auto flex h-full max-w-[1800px] items-center justify-between px-5">
          <div className="flex items-center gap-3">
            <span className="text-xl">✈️</span>
            <div>
              <h1 className="text-base font-bold leading-tight text-slate-900">
                Kaiban · Flight Credit Agent
              </h1>
              <p className="mt-0.5 text-xs leading-none text-slate-500">
                Cancel for Future Flight Credit · AI-Powered Demo
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <a
              href="https://www.kaibanjs.com"
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-slate-400 hover:text-slate-600 transition-colors"
            >
              kaibanjs.com ↗
            </a>
            <span className="w-px h-4 bg-slate-200" />
            <span className="text-xs font-mono text-slate-400">
              kaiban-board@0.4.3
            </span>
          </div>
        </div>
      </header>

      <section className="h-12 border-b border-slate-200/70 bg-white/70 backdrop-blur-sm">
        <div className="mx-auto flex h-full max-w-[1800px] items-center justify-between gap-4 px-5">
          <p className="min-w-0 truncate text-sm text-slate-600">
            <span className="font-semibold text-slate-900">Use case demo:</span>{' '}
            AI agents automate cancellation for future flight credit by evaluating
            fare rules, presenting terms for customer approval, then cancelling or
            escalating.
          </p>
          <div className="hidden shrink-0 items-center gap-1.5 text-[11px] font-medium text-slate-500 lg:flex">
            <span className="rounded-md border border-slate-200 bg-white px-2 py-1">
              Policy eligibility
            </span>
            <span className="rounded-md border border-slate-200 bg-white px-2 py-1">
              HITL approval
            </span>
            <span className="rounded-md border border-slate-200 bg-white px-2 py-1">
              Credit or escalation
            </span>
          </div>
        </div>
      </section>

      {/* ── Body: left inputs + right board ─────────────────────────────── */}
      <div className="mx-auto grid h-[calc(100vh-104px)] max-w-[1800px] grid-cols-[360px_minmax(0,1fr)] gap-5 p-5">
        {/* Left column — flight inputs */}
        <aside className="min-h-0">
          <div className="flex h-full min-h-0 flex-col rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            {/* Card header */}
            <div className="shrink-0">
              <h2 className="text-sm font-semibold text-slate-900">
                Cancellation Request
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Select a flight and start the AI workflow
              </p>
            </div>

            {/* Agent legend */}
            <div className="mt-3 shrink-0">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Agent Pipeline
              </p>
              <div className="mt-2 grid grid-cols-3 gap-1.5 rounded-xl bg-slate-50 p-1.5">
                {[
                  ['🔍', 'Eval', 'Claude'],
                  ['📋', 'HITL', 'Review'],
                  ['⚡', 'Final', 'Credit'],
                ].map(([icon, title, desc]) => (
                  <div key={title} className="rounded-lg bg-white px-2 py-1.5 text-center">
                    <span className="text-sm">{icon}</span>
                    <p className="text-[11px] font-semibold leading-4 text-slate-800">
                      {title}
                    </p>
                    <p className="text-[10px] leading-3 text-slate-400">{desc}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-3 min-h-0 flex-1 border-t border-slate-100 pt-3">
              <FlightForm
                onSubmit={handleStart}
                isLoading={isRunning}
              />
            </div>
          </div>
        </aside>

        {/* Right column — Kaiban Board */}
        <div className="flex min-h-0 min-w-0 flex-col">
          {error && (
            <ErrorBanner message={error} onDismiss={() => setError(null)} />
          )}

          {activeInputs ? (
            <div
              className="kaiban-panel min-h-0 flex-1 overflow-hidden rounded-2xl border border-slate-200 bg-slate-900 shadow-sm"
            >
              <KaibanBoardConnector
                key={boardKey}
                inputs={activeInputs}
                onError={handleError}
                onWorkflowSettled={handleWorkflowSettled}
              />
            </div>
          ) : (
            <BoardPlaceholder />
          )}
        </div>
      </div>
    </main>
  );
}
