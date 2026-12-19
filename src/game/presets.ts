import { BLOCK_CATALOG } from './catalog';
import {
  GRID_COLS,
  GRID_ROWS,
  type BlockId,
  type CustomBlockDef,
  type GuidanceAddon,
  type MatchRecord,
  type MissileEccm,
  type MissileSeeker,
  type NationId,
  type PlacedBlock,
  type ShipBlueprint,
} from './types';

const CX = Math.floor(GRID_COLS / 2); // 20
const CY = Math.floor(GRID_ROWS / 2); // 20

interface SymSpec {
  id: BlockId;
  dx: number;
  dy: number; // >= 0; if > 0, mirrored to -dy automatically unless mirror=false
  rot?: number;
  p?: number;
  mirror?: boolean;
  seekers?: MissileSeeker[];
  guidance?: GuidanceAddon[];
  eccm?: MissileEccm[];
}

function flipRotY(rot: number): number {
  if (rot === 1) return 3;
  if (rot === 3) return 1;
  return rot;
}

function buildSym(specs: SymSpec[], prefix: string): PlacedBlock[] {
  const map = new Map<string, PlacedBlock>();
  let idx = 0;
  const place = (
    id: BlockId,
    gx: number,
    gy: number,
    rot?: number,
    p?: number,
    seekers?: MissileSeeker[],
    guidance?: GuidanceAddon[],
    eccm?: MissileEccm[],
  ) => {
    if (gx < 0 || gx >= GRID_COLS || gy < 0 || gy >= GRID_ROWS) return;
    const def = BLOCK_CATALOG[id];
    const finalSeekers = seekers ?? def.defaultSeekers;
    const finalGuidance = guidance ?? def.defaultGuidanceModes;
    const finalEccm = eccm ?? def.defaultEccm;
    map.set(`${gx},${gy}`, {
      uid: `${prefix}_${gx}_${gy}_${idx++}`,
      blockId: id,
      gx,
      gy,
      rot: rot ?? def.defaultRot,
      paramValue: p ?? def.param?.defaultValue,
      ...(finalSeekers ? { seekers: [...finalSeekers] } : {}),
      ...(finalGuidance ? { guidanceModes: [...finalGuidance] } : {}),
      ...(finalEccm ? { eccmModes: [...finalEccm] } : {}),
    });
  };

  for (const s of specs) {
    place(s.id, CX + s.dx, CY + s.dy, s.rot, s.p, s.seekers, s.guidance, s.eccm);
    if (s.dy > 0 && s.mirror !== false) {
      const mRot = s.rot !== undefined ? flipRotY(s.rot) : undefined;
      place(s.id, CX + s.dx, CY - s.dy, mRot, s.p, s.seekers, s.guidance, s.eccm);
    }
  }
  return Array.from(map.values());
}

/**
 * Helper to create a clean symmetric escort hull template (light/medium/heavy)
 * with strictly connected 4-neighbor ribs centered at (20, 20).
 */
interface EscortPalette {
  armorBow: BlockId;
  armorSide: BlockId;
  frame: BlockId;
  reactor: BlockId;
  heatsink: BlockId;
  radMain: BlockId;
  radFixed: BlockId;
  mainThruster: BlockId;
  auxThruster: BlockId;
  rcs: BlockId;
  primaryGun: BlockId;
  secondaryGun: BlockId;
  missile: BlockId;
  missile2?: BlockId;
  pd: BlockId;
  radar: BlockId;
  ir: BlockId;
  gyro: BlockId;
  jammer: BlockId;
  towed: BlockId;
  rwr: BlockId;
  radRetracted?: boolean;
  missileSeekers?: MissileSeeker[];
  missileGuidance?: GuidanceAddon[];
  missileEccm?: MissileEccm[];
}

function buildLightEscort(p: EscortPalette, prefix: string): PlacedBlock[] {
  const radParam = p.radRetracted ? 0 : undefined;
  return buildSym(
    [
      // Spine (dx: -4 .. +4, dy = 0)
      { id: p.mainThruster, dx: -4, dy: 0, rot: 2, p: 1.0 },
      { id: 'fuel', dx: -3, dy: 0, p: 1.2 },
      { id: 'fuel', dx: -2, dy: 0, p: 1.1 },
      { id: p.reactor, dx: -1, dy: 0, p: 1.0 },
      { id: 'core', dx: 0, dy: 0 },
      { id: p.heatsink, dx: 1, dy: 0, p: 1.0 },
      { id: p.primaryGun, dx: 2, dy: 0, rot: 0, p: 1.0 },
      { id: p.armorBow, dx: 3, dy: 0, rot: 0, p: 1.0 },
      { id: p.rcs, dx: 4, dy: 0, rot: 0, p: 1.0 },
      // Inner wing (dy = 1)
      { id: p.auxThruster, dx: -3, dy: 1, rot: 2, p: 0.9 },
      { id: p.frame, dx: -2, dy: 1 },
      { id: p.gyro, dx: -1, dy: 1, p: 1.0 },
      { id: p.armorSide, dx: 0, dy: 1, p: 1.0 },
      { id: p.radar, dx: 1, dy: 1, p: 1.0, mirror: false },
      { id: p.ir, dx: 1, dy: -1, p: 1.0, mirror: false },
      { id: p.armorBow, dx: 2, dy: 1, rot: 0, p: 1.0 },
      // Outer pods (dy = 2)
      { id: p.radMain, dx: -2, dy: 2, p: radParam },
      { id: p.missile, dx: -1, dy: 2, rot: 0, p: 1.0, seekers: p.missileSeekers, guidance: p.missileGuidance, eccm: p.missileEccm },
      { id: p.pd, dx: 0, dy: 2, p: 1.0 },
      { id: p.secondaryGun, dx: 1, dy: 2, rot: 0, p: 1.0 },
      { id: p.rcs, dx: 2, dy: 2, rot: 0, p: 1.0 },
      // Rear utility (dy = 1, dx = -4 -> wait: connect to -3,1)
      { id: p.rwr, dx: -2, dy: -1, p: 1.0, mirror: false },
      { id: p.towed, dx: -3, dy: 2, p: 1.0, mirror: false },
      { id: 'ecm', dx: -3, dy: -2, p: 1.1, mirror: false },
      { id: p.radFixed, dx: -1, dy: 3, p: 1.0 },
    ],
    prefix,
  );
}

