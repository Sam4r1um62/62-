import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Pause,
  Play,
  Plus,
  Radar,
  RotateCcw,
  ShieldAlert,
  Shuffle,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  Wrench,
  X,
} from 'lucide-react';
import { soundEngine } from '../game/audio';
import { BattleSimulation } from '../game/engine';
import {
  FLEET_BUDGET_TEMPLATES,
  NATION_LIST,
  NATIONS,
  TEAM_META,
  TEAM_ORDER,
  formatCost,
} from '../game/factions';
import { BattleRenderer } from '../game/renderer';
import { computeShipStats } from '../game/shipMath';
import type {
  ArenaType,
  BattlePhase,
  BattleShip,
  ControlMode,
  ManeuverOrder,
  MatchRecord,
  NationId,
  OverlayOptions,
  RangeOrder,
  ShipBlueprint,
  StanceOrder,
  TeamId,
} from '../game/types';

interface BattleViewProps {
  allShips: ShipBlueprint[];
  initialAlphaId?: string;
  autoStart?: boolean;
  onAutoStartConsumed?: () => void;
  onRecordMatch: (rec: MatchRecord) => void;
  onEditInHangar: (shipId: string) => void;
}

interface HudShipSnapshot {
  id: string;
  team: TeamId;
  nation: NationId;
  name: string;
  role: string;
  alive: boolean;
  hpPct: number;
  dv: number;
  maxDv: number;
  tempK: number;
  heatPct: number;
  ir: number;
  overheated: boolean;
  radiatorsExtended: boolean;
  activeRadar: boolean;
  ecmLeft: number;
  towedDeployed: boolean;
  towedAlive: number;
  towedTotal: number;
  rwrStatus: 'none' | 'search' | 'lock' | 'launch';
  rwrMissile: boolean;
  rwrHoj: boolean;
  detectedByEnemy: boolean;
  detectedByRadar: boolean;
  detectedByIr: boolean;
  jammingActive: boolean;
  damageDealt: number;
  missilesIntercepted: number;
  crewKnockedOut: boolean;
  crew: Array<{ role: string; label: string; hp: number; alive: boolean }>;
  orders: BattleShip['orders'];
}

const ARENA_LABELS: Array<{ id: ArenaType; label: string; desc: string }> = [
  { id: 'open', label: '开阔深空', desc: '无遮挡标准轨道空域' },
  { id: 'asteroid', label: '小行星残骸带', desc: '岩石提供掩体，导弹可绕射' },
  { id: 'binary', label: '双星热干扰区', desc: '环境升温加快，探测距离下降' },
];

