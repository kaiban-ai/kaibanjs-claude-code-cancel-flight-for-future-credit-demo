/**
 * SERVER-SIDE team definition.
 * - Agent 1: ExternalCodingAgent (Claude Code) — researches fare rules
 * - Agent 2: ReactChampionAgent (Anthropic) — prepares customer notification
 *            with `externalValidationRequired: true` (HITL)
 * - Agent 3: ReactChampionAgent (Anthropic) — executes cancellation or escalates
 */
import { Agent, Task, Team } from 'kaibanjs';
import type { FlightInputs } from '@/types';

const WORKSPACE_ROOT = process.cwd();

// ─── Pre-researched fare rules (fallback when airline sites block curl) ────────
const FARE_REFERENCE: Record<string, Record<string, string>> = {
  AA: {
    'Basic Economy': `American Airlines Basic Economy (2026): AAdvantage members may cancel qualifying Basic Economy tickets and receive Trip Credit minus a fee. For JFK-LAX / contiguous U.S. travel the voluntary cancellation fee is $99. Conditions: AAdvantage number must be in the reservation before cancelling; booked in the U.S. directly through American; American-marketed and operated flight starting in the 50 U.S. states; cancel on aa.com or the American app before the first flight departs. If the fee is more than the ticket price, no credit is issued. Trip Credit for AAdvantage members is generally valid 12 months from original ticket purchase/issue date. Official sources to verify: aa.com/i18n/travel-info/experience/seats/basic-economy.jsp, aa.com/i18n/customer-service/support/optional-service-fees.jsp, aa.com/i18n/customer-service/payment-options/travel-credit.jsp`,
    default: `American Airlines standard fare: non-refundable fares may be cancelled for a Travel Credit minus applicable fees. Visit aa.com for specific fare rules.`
  },
  DL: {
    'Main Cabin': `Delta Air Lines Main Cabin / Main Classic (2026): No cancellation fee for Main Cabin / Classic and above on flights originating in the U.S. or Canada. Non-refundable tickets cancelled before departure receive a Delta eCredit for the remaining ticket value. eCredits typically expire 1 year from original ticket purchase/issue date. Official sources to verify: delta.com/global/en/baggage/overview Change and Cancel Fees, delta.com/us/en/travel-planning-center/change-or-cancel-your-trip/cancel-change-requirements`,
    default: `Delta Air Lines cancellation: most fares above Basic Economy have no cancellation fee. Non-refundable tickets receive an eCredit valid for 1 year from purchase.`
  },
  UA: {
    Economy: `United Airlines Standard Economy (2026): Standard Economy / non-Basic Economy tickets are generally eligible to cancel before departure for a future flight credit. Most domestic Economy and above fares have no change/cancellation fee. Future flight credits are generally valid for 12 months from original booking/ticket issue date and are used by the named traveler. United pages may be JavaScript-rendered or difficult to parse by curl, so use the official URLs first and this reference if blocked. Official sources to verify: united.com/en/us/fly/travel/trip-planning/flight-change.html, united.com/en/us/fly/travel/credit.html, united.com/en/us/refunds/refund-policy`,
    default: `United Airlines cancellation: non-refundable fares can be cancelled for a travel credit valid 12 months from booking. No change fee for standard Economy and above.`
  }
};

function getCancellationEstimate(inputs: FlightInputs) {
  if (inputs.airlineCode === 'AA' && inputs.fareType === 'Basic Economy') {
    const fee = Math.min(99, inputs.ticketPrice);
    return {
      fee,
      creditAmount: Math.max(inputs.ticketPrice - fee, 0),
      creditName: 'American Airlines Trip Credit',
      expiration: '12 months from the original ticket purchase date',
      eligible: 'Conditional',
      policySummary:
        'AAdvantage Basic Economy tickets can be cancelled for Trip Credit minus the applicable fee when the reservation qualifies.',
    };
  }

  if (inputs.airlineCode === 'DL') {
    return {
      fee: 0,
      creditAmount: inputs.ticketPrice,
      creditName: 'Delta eCredit',
      expiration: '1 year from the original ticket purchase date',
      eligible: 'Eligible',
      policySummary:
        'Main Cabin and higher fares originating in the US/Canada generally have no cancellation fee and receive an eCredit for the remaining ticket value.',
    };
  }

  if (inputs.airlineCode === 'UA') {
    return {
      fee: 0,
      creditAmount: inputs.ticketPrice,
      creditName: 'United future flight credit',
      expiration: '12 months from the original booking date',
      eligible: 'Eligible',
      policySummary:
        'Standard Economy and higher fares can generally be cancelled before departure for a future flight credit.',
    };
  }

  return {
    fee: 0,
    creditAmount: inputs.ticketPrice,
    creditName: 'future flight credit',
    expiration: 'per airline fare rules',
    eligible: 'Conditional',
    policySummary:
      'The reservation may qualify for future flight credit subject to fare rules and airline conditions.',
  };
}

