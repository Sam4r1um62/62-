import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import { BLOCK_CATALOG } from './src/game/catalog';
import { BattleSimulation, type ManualInputState } from './src/game/engine';
import { clampModelScale } from './src/game/shipMath';
import {
  GRID_COLS,
  GRID_ROWS,
  type ArenaType,
  type BlockCategory,
  type BlockId,
  type ControlMode,
  type CustomBlockDef,
  type CustomBlockShape,
  type GuidanceAddon,
  type GuidanceMode,
  type MissileEccm,
  type MissileSeeker,
  type NationId,
  type PlacedBlock,
  type ShipBlueprint,
  type TacticalOrders,
  type TeamId,
  type ThrusterKind,
  type WeaponKind,
} from './src/game/types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const DIST_DIR = path.resolve(__dirname, 'dist');
const IS_PROD =
  process.env.NODE_ENV === 'production' ||
  (path.basename(__filename) === 'server.js' && fs.existsSync(path.join(DIST_DIR, 'index.html')));

const MAX_ROOMS = 40;
const MAX_SHIPS_PER_TEAM = 16;
const MAX_BLOCKS_PER_SHIP = 1600;
const MAX_CUSTOM_BLOCKS = 40;
const ROOM_IDLE_MS = 15 * 60 * 1000;
const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const VALID_CATEGORIES = new Set<BlockCategory>([
  'structure',
  'armor',
  'weapon',
  'thermal',
  'propulsion',
  'avionics',
]);
const VALID_WEAPON_KINDS = new Set<WeaponKind>(['chemical', 'direct', 'guided', 'pd']);
const VALID_SEEKERS = new Set<MissileSeeker>(['ir', 'arh', 'sarh']);
const VALID_ECCM = new Set<MissileEccm>(['narrow_fov', 'gate_off', 'sidelobe', 'doppler_filter', 'fpa']);
const VALID_NATIONS = new Set<NationId>(['ru', 'cn', 'uk', 'us', 'jp', 'de', 'fr', 'intl', 'free']);
const VALID_SHIP_CLASSES = new Set(['mothership', 'heavy', 'medium', 'light', 'custom']);
const VALID_THRUSTERS = new Set<ThrusterKind>(['chem', 'ntr', 'ion', 'rcs']);
const VALID_SHAPES = new Set<CustomBlockShape>(['rect', 'wedge', 'hex', 'hollow']);
const VALID_GUIDANCE = new Set<GuidanceMode>(['none', 'ins', 'datalink', 'hoj']);
const VALID_ADDONS = new Set<GuidanceAddon>(['ins', 'datalink', 'hoj']);
const VALID_ARENAS = new Set<ArenaType>(['open', 'asteroid', 'binary']);
const VALID_MODES = new Set<ControlMode>(['ai', 'command', 'manual']);
const VALID_AI_STYLES = new Set(['brawler', 'sniper', 'missile', 'stealth', 'balanced']);
const VALID_RANGE = new Set(['close', 'medium', 'long', 'kite']);
const VALID_MANEUVER = new Set(['orbit', 'evade', 'eco', 'rush']);
const VALID_STANCE = new Set(['free', 'thermal', 'stealth']);
const VALID_FIRE_GROUPS = new Set(['all', 'chemical', 'direct', 'guided']);
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

interface PlayerSlot {
  token: string;
  name: string;
  team: TeamId;
  ready: boolean;
  connected: boolean;
  socket: WebSocket | null;
  fleet: ShipBlueprint[];
  msgTimestamps: number[];
  chatTimestamps: number[];
}

interface ChatEntry {
  id: string;
  name: string;
  team: TeamId;
  text: string;
  ts: number;
}

interface Room {
  code: string;
  arena: ArenaType;
  phase: 'lobby' | 'running' | 'ended';
  players: Partial<Record<TeamId, PlayerSlot>>;
  chat: ChatEntry[];
  sim: BattleSimulation | null;
  lastActivity: number;
  tickAccum: number;
  broadcastAccum: number;
  endRecordSent: boolean;
}

const rooms = new Map<string, Room>();
const socketMeta = new WeakMap<WebSocket, { roomCode: string; team: TeamId; token: string }>();

