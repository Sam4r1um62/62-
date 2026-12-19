import { soundEngine } from './audio';
import { resolveBlockDef } from './catalog';
import { TEAM_META, TEAM_ORDER } from './factions';
import {
  clampModelScale,
  computeShipStats,
  createUid,
  getBlockCost,
  getBlockEffectiveHp,
  getBlockParam,
  isReactorBlock,
  normalizeEccmModes,
  normalizeGuidanceModes,
  normalizeSeekers,
} from './shipMath';
import {
  CELL_WORLD_SIZE,
  type ArenaType,
  type Asteroid,
  type BattleShip,
  type BeamEffect,
  type BlockDef,
  type ControlMode,
  type CrewMember,
  type CrewRole,
  type FlareDecoy,
  type GuidanceMode,
  type MatchRecord,
  type Missile,
  type MissileEccm,
  type MissileSeeker,
  type Particle,
  type Projectile,
  type RuntimeBlock,
  type RwrThreat,
  type ShipBlueprint,
  type TacticalOrders,
  type TeamId,
  type TowedDecoy,
} from './types';

function getBlockDef(b: { blockId: RuntimeBlock['blockId']; customBlockId?: string; customDef?: RuntimeBlock['customDef'] }): BlockDef {
  return resolveBlockDef(b.blockId, b.customBlockId, undefined, b.customDef);
}

function createDefaultManualInput(): ManualInputState {
  return {
    forward: false,
    backward: false,
    left: false,
    right: false,
    rotLeft: false,
    rotRight: false,
    brake: false,
    firePrimary: false,
    fireGroup: 'all',
    aimWorldX: 0,
    aimWorldY: 0,
  };
}

export const WORLD_HALF_W = 1200;
export const WORLD_HALF_H = 740;

export interface ManualInputState {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  rotLeft: boolean;
  rotRight: boolean;
  brake: boolean;
  firePrimary: boolean;
  fireGroup: 'all' | 'chemical' | 'direct' | 'guided';
  aimWorldX: number;
  aimWorldY: number;
}

export class BattleSimulation {
  public ships: BattleShip[] = [];
  public projectiles: Projectile[] = [];
  public missiles: Missile[] = [];
  public beams: BeamEffect[] = [];
  public flares: FlareDecoy[] = [];
  public towedDecoys: TowedDecoy[] = [];
  public particles: Particle[] = [];
  public asteroids: Asteroid[] = [];

  public arena: ArenaType = 'open';
  public worldHalfW = WORLD_HALF_W;
  public worldHalfH = WORLD_HALF_H;
  public controlMode: ControlMode = 'ai';
  public activeShipId: string | null = null;
  public activeTeams: TeamId[] = ['alpha', 'bravo'];
  public elapsed = 0;
  public winner: TeamId | 'draw' | null = null;
  public ended = false;
  public shake = 0;
  public ambientHeat = 0;

  public manualInput: ManualInputState = createDefaultManualInput();

  // Multiplayer per-team control overrides (null = use single-player defaults)
  public multiplayerMode = false;
  public teamControls: Record<
    TeamId,
    { mode: ControlMode; activeShipId: string | null; input: ManualInputState }
  > = {
    alpha: { mode: 'ai', activeShipId: null, input: createDefaultManualInput() },
    bravo: { mode: 'ai', activeShipId: null, input: createDefaultManualInput() },
    charlie: { mode: 'ai', activeShipId: null, input: createDefaultManualInput() },
    delta: { mode: 'ai', activeShipId: null, input: createDefaultManualInput() },
  };

  constructor() {}

  public exportSnapshot() {
    return {
      arena: this.arena,
      worldHalfW: this.worldHalfW,
      worldHalfH: this.worldHalfH,
      elapsed: this.elapsed,
      ended: this.ended,
      winner: this.winner,
      shake: this.shake,
      asteroids: this.asteroids,
      ships: this.ships.map((s) => ({
        ...s,
        stats: { ...s.stats },
        blocks: s.blocks.map((b) => ({ ...b })),
        crew: s.crew.map((c) => ({ ...c })),
      })),
      projectiles: this.projectiles.map((p) => ({ ...p })),
      missiles: this.missiles.map((m) => ({
        ...m,
        trail: m.trail.slice(-14),
      })),
      beams: this.beams.map((b) => ({ ...b })),
      flares: this.flares.map((f) => ({ ...f })),
      towedDecoys: this.towedDecoys.map((d) => ({ ...d })),
      particles: this.particles.slice(-160),
    };
  }

  public setupMatch(
    alphaBlueprints: ShipBlueprint[],
    bravoBlueprints: ShipBlueprint[],
    arena: ArenaType,
    controlMode: ControlMode,
  ): void {
    this.setupMultiMatch(
      { alpha: alphaBlueprints, bravo: bravoBlueprints },
      arena,
      controlMode,
    );
  }

  public setupMultiMatch(
    teamFleets: Partial<Record<TeamId, ShipBlueprint[]>>,
    arena: ArenaType,
    controlMode: ControlMode,
  ): void {
    this.ships = [];
    this.projectiles = [];
    this.missiles = [];
    this.beams = [];
    this.flares = [];
    this.towedDecoys = [];
    this.particles = [];
    this.asteroids = [];
    this.arena = arena;
    this.controlMode = controlMode;
    this.elapsed = 0;
    this.winner = null;
    this.ended = false;
    this.shake = 0;
    this.ambientHeat = arena === 'binary' ? 4.2 : 0;

    const activeTeams = TEAM_ORDER.filter((t) => (teamFleets[t]?.length ?? 0) > 0);
    this.activeTeams = activeTeams.length > 0 ? activeTeams : ['alpha', 'bravo'];

    const allBps = this.activeTeams.flatMap((t) => teamFleets[t] ?? []);
    const maxSide = Math.max(...this.activeTeams.map((t) => teamFleets[t]?.length ?? 0), 1);
    const maxShipBlocks = Math.max(...allBps.map((b) => b.blocks.length), 35);
    const giantExtra = maxShipBlocks > 85 ? 240 : 0;
    const multiExtra = this.activeTeams.length > 2 ? 420 : 0;
    const colsMax = Math.ceil(maxSide / 6);
    this.worldHalfW = Math.max(
      WORLD_HALF_W + giantExtra + multiExtra,
      1080 + colsMax * 320 + giantExtra + multiExtra,
    );
    this.worldHalfH = Math.max(
      WORLD_HALF_H + giantExtra * 0.5 + multiExtra,
      540 + Math.min(maxSide, 8) * 110 + giantExtra * 0.5 + multiExtra,
    );

    if (arena === 'asteroid') {
      const count = 9 + Math.floor(allBps.length * 0.5);
      for (let i = 0; i < count; i++) {
        const ax = (Math.random() * 2 - 1) * (this.worldHalfW * 0.42);
        const ay = (Math.random() * 2 - 1) * (this.worldHalfH * 0.58);
        if (Math.hypot(ax, ay) > Math.min(this.worldHalfW, this.worldHalfH) * 0.52) continue;
        const radius = 34 + Math.random() * 44;
        const verts: Array<{ a: number; r: number }> = [];
        const vCount = 9 + Math.floor(Math.random() * 4);
        for (let v = 0; v < vCount; v++) {
          const a = (v / vCount) * Math.PI * 2;
          const r = radius * (0.76 + Math.random() * 0.34);
          verts.push({ a, r });
        }
        this.asteroids.push({
          x: ax,
          y: ay,
          radius,
          angle: Math.random() * Math.PI * 2,
          omega: (Math.random() - 0.5) * 0.08,
          vertices: verts,
        });
      }
    }

    const spawnFleetClassic = (bps: ShipBlueprint[], team: TeamId) => {
      const count = bps.length;
      if (count === 0) return;
      const perCol = Math.min(6, Math.max(2, count <= 3 ? count : Math.ceil(count / Math.ceil(count / 5))));
      const numCols = Math.ceil(count / perCol);
      const maxRadius = Math.max(95, ...bps.map((bp) => computeShipStats(bp).boundingRadius));
      const colSpacing = Math.max(210, maxRadius * 1.48);
      const rowSpacing = Math.max(count <= 2 ? 250 : 210, maxRadius * 1.3);
      const frontX = Math.min(
        this.worldHalfW - 420,
        660 + Math.max(0, numCols - 1) * 90 + (maxRadius > 165 ? 180 : 0),
      );
      const dir = team === 'alpha' ? -1 : 1;
      const facing = team === 'alpha' ? 0 : Math.PI;

      bps.forEach((bp, i) => {
        const col = Math.floor(i / perCol);
        const row = i % perCol;
        const rowsInCol = col === numCols - 1 ? count - col * perCol : perCol;
        const y = (row - (rowsInCol - 1) / 2) * rowSpacing;
        const stagger = (row % 2) * 35;
        const x = dir * (frontX + col * colSpacing + stagger);
        this.ships.push(this.spawnShip(bp, team, x, y, facing));
      });
    };

    const spawnFleetRadial = (bps: ShipBlueprint[], team: TeamId, sectorIdx: number, totalSectors: number) => {
      const count = bps.length;
      if (count === 0) return;
      const sectorAngle = -Math.PI + (sectorIdx / totalSectors) * Math.PI * 2 + (totalSectors === 4 ? Math.PI * 0.25 : 0);
      const ringRadius = Math.min(this.worldHalfW, this.worldHalfH) * 0.62;
      const cx = Math.cos(sectorAngle) * ringRadius;
      const cy = Math.sin(sectorAngle) * ringRadius;
      const facing = sectorAngle + Math.PI; // face arena center
      const perpX = -Math.sin(sectorAngle);
      const perpY = Math.cos(sectorAngle);
      const backX = Math.cos(sectorAngle);
      const backY = Math.sin(sectorAngle);
      const maxRadius = Math.max(95, ...bps.map((bp) => computeShipStats(bp).boundingRadius));
      const rowSpacing = Math.max(220, maxRadius * 1.32);
      const perRow = Math.min(4, Math.max(1, count <= 3 ? count : Math.ceil(count / 2)));

      bps.forEach((bp, i) => {
        const depth = Math.floor(i / perRow);
        const lateralIdx = i % perRow;
        const inRow = depth === Math.floor((count - 1) / perRow) ? count - depth * perRow : perRow;
        const latOff = (lateralIdx - (inRow - 1) / 2) * rowSpacing;
        const x = cx + perpX * latOff + backX * (depth * Math.max(210, maxRadius * 1.38));
        const y = cy + perpY * latOff + backY * (depth * Math.max(210, maxRadius * 1.38));
        this.ships.push(this.spawnShip(bp, team, x, y, facing));
      });
    };

    if (this.activeTeams.length <= 2) {
      for (const team of this.activeTeams) {
        spawnFleetClassic(teamFleets[team] ?? [], team);
      }
    } else {
      this.activeTeams.forEach((team, idx) => {
        spawnFleetRadial(teamFleets[team] ?? [], team, idx, this.activeTeams.length);
      });
    }

    this.activeShipId =
      this.ships.find((s) => s.team === 'alpha')?.id ?? this.ships[0]?.id ?? null;
    for (const t of TEAM_ORDER) {
      this.teamControls[t].activeShipId = this.ships.find((s) => s.team === t)?.id ?? null;
    }
  }

