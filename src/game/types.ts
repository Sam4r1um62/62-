export const GRID_COLS = 41;
export const GRID_ROWS = 41;
export const CELL_WORLD_SIZE = 16; // World units per grid block (at 1.0x modelScale)

export type NationId = 'ru' | 'cn' | 'uk' | 'us' | 'jp' | 'de' | 'fr' | 'intl' | 'free';
export type PartFaction = 'neutral' | 'ru' | 'cn' | 'uk' | 'us' | 'jp' | 'de' | 'fr';

export type BlockCategory =
  | 'structure'
  | 'armor'
  | 'weapon'
  | 'thermal'
  | 'propulsion'
  | 'avionics';

export type WeaponKind = 'chemical' | 'direct' | 'guided' | 'pd';

export type ThrusterKind = 'chem' | 'ntr' | 'ion' | 'rcs';

export type MissileSeeker = 'ir' | 'arh' | 'sarh';

export type GuidanceMode = 'none' | 'ins' | 'datalink' | 'hoj';

export type GuidanceAddon = 'ins' | 'datalink' | 'hoj';

export type MissileEccm =
  | 'narrow_fov'
  | 'gate_off'
  | 'sidelobe'
  | 'doppler_filter'
  | 'fpa';

export type BlockId =
  // Neutral core & legacy universal blocks
  | 'core'
  | 'crew_pod'
  | 'frame'
  | 'fuel'
  | 'reactor'
  | 'whipple'
  | 'composite'
  | 'reactive'
  | 'angled'
  | 'ram_armor'
  | 'autocannon'
  | 'howitzer'
  | 'railgun'
  | 'laser'
  | 'missile'
  | 'missile_arh'
  | 'missile_sarh'
  | 'missile_multi'
  | 'pd_laser'
  | 'radiator_small'
  | 'radiator_large'
  | 'heatsink'
  | 'thruster_chem'
  | 'thruster_ntr'
  | 'thruster_ion'
  | 'rcs'
  | 'radar'
  | 'ir_sensor'
  | 'ecm'
  | 'towed_decoy'
  | 'rwr_pod'
  | 'jammer'
  | 'gyro'
  // 俄系「勇士」 (ru)
  | 'ru_armor'
  | 'ru_cannon'
  | 'ru_missile_sarh'
  | 'ru_missile_hoj'
  | 'ru_thruster'
  | 'ru_reactor'
  | 'ru_radiator'
  // 中系「解放」 (cn)
  | 'cn_armor'
  | 'cn_railgun'
  | 'cn_missile_arh'
  | 'cn_pd'
  | 'cn_thruster'
  | 'cn_heatsink'
  | 'cn_radar'
  // 英系「能量」 (uk)
  | 'uk_reactor'
  | 'uk_laser'
  | 'uk_radiator'
  | 'uk_jammer'
  | 'uk_armor'
  | 'uk_pd'
  | 'uk_heatsink'
  // 美系「暗影」 (us)
  | 'us_ram'
  | 'us_missile_multi'
  | 'us_towed'
  | 'us_ir'
  | 'us_thruster'
  | 'us_heatsink'
  | 'us_jammer'
  // 德系「台风」 (de)
  | 'de_angled'
  | 'de_railgun'
  | 'de_autocannon'
  | 'de_missile_arh'
  | 'de_gyro'
  | 'de_thruster'
  | 'de_rcs'
  // 法系「优雅」 (fr)
  | 'fr_frame'
  | 'fr_laser'
  | 'fr_missile_multi'
  | 'fr_towed'
  | 'fr_radar'
  | 'fr_thruster'
  | 'fr_radiator'
  // 日系「三菱」 (jp)
  | 'jp_ir'
  | 'jp_radar'
  | 'jp_missile_fpa'
  | 'jp_thruster'
  | 'jp_pd'
  | 'jp_armor'
  | 'jp_gyro'
  // Custom
  | 'custom';

export type CustomBlockShape = 'rect' | 'wedge' | 'hex' | 'hollow';