export function hasUnresolvedReservationPlaceholders(value: string): boolean {
  return (
    /\[[^\]]+\]/.test(value) ||
    /\b(?:Insert Flight Number|Insert Departure Date|Insert Amount|Insert Time Frame|Passenger Name|Flight Number|Departure Date|Booking Reference)\b/i.test(value)
  );
}

export function isNonActionableResolution(value: string): boolean {
  return /cannot provide|please provide|need specific details|without specific details|reservation you wish to cancel/i.test(value);
}

export function buildDeterministicCustomerReviewCard(
  inputs: FlightInputs,
  agentText?: string
): string {
  const estimate = getCancellationEstimate(inputs);
  const usableAgentText =
    agentText && !hasUnresolvedReservationPlaceholders(agentText)
      ? agentText.trim()
      : '';

  return [
    '# Customer Review Card',
    '',
    `**Subject:** Cancellation terms for ${inputs.airline} ${inputs.flightNumber}`,
    '',
    '## Reservation',
    `- Passenger: ${inputs.passengerName}`,
    `- Flight: ${inputs.flightNumber}`,
    `- Route: ${inputs.origin} → ${inputs.destination}`,
    `- Travel date: ${inputs.travelDate}`,
    `- Booking reference: ${inputs.bookingReference}`,
    `- Fare: ${inputs.fareType}`,
    '',
    '## Future Flight Credit',
    `- Credit amount: $${estimate.creditAmount}`,
    `- Cancellation fee: $${estimate.fee}`,
    `- Credit expiration: ${estimate.expiration}`,
    `- Credit name: ${estimate.creditName}`,
    '',
    '## Important Conditions',
    '- The cancellation must be completed before departure.',
    `- The booking reference ${inputs.bookingReference} should be retained for servicing.`,
    `- Future credit use remains subject to ${inputs.airline} fare rules.`,
    '',
    '## If You Accept',
    `Approving this review authorizes cancellation of ${inputs.flightNumber} and issuance of a ${estimate.creditName} for $${estimate.creditAmount}.`,
    '',
    '## If You Deny',
    `Declining this review keeps booking ${inputs.bookingReference} active and escalates the case for alternative options.`,
    '',
    '## Message To Customer',
    `${inputs.passengerName}, your ${inputs.airline} flight ${inputs.flightNumber} from ${inputs.origin} to ${inputs.destination} on ${inputs.travelDate} is ${estimate.eligible.toLowerCase()} for cancellation review.`,
    '',
    `If you accept, the booking will be cancelled and a ${estimate.creditName} for $${estimate.creditAmount} will be issued. The applicable cancellation fee is $${estimate.fee}, and the credit expiration is ${estimate.expiration}.`,
    '',
    `If you deny, no cancellation will be processed. Your booking ${inputs.bookingReference} will remain active and a specialist can review alternatives with you.`,
    usableAgentText ? '' : '',
    usableAgentText ? '## Agent Notes' : '',
    usableAgentText,
  ]
    .filter((line, index, lines) => {
      if (line !== '') return true;
      return lines[index - 1] !== '' && lines[index + 1] !== '';
    })
    .join('\n');
}