function buildMediumEscort(p: EscortPalette, prefix: string): PlacedBlock[] {
  const radParam = p.radRetracted ? 0 : undefined;
  return buildSym(
    [
      // Spine (-5 .. +5)
      { id: p.mainThruster, dx: -5, dy: 0, rot: 2, p: 1.1 },
      { id: 'fuel', dx: -4, dy: 0, p: 1.3 },
      { id: 'fuel', dx: -3, dy: 0, p: 1.3 },
      { id: p.reactor, dx: -2, dy: 0, p: 1.1 },
      { id: p.heatsink, dx: -1, dy: 0, p: 1.1 },
      { id: 'core', dx: 0, dy: 0 },
      { id: p.armorSide, dx: 1, dy: 0, p: 1.1 },
      { id: p.primaryGun, dx: 2, dy: 0, rot: 0, p: 1.1 },
      { id: p.armorBow, dx: 3, dy: 0, rot: 0, p: 1.2 },
      { id: p.armorBow, dx: 4, dy: 0, rot: 0, p: 1.1 },
      { id: p.rcs, dx: 5, dy: 0, rot: 0, p: 1.1 },
      // dy = 1
      { id: p.mainThruster, dx: -4, dy: 1, rot: 2, p: 1.0 },
      { id: 'fuel', dx: -3, dy: 1, p: 1.1 },
      { id: p.reactor, dx: -2, dy: 1, p: 1.0, mirror: false },
      { id: p.heatsink, dx: -2, dy: -1, p: 1.1, mirror: false },
      { id: 'crew_pod', dx: -1, dy: 1, p: 1.0, mirror: false },
      { id: p.gyro, dx: -1, dy: -1, p: 1.1, mirror: false },
      { id: p.armorSide, dx: 0, dy: 1, p: 1.1 },
      { id: p.primaryGun, dx: 1, dy: 1, rot: 0, p: 1.0 },
      { id: p.armorSide, dx: 2, dy: 1, p: 1.1 },
      { id: p.armorBow, dx: 3, dy: 1, rot: 0, p: 1.1 },
      // dy = 2
      { id: p.rcs, dx: -4, dy: 2, p: 1.1 },
      { id: p.radMain, dx: -3, dy: 2, p: radParam },
      { id: p.radFixed, dx: -2, dy: 2, p: 1.1 },
      { id: p.missile, dx: -1, dy: 2, rot: 0, p: 1.1, seekers: p.missileSeekers, guidance: p.missileGuidance, eccm: p.missileEccm },
      { id: p.pd, dx: 0, dy: 2, p: 1.1 },
      { id: p.secondaryGun, dx: 1, dy: 2, rot: 0, p: 1.1 },
      { id: p.radar, dx: 2, dy: 2, p: 1.1, mirror: false },
      { id: p.ir, dx: 2, dy: -2, p: 1.1, mirror: false },
      { id: p.rcs, dx: 3, dy: 2, p: 1.1 },
      // dy = 3
      { id: p.towed, dx: -2, dy: 3, p: 1.0, mirror: false },
      { id: p.rwr, dx: -2, dy: -3, p: 1.0, mirror: false },
      { id: p.missile2 ?? p.missile, dx: -1, dy: 3, rot: 0, p: 1.0, seekers: p.missileSeekers, guidance: p.missileGuidance, eccm: p.missileEccm },
      { id: 'ecm', dx: 0, dy: 3, p: 1.2 },
    ],
    prefix,
  );
}

