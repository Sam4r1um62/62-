import React, { useState } from 'react';
import { Trash2, X } from 'lucide-react';
import { createUid } from '../game/shipMath';
import type {
  BlockCategory,
  CustomBlockDef,
  CustomBlockShape,
  MissileSeeker,
  ThrusterKind,
  WeaponKind,
} from '../game/types';

interface CustomBlockModalProps {
  initial?: CustomBlockDef | null;
  defaultCategory?: BlockCategory;
  onSave: (def: CustomBlockDef) => void;
  onDelete?: (id: string) => void;
  onClose: () => void;
}

const CATEGORY_TABS: Array<{ id: BlockCategory; label: string }> = [
  { id: 'structure', label: '结构' },
  { id: 'armor', label: '装甲' },
  { id: 'weapon', label: '武器' },
  { id: 'thermal', label: '散热' },
  { id: 'propulsion', label: '推进' },
  { id: 'avionics', label: '航电' },
];

const SHAPE_OPTIONS: Array<{ id: CustomBlockShape; label: string }> = [
  { id: 'rect', label: '方框' },
  { id: 'wedge', label: '斜楔' },
  { id: 'hex', label: '六角' },
  { id: 'hollow', label: '镂空' },
];

const COLOR_PRESETS: Array<{ name: string; color: string; accent: string }> = [
  { name: '钛灰', color: '#334155', accent: '#94a3b8' },
  { name: '深海蓝', color: '#1e3a5f', accent: '#38bdf8' },
  { name: '陶瓷白', color: '#475569', accent: '#e2e8f0' },
  { name: '隐身紫', color: '#312e81', accent: '#a78bfa' },
  { name: '散热翡翠', color: '#134e4a', accent: '#34d399' },
  { name: '工程琥珀', color: '#451a03', accent: '#f59e0b' },
  { name: '耐热赤铜', color: '#4c1d24', accent: '#fb7185' },
  { name: '反应青', color: '#164e63', accent: '#22d3ee' },
];

const CATEGORY_DEFAULTS: Record<
  BlockCategory,
  {
    name: string;
    shape: CustomBlockShape;
    color: string;
    accent: string;
    mass: number;
    hp: number;
    heatCap: number;
    cooling: number;
    irIdle: number;
    rcs: number;
  }
> = {
  structure: { name: '自定义结构舱', shape: 'hollow', color: '#1e293b', accent: '#94a3b8', mass: 3.5, hp: 130, heatCap: 16, cooling: 0.6, irIdle: 0.8, rcs: 4 },
  armor: { name: '自定义复合甲', shape: 'wedge', color: '#334155', accent: '#7dd3fc', mass: 6.5, hp: 260, heatCap: 20, cooling: 0.5, irIdle: 0.2, rcs: -2 },
  weapon: { name: '自定义武器塔', shape: 'rect', color: '#2b2520', accent: '#f59e0b', mass: 10, hp: 95, heatCap: 14, cooling: 0.3, irIdle: 2.5, rcs: 9 },
  thermal: { name: '自定义散热翼', shape: 'rect', color: '#134e4a', accent: '#34d399', mass: 4.2, hp: 70, heatCap: 32, cooling: 12, irIdle: 7, rcs: 9 },
  propulsion: { name: '自定义推进器', shape: 'rect', color: '#1e293b', accent: '#38bdf8', mass: 7.5, hp: 95, heatCap: 16, cooling: 0.4, irIdle: 4, rcs: 8 },
  avionics: { name: '自定义航电舱', shape: 'hex', color: '#261e38', accent: '#a78bfa', mass: 4.5, hp: 72, heatCap: 10, cooling: 0.3, irIdle: 2, rcs: 6 },
};