export function buildDeterministicResolution(
  inputs: FlightInputs,
  decision: 'ACCEPT' | 'REJECT' = 'ACCEPT'
): string {
  const estimate = getCancellationEstimate(inputs);
  const accepted = decision === 'ACCEPT';

  return `# Resolution

**Outcome:** ${accepted ? 'Cancelled with credit' : 'Escalated to agent'}

## Customer Decision
${accepted ? 'Accepted. The customer approved the cancellation terms and future flight credit.' : 'Denied. The customer did not approve cancellation, so the booking must remain active and the case is escalated.'}

## Confirmation
- Booking reference: ${inputs.bookingReference}
- Cancellation reference: ${accepted ? `CXL-${inputs.bookingReference}` : 'Not cancelled'}
- Credit voucher: ${accepted ? `FTC-${inputs.bookingReference}` : 'Not issued'}
- Credit amount issued: $${accepted ? estimate.creditAmount : 0}
- Credit expiration: ${accepted ? estimate.expiration : 'N/A'}

## Customer Message
${accepted ? `${inputs.passengerName}, your ${inputs.airline} flight ${inputs.flightNumber} has been cancelled. A ${estimate.creditName} for $${estimate.creditAmount} has been issued for future travel, subject to the expiration rule: ${estimate.expiration}.` : `${inputs.passengerName}, your ${inputs.airline} flight ${inputs.flightNumber} has not been cancelled. Your booking ${inputs.bookingReference} remains active, and the case has been escalated so a specialist can review alternatives with you.`}

## Internal Notes
${accepted ? `Cancellation approved through HITL. Apply $${estimate.fee} fee and issue ${estimate.creditName} for $${estimate.creditAmount}.` : 'Customer rejected HITL terms. Do not cancel the reservation or issue credit. Route to live-agent escalation queue.'}

## Next Steps
- ${accepted ? 'Send credit confirmation to the customer.' : 'Contact the customer with alternative options.'}
- Record the HITL customer decision on booking ${inputs.bookingReference}.
- Keep all policy and servicing notes attached to the case.`;
}

// ─── Task descriptions ─────────────────────────────────────────────────────────