  private spawnShip(
    bp: ShipBlueprint,
    team: TeamId,
    x: number,
    y: number,
    angle: number,
  ): BattleShip {
    const modelScale = clampModelScale(bp.modelScale);
    const effCellWorld = CELL_WORLD_SIZE * modelScale;
    const stats = computeShipStats(bp);
    const connectedSet = new Set(
      bp.blocks
        .filter((b) => !stats.disconnectedUids.includes(b.uid))
        .map((b) => b.uid),
    );

    const blocks: RuntimeBlock[] = bp.blocks.map((b) => {
      const customDef =
        b.blockId === 'custom' && b.customBlockId && bp.customBlocks
          ? bp.customBlocks.find((c) => c.id === b.customBlockId)
          : undefined;
      const def = resolveBlockDef(b.blockId, b.customBlockId, bp.customBlocks, customDef);
      const maxHp = Math.round(
        getBlockEffectiveHp(b, bp.customBlocks) * (b.blockId === 'core' ? 2.1 : 1.35),
      );
      const maxAmmo = def.ammoCapacity ?? 0;
      const disconnected = !connectedSet.has(b.uid);
      const guidanceModes =
        b.guidanceModes !== undefined
          ? normalizeGuidanceModes(b.guidanceModes, b.guidanceMode)
          : b.guidanceMode && b.guidanceMode !== 'none'
            ? normalizeGuidanceModes(undefined, b.guidanceMode)
            : normalizeGuidanceModes(def.defaultGuidanceModes, null);
      const seekers =
        b.seekers && b.seekers.length > 0
          ? normalizeSeekers(b.seekers, def.missileSeeker)
          : normalizeSeekers(def.defaultSeekers, def.missileSeeker);
      const eccmModes =
        b.eccmModes !== undefined
          ? normalizeEccmModes(b.eccmModes)
          : normalizeEccmModes(undefined, def.defaultEccm);
      return {
        uid: b.uid,
        blockId: b.blockId,
        customBlockId: b.customBlockId,
        customDef,
        gx: b.gx,
        gy: b.gy,
        localX: (b.gx - stats.comX) * effCellWorld,
        localY: (b.gy - stats.comY) * effCellWorld,
        rot: b.rot,
        paramValue: getBlockParam(b, bp.customBlocks),
        guidanceMode: guidanceModes[0] ?? 'none',
        guidanceModes,
        seekers,
        eccmModes,
        cost: getBlockCost(b, bp.customBlocks, customDef),
        hp: disconnected ? Math.round(maxHp * 0.4) : maxHp,
        maxHp,
        destroyed: false,
        cooldown: Math.random() * 0.35,
        ammo: maxAmmo,
        maxAmmo,
        turretAngle: (b.rot * Math.PI) / 2,
        flash: 0,
        recoilOffset: 0,
        ecmReady: 0,
        firingBeam: 0,
      };
    });

    // Check if majority of retractable radiators start retracted
    const retractables = blocks.filter((b) => getBlockDef(b).isRetractable);
    const startExtended =
      retractables.length === 0
        ? true
        : retractables.some((b) => b.paramValue >= 0.5);

    const aiStyle = bp.aiStyle ?? 'balanced';
    const defaultOrders: TacticalOrders = {
      range:
        aiStyle === 'brawler'
          ? 'close'
          : aiStyle === 'sniper' || aiStyle === 'stealth'
            ? 'long'
            : aiStyle === 'missile'
              ? 'kite'
              : 'medium',
      maneuver: aiStyle === 'brawler' ? 'rush' : aiStyle === 'missile' ? 'evade' : 'orbit',
      stance: aiStyle === 'stealth' ? 'stealth' : 'free',
      waypoint: null,
      focusTargetId: null,
    };

    const ship: BattleShip = {
      id: createUid(TEAM_META[team].id.slice(0, 1).toUpperCase()),
      team,
      nation: bp.nation ?? 'free',
      blueprintId: bp.id,
      name: bp.name,
      role: bp.role,
      accent: bp.accent,
      aiStyle,
      modelScale,
      stats,
      blocks,
      x,
      y,
      vx: Math.cos(angle) * 28,
      vy: Math.sin(angle) * 28,
      angle,
      omega: 0,
      fuelMass: stats.fuelMass,
      deltaVRemaining: stats.deltaV,
      maxDeltaV: Math.max(1, stats.deltaV),
      heat: stats.heatCap * 0.08,
      maxHeat: Math.max(40, stats.heatCap),
      tempK: 295,
      radiatorsExtended: startExtended,
      radiatorAnim: startExtended ? 1 : 0,
      activeRadar: aiStyle !== 'stealth',
      overheated: false,
      overheatTimer: 0,
      currentIr: startExtended ? stats.irIdleOpen : stats.irIdleClosed,
      currentEm: aiStyle === 'stealth' ? 0 : stats.radarEmit,
      jammingActive: aiStyle !== 'stealth' && stats.jammerPower > 0,
      jammerPower: aiStyle !== 'stealth' ? stats.jammerPower : 0,
      detectedByEnemy: false,
      detectedByRadar: false,
      detectedByIr: false,
      radarLockStrength: 0,
      irLockStrength: 0,
      lockStrength: 0.55,
      rwr: {
        status: 'none',
        lockCount: 0,
        missileWarning: false,
        hojWarning: false,
        range: stats.rwrRange,
        precision: stats.rwrPrecision,
        threats: [],
      },
      towedDecoyDeployed: stats.towedDecoyCount > 0,
      throttleMain: 0,
      throttleRev: 0,
      throttleLat: 0,
      throttleTurn: 0,
      alive: true,
      coreDestroyed: false,
      crewKnockedOut: false,
      crew: this.buildInitialCrew(blocks),
      reserveTimer: 0,
      ecmLeft: stats.ecmCharges,
      ecmCooldown: 0,
      damageDealt: 0,
      damageByKind: { chemical: 0, direct: 0, guided: 0 },
      damageTaken: 0,
      shotsFired: 0,
      shotsHit: 0,
      missilesLaunched: 0,
      missilesIntercepted: 0,
      flaresPopped: 0,
      decoysLost: 0,
      peakTempK: 295,
      deltaVSpent: 0,
      targetId: null,
      orders: defaultOrders,
      aiMemory: {
        strafeDir: Math.random() > 0.5 ? 1 : -1,
        strafeTimer: 2.5 + Math.random() * 2.5,
        dodgeTimer: 0,
        burstTimer: 0,
        lastFireTime: 0,
        hojSilenceTimer: 0,
        decoyAutoTimer: 0,
      },
      hitFlash: 0,
    };

    // Spawn tethered towed decoy entities for every winch block
    for (const blk of blocks) {
      const def = getBlockDef(blk);
      if (!def.towedDecoyHp || def.towedDecoyHp <= 0) continue;
      const p = blk.paramValue;
      const cableLen = def.towedDecoyLength ?? 108;
      this.towedDecoys.push({
        id: createUid('tdc'),
        ownerId: ship.id,
        team: ship.team,
        sourceBlockUid: blk.uid,
        x: ship.x - Math.cos(ship.angle) * cableLen,
        y: ship.y - Math.sin(ship.angle) * cableLen,
        vx: ship.vx,
        vy: ship.vy,
        hp: Math.round(def.towedDecoyHp * p),
        maxHp: Math.round(def.towedDecoyHp * p),
        cableLen,
        irStrength: (def.towedDecoyIr ?? 175) * p,
        rcsStrength: (def.towedDecoyRcs ?? 165) * p,
        active: ship.towedDecoyDeployed,
        cooldown: 0,
        maxCooldown: def.towedDecoyCooldown ?? 12,
      });
    }

    return ship;
  }

  private buildInitialCrew(blocks: RuntimeBlock[]): CrewMember[] {
    const core = blocks.find((b) => b.blockId === 'core') ?? blocks[0];
    const gun =
      blocks.find((b) => {
        const d = getBlockDef(b);
        return d.weaponKind && d.weaponKind !== 'pd';
      }) ?? core;
    const eng =
      blocks.find((b) => isReactorBlock(getBlockDef(b))) ??
      blocks.find((b) => b.blockId === 'fuel') ??
      core;
    const sns =
      blocks.find((b) => {
        if (b.blockId === 'core') return false;
        const d = getBlockDef(b);
        return Boolean(d.radarRange || d.irSensorRange || d.jammerPower || d.rwrRange);
      }) ?? core;

    const crew: CrewMember[] = [
      {
        id: createUid('crw'),
        role: 'pilot',
        originalRole: 'pilot',
        label: '舵手',
        hp: 100,
        maxHp: 100,
        alive: true,
        stationUid: core?.uid ?? '',
      },
      {
        id: createUid('crw'),
        role: 'gunner',
        originalRole: 'gunner',
        label: '炮手',
        hp: 100,
        maxHp: 100,
        alive: true,
        stationUid: gun?.uid ?? '',
      },
      {
        id: createUid('crw'),
        role: 'engineer',
        originalRole: 'engineer',
        label: '轮机',
        hp: 100,
        maxHp: 100,
        alive: true,
        stationUid: eng?.uid ?? '',
      },
      {
        id: createUid('crw'),
        role: 'sensor',
        originalRole: 'sensor',
        label: '航电',
        hp: 100,
        maxHp: 100,
        alive: true,
        stationUid: sns?.uid ?? '',
      },
    ];

    for (const b of blocks) {
      const def = getBlockDef(b);
      if (!def.crewSlots) continue;
      for (let i = 0; i < def.crewSlots; i++) {
        crew.push({
          id: createUid('crw'),
          role: 'reserve',
          originalRole: 'reserve',
          label: '备员',
          hp: 100,
          maxHp: 100,
          alive: true,
          stationUid: b.uid,
        });
      }
    }

    return crew;
  }

  public hasCrew(ship: BattleShip, role: CrewRole): boolean {
    return ship.crew.some((c) => c.alive && c.role === role);
  }

  private damageCrewMember(
    ship: BattleShip,
    member: CrewMember,
    amount: number,
    cause: string,
  ): void {
    if (!member.alive || !ship.alive) return;
    member.hp = Math.max(0, member.hp - amount);
    if (member.hp <= 0) {
      member.alive = false;
      member.causeOfDeath = cause;
      const lossHint: Record<CrewRole, string> = {
        pilot: '失去机动',
        gunner: '主炮停火',
        engineer: '散热降级',
        sensor: '航电失明',
        reserve: '损管减员',
      };
      this.spawnText(
        ship.x,
        ship.y - 52,
        `${member.label}阵亡 · ${lossHint[member.role]}`,
        '#fb7185',
      );
      if (member.role === 'sensor') {
        ship.activeRadar = false;
      }
      if (ship.crew.every((c) => !c.alive)) {
        ship.crewKnockedOut = true;
        ship.alive = false;
        this.spawnText(ship.x, ship.y - 72, '全员阵亡 · 失能', '#ef4444');
        this.particles.push({
          x: ship.x,
          y: ship.y,
          vx: 0,
          vy: 0,
          size: 16,
          color: '#fb7185',
          alpha: 0.85,
          life: 0.8,
          maxLife: 0.8,
          kind: 'ring',
        });
        soundEngine.playExplosion();
      }
    }
  }

  public getActiveShip(): BattleShip | null {
    return this.ships.find((s) => s.id === this.activeShipId) ?? null;
  }

  public toggleRadiators(shipId?: string): void {
    const ship = shipId ? this.ships.find((s) => s.id === shipId) : this.getActiveShip();
    if (!ship || !ship.alive) return;
    if (!this.hasCrew(ship, 'engineer')) {
      this.spawnText(ship.x, ship.y - 45, '无轮机长 · 散热锁死', '#fb7185');
      return;
    }
    ship.radiatorsExtended = !ship.radiatorsExtended;
    soundEngine.playSnap();
    this.spawnText(
      ship.x,
      ship.y - 45,
      ship.radiatorsExtended ? '散热板展开' : '散热板收起',
      ship.radiatorsExtended ? '#34d399' : '#94a3b8',
    );
  }

  public toggleRadar(shipId?: string): void {
    const ship = shipId ? this.ships.find((s) => s.id === shipId) : this.getActiveShip();
    if (!ship || !ship.alive) return;
    if (!this.hasCrew(ship, 'sensor')) {
      this.spawnText(ship.x, ship.y - 45, '无航电兵 · 雷达离线', '#fb7185');
      return;
    }
    ship.activeRadar = !ship.activeRadar;
    soundEngine.playSnap();
    this.spawnText(
      ship.x,
      ship.y - 45,
      ship.activeRadar ? '雷达开机' : '雷达静默',
      ship.activeRadar ? '#38bdf8' : '#a855f7',
    );
  }

  public toggleTowedDecoy(shipId?: string): void {
    const ship = shipId ? this.ships.find((s) => s.id === shipId) : this.getActiveShip();
    if (!ship || !ship.alive) return;
    const hasWinch = ship.blocks.some((b) => !b.destroyed && (getBlockDef(b).towedDecoyHp ?? 0) > 0);
    if (!hasWinch) {
      this.spawnText(ship.x, ship.y - 45, '未装备拖曳诱饵', '#94a3b8');
      return;
    }
    ship.towedDecoyDeployed = !ship.towedDecoyDeployed;
    for (const d of this.towedDecoys) {
      if (d.ownerId === ship.id && d.cooldown <= 0 && d.hp > 0) {
        d.active = ship.towedDecoyDeployed;
      }
    }
    soundEngine.playSnap();
    this.spawnText(
      ship.x,
      ship.y - 45,
      ship.towedDecoyDeployed ? '拖曳诱饵放出' : '拖曳诱饵收回',
      ship.towedDecoyDeployed ? '#f43f5e' : '#94a3b8',
    );
  }

  public popFlares(ship: BattleShip, count = 2): boolean {
    if (!ship.alive || ship.ecmLeft <= 0 || ship.ecmCooldown > 0) return false;
    if (!this.hasCrew(ship, 'sensor')) return false;
    const toPop = Math.min(count, ship.ecmLeft);
    ship.ecmLeft -= toPop;
    ship.ecmCooldown = 1.9;
    ship.flaresPopped += toPop;
    for (let i = 0; i < toPop; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const ejectAngle = ship.angle + side * (Math.PI * 0.55 + Math.random() * 0.4);
      const speed = 110 + Math.random() * 60;
      const isChaff = i % 2 === 1;
      this.flares.push({
        id: createUid(isChaff ? 'chf' : 'flr'),
        team: ship.team,
        kind: isChaff ? 'chaff' : 'flare',
        x: ship.x + Math.cos(ejectAngle) * 28,
        y: ship.y + Math.sin(ejectAngle) * 28,
        vx: ship.vx * 0.65 + Math.cos(ejectAngle) * speed,
        vy: ship.vy * 0.65 + Math.sin(ejectAngle) * speed,
        irStrength: isChaff ? 0 : 185,
        rcsStrength: isChaff ? 145 : 0,
        life: isChaff ? 4.4 : 3.6,
        maxLife: isChaff ? 4.4 : 3.6,
      });
    }
    soundEngine.playFlare();
    this.spawnText(ship.x, ship.y - 34, toPop >= 2 ? '热诱/箔条!' : '干扰箔弹!', '#fbbf24');
    return true;
  }

  public setOrders(shipId: string, patch: Partial<TacticalOrders>): void {
    const ship = this.ships.find((s) => s.id === shipId);
    if (!ship) return;
    ship.orders = { ...ship.orders, ...patch };
    if (patch.stance === 'stealth') {
      ship.radiatorsExtended = false;
      ship.activeRadar = false;
    } else if (patch.stance === 'free') {
      ship.radiatorsExtended = true;
      ship.activeRadar = true;
    }
  }

