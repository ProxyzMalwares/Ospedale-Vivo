import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { randomUUID } from 'crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import {
  AMBULANCE_ENTRY,
  BEDS,
  CLINICAL_CASES,
  DEFAULT_WORLDS,
  ITALIAN_ELDERLY_NAMES,
  ITALIAN_FEMALE_NAMES,
  ITALIAN_MALE_NAMES,
  ITEMS,
  MAX_HELD_ITEMS,
  PLAYER_SPAWN,
  RECEPTION_QUEUE_SLOTS,
  RHYTHM_INFO,
  STATIONS,
  TRIAGE_INFO,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from './src/shared/hospitalData.ts';
import type {
  ChatMessage,
  ClientMessage,
  DoctorRole,
  EventLogEntry,
  ItemType,
  Patient,
  PatientSpriteId,
  Player,
  ScrubColor,
  ServerMessage,
  TriageCode,
  WorldState,
  WorldSummary,
} from './src/shared/types.ts';

interface ManagedWorld {
  state: WorldState;
  isDefault: boolean;
  lastEmptyAt: number | null;
  clients: Set<WebSocket>;
  nextSpawnTick: number;
}

interface SocketMeta {
  id: string;
  worldId: string | null;
  playerId: string | null;
  inLobby: boolean;
  lastChatAt?: number;
}

const PORT = Number(process.env.PORT) || 3000;
const worlds = new Map<string, ManagedWorld>();
const socketMeta = new WeakMap<WebSocket, SocketMeta>();
const allSockets = new Set<WebSocket>();

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function randChoice<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function makeLog(kind: EventLogEntry['kind'], text: string): EventLogEntry {
  return {
    id: randomUUID(),
    timestamp: Date.now(),
    kind,
    text,
  };
}

function pushLog(world: ManagedWorld, kind: EventLogEntry['kind'], text: string) {
  const entry = makeLog(kind, text);
  world.state.logs.unshift(entry);
  if (world.state.logs.length > 24) {
    world.state.logs.length = 24;
  }
  broadcastToWorld(world, { type: 'world:event', entry });
}

function createPatientEntity(world: ManagedWorld, queueSlot: number, forceCaseId?: string): Patient {
  const tpl =
    (forceCaseId ? CLINICAL_CASES.find((c) => c.id === forceCaseId) : undefined) ||
    randChoice(CLINICAL_CASES);

  const sprites: PatientSpriteId[] = ['patient_male', 'patient_female', 'patient_elderly'];
  const sprite =
    tpl.id === 'asystole_arrest' || tpl.id === 'stemi_infarction'
      ? Math.random() < 0.55
        ? 'patient_elderly'
        : 'patient_male'
      : randChoice(sprites);

  let name = '';
  let sex: 'M' | 'F' = 'M';
  let age = 45;
  if (sprite === 'patient_female') {
    name = randChoice(ITALIAN_FEMALE_NAMES);
    sex = 'F';
    age = 26 + Math.floor(Math.random() * 28);
  } else if (sprite === 'patient_elderly') {
    name = randChoice(ITALIAN_ELDERLY_NAMES);
    sex = 'M';
    age = 68 + Math.floor(Math.random() * 20);
  } else {
    name = randChoice(ITALIAN_MALE_NAMES);
    sex = 'M';
    age = 34 + Math.floor(Math.random() * 26);
  }

  const slotPos = RECEPTION_QUEUE_SLOTS[queueSlot] || RECEPTION_QUEUE_SLOTS[0];

  const isArrest = RHYTHM_INFO[tpl.initialRhythm].arrest;

  return {
    id: `pat-${randomUUID().slice(0, 8)}`,
    name,
    age,
    sex,
    sprite,
    caseId: tpl.id,
    caseTitle: tpl.title,
    category: tpl.category,
    symptoms: tpl.symptoms,
    visualCue: tpl.visualCue,
    recommendedTriage: tpl.recommendedTriage,
    assignedTriage: null,
    status: 'WAITING_CHECKIN',
    bedId: null,
    queueSlot,
    x: AMBULANCE_ENTRY.x + (queueSlot - 1) * 28,
    y: AMBULANCE_ENTRY.y - 40,
    targetX: slotPos.x,
    targetY: slotPos.y,
    facing: 1,
    rhythm: tpl.initialRhythm,
    hr: tpl.initialHr,
    bpSys: tpl.initialSys,
    bpDia: tpl.initialDia,
    spo2: tpl.initialSpo2,
    temp: tpl.initialTemp,
    rr: tpl.initialRr,
    hasPulse: tpl.hasPulse,
    ecgAttached: false,
    defibPlaced: false,
    oxygenGiven: false,
    traumaTreated: false,
    ivGiven: false,
    medsGiven: [],
    cprCount: 0,
    lastCprAt: 0,
    lastShockAt: 0,
    lastAdrenalineAt: 0,
    shockCount: 0,
    wrongShockCount: 0,
    arrestSeconds: 0,
    stability: isArrest ? 46 : tpl.category === 'TRAUMA' ? 68 : 74,
    checkedInBy: null,
    checkedInAt: null,
    arrivedAt: Date.now(),
    conditionNote: 'In attesa di check-in manuale in Accettazione.',
    requiredTreatments: [...tpl.requiredTreatments],
    needsEcg: tpl.needsEcg,
    needsDefib: tpl.needsDefib,
    prefersRoomType: tpl.prefersRoomType,
  };
}

function seedInitialPatients(world: ManagedWorld) {
  // Always have 2 patients waiting for MANUAL check-in at Reception
  const p1 = createPatientEntity(world, 0, 'vf_arrest');
  p1.x = RECEPTION_QUEUE_SLOTS[0].x;
  p1.y = RECEPTION_QUEUE_SLOTS[0].y;
  world.state.patients[p1.id] = p1;

  const p2 = createPatientEntity(world, 1, 'stemi_infarction');
  p2.x = RECEPTION_QUEUE_SLOTS[1].x;
  p2.y = RECEPTION_QUEUE_SLOTS[1].y;
  world.state.patients[p2.id] = p2;
}

