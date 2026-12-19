import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy,
  Flame,
  Link2,
  LogOut,
  Play,
  Plus,
  Radio,
  RotateCcw,
  Send,
  Shield,
  Users,
  X,
} from 'lucide-react';
import { decodeBlueprintCode, encodeBlueprintCode } from '../game/presets';
import { BattleRenderer, type RenderableBattleState } from '../game/renderer';
import { clampModelScale } from '../game/shipMath';
import type {
  ArenaType,
  BattleShip,
  ControlMode,
  CustomBlockDef,
  ManeuverOrder,
  MatchRecord,
  OverlayOptions,
  RangeOrder,
  ShipBlueprint,
  StanceOrder,
  TeamId,
} from '../game/types';

interface MultiplayerViewProps {
  allShips: ShipBlueprint[];
  customBlocks: CustomBlockDef[];
  preferredShipId?: string;
  initialRoomCode?: string | null;
  onConsumeInviteCode?: () => void;
  onImportBlueprint: (bp: ShipBlueprint) => void;
  onRecordMatch: (rec: MatchRecord) => void;
}

interface RoomFleetItem {
  id: string;
  name: string;
  role: string;
  accent: string;
  modelScale: number;
  blockCount: number;
}

interface RoomPlayerSummary {
  name: string;
  team: TeamId;
  ready: boolean;
  connected: boolean;
  fleetCount: number;
  fleet: RoomFleetItem[];
}

interface RoomState {
  code: string;
  arena: ArenaType;
  phase: 'lobby' | 'running' | 'ended';
  alpha: RoomPlayerSummary | null;
  bravo: RoomPlayerSummary | null;
  chat: Array<{ id: string; name: string; team: TeamId; text: string; ts: number }>;
}

interface SnapshotPayload {
  arena: ArenaType;
  worldHalfW: number;
  worldHalfH: number;
  elapsed: number;
  ended: boolean;
  winner: TeamId | 'draw' | null;
  shake: number;
  asteroids: RenderableBattleState['asteroids'];
  ships: BattleShip[];
  projectiles: RenderableBattleState['projectiles'];
  missiles: RenderableBattleState['missiles'];
  beams: RenderableBattleState['beams'];
  flares: RenderableBattleState['flares'];
  towedDecoys?: RenderableBattleState['towedDecoys'];
  particles: RenderableBattleState['particles'];
}