  public buildMatchRecord(): MatchRecord {
    const teamsInMatch = TEAM_ORDER.filter((t) => this.ships.some((s) => s.team === t));
    const shipEntries = this.ships.map((s) => {
      const initialCost = Math.max(
        s.stats.totalCost,
        s.blocks.reduce((sum, b) => sum + b.cost, 0),
      );
      const blocksLost = s.blocks.filter((b) => b.destroyed).length;
      const blocksTotal = s.blocks.length;
      let repairCost = 0;
      let ammoCost = 0;
      for (const b of s.blocks) {
        if (b.destroyed) {
          repairCost += b.cost;
        } else if (b.hp < b.maxHp) {
          repairCost += b.cost * ((b.maxHp - b.hp) / Math.max(1, b.maxHp)) * 0.45;
        }
        if (b.maxAmmo > 0 && b.maxAmmo < 9000) {
          const spent = Math.max(0, b.maxAmmo - b.ammo);
          const def = getBlockDef(b);
          const unitAmmoCost = def.weaponKind === 'guided' ? 6 : def.weaponKind === 'direct' ? 2 : 0.4;
          ammoCost += spent * unitAmmoCost;
        }
      }
      ammoCost += s.flaresPopped * 2 + s.decoysLost * 28;
      const lossCost = s.alive
        ? Math.min(initialCost, Math.round(repairCost + ammoCost))
        : Math.round(initialCost + ammoCost * 0.25);

      return {
        name: s.name,
        team: s.team,
        nation: s.nation,
        blueprintId: s.blueprintId,
        survived: s.alive,
        initialCost: Math.round(initialCost),
        lossCost,
        repairCost: Math.round(repairCost),
        ammoCost: Math.round(ammoCost),
        blocksLost,
        blocksTotal,
        damageDealt: Math.round(s.damageDealt),
        damageByKind: {
          chemical: Math.round(s.damageByKind.chemical),
          direct: Math.round(s.damageByKind.direct),
          guided: Math.round(s.damageByKind.guided),
        },
        peakTempK: Math.round(s.peakTempK),
        deltaVSpent: Math.round(s.deltaVSpent),
        deltaVRemaining: Math.round(s.deltaVRemaining),
        missilesIntercepted: s.missilesIntercepted,
        crewAlive: s.crew.filter((c) => c.alive).length,
        crewTotal: s.crew.length,
        crewKnockedOut: s.crewKnockedOut,
      };
    });

    const teamSummaries = teamsInMatch.map((team) => {
      const list = shipEntries.filter((e) => e.team === team);
      return {
        team,
        names: list.map((e) => e.name),
        survivors: list.filter((e) => e.survived).length,
        total: list.length,
        fleetCost: list.reduce((sum, e) => sum + e.initialCost, 0),
        lossCost: list.reduce((sum, e) => sum + e.lossCost, 0),
      };
    });

    const alpha = teamSummaries.find((t) => t.team === 'alpha');
    const bravo = teamSummaries.find((t) => t.team === 'bravo');

    return {
      id: createUid('match'),
      timestamp: Date.now(),
      durationSec: Math.round(this.elapsed * 10) / 10,
      winner: this.winner ?? 'draw',
      arena: this.arena,
      controlMode: this.controlMode,
      teamCount: teamsInMatch.length,
      alphaNames: alpha?.names ?? [],
      bravoNames: bravo?.names ?? [],
      alphaSurvivors: alpha?.survivors ?? 0,
      bravoSurvivors: bravo?.survivors ?? 0,
      teamSummaries,
      ships: shipEntries,
    };
  }

  public step(dt: number): void {
    if (this.ended) {
      this.updateParticles(dt);
      this.updateBeams(dt);
      this.shake = Math.max(0, this.shake - dt * 18);
      return;
    }

    this.elapsed += dt;
    this.shake = Math.max(0, this.shake - dt * 22);

    for (const ast of this.asteroids) {
      ast.angle += ast.omega * dt;
    }

    this.updateSensorLocks();
    this.updateRwr();

    for (const ship of this.ships) {
      if (!ship.alive) continue;
      this.updateShip(ship, dt);
    }

    this.updateTowedDecoys(dt);
    this.updateProjectiles(dt);
    this.updateMissiles(dt);
    this.updateFlares(dt);
    this.updateBeams(dt);
    this.updateParticles(dt);

    // Multi-team victory check
    const aliveTeams = this.activeTeams.filter((t) =>
      this.ships.some((s) => s.team === t && s.alive),
    );
    if (aliveTeams.length <= 1) {
      this.ended = true;
      this.winner = aliveTeams.length === 1 ? aliveTeams[0] : 'draw';
    }
  }

  private getAliveCapabilities(ship: BattleShip) {
    let fwdThrust = 0;
    let revThrust = 0;
    let latThrust = 0;
    let turnTorque = 0;
    let cooling = 0;
    let heatGen = this.ambientHeat;
    let powerGen = 0;
    let powerUse = 0;
    let irIdle = 0;
    let radarRange = 0;
    let irSensorRange = 0;
    let radarEmit = 0;
    let jammerPower = 0;
    let lockBonus = 0;

    for (const b of ship.blocks) {
      if (b.destroyed) continue;
      const def = getBlockDef(b);
      const p = b.paramValue;
      const reactor = isReactorBlock(def);
      if (reactor) {
        powerGen += def.powerGen * p;
        heatGen += def.heatGen * (p * p * 0.85 + 0.15);
        irIdle += def.irIdle * (ship.radiatorsExtended ? p : p * 0.65);
      } else {
        if (def.powerGen > 0) powerGen += def.powerGen;
        if (def.powerGen < 0) {
          const isEmSys = Boolean(def.radarRange || def.jammerPower);
          powerUse += Math.abs(def.powerGen) * (isEmSys && !ship.activeRadar ? 0.1 : 1);
        }
        heatGen += def.heatGen * (def.jammerPower && !ship.activeRadar ? 0.2 : 1);
      }

      if (def.isRadiator) {
        const scale = def.isRetractable ? 1 : p;
        if (def.isRetractable) {
          const factor = 0.12 + 0.88 * ship.radiatorAnim;
          cooling += def.cooling * factor;
          irIdle += def.irIdle * (0.18 + 0.82 * ship.radiatorAnim);
        } else {
          cooling += def.cooling * scale;
          irIdle += def.irIdle * scale;
        }
      } else if (!reactor) {
        cooling += def.cooling;
        irIdle += def.irIdle * (ship.radiatorsExtended ? 1 : 0.82);
      }

      if (def.thrusterKind && def.thrust) {
        const t = def.thrust * p;
        if (def.thrusterKind === 'rcs') {
          latThrust += t * 0.85;
          revThrust += t * 0.5;
          fwdThrust += t * 0.25;
        } else if (b.rot === 2) {
          fwdThrust += t;
        } else if (b.rot === 0) {
          revThrust += t;
        } else {
          latThrust += t * 0.8;
        }
      }

      const dx = b.localX / CELL_WORLD_SIZE;
      const dy = b.localY / CELL_WORLD_SIZE;
      const lever = Math.max(0.8, Math.sqrt(dx * dx + dy * dy));
      if (def.gyroTorque) {
        turnTorque += def.gyroTorque * (def.id !== 'core' ? p : 1);
      }
      if (def.torque) {
        turnTorque += def.torque * lever * (def.thrusterKind === 'rcs' ? p : 0.45 * p);
      }

      if (def.radarRange && ship.activeRadar) {
        radarRange = Math.max(radarRange, def.radarRange * (def.id !== 'core' ? p : 1));
      }
      if (def.irSensorRange) {
        irSensorRange = Math.max(irSensorRange, def.irSensorRange * (def.id !== 'core' ? p : 1));
      }
      if (def.radarEmit && ship.activeRadar) {
        radarEmit += def.radarEmit * p;
      }
      if (def.jammerPower && ship.activeRadar) {
        jammerPower += def.jammerPower * p;
      }
      if (def.lockBonus) {
        if (def.radarRange && !def.irSensorRange && !ship.activeRadar) continue;
        lockBonus += def.lockBonus * (def.id !== 'core' ? p : 1);
      }
    }

    const hasEngineer = this.hasCrew(ship, 'engineer');
    const hasSensor = this.hasCrew(ship, 'sensor');
    const engScale = hasEngineer ? 1.0 : 0.52;
    const sensorScale = hasSensor ? 1.0 : 0.35;
    const powerFactor =
      powerUse > 0 ? Math.min(1.15, Math.max(0.35, (powerGen * (hasEngineer ? 1 : 0.6)) / powerUse)) : 1;
    return {
      fwdThrust,
      revThrust,
      latThrust,
      turnTorque,
      cooling: cooling * engScale,
      heatGen,
      powerGen: powerGen * (hasEngineer ? 1 : 0.6),
      powerUse,
      powerFactor,
      irIdle,
      radarRange: hasSensor ? radarRange : 0,
      irSensorRange: irSensorRange * sensorScale,
      radarEmit: hasSensor ? radarEmit : 0,
      jammerPower: hasSensor ? Math.min(0.85, jammerPower) : 0,
      lockBonus: hasSensor ? Math.min(0.65, lockBonus) : 0,
    };
  }

  private updateSensorLocks(): void {
    const binaryNoise = this.arena === 'binary' ? 0.78 : 1.0;

    // Precompute live capabilities so we don't recompute per pair
    const capsMap = new Map<string, ReturnType<BattleSimulation['getAliveCapabilities']>>();
    for (const s of this.ships) {
      if (!s.alive) continue;
      const c = this.getAliveCapabilities(s);
      capsMap.set(s.id, c);
      s.jammerPower = c.jammerPower;
      s.jammingActive = c.jammerPower > 0 && s.activeRadar && this.hasCrew(s, 'sensor');
    }

    for (const target of this.ships) {
      if (!target.alive) continue;
      let bestRadar = 0;
      let bestIr = 0;
      let radarDetected = false;
      let irDetected = false;

      // Nearby friendly jammer also provides partial escort electronic cover
      let effectiveJam = target.jammingActive ? target.jammerPower : 0;
      for (const ally of this.ships) {
        if (!ally.alive || ally.team !== target.team || ally.id === target.id || !ally.jammingActive) continue;
        if (Math.hypot(ally.x - target.x, ally.y - target.y) < 380) {
          effectiveJam = Math.max(effectiveJam, ally.jammerPower * 0.55);
        }
      }

      for (const observer of this.ships) {
        if (!observer.alive || observer.team === target.team) continue;
        const obsCaps = capsMap.get(observer.id);
        if (!obsCaps) continue;
        const dist = Math.hypot(target.x - observer.x, target.y - observer.y);

        // === Channel 1: Active Radar Detection (RCS & Jamming sensitive) ===
        const rcsScale = Math.sqrt(Math.max(12, target.stats.rcs) / 90);
        const emBoost = target.currentEm > 0 ? 1.48 : 1.0;
        const jamPenalty = 1 - Math.min(0.62, effectiveJam * 0.72);
        const effRadarDist = obsCaps.radarRange * rcsScale * emBoost * jamPenalty * binaryNoise;

        if (obsCaps.radarRange > 0 && dist <= Math.max(effRadarDist, 240)) {
          radarDetected = true;
          const q = clamp(
            (1 - dist / (Math.max(effRadarDist, 240) * 1.15)) * 1.15 * (1 - effectiveJam * 0.35) +
              obsCaps.lockBonus * 0.45,
            0.22,
            1.0,
          );
          bestRadar = Math.max(bestRadar, q);
        }

        // === Channel 2: Passive Infrared Detection (Heat & Plume sensitive) ===
        const irScale = clamp(Math.sqrt(Math.max(5, target.currentIr) / 48), 0.35, 1.65);
        const effIrDist = obsCaps.irSensorRange * irScale * binaryNoise;

        if (obsCaps.irSensorRange > 0 && dist <= Math.max(effIrDist, 260)) {
          irDetected = true;
          const q = clamp(
            (1 - dist / (Math.max(effIrDist, 260) * 1.15)) * 1.12 + obsCaps.lockBonus * 0.32,
            0.24,
            1.0,
          );
          bestIr = Math.max(bestIr, q);
        }
      }

      target.detectedByRadar = radarDetected;
      target.detectedByIr = irDetected;
      target.detectedByEnemy = radarDetected || irDetected;
      target.radarLockStrength = target.radarLockStrength * 0.88 + bestRadar * 0.12;
      target.irLockStrength = target.irLockStrength * 0.88 + bestIr * 0.12;
      const combined = Math.max(bestRadar, bestIr, 0.22);
      target.lockStrength = target.lockStrength * 0.88 + combined * 0.12;
    }
  }

  private updateRwr(): void {
    for (const ship of this.ships) {
      if (!ship.alive) {
        ship.rwr = { status: 'none', lockCount: 0, missileWarning: false, hojWarning: false, range: 0, precision: 0, threats: [] };
        continue;
      }
      const hasSensor = this.hasCrew(ship, 'sensor');
      let maxRange = 0;
      let precision = 0;
      for (const b of ship.blocks) {
        if (b.destroyed) continue;
        const d = getBlockDef(b);
        if (d.rwrRange) {
          maxRange = Math.max(maxRange, d.rwrRange * (d.id !== 'core' ? b.paramValue : 1));
          precision = Math.max(precision, d.rwrPrecision ?? 0.55);
        }
      }
      if (!hasSensor) {
        maxRange *= 0.25;
        precision *= 0.35;
      }

      const threats: RwrThreat[] = [];
      let lockCount = 0;
      let missileWarning = false;
      let hojWarning = false;

      // Enemy radar / jammer emitters & lock-ons
      for (const other of this.ships) {
        if (!other.alive || other.team === ship.team) continue;
        const dist = Math.hypot(other.x - ship.x, other.y - ship.y);
        if (dist > maxRange) continue;
        if (other.activeRadar && other.currentEm > 15) {
          const isLocking = other.targetId === ship.id;
          if (isLocking) lockCount += 1;
          threats.push({
            angle: Math.atan2(other.y - ship.y, other.x - ship.x),
            kind: isLocking ? 'lock' : 'search',
            dist,
            sourceId: other.id,
          });
        }
      }

      // Incoming missiles (launch warning + HOJ alert!)
      for (const m of this.missiles) {
        if (m.team === ship.team) continue;
        const dist = Math.hypot(m.x - ship.x, m.y - ship.y);
        if (dist > Math.max(920, maxRange * 0.85)) continue;
        const targetingMe = m.targetId === ship.id && !m.spoofedById;
        if (!targetingMe) continue;
        const hasRadarSeeker = m.seekers.includes('arh') || m.seekers.includes('sarh');
        const hasHoj = m.guidanceModes.includes('hoj') || m.eccmModes.includes('sidelobe');
        const irDetectClose = dist < 440 + precision * 260;
        if (hasRadarSeeker || hasHoj || irDetectClose) {
          missileWarning = true;
          if (hasHoj) hojWarning = true;
          threats.push({
            angle: Math.atan2(m.y - ship.y, m.x - ship.x),
            kind: 'launch',
            dist,
            sourceId: m.id,
            hasHoj,
            seeker: m.seeker,
          });
        }
      }

      const status = missileWarning ? 'launch' : lockCount > 0 ? 'lock' : threats.length > 0 ? 'search' : 'none';
      ship.rwr = { status, lockCount, missileWarning, hojWarning, range: maxRange, precision, threats };
    }
  }