function safeText(v: unknown, maxLen: number, fallback = ''): string {
  if (typeof v !== 'string') return fallback;
  return v.trim().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, maxLen) || fallback;
}

function clampFinite(v: unknown, lo: number, hi: number, fallback: number): number {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(lo, Math.min(hi, n));
}

function sanitizeColor(v: unknown, fallback: string): string {
  if (typeof v === 'string' && HEX_COLOR_RE.test(v)) return v;
  return fallback;
}

function sanitizeCustomBlock(raw: unknown): CustomBlockDef | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const id = safeText(o.id, 48, '');
  if (!id) return null;
  const category: BlockCategory = VALID_CATEGORIES.has(o.category as BlockCategory)
    ? (o.category as BlockCategory)
    : 'structure';
  const shape = VALID_SHAPES.has(o.shape as CustomBlockShape)
    ? (o.shape as CustomBlockShape)
    : 'rect';
  const cb: CustomBlockDef = {
    id,
    name: safeText(o.name, 20, '自定义积木'),
    category,
    shape,
    color: sanitizeColor(o.color, '#334155'),
    accentColor: sanitizeColor(o.accentColor, '#38bdf8'),
    mass: clampFinite(o.mass, 0.4, 60, 4),
    hp: Math.round(clampFinite(o.hp, 20, 2400, 180)),
    heatCap: Math.round(clampFinite(o.heatCap, 0, 260, 16)),
    cooling: clampFinite(o.cooling, 0, 35, 0.5),
    irIdle: clampFinite(o.irIdle, 0, 30, 0.5),
    radarCrossSection: clampFinite(o.radarCrossSection, -20, 24, 0),
    kineticResist: clampFinite(o.kineticResist, 0, 0.78, 0.2),
    energyResist: clampFinite(o.energyResist, 0, 0.78, 0.15),
    blastResist: clampFinite(o.blastResist, 0, 0.78, 0.2),
    deflectChance: clampFinite(o.deflectChance, 0, 0.65, 0.1),
  };

  if (o.powerGen !== undefined) cb.powerGen = clampFinite(o.powerGen, -25, 45, 0);
  if (o.heatGen !== undefined) cb.heatGen = clampFinite(o.heatGen, 0, 18, 0);
  if (category === 'structure') {
    if (o.fuelMass !== undefined) cb.fuelMass = Math.round(clampFinite(o.fuelMass, 0, 60, 0));
    if (o.crewSlots !== undefined) cb.crewSlots = Math.round(clampFinite(o.crewSlots, 0, 6, 0));
  }
  if (category === 'thermal') {
    cb.isRadiator = Boolean(o.isRadiator);
    cb.isRetractable = Boolean(o.isRadiator && o.isRetractable);
  }
  if (category === 'weapon' && VALID_WEAPON_KINDS.has(o.weaponKind as WeaponKind)) {
    const wk = o.weaponKind as WeaponKind;
    cb.weaponKind = wk;
    cb.damage = Math.round(clampFinite(o.damage, 4, 240, 24));
    cb.fireRate = clampFinite(o.fireRate, 0.15, 7, 1.2);
    cb.projectileSpeed = wk === 'pd' ? 0 : Math.round(clampFinite(o.projectileSpeed, 0, 1800, 520));
    cb.range = Math.round(clampFinite(o.range, 220, 2200, 760));
    cb.spread = clampFinite(o.spread, 0, 0.25, 0.04);
    cb.recoil = clampFinite(o.recoil, 0, 25, 3);
    cb.shotHeat = clampFinite(o.shotHeat, 0, 24, 3);
    cb.shotPower = clampFinite(o.shotPower, 0, 28, 4);
    cb.ammoCapacity = Math.round(clampFinite(o.ammoCapacity, 2, 9999, 40));
    cb.turretArc = clampFinite(o.turretArc, 0.2, Math.PI, wk === 'pd' || wk === 'guided' ? Math.PI : Math.PI * 0.65);
    if (wk === 'guided') {
      cb.missileSeeker = VALID_SEEKERS.has(o.missileSeeker as MissileSeeker)
        ? (o.missileSeeker as MissileSeeker)
        : 'ir';
      cb.missileDv = Math.round(clampFinite(o.missileDv, 320, 1400, 720));
      cb.missileAccel = Math.round(clampFinite(o.missileAccel, 120, 520, 280));
      cb.missileTurnRate = clampFinite(o.missileTurnRate, 1.5, 6, 3.2);
      cb.missileLife = clampFinite(o.missileLife, 3, 14, 8);
    }
  }
  if (category === 'propulsion' && VALID_THRUSTERS.has(o.thrusterKind as ThrusterKind)) {
    cb.thrusterKind = o.thrusterKind as ThrusterKind;
    cb.thrust = Math.round(clampFinite(o.thrust, 15, 480, 120));
    cb.isp = Math.round(clampFinite(o.isp, 200, 3800, 600));
    cb.plumeHeat = clampFinite(o.plumeHeat, 0, 28, 6);
    cb.plumeIr = Math.round(clampFinite(o.plumeIr, 0, 220, 40));
    cb.torque = Math.round(clampFinite(o.torque, 10, 320, 90));
  }
  if (category === 'avionics') {
    if (o.radarRange !== undefined) cb.radarRange = Math.round(clampFinite(o.radarRange, 0, 2400, 0));
    if (o.irSensorRange !== undefined) cb.irSensorRange = Math.round(clampFinite(o.irSensorRange, 0, 2400, 0));
    if (o.radarEmit !== undefined) cb.radarEmit = Math.round(clampFinite(o.radarEmit, 0, 180, 0));
    if (o.lockBonus !== undefined) cb.lockBonus = clampFinite(o.lockBonus, 0, 0.5, 0);
    if (o.ecmCharges !== undefined) {
      cb.ecmCharges = Math.round(clampFinite(o.ecmCharges, 0, 36, 0));
      cb.ecmCooldown = 2.0;
    }
    if (o.jammerPower !== undefined) cb.jammerPower = clampFinite(o.jammerPower, 0, 0.65, 0);
    if (o.gyroTorque !== undefined) cb.gyroTorque = Math.round(clampFinite(o.gyroTorque, 0, 680, 0));
  }
  return cb;
}

