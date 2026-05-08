/**
 * In-memory store for active server-side Team instances.
 * Allows `/api/team/validate` to call validateTask() on a running team.
 */
import type { Team } from 'kaibanjs';

interface ActiveTeamEntry {
  team: Team;
  /** Pending HITL task ID waiting for validation */
  pendingTaskId?: string;
  /** Final customer decision captured from the HITL card */
  customerDecision?: 'ACCEPT' | 'REJECT';
  /** A denial first goes through provideFeedback; auto-validate its revised card. */
  autoValidateNextAwaiting?: boolean;
  createdAt: number;
}

const store = new Map<string, ActiveTeamEntry>();

/** Time-to-live: 30 minutes */
const TTL_MS = 30 * 60 * 1000;

export function registerTeam(sessionId: string, team: Team): void {
  store.set(sessionId, { team, createdAt: Date.now() });
  scheduleCleanup(sessionId);
}

export function getTeam(sessionId: string): ActiveTeamEntry | undefined {
  return store.get(sessionId);
}

export function setPendingTask(sessionId: string, taskId: string): void {
  const entry = store.get(sessionId);
  if (entry) entry.pendingTaskId = taskId;
}

export function setCustomerDecision(
  sessionId: string,
  decision: 'ACCEPT' | 'REJECT'
): void {
  const entry = store.get(sessionId);
  if (!entry) return;
  entry.customerDecision = decision;
  entry.autoValidateNextAwaiting = decision === 'REJECT';
}

export function shouldAutoValidateNextAwaiting(sessionId: string): boolean {
  const entry = store.get(sessionId);
  return Boolean(entry?.autoValidateNextAwaiting);
}

export function markAutoValidationHandled(sessionId: string): void {
  const entry = store.get(sessionId);
  if (entry) entry.autoValidateNextAwaiting = false;
}

export function removeTeam(sessionId: string): void {
  store.delete(sessionId);
}

function scheduleCleanup(sessionId: string) {
  setTimeout(() => {
    store.delete(sessionId);
  }, TTL_MS);
}
