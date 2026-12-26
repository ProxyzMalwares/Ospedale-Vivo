export type CardiacRhythm =
  | 'SINUS'
  | 'VF'
  | 'PVT'
  | 'ASYSTOLE'
  | 'PEA'
  | 'BRADY'
  | 'SVT'
  | 'STEMI';

export type TriageCode = 'BIANCO' | 'VERDE' | 'GIALLO' | 'ROSSO';

export type ItemType =
  | 'monitor_ecg'
  | 'defibrillatore'
  | 'adrenalina'
  | 'amiodarone'
  | 'atropina'
  | 'adenosina'
  | 'morfina'
  | 'aspirina'
  | 'fisiologica'
  | 'ossigeno'
  | 'kit_trauma';

export type ItemCategory = 'device' | 'drug' | 'supply';

export interface ItemDef {
  id: ItemType;
  label: string;
  shortLabel: string;
  category: ItemCategory;
  color: string;
  dosage?: string;
  description: string;
}

export type PatientStatus =
  | 'WAITING_CHECKIN'
  | 'WALKING_TO_BED'
  | 'IN_BED'
  | 'STABILIZED'
  | 'DISCHARGED'
  | 'DECEASED';

export type PatientSpriteId = 'patient_male' | 'patient_female' | 'patient_elderly';

export type CaseCategory = 'CARDIAC' | 'TRAUMA' | 'RESPIRATORY';

export interface ClinicalCaseTemplate {
  id: string;
  title: string;
  category: CaseCategory;
  symptoms: string;
  visualCue: string;
  recommendedTriage: TriageCode;
  initialRhythm: CardiacRhythm;
  initialHr: number;
  initialSys: number;
  initialDia: number;
  initialSpo2: number;
  initialTemp: number;
  initialRr: number;
  hasPulse: boolean;
  needsEcg: boolean;
  needsDefib: boolean;
  requiredTreatments: ItemType[];
  deteriorationSeconds: number;
  prefersRoomType: 'shock' | 'trauma' | 'cardio' | 'medicina';
}

export interface Patient {
  id: string;
  name: string;
  age: number;
  sex: 'M' | 'F';
  sprite: PatientSpriteId;
  caseId: string;
  caseTitle: string;
  category: CaseCategory;
  symptoms: string;
  visualCue: string;
  recommendedTriage: TriageCode;
  assignedTriage: TriageCode | null;
  status: PatientStatus;
  bedId: string | null;
  queueSlot: number;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  facing: number; // -1 left, 1 right

  // Clinical vitals
  rhythm: CardiacRhythm;
  hr: number;
  bpSys: number;
  bpDia: number;
  spo2: number;
  temp: number;
  rr: number;
  hasPulse: boolean;

  // Monitoring & Equipment state
  ecgAttached: boolean;
  defibPlaced: boolean;
  oxygenGiven: boolean;
  traumaTreated: boolean;
  ivGiven: boolean;
  medsGiven: ItemType[];
  cprCount: number;
  lastCprAt: number;
  lastShockAt: number;
  lastAdrenalineAt: number;
  shockCount: number;
  wrongShockCount: number;
  arrestSeconds: number;
  stability: number; // 0..100
  checkedInBy: string | null;
  checkedInAt: number | null;
  arrivedAt: number;
  conditionNote: string;
  requiredTreatments: ItemType[];
  needsEcg: boolean;
  needsDefib: boolean;
  prefersRoomType: 'shock' | 'trauma' | 'cardio' | 'medicina';
  resolvedAt?: number;
  lastEventText?: string;
}

export type DoctorRole =
  | 'Medico di Urgenza'
  | 'Cardiologo'
  | 'Rianimatore'
  | 'Infermiere Triage';

export type ScrubColor = 'teal' | 'navy' | 'burgundy' | 'slate';

export interface Player {
  id: string;
  name: string;
  role: DoctorRole;
  scrubColor: ScrubColor;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: number;
  walking: boolean;
  heldItems: ItemType[];
  actionsCompleted: number;
  voiceEnabled?: boolean;
  voiceMuted?: boolean;
  accountUid?: string;
  badgeCount?: number;
  topTier?: 'none' | 'bronze' | 'silver' | 'gold';
}

export interface RoomDef {
  id: string;
  name: string;
  shortName: string;
  type: 'reception' | 'equipment' | 'pharmacy' | 'shock' | 'trauma' | 'cardio' | 'medicina' | 'nurses' | 'corridor';
  x: number;
  y: number;
  w: number;
  h: number;
  floorColor: string;
  accentColor: string;
  tileSize: number;
  subtitle: string;
}

