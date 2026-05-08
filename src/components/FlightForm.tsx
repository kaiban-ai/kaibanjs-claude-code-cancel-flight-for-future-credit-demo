'use client';

import { useState } from 'react';
import type { FlightInputs } from '@/types';
import { PRESET_FLIGHTS } from '@/types';

interface FlightFormProps {
  onSubmit: (inputs: FlightInputs) => void;
  isLoading?: boolean;
}

const AIRLINE_LOGOS: Record<string, string> = {
  AA: '🔴',
  DL: '🔵',
  UA: '🟡',
};

export function FlightForm({ onSubmit, isLoading = false }: FlightFormProps) {
  const [selectedPreset, setSelectedPreset] = useState<number | null>(0);
  const [form, setForm] = useState<FlightInputs>(PRESET_FLIGHTS[0]);

  const selectPreset = (index: number) => {
    setSelectedPreset(index);
    setForm(PRESET_FLIGHTS[index]);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit(form);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Preset flights */}
      <div className="shrink-0">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
          Select a Flight
        </p>
        <div className="space-y-1.5">
          {PRESET_FLIGHTS.map((flight, i) => (
            <button
              key={i}
              type="button"
              onClick={() => selectPreset(i)}
              disabled={isLoading}
              className={`w-full rounded-xl border text-left transition-all duration-200 ${
                selectedPreset === i
                  ? 'border-indigo-300 bg-indigo-50 shadow-sm shadow-indigo-100'
                  : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
              } disabled:opacity-50 disabled:cursor-not-allowed`}
            >
              <div className="grid grid-cols-[26px_minmax(0,1fr)_auto] items-center gap-2 px-3 py-2">
                <span className="text-lg">
                  {AIRLINE_LOGOS[flight.airlineCode] || '✈️'}
                </span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 leading-5">
                    <span className="font-semibold text-slate-900 text-sm">
                      {flight.flightNumber}
                    </span>
                    <span className="text-xs text-slate-300">·</span>
                    <span className="text-sm text-slate-600">
                      {flight.originCode} → {flight.destinationCode}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 text-xs text-slate-500">
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[11px] font-medium ${
                        flight.fareType === 'Basic Economy'
                          ? 'bg-red-100 text-red-700'
                          : flight.fareType === 'Main Cabin'
                          ? 'bg-blue-100 text-blue-700'
                          : 'bg-amber-100 text-amber-700'
                      }`}
                    >
                      {flight.fareType}
                    </span>
                    <span className="truncate">{flight.passengerName}</span>
                  </div>
                </div>
                <span className="text-sm font-semibold text-slate-700">
                  ${flight.ticketPrice}
                </span>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Form details */}
      <form onSubmit={handleSubmit} className="mt-3 flex min-h-0 flex-1 flex-col">
        <div className="shrink-0">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
            Request Details
          </p>
          <div className="grid grid-cols-2 gap-1.5">
            <div>
              <label className="mb-0.5 block text-[11px] font-medium text-slate-600">
                Passenger Name
              </label>
              <input
                type="text"
                value={form.passengerName}
                onChange={(e) =>
                  setForm((f) => ({ ...f, passengerName: e.target.value }))
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-800 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-indigo-400"
                disabled={isLoading}
                required
              />
            </div>
            <div>
              <label className="mb-0.5 block text-[11px] font-medium text-slate-600">
                Booking Reference
              </label>
              <input
                type="text"
                value={form.bookingReference}
                onChange={(e) =>
                  setForm((f) => ({ ...f, bookingReference: e.target.value }))
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-sm uppercase text-slate-800 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-indigo-400"
                disabled={isLoading}
                required
              />
            </div>
            <div>
              <label className="mb-0.5 block text-[11px] font-medium text-slate-600">
                Travel Date
              </label>
              <input
                type="date"
                value={form.travelDate}
                onChange={(e) =>
                  setForm((f) => ({ ...f, travelDate: e.target.value }))
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-800 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-indigo-400"
                disabled={isLoading}
                required
              />
            </div>
            <div>
              <label className="mb-0.5 block text-[11px] font-medium text-slate-600">
                Ticket Price ($)
              </label>
              <input
                type="number"
                value={form.ticketPrice}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    ticketPrice: Number(e.target.value),
                  }))
                }
                min={0}
                step={0.01}
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-800 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-indigo-400"
                disabled={isLoading}
                required
              />
            </div>
          </div>
        </div>

        {/* Flight summary */}
        <div className="mt-auto rounded-xl border border-slate-100 bg-slate-50 p-2.5">
          <div className="flex items-center gap-2">
            <span className="text-xl">{AIRLINE_LOGOS[form.airlineCode] || '✈️'}</span>
            <div className="min-w-0 text-sm">
              <span className="font-semibold text-slate-900">{form.flightNumber}</span>
              <span className="mx-1.5 text-slate-400">·</span>
              <span className="text-slate-600">
                {form.originCode} → {form.destinationCode}
              </span>
              <p className="truncate text-xs text-slate-500">
                {form.passengerName} · {form.bookingReference} · {form.fareType}
              </p>
            </div>
          </div>
        </div>

        <button
          type="submit"
          disabled={isLoading}
          className="mt-2.5 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-blue-600 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-200 transition-all duration-200 hover:scale-[1.01] hover:shadow-indigo-300 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:scale-100"
        >
          {isLoading ? (
            <>
              <svg
                className="w-4 h-4 animate-spin"
                fill="none"
                viewBox="0 0 24 24"
              >
                <circle
                  className="opacity-25"
                  cx="12"
                  cy="12"
                  r="10"
                  stroke="currentColor"
                  strokeWidth="4"
                />
                <path
                  className="opacity-75"
                  fill="currentColor"
                  d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
                />
              </svg>
              AI Agents Processing…
            </>
          ) : (
            <>
              <span>🤖</span>
              Start AI Agent Workflow
            </>
          )}
        </button>
      </form>
    </div>
  );
}