function sanitizeBlueprint(raw: unknown): ShipBlueprint | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (!Array.isArray(o.blocks) || o.blocks.length === 0 || o.blocks.length > MAX_BLOCKS_PER_SHIP) {
    return null;
  }

  const customBlocks: CustomBlockDef[] = [];
  if (Array.isArray(o.customBlocks)) {
    for (const cbRaw of o.customBlocks.slice(0, MAX_CUSTOM_BLOCKS)) {
      const cb = sanitizeCustomBlock(cbRaw);
      if (cb) customBlocks.push(cb);
    }
  }
  const customIdSet = new Set(customBlocks.map((c) => c.id));

  const seenCoords = new Set<string>();
  const blocks: PlacedBlock[] = [];
  let hasCore = false;

  for (let i = 0; i < o.blocks.length; i++) {
    const bRaw = o.blocks[i];
    if (!bRaw || typeof bRaw !== 'object') continue;
    const b = bRaw as Record<string, unknown>;
    const blockId = typeof b.blockId === 'string' ? (b.blockId as BlockId) : null;
    if (!blockId || !(blockId in BLOCK_CATALOG)) continue;
    if (blockId === 'core') {
      if (hasCore) continue;
      hasCore = true;
    }

    const gx = Math.round(clampFinite(b.gx, 0, GRID_COLS - 1, -1));
    const gy = Math.round(clampFinite(b.gy, 0, GRID_ROWS - 1, -1));
    if (gx < 0 || gy < 0) continue;
    const coordKey = `${gx},${gy}`;
    if (seenCoords.has(coordKey)) continue;
    seenCoords.add(coordKey);

    const rot = ((Math.round(clampFinite(b.rot, 0, 3, 0)) % 4) + 4) % 4;
    const guidanceMode = VALID_GUIDANCE.has(b.guidanceMode as GuidanceMode)
      ? (b.guidanceMode as GuidanceMode)
      : undefined;
    const guidanceModes: GuidanceAddon[] = [];
    if (Array.isArray(b.guidanceModes)) {
      const seenAddons = new Set<GuidanceAddon>();
      for (const gm of b.guidanceModes) {
        if (VALID_ADDONS.has(gm as GuidanceAddon) && !seenAddons.has(gm as GuidanceAddon)) {
          seenAddons.add(gm as GuidanceAddon);
          guidanceModes.push(gm as GuidanceAddon);
        }
      }
    }
    const seekers: MissileSeeker[] = [];
    if (Array.isArray(b.seekers)) {
      const seenSeekers = new Set<MissileSeeker>();
      for (const sk of b.seekers) {
        if (VALID_SEEKERS.has(sk as MissileSeeker) && !seenSeekers.has(sk as MissileSeeker)) {
          seenSeekers.add(sk as MissileSeeker);
          seekers.push(sk as MissileSeeker);
        }
      }
    }
    const eccmModes: MissileEccm[] = [];
    if (Array.isArray(b.eccmModes)) {
      const seenEccm = new Set<MissileEccm>();
      for (const ec of b.eccmModes) {
        if (VALID_ECCM.has(ec as MissileEccm) && !seenEccm.has(ec as MissileEccm)) {
          seenEccm.add(ec as MissileEccm);
          eccmModes.push(ec as MissileEccm);
        }
      }
    }
    const customBlockId =
      blockId === 'custom' && typeof b.customBlockId === 'string' && customIdSet.has(b.customBlockId)
        ? b.customBlockId
        : undefined;

    const placed: PlacedBlock = {
      uid: safeText(b.uid, 32, `s_${i}`),
      blockId: blockId === 'custom' && !customBlockId ? 'frame' : blockId,
      ...(customBlockId ? { customBlockId } : {}),
      gx,
      gy,
      rot,
      ...(typeof b.paramValue === 'number' && Number.isFinite(b.paramValue)
        ? { paramValue: clampFinite(b.paramValue, 0, 10, 1) }
        : {}),
      ...(guidanceMode ? { guidanceMode } : {}),
      ...(guidanceModes.length > 0 ? { guidanceModes } : {}),
      ...(seekers.length > 0 ? { seekers } : {}),
      ...(eccmModes.length > 0 ? { eccmModes } : {}),
    };
    blocks.push(placed);
  }

  if (!hasCore || blocks.length === 0) return null;

  const aiStyle = VALID_AI_STYLES.has(o.aiStyle as string)
    ? (o.aiStyle as ShipBlueprint['aiStyle'])
    : 'balanced';
  const nation: NationId = VALID_NATIONS.has(o.nation as NationId)
    ? (o.nation as NationId)
    : 'free';
  const shipClass = VALID_SHIP_CLASSES.has(o.shipClass as string)
    ? (o.shipClass as ShipBlueprint['shipClass'])
    : 'custom';

  return {
    id: safeText(o.id, 48, `ship_${crypto.randomBytes(4).toString('hex')}`),
    name: safeText(o.name, 24, '未命名舰船'),
    role: safeText(o.role, 20, '联机舰'),
    summary: safeText(o.summary, 120, ''),
    isPreset: Boolean(o.isPreset),
    nation,
    shipClass,
    accent: sanitizeColor(o.accent, '#38bdf8'),
    aiStyle,
    canvasCols: GRID_COLS,
    canvasRows: GRID_ROWS,
    modelScale: clampModelScale(typeof o.modelScale === 'number' ? o.modelScale : 1),
    customBlocks,
    blocks,
  };
}