function createWorld(
  id: string,
  name: string,
  description: string,
  maxPlayers = 8,
  isDefault = false
): ManagedWorld {
  const world: ManagedWorld = {
    state: {
      id,
      name: name.trim().slice(0, 48) || 'Ospedale Turno Nuovo',
      description:
        description.trim().slice(0, 120) ||
        'Pronto soccorso con check-in manuale, stanze attrezzate e monitor ECG.',
      maxPlayers: clamp(Math.floor(maxPlayers) || 8, 2, 16),
      score: 0,
      savedCount: 0,
      deceasedCount: 0,
      players: {},
      patients: {},
      logs: [
        makeLog(
          'info',
          'Turno avviato. Recati in Accettazione per effettuare il check-in manuale dei pazienti in coda.'
        ),
      ],
      chatMessages: [],
      tick: 0,
      createdAt: Date.now(),
    },
    isDefault,
    lastEmptyAt: Date.now(),
    clients: new Set(),
    nextSpawnTick: 18,
  };

  seedInitialPatients(world);
  worlds.set(id, world);
  return world;
}

for (const def of DEFAULT_WORLDS) {
  createWorld(def.id, def.name, def.description, def.maxPlayers, true);
}

function buildWorldSummaries(): WorldSummary[] {
  const list: WorldSummary[] = [];
  for (const w of worlds.values()) {
    const patients = Object.values(w.state.patients);
    const waitingPatients = patients.filter((p) => p.status === 'WAITING_CHECKIN').length;
    const activePatients = patients.filter(
      (p) => p.status === 'IN_BED' || p.status === 'WALKING_TO_BED' || p.status === 'STABILIZED'
    ).length;
    const criticalPatients = patients.filter(
      (p) =>
        (p.status === 'IN_BED' || p.status === 'WALKING_TO_BED' || p.status === 'WAITING_CHECKIN') &&
        (RHYTHM_INFO[p.rhythm].arrest || p.stability < 40)
    ).length;
    const players = Object.values(w.state.players);
    list.push({
      id: w.state.id,
      name: w.state.name,
      description: w.state.description,
      isDefault: w.isDefault,
      playerCount: players.length,
      maxPlayers: w.state.maxPlayers,
      playerNames: players.map((p) => p.name),
      waitingPatients,
      activePatients,
      criticalPatients,
      savedPatients: w.state.savedCount,
      score: w.state.score,
      createdAt: w.state.createdAt,
    });
  }
  // Sort: populated worlds first, then default wards, then newest
  list.sort((a, b) => {
    if (b.playerCount !== a.playerCount) return b.playerCount - a.playerCount;
    if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
    return b.createdAt - a.createdAt;
  });
  return list;
}

function sendJson(ws: WebSocket, msg: ServerMessage) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function broadcastToWorld(world: ManagedWorld, msg: ServerMessage, exclude?: WebSocket) {
  const payload = JSON.stringify(msg);
  for (const client of world.clients) {
    if (client !== exclude && client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  }
}

function findPlayerSocket(world: ManagedWorld, targetPlayerId: string): WebSocket | null {
  for (const client of world.clients) {
    const m = socketMeta.get(client);
    if (m?.playerId === targetPlayerId && client.readyState === WebSocket.OPEN) {
      return client;
    }
  }
  return null;
}

function broadcastWorldsList() {
  const payload = JSON.stringify({
    type: 'worlds:list',
    worlds: buildWorldSummaries(),
  } satisfies ServerMessage);
  for (const ws of allSockets) {
    const meta = socketMeta.get(ws);
    if (meta?.inLobby && ws.readyState === WebSocket.OPEN) {
      ws.send(payload);
    }
  }
}

function leaveCurrentWorld(ws: WebSocket) {
  const meta = socketMeta.get(ws);
  if (!meta || !meta.worldId || !meta.playerId) return;

  const world = worlds.get(meta.worldId);
  if (world) {
    const departing = world.state.players[meta.playerId];
    delete world.state.players[meta.playerId];
    world.clients.delete(ws);
    if (departing) {
      broadcastToWorld(world, { type: 'player:left', playerId: meta.playerId });
      pushLog(world, 'info', `${departing.name} ha terminato il turno.`);
    }
    if (world.clients.size === 0) {
      world.lastEmptyAt = Date.now();
    }
  }

  meta.worldId = null;
  meta.playerId = null;
  meta.inLobby = true;
  sendJson(ws, { type: 'world:left' });
  broadcastWorldsList();
}

function sanitizeAccountUid(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 128) return undefined;
  return /^[a-zA-Z0-9_-]+$/.test(trimmed) ? trimmed : undefined;
}

function sanitizeBadgeCount(raw: unknown): number | undefined {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return undefined;
  return Math.max(0, Math.min(12, Math.floor(raw)));
}

function sanitizeTopTier(raw: unknown): 'none' | 'bronze' | 'silver' | 'gold' | undefined {
  return raw === 'none' || raw === 'bronze' || raw === 'silver' || raw === 'gold'
    ? raw
    : undefined;
}

function joinWorld(
  ws: WebSocket,
  world: ManagedWorld,
  playerName: string,
  role: DoctorRole,
  scrubColor: ScrubColor,
  accountMeta?: {
    accountUid?: string;
    badgeCount?: number;
    topTier?: 'none' | 'bronze' | 'silver' | 'gold';
  }
) {
  const meta = socketMeta.get(ws);
  if (!meta) return;

  if (Object.keys(world.state.players).length >= world.state.maxPlayers) {
    sendJson(ws, { type: 'error', message: 'Questo ospedale ha raggiunto il numero massimo di medici.' });
    return;
  }

  if (meta.worldId) {
    leaveCurrentWorld(ws);
  }

  const playerId = `doc-${randomUUID().slice(0, 8)}`;
  const safeName = (playerName || '').trim().slice(0, 24) || 'Dott. Rossi';
  const playerCount = Object.keys(world.state.players).length;
  const offsetAngle = (playerCount * 1.4) % (Math.PI * 2);

  const safeUid = sanitizeAccountUid(accountMeta?.accountUid);
  const safeBadgeCount = sanitizeBadgeCount(accountMeta?.badgeCount);
  const safeTopTier = sanitizeTopTier(accountMeta?.topTier);

  const player: Player = {
    id: playerId,
    name: safeName,
    role,
    scrubColor,
    x: PLAYER_SPAWN.x + Math.cos(offsetAngle) * 44,
    y: PLAYER_SPAWN.y + Math.sin(offsetAngle) * 28,
    vx: 0,
    vy: 0,
    facing: 1,
    walking: false,
    heldItems: [],
    actionsCompleted: 0,
    voiceEnabled: false,
    voiceMuted: false,
    ...(safeUid ? { accountUid: safeUid } : {}),
    ...(safeBadgeCount !== undefined ? { badgeCount: safeBadgeCount } : {}),
    ...(safeTopTier ? { topTier: safeTopTier } : {}),
  };

  world.state.players[playerId] = player;
  world.clients.add(ws);
  world.lastEmptyAt = null;
  meta.worldId = world.state.id;
  meta.playerId = playerId;
  meta.inLobby = false;

  sendJson(ws, {
    type: 'world:joined',
    worldId: world.state.id,
    playerId,
    state: world.state,
  });

  broadcastToWorld(world, { type: 'player:joined', player }, ws);
  pushLog(world, 'info', `${player.name} (${player.role}) è entrato in turno.`);
  broadcastWorldsList();
}

