import { resolveBlockDef } from './catalog';
import { ECCM_META, GUIDANCE_ADDON_META, SEEKER_META } from './factions';
import {
  CELL_WORLD_SIZE,
  GRID_COLS,
  GRID_ROWS,
  type BlockDef,
  type CustomBlockDef,
  type GuidanceAddon,
  type GuidanceMode,
  type MissileEccm,
  type MissileSeeker,
  type PlacedBlock,
  type ShipBlueprint,
  type ShipStats,
} from './types';

const VALID_ADDONS: GuidanceAddon[] = ['ins', 'datalink', 'hoj'];
const VALID_SEEKERS: MissileSeeker[] = ['ir', 'arh', 'sarh'];
const VALID_ECCM: MissileEccm[] = ['narrow_fov', 'gate_off', 'sidelobe', 'doppler_filter', 'fpa'];

export function normalizeGuidanceModes(
  modes?: Array<GuidanceAddon | GuidanceMode> | null,
  legacyMode?: GuidanceMode | null,
): GuidanceAddon[] {
  const out = new Set<GuidanceAddon>();
  if (Array.isArray(modes)) {
    for (const m of modes) {
      if (VALID_ADDONS.includes(m as GuidanceAddon)) out.add(m as GuidanceAddon);
    }
  }
  if (out.size === 0 && legacyMode && VALID_ADDONS.includes(legacyMode as GuidanceAddon)) {
    out.add(legacyMode as GuidanceAddon);
  }
  return Array.from(out);
}

export function normalizeSeekers(
  seekers?: MissileSeeker[] | null,
  fallback?: MissileSeeker | null,
): MissileSeeker[] {
  const out = new Set<MissileSeeker>();
  if (Array.isArray(seekers)) {
    for (const s of seekers) {
      if (VALID_SEEKERS.includes(s)) out.add(s);
    }
  }
  if (out.size === 0 && fallback && VALID_SEEKERS.includes(fallback)) {
    out.add(fallback);
  }
  if (out.size === 0) out.add('ir');
  return Array.from(out);
}

export function normalizeEccmModes(
  modes?: MissileEccm[] | null,
  defaults?: MissileEccm[] | null,
): MissileEccm[] {
  const out = new Set<MissileEccm>();
  if (Array.isArray(modes)) {
    for (const e of modes) {
      if (VALID_ECCM.includes(e)) out.add(e);
    }
  } else if (Array.isArray(defaults)) {
    for (const e of defaults) {
      if (VALID_ECCM.includes(e)) out.add(e);
    }
  }
  return Array.from(out);
}

export function isReactorBlock(def: BlockDef): boolean {
  return def.powerGen >= 20 && def.heatGen >= 5;
}

export function isHeatsinkBlock(def: BlockDef): boolean {
  if (def.isRadiator) return false;
  return def.category === 'thermal' && def.heatCap >= 35;
}

export function isRamArmorBlock(def: BlockDef): boolean {
  return def.radarCrossSection < 0 && (def.category === 'armor' || def.category === 'structure');
}

export function clampModelScale(scale?: number): number {
  if (typeof scale !== 'number' || !Number.isFinite(scale)) return 1;
  return Math.max(0.35, Math.min(2.5, Math.round(scale * 100) / 100));
}

const G0 = 9.80665;
export const DELTA_V_DISPLAY_SCALE = 1;

export function getBlockParam(block: PlacedBlock, customBlocks?: CustomBlockDef[]): number {
  const def = resolveBlockDef(block.blockId, block.customBlockId, customBlocks);
  if (!def.param) return 1;
  return block.paramValue ?? def.param.defaultValue;
}