function generateRoomCode(): string {
  for (let attempt = 0; attempt < 200; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += ROOM_CODE_CHARS[crypto.randomInt(0, ROOM_CODE_CHARS.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase().slice(0, 4);
}

function sendJson(ws: WebSocket | null, payload: unknown): void {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  try {
    ws.send(JSON.stringify(payload));
  } catch {
    // ignore broken pipe
  }
}

function serializeRoom(room: Room) {
  const summarizePlayer = (p?: PlayerSlot) =>
    p
      ? {
          name: p.name,
          team: p.team,
          ready: p.ready,
          connected: p.connected,
          fleetCount: p.fleet.length,
          fleet: p.fleet.map((bp) => ({
            id: bp.id,
            name: bp.name,
            role: bp.role,
            accent: bp.accent,
            modelScale: clampModelScale(bp.modelScale),
            blockCount: bp.blocks.length,
          })),
        }
      : null;

  return {
    code: room.code,
    arena: room.arena,
    phase: room.phase,
    alpha: summarizePlayer(room.players.alpha),
    bravo: summarizePlayer(room.players.bravo),
    chat: room.chat.slice(-24),
  };
}

function broadcastRoomState(room: Room): void {
  const msg = { type: 'room:state', room: serializeRoom(room) };
  sendJson(room.players.alpha?.socket ?? null, msg);
  sendJson(room.players.bravo?.socket ?? null, msg);
}

function broadcastToRoom(room: Room, msg: unknown): void {
  sendJson(room.players.alpha?.socket ?? null, msg);
  sendJson(room.players.bravo?.socket ?? null, msg);
}

function checkRateLimit(bucket: number[], maxPerWindow: number, windowMs: number): boolean {
  const now = Date.now();
  while (bucket.length > 0 && now - bucket[0] > windowMs) {
    bucket.shift();
  }
  if (bucket.length >= maxPerWindow) return false;
  bucket.push(now);
  return true;
}

function cleanupRooms(): void {
  const now = Date.now();
  for (const [code, room] of rooms.entries()) {
    const anyConnected =
      Boolean(room.players.alpha?.connected) || Boolean(room.players.bravo?.connected);
    if (!anyConnected && now - room.lastActivity > ROOM_IDLE_MS) {
      room.sim = null;
      rooms.delete(code);
    } else if (now - room.lastActivity > ROOM_IDLE_MS * 2) {
      room.sim = null;
      rooms.delete(code);
    }
  }
}

function removeSocketFromRoom(ws: WebSocket): void {
  const meta = socketMeta.get(ws);
  if (!meta) return;
  socketMeta.delete(ws);
  const room = rooms.get(meta.roomCode);
  if (!room) return;
  const player = room.players[meta.team];
  if (player && player.token === meta.token && player.socket === ws) {
    player.socket = null;
    player.connected = false;
    player.ready = false;
    room.lastActivity = Date.now();
    broadcastRoomState(room);
  }
}

function handleMessage(ws: WebSocket, rawText: string): void {
  let msg: Record<string, unknown>;
  try {
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== 'object') return;
    msg = parsed as Record<string, unknown>;
  } catch {
    return;
  }

  const type = typeof msg.type === 'string' ? msg.type : '';

  if (type === 'room:create') {
    if (rooms.size >= MAX_ROOMS) {
      sendJson(ws, { type: 'error', message: '当前房间已满，请稍后再试' });
      return;
    }
    removeSocketFromRoom(ws);

    const code = generateRoomCode();
    const token = crypto.randomBytes(12).toString('hex');
    const name = safeText(msg.name, 16, '蓝方指挥官');
    const fleet = Array.isArray(msg.fleet)
      ? msg.fleet
          .slice(0, MAX_SHIPS_PER_TEAM)
          .map(sanitizeBlueprint)
          .filter((b): b is ShipBlueprint => b !== null)
      : [];

    const player: PlayerSlot = {
      token,
      name,
      team: 'alpha',
      ready: false,
      connected: true,
      socket: ws,
      fleet,
      msgTimestamps: [],
      chatTimestamps: [],
    };

    const room: Room = {
      code,
      arena: VALID_ARENAS.has(msg.arena as ArenaType) ? (msg.arena as ArenaType) : 'open',
      phase: 'lobby',
      players: { alpha: player },
      chat: [],
      sim: null,
      lastActivity: Date.now(),
      tickAccum: 0,
      broadcastAccum: 0,
      endRecordSent: false,
    };
    rooms.set(code, room);
    socketMeta.set(ws, { roomCode: code, team: 'alpha', token });
    sendJson(ws, { type: 'room:joined', code, team: 'alpha', token, room: serializeRoom(room) });
    return;
  }

  if (type === 'room:join') {
    const code = safeText(msg.code, 8, '').toUpperCase();
    const room = rooms.get(code);
    if (!room) {
      sendJson(ws, { type: 'error', message: `未找到房间「${code}」` });
      return;
    }

    const reqToken = safeText(msg.token, 40, '');
    // Reconnect check
    for (const team of ['alpha', 'bravo'] as TeamId[]) {
      const slot = room.players[team];
      if (slot && reqToken && slot.token === reqToken) {
        removeSocketFromRoom(ws);
        slot.socket = ws;
        slot.connected = true;
        room.lastActivity = Date.now();
        socketMeta.set(ws, { roomCode: code, team, token: slot.token });
        sendJson(ws, { type: 'room:joined', code, team, token: slot.token, room: serializeRoom(room) });
        broadcastRoomState(room);
        if (room.sim && (room.phase === 'running' || room.phase === 'ended')) {
          sendJson(ws, {
            type: 'battle:state',
            snapshot: room.sim.exportSnapshot(),
            teamModes: {
              alpha: room.sim.teamControls.alpha.mode,
              bravo: room.sim.teamControls.bravo.mode,
            },
            activeShipIds: {
              alpha: room.sim.teamControls.alpha.activeShipId,
              bravo: room.sim.teamControls.bravo.activeShipId,
            },
          });
        }
        return;
      }
    }

    const openTeam: TeamId | null = !room.players.bravo
      ? 'bravo'
      : !room.players.bravo.connected
        ? 'bravo'
        : !room.players.alpha
          ? 'alpha'
          : !room.players.alpha.connected
            ? 'alpha'
            : null;

    if (!openTeam) {
      sendJson(ws, { type: 'error', message: '该房间已满员' });
      return;
    }

    removeSocketFromRoom(ws);
    const token = crypto.randomBytes(12).toString('hex');
    const name = safeText(msg.name, 16, openTeam === 'alpha' ? '蓝方指挥官' : '琥珀指挥官');
    const fleet = Array.isArray(msg.fleet)
      ? msg.fleet
          .slice(0, MAX_SHIPS_PER_TEAM)
          .map(sanitizeBlueprint)
          .filter((b): b is ShipBlueprint => b !== null)
      : [];

    room.players[openTeam] = {
      token,
      name,
      team: openTeam,
      ready: false,
      connected: true,
      socket: ws,
      fleet,
      msgTimestamps: [],
      chatTimestamps: [],
    };
    room.lastActivity = Date.now();
    socketMeta.set(ws, { roomCode: code, team: openTeam, token });
    sendJson(ws, { type: 'room:joined', code, team: openTeam, token, room: serializeRoom(room) });
    broadcastRoomState(room);
    return;
  }

  // All subsequent messages require valid room membership & token
  const meta = socketMeta.get(ws);
  if (!meta) return;
  const room = rooms.get(meta.roomCode);
  if (!room) return;
  const player = room.players[meta.team];
  if (!player || player.token !== meta.token) return;
  if (!checkRateLimit(player.msgTimestamps, 75, 1000)) return;
  room.lastActivity = Date.now();

  if (type === 'room:leave') {
    removeSocketFromRoom(ws);
    delete room.players[meta.team];
    if (!room.players.alpha && !room.players.bravo) {
      room.sim = null;
      rooms.delete(room.code);
    } else {
      room.phase = 'lobby';
      room.sim = null;
      broadcastRoomState(room);
    }
    return;
  }

  if (type === 'room:update_fleet') {
    if (room.phase !== 'lobby') return;
    if (!Array.isArray(msg.fleet)) return;
    const fleet = msg.fleet
      .slice(0, MAX_SHIPS_PER_TEAM)
      .map(sanitizeBlueprint)
      .filter((b): b is ShipBlueprint => b !== null);
    player.fleet = fleet;
    player.ready = false;
    broadcastRoomState(room);
    return;
  }

  if (type === 'room:set_arena') {
    if (meta.team !== 'alpha' || room.phase !== 'lobby') return;
    if (VALID_ARENAS.has(msg.arena as ArenaType)) {
      room.arena = msg.arena as ArenaType;
      broadcastRoomState(room);
    }
    return;
  }

  if (type === 'room:set_ready') {
    if (room.phase !== 'lobby') return;
    player.ready = Boolean(msg.ready);
    broadcastRoomState(room);
    return;
  }

  if (type === 'room:chat') {
    if (!checkRateLimit(player.chatTimestamps, 8, 5000)) return;
    const text = safeText(msg.text, 140, '');
    if (!text) return;
    room.chat.push({
      id: crypto.randomBytes(4).toString('hex'),
      name: player.name,
      team: meta.team,
      text,
      ts: Date.now(),
    });
    if (room.chat.length > 40) room.chat.shift();
    broadcastRoomState(room);
    return;
  }

  if (type === 'room:start' || type === 'battle:rematch') {
    if (meta.team !== 'alpha') {
      sendJson(ws, { type: 'error', message: '仅房主（蓝方）可发起开战' });
      return;
    }
    const alphaFleet = room.players.alpha?.fleet ?? [];
    const bravoFleet = room.players.bravo?.fleet ?? [];
    if (alphaFleet.length === 0 || bravoFleet.length === 0) {
      sendJson(ws, { type: 'error', message: '双方均需至少选择 1 艘有效战舰' });
      return;
    }
    if (type === 'battle:rematch' && room.phase === 'running') return;
    const sim = new BattleSimulation();
    sim.multiplayerMode = true;
    sim.setupMatch(alphaFleet, bravoFleet, room.arena, 'ai');
    room.sim = sim;
    room.phase = 'running';
    room.tickAccum = 0;
    room.broadcastAccum = 0;
    room.endRecordSent = false;
    broadcastRoomState(room);
    broadcastToRoom(room, {
      type: 'battle:started',
      snapshot: sim.exportSnapshot(),
      teamModes: {
        alpha: sim.teamControls.alpha.mode,
        bravo: sim.teamControls.bravo.mode,
      },
      activeShipIds: {
        alpha: sim.teamControls.alpha.activeShipId,
        bravo: sim.teamControls.bravo.activeShipId,
      },
    });
    return;
  }

  // In-battle team-scoped controls
  const sim = room.sim;
  if (!sim || room.phase !== 'running') return;

  if (type === 'battle:control_mode') {
    if (VALID_MODES.has(msg.mode as ControlMode)) {
      sim.teamControls[meta.team].mode = msg.mode as ControlMode;
    }
    return;
  }

  if (type === 'battle:select_ship') {
    const shipId = safeText(msg.shipId, 64, '');
    const ship = sim.ships.find((s) => s.id === shipId && s.team === meta.team);
    if (ship) {
      sim.teamControls[meta.team].activeShipId = ship.id;
    }
    return;
  }

  if (type === 'battle:manual_input') {
    const input = msg.input as Partial<ManualInputState> | undefined;
    if (!input || typeof input !== 'object') return;
    const dst = sim.teamControls[meta.team].input;
    dst.forward = Boolean(input.forward);
    dst.backward = Boolean(input.backward);
    dst.left = Boolean(input.left);
    dst.right = Boolean(input.right);
    dst.rotLeft = Boolean(input.rotLeft);
    dst.rotRight = Boolean(input.rotRight);
    dst.brake = Boolean(input.brake);
    dst.firePrimary = Boolean(input.firePrimary);
    if (VALID_FIRE_GROUPS.has(input.fireGroup as string)) {
      dst.fireGroup = input.fireGroup as ManualInputState['fireGroup'];
    }
    dst.aimWorldX = clampFinite(input.aimWorldX, -4000, 4000, 0);
    dst.aimWorldY = clampFinite(input.aimWorldY, -4000, 4000, 0);
    return;
  }

  if (type === 'battle:orders') {
    const shipId = safeText(msg.shipId, 64, '');
    const ship = sim.ships.find((s) => s.id === shipId && s.team === meta.team);
    if (!ship) return;
    const patch: Partial<TacticalOrders> = {};
    if (VALID_RANGE.has(msg.range as string)) patch.range = msg.range as TacticalOrders['range'];
    if (VALID_MANEUVER.has(msg.maneuver as string)) {
      patch.maneuver = msg.maneuver as TacticalOrders['maneuver'];
    }
    if (VALID_STANCE.has(msg.stance as string)) {
      patch.stance = msg.stance as TacticalOrders['stance'];
    }
    if (msg.waypoint === null) {
      patch.waypoint = null;
    } else if (msg.waypoint && typeof msg.waypoint === 'object') {
      const wp = msg.waypoint as { x?: unknown; y?: unknown };
      patch.waypoint = {
        x: clampFinite(wp.x, -sim.worldHalfW, sim.worldHalfW, 0),
        y: clampFinite(wp.y, -sim.worldHalfH, sim.worldHalfH, 0),
      };
    }
    sim.setOrders(ship.id, patch);
    return;
  }

  if (type === 'battle:toggle_radiators') {
    const shipId = safeText(msg.shipId, 64, '') || sim.teamControls[meta.team].activeShipId;
    const ship = sim.ships.find((s) => s.id === shipId && s.team === meta.team);
    if (ship) sim.toggleRadiators(ship.id);
    return;
  }

  if (type === 'battle:toggle_radar') {
    const shipId = safeText(msg.shipId, 64, '') || sim.teamControls[meta.team].activeShipId;
    const ship = sim.ships.find((s) => s.id === shipId && s.team === meta.team);
    if (ship) sim.toggleRadar(ship.id);
    return;
  }

  if (type === 'battle:pop_flares') {
    const shipId = safeText(msg.shipId, 64, '') || sim.teamControls[meta.team].activeShipId;
    const ship = sim.ships.find((s) => s.id === shipId && s.team === meta.team);
    if (ship) sim.popFlares(ship, 2);
    return;
  }

  if (type === 'battle:toggle_towed_decoy') {
    const shipId = safeText(msg.shipId, 64, '') || sim.teamControls[meta.team].activeShipId;
    const ship = sim.ships.find((s) => s.id === shipId && s.team === meta.team);
    if (ship) sim.toggleTowedDecoy(ship.id);
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.size });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 256 * 1024,
  });

  wss.on('connection', (ws) => {
    ws.on('message', (data) => {
      handleMessage(ws, data.toString());
    });
    ws.on('close', () => removeSocketFromRoom(ws));
    ws.on('error', () => removeSocketFromRoom(ws));
  });

  // Authoritative 30 Hz sim loop / 20 Hz snapshot broadcast
  const SIM_DT = 1 / 30;
  let lastTick = Date.now();
  setInterval(() => {
    const now = Date.now();
    const dt = Math.min(0.08, (now - lastTick) / 1000);
    lastTick = now;

    for (const room of rooms.values()) {
      if (room.phase !== 'running' || !room.sim) continue;
      room.tickAccum += dt;
      room.broadcastAccum += dt;

      let stepped = false;
      let steps = 0;
      while (room.tickAccum >= SIM_DT && steps < 3) {
        room.sim.step(SIM_DT);
        room.tickAccum -= SIM_DT;
        stepped = true;
        steps++;
      }

      if (room.sim.ended && !room.endRecordSent) {
        room.endRecordSent = true;
        room.phase = 'ended';
        broadcastToRoom(room, {
          type: 'battle:ended',
          snapshot: room.sim.exportSnapshot(),
          record: room.sim.buildMatchRecord(),
        });
        broadcastRoomState(room);
        continue;
      }

      if (stepped && room.broadcastAccum >= 0.05) {
        room.broadcastAccum = 0;
        broadcastToRoom(room, {
          type: 'battle:state',
          snapshot: room.sim.exportSnapshot(),
          teamModes: {
            alpha: room.sim.teamControls.alpha.mode,
            bravo: room.sim.teamControls.bravo.mode,
          },
          activeShipIds: {
            alpha: room.sim.teamControls.alpha.activeShipId,
            bravo: room.sim.teamControls.bravo.activeShipId,
          },
        });
      }
    }
  }, 33);

  setInterval(cleanupRooms, 60_000);

  if (IS_PROD) {
    app.use(express.static(DIST_DIR));
    app.get('*', (_req, res) => {
      const idx = path.join(DIST_DIR, 'index.html');
      if (fs.existsSync(idx)) res.sendFile(idx);
      else res.status(404).send('Build output not found');
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`TinCan Wars server listening on http://localhost:${PORT} (ws path /ws)`);
    const nets = os.networkInterfaces();
    for (const ifaceList of Object.values(nets)) {
      for (const iface of ifaceList ?? []) {
        if (iface.family === 'IPv4' && !iface.internal) {
          console.log(`  LAN / Tunnel target: http://${iface.address}:${PORT}`);
        }
      }
    }
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