export interface CustomBlockDef {
  id: string;
  name: string;
  category?: BlockCategory; // defaults to 'structure' for legacy saves
  shape: CustomBlockShape;
  color: string;
  accentColor: string;
  mass: number;
  hp: number;
  heatCap: number;
  cooling: number;
  irIdle: number;
  radarCrossSection: number;
  kineticResist: number;
  energyResist: number;
  blastResist: number;
  deflectChance: number;
  cost?: number;
  // Optional power / thermal / structure fields
  powerGen?: number;
  heatGen?: number;
  fuelMass?: number;
  crewSlots?: number;
  isRadiator?: boolean;
  isRetractable?: boolean;
  // Optional weapon fields
  weaponKind?: WeaponKind;
  damage?: number;
  fireRate?: number;
  projectileSpeed?: number; // 0 = beam laser
  range?: number;
  spread?: number;
  recoil?: number;
  shotHeat?: number;
  shotPower?: number;
  ammoCapacity?: number;
  turretArc?: number; // radians each side
  missileSeeker?: MissileSeeker;
  missileDv?: number;
  missileAccel?: number;
  missileTurnRate?: number;
  missileLife?: number;
  // Optional propulsion fields
  thrusterKind?: ThrusterKind;
  thrust?: number;
  isp?: number;
  plumeHeat?: number;
  plumeIr?: number;
  torque?: number;
  // Optional avionics fields
  radarRange?: number;
  irSensorRange?: number;
  radarEmit?: number;
  lockBonus?: number;
  ecmCharges?: number;
  ecmCooldown?: number;
  jammerPower?: number;
  gyroTorque?: number;
  rwrRange?: number;
  towedDecoyHp?: number;
  towedDecoyIr?: number;
  towedDecoyRcs?: number;
}

export interface BlockParamDef {
  key: 'tune' | 'thickness' | 'ratio' | 'retracted';
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  description: string;
}

export interface BlockDef {
  id: BlockId;
  name: string;
  shortName: string;
  category: BlockCategory;
  faction: PartFaction;
  series?: string; // e.g. '勇士', '解放', '能量', '暗影', '台风', '优雅', '三菱'
  roleTag: string; // e.g. '动能炮', '激光', '导弹', '重甲', '隐身甲', '核推', '拖曳诱饵'
  cost: number; // credits (Cr)
  description: string;
  mass: number; // metric tons (dry)
  hp: number;
  powerGen: number; // MW generated (positive) or consumed (negative)
  heatGen: number; // MW baseline idle heat
  heatCap: number; // MJ thermal capacity
  cooling: number; // MW dissipation (when extended)
  irIdle: number; // Base IR signature contribution
  radarCrossSection: number; // EM RCS contribution
  rotatable: boolean;
  defaultRot: number; // 0=+X (bow), 1=+Y (starboard), 2=-X (stern), 3=-Y (port)
  color: string;
  accentColor: string;
  // Armor properties
  kineticResist?: number;
  energyResist?: number;
  blastResist?: number;
  deflectChance?: number;
  // Fuel tank
  fuelMass?: number;
  // Weapon properties
  weaponKind?: WeaponKind;
  damage?: number;
  fireRate?: number;
  projectileSpeed?: number; // world units / sec (0 = beam)
  range?: number;
  spread?: number;
  recoil?: number;
  shotHeat?: number;
  shotPower?: number;
  ammoCapacity?: number;
  turretArc?: number;
  // Missile specific
  missileDv?: number;
  missileAccel?: number;
  missileTurnRate?: number;
  missileLife?: number;
  missileSeeker?: MissileSeeker;
  defaultSeekers?: MissileSeeker[];
  defaultEccm?: MissileEccm[];
  defaultGuidanceModes?: GuidanceAddon[];
  // Thruster properties
  thrusterKind?: ThrusterKind;
  thrust?: number; // kN
  isp?: number; // seconds
  plumeHeat?: number;
  plumeIr?: number;
  torque?: number;
  // Avionics properties
  radarRange?: number;
  irSensorRange?: number;
  radarEmit?: number;
  lockBonus?: number;
  ecmCharges?: number;
  ecmCooldown?: number;
  jammerPower?: number;
  gyroTorque?: number;
  // New RWR & Towed Decoy avionics
  rwrRange?: number; // detection range for radar warning receiver
  rwrPrecision?: number; // 0..1 bearing & missile warning quality
  towedDecoyHp?: number; // hull HP of tethered decoy
  towedDecoyIr?: number; // IR lure strength
  towedDecoyRcs?: number; // RCS lure strength
  towedDecoyCooldown?: number; // seconds to reel out replacement
  towedDecoyLength?: number; // cable length in world units
  // Crew quarters
  crewSlots?: number;
  // Editable parameter
  param?: BlockParamDef;
  isRadiator?: boolean;
  isRetractable?: boolean;
}