export function getBlockCost(
  block: PlacedBlock,
  customBlocks?: CustomBlockDef[],
  inlineCustomDef?: CustomBlockDef,
): number {
  const def = resolveBlockDef(block.blockId, block.customBlockId, customBlocks, inlineCustomDef);
  const p = def.param ? (block.paramValue ?? def.param.defaultValue) : 1;
  let cost = def.cost;

  if (def.id === 'fuel' || (def.id === 'custom' && (def.fuelMass ?? 0) > 0)) {
    cost *= 0.65 + 0.35 * p;
  } else if (def.category === 'armor' || isHeatsinkBlock(def)) {
    cost *= 0.72 + 0.28 * p;
  } else if (isReactorBlock(def)) {
    cost *= 0.75 + 0.25 * p;
  } else if (def.param && def.param.key !== 'retracted') {
    cost *= 0.85 + 0.15 * p;
  }

  // Missile upgrade pricing: charge only for upgrades beyond factory defaults
  if (def.weaponKind === 'guided') {
    const baseSeekers = new Set<MissileSeeker>(
      def.defaultSeekers && def.defaultSeekers.length > 0
        ? def.defaultSeekers
        : [def.missileSeeker ?? 'ir'],
    );
    const activeSeekers = block.seekers && block.seekers.length > 0
      ? normalizeSeekers(block.seekers, def.missileSeeker)
      : Array.from(baseSeekers);
    for (const s of activeSeekers) {
      if (!baseSeekers.has(s)) cost += SEEKER_META[s].extraCost;
    }

    const baseGuidance = new Set<GuidanceAddon>(def.defaultGuidanceModes ?? []);
    const activeGuidance = block.guidanceModes !== undefined
      ? normalizeGuidanceModes(block.guidanceModes, block.guidanceMode)
      : block.guidanceMode && block.guidanceMode !== 'none'
        ? normalizeGuidanceModes(undefined, block.guidanceMode)
        : Array.from(baseGuidance);
    for (const g of activeGuidance) {
      if (!baseGuidance.has(g)) cost += GUIDANCE_ADDON_META[g].cost;
    }

    const baseEccm = new Set<MissileEccm>(def.defaultEccm ?? []);
    const activeEccm = block.eccmModes !== undefined
      ? normalizeEccmModes(block.eccmModes)
      : Array.from(baseEccm);
    for (const e of activeEccm) {
      if (!baseEccm.has(e)) cost += ECCM_META[e].cost;
    }
  }

  return Math.max(5, Math.round(cost));
}

export function getBlockEffectiveMass(
  block: PlacedBlock,
  customBlocks?: CustomBlockDef[],
): { dry: number; fuel: number } {
  const def = resolveBlockDef(block.blockId, block.customBlockId, customBlocks);
  const p = getBlockParam(block, customBlocks);
  if (def.id === 'fuel' || (def.id === 'custom' && (def.fuelMass ?? 0) > 0)) {
    return { dry: def.mass * (0.7 + 0.3 * p), fuel: (def.fuelMass ?? 0) * p };
  }
  if (def.category === 'armor' || (def.id === 'custom' && def.category === 'structure')) {
    return { dry: def.mass * p, fuel: 0 };
  }
  if (isHeatsinkBlock(def) || def.id === 'ecm') {
    return { dry: def.mass * (0.65 + 0.35 * p), fuel: 0 };
  }
  if (def.isRadiator && !def.isRetractable) {
    return { dry: def.mass * (0.7 + 0.3 * p), fuel: 0 };
  }
  return { dry: def.mass, fuel: 0 };
}

export function getBlockEffectiveHp(
  block: PlacedBlock,
  customBlocks?: CustomBlockDef[],
): number {
  const def = resolveBlockDef(block.blockId, block.customBlockId, customBlocks);
  const p = getBlockParam(block, customBlocks);
  if (def.category === 'armor' || (def.id === 'custom' && def.category === 'structure')) {
    return Math.round(def.hp * p);
  }
  return Math.round(def.hp);
}

