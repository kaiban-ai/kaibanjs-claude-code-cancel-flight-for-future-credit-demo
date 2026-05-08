export type AirlineCode = 'AA' | 'DL' | 'UA';
export type FareType =
  | 'Basic Economy'
  | 'Main Cabin'
  | 'Economy'
  | 'First Class'
  | 'Business';

export type CustomerDecision = 'ACCEPT' | 'REJECT';

export type WorkflowPhase =
  | 'IDLE'
  | 'EVALUATING'
  | 'AWAITING_DECISION'
  | 'RESOLVING'
  | 'COMPLETE'
  | 'ERROR';

export type AgentStatus = 'IDLE' | 'WORKING' | 'DONE' | 'ERROR';

export interface FlightInputs {
  airline: string;
  airlineCode: AirlineCode;
  flightNumber: string;
  origin: string;
  originCode: string;
  destination: string;
  destinationCode: string;
  fareType: FareType;
  passengerName: string;
  bookingReference: string;
  travelDate: string;
  ticketPrice: number;
}

export interface AgentState {
  id: string;
  name: string;
  role: string;
  icon: string;
  status: AgentStatus;
  taskTitle: string;
  taskResult: string | null;
  logs: string[];
  startedAt: string | null;
  completedAt: string | null;
}

export interface BoardState {
  phase: WorkflowPhase;
  sessionId: string | null;
  inputs: FlightInputs | null;
  agents: AgentState[];
  globalLogs: string[];
  notificationContent: string | null;
  finalSummary: string | null;
  error: string | null;
}

export interface SSEEvent {
  type:
    | 'AGENT_UPDATE'
    | 'LOG'
    | 'AWAITING_DECISION'
    | 'AWAITING_VALIDATION'
    | 'TEAM_COMPLETE'
    | 'WORKFLOW_COMPLETE'
    | 'ERROR'
    | 'HEARTBEAT'
    | 'SESSION_ID';
  agentId?: string;
  status?: AgentStatus | 'WORKING';
  taskResult?: string;
  log?: string;
  notification?: string;
  summary?: string;
  message?: string;
  sessionId?: string;
}

export interface EvaluateRequest {
  inputs: FlightInputs;
}

export interface ResolveRequest {
  sessionId: string;
  customerDecision: CustomerDecision;
  additionalNotes?: string;
}

export interface SessionData {
  id: string;
  inputs: FlightInputs;
  eligibilityResult: string | null;
  notificationResult: string | null;
  phase: WorkflowPhase;
  createdAt: Date;
}

export const PRESET_FLIGHTS: FlightInputs[] = [
  {
    airline: 'American Airlines',
    airlineCode: 'AA',
    flightNumber: 'AA 100',
    origin: 'New York (JFK)',
    originCode: 'JFK',
    destination: 'Los Angeles (LAX)',
    destinationCode: 'LAX',
    fareType: 'Basic Economy',
    passengerName: 'Sarah Johnson',
    bookingReference: 'AA7K2P9',
    travelDate: '2026-06-15',
    ticketPrice: 189,
  },
  {
    airline: 'Delta Air Lines',
    airlineCode: 'DL',
    flightNumber: 'DL 400',
    origin: 'Atlanta (ATL)',
    originCode: 'ATL',
    destination: 'Chicago (ORD)',
    destinationCode: 'ORD',
    fareType: 'Main Cabin',
    passengerName: 'Michael Chen',
    bookingReference: 'DL3MX7Q',
    travelDate: '2026-06-20',
    ticketPrice: 245,
  },
  {
    airline: 'United Airlines',
    airlineCode: 'UA',
    flightNumber: 'UA 500',
    origin: 'Chicago (ORD)',
    originCode: 'ORD',
    destination: 'San Francisco (SFO)',
    destinationCode: 'SFO',
    fareType: 'Economy',
    passengerName: 'Emily Rodriguez',
    bookingReference: 'UA9VB4R',
    travelDate: '2026-07-02',
    ticketPrice: 312,
  },
];