function buildEligibilityDescription(inputs: FlightInputs): string {
  const estimate = getCancellationEstimate(inputs);
  const airlineInfo: Record<
    string,
    { urls: string[]; ddgQuery: string; keywords: string[] }
  > = {
    AA: {
      urls: [
        'https://www.aa.com/i18n/travel-info/experience/seats/basic-economy.jsp',
        'https://www.aa.com/i18n/customer-service/support/optional-service-fees.jsp',
        'https://www.aa.com/i18n/customer-service/payment-options/travel-credit.jsp',
      ],
      ddgQuery:
        'American+Airlines+Basic+Economy+cancellation+future+credit+2026+site:aa.com',
      keywords: [
        'After 24 hours',
        'AAdvantage',
        'first flight departs',
        'Voluntary cancellation',
        '$99',
      ],
    },
    DL: {
      urls: [
        'https://www.delta.com/global/en/baggage/overview',
        'https://www.delta.com/us/en/travel-planning-center/change-or-cancel-your-trip/cancel-change-requirements',
      ],
      ddgQuery: 'Delta+Main+Cabin+cancellation+eCredit+2026+site:delta.com',
      keywords: [
        'no change or cancellation fees',
        'Classic',
        'Main Cabin',
        'eCredit',
        'United States and Canada',
      ],
    },
    UA: {
      urls: [
        'https://www.united.com/en/us/fly/travel/trip-planning/flight-change.html',
        'https://www.united.com/en/us/fly/travel/credit.html',
        'https://www.united.com/en/us/refunds/refund-policy',
      ],
      ddgQuery:
        'United+Airlines+Economy+cancellation+travel+credit+2026+site:united.com',
      keywords: [
        'future flight credit',
        'no change fees',
        'Economy',
        'cancel',
        '12 months',
      ],
    }
  };
  const info = airlineInfo[inputs.airlineCode] || {
    urls: [],
    ddgQuery: `${inputs.airline}+cancellation+future+flight+credit+2026`,
    keywords: ['cancel', 'credit', 'fee', 'expiration'],
  };
  const fareRef =
    FARE_REFERENCE[inputs.airlineCode]?.[inputs.fareType] ||
    FARE_REFERENCE[inputs.airlineCode]?.default ||
    `Research ${inputs.airline} cancellation policy for ${inputs.fareType} fares.`;
  const officialSources =
    info.urls.length > 0
      ? info.urls.map((url, index) => `${index + 1}. ${url}`).join('\n')
      : 'No curated official URLs for this airline. Use the airline official site first.';
  const keywordList = info.keywords.map((keyword) => `"${keyword}"`).join(', ');

  return `Airline cancellation eligibility specialist. Evaluate this reservation for future flight credit.

RESERVATION:
- Airline: ${inputs.airline} (${inputs.airlineCode})
- Flight: ${inputs.flightNumber} | ${inputs.originCode} → ${inputs.destinationCode}
- Travel Date: ${inputs.travelDate}
- Fare Type: ${inputs.fareType}
- Ticket Price: $${inputs.ticketPrice}
- Passenger: ${inputs.passengerName} | Booking: ${inputs.bookingReference}

REFERENCE FARE RULES (use if web is blocked):
${fareRef}

OFFICIAL SOURCES TO CHECK FIRST:
${officialSources}

RESEARCH METHOD (use Bash/curl):
1. Prefer the OFFICIAL SOURCES above. For each URL, use curl with --compressed and extract readable text:
   curl -s -L --compressed --max-time 15 -A "Mozilla/5.0" "<URL>" | python3 -c "import sys,re; t=sys.stdin.read(); t=re.sub('<[^>]+>',' ',t); t=re.sub(r'\\s+',' ',t); print(t[:9000])"
2. Search the extracted text for these policy terms: ${keywordList}.
3. If an official page returns empty HTML, bot protection, 404, or JavaScript-only content, say so in Policy Source and use REFERENCE FARE RULES.
4. Use DuckDuckGo only as a last resort:
   curl -s -L --compressed --max-time 12 -A "Mozilla/5.0" "https://duckduckgo.com/html/?q=${info.ddgQuery}" | python3 -c "import sys,re; t=sys.stdin.read(); print('DuckDuckGo blocked/challenge' if 'anomaly' in t.lower() or 'bots use duckduckgo' in t.lower() else t[:5000])"
5. Do not invent policy. If official sources are blocked, clearly label the reference rules as the fallback basis.
6. Calculate the fee and credit amount from the reservation and policy. For this reservation, expected baseline is fee $${estimate.fee} and credit $${estimate.creditAmount}; only deviate if official evidence clearly contradicts it.

FINAL ANSWER INSTRUCTIONS — KaibanJS requires your response to be a valid JSON object. Return exactly {"finalAnswer":"<Markdown report>"} and put all customer-visible content inside the finalAnswer string. The first character of your response must be { and the last character must be }. Do not wrap the JSON in markdown or code fences. The finalAnswer string must be concise, plain Markdown with no emoji. Do not use fenced code inside finalAnswer.

Use this exact Markdown structure:

# Eligibility Evaluation

**Status:** Eligible / Conditional / Ineligible

## Credit Estimate
- Ticket price: $${inputs.ticketPrice}
- Cancellation fee: $${estimate.fee}
- Estimated future flight credit: $${estimate.creditAmount}
- Credit name: ${estimate.creditName}
- Expiration: ${estimate.expiration}

## Key Conditions
- <condition>
- <condition>
- <condition>

## Restrictions
- <restriction>
- <restriction>

## Policy Source
<official URL or explain fallback source>

## Recommendation
<one concise paragraph explaining whether the passenger should proceed>.`;
}