function buildHeavyEscort(p: EscortPalette, prefix: string): PlacedBlock[] {
  const radParam = p.radRetracted ? 0 : undefined;
  return buildSym(
    [
      // Spine (-6 .. +6)
      { id: p.mainThruster, dx: -6, dy: 0, rot: 2, p: 1.2 },
      { id: 'fuel', dx: -5, dy: 0, p: 1.4 },
      { id: 'fuel', dx: -4, dy: 0, p: 1.4 },
      { id: p.reactor, dx: -3, dy: 0, p: 1.1 },
      { id: p.reactor, dx: -2, dy: 0, p: 1.1 },
      { id: p.heatsink, dx: -1, dy: 0, p: 1.2 },
      { id: 'core', dx: 0, dy: 0 },
      { id: 'crew_pod', dx: 1, dy: 0, p: 1.1 },
      { id: p.armorSide, dx: 2, dy: 0, p: 1.2 },
      { id: p.primaryGun, dx: 3, dy: 0, rot: 0, p: 1.1 },
      { id: p.armorBow, dx: 4, dy: 0, rot: 0, p: 1.3 },
      { id: p.armorBow, dx: 5, dy: 0, rot: 0, p: 1.2 },
      { id: p.rcs, dx: 6, dy: 0, rot: 0, p: 1.2 },
      // dy = 1
      { id: p.mainThruster, dx: -5, dy: 1, rot: 2, p: 1.1 },
      { id: 'fuel', dx: -4, dy: 1, p: 1.3 },
      { id: 'fuel', dx: -3, dy: 1, p: 1.2 },
      { id: p.heatsink, dx: -2, dy: 1, p: 1.2 },
      { id: p.gyro, dx: -1, dy: 1, p: 1.1 },
      { id: p.armorSide, dx: 0, dy: 1, p: 1.2 },
      { id: p.armorSide, dx: 1, dy: 1, p: 1.2 },
      { id: p.primaryGun, dx: 2, dy: 1, rot: 0, p: 1.1 },
      { id: p.armorSide, dx: 3, dy: 1, p: 1.2 },
      { id: p.armorBow, dx: 4, dy: 1, rot: 0, p: 1.2 },
      { id: p.armorBow, dx: 5, dy: 1, rot: 0, p: 1.0 },
      // dy = 2
      { id: p.auxThruster, dx: -5, dy: 2, rot: 2, p: 1.0 },
      { id: p.radMain, dx: -4, dy: 2, p: radParam },
      { id: p.radFixed, dx: -3, dy: 2, p: 1.2 },
      { id: p.frame, dx: -2, dy: 2 },
      { id: p.missile, dx: -1, dy: 2, rot: 0, p: 1.1, seekers: p.missileSeekers, guidance: p.missileGuidance, eccm: p.missileEccm },
      { id: p.pd, dx: 0, dy: 2, p: 1.1 },
      { id: p.jammer, dx: 1, dy: 2, p: 1.0, mirror: false },
      { id: 'ecm', dx: 1, dy: -2, p: 1.3, mirror: false },
      { id: p.secondaryGun, dx: 2, dy: 2, rot: 0, p: 1.1 },
      { id: p.radar, dx: 3, dy: 2, p: 1.2, mirror: false },
      { id: p.ir, dx: 3, dy: -2, p: 1.2, mirror: false },
      { id: p.rcs, dx: 4, dy: 2, p: 1.2 },
      // dy = 3
      { id: p.rcs, dx: -4, dy: 3, p: 1.1 },
      { id: p.radMain, dx: -3, dy: 3, p: radParam },
      { id: p.towed, dx: -2, dy: 3, p: 1.0, mirror: false },
      { id: p.rwr, dx: -2, dy: -3, p: 1.0, mirror: false },
      { id: p.missile2 ?? p.missile, dx: -1, dy: 3, rot: 0, p: 1.1, seekers: p.missileSeekers, guidance: p.missileGuidance, eccm: p.missileEccm },
      { id: p.pd, dx: 0, dy: 3, p: 1.1 },
      { id: 'ecm', dx: 2, dy: 3, p: 1.2 },
    ],
    prefix,
  );
}