export function CustomBlockModal({
  initial,
  defaultCategory = 'structure',
  onSave,
  onDelete,
  onClose,
}: CustomBlockModalProps) {
  const startCat = initial?.category ?? defaultCategory;
  const baseDef = CATEGORY_DEFAULTS[startCat];

  const [category, setCategory] = useState<BlockCategory>(startCat);
  const [name, setName] = useState(initial?.name ?? baseDef.name);
  const [shape, setShape] = useState<CustomBlockShape>(initial?.shape ?? baseDef.shape);
  const [color, setColor] = useState(initial?.color ?? baseDef.color);
  const [accentColor, setAccentColor] = useState(initial?.accentColor ?? baseDef.accent);

  // Common stats
  const [mass, setMass] = useState(initial?.mass ?? baseDef.mass);
  const [hp, setHp] = useState(initial?.hp ?? baseDef.hp);
  const [heatCap, setHeatCap] = useState(initial?.heatCap ?? baseDef.heatCap);
  const [cooling, setCooling] = useState(initial?.cooling ?? baseDef.cooling);
  const [irIdle, setIrIdle] = useState(initial?.irIdle ?? baseDef.irIdle);
  const [rcs, setRcs] = useState(initial?.radarCrossSection ?? baseDef.rcs);
  const [powerGen, setPowerGen] = useState(
    initial?.powerGen ??
      (startCat === 'weapon' ? -2.5 : startCat === 'propulsion' ? -1 : startCat === 'avionics' ? -3.5 : 0),
  );
  const [heatGen, setHeatGen] = useState(
    initial?.heatGen ?? (startCat === 'avionics' ? 0.8 : startCat === 'weapon' ? 0.4 : 0),
  );

  // Armor / Structure
  const [kineticResist, setKineticResist] = useState(initial?.kineticResist ?? (startCat === 'armor' ? 0.42 : 0.2));
  const [energyResist, setEnergyResist] = useState(initial?.energyResist ?? (startCat === 'armor' ? 0.32 : 0.15));
  const [blastResist, setBlastResist] = useState(initial?.blastResist ?? (startCat === 'armor' ? 0.38 : 0.18));
  const [deflectChance, setDeflectChance] = useState(initial?.deflectChance ?? (startCat === 'armor' ? 0.24 : 0.08));
  const [fuelMass, setFuelMass] = useState(initial?.fuelMass ?? 0);
  const [crewSlots, setCrewSlots] = useState(initial?.crewSlots ?? 0);

  // Weapon
  const [weaponKind, setWeaponKind] = useState<WeaponKind>(initial?.weaponKind ?? 'chemical');
  const [directIsBeam, setDirectIsBeam] = useState(
    initial?.weaponKind === 'direct' ? (initial?.projectileSpeed ?? 0) === 0 : false,
  );
  const [damage, setDamage] = useState(initial?.damage ?? 36);
  const [fireRate, setFireRate] = useState(initial?.fireRate ?? 1.8);
  const [projectileSpeed, setProjectileSpeed] = useState(
    initial?.projectileSpeed && initial.projectileSpeed > 0 ? initial.projectileSpeed : 620,
  );
  const [range, setRange] = useState(initial?.range ?? 780);
  const [spread, setSpread] = useState(initial?.spread ?? 0.035);
  const [recoil, setRecoil] = useState(initial?.recoil ?? 4);
  const [shotHeat, setShotHeat] = useState(initial?.shotHeat ?? 3.5);
  const [shotPower, setShotPower] = useState(initial?.shotPower ?? 5);
  const [ammoCapacity, setAmmoCapacity] = useState(initial?.ammoCapacity ?? 60);
  const [missileSeeker, setMissileSeeker] = useState<MissileSeeker>(initial?.missileSeeker ?? 'arh');
  const [missileDv, setMissileDv] = useState(initial?.missileDv ?? 780);
  const [missileAccel, setMissileAccel] = useState(initial?.missileAccel ?? 300);
  const [missileTurnRate, setMissileTurnRate] = useState(initial?.missileTurnRate ?? 3.4);
  const [missileLife, setMissileLife] = useState(initial?.missileLife ?? 8.2);

  // Thermal
  const [isRadiator, setIsRadiator] = useState(initial?.isRadiator ?? startCat === 'thermal');
  const [isRetractable, setIsRetractable] = useState(initial?.isRetractable ?? true);

  // Propulsion
  const [thrusterKind, setThrusterKind] = useState<ThrusterKind>(initial?.thrusterKind ?? 'ntr');
  const [thrust, setThrust] = useState(initial?.thrust ?? 190);
  const [isp, setIsp] = useState(initial?.isp ?? 900);
  const [plumeHeat, setPlumeHeat] = useState(initial?.plumeHeat ?? 8.5);
  const [plumeIr, setPlumeIr] = useState(initial?.plumeIr ?? 65);
  const [torque, setTorque] = useState(initial?.torque ?? 110);

  // Avionics
  const [radarRange, setRadarRange] = useState(initial?.radarRange ?? 1400);
  const [irSensorRange, setIrSensorRange] = useState(initial?.irSensorRange ?? 1300);
  const [radarEmit, setRadarEmit] = useState(initial?.radarEmit ?? 55);
  const [lockBonus, setLockBonus] = useState(initial?.lockBonus ?? 0.25);
  const [ecmCharges, setEcmCharges] = useState(initial?.ecmCharges ?? 10);
  const [jammerPower, setJammerPower] = useState(initial?.jammerPower ?? 0.35);
  const [gyroTorque, setGyroTorque] = useState(initial?.gyroTorque ?? 240);

  const handleSwitchCategory = (cat: BlockCategory) => {
    setCategory(cat);
    if (!initial) {
      const d = CATEGORY_DEFAULTS[cat];
      setName(d.name);
      setShape(d.shape);
      setColor(d.color);
      setAccentColor(d.accent);
      setMass(d.mass);
      setHp(d.hp);
      setHeatCap(d.heatCap);
      setCooling(d.cooling);
      setIrIdle(d.irIdle);
      setRcs(d.rcs);
      setPowerGen(cat === 'weapon' ? -2.5 : cat === 'propulsion' ? -1 : cat === 'avionics' ? -3.5 : 0);
      setHeatGen(cat === 'avionics' ? 0.8 : cat === 'weapon' ? 0.4 : 0);
      if (cat === 'thermal') setIsRadiator(true);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedName = name.trim().slice(0, 18) || CATEGORY_DEFAULTS[category].name;

    const result: CustomBlockDef = {
      id: initial?.id ?? createUid('cb'),
      name: cleanedName,
      category,
      shape,
      color,
      accentColor,
      mass: clamp(mass, 0.4, 60),
      hp: Math.round(clamp(hp, 20, 2400)),
      heatCap: Math.round(clamp(heatCap, 0, 260)),
      cooling: Number(clamp(cooling, 0, 35).toFixed(1)),
      irIdle: Number(clamp(irIdle, 0, 30).toFixed(1)),
      radarCrossSection: Number(clamp(rcs, -20, 24).toFixed(1)),
      kineticResist: Number(clamp(kineticResist, 0, 0.78).toFixed(2)),
      energyResist: Number(clamp(energyResist, 0, 0.78).toFixed(2)),
      blastResist: Number(clamp(blastResist, 0, 0.78).toFixed(2)),
      deflectChance: Number(clamp(deflectChance, 0, 0.65).toFixed(2)),
      powerGen: Number(clamp(powerGen, -25, 45).toFixed(1)),
      heatGen: Number(clamp(heatGen, 0, 18).toFixed(1)),
    };

    if (category === 'structure') {
      if (fuelMass > 0) result.fuelMass = Math.round(clamp(fuelMass, 0, 60));
      if (crewSlots > 0) result.crewSlots = Math.round(clamp(crewSlots, 0, 6));
    }

    if (category === 'thermal') {
      result.isRadiator = isRadiator;
      result.isRetractable = isRadiator && isRetractable;
    }

    if (category === 'weapon') {
      const isBeam = weaponKind === 'pd' || (weaponKind === 'direct' && directIsBeam);
      result.weaponKind = weaponKind;
      result.damage = Math.round(clamp(damage, 4, 240));
      result.fireRate = Number(clamp(fireRate, 0.15, 7).toFixed(2));
      result.projectileSpeed = isBeam
        ? 0
        : Math.round(
            clamp(
              weaponKind === 'guided' ? Math.min(420, projectileSpeed) : projectileSpeed,
              150,
              1800,
            ),
          );
      result.range = Math.round(clamp(range, 220, 2200));
      result.spread = Number(clamp(spread, 0, 0.25).toFixed(3));
      result.recoil = Number(clamp(recoil, 0, 25).toFixed(1));
      result.shotHeat = Number(clamp(shotHeat, 0, 24).toFixed(1));
      result.shotPower = Number(clamp(shotPower, 0, 28).toFixed(1));
      result.ammoCapacity = isBeam ? 9999 : Math.round(clamp(ammoCapacity, 2, 400));
      result.turretArc = weaponKind === 'pd' || weaponKind === 'guided' ? Math.PI : Math.PI * 0.65;
      if (weaponKind === 'guided') {
        result.missileSeeker = missileSeeker;
        result.missileDv = Math.round(clamp(missileDv, 320, 1400));
        result.missileAccel = Math.round(clamp(missileAccel, 120, 520));
        result.missileTurnRate = Number(clamp(missileTurnRate, 1.5, 6).toFixed(1));
        result.missileLife = Number(clamp(missileLife, 3, 14).toFixed(1));
      }
    }

    if (category === 'propulsion') {
      result.thrusterKind = thrusterKind;
      result.thrust = Math.round(clamp(thrust, 15, 480));
      result.isp = Math.round(clamp(isp, 200, 3800));
      result.plumeHeat = Number(clamp(plumeHeat, 0, 28).toFixed(1));
      result.plumeIr = Math.round(clamp(plumeIr, 0, 220));
      result.torque = Math.round(clamp(torque, 10, 320));
    }

    if (category === 'avionics') {
      if (radarRange > 0) result.radarRange = Math.round(clamp(radarRange, 0, 2400));
      if (irSensorRange > 0) result.irSensorRange = Math.round(clamp(irSensorRange, 0, 2400));
      if (radarEmit > 0) result.radarEmit = Math.round(clamp(radarEmit, 0, 180));
      if (lockBonus > 0) result.lockBonus = Number(clamp(lockBonus, 0, 0.5).toFixed(2));
      if (ecmCharges > 0) {
        result.ecmCharges = Math.round(clamp(ecmCharges, 0, 36));
        result.ecmCooldown = 2.0;
      }
      if (jammerPower > 0) result.jammerPower = Number(clamp(jammerPower, 0, 0.65).toFixed(2));
      if (gyroTorque > 0) result.gyroTorque = Math.round(clamp(gyroTorque, 0, 680));
    }

    onSave(result);
  };

  const previewDef: Partial<CustomBlockDef> = {
    category,
    shape,
    color,
    accentColor,
    weaponKind,
    projectileSpeed: weaponKind === 'direct' && directIsBeam ? 0 : projectileSpeed,
    missileSeeker,
    thrusterKind,
    isRadiator,
    radarRange,
    irSensorRange,
    jammerPower,
    gyroTorque,
    ecmCharges,
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-[#0b0f17] border border-[#243044] rounded-lg shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#1e293b] bg-[#0f1623]">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">
              {initial ? '编辑自定义积木' : '新建全品类自定义积木'}
            </h2>
            <p className="text-[11px] text-slate-400">
              支持结构、装甲、武器、散热、推进、航电全分类定制，可随蓝图保存、分享和联机同步
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            aria-label="关闭"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Category Switcher */}
        <div className="grid grid-cols-6 gap-1 px-4 py-2 border-b border-[#1e293b] bg-[#090d14]">
          {CATEGORY_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => handleSwitchCategory(t.id)}
              className={`py-1.5 text-xs font-medium rounded border transition-colors ${
                category === t.id
                  ? 'bg-sky-500/20 text-sky-200 border-sky-400/70'
                  : 'bg-[#101622] text-slate-400 border-transparent hover:text-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto p-4 space-y-4">
          {/* Top Preview + Appearance */}
          <div className="grid grid-cols-1 sm:grid-cols-[128px_1fr] gap-4">
            <div className="flex flex-col items-center justify-center p-3 rounded border border-[#1e293b] bg-[#07090e]">
              <svg width="80" height="80" viewBox="-22 -22 44 44">
                <rect x="-20" y="-20" width="40" height="40" fill="none" stroke="#1e293b" strokeWidth="0.6" strokeDasharray="2 2" />
                <CustomShapePreview def={previewDef} />
              </svg>
              <span className="mt-1 text-[10px] font-mono-num text-slate-400">
                {CATEGORY_TABS.find((t) => t.id === category)?.label}模块
              </span>
            </div>

            <div className="space-y-2.5">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">积木名称</label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={18}
                  className="w-full px-2.5 py-1.5 text-xs bg-[#111827] border border-[#243044] rounded text-slate-100 focus:outline-none focus:border-sky-400"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">外形</label>
                  <div className="grid grid-cols-4 gap-1">
                    {SHAPE_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setShape(opt.id)}
                        className={`py-1 text-[11px] rounded border transition-colors ${
                          shape === opt.id
                            ? 'bg-sky-500/20 text-sky-200 border-sky-400/70'
                            : 'bg-[#101622] text-slate-400 border-[#1e293b]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">配色</label>
                  <div className="flex flex-wrap items-center gap-1">
                    {COLOR_PRESETS.map((p) => (
                      <button
                        key={p.name}
                        type="button"
                        onClick={() => {
                          setColor(p.color);
                          setAccentColor(p.accent);
                        }}
                        title={p.name}
                        className={`w-5 h-5 rounded border ${
                          color === p.color && accentColor === p.accent
                            ? 'border-white ring-1 ring-sky-400'
                            : 'border-slate-700'
                        }`}
                        style={{
                          background: `linear-gradient(135deg, ${p.color} 55%, ${p.accent} 55%)`,
                        }}
                      />
                    ))}
                    <input
                      type="color"
                      value={color}
                      onChange={(e) => setColor(e.target.value)}
                      className="w-5 h-5 bg-transparent border-0 cursor-pointer"
                      title="主色"
                    />
                    <input
                      type="color"
                      value={accentColor}
                      onChange={(e) => setAccentColor(e.target.value)}
                      className="w-5 h-5 bg-transparent border-0 cursor-pointer"
                      title="强调色"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Core Physical Sliders */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2.5 pt-2 border-t border-[#1e293b]">
            <SliderField label="质量" value={mass} min={0.4} max={40} step={0.2} unit="t" onChange={setMass} />
            <SliderField label="血量" value={hp} min={20} max={1800} step={10} unit="HP" onChange={setHp} />
            <SliderField label="RCS 增减" value={rcs} min={-20} max={20} step={0.5} unit="m²" onChange={setRcs} />
            <SliderField label="发电/耗电" value={powerGen} min={-20} max={40} step={0.5} unit="MW" onChange={setPowerGen} />
            <SliderField label="待机发热" value={heatGen} min={0} max={16} step={0.2} unit="MW" onChange={setHeatGen} />
            <SliderField label="待机红外" value={irIdle} min={0} max={24} step={0.2} unit="IR" onChange={setIrIdle} />
          </div>

          {/* Category-Specific Configuration */}
          {(category === 'structure' || category === 'armor') && (
            <div className="pt-3 border-t border-[#1e293b] space-y-3">
              <div className="text-xs font-medium text-sky-300">
                {category === 'armor' ? '装甲抗性参数' : '结构与附带功能参数'}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-2.5">
                <SliderField label="动能抗性" value={kineticResist} min={0} max={0.75} step={0.05} unit="%" isPct onChange={setKineticResist} />
                <SliderField label="能量抗性" value={energyResist} min={0} max={0.75} step={0.05} unit="%" isPct onChange={setEnergyResist} />
                <SliderField label="爆轰抗性" value={blastResist} min={0} max={0.75} step={0.05} unit="%" isPct onChange={setBlastResist} />
                <SliderField label="跳弹几率" value={deflectChance} min={0} max={0.6} step={0.05} unit="%" isPct onChange={setDeflectChance} />
                <SliderField label="相变热容" value={heatCap} min={0} max={180} step={2} unit="MJ" onChange={setHeatCap} />
                <SliderField label="辅助散热" value={cooling} min={0} max={18} step={0.2} unit="MW" onChange={setCooling} />
                {category === 'structure' && (
                  <>
                    <SliderField label="附带推进剂" value={fuelMass} min={0} max={50} step={2} unit="t" onChange={setFuelMass} />
                    <SliderField label="附带备员舱位" value={crewSlots} min={0} max={6} step={1} unit="人" onChange={setCrewSlots} />
                  </>
                )}
              </div>
            </div>
          )}

          {category === 'weapon' && (
            <div className="pt-3 border-t border-[#1e293b] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-amber-300">武器核心参数</span>
                <div className="flex items-center gap-1">
                  {([
                    ['chemical', '化学能'],
                    ['direct', '直射'],
                    ['guided', '导引导弹'],
                    ['pd', '近防'],
                  ] as const).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setWeaponKind(id)}
                      className={`px-2 py-1 text-[11px] rounded border ${
                        weaponKind === id
                          ? 'bg-amber-500/20 text-amber-200 border-amber-400/70'
                          : 'bg-[#101622] text-slate-400 border-[#1e293b]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {weaponKind === 'direct' && (
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-slate-400">弹种形式：</span>
                  <button
                    type="button"
                    onClick={() => setDirectIsBeam(false)}
                    className={`px-2.5 py-1 rounded border text-[11px] ${
                      !directIsBeam ? 'bg-sky-500/20 text-sky-200 border-sky-400/70' : 'border-[#1e293b] text-slate-400'
                    }`}
                  >
                    轨道动能弹
                  </button>
                  <button
                    type="button"
                    onClick={() => setDirectIsBeam(true)}
                    className={`px-2.5 py-1 rounded border text-[11px] ${
                      directIsBeam ? 'bg-cyan-500/20 text-cyan-200 border-cyan-400/70' : 'border-[#1e293b] text-slate-400'
                    }`}
                  >
                    固体激光束
                  </button>
                </div>
              )}

              {weaponKind === 'guided' && (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-slate-400">基础导引头：</span>
                  {([
                    ['ir', '红外 IR'],
                    ['arh', '主动雷达 ARH'],
                    ['sarh', '半主动雷达 SARH'],
                  ] as const).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setMissileSeeker(id)}
                      className={`px-2.5 py-1 rounded border text-[11px] ${
                        missileSeeker === id
                          ? 'bg-purple-500/20 text-purple-200 border-purple-400/70'
                          : 'border-[#1e293b] text-slate-400'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                  <span className="text-[11px] text-slate-500">
                    （装船后可在右侧同时叠加惯导 / 数据链 / 反辐射）
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-2.5">
                <SliderField label="单发伤害" value={damage} min={6} max={220} step={2} unit="" onChange={setDamage} />
                <SliderField label="射速" value={fireRate} min={0.2} max={6} step={0.1} unit="/s" onChange={setFireRate} />
                <SliderField label="射程" value={range} min={260} max={2000} step={20} unit="m" onChange={setRange} />
                <SliderField label="单发热量" value={shotHeat} min={0.2} max={20} step={0.2} unit="MJ" onChange={setShotHeat} />
                <SliderField label="瞬时功耗" value={shotPower} min={0} max={24} step={0.5} unit="MW" onChange={setShotPower} />
                {!(weaponKind === 'pd' || (weaponKind === 'direct' && directIsBeam)) && (
                  <>
                    <SliderField label="备弹量" value={ammoCapacity} min={4} max={300} step={2} unit="发" onChange={setAmmoCapacity} />
                    <SliderField
                      label={weaponKind === 'guided' ? '初速' : '弹速'}
                      value={projectileSpeed}
                      min={180}
                      max={weaponKind === 'guided' ? 400 : 1600}
                      step={20}
                      unit="m/s"
                      onChange={setProjectileSpeed}
                    />
                    <SliderField label="散布" value={spread} min={0} max={0.18} step={0.005} unit="rad" onChange={setSpread} />
                    <SliderField label="后坐力" value={recoil} min={0} max={20} step={0.5} unit="kN" onChange={setRecoil} />
                  </>
                )}
                {weaponKind === 'guided' && (
                  <>
                    <SliderField label="导弹 Δv" value={missileDv} min={360} max={1300} step={20} unit="m/s" onChange={setMissileDv} />
                    <SliderField label="导弹加速度" value={missileAccel} min={140} max={480} step={10} unit="m/s²" onChange={setMissileAccel} />
                    <SliderField label="导弹转向率" value={missileTurnRate} min={1.6} max={5.6} step={0.1} unit="rad/s" onChange={setMissileTurnRate} />
                    <SliderField label="导弹寿命" value={missileLife} min={3.5} max={13} step={0.5} unit="s" onChange={setMissileLife} />
                  </>
                )}
              </div>
            </div>
          )}

          {category === 'thermal' && (
            <div className="pt-3 border-t border-[#1e293b] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-emerald-300">热控与散热参数</span>
                <div className="flex items-center gap-3 text-xs text-slate-300">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isRadiator}
                      onChange={(e) => setIsRadiator(e.target.checked)}
                    />
                    主动散热翼
                  </label>
                  {isRadiator && (
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isRetractable}
                        onChange={(e) => setIsRetractable(e.target.checked)}
                      />
                      可收起隐身
                    </label>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-2.5">
                <SliderField label="散热功率" value={cooling} min={0} max={32} step={0.5} unit="MW" onChange={setCooling} />
                <SliderField label="相变热容" value={heatCap} min={0} max={240} step={4} unit="MJ" onChange={setHeatCap} />
                <SliderField label="能量抗性" value={energyResist} min={0} max={0.65} step={0.05} unit="%" isPct onChange={setEnergyResist} />
              </div>
            </div>
          )}

          {category === 'propulsion' && (
            <div className="pt-3 border-t border-[#1e293b] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-sky-300">推进器参数</span>
                <div className="flex items-center gap-1">
                  {([
                    ['chem', '化学'],
                    ['ntr', '核热'],
                    ['ion', '离子'],
                    ['rcs', 'RCS'],
                  ] as const).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setThrusterKind(id)}
                      className={`px-2 py-1 text-[11px] rounded border ${
                        thrusterKind === id
                          ? 'bg-sky-500/20 text-sky-200 border-sky-400/70'
                          : 'bg-[#101622] text-slate-400 border-[#1e293b]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-2.5">
                <SliderField label="推力" value={thrust} min={20} max={440} step={5} unit="kN" onChange={setThrust} />
                <SliderField label="比冲 Isp" value={isp} min={240} max={3600} step={20} unit="s" onChange={setIsp} />
                <SliderField label="尾焰发热" value={plumeHeat} min={0} max={25} step={0.5} unit="MW" onChange={setPlumeHeat} />
                <SliderField label="尾焰红外" value={plumeIr} min={0} max={200} step={5} unit="IR" onChange={setPlumeIr} />
                <SliderField label="转向力矩" value={torque} min={10} max={300} step={5} unit="" onChange={setTorque} />
              </div>
            </div>
          )}

          {category === 'avionics' && (
            <div className="pt-3 border-t border-[#1e293b] space-y-3">
              <div className="text-xs font-medium text-purple-300">航电与电子战组合参数（设为 0 即不启用）</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-2.5">
                <SliderField label="主动雷达距离" value={radarRange} min={0} max={2200} step={50} unit="km" onChange={setRadarRange} />
                <SliderField label="红外探测距离" value={irSensorRange} min={0} max={2200} step={50} unit="km" onChange={setIrSensorRange} />
                <SliderField label="电磁辐射特征" value={radarEmit} min={0} max={160} step={5} unit="" onChange={setRadarEmit} />
                <SliderField label="火控锁定加成" value={lockBonus} min={0} max={0.45} step={0.02} unit="%" isPct onChange={setLockBonus} />
                <SliderField label="电子干扰强度" value={jammerPower} min={0} max={0.6} step={0.05} unit="%" isPct onChange={setJammerPower} />
                <SliderField label="诱饵/箔条基数" value={ecmCharges} min={0} max={32} step={2} unit="发" onChange={setEcmCharges} />
                <SliderField label="动量飞轮扭矩" value={gyroTorque} min={0} max={640} step={20} unit="" onChange={setGyroTorque} />
              </div>
            </div>
          )}

          {/* Actions */}
          <div className="flex items-center justify-between gap-3 pt-3 border-t border-[#1e293b]">
            <div>
              {initial && onDelete && (
                <button
                  type="button"
                  onClick={() => onDelete(initial.id)}
                  className="px-3 py-1.5 text-xs rounded border border-rose-500/40 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20 flex items-center gap-1.5 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  删除
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-1.5 text-xs rounded border border-[#243044] bg-[#111827] text-slate-300 hover:text-white transition-colors"
              >
                取消
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 text-xs font-semibold rounded bg-sky-500 text-slate-950 hover:bg-sky-400 transition-colors"
              >
                {initial ? '保存修改' : '添加到当前分类'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

function CustomShapePreview({ def }: { def: Partial<CustomBlockDef> }) {
  const shape = def.shape ?? 'rect';
  const color = def.color ?? '#334155';
  const accent = def.accentColor ?? '#38bdf8';

  return (
    <g>
      {shape === 'wedge' ? (
        <polygon points="-16,-16 15,-6 15,6 -16,16" fill={color} stroke={accent} strokeWidth="1.6" />
      ) : shape === 'hex' ? (
        <polygon points="16,0 8,13.9 -8,13.9 -16,0 -8,-13.9 8,-13.9" fill={color} stroke={accent} strokeWidth="1.6" />
      ) : shape === 'hollow' ? (
        <>
          <rect x="-15" y="-15" width="30" height="30" fill={color} stroke={accent} strokeWidth="1.6" />
          <rect x="-7" y="-7" width="14" height="14" fill="#07090e" stroke={accent} strokeWidth="1.2" />
        </>
      ) : (
        <rect x="-15" y="-15" width="30" height="30" rx="2" fill={color} stroke={accent} strokeWidth="1.6" />
      )}

      {def.category === 'weapon' && def.weaponKind === 'guided' && (
        <>
          <polygon points="-7,-8 10,-5 -7,-2" fill={def.missileSeeker === 'arh' ? '#38bdf8' : def.missileSeeker === 'sarh' ? '#06b6d4' : '#ef4444'} />
          <polygon points="-7,2 10,5 -7,8" fill={def.missileSeeker === 'arh' ? '#7dd3fc' : def.missileSeeker === 'sarh' ? '#67e8f9' : '#f87171'} />
        </>
      )}
      {def.category === 'weapon' && def.weaponKind === 'direct' && (def.projectileSpeed ?? 0) > 0 && (
        <>
          <rect x="-4" y="-4.5" width="18" height="2.8" fill={accent} />
          <rect x="-4" y="1.7" width="18" height="2.8" fill={accent} />
        </>
      )}
      {def.category === 'weapon' && (def.weaponKind === 'pd' || (def.weaponKind === 'direct' && (def.projectileSpeed ?? 0) === 0)) && (
        <>
          <circle cx="0" cy="0" r="6" fill="#07090e" stroke={accent} strokeWidth="1.6" />
          <rect x="2" y="-2" width="11" height="4" fill={accent} />
        </>
      )}
      {def.category === 'weapon' && def.weaponKind === 'chemical' && (
        <>
          <circle cx="-3" cy="0" r="5" fill="#0f172a" stroke={accent} strokeWidth="1.4" />
          <rect x="-1" y="-2.5" width="15" height="5" fill={accent} />
        </>
      )}
      {def.category === 'thermal' && (
        <rect x="-11" y="-7" width="22" height="14" fill={accent} opacity="0.6" />
      )}
      {def.category === 'propulsion' && (
        <polygon points="-7,-5 12,-10 12,10 -7,5" fill={accent} opacity="0.9" />
      )}
      {def.category === 'avionics' && (
        <circle cx="0" cy="0" r="7" fill="none" stroke={accent} strokeWidth="1.8" strokeDasharray="5 3" />
      )}
    </g>
  );
}

function SliderField({
  label,
  value,
  min,
  max,
  step,
  unit,
  isPct = false,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  isPct?: boolean;
  onChange: (val: number) => void;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-slate-300">{label}</span>
        <span className="font-mono-num text-sky-300">
          {isPct ? `${Math.round(value * 100)}%` : `${value.toFixed(step < 1 ? (step < 0.05 ? 3 : 1) : 0)}${unit ? ` ${unit}` : ''}`}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="eng-slider w-full"
      />
    </div>
  );
}

function clamp(v: number, lo: number, hi: number): number {
  return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;
}