function buildNotificationDescription(inputs: FlightInputs): string {
  const estimate = getCancellationEstimate(inputs);
  return `Customer service specialist for ${inputs.airline}. Use the eligibility evaluation to write a customer notification.

ELIGIBILITY RESULT FROM TASK 1:
{taskResult:task1}

AUTHORITATIVE RESERVATION DATA:
- Passenger: ${inputs.passengerName}
- Airline: ${inputs.airline} (${inputs.airlineCode})
- Flight: ${inputs.flightNumber}
- Route: ${inputs.origin} → ${inputs.destination}
- Travel date: ${inputs.travelDate}
- Booking reference: ${inputs.bookingReference}
- Fare: ${inputs.fareType}
- Ticket price: $${inputs.ticketPrice}
- Cancellation fee: $${estimate.fee}
- Future flight credit amount: $${estimate.creditAmount}
- Credit name: ${estimate.creditName}
- Credit expiration: ${estimate.expiration}
- Eligibility: ${estimate.eligible}
- Policy summary: ${estimate.policySummary}

Use these reservation values exactly. Never invent flight numbers, dates,
routes, names, prices, fees, or booking references. If prior task context is
unclear, prefer these explicit values from the current reservation.
Never output bracket placeholders such as [Insert Flight Number], [Passenger Name],
[Insert Amount], or [Insert Time Frame]. If a value is needed, use the
AUTHORITATIVE RESERVATION DATA above.

Write a clear, empathetic notification that:
1. States if the passenger qualifies for future flight credit
2. Shows credit amount prominently (after fees)
3. States any cancellation fee
4. Gives credit expiration date
5. Lists 2-3 most important conditions
6. Clearly explains what ACCEPTING vs DECLINING means

If the human feedback says the customer declined, revise the notification as a decline acknowledgement and make it clear that the booking should NOT be cancelled.

FINAL ANSWER INSTRUCTIONS — You have no tools for this task. Do not emit an Action. KaibanJS requires your response to be a valid JSON object. Return exactly {"finalAnswer":"<Markdown review card>"} and put all customer-visible content inside the finalAnswer string. The finalAnswer string must be rich Markdown. Do not use fenced code inside finalAnswer.

Use this exact Markdown structure:

# Customer Review Card

**Subject:** <email-style subject>

## Reservation
- Passenger: ${inputs.passengerName}
- Flight: ${inputs.flightNumber}
- Route: ${inputs.origin} → ${inputs.destination}
- Travel date: ${inputs.travelDate}
- Booking reference: ${inputs.bookingReference}
- Fare: ${inputs.fareType}

## Summary
${estimate.policySummary}

## Future Flight Credit
- Credit amount: $${estimate.creditAmount}
- Cancellation fee: $${estimate.fee}
- Credit expiration: ${estimate.expiration}
- Credit name: ${estimate.creditName}

## Important Conditions
- The cancellation must be completed before departure.
- Any future credit is subject to ${inputs.airline} fare rules.
- The booking reference ${inputs.bookingReference} should be retained for servicing.

## If You Accept
Approving this review authorizes cancellation of ${inputs.flightNumber} and issuance of a ${estimate.creditName} for $${estimate.creditAmount}.

## If You Deny
Declining this review keeps booking ${inputs.bookingReference} active and sends the case to a specialist for alternatives.

## Message To Customer
Write 3-4 polished paragraphs the customer can read directly. Use the exact reservation values above.`;
}

function buildResolutionDescription(inputs: FlightInputs): string {
  const estimate = getCancellationEstimate(inputs);
  return `Resolution specialist. Finalize this cancellation request after Human-in-the-Loop on the notification task.

AUTHORITATIVE RESERVATION DATA:
- Passenger: ${inputs.passengerName}
- Airline: ${inputs.airline} (${inputs.airlineCode})
- Flight: ${inputs.flightNumber}
- Route: ${inputs.origin} → ${inputs.destination}
- Travel date: ${inputs.travelDate}
- Booking reference: ${inputs.bookingReference}
- Fare: ${inputs.fareType}
- Ticket price: $${inputs.ticketPrice}
- Cancellation fee: $${estimate.fee}
- Future flight credit amount: $${estimate.creditAmount}
- Credit name: ${estimate.creditName}
- Credit expiration: ${estimate.expiration}

CONTEXT (from prior tasks):
- Eligibility output from task 1: {taskResult:task1}
- Customer notification draft from task 2: {taskResult:task2}

Use the AUTHORITATIVE RESERVATION DATA as authoritative. Never ask for
reservation number, passenger details, price, reason, airline, route, or flight
date; they are already provided. If prior task context is unclear, still
produce a final resolution from the explicit reservation values above.
Never output bracket placeholders.

DECISION LOGIC (per KaibanJS HITL — see docs on externalValidationRequired):
- If the customer accepted the review card, cancel the booking, issue future flight credit per eligibility, and return confirmation + voucher-style references.
- If the customer denied the review card, do not cancel; produce an escalation brief and alternatives for a live agent.
- Look for denial language in the notification task result or feedback history: "declined", "denied", "do not cancel", "keep booking active".

FINAL ANSWER INSTRUCTIONS — You have no tools for this task. Do not emit an Action. KaibanJS requires your response to be a valid JSON object. Return exactly {"finalAnswer":"<Markdown resolution>"} and put all customer-visible content inside the finalAnswer string. The finalAnswer string must be rich Markdown. Do not use fenced code inside finalAnswer.

Use this exact Markdown structure:

# Resolution

**Outcome:** Cancelled with credit / Escalated to agent

## Customer Decision
Accepted / Denied, with one sentence of rationale.

## Confirmation
- Booking reference: ${inputs.bookingReference}
- Cancellation reference: Use CXL-${inputs.bookingReference} if accepted, or "Not cancelled" if denied.
- Credit voucher: Use FTC-${inputs.bookingReference} if accepted, or "Not issued" if denied.
- Credit amount issued: $${estimate.creditAmount} if accepted, or $0 if denied.
- Credit expiration: ${estimate.expiration} if accepted, or "N/A" if denied.

## Customer Message
Write the final message the customer can read directly.

## Internal Notes
Write concise airline-style operational notes.

## Next Steps
- <step>
- <step>
- <step>`;
}