export function computeShipStats(
  blueprint: ShipBlueprint,
  extraCustomBlocks?: CustomBlockDef[],
): ShipStats {
  const blocks = blueprint.blocks;
  const customBlocks = extraCustomBlocks
    ? [...(blueprint.customBlocks ?? []), ...extraCustomBlocks]
    : blueprint.customBlocks;
  const modelScale = clampModelScale(blueprint.modelScale);
  const effCellWorld = CELL_WORLD_SIZE * modelScale;
  const errors: string[] = [];
  const warnings: string[] = [];

  const cores = blocks.filter((b) => b.blockId === 'core');
  if (cores.length === 0) errors.push('缺少指挥核心舱');
  if (cores.length > 1) errors.push('只能安装 1 个指挥核心舱');

  // BFS connectivity check from core (or first block if missing)
  const cellMap = new Map<string, PlacedBlock>();
  for (const b of blocks) cellMap.set(`${b.gx},${b.gy}`, b);

  const visited = new Set<string>();
  const startBlock = cores[0] ?? blocks[0];
  if (startBlock) {
    const queue: PlacedBlock[] = [startBlock];
    visited.add(`${startBlock.gx},${startBlock.gy}`);
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const [dx, dy] of dirs) {
        const key = `${cur.gx + dx},${cur.gy + dy}`;
        if (!visited.has(key) && cellMap.has(key)) {
          visited.add(key);
          queue.push(cellMap.get(key)!);
        }
      }
    }
  }

  const disconnectedUids = blocks
    .filter((b) => !visited.has(`${b.gx},${b.gy}`))
    .map((b) => b.uid);
  if (disconnectedUids.length > 0) {
    warnings.push(`有 ${disconnectedUids.length} 个模块未与核心连通`);
  }

  let totalCost = 0;
  let dryMass = 0;
  let fuelMass = 0;
  let totalHp = 0;
  let weightedX = 0;
  let weightedY = 0;
  let powerGen = 0;
  let powerUseIdle = 0;
  let powerUseCombat = 0;
  let heatGenIdle = 0;
  let heatCap = 12;
  let coolingOpen = 0;
  let coolingRetracted = 0;
  let irIdleOpen = 0;
  let irIdleClosed = 0;
  let irFullBurnAdd = 0;
  let rcs = 0;
  let jammerPower = 0;
  let radarRange = 0;
  let irSensorRange = 0;
  let radarEmit = 0;
  let lockBonus = 0;
  let ecmCharges = 0;
  let rwrRange = 0;
  let rwrPrecision = 0;
  let towedDecoyCount = 0;
  let estimatedDps = 0;
  let crewReserves = 0;
  let thermalShield = 0;

  let forwardThrust = 0;
  let reverseThrust = 0;
  let lateralThrust = 0;
  let weightedIspNumerator = 0;
  let weightedIspDenominator = 0;

  const weaponCounts = {
    chemical: 0,
    direct: 0,
    guided: 0,
    pd: 0,
  };

  for (const b of blocks) {
    const def = resolveBlockDef(b.blockId, b.customBlockId, customBlocks);
    const p = getBlockParam(b, customBlocks);
    const { dry, fuel } = getBlockEffectiveMass(b, customBlocks);
    const m = dry + fuel;
    totalCost += getBlockCost(b, customBlocks);
    dryMass += dry;
    fuelMass += fuel;
    weightedX += b.gx * m;
    weightedY += b.gy * m;
    totalHp += getBlockEffectiveHp(b, customBlocks);

    if (isRamArmorBlock(def)) {
      rcs += def.radarCrossSection * p;
    } else {
      rcs += def.radarCrossSection;
    }
    if (def.jammerPower) {
      jammerPower += def.jammerPower * p;
    }
    if (def.crewSlots) {
      crewReserves += def.crewSlots;
      thermalShield += 0.28 * p;
    }

    const reactor = isReactorBlock(def);
    if (reactor) {
      powerGen += def.powerGen * p;
      heatGenIdle += def.heatGen * (p * p * 0.85 + 0.15);
      irIdleOpen += def.irIdle * p;
      irIdleClosed += def.irIdle * p * 0.65;
    } else if (def.powerGen > 0) {
      powerGen += def.powerGen;
    } else if (def.powerGen < 0) {
      const idleScale =
        def.thrusterKind === 'ion' || Boolean(def.radarRange) || Boolean(def.gyroTorque) ? p : 1;
      powerUseIdle += Math.abs(def.powerGen) * (def.weaponKind ? 0.35 : idleScale);
      powerUseCombat += Math.abs(def.powerGen) * idleScale;
    }

    if (!reactor) {
      heatGenIdle += def.heatGen;
    }

    if (isHeatsinkBlock(def)) {
      heatCap += def.heatCap * p;
    } else {
      heatCap += def.heatCap;
    }

    if (def.isRadiator) {
      const scale = def.isRetractable ? 1 : p;
      coolingOpen += def.cooling * scale;
      coolingRetracted += def.isRetractable ? def.cooling * 0.12 : def.cooling * scale;
      irIdleOpen += def.irIdle * scale;
      irIdleClosed += def.isRetractable ? def.irIdle * 0.18 : def.irIdle * scale;
    } else if (!reactor) {
      coolingOpen += def.cooling;
      coolingRetracted += def.cooling;
      irIdleOpen += def.irIdle;
      irIdleClosed += def.irIdle * 0.85;
    }

    if (def.weaponKind) {
      weaponCounts[def.weaponKind] += 1;
      const fireScale = p;
      if (def.weaponKind !== 'pd') {
        estimatedDps +=
          (def.damage ?? 0) *
          (def.fireRate ?? 0) *
          (def.weaponKind === 'chemical' ? fireScale : Math.pow(fireScale, 0.85));
      }
      powerUseCombat += (def.shotPower ?? 0) * 0.45 * fireScale;
    }

    if (def.thrusterKind && def.thrust) {
      if (def.thrusterKind === 'rcs') {
        const t = def.thrust * p;
        lateralThrust += t * 0.85;
        reverseThrust += t * 0.5;
        forwardThrust += t * 0.25;
        irFullBurnAdd += (def.plumeIr ?? 0) * 0.25;
      } else {
        const t = def.thrust * p;
        const isp = def.isp ?? 400;
        const effIsp = isp / (0.85 + 0.15 * Math.max(1, p));
        if (b.rot === 2) {
          forwardThrust += t;
          weightedIspNumerator += t;
          weightedIspDenominator += t / effIsp;
          irFullBurnAdd += (def.plumeIr ?? 0) * p;
        } else if (b.rot === 0) {
          reverseThrust += t;
          weightedIspNumerator += t * 0.3;
          weightedIspDenominator += (t * 0.3) / effIsp;
          irFullBurnAdd += (def.plumeIr ?? 0) * 0.3 * p;
        } else {
          lateralThrust += t * 0.8;
          weightedIspNumerator += t * 0.2;
          weightedIspDenominator += (t * 0.2) / effIsp;
          irFullBurnAdd += (def.plumeIr ?? 0) * 0.25 * p;
        }
      }
    }

    // Avionics
    if (def.radarRange) {
      const range = def.radarRange * (def.id !== 'core' ? p : 1);
      radarRange = Math.max(radarRange, range);
    }
    if (def.irSensorRange) {
      const range = def.irSensorRange * (def.id !== 'core' ? p : 1);
      irSensorRange = Math.max(irSensorRange, range);
    }
    if (def.radarEmit) {
      radarEmit += def.radarEmit * p;
    }
    if (def.lockBonus) {
      lockBonus += def.lockBonus * (def.id !== 'core' ? p : 1);
    }
    if (def.ecmCharges) {
      ecmCharges += Math.round(def.ecmCharges * p);
    }
    if (def.rwrRange) {
      const range = def.rwrRange * (def.id !== 'core' ? p : 1);
      rwrRange = Math.max(rwrRange, range);
      rwrPrecision = Math.max(rwrPrecision, def.rwrPrecision ?? 0.6);
    }
    if (def.towedDecoyHp && def.towedDecoyHp > 0) {
      towedDecoyCount += 1;
    }
  }

  const wetMass = Math.max(1, dryMass + fuelMass);
  const comX = wetMass > 0 ? weightedX / wetMass : (GRID_COLS - 1) / 2;
  const comY = wetMass > 0 ? weightedY / wetMass : (GRID_ROWS - 1) / 2;

  let moi = 0;
  let turnTorque = 0;
  let maxBlockDist = 0;
  for (const b of blocks) {
    const def = resolveBlockDef(b.blockId, b.customBlockId, customBlocks);
    const p = getBlockParam(b, customBlocks);
    const { dry, fuel } = getBlockEffectiveMass(b, customBlocks);
    const dx = (b.gx - comX) * (effCellWorld / 16);
    const dy = (b.gy - comY) * (effCellWorld / 16);
    const distSq = dx * dx + dy * dy + 0.35;
    moi += (dry + fuel) * distSq;
    maxBlockDist = Math.max(maxBlockDist, Math.hypot(b.gx - comX, b.gy - comY));

    const lever = Math.max(0.8, Math.sqrt(dx * dx + dy * dy));
    if (def.gyroTorque) {
      turnTorque += def.gyroTorque * (def.id !== 'core' ? p : 1);
    }
    if (def.torque) {
      turnTorque += def.torque * lever * (def.thrusterKind === 'rcs' ? p : 0.45 * p);
    }
  }

  const boundingRadius = Math.max(
    Math.round(80 * Math.max(0.65, modelScale)),
    Math.round(maxBlockDist * effCellWorld + effCellWorld * 1.4),
  );

  moi = Math.max(120, moi);

  const avgIsp = weightedIspDenominator > 0 ? weightedIspNumerator / weightedIspDenominator : 320;
  const deltaV =
    fuelMass > 0 && dryMass > 0 && weightedIspDenominator > 0
      ? avgIsp * G0 * Math.log(wetMass / Math.max(1, dryMass)) * DELTA_V_DISPLAY_SCALE
      : 0;

  const forwardAccel = forwardThrust / wetMass;
  const lateralAccel = lateralThrust / wetMass;
  const turnRateDeg = Math.min(180, (turnTorque / moi) * (180 / Math.PI) * 1.45);

  const powerRatio =
    powerUseCombat > 0 ? Math.min(2, powerGen / powerUseCombat) : powerGen > 0 ? 2 : 0;

  if (forwardThrust < 10) warnings.push('缺乏朝后的主推进器，无法前进');
  if (fuelMass < 2) warnings.push('没有推进剂储箱，Δv 为 0');
  if (powerGen < powerUseIdle) errors.push('电力严重不足，无法维持基础航电');
  else if (powerGen < powerUseCombat) warnings.push('交战峰值电力吃紧，射速会下降');
  if (coolingOpen < heatGenIdle * 1.15) warnings.push('散热能力不足，待机也会持续升温');
  if (weaponCounts.chemical + weaponCounts.direct + weaponCounts.guided === 0) {
    warnings.push('未挂载主战武器');
  }
  if (reverseThrust < 10) warnings.push('缺少制动/反向推力，机动刹车慢');

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    totalCost: Math.round(totalCost),
    dryMass: Math.round(dryMass * 10) / 10,
    fuelMass: Math.round(fuelMass * 10) / 10,
    wetMass: Math.round(wetMass * 10) / 10,
    totalHp: Math.round(totalHp),
    comX,
    comY,
    boundingRadius,
    moi,
    deltaV: Math.round(deltaV),
    avgIsp: Math.round(avgIsp),
    forwardThrust: Math.round(forwardThrust),
    reverseThrust: Math.round(reverseThrust),
    lateralThrust: Math.round(lateralThrust),
    forwardAccel: Math.round(forwardAccel * 100) / 100,
    lateralAccel: Math.round(lateralAccel * 100) / 100,
    turnTorque: Math.round(turnTorque),
    turnRateDeg: Math.round(turnRateDeg),
    powerGen: Math.round(powerGen * 10) / 10,
    powerUseIdle: Math.round(powerUseIdle * 10) / 10,
    powerUseCombat: Math.round(powerUseCombat * 10) / 10,
    powerRatio,
    heatGenIdle: Math.round(heatGenIdle * 10) / 10,
    heatCap: Math.round(heatCap),
    coolingOpen: Math.round(coolingOpen * 10) / 10,
    coolingRetracted: Math.round(coolingRetracted * 10) / 10,
    irIdleOpen: Math.round(irIdleOpen),
    irIdleClosed: Math.round(irIdleClosed),
    irFullBurn: Math.round(irIdleOpen + irFullBurnAdd),
    rcs: Math.max(12, Math.round(rcs)),
    jammerPower: Math.min(0.85, Math.round(jammerPower * 100) / 100),
    radarRange: Math.round(radarRange),
    irSensorRange: Math.round(irSensorRange),
    radarEmit: Math.round(radarEmit),
    lockBonus: Math.min(0.6, Math.round(lockBonus * 100) / 100),
    ecmCharges,
    rwrRange: Math.round(rwrRange),
    rwrPrecision: Math.min(1, Math.round(rwrPrecision * 100) / 100),
    towedDecoyCount,
    weaponCounts,
    connectedCount: visited.size,
    totalBlocks: blocks.length,
    disconnectedUids,
    estimatedDps: Math.round(estimatedDps),
    crewTotal: 4 + crewReserves,
    crewReserves,
    thermalShield: Math.min(0.65, Math.round(thermalShield * 100) / 100),
  };
}

export function createUid(prefix = 'blk'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}_${Date.now().toString(36).slice(-3)}`;
}

export function mirrorY(gy: number): number {
  return GRID_ROWS - 1 - gy;
}

export function mirrorRot(rot: number): number {
  if (rot === 1) return 3;
  if (rot === 3) return 1;
  return rot;
}