export type CrewRole = 'pilot' | 'gunner' | 'engineer' | 'sensor' | 'reserve';

export interface CrewMember {
  id: string;
  role: CrewRole;
  originalRole: CrewRole;
  label: string;
  hp: number;
  maxHp: number;
  alive: boolean;
  stationUid: string;
  causeOfDeath?: string;
}

export interface PlacedBlock {
  uid: string;
  blockId: BlockId;
  customBlockId?: string;
  gx: number; // 0 .. GRID_COLS - 1 (front is higher gx)
  gy: number; // 0 .. GRID_ROWS - 1
  rot: number; // 0=Right, 1=Down, 2=Left, 3=Up
  paramValue?: number;
  guidanceMode?: GuidanceMode; // legacy single guidance
  guidanceModes?: GuidanceAddon[]; // multi-mode guidance stack
  seekers?: MissileSeeker[]; // multi-mode seeker stack
  eccmModes?: MissileEccm[]; // multi-mode ECCM stack
}

export interface ShipBlueprint {
  id: string;
  name: string;
  role: string;
  summary: string;
  isPreset: boolean;
  nation?: NationId; // defaults to 'free' for legacy custom ships
  shipClass?: 'mothership' | 'heavy' | 'medium' | 'light' | 'custom';
  accent: string;
  blocks: PlacedBlock[];
  aiStyle?: 'brawler' | 'sniper' | 'missile' | 'stealth' | 'balanced';
  canvasCols?: number;
  canvasRows?: number;
  modelScale?: number;
  customBlocks?: CustomBlockDef[];
}

export interface ShipStats {
  valid: boolean;
  errors: string[];
  warnings: string[];
  totalCost: number;
  dryMass: number;
  fuelMass: number;
  wetMass: number;
  totalHp: number;
  comX: number;
  comY: number;
  boundingRadius: number;
  moi: number;
  deltaV: number;
  avgIsp: number;
  forwardThrust: number;
  reverseThrust: number;
  lateralThrust: number;
  forwardAccel: number;
  lateralAccel: number;
  turnTorque: number;
  turnRateDeg: number;
  powerGen: number;
  powerUseIdle: number;
  powerUseCombat: number;
  powerRatio: number;
  heatGenIdle: number;
  heatCap: number;
  coolingOpen: number;
  coolingRetracted: number;
  irIdleOpen: number;
  irIdleClosed: number;
  irFullBurn: number;
  rcs: number;
  jammerPower: number;
  radarRange: number;
  irSensorRange: number;
  radarEmit: number;
  lockBonus: number;
  ecmCharges: number;
  rwrRange: number;
  rwrPrecision: number;
  towedDecoyCount: number;
  weaponCounts: {
    chemical: number;
    direct: number;
    guided: number;
    pd: number;
  };
  connectedCount: number;
  totalBlocks: number;
  disconnectedUids: string[];
  estimatedDps: number;
  crewTotal: number;
  crewReserves: number;
  thermalShield: number;
}

export type TeamId = 'alpha' | 'bravo' | 'charlie' | 'delta';