export function BattleView({
  allShips,
  initialAlphaId,
  autoStart,
  onAutoStartConsumed,
  onRecordMatch,
  onEditInHangar,
}: BattleViewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const simRef = useRef<BattleSimulation>(new BattleSimulation());
  const rendererRef = useRef<BattleRenderer>(new BattleRenderer());
  const recordedRef = useRef<boolean>(false);

  const [phase, setPhase] = useState<BattlePhase>('setup');
  const [teamCount, setTeamCount] = useState<2 | 3 | 4>(2);
  const [fleetBudgetId, setFleetBudgetId] = useState<string>('unlimited');
  const [nationFilter, setNationFilter] = useState<NationId | 'all'>('all');

  const [teamFleets, setTeamFleets] = useState<Record<TeamId, string[]>>(() => ({
    alpha: [initialAlphaId ?? allShips[0]?.id ?? ''],
    bravo: [allShips[3]?.id ?? allShips[1]?.id ?? allShips[0]?.id ?? ''],
    charlie: [allShips[6]?.id ?? allShips[2]?.id ?? allShips[0]?.id ?? ''],
    delta: [allShips[9]?.id ?? allShips[0]?.id ?? ''],
  }));

  const [arena, setArena] = useState<ArenaType>('open');
  const [controlMode, setControlMode] = useState<ControlMode>('ai');
  const [cameraMode, setCameraMode] = useState<'auto' | 'manual'>('auto');
  const [zoomReadout, setZoomReadout] = useState<number>(68);
  const [speed, setSpeed] = useState<number>(1);
  const [muted, setMuted] = useState<boolean>(false);
  const [fireGroup, setFireGroup] = useState<'all' | 'chemical' | 'direct' | 'guided'>('all');
  const [overlays, setOverlays] = useState<OverlayOptions>({
    vectors: true,
    thermalRings: true,
    sensorRings: false,
    aimLines: true,
    labels: true,
    rwrRings: true,
  });

  const [hudShips, setHudShips] = useState<HudShipSnapshot[]>([]);
  const [elapsed, setElapsed] = useState<number>(0);
  const [activeShipId, setActiveShipId] = useState<string | null>(null);
  const [matchResult, setMatchResult] = useState<MatchRecord | null>(null);

  const panDragRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0,
  });

  const MAX_PER_SIDE = 12;
  const activeTeams = useMemo(() => TEAM_ORDER.slice(0, teamCount), [teamCount]);

  // Precompute ship costs
  const shipCostMap = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of allShips) {
      m.set(s.id, computeShipStats(s, s.customBlocks).totalCost);
    }
    return m;
  }, [allShips]);

  const filteredShips = useMemo(
    () =>
      nationFilter === 'all'
        ? allShips
        : allShips.filter((s) => (s.nation ?? 'free') === nationFilter),
    [allShips, nationFilter],
  );

  const fleetBudgetTemplate = useMemo(
    () => FLEET_BUDGET_TEMPLATES.find((t) => t.id === fleetBudgetId) ?? FLEET_BUDGET_TEMPLATES[0],
    [fleetBudgetId],
  );

  const getTeamCost = (ids: string[]) =>
    ids.reduce((sum, id) => sum + (shipCostMap.get(id) ?? 0), 0);

  // Sync initialAlphaId when launched from hangar
  useEffect(() => {
    if (initialAlphaId) {
      setTeamFleets((prev) => ({
        ...prev,
        alpha: [initialAlphaId, ...prev.alpha.slice(1)],
      }));
    }
  }, [initialAlphaId]);

  const pickRandomShipId = () => {
    const pool = filteredShips.length > 0 ? filteredShips : allShips;
    return pool[Math.floor(Math.random() * pool.length)]?.id ?? allShips[0].id;
  };

  const applyTeamMode = (count: 2 | 3 | 4, perTeamCount: number) => {
    setTeamCount(count);
    setTeamFleets((prev) => {
      const next = { ...prev };
      for (let tIdx = 0; tIdx < count; tIdx++) {
        const tid = TEAM_ORDER[tIdx];
        next[tid] = Array.from({ length: perTeamCount }, (_, i) =>
          tIdx === 0 && i === 0 && prev.alpha[0] ? prev.alpha[0] : pickRandomShipId(),
        );
      }
      return next;
    });
  };

  const applyTwoWayPreset = (aCount: number, bCount: number) => {
    setTeamCount(2);
    setTeamFleets((prev) => ({
      ...prev,
      alpha: Array.from({ length: aCount }, (_, i) =>
        i === 0 ? prev.alpha[0] ?? pickRandomShipId() : pickRandomShipId(),
      ),
      bravo: Array.from({ length: bCount }, () => pickRandomShipId()),
    }));
  };

  const randomizeMatchup = () => {
    setTeamFleets((prev) => {
      const next = { ...prev };
      for (const tid of activeTeams) {
        next[tid] = prev[tid].map(() => pickRandomShipId());
      }
      return next;
    });
  };

  const startBattle = (overrideFleets?: Partial<Record<TeamId, ShipBlueprint[]>>, overrideCount?: 2 | 3 | 4) => {
    soundEngine.unlock();
    const count = overrideCount ?? teamCount;
    const teams = TEAM_ORDER.slice(0, count);
    const findBp = (id: string) => allShips.find((s) => s.id === id) ?? allShips[0];
    const payload: Partial<Record<TeamId, ShipBlueprint[]>> = {};

    for (const tid of teams) {
      const bps = overrideFleets?.[tid] ?? teamFleets[tid].filter(Boolean).map(findBp);
      if (bps.length > 0) payload[tid] = bps;
    }
    if (Object.keys(payload).length < 2) return;

    simRef.current.setupMultiMatch(payload, arena, controlMode);
    simRef.current.manualInput.fireGroup = fireGroup;
    recordedRef.current = false;
    setMatchResult(null);
    setActiveShipId(simRef.current.activeShipId);
    setPhase('running');

    const maxCount = Math.max(...Object.values(payload).map((f) => f?.length ?? 0));
    rendererRef.current.setCameraMode('auto');
    setCameraMode('auto');
    rendererRef.current.camera = {
      x: 0,
      y: 0,
      zoom:
        count >= 3
          ? maxCount >= 3 ? 0.34 : 0.44
          : maxCount >= 6 ? 0.36 : maxCount >= 3 ? 0.48 : 0.62,
    };
    setZoomReadout(Math.round(rendererRef.current.camera.zoom * 100));
    syncHud();
  };

  useEffect(() => {
    if (autoStart && allShips.length > 0) {
      const findBp = (id: string) => allShips.find((s) => s.id === id) ?? allShips[0];
      const alphaList = initialAlphaId
        ? [findBp(initialAlphaId), ...teamFleets.alpha.slice(1).map(findBp)]
        : teamFleets.alpha.map(findBp);
      startBattle({ alpha: alphaList, bravo: teamFleets.bravo.map(findBp) }, 2);
      onAutoStartConsumed?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart]);

  const syncHud = () => {
    const sim = simRef.current;
    setElapsed(sim.elapsed);
    setActiveShipId(sim.activeShipId);
    setZoomReadout(Math.round(rendererRef.current.camera.zoom * 100));
    setHudShips(
      sim.ships.map((s) => {
        const aliveHp = s.blocks.reduce((sum, b) => sum + (b.destroyed ? 0 : b.hp), 0);
        const maxHp = Math.max(1, s.blocks.reduce((sum, b) => sum + b.maxHp, 0));
        const decoys = sim.towedDecoys.filter((d) => d.ownerId === s.id);
        return {
          id: s.id,
          team: s.team,
          nation: s.nation,
          name: s.name,
          role: s.role,
          alive: s.alive,
          hpPct: Math.round((aliveHp / maxHp) * 100),
          dv: Math.round(s.deltaVRemaining),
          maxDv: Math.round(s.maxDeltaV),
          tempK: Math.round(s.tempK),
          heatPct: Math.min(100, Math.round((s.heat / Math.max(1, s.maxHeat)) * 100)),
          ir: Math.round(s.currentIr),
          overheated: s.overheated,
          radiatorsExtended: s.radiatorsExtended,
          activeRadar: s.activeRadar,
          ecmLeft: s.ecmLeft,
          towedDeployed: s.towedDecoyDeployed,
          towedAlive: decoys.filter((d) => d.active).length,
          towedTotal: decoys.length,
          rwrStatus: s.rwr.status,
          rwrMissile: s.rwr.missileWarning,
          rwrHoj: s.rwr.hojWarning,
          detectedByEnemy: s.detectedByEnemy,
          detectedByRadar: s.detectedByRadar,
          detectedByIr: s.detectedByIr,
          jammingActive: s.jammingActive,
          damageDealt: Math.round(s.damageDealt),
          missilesIntercepted: s.missilesIntercepted,
          crewKnockedOut: s.crewKnockedOut,
          crew: s.crew.map((c) => ({
            role: c.role,
            label: c.label,
            hp: Math.round(c.hp),
            alive: c.alive,
          })),
          orders: { ...s.orders },
        };
      }),
    );
  };

  useEffect(() => {
    simRef.current.controlMode = controlMode;
  }, [controlMode]);

  useEffect(() => {
    simRef.current.manualInput.fireGroup = fireGroup;
  }, [fireGroup]);

  useEffect(() => {
    soundEngine.enabled = !muted;
  }, [muted]);

  const switchCameraMode = (mode: 'auto' | 'manual') => {
    rendererRef.current.setCameraMode(mode);
    setCameraMode(mode);
  };

  // Keyboard bindings
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      const key = e.key.toLowerCase();
      const inp = simRef.current.manualInput;

      if (key === ' ') {
        if (phase === 'running') {
          e.preventDefault();
          setPhase('paused');
        } else if (phase === 'paused') {
          e.preventDefault();
          setPhase('running');
        }
        return;
      }

      if (phase !== 'running' && phase !== 'paused') return;

      if (key === 'w') inp.forward = true;
      if (key === 's') inp.backward = true;
      if (key === 'a') inp.left = true;
      if (key === 'd') inp.right = true;
      if (key === 'q') inp.rotLeft = true;
      if (key === 'e') inp.rotRight = true;
      if (key === 'x') inp.brake = true;
      if (key === 'r') simRef.current.toggleRadiators();
      if (key === 't') simRef.current.toggleRadar();
      if (key === 'g') {
        simRef.current.toggleTowedDecoy();
        syncHud();
      }
      if (key === 'f') {
        const active = simRef.current.getActiveShip();
        if (active) simRef.current.popFlares(active, 2);
      }
      if (key === '1') setFireGroup('all');
      if (key === '2') setFireGroup('chemical');
      if (key === '3') setFireGroup('direct');
      if (key === '4') setFireGroup('guided');

      // Arrow keys pan in manual camera mode
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        switchCameraMode('manual');
        const step = 70;
        rendererRef.current.panByScreen(
          e.key === 'ArrowLeft' ? step : e.key === 'ArrowRight' ? -step : 0,
          e.key === 'ArrowUp' ? step : e.key === 'ArrowDown' ? -step : 0,
        );
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const inp = simRef.current.manualInput;
      if (key === 'w') inp.forward = false;
      if (key === 's') inp.backward = false;
      if (key === 'a') inp.left = false;
      if (key === 'd') inp.right = false;
      if (key === 'q') inp.rotLeft = false;
      if (key === 'e') inp.rotRight = false;
      if (key === 'x') inp.brake = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  // Main animation loop
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let hudTimer = 0;

    if (phase === 'setup' && simRef.current.ships.length === 0 && allShips.length >= 2) {
      simRef.current.setupMultiMatch(
        { alpha: [allShips[0]], bravo: [allShips[3] ?? allShips[1]] },
        arena,
        'ai',
      );
    }

    const tick = (now: number) => {
      const rawDt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const canvas = canvasRef.current;
      if (canvas) {
        const rect = canvas.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        const targetW = Math.floor(rect.width * dpr);
        const targetH = Math.floor(rect.height * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

          if (phase === 'running') {
            const subSteps = speed >= 2 ? Math.ceil(speed) : 1;
            const stepDt = (rawDt * speed) / subSteps;
            for (let i = 0; i < subSteps; i++) {
              simRef.current.step(Math.min(0.03, stepDt));
            }
            if (simRef.current.ended && !recordedRef.current) {
              recordedRef.current = true;
              const rec = simRef.current.buildMatchRecord();
              setMatchResult(rec);
              onRecordMatch(rec);
              setPhase('ended');
              syncHud();
            }
          }

          rendererRef.current.updateCamera(simRef.current, rect.width, rect.height, rawDt);
          rendererRef.current.render(ctx, simRef.current, rect.width, rect.height, overlays);
        }
      }

      hudTimer += rawDt;
      if (hudTimer >= 0.1 && (phase === 'running' || phase === 'paused')) {
        hudTimer = 0;
        syncHud();
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, speed, overlays]);

  const handleCanvasWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    if (phase === 'setup') return;
    switchCameraMode('manual');
    const factor = e.deltaY < 0 ? 1.14 : 0.88;
    rendererRef.current.adjustZoom(factor);
    setZoomReadout(Math.round(rendererRef.current.camera.zoom * 100));
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (panDragRef.current.active) {
      const dx = e.clientX - panDragRef.current.lastX;
      const dy = e.clientY - panDragRef.current.lastY;
      panDragRef.current.lastX = e.clientX;
      panDragRef.current.lastY = e.clientY;
      rendererRef.current.panByScreen(dx, dy);
      return;
    }
    const rect = canvas.getBoundingClientRect();
    const world = rendererRef.current.screenToWorld(
      e.clientX - rect.left,
      e.clientY - rect.top,
      rect.width,
      rect.height,
    );
    simRef.current.manualInput.aimWorldX = world.x;
    simRef.current.manualInput.aimWorldY = world.y;
  };

  const handleCanvasMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    soundEngine.unlock();
    const canvas = canvasRef.current;
    if (!canvas || phase === 'setup') return;

    // Middle-click, right-click, or AI/manual-camera drag pans viewport
    if (e.button === 1 || e.button === 2 || (controlMode === 'ai' && e.button === 0)) {
      switchCameraMode('manual');
      panDragRef.current = { active: true, lastX: e.clientX, lastY: e.clientY };
      return;
    }

    if (phase !== 'running') return;
    const rect = canvas.getBoundingClientRect();
    const world = rendererRef.current.screenToWorld(
      e.clientX - rect.left,
      e.clientY - rect.top,
      rect.width,
      rect.height,
    );

    if (controlMode === 'manual') {
      simRef.current.manualInput.firePrimary = true;
    } else if (controlMode === 'command') {
      const active = simRef.current.getActiveShip();
      if (!active) return;
      const clickedEnemy = simRef.current.ships.find(
        (s) => s.team !== active.team && s.alive && Math.hypot(s.x - world.x, s.y - world.y) < 75,
      );
      if (clickedEnemy) {
        simRef.current.setOrders(active.id, { focusTargetId: clickedEnemy.id });
      } else {
        simRef.current.setOrders(active.id, { waypoint: { x: world.x, y: world.y } });
      }
      syncHud();
    }
  };

  const handleCanvasMouseUp = () => {
    panDragRef.current.active = false;
    simRef.current.manualInput.firePrimary = false;
  };

  const handleFitAll = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    switchCameraMode('manual');
    rendererRef.current.fitAll(simRef.current, rect.width, rect.height);
    setZoomReadout(Math.round(rendererRef.current.camera.zoom * 100));
  };

  const handleFocusActive = () => {
    const active = simRef.current.getActiveShip();
    if (!active) return;
    switchCameraMode('manual');
    rendererRef.current.focusShip(active);
    setZoomReadout(Math.round(rendererRef.current.camera.zoom * 100));
  };

  const activeHudShip =
    hudShips.find((s) => s.id === activeShipId) ?? hudShips.find((s) => s.alive);
  const leftTeams = activeTeams.filter((_, i) => i % 2 === 0);
  const rightTeams = activeTeams.filter((_, i) => i % 2 === 1);

  const updateActiveOrder = (patch: Partial<BattleShip['orders']>) => {
    if (!activeHudShip) return;
    simRef.current.setOrders(activeHudShip.id, patch);
    syncHud();
  };

  return (
    <div className="flex-1 min-h-0 relative bg-[#07090e] overflow-hidden select-none">
      {/* Main Full-Viewport Combat Canvas */}
      <canvas
        ref={canvasRef}
        onContextMenu={(e) => e.preventDefault()}
        onWheel={handleCanvasWheel}
        onMouseMove={handleCanvasMouseMove}
        onMouseDown={handleCanvasMouseDown}
        onMouseUp={handleCanvasMouseUp}
        onMouseLeave={handleCanvasMouseUp}
        className={`w-full h-full block ${
          controlMode === 'manual'
            ? 'cursor-crosshair'
            : controlMode === 'command'
              ? 'cursor-pointer'
              : cameraMode === 'manual'
                ? 'cursor-grab active:cursor-grabbing'
                : 'cursor-default'
        }`}
      />

      {/* === SETUP OVERLAY === */}
      {phase === 'setup' && (
        <div className="absolute inset-0 flex items-center justify-center p-4 bg-[#07090e]/70 backdrop-blur-[2px]">
          <div className="w-full max-w-[1060px] max-h-[90vh] flex flex-col bg-[#0d131d]/95 border border-[#243044] p-5 overflow-hidden">
            <div className="flex flex-wrap items-start justify-between gap-3 mb-3.5 shrink-0">
              <div>
                <h2 className="font-display text-xl font-bold text-slate-100 tracking-wide">
                  电子斗蛐蛐 · 多方混战配置
                </h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  支持 2/3/4 方自由混战、预算上限、七国母舰与护卫编组；战后自动结算损伤与造价损失。
                </p>
              </div>
              <button
                onClick={randomizeMatchup}
                className="px-3 py-1.5 text-xs font-medium rounded border border-[#243044] bg-[#111827] text-slate-200 hover:border-sky-400 flex items-center gap-1.5 whitespace-nowrap"
              >
                <Shuffle className="w-3.5 h-3.5" />
                随机换舰
              </button>
            </div>

            {/* Templates, Budget, Nation Filter & Arena */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 mb-3.5 pb-3.5 border-b border-[#1e293b] shrink-0">
              <div>
                <div className="text-[11px] text-slate-400 mb-1.5">对阵规模（支持多方混战）</div>
                <div className="flex flex-wrap gap-1">
                  {([
                    { label: '1v1', fn: () => applyTwoWayPreset(1, 1) },
                    { label: '3v3', fn: () => applyTwoWayPreset(3, 3) },
                    { label: '1v1v1', fn: () => applyTeamMode(3, 1) },
                    { label: '2v2v2', fn: () => applyTeamMode(3, 2) },
                    { label: '1v1v1v1', fn: () => applyTeamMode(4, 1) },
                    { label: '2v2v2v2', fn: () => applyTeamMode(4, 2) },
                  ]).map((t) => (
                    <button
                      key={t.label}
                      onClick={t.fn}
                      className="px-2 py-1 text-[11px] font-mono-num font-medium rounded border border-[#1e293b] bg-[#101622] text-slate-300 hover:border-sky-400 hover:text-sky-200"
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <div className="text-[11px] text-slate-400 mb-1.5">单队预算上限</div>
                  <select
                    value={fleetBudgetId}
                    onChange={(e) => setFleetBudgetId(e.target.value)}
                    className="w-full px-2 py-1.5 text-xs bg-[#101622] border border-[#243044] rounded text-slate-100"
                  >
                    {FLEET_BUDGET_TEMPLATES.map((t) => (
                      <option key={t.id} value={t.id}>{t.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400 mb-1.5">列表国家筛选</div>
                  <select
                    value={nationFilter}
                    onChange={(e) => setNationFilter(e.target.value as NationId | 'all')}
                    className="w-full px-2 py-1.5 text-xs bg-[#101622] border border-[#243044] rounded text-slate-100"
                  >
                    <option value="all">全部国家</option>
                    {NATION_LIST.map((nm) => (
                      <option key={nm.id} value={nm.id}>{nm.name} ({nm.seriesName})</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <div className="text-[11px] text-slate-400 mb-1.5">交战空域</div>
                <div className="flex gap-1">
                  {ARENA_LABELS.map((a) => (
                    <button
                      key={a.id}
                      onClick={() => setArena(a.id)}
                      title={a.desc}
                      className={`flex-1 py-1.5 px-2 text-[11px] font-medium rounded border transition-colors whitespace-nowrap ${
                        arena === a.id
                          ? 'bg-amber-500/20 text-amber-200 border-amber-400/70'
                          : 'bg-[#101622] text-slate-400 border-[#1e293b] hover:text-slate-200'
                      }`}
                    >
                      {a.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Dynamic 2 / 3 / 4 Team Pickers */}
            <div
              className={`flex-1 min-h-0 overflow-y-auto pr-1 grid gap-3 mb-3.5 items-start ${
                teamCount === 2
                  ? 'grid-cols-1 md:grid-cols-2'
                  : teamCount === 3
                    ? 'grid-cols-1 md:grid-cols-3'
                    : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-4'
              }`}
            >
              {activeTeams.map((tid) => {
                const tm = TEAM_META[tid];
                const ids = teamFleets[tid];
                const cost = getTeamCost(ids);
                const over = fleetBudgetTemplate.limit > 0 && cost > fleetBudgetTemplate.limit;
                return (
                  <div
                    key={tid}
                    className={`p-3 rounded border bg-[#0a0f18] space-y-1.5 ${tm.borderClass}`}
                  >
                    <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#1e293b]">
                      <div>
                        <div className={`text-xs font-semibold ${tm.textClass}`}>
                          {tm.label} ({ids.length}/{MAX_PER_SIDE})
                        </div>
                        <div className={`text-[10px] font-mono-num ${over ? 'text-rose-400 font-semibold' : 'text-amber-300/85'}`}>
                          {formatCost(cost)}
                          {fleetBudgetTemplate.limit > 0 ? ` / ${fleetBudgetTemplate.limit}` : ''}
                        </div>
                      </div>
                      <button
                        onClick={() =>
                          ids.length < MAX_PER_SIDE &&
                          setTeamFleets((prev) => ({
                            ...prev,
                            [tid]: [...prev[tid], prev[tid][prev[tid].length - 1] ?? pickRandomShipId()],
                          }))
                        }
                        disabled={ids.length >= MAX_PER_SIDE}
                        className={`px-2 py-0.5 text-[11px] rounded border ${tm.borderClass} ${tm.bgSoft} ${tm.textClass} disabled:opacity-35 flex items-center gap-0.5`}
                      >
                        <Plus className="w-3 h-3" />
                        加船
                      </button>
                    </div>

                    {ids.map((shipId, idx) => {
                      const opts = allShips.some((s) => s.id === shipId)
                        ? (filteredShips.some((s) => s.id === shipId)
                            ? filteredShips
                            : [allShips.find((s) => s.id === shipId)!, ...filteredShips])
                        : allShips;
                      return (
                        <div key={idx} className="flex items-center gap-1">
                          <select
                            value={shipId}
                            onChange={(e) =>
                              setTeamFleets((prev) => {
                                const nextArr = [...prev[tid]];
                                nextArr[idx] = e.target.value;
                                return { ...prev, [tid]: nextArr };
                              })
                            }
                            className="flex-1 min-w-0 px-2 py-1 text-[11px] bg-[#101622] border border-[#243044] rounded text-slate-100 focus:outline-none focus:border-sky-400"
                          >
                            {opts.map((s) => (
                              <option key={s.id} value={s.id}>
                                [{NATIONS[s.nation ?? 'free'].shortName}] {s.name} ({shipCostMap.get(s.id) ?? 0})
                              </option>
                            ))}
                          </select>
                          <button
                            onClick={() => onEditInHangar(shipId)}
                            title="去机库改装"
                            className="p-1 bg-[#101622] border border-[#243044] hover:border-sky-400 rounded text-slate-400 hover:text-sky-200 shrink-0"
                          >
                            <Wrench className="w-3 h-3" />
                          </button>
                          <button
                            onClick={() =>
                              ids.length > 1 &&
                              setTeamFleets((prev) => ({
                                ...prev,
                                [tid]: prev[tid].filter((_, i) => i !== idx),
                              }))
                            }
                            disabled={ids.length <= 1}
                            className="p-1 bg-[#101622] border border-[#243044] hover:border-rose-400 rounded text-slate-500 hover:text-rose-300 disabled:opacity-25 shrink-0"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>

            {/* Control Mode + Start */}
            <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-[#1e293b]">
              <div className="flex items-center gap-1.5">
                <span className="text-xs text-slate-400 mr-1">操控：</span>
                {(
                  [
                    ['ai', 'AI 混战'],
                    ['command', '大致指令'],
                    ['manual', '手动驾驶'],
                  ] as const
                ).map(([m, label]) => (
                  <button
                    key={m}
                    onClick={() => setControlMode(m)}
                    className={`px-3 py-1.5 text-xs font-medium rounded border transition-colors whitespace-nowrap ${
                      controlMode === m
                        ? 'bg-sky-500/20 text-sky-200 border-sky-400/70'
                        : 'bg-[#101622] text-slate-400 border-[#1e293b] hover:text-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <button
                onClick={() => startBattle()}
                className="px-6 py-2 text-sm font-semibold rounded bg-sky-500 text-slate-950 hover:bg-sky-400 flex items-center gap-2 whitespace-nowrap"
              >
                <Play className="w-4 h-4 fill-current" />
                开始交战 ({teamCount}方)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* === LIVE BATTLE HUD === */}
      {phase !== 'setup' && (
        <>
          {/* Top-center compact control ribbon */}
          <div className="absolute top-3 left-1/2 -translate-x-1/2 flex flex-wrap items-center justify-center gap-1.5 px-3 py-1.5 bg-[#0b0f17]/90 border border-[#243044] backdrop-blur-sm z-20 max-w-[96vw]">
            <span className="font-mono-num text-xs font-semibold text-slate-200 pr-2 border-r border-[#243044]">
              T+{elapsed.toFixed(1)}s
            </span>
            <button
              onClick={() => setPhase(phase === 'running' ? 'paused' : 'running')}
              className="px-2 py-1 text-xs text-slate-200 hover:bg-slate-800 rounded flex items-center gap-1 whitespace-nowrap"
            >
              {phase === 'running' ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {phase === 'running' ? '暂停' : '继续'}
            </button>
            <div className="flex items-center border-l border-r border-[#243044] px-1 gap-0.5">
              {[0.5, 1, 2, 4].map((sp) => (
                <button
                  key={sp}
                  onClick={() => setSpeed(sp)}
                  className={`px-1.5 py-0.5 text-[11px] font-mono-num rounded ${
                    speed === sp ? 'bg-sky-500/25 text-sky-300' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {sp}×
                </button>
              ))}
            </div>
            <div className="flex items-center gap-0.5 pr-1.5 border-r border-[#243044]">
              {([
                ['ai', 'AI'],
                ['command', '指令'],
                ['manual', '手动'],
              ] as const).map(([m, label]) => (
                <button
                  key={m}
                  onClick={() => setControlMode(m)}
                  className={`px-2 py-0.5 text-xs rounded whitespace-nowrap ${
                    controlMode === m ? 'bg-sky-500 text-slate-950 font-semibold' : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {/* Camera controls */}
            <div className="flex items-center gap-1 pr-1.5 border-r border-[#243044]">
              <button
                onClick={() => switchCameraMode(cameraMode === 'auto' ? 'manual' : 'auto')}
                className={`px-1.5 py-0.5 text-[11px] rounded flex items-center gap-1 whitespace-nowrap ${
                  cameraMode === 'manual' ? 'bg-amber-500/25 text-amber-200' : 'bg-slate-800 text-slate-300'
                }`}
                title="切换自动跟随与手动缩放/拖拽镜头"
              >
                <Camera className="w-3 h-3" />
                {cameraMode === 'auto' ? '自动镜' : '手动镜'}
              </button>
              <button
                onClick={() => {
                  switchCameraMode('manual');
                  rendererRef.current.adjustZoom(0.84);
                  setZoomReadout(Math.round(rendererRef.current.camera.zoom * 100));
                }}
                className="px-1.5 py-0.5 text-[11px] rounded bg-[#101622] text-slate-300 hover:text-white"
              >
                −
              </button>
              <span className="font-mono-num text-[10px] text-slate-400 w-8 text-center">
                {zoomReadout}%
              </span>
              <button
                onClick={() => {
                  switchCameraMode('manual');
                  rendererRef.current.adjustZoom(1.19);
                  setZoomReadout(Math.round(rendererRef.current.camera.zoom * 100));
                }}
                className="px-1.5 py-0.5 text-[11px] rounded bg-[#101622] text-slate-300 hover:text-white"
              >
                +
              </button>
              <button
                onClick={handleFitAll}
                className="px-1.5 py-0.5 text-[10px] rounded bg-[#101622] text-slate-300 hover:text-white"
              >
                全局
              </button>
              <button
                onClick={handleFocusActive}
                className="px-1.5 py-0.5 text-[10px] rounded bg-[#101622] text-slate-300 hover:text-white"
              >
                聚焦
              </button>
            </div>
            {/* Overlays */}
            <div className="hidden lg:flex items-center gap-1 pr-1.5 border-r border-[#243044]">
              {([
                ['vectors', '矢量'],
                ['thermalRings', '热圈'],
                ['sensorRings', '探测'],
                ['rwrRings', 'RWR'],
                ['aimLines', '瞄线'],
              ] as const).map(([k, label]) => (
                <button
                  key={k}
                  onClick={() => setOverlays((o) => ({ ...o, [k]: !o[k] }))}
                  className={`px-1.5 py-0.5 text-[11px] rounded whitespace-nowrap ${
                    overlays[k] ? 'bg-slate-700 text-slate-100' : 'text-slate-500 hover:text-slate-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <button onClick={() => setMuted((m) => !m)} className="p-1 text-slate-400 hover:text-slate-100 rounded">
              {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>
            <button onClick={() => startBattle()} title="重开" className="p-1 text-slate-400 hover:text-slate-100 rounded">
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <button onClick={() => setPhase('setup')} className="px-2 py-0.5 text-xs text-slate-300 hover:text-white hover:bg-slate-800 rounded">
              配队
            </button>
          </div>

          {/* Left Telemetry Stack (Alpha / Charlie) */}
          <div className="absolute top-14 left-3 w-[202px] max-h-[calc(100vh-140px)] flex flex-col gap-2 z-10 overflow-y-auto pr-1 hidden sm:flex">
            {leftTeams.map((tid) => {
              const list = hudShips.filter((s) => s.team === tid);
              if (list.length === 0) return null;
              const tm = TEAM_META[tid];
              return (
                <div key={tid} className="space-y-1">
                  <div className={`text-[11px] font-mono-num ${tm.textClass} px-1 flex items-center justify-between`}>
                    <span>{tm.label}</span>
                    <span>{list.filter((s) => s.alive).length}/{list.length}</span>
                  </div>
                  {list.map((s) => (
                    <ShipHudCard
                      key={s.id}
                      ship={s}
                      compact={hudShips.length >= 6}
                      selected={s.id === activeShipId}
                      onSelect={() => {
                        simRef.current.activeShipId = s.id;
                        setActiveShipId(s.id);
                      }}
                    />
                  ))}
                </div>
              );
            })}
          </div>

          {/* Right Telemetry Stack (Bravo / Delta) */}
          <div className="absolute top-14 right-3 w-[202px] max-h-[calc(100vh-140px)] flex flex-col gap-2 z-10 overflow-y-auto pr-1 hidden sm:flex">
            {rightTeams.map((tid) => {
              const list = hudShips.filter((s) => s.team === tid);
              if (list.length === 0) return null;
              const tm = TEAM_META[tid];
              return (
                <div key={tid} className="space-y-1">
                  <div className={`text-[11px] font-mono-num ${tm.textClass} px-1 flex items-center justify-between`}>
                    <span>{tm.label}</span>
                    <span>{list.filter((s) => s.alive).length}/{list.length}</span>
                  </div>
                  {list.map((s) => (
                    <ShipHudCard
                      key={s.id}
                      ship={s}
                      compact={hudShips.length >= 6}
                      selected={s.id === activeShipId}
                      onSelect={() => {
                        simRef.current.activeShipId = s.id;
                        setActiveShipId(s.id);
                      }}
                    />
                  ))}
                </div>
              );
            })}
          </div>

          {/* Bottom Control Dock */}
          {phase !== 'ended' && activeHudShip && (
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 max-w-[96vw] z-20">
              {controlMode === 'command' && (
                <div className="flex flex-wrap items-center justify-center gap-2 px-3 py-2 bg-[#0b0f17]/92 border border-[#243044] backdrop-blur-sm">
                  <OrderGroup
                    label="距离"
                    value={activeHudShip.orders.range}
                    options={[['close', '贴脸'], ['medium', '中距'], ['long', '远程'], ['kite', '风筝']]}
                    onChange={(v) => updateActiveOrder({ range: v as RangeOrder })}
                  />
                  <OrderGroup
                    label="机动"
                    value={activeHudShip.orders.maneuver}
                    options={[['orbit', '绕行'], ['evade', '规避'], ['eco', '省Δv'], ['rush', '追击']]}
                    onChange={(v) => updateActiveOrder({ maneuver: v as ManeuverOrder })}
                  />
                  <OrderGroup
                    label="姿态"
                    value={activeHudShip.orders.stance}
                    options={[['free', '全火'], ['thermal', '控温'], ['stealth', '隐身']]}
                    onChange={(v) => updateActiveOrder({ stance: v as StanceOrder })}
                  />
                  <div className="flex items-center gap-1 pl-2 border-l border-[#243044]">
                    <button
                      onClick={() => { simRef.current.toggleRadiators(activeHudShip.id); syncHud(); }}
                      className={`px-2 py-1 text-[11px] rounded border whitespace-nowrap ${
                        activeHudShip.radiatorsExtended ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/60' : 'bg-[#101622] text-slate-400 border-[#243044]'
                      }`}
                    >
                      散热:{activeHudShip.radiatorsExtended ? '开' : '收'}
                    </button>
                    {activeHudShip.towedTotal > 0 && (
                      <button
                        onClick={() => { simRef.current.toggleTowedDecoy(activeHudShip.id); syncHud(); }}
                        className={`px-2 py-1 text-[11px] rounded border whitespace-nowrap ${
                          activeHudShip.towedDeployed ? 'bg-purple-500/25 text-purple-200 border-purple-400/70' : 'bg-[#101622] text-slate-400 border-[#243044]'
                        }`}
                      >
                        拖诱(G):{activeHudShip.towedAlive}/{activeHudShip.towedTotal}
                      </button>
                    )}
                    <button
                      onClick={() => {
                        const s = simRef.current.ships.find((x) => x.id === activeHudShip.id);
                        if (s) simRef.current.popFlares(s, 2);
                        syncHud();
                      }}
                      disabled={activeHudShip.ecmLeft <= 0}
                      className="px-2 py-1 text-[11px] rounded border bg-amber-500/15 text-amber-200 border-amber-400/50 disabled:opacity-40 whitespace-nowrap"
                    >
                      箔诱({activeHudShip.ecmLeft})
                    </button>
                  </div>
                </div>
              )}

              {controlMode === 'manual' && (
                <div className="flex flex-wrap items-center justify-center gap-2 px-3 py-2 bg-[#0b0f17]/92 border border-[#243044] backdrop-blur-sm text-xs">
                  <div className="flex items-center gap-1">
                    {([['all', '全(1)'], ['chemical', '化(2)'], ['direct', '直(3)'], ['guided', '导(4)']] as const).map(([g, label]) => (
                      <button
                        key={g}
                        onClick={() => setFireGroup(g)}
                        className={`px-2 py-1 text-[11px] rounded border ${
                          fireGroup === g ? 'bg-sky-500/25 text-sky-200 border-sky-400/70' : 'bg-[#101622] text-slate-400 border-[#243044]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-1 pl-2 border-l border-[#243044]">
                    <button onClick={() => { simRef.current.toggleRadiators(activeHudShip.id); syncHud(); }} className="px-2 py-1 text-[11px] rounded border border-[#243044] text-slate-200 flex items-center gap-1">
                      <SlidersHorizontal className="w-3 h-3" />散热(R)
                    </button>
                    <button onClick={() => { simRef.current.toggleRadar(activeHudShip.id); syncHud(); }} className="px-2 py-1 text-[11px] rounded border border-[#243044] text-slate-200 flex items-center gap-1">
                      <Radar className="w-3 h-3" />雷达(T)
                    </button>
                    <button onClick={() => { simRef.current.toggleTowedDecoy(activeHudShip.id); syncHud(); }} className={`px-2 py-1 text-[11px] rounded border flex items-center gap-1 ${activeHudShip.towedDeployed ? 'border-purple-400 text-purple-200 bg-purple-500/20' : 'border-[#243044] text-slate-300'}`}>
                      拖诱(G)
                    </button>
                    <button onClick={() => { const s = simRef.current.ships.find((x) => x.id === activeHudShip.id); if (s) simRef.current.popFlares(s, 2); syncHud(); }} className="px-2 py-1 text-[11px] rounded border bg-amber-500/15 text-amber-200 border-amber-400/50 flex items-center gap-1">
                      <ShieldAlert className="w-3 h-3" />箔诱(F)
                    </button>
                  </div>
                </div>
              )}

              {controlMode === 'ai' && (
                <div className="px-3.5 py-1.5 bg-[#0b0f17]/88 border border-[#1e293b] text-[11px] text-slate-400 whitespace-nowrap">
                  滚轮缩放 · 拖动平移 · 方向键移镜 · 切换「指令/手动」可接管选定舰船 · 按 G 放拖曳诱饵
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* === VICTORY / COST LOSS REPORT MODAL === */}
      {phase === 'ended' && matchResult && (
        <div className="absolute inset-0 flex items-center justify-center p-4 bg-[#07090e]/75 backdrop-blur-[2px] z-30">
          <div className="w-full max-w-[920px] max-h-[86vh] flex flex-col bg-[#0d131d] border border-[#243044] p-5 overflow-hidden">
            <div className="flex flex-wrap items-baseline justify-between gap-4 mb-3.5 pb-3 border-b border-[#1e293b]">
              <div>
                <h2
                  className={`font-display text-2xl font-bold ${
                    matchResult.winner && matchResult.winner !== 'draw'
                      ? TEAM_META[matchResult.winner].textClass
                      : 'text-slate-200'
                  }`}
                >
                  {matchResult.winner && matchResult.winner !== 'draw'
                    ? `${TEAM_META[matchResult.winner].label} 获胜`
                    : '全军覆没 · 平局'}
                </h2>
                <div className="mt-1 text-xs text-slate-400 font-mono-num">
                  耗时 {matchResult.durationSec.toFixed(1)}s · {matchResult.teamCount} 方混战 · 战损按受损结构与弹药消耗自动折算
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button onClick={() => startBattle()} className="px-4 py-2 text-xs font-semibold rounded bg-sky-500 text-slate-950 hover:bg-sky-400 whitespace-nowrap">
                  再来一局
                </button>
                <button onClick={() => setPhase('setup')} className="px-3.5 py-2 text-xs font-medium rounded border border-[#243044] bg-[#111827] text-slate-200 hover:bg-slate-800 whitespace-nowrap">
                  调整配队
                </button>
              </div>
            </div>

            {/* Per-team cost & loss summary cards */}
            <div className={`grid gap-2.5 mb-3.5 ${matchResult.teamSummaries.length <= 2 ? 'grid-cols-2' : matchResult.teamSummaries.length === 3 ? 'grid-cols-3' : 'grid-cols-2 md:grid-cols-4'}`}>
              {matchResult.teamSummaries.map((ts) => {
                const tm = TEAM_META[ts.team];
                const lossPct = ts.fleetCost > 0 ? Math.round((ts.lossCost / ts.fleetCost) * 100) : 0;
                return (
                  <div key={ts.team} className={`p-2.5 rounded border bg-[#0a0f18] ${tm.borderClass}`}>
                    <div className="flex items-center justify-between">
                      <span className={`text-xs font-semibold ${tm.textClass}`}>{tm.label}</span>
                      <span className="text-[11px] font-mono-num text-slate-300">
                        存活 {ts.survivors}/{ts.total}
                      </span>
                    </div>
                    <div className="mt-1 text-xs font-mono-num text-rose-300">
                      战损 {formatCost(ts.lossCost)} ({lossPct}%)
                    </div>
                    <div className="text-[10px] font-mono-num text-slate-500">
                      初始造价 {formatCost(ts.fleetCost)}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex-1 min-h-0 overflow-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="text-slate-500 border-b border-[#1e293b]">
                    <th className="py-2 pr-2 font-medium">舰船</th>
                    <th className="py-2 px-2 font-medium">状态</th>
                    <th className="py-2 px-2 font-medium text-right">造价</th>
                    <th className="py-2 px-2 font-medium text-right">战损 (修/弹)</th>
                    <th className="py-2 px-2 font-medium text-right">损块</th>
                    <th className="py-2 px-2 font-medium text-right">输出</th>
                    <th className="py-2 px-2 font-medium text-right">峰值温</th>
                    <th className="py-2 pl-2 font-medium text-right">拦截</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1e293b]">
                  {matchResult.ships.map((s, i) => (
                    <tr key={i}>
                      <td className="py-2 pr-2 font-medium">
                        <span className={TEAM_META[s.team].textClass}>
                          [{NATIONS[s.nation ?? 'free'].shortName}] {s.name}
                        </span>
                      </td>
                      <td className="py-2 px-2 text-slate-400">
                        {s.survived ? '存活' : s.crewKnockedOut ? '全员阵亡' : '击沉'}
                      </td>
                      <td className="py-2 px-2 text-right font-mono-num text-slate-300">
                        {s.initialCost}
                      </td>
                      <td className="py-2 px-2 text-right font-mono-num text-rose-300">
                        {s.lossCost}{' '}
                        <span className="text-[10px] text-slate-500">
                          ({s.repairCost}/{s.ammoCost})
                        </span>
                      </td>
                      <td className="py-2 px-2 text-right font-mono-num text-slate-400">
                        {s.blocksLost}/{s.blocksTotal}
                      </td>
                      <td className="py-2 px-2 text-right font-mono-num text-slate-100">
                        {s.damageDealt}
                      </td>
                      <td className="py-2 px-2 text-right font-mono-num text-orange-300">
                        {s.peakTempK}K
                      </td>
                      <td className="py-2 pl-2 text-right font-mono-num text-emerald-400">
                        {s.missilesIntercepted}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ShipHudCard({
  ship,
  selected,
  compact = false,
  onSelect,
}: {
  ship: HudShipSnapshot;
  selected: boolean;
  compact?: boolean;
  onSelect?: () => void;
}) {
  const tm = TEAM_META[ship.team];
  return (
    <button
      type="button"
      onClick={onSelect}
      disabled={!onSelect}
      className={`w-full text-left bg-[#0b0f17]/88 border backdrop-blur-sm transition-colors ${
        compact ? 'px-2 py-1.5' : 'p-2'
      } ${
        !ship.alive
          ? 'opacity-40 border-[#1e293b]'
          : selected
            ? tm.borderClass
            : 'border-[#243044] hover:border-slate-500'
      }`}
    >
      <div className="flex items-center justify-between gap-1.5 mb-1">
        <span className={`${compact ? 'text-[10px]' : 'text-[11px]'} font-semibold truncate ${tm.textClass}`}>
          [{NATIONS[ship.nation]?.shortName ?? '由'}] {ship.name}
        </span>
        <span className="font-mono-num text-[10px] text-slate-300 shrink-0">
          {ship.alive ? `${ship.hpPct}%` : ship.crewKnockedOut ? '失能' : '击沉'}
        </span>
      </div>
      <div className={`h-1 bg-[#1e293b] ${compact ? 'mb-1' : 'mb-1.5'} overflow-hidden`}>
        <div
          className="h-full"
          style={{ width: `${ship.alive ? ship.hpPct : 0}%`, backgroundColor: tm.color }}
        />
      </div>
      {compact ? (
        <div className="flex items-center justify-between text-[10px] font-mono-num text-slate-400">
          <span className={ship.overheated ? 'text-rose-400' : ''}>{ship.tempK}K</span>
          {ship.rwrMissile ? (
            <span className="text-rose-400 font-semibold">弹警</span>
          ) : ship.rwrStatus === 'lock' ? (
            <span className="text-amber-300">锁定</span>
          ) : (
            <span>Δv {ship.dv}</span>
          )}
          <span>员{ship.crew.filter((c) => c.alive).length}</span>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[10px] font-mono-num text-slate-400">
            <span>Δv {ship.dv}</span>
            <span className={ship.overheated ? 'text-rose-400 font-semibold' : ship.tempK > 950 ? 'text-orange-300' : ''}>
              {ship.tempK}K
            </span>
            <span>伤 {ship.damageDealt}</span>
            <span>诱箔 {ship.ecmLeft}{ship.towedTotal > 0 ? ` 拖${ship.towedAlive}` : ''}</span>
          </div>
          <div className="mt-1 flex items-center gap-1.5 text-[10px]">
            {ship.rwrMissile && <span className="text-rose-400 font-semibold">RWR弹警</span>}
            {!ship.rwrMissile && ship.rwrStatus === 'lock' && <span className="text-amber-300">被锁定</span>}
            {!ship.rwrMissile && ship.rwrStatus === 'search' && <span className="text-sky-300">被扫</span>}
            {ship.rwrHoj && <span className="text-purple-300">HOJ</span>}
            {ship.jammingActive && <span className="text-purple-300 ml-auto">干扰</span>}
          </div>
          <div className="mt-1 pt-1 border-t border-[#1e293b] flex items-center flex-wrap gap-1 text-[10px]">
            {ship.crew.map((c, idx) => (
              <span
                key={idx}
                className={
                  !c.alive
                    ? 'text-rose-500/70 line-through'
                    : c.hp < 50
                      ? 'text-amber-300 font-medium'
                      : c.role === 'reserve'
                        ? 'text-emerald-300/85'
                        : 'text-slate-200'
                }
              >
                {c.label[0]}
              </span>
            ))}
          </div>
        </>
      )}
    </button>
  );
}

function OrderGroup({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: Array<[string, string]>;
  onChange: (v: string) => void;
}) {
  return (
    <div className="flex items-center gap-1">
      <span className="text-[11px] text-slate-500 mr-0.5">{label}</span>
      {options.map(([k, text]) => (
        <button
          key={k}
          onClick={() => onChange(k)}
          className={`px-2 py-1 text-[11px] rounded border transition-colors whitespace-nowrap ${
            value === k
              ? 'bg-sky-500/20 text-sky-200 border-sky-400/60'
              : 'bg-[#101622] text-slate-400 border-[#1e293b] hover:text-slate-200'
          }`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}