function getBedOccupiedBy(world: ManagedWorld, bedId: string): Patient | undefined {
  return Object.values(world.state.patients).find(
    (p) =>
      p.bedId === bedId &&
      (p.status === 'WALKING_TO_BED' || p.status === 'IN_BED' || p.status === 'STABILIZED')
  );
}

function checkPatientStabilization(world: ManagedWorld, patient: Patient): boolean {
  if (patient.status !== 'IN_BED') return false;
  if (RHYTHM_INFO[patient.rhythm].arrest || !patient.hasPulse) return false;
  if (patient.rhythm !== 'SINUS') return false;

  // Check core treatments by category
  const hasO2 = !patient.requiredTreatments.includes('ossigeno') || patient.oxygenGiven;
  const hasTrauma = !patient.requiredTreatments.includes('kit_trauma') || patient.traumaTreated;
  const hasIv = !patient.requiredTreatments.includes('fisiologica') || patient.ivGiven;
  const hasEcg = !patient.needsEcg || patient.ecgAttached;
  const hasAspirin =
    !patient.requiredTreatments.includes('aspirina') || patient.medsGiven.includes('aspirina');
  const hasMorphine =
    !patient.requiredTreatments.includes('morfina') || patient.medsGiven.includes('morfina');

  if (hasO2 && hasTrauma && hasIv && hasEcg && hasAspirin && hasMorphine) {
    patient.stability = Math.max(patient.stability, 88);
    patient.spo2 = Math.max(patient.spo2, 97);
    patient.bpSys = Math.max(patient.bpSys, 118);
    patient.bpDia = Math.max(patient.bpDia, 76);
    patient.hr = clamp(patient.hr || 78, 66, 94);
    patient.rr = 16;
    patient.status = 'STABILIZED';
    patient.conditionNote = 'Paziente stabilizzato! Pronto per la dimissione o il trasferimento.';
    world.state.score += 120;
    pushLog(world, 'success', `${patient.name} è ora STABILIZZATO e pronto alla dimissione.`);
    return true;
  }
  return false;
}