export type ControlMode = 'ai' | 'command' | 'manual';

export type RangeOrder = 'close' | 'medium' | 'long' | 'kite';
export type ManeuverOrder = 'orbit' | 'evade' | 'eco' | 'rush';
export type StanceOrder = 'free' | 'thermal' | 'stealth';

export interface TacticalOrders {
  range: RangeOrder;
  maneuver: ManeuverOrder;
  stance: StanceOrder;
  waypoint: { x: number; y: number } | null;
  focusTargetId: string | null;
}

export type ArenaType = 'open' | 'asteroid' | 'binary';

export type AppMode = 'hangar' | 'battle' | 'multiplayer' | 'history';

export type BattlePhase = 'setup' | 'running' | 'paused' | 'ended';

export interface RuntimeBlock {
  uid: string;
  blockId: BlockId;
  customBlockId?: string;
  customDef?: CustomBlockDef;
  gx: number;
  gy: number;
  localX: number;
  localY: number;
  rot: number;
  paramValue: number;
  guidanceMode: GuidanceMode;
  guidanceModes: GuidanceAddon[];
  seekers: MissileSeeker[];
  eccmModes: MissileEccm[];
  cost: number;
  hp: number;
  maxHp: number;
  destroyed: boolean;
  cooldown: number;
  ammo: number;
  maxAmmo: number;
  turretAngle: number;
  flash: number;
  recoilOffset: number;
  ecmReady: number;
  firingBeam: number;
}

export interface RwrThreat {
  angle: number; // world angle FROM ship TO emitter/missile
  kind: 'search' | 'lock' | 'launch';
  dist: number;
  sourceId: string;
  hasHoj?: boolean;
  seeker?: MissileSeeker;
}

export interface RwrState {
  status: 'none' | 'search' | 'lock' | 'launch';
  lockCount: number;
  missileWarning: boolean;
  hojWarning: boolean;
  range: number;
  precision: number;
  threats: RwrThreat[];
}

export interface TowedDecoy {
  id: string;
  ownerId: string;
  team: TeamId;
  sourceBlockUid: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  hp: number;
  maxHp: number;
  cableLen: number;
  irStrength: number;
  rcsStrength: number;
  active: boolean;
  cooldown: number;
  maxCooldown: number;
}

export interface BattleShip {
  id: string;
  team: TeamId;
  nation: NationId;
  blueprintId: string;
  name: string;
  role: string;
  accent: string;
  aiStyle: 'brawler' | 'sniper' | 'missile' | 'stealth' | 'balanced';
  modelScale: number;
  stats: ShipStats;
  blocks: RuntimeBlock[];
  // Kinematics
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  omega: number;
  // Resources & Thermodynamics
  fuelMass: number;
  deltaVRemaining: number;
  maxDeltaV: number;
  heat: number;
  maxHeat: number;
  tempK: number;
  radiatorsExtended: boolean;
  radiatorAnim: number;
  activeRadar: boolean;
  overheated: boolean;
  overheatTimer: number;
  // Signatures & Sensor state
  currentIr: number;
  currentEm: number;
  jammingActive: boolean;
  jammerPower: number;
  detectedByEnemy: boolean;
  detectedByRadar: boolean;
  detectedByIr: boolean;
  radarLockStrength: number;
  irLockStrength: number;
  lockStrength: number;
  rwr: RwrState;
  towedDecoyDeployed: boolean;
  // Active throttle visual states
  throttleMain: number;
  throttleRev: number;
  throttleLat: number;
  throttleTurn: number;
  // Combat counters
  alive: boolean;
  coreDestroyed: boolean;
  crewKnockedOut: boolean;
  crew: CrewMember[];
  reserveTimer: number;
  ecmLeft: number;
  ecmCooldown: number;
  // Telemetry stats for summary
  damageDealt: number;
  damageByKind: { chemical: number; direct: number; guided: number };
  damageTaken: number;
  shotsFired: number;
  shotsHit: number;
  missilesLaunched: number;
  missilesIntercepted: number;
  flaresPopped: number;
  decoysLost: number;
  peakTempK: number;
  deltaVSpent: number;
  // Control state
  targetId: string | null;
  orders: TacticalOrders;
  aiMemory: {
    strafeDir: number;
    strafeTimer: number;
    dodgeTimer: number;
    burstTimer: number;
    lastFireTime: number;
    hojSilenceTimer: number;
    decoyAutoTimer: number;
  };
  hitFlash: number;
}