  private updateTowedDecoys(dt: number): void {
    for (const d of this.towedDecoys) {
      const owner = this.ships.find((s) => s.id === d.ownerId);
      const winchAlive = owner?.alive && owner.blocks.some((b) => b.uid === d.sourceBlockUid && !b.destroyed);
      if (!owner || !winchAlive) {
        d.active = false;
        continue;
      }
      if (d.hp <= 0) {
        d.active = false;
        d.cooldown = Math.max(0, d.cooldown - dt);
        if (d.cooldown <= 0 && owner.towedDecoyDeployed) {
          d.hp = d.maxHp;
          d.active = true;
          d.x = owner.x - Math.cos(owner.angle) * Math.min(48, d.cableLen);
          d.y = owner.y - Math.sin(owner.angle) * Math.min(48, d.cableLen);
          this.spawnText(owner.x, owner.y - 42, '拖曳诱饵补放', '#fb7185');
        }
        continue;
      }
      d.active = owner.towedDecoyDeployed;
      if (!d.active) continue;
      // Trail smoothly behind stern with gentle harmonic sway
      const sway = Math.sin(this.elapsed * 2.1 + d.cableLen * 0.1) * 0.24;
      const targetAngle = owner.angle + Math.PI + sway;
      const tx = owner.x + Math.cos(targetAngle) * d.cableLen;
      const ty = owner.y + Math.sin(targetAngle) * d.cableLen;
      const follow = Math.min(1, dt * 4.2);
      d.vx = (tx - d.x) * 4.0;
      d.vy = (ty - d.y) * 4.0;
      d.x += (tx - d.x) * follow;
      d.y += (ty - d.y) * follow;
    }
  }

  private pickTarget(ship: BattleShip): BattleShip | null {
    const enemies = this.ships.filter((s) => s.team !== ship.team && s.alive);
    if (enemies.length === 0) return null;

    if (ship.orders.focusTargetId) {
      const focused = enemies.find((e) => e.id === ship.orders.focusTargetId);
      if (focused) return focused;
    }

    const hasHojWeapon = ship.blocks.some(
      (b) => !b.destroyed && (b.guidanceModes.includes('hoj') || b.eccmModes.includes('sidelobe')),
    );

    let best: BattleShip | null = null;
    let bestScore = -Infinity;
    for (const e of enemies) {
      const d = Math.hypot(e.x - ship.x, e.y - ship.y);
      const detectBonus = e.detectedByEnemy ? 240 : -420;
      const hpRatio =
        e.blocks.reduce((sum, b) => sum + (b.destroyed ? 0 : b.hp), 0) /
        Math.max(1, e.blocks.reduce((sum, b) => sum + b.maxHp, 0));
      const woundBonus = (1 - hpRatio) * 260;
      const hojBonus = hasHojWeapon && (e.jammingActive || e.currentEm > 35) ? 280 : 0;
      const score = -d + detectBonus + e.lockStrength * 120 + woundBonus + hojBonus;
      if (score > bestScore) {
        bestScore = score;
        best = e;
      }
    }
    return best;
  }

  private updateShip(ship: BattleShip, dt: number): void {
    const caps = this.getAliveCapabilities(ship);
    ship.ecmCooldown = Math.max(0, ship.ecmCooldown - dt);
    ship.hitFlash = Math.max(0, ship.hitFlash - dt * 4);
    ship.currentEm = caps.radarEmit;

    const hasPilot = this.hasCrew(ship, 'pilot');
    const hasGunner = this.hasCrew(ship, 'gunner');
    const hasEngineer = this.hasCrew(ship, 'engineer');
    const hasSensor = this.hasCrew(ship, 'sensor');

    // Reserve crew auto-takes over fallen critical stations after a short delay
    const criticalOrder: Array<{ role: CrewRole; label: string }> = [
      { role: 'pilot', label: '舵手' },
      { role: 'gunner', label: '炮手' },
      { role: 'engineer', label: '轮机' },
      { role: 'sensor', label: '航电' },
    ];
    const missing = criticalOrder.find((r) => !this.hasCrew(ship, r.role));
    const reserve = ship.crew.find((c) => c.alive && c.role === 'reserve');
    if (missing && reserve) {
      ship.reserveTimer += dt;
      if (ship.reserveTimer >= 3.2) {
        ship.reserveTimer = 0;
        reserve.role = missing.role;
        reserve.label = missing.label;
        this.spawnText(ship.x, ship.y - 46, `备员接替 ${missing.label}`, '#34d399');
      }
    } else {
      ship.reserveTimer = 0;
    }

    if (!hasSensor) {
      ship.activeRadar = false;
    }

    // Animate radiator deployment smoothly (frozen if engineer dead)
    if (hasEngineer) {
      const targetAnim = ship.radiatorsExtended ? 1 : 0;
      ship.radiatorAnim += (targetAnim - ship.radiatorAnim) * Math.min(1, dt * 4.5);
    }

    const target = this.pickTarget(ship);
    ship.targetId = target?.id ?? null;

    // Determine control inputs (supports both single-player & multiplayer per-team control)
    const teamCtrl = this.teamControls[ship.team];
    const effMode = this.multiplayerMode ? teamCtrl.mode : this.controlMode;
    const effActiveId = this.multiplayerMode ? teamCtrl.activeShipId : this.activeShipId;
    const activeInput = this.multiplayerMode ? teamCtrl.input : this.manualInput;

    const isManualControlled = effMode === 'manual' && ship.id === effActiveId;
    const isCommandControlled = effMode === 'command' && ship.id === effActiveId;

    let cmdFwd = 0; // -1..1
    let cmdLat = 0; // -1..1 (right/starboard positive)
    let cmdTurn = 0; // -1..1 (clockwise positive)
    let wantFire = false;
    let aimX = target ? target.x : ship.x + Math.cos(ship.angle) * 400;
    let aimY = target ? target.y : ship.y + Math.sin(ship.angle) * 400;

    if (isManualControlled) {
      cmdFwd = (activeInput.forward ? 1 : 0) - (activeInput.backward ? 1 : 0);
      cmdLat = (activeInput.right ? 1 : 0) - (activeInput.left ? 1 : 0);
      cmdTurn = (activeInput.rotRight ? 1 : 0) - (activeInput.rotLeft ? 1 : 0);
      aimX = activeInput.aimWorldX;
      aimY = activeInput.aimWorldY;
      wantFire = activeInput.firePrimary;

      if (activeInput.brake) {
        const speed = Math.hypot(ship.vx, ship.vy);
        if (speed > 4) {
          const cos = Math.cos(ship.angle);
          const sin = Math.sin(ship.angle);
          const localVx = ship.vx * cos + ship.vy * sin;
          const localVy = -ship.vx * sin + ship.vy * cos;
          cmdFwd = clamp(-localVx / 55, -1, 1);
          cmdLat = clamp(-localVy / 45, -1, 1);
        }
      }
    } else if (target) {
      const ai = this.computeAutopilot(ship, target, caps, isCommandControlled, dt);
      cmdFwd = ai.cmdFwd;
      cmdLat = ai.cmdLat;
      cmdTurn = ai.cmdTurn;
      wantFire = ai.wantFire;
      aimX = target.x;
      aimY = target.y;
    }

    // Pilot dead => lose maneuvering & steering control (drift on inertia!)
    if (!hasPilot) {
      cmdFwd = 0;
      cmdLat = 0;
      cmdTurn = 0;
    }
    // Gunner dead => offensive main weapons cannot fire (PD laser auto-defends)
    if (!hasGunner) {
      wantFire = false;
    }

    // Apply Δv budget & physics acceleration
    const curMass = Math.max(8, ship.stats.dryMass + ship.fuelMass);
    const hasFuel = ship.deltaVRemaining > 0.5;
    const accelScale = 0.62; // tuned so tactical combat feels crisp & readable

    const effFwd = hasFuel ? cmdFwd : 0;
    const effLat = hasFuel ? cmdLat : 0;

    let fwdForce = 0;
    if (effFwd > 0) fwdForce = effFwd * caps.fwdThrust;
    else if (effFwd < 0) fwdForce = effFwd * caps.revThrust;

    const latForce = effLat * caps.latThrust;

    const cos = Math.cos(ship.angle);
    const sin = Math.sin(ship.angle);
    const ax = ((fwdForce * cos - latForce * sin) / curMass) * accelScale * 18;
    const ay = ((fwdForce * sin + latForce * cos) / curMass) * accelScale * 18;

    ship.vx += ax * dt;
    ship.vy += ay * dt;

    // Gentle speed cap for arena readability (keeps high-speed railgun chases exciting)
    const maxSpeed = 240;
    const spd = Math.hypot(ship.vx, ship.vy);
    if (spd > maxSpeed) {
      ship.vx = (ship.vx / spd) * maxSpeed;
      ship.vy = (ship.vy / spd) * maxSpeed;
    }

    // Rotational physics (gyro works without Δv; RCS boosts turn with tiny fuel cost)
    const turnAccel = (caps.turnTorque / Math.max(120, ship.stats.moi)) * 1.45;
    ship.omega += cmdTurn * turnAccel * dt;
    ship.omega *= Math.pow(0.18, dt); // smooth angular damping for crisp aiming
    ship.omega = clamp(ship.omega, -2.6, 2.6);
    ship.angle = wrapAngle(ship.angle + ship.omega * dt);

    // Move ship
    ship.x += ship.vx * dt;
    ship.y += ship.vy * dt;

    // Soft arena boundary steering
    const margin = 90;
    if (ship.x < -this.worldHalfW + margin) ship.vx += 130 * dt;
    if (ship.x > this.worldHalfW - margin) ship.vx -= 130 * dt;
    if (ship.y < -this.worldHalfH + margin) ship.vy += 130 * dt;
    if (ship.y > this.worldHalfH - margin) ship.vy -= 130 * dt;
    ship.x = clamp(ship.x, -this.worldHalfW + 25, this.worldHalfW - 25);
    ship.y = clamp(ship.y, -this.worldHalfH + 25, this.worldHalfH - 25);

    // Asteroid collision bounce
    for (const ast of this.asteroids) {
      const dx = ship.x - ast.x;
      const dy = ship.y - ast.y;
      const dist = Math.hypot(dx, dy);
      const minD = ast.radius + Math.max(46, ship.stats.boundingRadius * 0.56);
      if (dist < minD && dist > 0.01) {
        const nx = dx / dist;
        const ny = dy / dist;
        ship.x = ast.x + nx * minD;
        ship.y = ast.y + ny * minD;
        const vn = ship.vx * nx + ship.vy * ny;
        if (vn < 0) {
          ship.vx -= 1.45 * vn * nx;
          ship.vy -= 1.45 * vn * ny;
        }
      }
    }

    // Track throttle visuals
    ship.throttleMain = hasFuel ? Math.max(0, effFwd) : 0;
    ship.throttleRev = hasFuel ? Math.max(0, -effFwd) : 0;
    ship.throttleLat = hasFuel ? effLat : 0;
    ship.throttleTurn = cmdTurn;

    // Consume Δv and generate exhaust plume heat & IR
    let plumeHeat = 0;
    let plumeIr = 0;
    let dvBurn = 0;

    if (hasFuel && (Math.abs(effFwd) > 0.04 || Math.abs(effLat) > 0.04)) {
      const burnRatio = Math.min(1, Math.hypot(effFwd, effLat));
      const ispFactor = Math.max(260, ship.stats.avgIsp);
      const totalThrustBurn = Math.abs(fwdForce) + Math.abs(latForce);
      // Scaled realistically so chemical ships burn out Δv noticeably faster than ion/ntr!
      dvBurn = (totalThrustBurn / curMass) * dt * 8.5;
      const fuelBurn = (dvBurn / (ispFactor * 9.81)) * curMass * 1.1;
      ship.deltaVRemaining = Math.max(0, ship.deltaVRemaining - dvBurn);
      ship.deltaVSpent += dvBurn;
      ship.fuelMass = Math.max(0, ship.fuelMass - fuelBurn);

      for (const b of ship.blocks) {
        if (b.destroyed) continue;
        const def = getBlockDef(b);
        if (!def.thrusterKind) continue;
        const isMain = def.thrusterKind !== 'rcs' && b.rot === 2;
        const isRev = def.thrusterKind !== 'rcs' && b.rot === 0;
        if (isMain && effFwd > 0.05) {
          plumeHeat += (def.plumeHeat ?? 0) * effFwd * b.paramValue;
          plumeIr += (def.plumeIr ?? 0) * effFwd * b.paramValue;
          this.spawnPlumeParticle(ship, b, effFwd);
        } else if (isRev && effFwd < -0.05) {
          plumeHeat += (def.plumeHeat ?? 0) * Math.abs(effFwd) * b.paramValue;
          plumeIr += (def.plumeIr ?? 0) * Math.abs(effFwd) * b.paramValue;
          this.spawnPlumeParticle(ship, b, Math.abs(effFwd));
        } else if (def.thrusterKind === 'rcs' && burnRatio > 0.1) {
          plumeHeat += (def.plumeHeat ?? 0) * 0.45 * burnRatio;
          plumeIr += (def.plumeIr ?? 0) * 0.45 * burnRatio;
        }
      }
    }

    // Thermodynamics (Stefan-Boltzmann inspired: hotter radiators radiate far more MW)
    const heatRatio = clamp(ship.heat / ship.maxHeat, 0, 1.4);
    const radEfficiency = 0.42 + 1.45 * Math.pow(heatRatio, 1.4);
    const totalCooling = caps.cooling * radEfficiency;
    const netHeatRate = caps.heatGen + plumeHeat - totalCooling;
    ship.heat = clamp(ship.heat + netHeatRate * dt, 0, ship.maxHeat * 1.12);

    // Derive hull/radiator temperature in Kelvin
    ship.tempK = 285 + Math.pow(clamp(ship.heat / ship.maxHeat, 0, 1.2), 1.05) * 1120;
    if (ship.tempK > ship.peakTempK) ship.peakTempK = ship.tempK;

    // Extreme heat cooks the crew alive inside the tin can!
    if (ship.tempK > 1160) {
      const cookRate = ((ship.tempK - 1160) / 180) * 2.2 * (1 - ship.stats.thermalShield) * dt;
      for (const c of ship.crew) {
        if (!c.alive) continue;
        this.damageCrewMember(ship, c, cookRate, '高温失温');
      }
      if (!ship.alive) return;
    }

    // Overheat logic
    if (ship.heat >= ship.maxHeat && !ship.overheated) {
      ship.overheated = true;
      ship.overheatTimer = 0.6;
      this.spawnText(ship.x, ship.y - 50, '过热警报!', '#ef4444');
    } else if (ship.overheated && ship.heat <= ship.maxHeat * 0.78) {
      ship.overheated = false;
    }

    // Update current IR Signature (radiator temp glow + exhaust plume!)
    const glowFactor = 1 + Math.pow(clamp(ship.heat / ship.maxHeat, 0, 1.2), 1.6) * (ship.radiatorsExtended ? 1.85 : 0.65);
    ship.currentIr = caps.irIdle * glowFactor + plumeIr;

    // Deepened AI Defensive ECM & HOJ radar-silence timers
    ship.aiMemory.hojSilenceTimer = Math.max(0, ship.aiMemory.hojSilenceTimer - dt);
    if (!isManualControlled) {
      if (ship.rwr.hojWarning && ship.activeRadar && ship.aiMemory.hojSilenceTimer <= 0 && this.hasCrew(ship, 'sensor')) {
        ship.activeRadar = false;
        ship.aiMemory.hojSilenceTimer = 3.8;
        this.spawnText(ship.x, ship.y - 44, 'RWR: HOJ静默规避', '#c084fc');
      } else if (!ship.rwr.hojWarning && ship.aiMemory.hojSilenceTimer <= 0 && ship.aiStyle !== 'stealth' && (!ship.orders || ship.orders.stance !== 'stealth') && this.hasCrew(ship, 'sensor')) {
        ship.activeRadar = true;
      }

      if (ship.rwr.missileWarning && !ship.towedDecoyDeployed && ship.stats.towedDecoyCount > 0) {
        ship.towedDecoyDeployed = true;
      }

      const dangerousMissile = this.missiles.find(
        (m) =>
          m.team !== ship.team &&
          m.targetId === ship.id &&
          !m.spoofedById &&
          m.gateOffTimer <= 0 &&
          Math.hypot(m.x - ship.x, m.y - ship.y) < 390 + ship.rwr.precision * 120,
      );
      if (dangerousMissile && ship.ecmLeft > 0 && ship.ecmCooldown <= 0) {
        const popCount = dangerousMissile.seekers.length > 1 || dangerousMissile.eccmModes.length > 0 ? 3 : 2;
        this.popFlares(ship, popCount);
      }
    }

    // Update weapon blocks & firing
    this.updateWeapons(ship, target, aimX, aimY, wantFire, isManualControlled, caps.powerFactor, dt);
  }