function handleWorldMessage(ws: WebSocket, msg: ClientMessage) {
  const meta = socketMeta.get(ws);
  if (!meta) return;

  if (msg.type === 'lobby:subscribe') {
    meta.inLobby = true;
    sendJson(ws, { type: 'worlds:list', worlds: buildWorldSummaries() });
    return;
  }

  if (msg.type === 'world:create') {
    const id = `hosp-${randomUUID().slice(0, 6)}`;
    const world = createWorld(
      id,
      msg.worldName,
      msg.description || 'Turno ospedaliero multiplayer creato da un giocatore.',
      msg.maxPlayers || 8,
      false
    );
    joinWorld(ws, world, msg.playerName, msg.role, msg.scrubColor, {
      accountUid: msg.accountUid,
      badgeCount: msg.badgeCount,
      topTier: msg.topTier,
    });
    return;
  }

  if (msg.type === 'world:join') {
    const world = worlds.get(msg.worldId);
    if (!world) {
      sendJson(ws, { type: 'error', message: 'Mondo ospedaliero non trovato o chiuso.' });
      sendJson(ws, { type: 'worlds:list', worlds: buildWorldSummaries() });
      return;
    }
    joinWorld(ws, world, msg.playerName, msg.role, msg.scrubColor, {
      accountUid: msg.accountUid,
      badgeCount: msg.badgeCount,
      topTier: msg.topTier,
    });
    return;
  }

  if (msg.type === 'world:leave') {
    leaveCurrentWorld(ws);
    return;
  }

  if (!meta.worldId || !meta.playerId) return;
  const world = worlds.get(meta.worldId);
  if (!world) return;
  const player = world.state.players[meta.playerId];
  if (!player) return;

  switch (msg.type) {
    case 'player:move': {
      player.x = clamp(Number(msg.x) || player.x, 76, WORLD_WIDTH - 76);
      player.y = clamp(Number(msg.y) || player.y, 76, WORLD_HEIGHT - 76);
      player.facing = msg.facing < 0 ? -1 : 1;
      player.walking = Boolean(msg.walking);
      broadcastToWorld(
        world,
        {
          type: 'player:moved',
          playerId: player.id,
          x: player.x,
          y: player.y,
          facing: player.facing,
          walking: player.walking,
        },
        ws
      );
      return;
    }

    case 'item:pickup': {
      const station = STATIONS.find((s) => s.id === msg.stationId);
      if (!station || !station.items.includes(msg.item)) return;
      if (player.heldItems.length >= MAX_HELD_ITEMS) {
        sendJson(ws, {
          type: 'error',
          message: 'Mani occupate (massimo 2 presidi/farmaci). Rilascia un oggetto prima di prenderne un altro.',
        });
        return;
      }
      player.heldItems.push(msg.item);
      broadcastToWorld(world, { type: 'world:state', state: world.state });
      return;
    }

    case 'item:drop': {
      if (msg.slotIndex >= 0 && msg.slotIndex < player.heldItems.length) {
        player.heldItems.splice(msg.slotIndex, 1);
        broadcastToWorld(world, { type: 'world:state', state: world.state });
      }
      return;
    }

    case 'patient:checkin': {
      const patient = world.state.patients[msg.patientId];
      if (!patient || patient.status !== 'WAITING_CHECKIN') {
        sendJson(ws, { type: 'error', message: 'Paziente già accettato o non presente in coda.' });
        return;
      }
      const bed = BEDS.find((b) => b.id === msg.bedId);
      if (!bed) {
        sendJson(ws, { type: 'error', message: 'Letto selezionato non valido.' });
        return;
      }
      if (getBedOccupiedBy(world, bed.id)) {
        sendJson(ws, { type: 'error', message: `Il ${bed.label} è già occupato.` });
        return;
      }

      const triage = msg.triage as TriageCode;
      patient.assignedTriage = triage;
      patient.bedId = bed.id;
      patient.status = 'WALKING_TO_BED';
      patient.checkedInBy = player.name;
      patient.checkedInAt = Date.now();
      patient.targetX = bed.x + bed.w / 2;
      patient.targetY = bed.y + bed.h / 2;
      patient.conditionNote = `Check-in completato (${TRIAGE_INFO[triage].short}). Trasferimento verso ${bed.label}...`;
      player.actionsCompleted += 1;

      const triageMatch = triage === patient.recommendedTriage;
      const roomMatch = bed.roomType === patient.prefersRoomType;
      const pts = (triageMatch ? 60 : 20) + (roomMatch ? 30 : 0);
      world.state.score += pts;

      // Re-compact waiting queue slots
      const waiting = Object.values(world.state.patients)
        .filter((p) => p.status === 'WAITING_CHECKIN')
        .sort((a, b) => a.arrivedAt - b.arrivedAt);
      waiting.forEach((wp, idx) => {
        wp.queueSlot = idx;
        const pos = RECEPTION_QUEUE_SLOTS[idx] || RECEPTION_QUEUE_SLOTS[0];
        wp.targetX = pos.x;
        wp.targetY = pos.y;
      });

      const note =
        triageMatch
          ? `Triage ${TRIAGE_INFO[triage].short} corretto!`
          : `Triage assegnato: ${TRIAGE_INFO[triage].short} (consigliato ${TRIAGE_INFO[patient.recommendedTriage].short}).`;

      pushLog(
        world,
        patient.recommendedTriage === 'ROSSO' ? 'warning' : 'info',
        `${player.name} ha accettato ${patient.name} → ${bed.label}. ${note}`
      );
      broadcastToWorld(world, { type: 'world:state', state: world.state });
      broadcastWorldsList();
      return;
    }

    case 'patient:attach_ecg': {
      const patient = world.state.patients[msg.patientId];
      if (!patient || patient.status !== 'IN_BED') return;
      if (patient.ecgAttached) return;

      const idx = player.heldItems.indexOf('monitor_ecg');
      if (idx === -1) {
        sendJson(ws, {
          type: 'error',
          message: 'Devi prima prendere un Monitor ECG dalla Sala Attrezzature.',
        });
        return;
      }
      player.heldItems.splice(idx, 1);
      patient.ecgAttached = true;
      player.actionsCompleted += 1;
      world.state.score += 50;

      const rInfo = RHYTHM_INFO[patient.rhythm];
      patient.conditionNote = `Monitor ECG collegato: rilevato ${rInfo.label}.`;
      pushLog(
        world,
        rInfo.arrest ? 'critical' : rInfo.shockable ? 'critical' : 'info',
        `${player.name} ha collegato l’ECG a ${patient.name}: ${rInfo.label}.`
      );
      checkPatientStabilization(world, patient);
      broadcastToWorld(world, { type: 'world:state', state: world.state });
      return;
    }

    case 'patient:place_defib': {
      const patient = world.state.patients[msg.patientId];
      if (!patient || patient.status !== 'IN_BED') return;
      if (patient.defibPlaced) return;

      const idx = player.heldItems.indexOf('defibrillatore');
      if (idx === -1) {
        sendJson(ws, {
          type: 'error',
          message: 'Devi prima prendere il Defibrillatore dalla Sala Attrezzature.',
        });
        return;
      }
      player.heldItems.splice(idx, 1);
      patient.defibPlaced = true;
      player.actionsCompleted += 1;
      world.state.score += 40;
      pushLog(world, 'info', `${player.name} ha posizionato il Defibrillatore al letto di ${patient.name}.`);
      broadcastToWorld(world, { type: 'world:state', state: world.state });
      return;
    }

    case 'patient:cpr': {
      const patient = world.state.patients[msg.patientId];
      if (!patient || patient.status !== 'IN_BED') return;

      const now = Date.now();
      if (now - patient.lastCprAt < 250) return; // gentle anti-spam
      patient.lastCprAt = now;
      patient.cprCount += 1;

      if (RHYTHM_INFO[patient.rhythm].arrest) {
        patient.stability = clamp(patient.stability + 3.2, 0, 100);
        patient.spo2 = clamp(patient.spo2 + 1.2, 50, 96);
        patient.arrestSeconds = Math.max(0, patient.arrestSeconds - 1.5);

        const hadAdrenaline = patient.medsGiven.includes('adrenalina');
        const hadIv = patient.ivGiven;

        // Asystole / PEA can achieve ROSC with sustained CPR + Adrenaline (+ IV fluid for PEA)
        if (patient.rhythm === 'ASYSTOLE' && hadAdrenaline && patient.cprCount >= 8) {
          patient.rhythm = Math.random() < 0.65 ? 'SINUS' : 'VF';
          if (patient.rhythm === 'SINUS') {
            patient.hasPulse = true;
            patient.hr = 82;
            patient.bpSys = 104;
            patient.bpDia = 66;
            patient.rr = 14;
            patient.spo2 = 90;
            patient.stability = Math.max(patient.stability, 68);
            world.state.score += 200;
            pushLog(world, 'success', `ROSC! ${patient.name} ha recuperato il Ritmo Sinusale con RCP + Adrenalina!`);
            checkPatientStabilization(world, patient);
          } else {
            patient.conditionNote = 'Asistolia convertita in Fibrillazione Ventricolare! Ora è DEFIBRILLABILE!';
            pushLog(world, 'warning', `${patient.name} passato da Asistolia a FV! Usare subito il Defibrillatore!`);
          }
        } else if (patient.rhythm === 'PEA' && hadAdrenaline && hadIv && patient.cprCount >= 7) {
          patient.rhythm = 'SINUS';
          patient.hasPulse = true;
          patient.hr = 88;
          patient.bpSys = 108;
          patient.bpDia = 68;
          patient.rr = 15;
          patient.spo2 = 92;
          patient.stability = Math.max(patient.stability, 70);
          world.state.score += 200;
          pushLog(world, 'success', `ROSC! ${patient.name} ha ripreso circolo e polso dopo RCP + Adrenalina + Fisiologica!`);
          checkPatientStabilization(world, patient);
        }
      }

      broadcastToWorld(world, { type: 'world:state', state: world.state });
      return;
    }

    case 'patient:defib_shock': {
      const patient = world.state.patients[msg.patientId];
      if (!patient || patient.status !== 'IN_BED') return;
      if (!patient.ecgAttached) {
        sendJson(ws, { type: 'error', message: 'Collega prima il Monitor ECG per identificare il ritmo!' });
        return;
      }
      const holdingDefib = player.heldItems.includes('defibrillatore');
      if (!patient.defibPlaced && !holdingDefib) {
        sendJson(ws, { type: 'error', message: 'Posiziona prima il Defibrillatore vicino al paziente!' });
        return;
      }

      const energy = clamp(Number(msg.energy) || 200, 100, 360);
      patient.shockCount += 1;
      patient.lastShockAt = Date.now();
      player.actionsCompleted += 1;

      if (RHYTHM_INFO[patient.rhythm].shockable) {
        // VF or pVT!
        const hasAdr = patient.medsGiven.includes('adrenalina');
        const hasAmio = patient.medsGiven.includes('amiodarone');
        const hasCpr = patient.cprCount >= 3;
        let successChance = energy >= 200 ? 0.52 : energy >= 150 ? 0.42 : 0.25;
        if (hasAdr) successChance += 0.22;
        if (hasAmio) successChance += 0.22;
        if (hasCpr) successChance += 0.14;

        if (Math.random() < successChance || patient.shockCount >= 3) {
          patient.rhythm = 'SINUS';
          patient.hasPulse = true;
          patient.hr = 84 + Math.floor(Math.random() * 14);
          patient.bpSys = 108;
          patient.bpDia = 68;
          patient.rr = 14;
          patient.spo2 = Math.max(patient.spo2, 91);
          patient.stability = clamp(patient.stability + 34, 0, 100);
          patient.conditionNote = `Scarica efficace (${energy}J)! Ritmo Sinusale ripristinato. Completare stabilizzazione.`;
          world.state.score += 220;
          pushLog(
            world,
            'success',
            `${player.name} ha defibrillato ${patient.name} (${energy}J): Ritmo Sinusale ripristinato!`
          );
          checkPatientStabilization(world, patient);
        } else {
          patient.stability = clamp(patient.stability + 4, 0, 100);
          patient.conditionNote = `Ritmo ancora refrattario dopo ${energy}J. Continuare RCP e somministrare Adrenalina / Amiodarone!`;
          pushLog(
            world,
            'warning',
            `Scarica ${energy}J su ${patient.name}: aritmia persistente. Eseguire RCP e farmaci antiaritmici!`
          );
        }
      } else {
        // WRONG SHOCK (Asystole, PEA, Sinus, Brady, etc.)
        patient.wrongShockCount += 1;
        patient.stability = clamp(patient.stability - 18, 0, 100);
        world.state.score = Math.max(0, world.state.score - 80);

        if (patient.rhythm === 'ASYSTOLE' || patient.rhythm === 'PEA') {
          patient.conditionNote = `ERRORE CLINICO: ${RHYTHM_INFO[patient.rhythm].short} NON è defibrillabile! Usare RCP + Adrenalina.`;
          pushLog(
            world,
            'critical',
            `${player.name}: scarica inappropriata su ${RHYTHM_INFO[patient.rhythm].short} (${patient.name})! NON defibrillare!`
          );
        } else if (patient.rhythm === 'SINUS' || patient.rhythm === 'STEMI') {
          patient.rhythm = 'VF';
          patient.hasPulse = false;
          patient.hr = 0;
          patient.bpSys = 0;
          patient.bpDia = 0;
          patient.conditionNote = 'Scarica su ritmo organizzato: indotta Fibrillazione Ventricolare!';
          pushLog(
            world,
            'critical',
            `ATTENZIONE! Scarica inappropriata su ${patient.name}: indotta FV!`
          );
        } else {
          patient.conditionNote = 'Scarica non indicata per questo ritmo: verificare terapia farmacologica.';
          pushLog(world, 'warning', `Scarica non indicata somministrata a ${patient.name}.`);
        }
      }

      broadcastToWorld(world, { type: 'world:state', state: world.state });
      return;
    }

    case 'patient:use_item': {
      const patient = world.state.patients[msg.patientId];
      if (!patient || patient.status !== 'IN_BED') return;

      const idx = player.heldItems.indexOf(msg.item);
      if (idx === -1) {
        sendJson(ws, {
          type: 'error',
          message: `Non stai trasportando ${ITEMS[msg.item].label}.`,
        });
        return;
      }

      if (msg.item === 'monitor_ecg') {
        handleWorldMessage(ws, { type: 'patient:attach_ecg', patientId: patient.id });
        return;
      }
      if (msg.item === 'defibrillatore') {
        handleWorldMessage(ws, { type: 'patient:place_defib', patientId: patient.id });
        return;
      }

      player.heldItems.splice(idx, 1);
      player.actionsCompleted += 1;
      const itemLabel = ITEMS[msg.item].shortLabel;

      if (!patient.medsGiven.includes(msg.item)) {
        patient.medsGiven.push(msg.item);
      }

      switch (msg.item) {
        case 'ossigeno': {
          patient.oxygenGiven = true;
          patient.spo2 = clamp(patient.spo2 + 16, 0, 99);
          patient.stability = clamp(patient.stability + 12, 0, 100);
          patient.conditionNote = 'Ossigenoterapia avviata: saturazione in risalita.';
          world.state.score += 45;
          pushLog(world, 'info', `${player.name} ha applicato Ossigeno O2 a ${patient.name}.`);
          break;
        }
        case 'kit_trauma': {
          patient.traumaTreated = true;
          patient.stability = clamp(patient.stability + 18, 0, 100);
          patient.bpSys = clamp(patient.bpSys + 14, 0, 126);
          patient.bpDia = clamp(patient.bpDia + 10, 0, 82);
          patient.conditionNote = 'Emorragia controllata e ferite medicate con Kit Trauma.';
          world.state.score += 65;
          pushLog(world, 'success', `${player.name} ha trattato il trauma di ${patient.name}.`);
          break;
        }
        case 'fisiologica': {
          patient.ivGiven = true;
          patient.bpSys = clamp(patient.bpSys + (patient.hasPulse ? 18 : 0), 0, 126);
          patient.bpDia = clamp(patient.bpDia + (patient.hasPulse ? 12 : 0), 0, 82);
          patient.stability = clamp(patient.stability + 14, 0, 100);
          patient.conditionNote = 'Infusione Fisiologica + Acido Tranexamico in corso.';
          world.state.score += 50;
          pushLog(world, 'info', `${player.name} ha infuso Fisiologica IV a ${patient.name}.`);
          break;
        }
        case 'adrenalina': {
          patient.lastAdrenalineAt = Date.now();
          patient.stability = clamp(patient.stability + 10, 0, 100);
          if (RHYTHM_INFO[patient.rhythm].arrest) {
            world.state.score += 75;
            patient.conditionNote = 'Adrenalina 1mg IV somministrata: aumenta perfusione coronarica! Continuare RCP.';
            pushLog(world, 'info', `${player.name} ha somministrato Adrenalina 1mg IV a ${patient.name}.`);
          } else {
            patient.hr = clamp(patient.hr + 28, 30, 195);
            patient.conditionNote = 'Adrenalina non necessaria in paziente con polso presente.';
            pushLog(world, 'warning', `${player.name} ha somministrato Adrenalina fuori indicazione a ${patient.name}.`);
          }
          break;
        }
        case 'amiodarone': {
          if (patient.rhythm === 'VF' || patient.rhythm === 'PVT') {
            patient.stability = clamp(patient.stability + 12, 0, 100);
            world.state.score += 70;
            patient.conditionNote = 'Amiodarone 300mg IV somministrato: aumenta efficacia della defibrillazione!';
            pushLog(world, 'info', `${player.name} ha somministrato Amiodarone a ${patient.name}.`);
          } else {
            pushLog(world, 'warning', `${player.name} ha somministrato Amiodarone a ${patient.name}.`);
          }
          break;
        }
        case 'atropina': {
          if (patient.rhythm === 'BRADY') {
            patient.rhythm = 'SINUS';
            patient.hr = 74;
            patient.bpSys = 114;
            patient.bpDia = 72;
            patient.stability = clamp(patient.stability + 28, 0, 100);
            world.state.score += 120;
            patient.conditionNote = 'Atropina efficace! Frequenza cardiaca normalizzata.';
            pushLog(world, 'success', `${player.name} ha corretto la bradicardia di ${patient.name} con Atropina.`);
          } else {
            pushLog(world, 'warning', `${player.name} ha somministrato Atropina a ${patient.name}.`);
          }
          break;
        }
        case 'adenosina': {
          if (patient.rhythm === 'SVT') {
            patient.rhythm = 'SINUS';
            patient.hr = 78;
            patient.bpSys = 118;
            patient.bpDia = 74;
            patient.stability = clamp(patient.stability + 28, 0, 100);
            world.state.score += 120;
            patient.conditionNote = 'Adenosina 6mg efficace! TSV convertita in Ritmo Sinusale.';
            pushLog(world, 'success', `${player.name} ha convertito la TSV di ${patient.name} con Adenosina.`);
          } else {
            pushLog(world, 'warning', `${player.name} ha somministrato Adenosina a ${patient.name}.`);
          }
          break;
        }
        case 'morfina': {
          patient.stability = clamp(patient.stability + 12, 0, 100);
          world.state.score += 50;
          patient.conditionNote = 'Dolore controllato con Morfina IV.';
          pushLog(world, 'info', `${player.name} ha somministrato Morfina a ${patient.name}.`);
          break;
        }
        case 'aspirina': {
          if (patient.rhythm === 'STEMI') {
            patient.rhythm = 'SINUS';
            patient.hr = 82;
            patient.bpSys = 118;
            patient.bpDia = 76;
            patient.stability = clamp(patient.stability + 24, 0, 100);
            world.state.score += 110;
            patient.conditionNote = 'Terapia antiaggregante avviata: tratto ST in regressione.';
            pushLog(world, 'success', `${player.name} ha somministrato Aspirina/Eparina per STEMI a ${patient.name}.`);
          } else {
            pushLog(world, 'info', `${player.name} ha dato ${itemLabel} a ${patient.name}.`);
          }
          break;
        }
      }

      checkPatientStabilization(world, patient);
      broadcastToWorld(world, { type: 'world:state', state: world.state });
      return;
    }

    case 'patient:discharge': {
      const patient = world.state.patients[msg.patientId];
      if (!patient || patient.status !== 'STABILIZED') {
        sendJson(ws, { type: 'error', message: 'Il paziente non è ancora stabile per la dimissione.' });
        return;
      }
      patient.status = 'DISCHARGED';
      patient.resolvedAt = Date.now();
      world.state.savedCount += 1;
      world.state.score += 300;
      player.actionsCompleted += 1;
      pushLog(
        world,
        'success',
        `${patient.name} dimesso in buone condizioni da ${player.name}! (+300 pt)`
      );
      broadcastToWorld(world, { type: 'world:state', state: world.state });
      broadcastWorldsList();
      return;
    }

    case 'chat:send': {
      const now = Date.now();
      if (meta.lastChatAt && now - meta.lastChatAt < 250) return;
      const text = String(msg.text ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 280);
      if (!text) return;
      meta.lastChatAt = now;
      const message: ChatMessage = {
        id: randomUUID(),
        playerId: player.id,
        playerName: player.name,
        role: player.role,
        scrubColor: player.scrubColor,
        text,
        timestamp: now,
        ...(player.accountUid ? { accountUid: player.accountUid } : {}),
      };
      world.state.chatMessages.push(message);
      if (world.state.chatMessages.length > 60) {
        world.state.chatMessages.splice(0, world.state.chatMessages.length - 60);
      }
      broadcastToWorld(world, { type: 'chat:message', message });
      return;
    }

    case 'voice:state': {
      player.voiceEnabled = Boolean(msg.enabled);
      player.voiceMuted = Boolean(msg.muted);
      broadcastToWorld(world, {
        type: 'voice:state',
        playerId: player.id,
        enabled: player.voiceEnabled,
        muted: player.voiceMuted,
      });
      return;
    }

    case 'voice:signal': {
      if (!msg.targetPlayerId || msg.targetPlayerId === player.id) return;
      const sig = msg.signal;
      if (!sig || (sig.kind !== 'offer' && sig.kind !== 'answer' && sig.kind !== 'ice')) return;
      const targetWs = findPlayerSocket(world, msg.targetPlayerId);
      if (!targetWs) return;
      sendJson(targetWs, {
        type: 'voice:signal',
        fromPlayerId: player.id,
        signal: sig,
      });
      return;
    }

    case 'account:update': {
      const safeUid = sanitizeAccountUid(msg.accountUid);
      const safeBadgeCount = sanitizeBadgeCount(msg.badgeCount);
      const safeTopTier = sanitizeTopTier(msg.topTier);
      if (safeUid) player.accountUid = safeUid;
      if (msg.displayName !== undefined) {
        const cleaned = msg.displayName.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 24);
        if (cleaned) player.name = cleaned;
      }
      if (
        msg.role === 'Medico di Urgenza' ||
        msg.role === 'Cardiologo' ||
        msg.role === 'Rianimatore' ||
        msg.role === 'Infermiere Triage'
      ) {
        player.role = msg.role;
      }
      if (
        msg.scrubColor === 'teal' ||
        msg.scrubColor === 'navy' ||
        msg.scrubColor === 'burgundy' ||
        msg.scrubColor === 'slate'
      ) {
        player.scrubColor = msg.scrubColor;
      }
      if (safeBadgeCount !== undefined) player.badgeCount = safeBadgeCount;
      if (safeTopTier) player.topTier = safeTopTier;
      broadcastToWorld(world, {
        type: 'player:account',
        playerId: player.id,
        accountUid: player.accountUid,
        name: player.name,
        role: player.role,
        scrubColor: player.scrubColor,
        badgeCount: player.badgeCount,
        topTier: player.topTier,
      });
      broadcastWorldsList();
      return;
    }
  }
}