export function MultiplayerView({
  allShips,
  customBlocks,
  preferredShipId,
  initialRoomCode,
  onConsumeInviteCode,
  onImportBlueprint,
  onRecordMatch,
}: MultiplayerViewProps) {
  const [wsStatus, setWsStatus] = useState<'connecting' | 'open' | 'closed'>('connecting');
  const [nickname, setNickname] = useState(() => {
    try {
      return localStorage.getItem('tincan_mp_nick') || '轨道船长';
    } catch {
      return '轨道船长';
    }
  });
  const [joinCode, setJoinCode] = useState(() => initialRoomCode ?? '');
  const [room, setRoom] = useState<RoomState | null>(null);
  const [myTeam, setMyTeam] = useState<TeamId>('alpha');
  const [myFleetIds, setMyFleetIds] = useState<string[]>(() => {
    const initial = preferredShipId && allShips.some((s) => s.id === preferredShipId)
      ? preferredShipId
      : allShips[0]?.id;
    return initial ? [initial] : [];
  });
  const [pickShipId, setPickShipId] = useState<string>(() => {
    if (preferredShipId && allShips.some((s) => s.id === preferredShipId)) return preferredShipId;
    return allShips[0]?.id ?? '';
  });
  const [chatText, setChatText] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const [shareText, setShareText] = useState('');

  // Battle state driven by server snapshots
  const [snapshot, setSnapshot] = useState<SnapshotPayload | null>(null);
  const [myControlMode, setMyControlMode] = useState<ControlMode>('ai');
  const [activeShipId, setActiveShipId] = useState<string | null>(null);
  const [overlays, setOverlays] = useState<OverlayOptions>({
    vectors: true,
    thermalRings: false,
    sensorRings: false,
    aimLines: false,
    labels: true,
    rwrRings: true,
  });

  const wsRef = useRef<WebSocket | null>(null);
  const tokenRef = useRef<string | null>(null);
  const roomCodeRef = useRef<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<BattleRenderer | null>(null);
  const snapshotRef = useRef<SnapshotPayload | null>(null);
  const myTeamRef = useRef<TeamId>('alpha');
  const myModeRef = useRef<ControlMode>('ai');
  const activeShipIdRef = useRef<string | null>(null);
  const overlaysRef = useRef<OverlayOptions>(overlays);
  const manualInputRef = useRef({
    forward: false,
    backward: false,
    left: false,
    right: false,
    rotLeft: false,
    rotRight: false,
    brake: false,
    firePrimary: false,
    fireGroup: 'all' as 'all' | 'chemical' | 'direct' | 'guided',
    aimWorldX: 0,
    aimWorldY: 0,
  });
  const onRecordMatchRef = useRef(onRecordMatch);
  onRecordMatchRef.current = onRecordMatch;

  useEffect(() => {
    myTeamRef.current = myTeam;
  }, [myTeam]);
  useEffect(() => {
    myModeRef.current = myControlMode;
  }, [myControlMode]);
  useEffect(() => {
    activeShipIdRef.current = activeShipId;
  }, [activeShipId]);
  useEffect(() => {
    overlaysRef.current = overlays;
  }, [overlays]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2400);
  }, []);

  const bundleBlueprint = useCallback(
    (bp: ShipBlueprint): ShipBlueprint => {
      const customMap = new Map<string, CustomBlockDef>();
      for (const c of bp.customBlocks ?? []) customMap.set(c.id, c);
      for (const c of customBlocks) customMap.set(c.id, c);
      const usedIds = new Set(
        bp.blocks
          .filter((b) => b.blockId === 'custom' && b.customBlockId)
          .map((b) => b.customBlockId!),
      );
      return {
        ...bp,
        modelScale: clampModelScale(bp.modelScale),
        customBlocks: Array.from(customMap.values()).filter((c) => usedIds.has(c.id)),
      };
    },
    [customBlocks],
  );

  const buildFleetPayload = useCallback(
    (ids: string[]) =>
      ids
        .map((id) => allShips.find((s) => s.id === id))
        .filter((s): s is ShipBlueprint => Boolean(s))
        .map(bundleBlueprint),
    [allShips, bundleBlueprint],
  );

  const sendWs = useCallback((payload: unknown) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  // Connect WebSocket (auto-reconnect)
  useEffect(() => {
    let alive = true;
    let reconnectTimer: number | null = null;

    const connect = () => {
      if (!alive) return;
      setWsStatus('connecting');
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${window.location.host}/ws`;
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        if (!alive) return;
        setWsStatus('open');
        // Prioritize URL invite code if present, otherwise auto-rejoin saved room
        const savedCode = roomCodeRef.current ?? sessionStorage.getItem('tincan_mp_room');
        const savedToken = tokenRef.current ?? sessionStorage.getItem('tincan_mp_token');
        if (initialRoomCode) {
          const sameRoomToken = savedCode === initialRoomCode ? savedToken : undefined;
          ws.send(
            JSON.stringify({
              type: 'room:join',
              code: initialRoomCode,
              ...(sameRoomToken ? { token: sameRoomToken } : {}),
              name: nickname,
              fleet: buildFleetPayload(myFleetIds),
            }),
          );
          onConsumeInviteCode?.();
        } else if (savedCode && savedToken) {
          ws.send(
            JSON.stringify({
              type: 'room:join',
              code: savedCode,
              token: savedToken,
              name: nickname,
            }),
          );
        }
      };

      ws.onmessage = (evt) => {
        if (!alive) return;
        try {
          const msg = JSON.parse(String(evt.data));
          if (msg.type === 'error' && typeof msg.message === 'string') {
            showToast(msg.message);
            if (msg.message.includes('未找到房间')) {
              sessionStorage.removeItem('tincan_mp_room');
              sessionStorage.removeItem('tincan_mp_token');
              roomCodeRef.current = null;
              tokenRef.current = null;
            }
          } else if (msg.type === 'room:joined') {
            setMyTeam(msg.team);
            myTeamRef.current = msg.team;
            setRoom(msg.room);
            roomCodeRef.current = msg.code;
            tokenRef.current = msg.token;
            sessionStorage.setItem('tincan_mp_room', msg.code);
            sessionStorage.setItem('tincan_mp_token', msg.token);
            if (msg.team === 'alpha') {
              const inviteUrl = `${window.location.origin}/?room=${msg.code}`;
              navigator.clipboard?.writeText(inviteUrl).then(
                () => showToast(`房间 ${msg.code} 已创建，邀请链接已自动复制！`),
                () => showToast(`已进入房间 ${msg.code}（蓝方房主）`),
              );
            } else {
              showToast(`已进入房间 ${msg.code}（琥珀方）`);
            }
          } else if (msg.type === 'room:state') {
            setRoom(msg.room);
          } else if (msg.type === 'battle:started' || msg.type === 'battle:state') {
            const snap = msg.snapshot as SnapshotPayload;
            snapshotRef.current = snap;
            setSnapshot(snap);
            if (msg.activeShipIds?.[myTeamRef.current]) {
              setActiveShipId(msg.activeShipIds[myTeamRef.current]);
            }
            if (msg.type === 'battle:started' && msg.teamModes?.[myTeamRef.current]) {
              setMyControlMode(msg.teamModes[myTeamRef.current]);
            }
          } else if (msg.type === 'battle:ended') {
            const snap = msg.snapshot as SnapshotPayload;
            snapshotRef.current = snap;
            setSnapshot(snap);
            if (msg.record) onRecordMatchRef.current(msg.record as MatchRecord);
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        if (!alive) return;
        setWsStatus('closed');
        reconnectTimer = window.setTimeout(connect, 2200);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connect();
    return () => {
      alive = false;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Battle Canvas rendering loop
  useEffect(() => {
    if (!room || (room.phase !== 'running' && room.phase !== 'ended')) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (!rendererRef.current) rendererRef.current = new BattleRenderer();
    const renderer = rendererRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    let last = performance.now();
    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(200, Math.round(rect.width));
      const h = Math.max(200, Math.round(rect.height));
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const snap = snapshotRef.current;
      if (snap) {
        const renderState: RenderableBattleState = {
          ...snap,
          controlMode: myModeRef.current,
          activeShipId: activeShipIdRef.current,
          manualInput: manualInputRef.current,
        };
        renderer.updateCamera(renderState, w, h, dt);
        renderer.render(ctx, renderState, w, h, overlaysRef.current);
      } else {
        ctx.fillStyle = '#07090e';
        ctx.fillRect(0, 0, w, h);
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [room?.phase]);

  // Manual keyboard controls & 20 Hz input push
  useEffect(() => {
    if (!room || room.phase !== 'running') return;
    const pushInput = () => {
      if (myModeRef.current === 'manual') {
        sendWs({ type: 'battle:manual_input', input: manualInputRef.current });
      }
    };
    const onKey = (e: KeyboardEvent, down: boolean) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      const k = e.key.toLowerCase();
      const inp = manualInputRef.current;
      if (k === 'w') inp.forward = down;
      if (k === 's') inp.backward = down;
      if (k === 'a') inp.left = down;
      if (k === 'd') inp.right = down;
      if (k === 'q') inp.rotLeft = down;
      if (k === 'e') inp.rotRight = down;
      if (k === ' ') {
        e.preventDefault();
        inp.brake = down;
      }
      if (down && k === 'r') sendWs({ type: 'battle:toggle_radiators', shipId: activeShipIdRef.current });
      if (down && k === 'x') sendWs({ type: 'battle:toggle_radar', shipId: activeShipIdRef.current });
      if (down && k === 'f') sendWs({ type: 'battle:pop_flares', shipId: activeShipIdRef.current });
      if (down && k === 'g') sendWs({ type: 'battle:toggle_towed_decoy', shipId: activeShipIdRef.current });
      pushInput();
    };
    const onDown = (e: KeyboardEvent) => onKey(e, true);
    const onUp = (e: KeyboardEvent) => onKey(e, false);
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    const timer = window.setInterval(pushInput, 50);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.clearInterval(timer);
    };
  }, [room?.phase, sendWs]);

  const handleSaveNickname = (val: string) => {
    setNickname(val);
    try {
      localStorage.setItem('tincan_mp_nick', val);
    } catch {
      // ignore
    }
  };

  const handleCreateRoom = () => {
    sendWs({
      type: 'room:create',
      name: nickname.trim() || '蓝方指挥官',
      arena: 'open',
      fleet: buildFleetPayload(myFleetIds),
    });
  };

  const handleJoinRoom = () => {
    const code = joinCode.trim().toUpperCase();
    if (code.length < 4) {
      showToast('请输入 4 位房间号');
      return;
    }
    sendWs({
      type: 'room:join',
      code,
      name: nickname.trim() || '琥珀指挥官',
      fleet: buildFleetPayload(myFleetIds),
    });
  };

  const handleLeaveRoom = () => {
    sendWs({ type: 'room:leave' });
    setRoom(null);
    setSnapshot(null);
    snapshotRef.current = null;
    roomCodeRef.current = null;
    tokenRef.current = null;
    sessionStorage.removeItem('tincan_mp_room');
    sessionStorage.removeItem('tincan_mp_token');
  };

  const syncFleet = (nextIds: string[]) => {
    setMyFleetIds(nextIds);
    sendWs({ type: 'room:update_fleet', fleet: buildFleetPayload(nextIds) });
  };

  const handleAddShipToFleet = () => {
    if (!pickShipId) return;
    if (myFleetIds.length >= 16) {
      showToast('每方最多编组 16 艘舰船');
      return;
    }
    syncFleet([...myFleetIds, pickShipId]);
  };

  const handleRemoveShipFromFleet = (index: number) => {
    syncFleet(myFleetIds.filter((_, i) => i !== index));
  };

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    const txt = chatText.trim();
    if (!txt) return;
    sendWs({ type: 'room:chat', text: txt });
    setChatText('');
  };

  const handleCanvasPointer = (e: React.MouseEvent<HTMLCanvasElement>, isClick: boolean) => {
    const canvas = canvasRef.current;
    const renderer = rendererRef.current;
    if (!canvas || !renderer) return;
    const rect = canvas.getBoundingClientRect();
    const world = renderer.screenToWorld(e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height);
    manualInputRef.current.aimWorldX = world.x;
    manualInputRef.current.aimWorldY = world.y;
    if (isClick && myControlMode === 'command' && activeShipId) {
      sendWs({
        type: 'battle:orders',
        shipId: activeShipId,
        waypoint: { x: world.x, y: world.y },
      });
      showToast('已下达航点机动指令');
    }
  };

  const handleImportShareCode = () => {
    const bp = decodeBlueprintCode(shareText);
    if (!bp) {
      showToast('分享码格式无效');
      return;
    }
    onImportBlueprint(bp);
    setShareText('');
    setPickShipId(bp.id);
    showToast(`已导入「${bp.name}」至本地机库`);
  };

  const handleCopyFirstShipCode = async () => {
    const bp = allShips.find((s) => s.id === pickShipId) ?? allShips[0];
    if (!bp) return;
    const code = encodeBlueprintCode(bundleBlueprint(bp));
    try {
      await navigator.clipboard.writeText(code);
      showToast(`已复制「${bp.name}」分享码`);
    } catch {
      setShareText(code);
    }
  };

  const myPlayer = room ? (myTeam === 'alpha' ? room.alpha : room.bravo) : null;
  const isHost = myTeam === 'alpha';
  const myShips = useMemo(
    () => (snapshot?.ships ?? []).filter((s) => s.team === myTeam),
    [snapshot?.ships, myTeam],
  );
  const activeShip = myShips.find((s) => s.id === activeShipId) ?? myShips.find((s) => s.alive) ?? null;

  // LIVE BATTLE VIEW
  if (room && (room.phase === 'running' || room.phase === 'ended')) {
    const alphaAlive = (snapshot?.ships ?? []).filter((s) => s.team === 'alpha' && s.alive).length;
    const bravoAlive = (snapshot?.ships ?? []).filter((s) => s.team === 'bravo' && s.alive).length;

    return (
      <div className="flex-1 min-h-0 flex flex-col bg-[#07090e] relative overflow-hidden">
        {/* Top Battle Control Strip */}
        <div className="px-4 py-2 border-b border-[#1e293b] bg-[#0b0f17] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-3">
            <span className="font-mono-num text-sky-300 font-semibold">房间 {room.code}</span>
            <span className="font-mono-num text-slate-300">
              <span className="text-sky-400">蓝 {alphaAlive}</span>
              <span className="text-slate-600 mx-1.5">vs</span>
              <span className="text-amber-400">琥珀 {bravoAlive}</span>
            </span>
            <span className="font-mono-num text-slate-500">
              {snapshot ? `${snapshot.elapsed.toFixed(1)}s` : '0.0s'}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {(
              [
                ['ai', 'AI 自动'],
                ['command', '大致指令'],
                ['manual', '手动精细'],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                onClick={() => {
                  setMyControlMode(m);
                  sendWs({ type: 'battle:control_mode', mode: m });
                }}
                className={`px-2.5 py-1 rounded border text-[11px] transition-colors ${
                  myControlMode === m
                    ? 'bg-sky-500/20 text-sky-200 border-sky-400/70'
                    : 'bg-[#111827] text-slate-400 border-[#243044] hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            {([
              ['vectors', '矢量'],
              ['thermalRings', '热环'],
              ['sensorRings', '雷达'],
              ['rwrRings', 'RWR'],
              ['aimLines', '瞄准'],
              ['labels', '标签'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setOverlays((o) => ({ ...o, [key]: !o[key] }))}
                className={`px-2 py-1 rounded text-[11px] border ${
                  overlays[key]
                    ? 'bg-slate-800 text-slate-100 border-slate-600'
                    : 'bg-transparent text-slate-500 border-[#1e293b]'
                }`}
              >
                {label}
              </button>
            ))}
            <button
              onClick={handleLeaveRoom}
              className="ml-2 px-2.5 py-1 rounded text-[11px] border border-rose-500/40 text-rose-300 hover:bg-rose-500/15"
            >
              退房
            </button>
          </div>
        </div>

        {/* Canvas */}
        <div className="flex-1 min-h-0 relative">
          <canvas
            ref={canvasRef}
            className="w-full h-full block cursor-crosshair"
            onWheel={(e) => {
              const r = rendererRef.current;
              if (!r) return;
              r.setCameraMode('manual');
              r.adjustZoom(e.deltaY < 0 ? 1.14 : 0.88);
            }}
            onMouseMove={(e) => handleCanvasPointer(e, false)}
            onMouseDown={(e) => {
              if (myControlMode === 'manual') {
                manualInputRef.current.firePrimary = true;
                sendWs({ type: 'battle:manual_input', input: manualInputRef.current });
              } else {
                handleCanvasPointer(e, true);
              }
            }}
            onMouseUp={() => {
              if (myControlMode === 'manual') {
                manualInputRef.current.firePrimary = false;
                sendWs({ type: 'battle:manual_input', input: manualInputRef.current });
              }
            }}
          />

          {/* Compact Bottom Team Ship Strip & Orders */}
          <div className="absolute bottom-3 left-3 right-3 flex flex-wrap items-end justify-between gap-2 pointer-events-none">
            <div className="flex flex-wrap gap-1.5 pointer-events-auto max-w-[60%]">
              {myShips.map((s) => (
                <button
                  key={s.id}
                  onClick={() => {
                    setActiveShipId(s.id);
                    sendWs({ type: 'battle:select_ship', shipId: s.id });
                  }}
                  className={`px-2 py-1 rounded border text-[11px] font-mono-num backdrop-blur-xs transition-colors ${
                    activeShip?.id === s.id
                      ? myTeam === 'alpha'
                        ? 'bg-sky-500/25 border-sky-400 text-sky-100'
                        : 'bg-amber-500/25 border-amber-400 text-amber-100'
                      : s.alive
                        ? 'bg-[#0b0f17]/85 border-[#243044] text-slate-300'
                        : 'bg-[#0b0f17]/60 border-[#1e293b] text-slate-600 line-through'
                  }`}
                >
                  {s.name} · {Math.round(s.tempK)}K
                </button>
              ))}
            </div>

            {activeShip && activeShip.alive && (
              <div className="pointer-events-auto bg-[#0b0f17]/90 border border-[#243044] rounded p-2 flex flex-wrap items-center gap-2 text-[11px]">
                <button
                  onClick={() => sendWs({ type: 'battle:toggle_radiators', shipId: activeShip.id })}
                  className={`px-2 py-1 rounded border flex items-center gap-1 ${
                    activeShip.radiatorsExtended
                      ? 'border-emerald-400/60 text-emerald-300 bg-emerald-500/10'
                      : 'border-[#243044] text-slate-400'
                  }`}
                >
                  <Shield className="w-3 h-3" />
                  {activeShip.radiatorsExtended ? '散热开' : '散热收'}
                </button>
                <button
                  onClick={() => sendWs({ type: 'battle:toggle_radar', shipId: activeShip.id })}
                  className={`px-2 py-1 rounded border flex items-center gap-1 ${
                    activeShip.activeRadar
                      ? 'border-sky-400/60 text-sky-300 bg-sky-500/10'
                      : 'border-[#243044] text-slate-400'
                  }`}
                >
                  <Radio className="w-3 h-3" />
                  {activeShip.activeRadar ? '雷达开' : '静默'}
                </button>
                <button
                  onClick={() => sendWs({ type: 'battle:pop_flares', shipId: activeShip.id })}
                  className="px-2 py-1 rounded border border-amber-400/50 text-amber-300 bg-amber-500/10 flex items-center gap-1"
                >
                  <Flame className="w-3 h-3" />
                  诱饵 {activeShip.ecmLeft}
                </button>

                {myControlMode === 'command' && (
                  <>
                    <select
                      value={activeShip.orders.range}
                      onChange={(e) =>
                        sendWs({
                          type: 'battle:orders',
                          shipId: activeShip.id,
                          range: e.target.value as RangeOrder,
                        })
                      }
                      className="px-1.5 py-1 bg-[#111827] border border-[#243044] rounded text-slate-200"
                    >
                      <option value="close">贴近</option>
                      <option value="medium">中距</option>
                      <option value="long">远程</option>
                      <option value="kite">风筝</option>
                    </select>
                    <select
                      value={activeShip.orders.maneuver}
                      onChange={(e) =>
                        sendWs({
                          type: 'battle:orders',
                          shipId: activeShip.id,
                          maneuver: e.target.value as ManeuverOrder,
                        })
                      }
                      className="px-1.5 py-1 bg-[#111827] border border-[#243044] rounded text-slate-200"
                    >
                      <option value="orbit">盘旋</option>
                      <option value="evade">规避</option>
                      <option value="eco">省Δv</option>
                      <option value="rush">突击</option>
                    </select>
                    <select
                      value={activeShip.orders.stance}
                      onChange={(e) =>
                        sendWs({
                          type: 'battle:orders',
                          shipId: activeShip.id,
                          stance: e.target.value as StanceOrder,
                        })
                      }
                      className="px-1.5 py-1 bg-[#111827] border border-[#243044] rounded text-slate-200"
                    >
                      <option value="free">自由开火</option>
                      <option value="thermal">控温</option>
                      <option value="stealth">隐身</option>
                    </select>
                  </>
                )}

                {myControlMode === 'manual' && (
                  <span className="text-slate-400">
                    WASD机动 · Q/E转 · 空格刹 · 左键开火 · R散 X雷 F诱饵
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Ended Overlay */}
          {room.phase === 'ended' && snapshot && (
            <div className="absolute inset-0 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
              <div className="w-full max-w-md bg-[#0b0f17] border border-[#243044] rounded-lg p-5 text-center space-y-4">
                <div className="text-lg font-bold text-slate-100">
                  {snapshot.winner === 'draw'
                    ? '双方同归于尽 · 平局'
                    : snapshot.winner === myTeam
                      ? '联机胜利！'
                      : '本场惜败'}
                </div>
                <div className="text-xs text-slate-400 font-mono-num">
                  耗时 {snapshot.elapsed.toFixed(1)}s · 蓝方存活 {alphaAlive} · 琥珀存活 {bravoAlive}
                </div>
                <div className="flex items-center justify-center gap-2 pt-1">
                  {isHost ? (
                    <button
                      onClick={() => sendWs({ type: 'battle:rematch' })}
                      className="px-4 py-2 text-xs font-semibold rounded bg-sky-500 text-slate-950 hover:bg-sky-400 flex items-center gap-1.5"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      再来一局
                    </button>
                  ) : (
                    <span className="text-xs text-slate-400">等待房主发起重赛…</span>
                  )}
                  <button
                    onClick={handleLeaveRoom}
                    className="px-4 py-2 text-xs rounded border border-[#243044] text-slate-200 hover:bg-slate-800"
                  >
                    离开房间
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {toast && (
          <div className="fixed bottom-16 left-1/2 -translate-x-1/2 px-4 py-2 bg-[#111827] border border-sky-400/60 text-xs text-sky-100 rounded z-50">
            {toast}
          </div>
        )}
      </div>
    );
  }

  // LOBBY VIEW
  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-[#07090e] p-4 sm:p-6">
      <div className="max-w-5xl mx-auto space-y-5">
        {/* Status Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#1e293b]">
          <div>
            <h1 className="text-base font-bold text-slate-100 flex items-center gap-2">
              <Users className="w-4 h-4 text-sky-400" />
              联机对战大厅（免登录 · 免谷歌账号）
            </h1>
            <p className="mt-1 text-xs text-slate-400">
              通过同源实时服务器直接开房对打，自定义结构与模型缩放会随舰队自动同步。若好友直连域名受限，也可复制下方分享码在本地导入对局。
            </p>
          </div>
          <span
            className={`px-2.5 py-1 rounded text-[11px] font-mono-num border ${
              wsStatus === 'open'
                ? 'bg-emerald-500/12 border-emerald-500/40 text-emerald-300'
                : wsStatus === 'connecting'
                  ? 'bg-amber-500/12 border-amber-500/40 text-amber-300'
                  : 'bg-rose-500/12 border-rose-500/40 text-rose-300'
            }`}
          >
            {wsStatus === 'open' ? '联机通道已连接' : wsStatus === 'connecting' ? '正在连接…' : '已断开 · 重连中'}
          </span>
        </div>

        {!room ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Create / Join Room Card */}
            <div className="bg-[#0b0f17] border border-[#1e293b] rounded-lg p-5 space-y-4">
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">你的呼号（无需注册）</label>
                <input
                  type="text"
                  value={nickname}
                  onChange={(e) => handleSaveNickname(e.target.value)}
                  maxLength={16}
                  placeholder="输入昵称"
                  className="w-full px-3 py-2 text-sm bg-[#111827] border border-[#243044] rounded text-slate-100 focus:outline-none focus:border-sky-400"
                />
              </div>

              <button
                onClick={handleCreateRoom}
                disabled={wsStatus !== 'open'}
                className="w-full py-2.5 text-sm font-semibold rounded bg-sky-500 text-slate-950 hover:bg-sky-400 disabled:opacity-40 transition-colors"
              >
                一键开房并复制邀请链接
              </button>

              <div className="pt-3 border-t border-[#1e293b] space-y-2">
                <label className="block text-xs text-slate-400">输入好友的 4 位房间号加入</label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase().slice(0, 4))}
                    placeholder="例如 A7K9"
                    className="flex-1 px-3 py-2 text-sm font-mono-num uppercase tracking-widest bg-[#111827] border border-[#243044] rounded text-slate-100 focus:outline-none focus:border-sky-400"
                  />
                  <button
                    onClick={handleJoinRoom}
                    disabled={wsStatus !== 'open'}
                    className="px-4 py-2 text-sm font-medium rounded border border-sky-400/60 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25 disabled:opacity-40"
                  >
                    加入
                  </button>
                </div>
              </div>
            </div>

            {/* Pre-Room Fleet Quick Setup & Offline Share Codes */}
            <div className="bg-[#0b0f17] border border-[#1e293b] rounded-lg p-5 space-y-4">
              <div>
                <div className="text-xs font-medium text-slate-300 mb-2">离线蓝图分享码（无需联网）</div>
                <p className="text-[11px] text-slate-500 mb-2">
                  可直接复制当前蓝图的 TINCAN1 分享码发微信/QQ 给好友，对方粘贴即可连同自定义结构与缩放比例一起导入。
                </p>
                <div className="flex items-center gap-2 mb-2">
                  <select
                    value={pickShipId}
                    onChange={(e) => setPickShipId(e.target.value)}
                    className="flex-1 min-w-0 px-2 py-1.5 text-xs bg-[#111827] border border-[#243044] rounded text-slate-200"
                  >
                    {allShips.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({clampModelScale(s.modelScale).toFixed(2)}×)
                      </option>
                    ))}
                  </select>
                  <button
                    onClick={handleCopyFirstShipCode}
                    className="px-3 py-1.5 text-xs rounded border border-[#243044] bg-[#111827] text-sky-300 hover:border-sky-400 flex items-center gap-1 shrink-0"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    复制码
                  </button>
                </div>
                <textarea
                  value={shareText}
                  onChange={(e) => setShareText(e.target.value)}
                  rows={3}
                  placeholder="粘贴好友发来的 TINCAN1:... 分享码"
                  className="w-full p-2 text-xs font-mono-num bg-[#07090e] border border-[#243044] rounded text-slate-200 focus:outline-none focus:border-sky-400"
                />
                <div className="mt-2 flex justify-end">
                  <button
                    onClick={handleImportShareCode}
                    className="px-3 py-1.5 text-xs rounded border border-emerald-500/40 bg-emerald-500/12 text-emerald-300 hover:bg-emerald-500/20"
                  >
                    导入到机库
                  </button>
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* INSIDE ROOM */
          <div className="space-y-4">
            {/* Room Bar */}
            <div className="bg-[#0b0f17] border border-[#1e293b] rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="text-xs text-slate-400">房间号</span>
                <span className="px-3 py-1 rounded bg-[#111827] border border-sky-400/60 font-mono-num text-lg font-bold tracking-widest text-sky-300">
                  {room.code}
                </span>
                <button
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(room.code);
                      showToast(`已复制房间号 ${room.code}`);
                    } catch {
                      showToast(`房间号：${room.code}`);
                    }
                  }}
                  className="px-2.5 py-1.5 text-xs rounded border border-[#243044] text-slate-300 hover:text-white flex items-center gap-1"
                >
                  <Copy className="w-3.5 h-3.5" />
                  复制房号
                </button>
                <button
                  onClick={async () => {
                    const inviteUrl = `${window.location.origin}/?room=${room.code}`;
                    try {
                      await navigator.clipboard.writeText(inviteUrl);
                      showToast('已复制直连邀请链接，好友打开即可自动进房');
                    } catch {
                      showToast(inviteUrl);
                    }
                  }}
                  className="px-2.5 py-1.5 text-xs rounded border border-sky-400/50 bg-sky-500/10 text-sky-200 hover:bg-sky-500/20 flex items-center gap-1"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  复制邀请链接
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={room.arena}
                  disabled={!isHost}
                  onChange={(e) => sendWs({ type: 'room:set_arena', arena: e.target.value })}
                  className="px-2.5 py-1.5 text-xs bg-[#111827] border border-[#243044] rounded text-slate-200 disabled:opacity-60"
                >
                  <option value="open">空旷轨道</option>
                  <option value="asteroid">小行星带</option>
                  <option value="binary">双星炙烤</option>
                </select>
                <button
                  onClick={() => sendWs({ type: 'room:set_ready', ready: !myPlayer?.ready })}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded border transition-colors ${
                    myPlayer?.ready
                      ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                      : 'bg-[#111827] border-[#243044] text-slate-200 hover:border-emerald-400'
                  }`}
                >
                  {myPlayer?.ready ? '已就绪' : '准备就绪'}
                </button>
                {isHost && (
                  <button
                    onClick={() => sendWs({ type: 'room:start' })}
                    className="px-4 py-1.5 text-xs font-semibold rounded bg-sky-500 text-slate-950 hover:bg-sky-400 flex items-center gap-1.5"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    开始对战
                  </button>
                )}
                <button
                  onClick={handleLeaveRoom}
                  className="px-3 py-1.5 text-xs rounded border border-rose-500/40 text-rose-300 hover:bg-rose-500/15 flex items-center gap-1"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  离开
                </button>
              </div>
            </div>

            {/* Both Team Fleet Panels */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(['alpha', 'bravo'] as const).map((team) => {
                const slot = team === 'alpha' ? room.alpha : room.bravo;
                const isMine = team === myTeam;
                const accent = team === 'alpha' ? 'text-sky-300 border-sky-400/40' : 'text-amber-300 border-amber-400/40';
                return (
                  <div
                    key={team}
                    className={`bg-[#0b0f17] border rounded-lg p-4 space-y-3 ${
                      isMine ? accent.split(' ')[1] : 'border-[#1e293b]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <div className={`text-sm font-semibold ${team === 'alpha' ? 'text-sky-300' : 'text-amber-300'}`}>
                          {team === 'alpha' ? '蓝方（房主）' : '琥珀方（挑战者）'}
                        </div>
                        <div className="text-xs text-slate-400 mt-0.5">
                          {slot ? `${slot.name}${isMine ? '（你）' : ''}` : '等待好友输入房间号加入…'}
                        </div>
                      </div>
                      {slot && (
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] border ${
                            !slot.connected
                              ? 'border-rose-500/40 text-rose-300'
                              : slot.ready
                                ? 'border-emerald-500/40 text-emerald-300 bg-emerald-500/10'
                                : 'border-[#243044] text-slate-400'
                          }`}
                        >
                          {!slot.connected ? '离线' : slot.ready ? '已就绪' : '编队中'}
                        </span>
                      )}
                    </div>

                    {/* Fleet list */}
                    <div className="space-y-1.5 min-h-[120px]">
                      {(slot?.fleet ?? []).map((item, idx) => (
                        <div
                          key={`${item.id}_${idx}`}
                          className="px-2.5 py-1.5 rounded bg-[#101622] border border-[#1e293b] flex items-center justify-between text-xs"
                        >
                          <div className="min-w-0">
                            <span className="text-slate-100 font-medium">{item.name}</span>
                            <span className="ml-2 text-[10px] font-mono-num text-slate-400">
                              {item.blockCount}块 · {item.modelScale.toFixed(2)}×
                            </span>
                          </div>
                          {isMine && (
                            <button
                              onClick={() => handleRemoveShipFromFleet(idx)}
                              className="p-0.5 text-slate-500 hover:text-rose-400"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                      {(slot?.fleet.length ?? 0) === 0 && (
                        <div className="text-xs text-slate-500 py-6 text-center border border-dashed border-[#1e293b] rounded">
                          尚未编入舰船
                        </div>
                      )}
                    </div>

                    {isMine && (
                      <div className="flex items-center gap-2 pt-2 border-t border-[#1e293b]">
                        <select
                          value={pickShipId}
                          onChange={(e) => setPickShipId(e.target.value)}
                          className="flex-1 min-w-0 px-2 py-1.5 text-xs bg-[#111827] border border-[#243044] rounded text-slate-200"
                        >
                          {allShips.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name} · {s.blocks.length}块 · {clampModelScale(s.modelScale).toFixed(2)}×
                            </option>
                          ))}
                        </select>
                        <button
                          onClick={handleAddShipToFleet}
                          className="px-3 py-1.5 text-xs rounded bg-sky-500/20 border border-sky-400/60 text-sky-200 hover:bg-sky-500/30 flex items-center gap-1 shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          添加
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Room Chat */}
            <div className="bg-[#0b0f17] border border-[#1e293b] rounded-lg p-3 space-y-2">
              <div className="h-28 overflow-y-auto space-y-1 text-xs px-1">
                {room.chat.length === 0 ? (
                  <div className="text-slate-500">可以在这里和对手沟通规则或约战舰队规模…</div>
                ) : (
                  room.chat.map((c) => (
                    <div key={c.id} className="leading-relaxed">
                      <span className={c.team === 'alpha' ? 'text-sky-400 font-medium' : 'text-amber-400 font-medium'}>
                        {c.name}：
                      </span>
                      <span className="text-slate-200">{c.text}</span>
                    </div>
                  ))
                )}
              </div>
              <form onSubmit={handleSendChat} className="flex items-center gap-2">
                <input
                  type="text"
                  value={chatText}
                  onChange={(e) => setChatText(e.target.value)}
                  maxLength={140}
                  placeholder="发送消息…"
                  className="flex-1 px-2.5 py-1.5 text-xs bg-[#111827] border border-[#243044] rounded text-slate-100 focus:outline-none focus:border-sky-400"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 text-xs rounded border border-[#243044] bg-[#111827] text-slate-200 hover:border-sky-400 flex items-center gap-1"
                >
                  <Send className="w-3.5 h-3.5" />
                  发送
                </button>
              </form>
            </div>
          </div>
        )}
      </div>

      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 px-4 py-2 bg-[#111827] border border-sky-400/60 text-xs text-sky-100 rounded z-50">
          {toast}
        </div>
      )}
    </div>
  );
}
