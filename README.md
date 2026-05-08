# Kaiban AI — Cancel Flight for Future Credit Demo

A focused Next.js demo that shows how KaibanJS agents can automate an airline call-center workflow: canceling a reservation while preserving customer value as future flight credit.

This demo is based on Kaiban's use case: [AI Agents for Airlines: Automating Reservation Cancellation for Future Flight Credit](https://www.kaiban.io/use-cases/cancel-for-future-flight-credit).

Watch the demo video: [Automating Airline Flight Cancellations for Future Credit with KaibanJS + Claude Code](https://www.youtube.com/watch?v=wQdW6r_WjCk).

## What This Demo Shows

The use case is simple but operationally realistic:

1. A customer asks to cancel a flight and keep the value as future travel credit.
2. An AI agent evaluates cancellation eligibility, fare rules, fees, restrictions, and credit value.
3. A customer-facing review card explains the cancellation terms.
4. The workflow pauses for Human-in-the-Loop approval.
5. If accepted, the case is finalized with a simulated credit confirmation.
6. If declined, the booking stays active and the case is escalated.

The demo intentionally uses a simplified reservation model and three preset flights so the workflow is easy to run, record, and understand.

## Key Demo Goals

- Show KaibanJS orchestrating a multi-agent airline service workflow.
- Demonstrate `ExternalCodingAgent` delegating the eligibility task to Claude Code CLI.
- Make the customer decision point visible through HITL approval.
- Show how policy research, customer communication, and final resolution are split across specialized agents.
- Keep the UI compact enough for live demos and short walkthrough videos.

## Agent Team


| Agent                       | Implementation                          | Purpose                                                                                                                                                                       |
| --------------------------- | --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Eligibility Evaluator       | `ExternalCodingAgent` + Claude Code CLI | Researches airline policy sources with Bash/curl, handles blocked airline pages, applies curated fallback rules when needed, and calculates cancellation fee + future credit. |
| Customer Notification Agent | KaibanJS agent                          | Converts the eligibility result into a clear customer review card with terms, conditions, accept/decline consequences, and HITL pause.                                        |
| Resolution Agent            | KaibanJS agent                          | Finalizes the outcome after HITL: simulated cancellation and credit issuance if accepted, or escalation if declined.                                                          |


## Demo Flights

The demo ships with three preset cases:


| Flight | Route     | Fare          | Demo Policy Outcome                                                                              |
| ------ | --------- | ------------- | ------------------------------------------------------------------------------------------------ |
| AA 100 | JFK → LAX | Basic Economy | Conditional eligibility, $99 cancellation fee, remaining value as American Airlines Trip Credit. |
| DL 400 | ATL → ORD | Main Cabin    | Eligible, $0 cancellation fee, full value as Delta eCredit.                                      |
| UA 500 | ORD → SFO | Economy       | Eligible, $0 cancellation fee, full value as United future flight credit.                        |


## Architecture

```text
Browser UI
  |
  |  KaibanBoard + demo observability panel
  |  Flight form + preset reservations
  |
  |  POST /api/team/start
  v
Next.js API Route
  |
  |  Creates one KaibanJS team with 3 tasks
  |  Streams task updates with Server-Sent Events
  |
  v
KaibanJS Team
  |
  |-- Task 1: Eligibility Evaluator
  |     ExternalCodingAgent -> Claude Code CLI -> Bash/curl policy research
  |
  |-- Task 2: Customer Notification
  |     Review card + externalValidationRequired HITL pause
  |
  |-- Task 3: Resolution
        Simulated cancellation/credit or escalation

POST /api/team/validate resumes the workflow after the customer decision.
```

## UI Elements

- **Use case header:** A compact summary of the airline workflow being demonstrated.
- **Cancellation Request panel:** Select a preset flight and start the workflow.
- **Kaiban Board:** Shows agent/task movement across the workflow.
- **Task card descriptions:** Explain what each agent does and what the viewer should notice.
- **Demo Observability panel:** A lightweight companion panel that explains what is happening without duplicating board status.
- **HITL review card:** Presents the customer terms and accept/decline decision.

## Tech Stack

- [Next.js 16](https://nextjs.org/) App Router
- React 19
- Tailwind CSS v4
- [KaibanJS](https://kaibanjs.com/) 0.24.1
- `kaiban-board` 0.4.3
- Claude Code CLI through KaibanJS `ExternalCodingAgent`
- Server-Sent Events for live workflow updates
- `patch-package` for local compatibility patches

## Requirements

- Node.js 20+
- npm
- Claude Code CLI installed and available on `PATH`
- Anthropic API key for Claude Code

Install Claude Code CLI using the official Anthropic instructions or:

```bash
npm install -g @anthropic-ai/claude-code
```

Verify it is available:

```bash
claude --version
```

## Environment Setup

Create `.env.local` in the project root:

```bash
ANTHROPIC_API_KEY=your_anthropic_api_key
```

Optional:

```bash
KAIBAN_CLAUDE_CLI=/absolute/path/to/claude
```

Do not expose API keys with `NEXT_PUBLIC_*` variables. Claude Code execution happens server-side.

## Installation

```bash
npm install --force
```

The project uses `patch-package`; patches are applied automatically after install.

## Run The Demo

```bash
npm run dev
```

Open:

```text
http://localhost:3000
```

If port `3000` is busy, Next.js will print the alternate local URL.

## Demo Walkthrough

1. Select one of the preset flights in the left panel.
2. Click **Start AI Agent Workflow**.
3. Watch the Kaiban Board as each task progresses.
4. Open the task cards to inspect richer task descriptions and results.
5. Watch the Demo Observability panel for a compact explanation of the current step.
6. When the customer review card appears, inspect the cancellation terms.
7. Choose **Accept & Cancel** or **Decline**.
8. Review the final resolution output.

## Scripts


| Command         | Description                                           |
| --------------- | ----------------------------------------------------- |
| `npm run dev`   | Starts the local Next.js dev server.                  |
| `npm run build` | Builds the production app and runs TypeScript checks. |
| `npm run start` | Starts the production build.                          |
| `npm run lint`  | Runs ESLint.                                          |


## Project Structure

```text
src/
├── app/
│   ├── api/team/start/route.ts      # Starts the KaibanJS team and streams SSE updates
│   ├── api/team/validate/route.ts   # Handles HITL accept/decline validation
│   ├── globals.css                  # App and KaibanBoard sizing styles
│   ├── layout.tsx                   # App metadata and shell
│   └── page.tsx                     # Main demo layout
├── components/
│   ├── FlightForm.tsx               # Preset flights and request form
│   └── KaibanBoardConnector.tsx     # KaibanBoard bridge + demo observability panel
├── lib/
│   ├── active-teams.ts              # In-memory team/session registry for HITL resume
│   ├── remote-team-bridge.ts        # Client-side Team-shaped facade for kaiban-board
│   ├── sse-helpers.ts               # SSE utilities and error formatting
│   └── team/cancellation-team.ts    # Server-side KaibanJS team, agents, and task prompts
├── stubs/
│   └── empty.js                     # Client-side module stub
└── types/
    └── index.ts                     # Shared types and preset flight data
```

## Notes For Demo Operators

- The eligibility task depends on Claude Code CLI and may take longer than the other tasks.
- Airline websites can block or return JavaScript-only pages to `curl`; the demo includes curated fallback rules for the three preset flights so it remains stable.
- The demo simulates final cancellation and credit issuance. It does not connect to a live airline reservation system.
- HITL is implemented with KaibanJS `externalValidationRequired` behavior and resumed through `/api/team/validate`.
- The UI is optimized for clarity in demos, not for a production airline agent desktop.

## Production Considerations

This repository is a demo. A production version would usually add:

- Real reservation and ticketing integrations.
- Auth and tenant isolation.
- Durable workflow/session storage.
- Structured policy knowledge base with versioning.
- Auditable source citations and compliance logs.
- Real customer notification channels.
- Monitoring, retries, and observability pipelines.