function buildMothership(p: EscortPalette, prefix: string): PlacedBlock[] {
  const radParam = p.radRetracted ? 0 : undefined;
  return buildSym(
    [
      // Central heavy spine (-11 .. +10)
      { id: p.mainThruster, dx: -11, dy: 0, rot: 2, p: 1.3 },
      { id: 'fuel', dx: -10, dy: 0, p: 1.6 },
      { id: 'fuel', dx: -9, dy: 0, p: 1.6 },
      { id: 'fuel', dx: -8, dy: 0, p: 1.6 },
      { id: 'fuel', dx: -7, dy: 0, p: 1.6 },
      { id: p.reactor, dx: -6, dy: 0, p: 1.2 },
      { id: p.reactor, dx: -5, dy: 0, p: 1.2 },
      { id: p.reactor, dx: -4, dy: 0, p: 1.2 },
      { id: p.heatsink, dx: -3, dy: 0, p: 1.4 },
      { id: 'crew_pod', dx: -2, dy: 0, p: 1.2 },
      { id: p.armorSide, dx: -1, dy: 0, p: 1.3 },
      { id: 'core', dx: 0, dy: 0 },
      { id: 'crew_pod', dx: 1, dy: 0, p: 1.2 },
      { id: p.armorSide, dx: 2, dy: 0, p: 1.3 },
      { id: p.heatsink, dx: 3, dy: 0, p: 1.4 },
      { id: p.primaryGun, dx: 4, dy: 0, rot: 0, p: 1.2 },
      { id: p.armorSide, dx: 5, dy: 0, p: 1.3 },
      { id: p.primaryGun, dx: 6, dy: 0, rot: 0, p: 1.2 },
      { id: p.armorBow, dx: 7, dy: 0, rot: 0, p: 1.4 },
      { id: p.armorBow, dx: 8, dy: 0, rot: 0, p: 1.4 },
      { id: p.armorBow, dx: 9, dy: 0, rot: 0, p: 1.3 },
      { id: p.rcs, dx: 10, dy: 0, rot: 0, p: 1.3 },
      // dy = 1
      { id: p.mainThruster, dx: -10, dy: 1, rot: 2, p: 1.2 },
      { id: 'fuel', dx: -9, dy: 1, p: 1.5 },
      { id: 'fuel', dx: -8, dy: 1, p: 1.5 },
      { id: 'fuel', dx: -7, dy: 1, p: 1.5 },
      { id: p.reactor, dx: -6, dy: 1, p: 1.1 },
      { id: p.heatsink, dx: -5, dy: 1, p: 1.3 },
      { id: p.gyro, dx: -4, dy: 1, p: 1.2 },
      { id: p.heatsink, dx: -3, dy: 1, p: 1.3 },
      { id: p.armorSide, dx: -2, dy: 1, p: 1.2 },
      { id: p.armorSide, dx: -1, dy: 1, p: 1.2 },
      { id: p.armorSide, dx: 0, dy: 1, p: 1.3 },
      { id: p.armorSide, dx: 1, dy: 1, p: 1.2 },
      { id: 'crew_pod', dx: 2, dy: 1, p: 1.2 },
      { id: p.armorSide, dx: 3, dy: 1, p: 1.2 },
      { id: p.armorSide, dx: 4, dy: 1, p: 1.2 },
      { id: p.primaryGun, dx: 5, dy: 1, rot: 0, p: 1.1 },
      { id: p.armorBow, dx: 6, dy: 1, rot: 0, p: 1.3 },
      { id: p.armorBow, dx: 7, dy: 1, rot: 0, p: 1.3 },
      { id: p.armorBow, dx: 8, dy: 1, rot: 0, p: 1.2 },
      // dy = 2
      { id: p.mainThruster, dx: -10, dy: 2, rot: 2, p: 1.2 },
      { id: 'fuel', dx: -9, dy: 2, p: 1.4 },
      { id: 'fuel', dx: -8, dy: 2, p: 1.4 },
      { id: p.heatsink, dx: -7, dy: 2, p: 1.3 },
      { id: p.reactor, dx: -6, dy: 2, p: 1.1 },
      { id: p.radFixed, dx: -5, dy: 2, p: 1.3 },
      { id: p.frame, dx: -4, dy: 2 },
      { id: p.missile, dx: -3, dy: 2, rot: 0, p: 1.1, seekers: p.missileSeekers, guidance: p.missileGuidance, eccm: p.missileEccm },
      { id: p.pd, dx: -2, dy: 2, p: 1.2 },
      { id: p.gyro, dx: -1, dy: 2, p: 1.2 },
      { id: p.jammer, dx: 0, dy: 2, p: 1.1 },
      { id: 'ecm', dx: 1, dy: 2, p: 1.4 },
      { id: p.heatsink, dx: 2, dy: 2, p: 1.3 },
      { id: p.secondaryGun, dx: 3, dy: 2, rot: 0, p: 1.1 },
      { id: p.armorSide, dx: 4, dy: 2, p: 1.2 },
      { id: p.radar, dx: 5, dy: 2, p: 1.3, mirror: false },
      { id: p.ir, dx: 5, dy: -2, p: 1.3, mirror: false },
      { id: p.armorBow, dx: 6, dy: 2, rot: 0, p: 1.2 },
      { id: p.armorBow, dx: 7, dy: 2, rot: 0, p: 1.1 },
      // dy = 3
      { id: p.auxThruster, dx: -9, dy: 3, rot: 2, p: 1.1 },
      { id: p.frame, dx: -8, dy: 3 },
      { id: p.radMain, dx: -7, dy: 3, p: radParam },
      { id: p.radMain, dx: -6, dy: 3, p: radParam },
      { id: p.radFixed, dx: -5, dy: 3, p: 1.2 },
      { id: p.missile2 ?? p.missile, dx: -4, dy: 3, rot: 0, p: 1.2, seekers: p.missileSeekers, guidance: p.missileGuidance, eccm: p.missileEccm },
      { id: p.missile, dx: -3, dy: 3, rot: 0, p: 1.1, seekers: p.missileSeekers, guidance: p.missileGuidance, eccm: p.missileEccm },
      { id: p.armorSide, dx: -2, dy: 3, p: 1.1 },
      { id: p.missile2 ?? p.missile, dx: -1, dy: 3, rot: 0, p: 1.1, seekers: p.missileSeekers, guidance: p.missileGuidance, eccm: p.missileEccm },
      { id: p.pd, dx: 0, dy: 3, p: 1.2 },
      { id: p.secondaryGun, dx: 1, dy: 3, rot: 0, p: 1.1 },
      { id: p.armorSide, dx: 2, dy: 3, p: 1.1 },
      { id: p.pd, dx: 3, dy: 3, p: 1.2 },
      { id: p.secondaryGun, dx: 4, dy: 3, rot: 0, p: 1.1 },
      { id: p.armorBow, dx: 5, dy: 3, rot: 0, p: 1.1 },
      { id: p.rcs, dx: 6, dy: 3, p: 1.3 },
      // dy = 4 (radiator wings, towed decoys, RWR, missile sponsons)
      { id: p.rcs, dx: -8, dy: 4, p: 1.3 },
      { id: p.radMain, dx: -7, dy: 4, p: radParam },
      { id: p.radMain, dx: -6, dy: 4, p: radParam },
      { id: p.towed, dx: -5, dy: 4, p: 1.1 },
      { id: p.rwr, dx: -4, dy: 4, p: 1.1, mirror: false },
      { id: 'ecm', dx: -4, dy: -4, p: 1.4, mirror: false },
      { id: p.pd, dx: -2, dy: 4, p: 1.2 },
      { id: p.secondaryGun, dx: 0, dy: 4, rot: 0, p: 1.1 },
      { id: p.missile, dx: 2, dy: 4, rot: 0, p: 1.1, seekers: p.missileSeekers, guidance: p.missileGuidance, eccm: p.missileEccm },
      { id: p.rcs, dx: 4, dy: 4, p: 1.3 },
      // Reverse braking thrusters on forward sponsons
      { id: p.auxThruster, dx: 7, dy: 3, rot: 0, p: 0.7 },
      // Keep dy=4 missile/pd connected via armor/frame
      { id: p.armorSide, dx: -3, dy: 4, p: 1.0 },
      { id: p.armorSide, dx: -1, dy: 4, p: 1.0 },
      { id: p.armorSide, dx: 1, dy: 4, p: 1.0 },
      { id: p.armorSide, dx: 3, dy: 4, p: 1.0 },
    ],
    prefix,
  );
}