  private computeAutopilot(
    ship: BattleShip,
    target: BattleShip,
    caps: ReturnType<BattleSimulation['getAliveCapabilities']>,
    useOrders: boolean,
    dt: number,
  ) {
    ship.aiMemory.strafeTimer -= dt;
    if (ship.aiMemory.strafeTimer <= 0) {
      ship.aiMemory.strafeDir *= -1;
      ship.aiMemory.strafeTimer = 2.2 + Math.random() * 2.8;
    }

    const dx = target.x - ship.x;
    const dy = target.y - ship.y;
    const dist = Math.hypot(dx, dy);
    const angleToTarget = Math.atan2(dy, dx);

    // Lead aim slightly for turning
    const desiredAngle = angleToTarget;
    const angleErr = wrapAngle(desiredAngle - ship.angle);
    let cmdTurn = clamp(angleErr * 2.4 - ship.omega * 0.6, -1, 1);

    let preferredDist = 420;
    if (useOrders) {
      if (ship.orders.range === 'close') preferredDist = 240;
      else if (ship.orders.range === 'medium') preferredDist = 460;
      else if (ship.orders.range === 'long') preferredDist = 760;
      else if (ship.orders.range === 'kite') preferredDist = 860;
    } else {
      if (ship.aiStyle === 'brawler') preferredDist = 260;
      else if (ship.aiStyle === 'sniper') preferredDist = 740;
      else if (ship.aiStyle === 'missile') preferredDist = 820;
      else if (ship.aiStyle === 'stealth') preferredDist = 640;
      else preferredDist = 460;
    }

    // AI Thermal & Radiator Management
    if (!useOrders || ship.orders.stance !== 'stealth') {
      if (ship.heat > ship.maxHeat * 0.72) {
        ship.radiatorsExtended = true;
      } else if (ship.aiStyle === 'stealth' && ship.heat < ship.maxHeat * 0.35 && dist > 480) {
        ship.radiatorsExtended = false;
      }
    }

    let cmdFwd = 0;
    let cmdLat = 0;

    // Waypoint override in command mode
    if (useOrders && ship.orders.waypoint) {
      const wx = ship.orders.waypoint.x - ship.x;
      const wy = ship.orders.waypoint.y - ship.y;
      const wDist = Math.hypot(wx, wy);
      if (wDist < 55) {
        ship.orders.waypoint = null;
      } else {
        const wAng = Math.atan2(wy, wx);
        const wLocalX = Math.cos(wAng - ship.angle);
        const wLocalY = Math.sin(wAng - ship.angle);
        cmdFwd = clamp(wLocalX * 1.1, -0.9, 1);
        cmdLat = clamp(wLocalY * 1.2, -1, 1);
        cmdTurn = clamp(wrapAngle(angleToTarget - ship.angle) * 2.2 - ship.omega * 0.55, -1, 1);
      }
    } else {
      const maneuver = useOrders ? ship.orders.maneuver : ship.aiStyle === 'brawler' ? 'rush' : ship.aiStyle === 'missile' ? 'evade' : 'orbit';
      const distErr = dist - preferredDist;

      // Save Δv when already near preferred band
      const ecoMul = maneuver === 'eco' || ship.deltaVRemaining < ship.maxDeltaV * 0.22 ? 0.45 : 1.0;

      if (maneuver === 'rush') {
        cmdFwd = distErr > 40 ? 1.0 : distErr < -90 ? -0.5 : 0.15;
        cmdLat = ship.aiMemory.strafeDir * 0.65;
      } else if (maneuver === 'evade') {
        cmdFwd = clamp(distErr / 240, -0.85, 0.85) * ecoMul;
        cmdLat = Math.sin(this.elapsed * 2.4 + ship.x * 0.01) * 0.95;
      } else {
        // orbit / eco
        if (Math.abs(distErr) > 70) {
          cmdFwd = clamp(distErr / 220, -0.75, 0.85) * ecoMul;
        }
        cmdLat = ship.aiMemory.strafeDir * 0.72 * ecoMul;
      }

      // RWR-driven notch / crank perpendicular dodge against incoming missiles
      const threat = this.missiles.find(
        (m) =>
          m.team !== ship.team &&
          m.targetId === ship.id &&
          !m.spoofedById &&
          Math.hypot(m.x - ship.x, m.y - ship.y) < 380 + ship.rwr.precision * 180,
      );
      if (threat && ship.deltaVRemaining > 18) {
        const threatAng = Math.atan2(threat.vy, threat.vx);
        const side = Math.sin(threatAng - ship.angle) >= 0 ? -1 : 1;
        cmdLat = side;
        // Slight crank back to bleed missile Δv if enemy radar is locking us
        cmdFwd = ship.rwr.lockCount > 0 ? clamp(cmdFwd - 0.35, -0.8, 0.4) : Math.max(-0.5, cmdFwd);
      } else if (ship.rwr.lockCount > 0 && (ship.aiStyle === 'stealth' || ship.aiStyle === 'sniper' || ship.aiStyle === 'missile')) {
        cmdLat = Math.sign(cmdLat || ship.aiMemory.strafeDir) * Math.max(Math.abs(cmdLat), 0.78);
      }
    }

    // Fire decision (throttle fire when overheated or thermal stance)
    let wantFire = target.detectedByEnemy || dist < 520;
    if (ship.overheated) wantFire = false;
    if (useOrders && ship.orders.stance === 'thermal' && ship.heat > ship.maxHeat * 0.72) {
      wantFire = false;
    }
    if (useOrders && ship.orders.stance === 'stealth' && dist > 620) {
      wantFire = false;
    }

    // Emergency brake if very low heat margin on AI non-brawler
    if (!caps.cooling && ship.heat > ship.maxHeat * 0.88) {
      wantFire = false;
    }

    return { cmdFwd, cmdLat, cmdTurn, wantFire };
  }

  private updateWeapons(
    ship: BattleShip,
    target: BattleShip | null,
    aimX: number,
    aimY: number,
    wantFire: boolean,
    isManual: boolean,
    powerFactor: number,
    dt: number,
  ): void {
    const cos = Math.cos(ship.angle);
    const sin = Math.sin(ship.angle);

    for (const b of ship.blocks) {
      if (b.destroyed) continue;
      b.flash = Math.max(0, b.flash - dt * 6);
      b.recoilOffset = Math.max(0, b.recoilOffset - dt * 16);
      b.firingBeam = Math.max(0, b.firingBeam - dt * 8);

      const def = getBlockDef(b);
      if (!def.weaponKind) continue;

      const cooldownRate = (ship.overheated ? 0.35 : 1.0) * powerFactor;
      b.cooldown = Math.max(0, b.cooldown - dt * cooldownRate);

      // Weapon world position
      const wx = ship.x + b.localX * cos - b.localY * sin;
      const wy = ship.y + b.localX * sin + b.localY * cos;

      const baseFacing = ship.angle + (b.rot * Math.PI) / 2;
      const arc = def.turretArc ?? Math.PI;

      // === Point Defense auto-intercepts missiles ===
      if (def.weaponKind === 'pd') {
        const range = def.range ?? 360;
        let pdTargetMissile: Missile | null = null;
        let bestDist = range;
        for (const m of this.missiles) {
          if (m.team === ship.team) continue;
          const d = Math.hypot(m.x - wx, m.y - wy);
          if (d < bestDist) {
            bestDist = d;
            pdTargetMissile = m;
          }
        }

        if (pdTargetMissile && b.cooldown <= 0 && !ship.overheated) {
          const ang = Math.atan2(pdTargetMissile.y - wy, pdTargetMissile.x - wx);
          b.turretAngle = ang - ship.angle;
          const p = b.paramValue;
          const dmg = (def.damage ?? 10) * p;
          pdTargetMissile.hp -= dmg;
          b.cooldown = 1 / ((def.fireRate ?? 3.5) * p);
          ship.heat += (def.shotHeat ?? 1.5) * p;
          b.flash = 1;
          this.beams.push({
            id: createUid('pd'),
            team: ship.team,
            x1: wx,
            y1: wy,
            x2: pdTargetMissile.x,
            y2: pdTargetMissile.y,
            color: '#34d399',
            width: 1.6,
            life: 0.1,
            maxLife: 0.1,
            isPd: true,
          });
          if (pdTargetMissile.hp <= 0) {
            ship.missilesIntercepted += 1;
            this.spawnExplosion(pdTargetMissile.x, pdTargetMissile.y, 6, '#34d399');
          }
          continue;
        }
        // If no missile, PD laser can shoot very close enemy ships
        if (target && Math.hypot(target.x - wx, target.y - wy) < range * 0.9 && b.cooldown <= 0 && !ship.overheated && wantFire) {
          const ang = Math.atan2(target.y - wy, target.x - wx);
          b.turretAngle = ang - ship.angle;
          this.fireLaser(ship, b, wx, wy, ang, target, def.range ?? 360, true);
        }
        continue;
      }

      // Check manual weapon group filter
      const manualGroup = this.multiplayerMode
        ? this.teamControls[ship.team].input.fireGroup
        : this.manualInput.fireGroup;
      if (isManual && manualGroup !== 'all' && def.weaponKind !== manualGroup) {
        continue;
      }

      // Compute lead target point
      let fireX = aimX;
      let fireY = aimY;
      if (!isManual && target && def.projectileSpeed && def.projectileSpeed > 0 && def.weaponKind !== 'guided') {
        const dist = Math.hypot(target.x - wx, target.y - wy);
        const tof = dist / def.projectileSpeed;
        // Lead accuracy scales with target lock strength (stealth ships throw off lead!)
        const leadQuality = clamp(target.lockStrength * 1.15, 0.25, 1.0);
        fireX = target.x + (target.vx - ship.vx * 0.25) * tof * leadQuality;
        fireY = target.y + (target.vy - ship.vy * 0.25) * tof * leadQuality;
      } else if (isManual && def.projectileSpeed && def.projectileSpeed > 0) {
        fireX = aimX;
        fireY = aimY;
      }

      const desiredWorldAngle = Math.atan2(fireY - wy, fireX - wx);
      const relErr = wrapAngle(desiredWorldAngle - baseFacing);
      const inArc = Math.abs(relErr) <= arc;
      const clampedRel = clamp(relErr, -arc, arc);
      b.turretAngle = wrapAngle((b.rot * Math.PI) / 2 + clampedRel);

      if (!wantFire || !inArc || b.cooldown > 0) continue;
      if (b.maxAmmo < 9000 && b.ammo <= 0) continue;

      const distToAim = Math.hypot(fireX - wx, fireY - wy);
      const maxRange = def.range ?? 700;
      if (!isManual && distToAim > maxRange * 1.04) continue;

      // Line of sight check vs asteroids (missiles can curve around)
      if (def.weaponKind !== 'guided' && this.lineBlockedByAsteroid(wx, wy, fireX, fireY)) {
        continue;
      }

      const fireAngle = baseFacing + clampedRel;
      const p = b.paramValue;

      if (def.weaponKind === 'chemical' || (def.weaponKind === 'direct' && (def.projectileSpeed ?? 0) > 0)) {
        this.fireProjectile(ship, b, wx, wy, fireAngle, p);
      } else if (def.weaponKind === 'direct') {
        this.fireLaser(ship, b, wx, wy, fireAngle, target, maxRange, false);
      } else if (def.weaponKind === 'guided') {
        this.fireMissile(ship, b, wx, wy, fireAngle, target, p);
      }
    }
  }

