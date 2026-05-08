/**
 * POST /api/team/validate
 *
 * Called by the client when the customer accepts or rejects the
 * cancellation terms (Human-in-the-Loop for task 2).
 *
 * Body: { sessionId: string; approved: boolean; feedback?: string }
 *
 * – approved = true  → calls team.validateTask(pendingTaskId)
 * – approved = false → calls team.provideFeedback(pendingTaskId, feedback)
 */
import { NextRequest, NextResponse } from 'next/server';
import { getTeam, setCustomerDecision } from '@/lib/active-teams';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  let body: {
    sessionId: string;
    approved: boolean;
    feedback?: string;
    finalDecision?: 'ACCEPT' | 'REJECT';
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const { sessionId, approved, feedback } = body;
  if (!sessionId) {
    return NextResponse.json({ error: 'sessionId required' }, { status: 400 });
  }

  const entry = getTeam(sessionId);
  if (!entry) {
    return NextResponse.json({ error: 'Session not found or expired' }, { status: 404 });
  }

  const { team, pendingTaskId } = entry;
  if (!pendingTaskId) {
    return NextResponse.json(
      { error: 'No task is currently awaiting validation' },
      { status: 409 }
    );
  }

  try {
    if (approved) {
      setCustomerDecision(sessionId, 'ACCEPT');
      await team.validateTask(pendingTaskId);
    } else {
      setCustomerDecision(sessionId, 'REJECT');
      const msg =
        feedback?.trim() ||
        'Customer denied the cancellation terms. Do not cancel the booking. Keep the reservation active and revise the customer review card as a decline acknowledgement for escalation.';
      await team.provideFeedback(pendingTaskId, msg);
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