// ===== 7 Nation Palettes (every part strictly permitted by NATIONS[n].allies) =====

const CN_PALETTE: EscortPalette = {
  armorBow: 'angled',
  armorSide: 'cn_armor',
  frame: 'frame',
  reactor: 'ru_reactor', // ally: ru
  heatsink: 'cn_heatsink',
  radMain: 'radiator_large',
  radFixed: 'ru_radiator', // ally: ru
  mainThruster: 'cn_thruster',
  auxThruster: 'thruster_chem',
  rcs: 'rcs',
  primaryGun: 'cn_railgun',
  secondaryGun: 'autocannon',
  missile: 'cn_missile_arh',
  missile2: 'ru_missile_hoj', // ally: ru
  pd: 'cn_pd',
  radar: 'cn_radar',
  ir: 'ir_sensor',
  gyro: 'gyro',
  jammer: 'jammer',
  towed: 'towed_decoy',
  rwr: 'rwr_pod',
  missileSeekers: ['arh'],
  missileGuidance: ['datalink', 'ins'],
  missileEccm: ['narrow_fov', 'doppler_filter'],
};

const RU_PALETTE: EscortPalette = {
  armorBow: 'ru_armor',
  armorSide: 'ru_armor',
  frame: 'frame',
  reactor: 'ru_reactor',
  heatsink: 'cn_heatsink', // ally: cn
  radMain: 'ru_radiator',
  radFixed: 'radiator_small',
  mainThruster: 'ru_thruster',
  auxThruster: 'thruster_chem',
  rcs: 'rcs',
  primaryGun: 'ru_cannon',
  secondaryGun: 'howitzer',
  missile: 'ru_missile_sarh',
  missile2: 'ru_missile_hoj',
  pd: 'cn_pd', // ally: cn
  radar: 'cn_radar', // ally: cn
  ir: 'ir_sensor',
  gyro: 'gyro',
  jammer: 'jammer',
  towed: 'towed_decoy',
  rwr: 'rwr_pod',
  missileSeekers: ['sarh'],
  missileGuidance: ['datalink', 'ins'],
  missileEccm: ['doppler_filter'],
};

const US_PALETTE: EscortPalette = {
  armorBow: 'us_ram',
  armorSide: 'us_ram',
  frame: 'frame',
  reactor: 'uk_reactor', // ally: uk
  heatsink: 'us_heatsink',
  radMain: 'radiator_large',
  radFixed: 'radiator_small',
  mainThruster: 'us_thruster',
  auxThruster: 'thruster_ion',
  rcs: 'de_rcs', // ally: de
  primaryGun: 'railgun',
  secondaryGun: 'laser',
  missile: 'us_missile_multi',
  missile2: 'jp_missile_fpa', // ally: jp
  pd: 'jp_pd', // ally: jp
  radar: 'radar',
  ir: 'us_ir',
  gyro: 'de_gyro', // ally: de
  jammer: 'us_jammer',
  towed: 'us_towed',
  rwr: 'rwr_pod',
  radRetracted: true,
  missileSeekers: ['arh', 'ir'],
  missileGuidance: ['ins', 'datalink', 'hoj'],
  missileEccm: ['narrow_fov', 'gate_off'],
};

const UK_PALETTE: EscortPalette = {
  armorBow: 'uk_armor',
  armorSide: 'uk_armor',
  frame: 'fr_frame', // ally: fr
  reactor: 'uk_reactor',
  heatsink: 'uk_heatsink',
  radMain: 'uk_radiator',
  radFixed: 'radiator_small',
  mainThruster: 'thruster_ntr',
  auxThruster: 'fr_thruster', // ally: fr
  rcs: 'de_rcs', // ally: de
  primaryGun: 'uk_laser',
  secondaryGun: 'fr_laser', // ally: fr
  missile: 'us_missile_multi', // ally: us
  missile2: 'missile_arh',
  pd: 'uk_pd',
  radar: 'fr_radar', // ally: fr
  ir: 'jp_ir', // ally: jp
  gyro: 'de_gyro', // ally: de
  jammer: 'uk_jammer',
  towed: 'us_towed', // ally: us
  rwr: 'rwr_pod',
  missileSeekers: ['arh', 'ir'],
  missileGuidance: ['ins', 'datalink'],
  missileEccm: ['narrow_fov', 'doppler_filter'],
};

const DE_PALETTE: EscortPalette = {
  armorBow: 'de_angled',
  armorSide: 'de_angled',
  frame: 'frame',
  reactor: 'uk_reactor', // ally: uk
  heatsink: 'uk_heatsink', // ally: uk
  radMain: 'uk_radiator', // ally: uk
  radFixed: 'radiator_small',
  mainThruster: 'de_thruster',
  auxThruster: 'thruster_chem',
  rcs: 'de_rcs',
  primaryGun: 'de_railgun',
  secondaryGun: 'de_autocannon',
  missile: 'de_missile_arh',
  missile2: 'missile_sarh',
  pd: 'uk_pd', // ally: uk
  radar: 'fr_radar', // ally: fr
  ir: 'us_ir', // ally: us
  gyro: 'de_gyro',
  jammer: 'us_jammer', // ally: us
  towed: 'fr_towed', // ally: fr
  rwr: 'rwr_pod',
  missileSeekers: ['arh'],
  missileGuidance: ['datalink', 'ins'],
  missileEccm: ['doppler_filter', 'narrow_fov'],
};