// ─── Factory ───────────────────────────────────────────────────────────────────

export function createCancellationTeam(inputs: FlightInputs): Team {
  const eligibilityAgent = new Agent({
    type: 'ExternalCodingAgent',
    name: 'Eligibility Evaluator',
    role: 'Fare Rules & Cancellation Policy Specialist',
    goal: 'Accurately evaluate flight cancellation eligibility using real-time fare rule research',
    background:
      'Expert in airline fare rules powered by Claude Code CLI. Uses curl and Bash to research current policies from official airline sources.',
    codingBackend: 'claude-code',
    workspaceRoot: WORKSPACE_ROOT,
    timeoutMs: 600_000,
    claude: {
      useBare: true,
      allowedTools: 'Bash'
    }
    // ExternalCodingAgent — extended options (see KaibanJS ExternalCodingAgent docs).
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any);

  const notificationAgent = new Agent({
    name: 'Customer Notification Agent',
    role: 'Customer Service Communication Specialist',
    goal: 'Prepare clear, empathetic cancellation terms for customer review and decision',
    background:
      'Specialist in translating airline fare rules into customer-friendly communications with transparent terms.',
    maxIterations: 2,
    forceFinalAnswer: true
  });

  const resolutionAgent = new Agent({
    name: 'Resolution Agent',
    role: 'Reservation Cancellation & Resolution Specialist',
    goal: 'Execute the cancellation and issue future flight credit, or prepare a thorough escalation brief',
    background:
      'Senior specialist for finalizing airline cancellations. Processes credits and coordinates escalations to ensure complete resolution.',
    maxIterations: 2,
    forceFinalAnswer: true
  });

  const eligibilityTask = new Task({
    id: 'eligibilityTask',
    title: 'Evaluate Cancellation Eligibility',
    description: buildEligibilityDescription(inputs),
    expectedOutput:
      'Markdown eligibility report with status, credit amount, fees, conditions, and policy source',
    agent: eligibilityAgent
  });

  const notificationTask = new Task({
    id: 'notificationTask',
    title: 'Prepare Customer Notification',
    description: buildNotificationDescription(inputs),
    expectedOutput:
      'Markdown customer review card with credit details and accept/deny consequences',
    agent: notificationAgent,
    externalValidationRequired: true // ← HITL: pause for customer decision
  });

  const resolutionTask = new Task({
    id: 'resolutionTask',
    title: 'Finalize: issue credit or escalate',
    description: buildResolutionDescription(inputs),
    expectedOutput:
      'Markdown resolution with cancellation confirmation and credit details, or escalation brief with alternatives',
    agent: resolutionAgent
  });

  const teamEnv: Record<string, string> = {};
  if (process.env.ANTHROPIC_API_KEY)
    teamEnv.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
  if (process.env.OPENAI_API_KEY)
    teamEnv.OPENAI_API_KEY = process.env.OPENAI_API_KEY;

  return new Team({
    name: 'Flight Cancellation for Future Credit',
    agents: [eligibilityAgent, notificationAgent, resolutionAgent],
    tasks: [eligibilityTask, notificationTask, resolutionTask],
    ...(Object.keys(teamEnv).length ? { env: teamEnv } : {}),
    inputs: { ...inputs }
  });
}