export interface BedDef {
  id: string;
  roomNumber: string;
  label: string;
  roomId: string;
  roomType: 'shock' | 'trauma' | 'cardio' | 'medicina';
  x: number;
  y: number;
  w: number;
  h: number;
  interactX: number;
  interactY: number;
}

export interface StationDef {
  id: string;
  label: string;
  roomId: string;
  kind: 'equipment' | 'pharmacy';
  x: number;
  y: number;
  w: number;
  h: number;
  interactX: number;
  interactY: number;
  items: ItemType[];
}

export interface WallRect {
  x: number;
  y: number;
  w: number;
  h: number;
  isGlass?: boolean;
}

export interface EventLogEntry {
  id: string;
  timestamp: number;
  kind: 'info' | 'warning' | 'critical' | 'success';
  text: string;
}

export interface WorldSummary {
  id: string;
  name: string;
  description: string;
  isDefault: boolean;
  playerCount: number;
  maxPlayers: number;
  playerNames: string[];
  waitingPatients: number;
  activePatients: number;
  criticalPatients: number;
  savedPatients: number;
  score: number;
  createdAt: number;
}

export interface ChatMessage {
  id: string;
  playerId: string;
  playerName: string;
  role: DoctorRole;
  scrubColor: ScrubColor;
  text: string;
  timestamp: number;
  accountUid?: string;
}

export interface VoiceSignalPayload {
  kind: 'offer' | 'answer' | 'ice';
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
}

export interface WorldState {
  id: string;
  name: string;
  description: string;
  maxPlayers: number;
  score: number;
  savedCount: number;
  deceasedCount: number;
  players: Record<string, Player>;
  patients: Record<string, Patient>;
  logs: EventLogEntry[];
  chatMessages: ChatMessage[];
  tick: number;
  createdAt: number;
}

// WebSocket Protocol Messages
export type ClientMessage =
  | { type: 'lobby:subscribe' }
  | {
      type: 'world:create';
      worldName: string;
      description?: string;
      maxPlayers?: number;
      playerName: string;
      role: DoctorRole;
      scrubColor: ScrubColor;
      accountUid?: string;
      badgeCount?: number;
      topTier?: 'none' | 'bronze' | 'silver' | 'gold';
    }
  | {
      type: 'world:join';
      worldId: string;
      playerName: string;
      role: DoctorRole;
      scrubColor: ScrubColor;
      accountUid?: string;
      badgeCount?: number;
      topTier?: 'none' | 'bronze' | 'silver' | 'gold';
    }
  | { type: 'world:leave' }
  | {
      type: 'player:move';
      x: number;
      y: number;
      facing: number;
      walking: boolean;
    }
  | { type: 'item:pickup'; item: ItemType; stationId: string }
  | { type: 'item:drop'; slotIndex: number }
  | {
      type: 'patient:checkin';
      patientId: string;
      triage: TriageCode;
      bedId: string;
    }
  | { type: 'patient:attach_ecg'; patientId: string }
  | { type: 'patient:place_defib'; patientId: string }
  | { type: 'patient:defib_shock'; patientId: string; energy: number }
  | { type: 'patient:cpr'; patientId: string }
  | { type: 'patient:use_item'; patientId: string; item: ItemType }
  | { type: 'patient:discharge'; patientId: string }
  | { type: 'chat:send'; text: string }
  | { type: 'voice:state'; enabled: boolean; muted: boolean }
  | { type: 'voice:signal'; targetPlayerId: string; signal: VoiceSignalPayload }
  | {
      type: 'account:update';
      accountUid?: string;
      displayName?: string;
      role?: DoctorRole;
      scrubColor?: ScrubColor;
      badgeCount?: number;
      topTier?: 'none' | 'bronze' | 'silver' | 'gold';
    };

export type ServerMessage =
  | { type: 'worlds:list'; worlds: WorldSummary[] }
  | { type: 'world:joined'; worldId: string; playerId: string; state: WorldState }
  | { type: 'world:left' }
  | { type: 'world:state'; state: WorldState }
  | { type: 'player:moved'; playerId: string; x: number; y: number; facing: number; walking: boolean }
  | { type: 'player:joined'; player: Player }
  | { type: 'player:left'; playerId: string }
  | {
      type: 'player:account';
      playerId: string;
      accountUid?: string;
      name: string;
      role: DoctorRole;
      scrubColor: ScrubColor;
      badgeCount?: number;
      topTier?: 'none' | 'bronze' | 'silver' | 'gold';
    }
  | { type: 'world:event'; entry: EventLogEntry }
  | { type: 'chat:message'; message: ChatMessage }
  | { type: 'voice:state'; playerId: string; enabled: boolean; muted: boolean }
  | { type: 'voice:signal'; fromPlayerId: string; signal: VoiceSignalPayload }
  | { type: 'error'; message: string };