export interface Projectile {
  id: string;
  team: TeamId;
  ownerId: string;
  kind: 'chemical' | 'railgun';
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  damage: number;
  life: number;
  maxLife: number;
  radius: number;
  color: string;
}

export interface Missile {
  id: string;
  team: TeamId;
  ownerId: string;
  targetId: string | null;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  dvRemaining: number;
  accel: number;
  turnRate: number;
  damage: number;
  hp: number;
  life: number;
  maxLife: number;
  seeker: MissileSeeker; // primary seeker for color/fallback
  seekers: MissileSeeker[]; // multi-mode seekers
  eccmModes: MissileEccm[]; // multi-mode ECCM
  guidanceMode: GuidanceMode;
  guidanceModes: GuidanceAddon[];
  lastKnownX: number;
  lastKnownY: number;
  lastKnownVx: number;
  lastKnownVy: number;
  hasLock: boolean;
  seekerActive: boolean;
  gateOffTimer: number; // active "闭眼" countermeasure blind-fly timer
  gateOffCooldown: number;
  sidelobeActive: boolean; // active "追击旁瓣" mode
  spoofedById: string | null;
  datalinkSourceId: string | null;
  trail: Array<{ x: number; y: number }>;
  burning: boolean;
}

export interface BeamEffect {
  id: string;
  team: TeamId;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  width: number;
  life: number;
  maxLife: number;
  isPd: boolean;
}

export interface FlareDecoy {
  id: string;
  team: TeamId;
  kind: 'flare' | 'chaff';
  x: number;
  y: number;
  vx: number;
  vy: number;
  irStrength: number;
  rcsStrength: number;
  life: number;
  maxLife: number;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  kind: 'spark' | 'smoke' | 'debris' | 'ring' | 'plume' | 'text';
  angle?: number;
  omega?: number;
  text?: string;
}

export interface Asteroid {
  x: number;
  y: number;
  radius: number;
  angle: number;
  omega: number;
  vertices: Array<{ a: number; r: number }>;
}

export interface MatchConfig {
  alphaShipIds: string[];
  bravoShipIds: string[];
  charlieShipIds?: string[];
  deltaShipIds?: string[];
  arena: ArenaType;
  controlMode: ControlMode;
}

export interface MatchRecord {
  id: string;
  timestamp: number;
  durationSec: number;
  winner: TeamId | 'draw';
  arena: ArenaType;
  controlMode: ControlMode;
  teamCount: number;
  alphaNames: string[];
  bravoNames: string[];
  alphaSurvivors: number;
  bravoSurvivors: number;
  teamSummaries: Array<{
    team: TeamId;
    names: string[];
    survivors: number;
    total: number;
    fleetCost: number;
    lossCost: number;
  }>;
  ships: Array<{
    name: string;
    team: TeamId;
    nation: NationId;
    blueprintId: string;
    survived: boolean;
    initialCost: number;
    lossCost: number;
    repairCost: number;
    ammoCost: number;
    blocksLost: number;
    blocksTotal: number;
    damageDealt: number;
    damageByKind: { chemical: number; direct: number; guided: number };
    peakTempK: number;
    deltaVSpent: number;
    deltaVRemaining: number;
    missilesIntercepted: number;
    crewAlive: number;
    crewTotal: number;
    crewKnockedOut: boolean;
  }>;
}

export interface OverlayOptions {
  vectors: boolean;
  thermalRings: boolean;
  sensorRings: boolean;
  aimLines: boolean;
  labels: boolean;
  rwrRings: boolean;
}