const FR_PALETTE: EscortPalette = {
  armorBow: 'de_angled', // ally: de
  armorSide: 'composite',
  frame: 'fr_frame',
  reactor: 'uk_reactor', // ally: uk
  heatsink: 'uk_heatsink', // ally: uk
  radMain: 'fr_radiator',
  radFixed: 'radiator_small',
  mainThruster: 'fr_thruster',
  auxThruster: 'thruster_ion',
  rcs: 'de_rcs', // ally: de
  primaryGun: 'fr_laser',
  secondaryGun: 'uk_laser', // ally: uk
  missile: 'fr_missile_multi',
  missile2: 'de_missile_arh', // ally: de
  pd: 'uk_pd', // ally: uk
  radar: 'fr_radar',
  ir: 'ir_sensor',
  gyro: 'de_gyro', // ally: de
  jammer: 'uk_jammer', // ally: uk
  towed: 'fr_towed',
  rwr: 'rwr_pod',
  missileSeekers: ['ir', 'arh'],
  missileGuidance: ['datalink', 'ins'],
  missileEccm: ['fpa', 'gate_off'],
};

const JP_PALETTE: EscortPalette = {
  armorBow: 'jp_armor',
  armorSide: 'us_ram', // ally: us
  frame: 'frame',
  reactor: 'uk_reactor', // ally: uk
  heatsink: 'us_heatsink', // ally: us
  radMain: 'radiator_large',
  radFixed: 'radiator_small',
  mainThruster: 'jp_thruster',
  auxThruster: 'us_thruster', // ally: us
  rcs: 'rcs',
  primaryGun: 'uk_laser', // ally: uk
  secondaryGun: 'autocannon',
  missile: 'jp_missile_fpa',
  missile2: 'us_missile_multi', // ally: us
  pd: 'jp_pd',
  radar: 'jp_radar',
  ir: 'jp_ir',
  gyro: 'jp_gyro',
  jammer: 'us_jammer', // ally: us
  towed: 'us_towed', // ally: us
  rwr: 'rwr_pod',
  radRetracted: true,
  missileSeekers: ['ir', 'arh'],
  missileGuidance: ['ins', 'datalink'],
  missileEccm: ['fpa', 'narrow_fov', 'gate_off'],
};

function makePreset(
  id: string,
  name: string,
  nation: NationId,
  shipClass: 'mothership' | 'heavy' | 'medium' | 'light',
  role: string,
  accent: string,
  aiStyle: ShipBlueprint['aiStyle'],
  summary: string,
  blocks: PlacedBlock[],
  modelScale = 1,
): ShipBlueprint {
  return {
    id,
    name,
    role,
    summary,
    isPreset: true,
    nation,
    shipClass,
    accent,
    aiStyle,
    canvasCols: GRID_COLS,
    canvasRows: GRID_ROWS,
    modelScale,
    blocks,
  };
}