// Authoritative Simulation Tick (1 Hz)
function tickWorld(world: ManagedWorld) {
  world.state.tick += 1;
  let dirty = false;
  let lobbyDirty = false;
  const now = Date.now();

  const allPatients = Object.values(world.state.patients);

  // Clean up resolved patients after 4 seconds so beds free up nicely
  for (const p of allPatients) {
    if ((p.status === 'DISCHARGED' || p.status === 'DECEASED') && p.resolvedAt && now - p.resolvedAt > 5000) {
      delete world.state.patients[p.id];
      dirty = true;
    }
  }

  // Only advance clinical deterioration & spawn new patients when real players are inside
  const hasPlayers = world.clients.size > 0;
  if (!hasPlayers) return;

  const waitingCount = Object.values(world.state.patients).filter(
    (p) => p.status === 'WAITING_CHECKIN'
  ).length;
  const occupiedBedsCount = Object.values(world.state.patients).filter(
    (p) => p.status === 'WALKING_TO_BED' || p.status === 'IN_BED' || p.status === 'STABILIZED'
  ).length;

  // Spawn new patients at reception queue (still ALWAYS requiring manual check-in!)
  if (world.state.tick >= world.nextSpawnTick) {
    if (waitingCount < 3 && occupiedBedsCount + waitingCount < BEDS.length + 1) {
      const usedSlots = new Set(
        Object.values(world.state.patients)
          .filter((p) => p.status === 'WAITING_CHECKIN')
          .map((p) => p.queueSlot)
      );
      let slot = 0;
      while (usedSlots.has(slot) && slot < 3) slot++;
      const np = createPatientEntity(world, slot);
      world.state.patients[np.id] = np;
      pushLog(
        world,
        np.recommendedTriage === 'ROSSO' ? 'warning' : 'info',
        `Nuovo paziente in Accettazione: ${np.name}. Richiesto Check-In manuale!`
      );
      dirty = true;
      lobbyDirty = true;
    }
    world.nextSpawnTick = world.state.tick + 18 + Math.floor(Math.random() * 14);
  }

  for (const p of Object.values(world.state.patients)) {
    // Walk arriving patients into their queue spot or to their assigned bed
    if (p.status === 'WAITING_CHECKIN') {
      const dx = p.targetX - p.x;
      const dy = p.targetY - p.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 4) {
        const step = Math.min(dist, 56);
        p.x += (dx / dist) * step;
        p.y += (dy / dist) * step;
        p.facing = dx >= 0 ? 1 : -1;
        dirty = true;
      }
      continue;
    }

    if (p.status === 'WALKING_TO_BED') {
      // Deterministic one-way route: Reception -> Corridor -> Doorway -> Bed (zero backtracking!)
      const bed = BEDS.find((b) => b.id === p.bedId);
      if (bed) {
        const corridorY = 560;
        const doorX =
          bed.roomType === 'shock'
            ? 340
            : bed.roomType === 'cardio'
            ? 960
            : bed.roomType === 'trauma'
            ? 1580
            : 1630;
        const isSouthBed = bed.roomType === 'medicina';

        let waypointX = p.targetX;
        let waypointY = p.targetY;

        // Check if patient is already inside the destination room's X bounds and past its doorway wall
        const inDestRoomX = isSouthBed
          ? p.x >= 1400 && p.x <= 1860
          : bed.roomType === 'shock'
          ? p.x >= 60 && p.x <= 620
          : bed.roomType === 'cardio'
          ? p.x >= 680 && p.x <= 1240
          : p.x >= 1300 && p.x <= 1860;
        const insideDestRoom = inDestRoomX && (isSouthBed ? p.y >= 725 : p.y <= 395);

        const inReception = p.y > 700 && p.x < 500;

        if (insideDestRoom) {
          // Stage 4: Already inside destination room -> walk straight to the bed!
          waypointX = p.targetX;
          waypointY = p.targetY;
        } else if (inReception) {
          // Stage 1: Still in Reception -> exit through Reception doorway into corridor
          waypointX = 290;
          waypointY = corridorY;
        } else if (Math.abs(p.x - doorX) > 42) {
          // Stage 2: Walk along corridor center toward destination room doorway
          waypointX = doorX;
          waypointY = corridorY;
        } else {
          // Stage 3: Aligned with doorway -> step straight inside the destination room
          waypointX = doorX;
          waypointY = isSouthBed ? 765 : 350;
        }

        const dx = waypointX - p.x;
        const dy = waypointY - p.y;
        const dist = Math.hypot(dx, dy);
        if (insideDestRoom && dist <= 58) {
          p.x = p.targetX;
          p.y = p.targetY;
          p.status = 'IN_BED';
          p.conditionNote = p.needsEcg
            ? 'Paziente a letto. Collegare un Monitor ECG dalla Sala Attrezzature!'
            : 'Paziente a letto. Avviare valutazione e terapia.';
          pushLog(world, 'info', `${p.name} è stato sistemato al ${bed.label}.`);
        } else {
          const step = Math.min(dist, 128);
          p.x += (dx / Math.max(dist, 1)) * step;
          p.y += (dy / Math.max(dist, 1)) * step;
          p.facing = dx >= 0 ? 1 : -1;
        }
        dirty = true;
      }
      continue;
    }

    if (p.status === 'IN_BED') {
      const rInfo = RHYTHM_INFO[p.rhythm];
      const recentCpr = now - p.lastCprAt < 3500;

      if (rInfo.arrest) {
        p.arrestSeconds += 1;
        const drop = recentCpr ? 0.35 : 1.05;
        p.stability = clamp(p.stability - drop, 0, 100);
        p.spo2 = clamp(p.spo2 - (recentCpr ? 0.15 : 0.7), 45, 99);
        // Untreated VF/pVT can eventually deteriorate to Asystole!
        if ((p.rhythm === 'VF' || p.rhythm === 'PVT') && p.arrestSeconds > 55 && !recentCpr) {
          p.rhythm = 'ASYSTOLE';
          p.hr = 0;
          p.conditionNote = 'PEGGIORAMENTO: FV/TV degenerata in ASISTOLIA! Eseguire RCP e Adrenalina!';
          pushLog(world, 'critical', `PEGGIORAMENTO: ${p.name} è caduto in ASISTOLIA!`);
          lobbyDirty = true;
        }
        dirty = true;
      } else if (p.rhythm === 'STEMI') {
        if (!p.medsGiven.includes('aspirina')) {
          p.stability = clamp(p.stability - 0.55, 0, 100);
          if (p.stability < 32 && Math.random() < 0.08) {
            p.rhythm = 'VF';
            p.hasPulse = false;
            p.hr = 0;
            p.bpSys = 0;
            p.bpDia = 0;
            p.conditionNote = 'ARRESTO CARDIACO! Infarto evoluto in Fibrillazione Ventricolare!';
            pushLog(world, 'critical', `CODICE ROSSO! ${p.name} (STEMI) è andato in Fibrillazione Ventricolare!`);
            lobbyDirty = true;
          }
          dirty = true;
        }
      } else if (p.category === 'TRAUMA' && !p.traumaTreated) {
        p.stability = clamp(p.stability - 0.5, 0, 100);
        p.bpSys = clamp(p.bpSys - 0.3, 45, 140);
        p.hr = clamp(p.hr + 0.35, 60, 155);
        if (!p.oxygenGiven) {
          p.spo2 = clamp(p.spo2 - 0.25, 65, 99);
        }
        dirty = true;
      } else if (p.category === 'RESPIRATORY' && !p.oxygenGiven) {
        p.spo2 = clamp(p.spo2 - 0.45, 58, 99);
        p.stability = clamp(p.stability - 0.55, 0, 100);
        dirty = true;
      } else if (p.rhythm === 'BRADY' || p.rhythm === 'SVT') {
        p.stability = clamp(p.stability - 0.35, 0, 100);
        dirty = true;
      }

      if (p.stability <= 0) {
        p.status = 'DECEASED';
        p.rhythm = 'ASYSTOLE';
        p.hr = 0;
        p.bpSys = 0;
        p.bpDia = 0;
        p.hasPulse = false;
        p.resolvedAt = now;
        world.state.deceasedCount += 1;
        world.state.score = Math.max(0, world.state.score - 150);
        pushLog(world, 'critical', `${p.name} purtroppo non ce l’ha fatta.`);
        dirty = true;
        lobbyDirty = true;
      }
    }
  }

  // Cleanup custom empty worlds after 3 minutes
  if (!world.isDefault && world.clients.size === 0 && world.lastEmptyAt && now - world.lastEmptyAt > 180_000) {
    worlds.delete(world.state.id);
    broadcastWorldsList();
    return;
  }

  if (dirty) {
    broadcastToWorld(world, { type: 'world:state', state: world.state });
  }
  if (lobbyDirty) {
    broadcastWorldsList();
  }
}

setInterval(() => {
  for (const world of worlds.values()) {
    tickWorld(world);
  }
}, 1000);

async function startServer() {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, worlds: worlds.size });
  });

  app.get('/api/worlds', (_req, res) => {
    res.json({ worlds: buildWorldSummaries() });
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build non trovato.');
      }
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    allSockets.add(ws);
    socketMeta.set(ws, {
      id: randomUUID(),
      worldId: null,
      playerId: null,
      inLobby: true,
    });

    // Send live world list immediately on connection
    sendJson(ws, { type: 'worlds:list', worlds: buildWorldSummaries() });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as ClientMessage;
        handleWorldMessage(ws, msg);
      } catch {
        sendJson(ws, { type: 'error', message: 'Messaggio non valido.' });
      }
    });

    ws.on('close', () => {
      leaveCurrentWorld(ws);
      allSockets.delete(ws);
    });

    ws.on('error', () => {
      leaveCurrentWorld(ws);
      allSockets.delete(ws);
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Pronto Soccorso Vivo attivo su http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Errore avvio server:', err);
  process.exit(1);
});