  private fireProjectile(
    ship: BattleShip,
    b: RuntimeBlock,
    wx: number,
    wy: number,
    angle: number,
    tune: number,
  ): void {
    const def = getBlockDef(b);
    const isRail = def.weaponKind === 'direct';
    const isHeavyChem = !isRail && (b.blockId === 'howitzer' || (def.damage ?? 0) >= 40);
    const spreadBase = def.spread ?? 0.05;
    const lockSpread = ship.targetId ? (1 - (this.ships.find((s) => s.id === ship.targetId)?.lockStrength ?? 0.8)) * 0.05 : 0;
    const spread = (Math.random() - 0.5) * 2 * (spreadBase * (isRail ? tune : Math.pow(tune, 0.7)) + lockSpread);
    const speed = (def.projectileSpeed ?? 520) * (isRail ? Math.pow(tune, 0.45) : Math.pow(tune, 0.2));
    const dmg = (def.damage ?? 15) * Math.pow(tune, 0.85);
    const fireAngle = angle + spread;

    this.projectiles.push({
      id: createUid('prj'),
      team: ship.team,
      ownerId: ship.id,
      kind: isRail ? 'railgun' : 'chemical',
      x: wx + Math.cos(fireAngle) * 10,
      y: wy + Math.sin(fireAngle) * 10,
      prevX: wx,
      prevY: wy,
      vx: ship.vx * 0.2 + Math.cos(fireAngle) * speed,
      vy: ship.vy * 0.2 + Math.sin(fireAngle) * speed,
      damage: dmg,
      life: ((def.range ?? 700) * 1.15) / speed,
      maxLife: ((def.range ?? 700) * 1.15) / speed,
      radius: isRail ? 2.6 : isHeavyChem ? 3.8 : 2.1,
      color: isRail ? (def.accentColor || '#7dd3fc') : isHeavyChem ? '#fb923c' : '#fde68a',
    });

    // Recoil!
    const recoil = ((def.recoil ?? 2) * tune) / Math.max(12, ship.stats.dryMass + ship.fuelMass);
    ship.vx -= Math.cos(fireAngle) * recoil * 18;
    ship.vy -= Math.sin(fireAngle) * recoil * 18;

    b.ammo -= 1;
    b.cooldown = 1 / ((def.fireRate ?? 1) * (isRail ? 1 : tune));
    b.flash = 1;
    b.recoilOffset = isRail ? 5 : isHeavyChem ? 6 : 2.5;
    ship.heat += (def.shotHeat ?? 2) * (isRail ? Math.pow(tune, 1.35) : tune);
    ship.shotsFired += 1;

    // Muzzle spark
    this.particles.push({
      x: wx + Math.cos(fireAngle) * 10,
      y: wy + Math.sin(fireAngle) * 10,
      vx: ship.vx + Math.cos(fireAngle) * 90,
      vy: ship.vy + Math.sin(fireAngle) * 90,
      size: isRail ? 8 : isHeavyChem ? 10 : 5,
      color: isRail ? '#38bdf8' : '#fbbf24',
      alpha: 0.9,
      life: 0.08,
      maxLife: 0.08,
      kind: 'spark',
    });

    if (isRail) soundEngine.playRailgun();
    else if (isHeavyChem) soundEngine.playHowitzer();
    else soundEngine.playAutocannon();
  }

  private fireLaser(
    ship: BattleShip,
    b: RuntimeBlock,
    wx: number,
    wy: number,
    angle: number,
    target: BattleShip | null,
    range: number,
    isPd: boolean,
  ): void {
    const def = getBlockDef(b);
    const tune = b.paramValue;
    const endX = wx + Math.cos(angle) * range;
    const endY = wy + Math.sin(angle) * range;

    // Raycast against asteroids and enemy ships
    let hitDist = range;
    let hitShip: BattleShip | null = null;
    let hitBlock: RuntimeBlock | null = null;
    let hitX = endX;
    let hitY = endY;

    // Check asteroids
    for (const ast of this.asteroids) {
      const d = rayCircleDist(wx, wy, angle, ast.x, ast.y, ast.radius);
      if (d !== null && d < hitDist) {
        hitDist = d;
        hitX = wx + Math.cos(angle) * d;
        hitY = wy + Math.sin(angle) * d;
      }
    }

    // Check enemy ships
    for (const e of this.ships) {
      if (e.team === ship.team || !e.alive) continue;
      if (target && e.id !== target.id && isPd) continue;
      const hit = this.raycastShip(wx, wy, angle, hitDist, e);
      if (hit && hit.dist < hitDist) {
        hitDist = hit.dist;
        hitShip = e;
        hitBlock = hit.block;
        hitX = hit.x;
        hitY = hit.y;
      }
    }

    b.cooldown = 1 / ((def.fireRate ?? 2) * (isPd ? tune : 1));
    b.flash = 1;
    b.firingBeam = 1;
    ship.heat += (def.shotHeat ?? 5) * Math.pow(tune, 1.3);
    ship.shotsFired += 1;

    this.beams.push({
      id: createUid('beam'),
      team: ship.team,
      x1: wx,
      y1: wy,
      x2: hitX,
      y2: hitY,
      color: isPd ? '#34d399' : '#22d3ee',
      width: isPd ? 1.5 : 2.6 + tune * 0.8,
      life: isPd ? 0.09 : 0.14,
      maxLife: isPd ? 0.09 : 0.14,
      isPd,
    });

    if (hitShip && hitBlock) {
      // Distance attenuation for lasers
      const falloff = clamp(1.1 - (hitDist / range) * 0.45, 0.45, 1.0);
      const dmg = (def.damage ?? 22) * tune * falloff;
      this.applyBlockDamage(hitShip, hitBlock, dmg, 'energy', ship, 'direct', hitX, hitY);
      // Laser also adds thermal energy to target!
      hitShip.heat = Math.min(hitShip.maxHeat * 1.12, hitShip.heat + dmg * 0.16);
      ship.shotsHit += 1;
    }

    soundEngine.playLaser();
  }

  private findIlluminator(
    team: TeamId,
    ownerId: string,
    target: BattleShip,
    allowDatalink: boolean,
  ): BattleShip | null {
    const canIlluminate = (s: BattleShip) => {
      if (!s.alive || !s.activeRadar || !this.hasCrew(s, 'sensor')) return false;
      const caps = this.getAliveCapabilities(s);
      if (caps.radarRange <= 0) return false;
      const dist = Math.hypot(target.x - s.x, target.y - s.y);
      const rcsScale = Math.sqrt(Math.max(12, target.stats.rcs) / 90);
      const emBoost = target.currentEm > 0 ? 1.48 : 1.0;
      const jamPenalty = 1 - Math.min(0.55, (target.jammingActive ? target.jammerPower : 0) * 0.65);
      const maxRange = caps.radarRange * rcsScale * emBoost * jamPenalty * (this.arena === 'binary' ? 0.78 : 1.0);
      return dist <= Math.max(maxRange, 280);
    };

    const owner = this.ships.find((s) => s.id === ownerId);
    if (owner && canIlluminate(owner)) return owner;

    if (allowDatalink) {
      let best: BattleShip | null = null;
      let bestDist = Infinity;
      for (const ally of this.ships) {
        if (ally.team !== team || ally.id === ownerId) continue;
        if (!canIlluminate(ally)) continue;
        const d = Math.hypot(target.x - ally.x, target.y - ally.y);
        if (d < bestDist) {
          bestDist = d;
          best = ally;
        }
      }
      return best;
    }

    return null;
  }

  private fireMissile(
    ship: BattleShip,
    b: RuntimeBlock,
    wx: number,
    wy: number,
    angle: number,
    target: BattleShip | null,
    tune: number,
  ): void {
    if (!target) return;
    const def = getBlockDef(b);
    const seekers: MissileSeeker[] =
      b.seekers && b.seekers.length > 0
        ? normalizeSeekers(b.seekers, def.missileSeeker)
        : normalizeSeekers(def.defaultSeekers, def.missileSeeker);
    const seeker = seekers[0] ?? 'ir';
    const guidanceModes = normalizeGuidanceModes(b.guidanceModes, b.guidanceMode);
    const guidanceMode: GuidanceMode = guidanceModes[0] ?? 'none';
    const eccmModes: MissileEccm[] = normalizeEccmModes(b.eccmModes, def.defaultEccm);
    const hasDatalink = guidanceModes.includes('datalink');
    const hasHoj = guidanceModes.includes('hoj') || eccmModes.includes('sidelobe');

    // Pure SARH missile requires active radar illumination from launcher or datalink ally (multi-mode can still launch!)
    if (seekers.length === 1 && seeker === 'sarh') {
      const illum = this.findIlluminator(ship.team, ship.id, target, hasDatalink);
      const hojLaunch = hasHoj && (target.currentEm > 20 || target.jammingActive);
      if (!illum && !hojLaunch) {
        return;
      }
    }

    const launchSpeed = def.projectileSpeed ?? 210;
    const spread = (Math.random() - 0.5) * 0.32;
    const la = angle + spread;

    this.missiles.push({
      id: createUid('msl'),
      team: ship.team,
      ownerId: ship.id,
      targetId: target.id,
      x: wx,
      y: wy,
      vx: ship.vx * 0.5 + Math.cos(la) * launchSpeed * 0.55,
      vy: ship.vy * 0.5 + Math.sin(la) * launchSpeed * 0.55,
      angle: la,
      dvRemaining: (def.missileDv ?? 680) * Math.pow(tune, 0.4),
      accel: (def.missileAccel ?? 260) * tune,
      turnRate: (def.missileTurnRate ?? 3.1) * tune,
      damage: def.damage ?? 85,
      hp: seeker === 'sarh' ? 30 : seeker === 'arh' ? 32 : 28,
      life: def.missileLife ?? 7.5,
      maxLife: def.missileLife ?? 7.5,
      seeker,
      seekers,
      eccmModes,
      guidanceMode,
      guidanceModes,
      lastKnownX: target.x,
      lastKnownY: target.y,
      lastKnownVx: target.vx,
      lastKnownVy: target.vy,
      hasLock: true,
      seekerActive: !seekers.every((s) => s === 'arh'),
      gateOffTimer: 0,
      gateOffCooldown: 0,
      sidelobeActive: false,
      spoofedById: null,
      datalinkSourceId: null,
      trail: [{ x: wx, y: wy }],
      burning: true,
    });

    b.ammo -= 1;
    b.cooldown = (1 / (def.fireRate ?? 0.34)) * (0.9 + 0.15 * tune);
    b.flash = 1;
    ship.heat += (def.shotHeat ?? 2.2) * tune;
    ship.missilesLaunched += 1;
    ship.shotsFired += 1;
    soundEngine.playMissile();
  }