export const PRESET_SHIPS: ShipBlueprint[] = [
  // ================= 中国·解放 (cn) =================
  makePreset(
    'preset_cn_mothership',
    '解放·昆仑母舰',
    'cn',
    'mothership',
    '体系母舰',
    '#ef4444',
    'balanced',
    '欧亚深空共同体主力旗舰：解放复合甲与长虹电磁炮阵列配鹰击体系弹、万箭近防网及俄制铠甲重核堆，兼顾远射、反导与生存。',
    buildMothership(CN_PALETTE, 'cnm'),
    1.0,
  ),
  makePreset(
    'preset_cn_heavy',
    '解放·镇岳重护',
    'cn',
    'heavy',
    '均衡重护',
    '#ef4444',
    'balanced',
    '中坚主力重型护卫舰，海之星双波雷提供舰队数据链照射，长虹轨炮与鹰击主动弹形成远中距双杀网。',
    buildHeavyEscort(CN_PALETTE, 'cnh'),
  ),
  makePreset(
    'preset_cn_light',
    '解放·鹰击轻护',
    'cn',
    'light',
    '体系轻护',
    '#ef4444',
    'missile',
    '低成本高性价比轻型护卫舰，依托数据链齐射鹰击导弹并自带拖曳诱饵与 RWR 预警。',
    buildLightEscort(CN_PALETTE, 'cnl'),
  ),

  // ================= 俄系·勇士 (ru) =================
  makePreset(
    'preset_ru_mothership',
    '勇士·莫斯科母舰',
    'ru',
    'mothership',
    '重甲母舰',
    '#f97316',
    'brawler',
    '极致暴力美学母舰：全身爆反重甲 + 152mm 重锤巨炮 + 堡垒半主动与雷霆反辐射弹井，由暴风重推顶着弹雨冲锋。',
    buildMothership(RU_PALETTE, 'rum'),
    1.0,
  ),
  makePreset(
    'preset_ru_heavy',
    '勇士·暴风重护',
    'ru',
    'heavy',
    '重装重护',
    '#f97316',
    'brawler',
    '厚重爆反护盾配合重锤破甲炮与雷霆反辐射弹，专克高辐射电子战与激光舰队。',
    buildHeavyEscort(RU_PALETTE, 'ruh'),
  ),
  makePreset(
    'preset_ru_medium',
    '勇士·战锤中护',
    'ru',
    'medium',
    '重装中护',
    '#f97316',
    'brawler',
    '俄系独有编制：摒弃脆皮轻护，以双倍爆反与重炮打造的突击中护舰，抗打耐造火力凶悍。',
    buildMediumEscort(RU_PALETTE, 'rume'),
  ),

  // ================= 美系·暗影 (us) =================
  makePreset(
    'preset_us_mothership',
    '暗影·幽灵母舰',
    'us',
    'mothership',
    '隐身母舰',
    '#818cf8',
    'stealth',
    '超材料吸波全隐身旗舰，冷隐蓄热舱支撑闭翼静默巡航，幽鬼三模弹仓与 ALE 拖曳诱饵让敌方雷达彻底致盲。',
    buildMothership(US_PALETTE, 'usm'),
    1.0,
  ),
  makePreset(
    'preset_us_heavy',
    '暗影·夜枭重护',
    'us',
    'heavy',
    '隐身重护',
    '#818cf8',
    'stealth',
    '低 RCS 隐身重护，搭载 EOTS 光电与低截获干扰机，先敌发现并用复合多模弹精准猎杀。',
    buildHeavyEscort(US_PALETTE, 'ush'),
  ),
  makePreset(
    'preset_us_light',
    '暗影·蝠翼轻护',
    'us',
    'light',
    '刺客轻护',
    '#818cf8',
    'stealth',
    '极低散射隐身快艇，配合低温磁等离子推进与闭翼散热，专门侧翼渗透偷袭高价值雷达舰。',
    buildLightEscort(US_PALETTE, 'usl'),
  ),

  // ================= 英系·能量 (uk) =================
  makePreset(
    'preset_uk_mothership',
    '能量·不屈母舰',
    'uk',
    'mothership',
    '光束母舰',
    '#22d3ee',
    'sniper',
    '聚变供电巅峰旗舰：龙息聚能炮齐射 + 宙斯全频压制器 + 石墨烯巨翼散热，能源充沛到让对手怀疑物理法则。',
    buildMothership(UK_PALETTE, 'ukm'),
    1.0,
  ),
  makePreset(
    'preset_uk_heavy',
    '能量·长矛重护',
    'uk',
    'heavy',
    '激光重护',
    '#22d3ee',
    'sniper',
    '镜面反激光甲配聚变核堆与龙息光炮，远距持续熔穿敌方散热板并掩护舰队电子安全。',
    buildHeavyEscort(UK_PALETTE, 'ukh'),
  ),
  makePreset(
    'preset_uk_light',
    '能量·电弧轻护',
    'uk',
    'light',
    '压制轻护',
    '#22d3ee',
    'balanced',
    '轻量高能激光护卫艇，兼具穹顶双联近防与宙斯干扰能力，是同盟编队的可靠多面手。',
    buildLightEscort(UK_PALETTE, 'ukl'),
  ),

  // ================= 德系·台风 (de) =================
  makePreset(
    'preset_de_mothership',
    '台风·莱茵母舰',
    'de',
    'mothership',
    '动能母舰',
    '#fbbf24',
    'sniper',
    '德系精密重工结晶：莱茵超高速轨炮与复合楔形斜甲造就高跳弹壁垒，磁悬浮飞轮让巨舰也能瞬间转身。',
    buildMothership(DE_PALETTE, 'dem'),
    1.0,
  ),
  makePreset(
    'preset_de_heavy',
    '台风·狂飙重护',
    'de',
    'heavy',
    '高速重护',
    '#fbbf24',
    'brawler',
    '大倾角跳弹甲配合转管撕裂炮与流星高速弹，拥有极强横向规避与瞬间撕甲爆发力。',
    buildHeavyEscort(DE_PALETTE, 'deh'),
  ),
  makePreset(
    'preset_de_light',
    '台风·锐影轻护',
    'de',
    'light',
    '机动轻护',
    '#fbbf24',
    'balanced',
    '超灵敏精密侧推阵与莱茵高速炮组合，像手术刀般在战场上高速穿插点杀。',
    buildLightEscort(DE_PALETTE, 'del'),
  ),

  // ================= 法系·优雅 (fr) =================
  makePreset(
    'preset_fr_mothership',
    '优雅·凡尔赛母舰',
    'fr',
    'mothership',
    '远射母舰',
    '#c084fc',
    'sniper',
    '蜂窝碳纤轻量结构打造的高速旗舰，光刃超长焦激光与云母双模弹兼备，拖曳幻影长缆诱饵优雅风筝。',
    buildMothership(FR_PALETTE, 'frm'),
    1.0,
  ),
  makePreset(
    'preset_fr_heavy',
    '优雅·幻影重护',
    'fr',
    'heavy',
    '风筝重护',
    '#c084fc',
    'missile',
    '高比冲流星核推与轻量碳纤骨结合，边退边射云母双模抗干扰导弹与远射激光。',
    buildHeavyEscort(FR_PALETTE, 'frh'),
  ),
  makePreset(
    'preset_fr_light',
    '优雅·蝶翼轻护',
    'fr',
    'light',
    '侦察轻护',
    '#c084fc',
    'stealth',
    '轻量远距侦察光束艇，阵风低辐射雷达与蝶翼微散热使其在边缘游走如幽蝶穿花。',
    buildLightEscort(FR_PALETTE, 'frl'),
  ),

  // ================= 日系·三菱 (jp) =================
  makePreset(
    'preset_jp_mothership',
    '三菱·天照母舰',
    'jp',
    'mothership',
    '光电母舰',
    '#34d399',
    'missile',
    '精密微型化集大成者：天照焦平面抗干扰弹巢 + 超冷焦平面传感 + 微镜疾防炮矩阵，让常规热诱弹形同虚设。',
    buildMothership(JP_PALETTE, 'jpm'),
    1.0,
  ),
  makePreset(
    'preset_jp_heavy',
    '三菱·隼影重护',
    'jp',
    'heavy',
    '精密重护',
    '#34d399',
    'stealth',
    '高硅轻复甲叠加吸波涂层，隼式超高比冲离子推进配合超冷红外阵，续航与隐蔽俱佳。',
    buildHeavyEscort(JP_PALETTE, 'jph'),
  ),
  makePreset(
    'preset_jp_light',
    '三菱·疾风轻护',
    'jp',
    'light',
    '反导轻护',
    '#34d399',
    'missile',
    '超轻纳米陀螺仪与微镜疾防炮护体，发射无视热诱弹的天照焦平面弹，小巧却极难摆脱。',
    buildLightEscort(JP_PALETTE, 'jpl'),
  ),
];