  private updateProjectiles(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.prevX = p.x;
      p.prevY = p.y;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;

      if (p.life <= 0 || Math.abs(p.x) > this.worldHalfW + 140 || Math.abs(p.y) > this.worldHalfH + 140) {
        this.projectiles.splice(i, 1);
        continue;
      }

      // Asteroid hit
      let dead = false;
      for (const ast of this.asteroids) {
        if (Math.hypot(p.x - ast.x, p.y - ast.y) < ast.radius) {
          this.spawnExplosion(p.x, p.y, 4, '#94a3b8');
          dead = true;
          break;
        }
      }
      if (dead) {
        this.projectiles.splice(i, 1);
        continue;
      }

      // Ship block collision
      const owner = this.ships.find((s) => s.id === p.ownerId) ?? null;
      for (const ship of this.ships) {
        if (!ship.alive || ship.team === p.team) continue;
        // Fast bounding check scaled for giant ships
        if (Math.hypot(p.x - ship.x, p.y - ship.y) > ship.stats.boundingRadius + 24) continue;
        const hit = this.segmentHitShip(p.prevX, p.prevY, p.x, p.y, ship);
        if (hit) {
          this.applyBlockDamage(
            ship,
            hit.block,
            p.damage,
            'kinetic',
            owner,
            p.kind === 'railgun' ? 'direct' : 'chemical',
            hit.x,
            hit.y,
          );
          if (owner) owner.shotsHit += 1;
          this.projectiles.splice(i, 1);
          break;
        }
      }
    }
  }

  private updateMissiles(dt: number): void {
    for (let i = this.missiles.length - 1; i >= 0; i--) {
      const m = this.missiles[i];
      m.life -= dt;
      m.gateOffTimer = Math.max(0, m.gateOffTimer - dt);
      m.gateOffCooldown = Math.max(0, m.gateOffCooldown - dt);
      m.sidelobeActive = false;

      if (m.life <= 0 || m.hp <= 0) {
        if (m.hp > 0) this.spawnExplosion(m.x, m.y, 6, '#94a3b8');
        this.missiles.splice(i, 1);
        continue;
      }

      let aimX = m.x + Math.cos(m.angle) * 200;
      let aimY = m.y + Math.sin(m.angle) * 200;
      const targetShip = this.ships.find((s) => s.id === m.targetId && s.alive) ?? null;
      let chaseFlare: FlareDecoy | null = null;
      let chaseTowed: TowedDecoy | null = null;
      let hasTrack = false;
      let trackQuality = 0.7;
      m.datalinkSourceId = null;

      const seekers = normalizeSeekers(m.seekers, m.seeker);
      const gModes = normalizeGuidanceModes(m.guidanceModes, m.guidanceMode);
      const eccm = normalizeEccmModes(m.eccmModes);

      const hasIns = gModes.includes('ins');
      const hasDatalink = gModes.includes('datalink');
      const hasHoj = gModes.includes('hoj');

      const hasNarrowFov = eccm.includes('narrow_fov');
      const hasGateOff = eccm.includes('gate_off');
      const hasSidelobe = eccm.includes('sidelobe');
      const hasDoppler = eccm.includes('doppler_filter');
      const hasFpa = eccm.includes('fpa');

      const decoyRangeMul = hasNarrowFov ? 0.56 : 1.0;
      const decoyScoreThreshold = hasNarrowFov ? 1.48 : 0.92;

      if (targetShip) {
        const distToTarget = Math.hypot(targetShip.x - m.x, targetShip.y - m.y);
        const speed = Math.max(180, Math.hypot(m.vx, m.vy));
        const tof = Math.min(1.6, distToTarget / speed);

        const targetEmBeacon = targetShip.currentEm > 20 || targetShip.jammingActive;
        const usingHoj = hasHoj && targetEmBeacon;

        // "闭眼" active blind-fly inertial pass ignores decoys and jamming briefly
        if (m.gateOffTimer > 0) {
          m.lastKnownX += m.lastKnownVx * dt;
          m.lastKnownY += m.lastKnownVy * dt;
          aimX = m.lastKnownX;
          aimY = m.lastKnownY;
          hasTrack = true;
          trackQuality = 0.75;
          m.spoofedById = null;
        } else if (usingHoj) {
          hasTrack = true;
          trackQuality = 1.0;
          m.seekerActive = true;
          m.spoofedById = null;
        } else {
          // Evaluate ALL active seekers on this missile and pick the best un-spoofed lock
          let bestLockQuality = 0;
          let candidateFlare: FlareDecoy | null = null;
          let candidateTowed: TowedDecoy | null = null;
          let sawJammerOrDecoy = false;

          const activeTowedList = this.towedDecoys.filter(
            (td) => td.active && td.hp > 0 && td.team !== m.team && Math.hypot(td.x - m.x, td.y - m.y) < 480 * decoyRangeMul,
          );

          for (const sk of seekers) {
            if (sk === 'ir') {
              let bestIrScore = targetShip.currentIr * (hasFpa ? 1.42 : 1.0);
              let pickedFlare: FlareDecoy | null = null;
              let pickedTowed: TowedDecoy | null = null;

              for (const flr of this.flares) {
                if (flr.team === m.team || flr.kind !== 'flare') continue;
                const d = Math.hypot(flr.x - m.x, flr.y - m.y);
                if (d < 460 * decoyRangeMul) {
                  sawJammerOrDecoy = true;
                  const fpaResist = hasFpa ? 0.18 : 1.0;
                  const score = flr.irStrength * fpaResist * (1.25 - d / (580 * decoyRangeMul + 1));
                  if (score > bestIrScore * decoyScoreThreshold) {
                    bestIrScore = score;
                    pickedFlare = flr;
                    pickedTowed = null;
                  }
                }
              }

              for (const td of activeTowedList) {
                const d = Math.hypot(td.x - m.x, td.y - m.y);
                sawJammerOrDecoy = true;
                const fpaResist = hasFpa ? 0.42 : 1.0;
                const score = td.irStrength * fpaResist * (1.18 - d / (560 * decoyRangeMul + 1));
                if (score > bestIrScore * decoyScoreThreshold) {
                  bestIrScore = score;
                  pickedTowed = td;
                  pickedFlare = null;
                }
              }

              if (!pickedFlare && !pickedTowed) {
                const irMin = hasFpa ? 8 : 16;
                if (targetShip.currentIr > irMin || distToTarget < 520) {
                  const q = clamp(targetShip.currentIr / (hasFpa ? 38 : 58), 0.38, 1.0);
                  if (q > bestLockQuality) {
                    bestLockQuality = q;
                    m.seeker = 'ir';
                  }
                } else if (hasDatalink && targetShip.detectedByEnemy) {
                  const dlAlly = this.ships.find((s) => s.alive && s.team === m.team && this.hasCrew(s, 'sensor'));
                  if (dlAlly) {
                    const q = clamp(targetShip.lockStrength, 0.45, 0.92);
                    if (q > bestLockQuality) {
                      bestLockQuality = q;
                      m.datalinkSourceId = dlAlly.id;
                      m.seeker = 'ir';
                    }
                  }
                }
              } else {
                candidateFlare = candidateFlare ?? pickedFlare;
                candidateTowed = candidateTowed ?? pickedTowed;
              }
            } else if (sk === 'arh' || sk === 'sarh') {
              const isArh = sk === 'arh';
              if (isArh && distToTarget <= 460) {
                m.seekerActive = true;
              }
              let illum: BattleShip | null = null;
              if (!isArh) {
                illum = this.findIlluminator(m.team, m.ownerId, targetShip, hasDatalink);
                if (illum && illum.id !== m.ownerId) {
                  m.datalinkSourceId = illum.id;
                }
              }
              const seekerOnline = isArh ? m.seekerActive : Boolean(illum);
              if (seekerOnline) {
                const rawJam = targetShip.jammingActive ? targetShip.jammerPower : 0;
                if (rawJam > 0.2) sawJammerOrDecoy = true;

                // "追击旁瓣": lock straight onto enemy jammer sidelobe when heavily jammed!
                if (hasSidelobe && rawJam > 0.25) {
                  m.sidelobeActive = true;
                  bestLockQuality = Math.max(bestLockQuality, 0.95);
                  m.seeker = sk;
                  continue;
                }

                const dopplerCut = hasDoppler ? 0.38 : 1.0;
                const jamFactor = 1 - Math.min(0.65, rawJam * 0.8 * dopplerCut);
                let bestRcsScore = Math.max(12, targetShip.stats.rcs) * jamFactor * (isArh ? 1.0 : 1.15);
                let pickedFlare: FlareDecoy | null = null;
                let pickedTowed: TowedDecoy | null = null;

                for (const chf of this.flares) {
                  if (chf.team === m.team || chf.kind !== 'chaff') continue;
                  const d = Math.hypot(chf.x - m.x, chf.y - m.y);
                  if (d < 460 * decoyRangeMul) {
                    sawJammerOrDecoy = true;
                    const chaffResist = hasDoppler ? 0.28 : 1.0;
                    const score = chf.rcsStrength * chaffResist * (1.2 - d / (560 * decoyRangeMul + 1));
                    if (score > bestRcsScore * decoyScoreThreshold) {
                      bestRcsScore = score;
                      pickedFlare = chf;
                      pickedTowed = null;
                    }
                  }
                }

                for (const td of activeTowedList) {
                  const d = Math.hypot(td.x - m.x, td.y - m.y);
                  sawJammerOrDecoy = true;
                  const tdResist = hasDoppler ? 0.58 : 1.0;
                  const score = td.rcsStrength * tdResist * (1.16 - d / (550 * decoyRangeMul + 1));
                  if (score > bestRcsScore * decoyScoreThreshold) {
                    bestRcsScore = score;
                    pickedTowed = td;
                    pickedFlare = null;
                  }
                }

                if (!pickedFlare && !pickedTowed) {
                  const effRcsLock = Math.sqrt(Math.max(12, targetShip.stats.rcs) / 88) * jamFactor;
                  if (effRcsLock >= 0.26 || distToTarget < 210) {
                    const q = clamp(effRcsLock * 0.96, 0.35, 1.0);
                    if (q > bestLockQuality) {
                      bestLockQuality = q;
                      m.seeker = sk;
                    }
                  }
                } else {
                  candidateFlare = candidateFlare ?? pickedFlare;
                  candidateTowed = candidateTowed ?? pickedTowed;
                }
              } else if (isArh && hasDatalink && targetShip.detectedByEnemy) {
                const dlAlly = this.ships.find((s) => s.alive && s.team === m.team && s.activeRadar && this.hasCrew(s, 'sensor'));
                if (dlAlly) {
                  const q = clamp(targetShip.radarLockStrength || targetShip.lockStrength, 0.45, 0.95);
                  if (q > bestLockQuality) {
                    bestLockQuality = q;
                    m.datalinkSourceId = dlAlly.id;
                    m.seeker = 'arh';
                  }
                }
              }
            }
          }

          // Trigger "闭眼" countermeasure pass if strong jamming/decoy detected and no clean un-spoofed lock
          if (hasGateOff && sawJammerOrDecoy && m.gateOffCooldown <= 0 && (bestLockQuality <= 0 || candidateFlare || candidateTowed)) {
            m.gateOffTimer = 0.85;
            m.gateOffCooldown = 2.9;
            m.lastKnownX = targetShip.x;
            m.lastKnownY = targetShip.y;
            m.lastKnownVx = targetShip.vx;
            m.lastKnownVy = targetShip.vy;
            hasTrack = true;
            trackQuality = 0.78;
            m.spoofedById = null;
          } else if (bestLockQuality > 0) {
            hasTrack = true;
            trackQuality = bestLockQuality;
          } else if (candidateTowed) {
            chaseTowed = candidateTowed;
          } else if (candidateFlare) {
            chaseFlare = candidateFlare;
          }
        }

        if (m.gateOffTimer > 0) {
          // already aimed along inertial dead-reckoning above
        } else if (chaseTowed) {
          m.spoofedById = chaseTowed.id;
          m.hasLock = true;
          aimX = chaseTowed.x;
          aimY = chaseTowed.y;
        } else if (chaseFlare) {
          m.spoofedById = chaseFlare.id;
          m.hasLock = true;
          aimX = chaseFlare.x;
          aimY = chaseFlare.y;
        } else if (hasTrack) {
          m.spoofedById = null;
          m.hasLock = true;
          m.lastKnownX = targetShip.x;
          m.lastKnownY = targetShip.y;
          m.lastKnownVx = targetShip.vx;
          m.lastKnownVy = targetShip.vy;
          aimX = targetShip.x + targetShip.vx * tof * 0.78 * trackQuality;
          aimY = targetShip.y + targetShip.vy * tof * 0.78 * trackQuality;
        } else if (hasIns) {
          m.spoofedById = null;
          m.hasLock = false;
          m.lastKnownX += m.lastKnownVx * dt;
          m.lastKnownY += m.lastKnownVy * dt;
          aimX = m.lastKnownX;
          aimY = m.lastKnownY;
        } else {
          m.spoofedById = null;
          m.hasLock = false;
        }
      } else if (hasIns) {
        m.lastKnownX += m.lastKnownVx * dt;
        m.lastKnownY += m.lastKnownVy * dt;
        aimX = m.lastKnownX;
        aimY = m.lastKnownY;
      }

      const desiredAngle = Math.atan2(aimY - m.y, aimX - m.x);
      const err = wrapAngle(desiredAngle - m.angle);
      m.angle = wrapAngle(m.angle + clamp(err, -m.turnRate * dt, m.turnRate * dt));

      if (m.dvRemaining > 0) {
        m.burning = true;
        const dv = Math.min(m.dvRemaining, m.accel * dt);
        m.dvRemaining -= dv;
        m.vx += Math.cos(m.angle) * dv;
        m.vy += Math.sin(m.angle) * dv;
      } else {
        m.burning = false;
      }

      const spd = Math.hypot(m.vx, m.vy);
      const maxMslSpd = m.seeker === 'sarh' ? 515 : m.seeker === 'arh' ? 470 : 435;
      if (spd > maxMslSpd) {
        m.vx = (m.vx / spd) * maxMslSpd;
        m.vy = (m.vy / spd) * maxMslSpd;
      }

      m.x += m.vx * dt;
      m.y += m.vy * dt;

      m.trail.push({ x: m.x, y: m.y });
      if (m.trail.length > 20) m.trail.shift();

      // Towed decoy impact (absorbs missile and goes on respawn cooldown when destroyed!)
      let hitTowed = false;
      for (const td of this.towedDecoys) {
        if (!td.active || td.hp <= 0 || td.team === m.team) continue;
        if (Math.hypot(m.x - td.x, m.y - td.y) < 20) {
          td.hp -= m.damage;
          this.spawnExplosion(td.x, td.y, 12, '#f43f5e');
          if (td.hp <= 0) {
            td.hp = 0;
            td.active = false;
            td.cooldown = td.maxCooldown;
            const ownerShip = this.ships.find((s) => s.id === td.ownerId);
            if (ownerShip) {
              ownerShip.decoysLost += 1;
              this.spawnText(td.x, td.y - 16, '拖曳诱饵损毁!', '#fb7185');
            }
          } else {
            this.spawnText(td.x, td.y - 14, '拖曳挡弹!', '#f43f5e');
          }
          hitTowed = true;
          break;
        }
      }
      if (hitTowed) {
        this.missiles.splice(i, 1);
        continue;
      }

      // Flare/Chaff decoy impact
      if (chaseFlare && Math.hypot(m.x - chaseFlare.x, m.y - chaseFlare.y) < 22) {
        this.spawnExplosion(m.x, m.y, 10, chaseFlare.kind === 'chaff' ? '#cbd5e1' : '#fbbf24');
        this.missiles.splice(i, 1);
        continue;
      }

      // Asteroid hit
      let hitAst = false;
      for (const ast of this.asteroids) {
        if (Math.hypot(m.x - ast.x, m.y - ast.y) < ast.radius) {
          this.spawnExplosion(m.x, m.y, 12, '#f97316');
          hitAst = true;
          break;
        }
      }
      if (hitAst) {
        this.missiles.splice(i, 1);
        continue;
      }

      // Ship impact
      const owner = this.ships.find((s) => s.id === m.ownerId) ?? null;
      for (const ship of this.ships) {
        if (!ship.alive || ship.team === m.team) continue;
        if (Math.hypot(m.x - ship.x, m.y - ship.y) > ship.stats.boundingRadius + 22) continue;
        const hit = this.pointHitShip(m.x, m.y, 11, ship);
        if (hit) {
          this.applyBlockDamage(ship, hit, m.damage, 'blast', owner, 'guided', m.x, m.y);
          for (const nb of ship.blocks) {
            if (nb.destroyed || nb.uid === hit.uid) continue;
            const d = Math.hypot(nb.localX - hit.localX, nb.localY - hit.localY);
            if (d < CELL_WORLD_SIZE * ship.modelScale * 1.9) {
              this.applyBlockDamage(ship, nb, m.damage * 0.32, 'blast', owner, 'guided', m.x, m.y, true);
            }
          }
          this.spawnExplosion(m.x, m.y, 18, m.seeker === 'ir' ? '#f97316' : '#38bdf8');
          this.shake = Math.min(12, this.shake + 5);
          soundEngine.playHit(true);
          if (owner) owner.shotsHit += 1;
          this.missiles.splice(i, 1);
          break;
        }
      }
    }
  }

  private updateFlares(dt: number): void {
    for (let i = this.flares.length - 1; i >= 0; i--) {
      const f = this.flares[i];
      f.life -= dt;
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.vx *= Math.pow(f.kind === 'chaff' ? 0.35 : 0.6, dt);
      f.vy *= Math.pow(f.kind === 'chaff' ? 0.35 : 0.6, dt);
      const frac = Math.max(0, f.life / f.maxLife);
      f.irStrength = f.kind === 'flare' ? 185 * frac : 0;
      f.rcsStrength = f.kind === 'chaff' ? 145 * frac : 0;
      if (f.life <= 0) this.flares.splice(i, 1);
    }
  }

  private updateBeams(dt: number): void {
    for (let i = this.beams.length - 1; i >= 0; i--) {
      this.beams[i].life -= dt;
      if (this.beams[i].life <= 0) this.beams.splice(i, 1);
    }
  }

  private updateParticles(dt: number): void {
    // Keep mega-brawls smooth at 60fps by capping oldest particles
    if (this.particles.length > 520) {
      this.particles.splice(0, this.particles.length - 480);
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      if (pt.angle !== undefined && pt.omega !== undefined) {
        pt.angle += pt.omega * dt;
      }
      if (pt.kind === 'ring') {
        pt.size += 110 * dt;
      }
    }
  }

  private applyBlockDamage(
    ship: BattleShip,
    block: RuntimeBlock,
    rawDamage: number,
    dmgType: 'kinetic' | 'energy' | 'blast',
    attacker: BattleShip | null,
    weaponKind: 'chemical' | 'direct' | 'guided',
    hitX: number,
    hitY: number,
    silent = false,
  ): void {
    if (block.destroyed || !ship.alive) return;
    const def = getBlockDef(block);

    // Sloped armor deflection chance against kinetic shots!
    if (dmgType === 'kinetic' && def.deflectChance && Math.random() < def.deflectChance) {
      if (!silent) {
        this.spawnText(hitX, hitY - 12, '跳弹!', '#7dd3fc');
        this.spawnExplosion(hitX, hitY, 4, '#bae6fd');
        soundEngine.playHit(false);
      }
      return;
    }

    let resist = 0;
    if (dmgType === 'kinetic') resist = def.kineticResist ?? 0;
    else if (dmgType === 'energy') resist = def.energyResist ?? 0;
    else resist = def.blastResist ?? 0;

    // Lasers melt radiators rapidly!
    if (dmgType === 'energy' && def.isRadiator) {
      resist = -0.35;
    }

    const dmg = Math.max(2, rawDamage * (1 - resist));
    block.hp -= dmg;
    block.flash = 1;
    ship.hitFlash = 0.7;
    ship.damageTaken += dmg;
    if (attacker) {
      attacker.damageDealt += dmg;
      attacker.damageByKind[weaponKind] += dmg;
    }

    // Crew trauma from direct station hits & core shocks
    const crewScale = 1 - ship.stats.thermalShield * 0.45;
    for (const c of ship.crew) {
      if (!c.alive) continue;
      if (c.stationUid === block.uid) {
        const hitTrauma =
          (dmgType === 'blast' ? dmg * 0.34 : dmgType === 'kinetic' ? dmg * 0.24 : dmg * 0.16) *
          crewScale;
        this.damageCrewMember(ship, c, hitTrauma, '战位中弹');
      } else if (block.blockId === 'core' && dmg > 25 && Math.random() < 0.32) {
        this.damageCrewMember(ship, c, dmg * 0.11 * crewScale, '核心震荡');
      }
    }
    if (!ship.alive) return;

    if (!silent) {
      this.spawnExplosion(hitX, hitY, dmg > 40 ? 9 : 4, dmgType === 'energy' ? '#22d3ee' : '#fbbf24');
      soundEngine.playHit(dmg > 40);
    }

    if (block.hp <= 0) {
      block.hp = 0;
      block.destroyed = true;
      // Destroying a crew member's station inflicts severe breach casualty!
      for (const c of ship.crew) {
        if (!c.alive || c.stationUid !== block.uid) continue;
        this.damageCrewMember(ship, c, (58 + Math.random() * 28) * crewScale, '战位损毁');
      }
      if (!ship.alive) return;

      this.spawnDebris(hitX, hitY, ship.vx, ship.vy, def.color, 3);
      if (block.blockId === 'core') {
        ship.coreDestroyed = true;
        ship.alive = false;
        this.destroyShip(ship);
      } else if (isReactorBlock(def)) {
        ship.heat = Math.min(ship.maxHeat * 1.12, ship.heat + 35);
        this.spawnExplosion(hitX, hitY, 16, '#c084fc');
        this.spawnText(hitX, hitY - 18, '核堆殉爆!', '#c084fc');
        for (const c of ship.crew) {
          if (!c.alive) continue;
          this.damageCrewMember(ship, c, (22 + Math.random() * 16) * crewScale, '核堆殉爆');
        }
      } else if (def.id === 'fuel') {
        ship.fuelMass = Math.max(0, ship.fuelMass - 14);
        ship.deltaVRemaining = Math.max(0, ship.deltaVRemaining - ship.maxDeltaV * 0.25);
        this.spawnExplosion(hitX, hitY, 14, '#38bdf8');
      }
    }
  }

  private destroyShip(ship: BattleShip): void {
    soundEngine.playExplosion();
    this.shake = Math.min(18, this.shake + 14);
    this.spawnExplosion(ship.x, ship.y, 34, '#fb923c');
    this.particles.push({
      x: ship.x,
      y: ship.y,
      vx: 0,
      vy: 0,
      size: 16,
      color: TEAM_META[ship.team]?.color ?? '#38bdf8',
      alpha: 0.9,
      life: 0.75,
      maxLife: 0.75,
      kind: 'ring',
    });
    const cos = Math.cos(ship.angle);
    const sin = Math.sin(ship.angle);
    for (const b of ship.blocks) {
      if (b.destroyed) continue;
      const wx = ship.x + b.localX * cos - b.localY * sin;
      const wy = ship.y + b.localX * sin + b.localY * cos;
      const def = getBlockDef(b);
      this.spawnDebris(wx, wy, ship.vx, ship.vy, def.color, 1);
      b.destroyed = true;
    }
  }

  private spawnPlumeParticle(ship: BattleShip, b: RuntimeBlock, throttle: number): void {
    if (Math.random() > 0.55) return;
    const def = getBlockDef(b);
    const cos = Math.cos(ship.angle);
    const sin = Math.sin(ship.angle);
    const wx = ship.x + b.localX * cos - b.localY * sin;
    const wy = ship.y + b.localX * sin + b.localY * cos;
    const exhaustAngle = ship.angle + (b.rot * Math.PI) / 2;
    const exSpd = (def.thrusterKind === 'ion' ? 140 : 210) * (0.7 + Math.random() * 0.6);
    const color =
      def.thrusterKind === 'ion'
        ? '#22d3ee'
        : def.thrusterKind === 'ntr'
          ? '#bae6fd'
          : '#fb923c';
    this.particles.push({
      x: wx + Math.cos(exhaustAngle) * 10,
      y: wy + Math.sin(exhaustAngle) * 10,
      vx: ship.vx + Math.cos(exhaustAngle + (Math.random() - 0.5) * 0.16) * exSpd,
      vy: ship.vy + Math.sin(exhaustAngle + (Math.random() - 0.5) * 0.16) * exSpd,
      size: (def.thrusterKind === 'ion' ? 3 : 5) * (0.6 + throttle * 0.6),
      color,
      alpha: def.thrusterKind === 'ion' ? 0.55 : 0.78,
      life: 0.22 + Math.random() * 0.15,
      maxLife: 0.37,
      kind: 'plume',
    });
  }

  private spawnExplosion(x: number, y: number, count: number, color: string): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 25 + Math.random() * 140;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        size: 1.8 + Math.random() * 3.8,
        color: i % 3 === 0 ? '#fef3c7' : color,
        alpha: 0.95,
        life: 0.22 + Math.random() * 0.38,
        maxLife: 0.6,
        kind: 'spark',
      });
    }
  }

  private spawnDebris(x: number, y: number, bvx: number, bvy: number, color: string, count: number): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 30 + Math.random() * 90;
      this.particles.push({
        x,
        y,
        vx: bvx * 0.4 + Math.cos(a) * spd,
        vy: bvy * 0.4 + Math.sin(a) * spd,
        size: 4 + Math.random() * 5,
        color,
        alpha: 0.95,
        life: 1.8 + Math.random() * 1.4,
        maxLife: 3.2,
        kind: 'debris',
        angle: Math.random() * Math.PI * 2,
        omega: (Math.random() - 0.5) * 6,
      });
    }
  }

  private spawnText(x: number, y: number, text: string, color: string): void {
    this.particles.push({
      x,
      y,
      vx: 0,
      vy: -26,
      size: 12,
      color,
      alpha: 1,
      life: 1.0,
      maxLife: 1.0,
      kind: 'text',
      text,
    });
  }

  private pointHitShip(px: number, py: number, radius: number, ship: BattleShip): RuntimeBlock | null {
    const cos = Math.cos(-ship.angle);
    const sin = Math.sin(-ship.angle);
    const lx = (px - ship.x) * cos - (py - ship.y) * sin;
    const ly = (px - ship.x) * sin + (py - ship.y) * cos;
    const half = CELL_WORLD_SIZE * ship.modelScale * 0.52 + radius;
    let best: RuntimeBlock | null = null;
    let bestD = Infinity;
    for (const b of ship.blocks) {
      if (b.destroyed) continue;
      const dx = Math.abs(lx - b.localX);
      const dy = Math.abs(ly - b.localY);
      if (dx <= half && dy <= half) {
        const d = dx * dx + dy * dy;
        if (d < bestD) {
          bestD = d;
          best = b;
        }
      }
    }
    return best;
  }

  private segmentHitShip(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    ship: BattleShip,
  ): { block: RuntimeBlock; x: number; y: number } | null {
    const steps = 4;
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const px = x1 + (x2 - x1) * t;
      const py = y1 + (y2 - y1) * t;
      const hit = this.pointHitShip(px, py, 2.5, ship);
      if (hit) return { block: hit, x: px, y: py };
    }
    return null;
  }

  private raycastShip(
    ox: number,
    oy: number,
    angle: number,
    maxDist: number,
    ship: BattleShip,
  ): { block: RuntimeBlock; dist: number; x: number; y: number } | null {
    const step = 10;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    for (let d = 16; d <= maxDist; d += step) {
      const px = ox + cos * d;
      const py = oy + sin * d;
      if (Math.hypot(px - ship.x, py - ship.y) > ship.stats.boundingRadius + 24) continue;
      const hit = this.pointHitShip(px, py, 2.0, ship);
      if (hit) return { block: hit, dist: d, x: px, y: py };
    }
    return null;
  }

  private lineBlockedByAsteroid(x1: number, y1: number, x2: number, y2: number): boolean {
    const ang = Math.atan2(y2 - y1, x2 - x1);
    const total = Math.hypot(x2 - x1, y2 - y1);
    for (const ast of this.asteroids) {
      const d = rayCircleDist(x1, y1, ang, ast.x, ast.y, ast.radius * 0.92);
      if (d !== null && d < total) return true;
    }
    return false;
  }
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function wrapAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function rayCircleDist(
  ox: number,
  oy: number,
  angle: number,
  cx: number,
  cy: number,
  r: number,
): number | null {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const fx = ox - cx;
  const fy = oy - cy;
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - r * r;
  const disc = b * b - 4 * c;
  if (disc < 0) return null;
  const t = (-b - Math.sqrt(disc)) / 2;
  return t >= 0 ? t : null;
}