const CUSTOM_SHIPS_KEY = 'tincan_wars_custom_ships_v1';
const CUSTOM_BLOCKS_KEY = 'tincan_wars_custom_blocks_v1';
const MATCH_HISTORY_KEY = 'tincan_wars_match_history_v1';

export function loadCustomBlocks(): CustomBlockDef[] {
  try {
    const raw = localStorage.getItem(CUSTOM_BLOCKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomBlocks(blocks: CustomBlockDef[]): void {
  try {
    localStorage.setItem(CUSTOM_BLOCKS_KEY, JSON.stringify(blocks));
  } catch {
    // ignore storage quota errors
  }
}

export function encodeBlueprintCode(bp: ShipBlueprint): string {
  const json = JSON.stringify({
    ...bp,
    isPreset: false,
    canvasCols: GRID_COLS,
    canvasRows: GRID_ROWS,
  });
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return `TINCAN1:${btoa(bin)}`;
}

export function decodeBlueprintCode(code: string): ShipBlueprint | null {
  try {
    const trimmed = code.trim();
    const raw = trimmed.startsWith('TINCAN1:')
      ? (() => {
          const bin = atob(trimmed.slice(8));
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          return new TextDecoder().decode(bytes);
        })()
      : trimmed;
    const parsed = JSON.parse(raw) as ShipBlueprint;
    if (!parsed || !Array.isArray(parsed.blocks) || parsed.blocks.length === 0) return null;
    const oldCols = parsed.canvasCols ?? GRID_COLS;
    const oldRows = parsed.canvasRows ?? GRID_ROWS;
    const dx = Math.floor((GRID_COLS - oldCols) / 2);
    const dy = Math.floor((GRID_ROWS - oldRows) / 2);
    return {
      ...parsed,
      nation: parsed.nation ?? 'free',
      id: `imp_${Math.random().toString(36).slice(2, 8)}_${Date.now().toString(36).slice(-3)}`,
      isPreset: false,
      canvasCols: GRID_COLS,
      canvasRows: GRID_ROWS,
      blocks: parsed.blocks.map((b) => ({
        ...b,
        gx: Math.max(0, Math.min(GRID_COLS - 1, Math.round(b.gx + dx))),
        gy: Math.max(0, Math.min(GRID_ROWS - 1, Math.round(b.gy + dy))),
      })),
    };
  } catch {
    return null;
  }
}

export function loadCustomShips(): ShipBlueprint[] {
  try {
    const raw = localStorage.getItem(CUSTOM_SHIPS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((bp: ShipBlueprint) => {
      const nation = bp.nation ?? 'free';
      if (bp.canvasCols === GRID_COLS && bp.canvasRows === GRID_ROWS) {
        return { ...bp, nation };
      }
      const oldCols = bp.canvasCols ?? 13;
      const oldRows = bp.canvasRows ?? 9;
      const dx = Math.floor((GRID_COLS - oldCols) / 2);
      const dy = Math.floor((GRID_ROWS - oldRows) / 2);
      return {
        ...bp,
        nation,
        canvasCols: GRID_COLS,
        canvasRows: GRID_ROWS,
        blocks: (bp.blocks ?? []).map((b) => ({
          ...b,
          gx: Math.max(0, Math.min(GRID_COLS - 1, b.gx + dx)),
          gy: Math.max(0, Math.min(GRID_ROWS - 1, b.gy + dy)),
        })),
      };
    });
  } catch {
    return [];
  }
}

export function saveCustomShips(ships: ShipBlueprint[]): void {
  try {
    localStorage.setItem(CUSTOM_SHIPS_KEY, JSON.stringify(ships));
  } catch {
    // ignore storage quota errors
  }
}

export function loadMatchHistory(): MatchRecord[] {
  try {
    const raw = localStorage.getItem(MATCH_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveMatchHistory(records: MatchRecord[]): void {
  try {
    localStorage.setItem(MATCH_HISTORY_KEY, JSON.stringify(records.slice(0, 60)));
  } catch {
    // ignore
  }
}

export function getAllShips(customShips: ShipBlueprint[]): ShipBlueprint[] {
  return [...PRESET_SHIPS, ...customShips];
}
