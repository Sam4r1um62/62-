import { useMemo, useState } from 'react';
import { BattleLogView } from './components/BattleLogView';
import { BattleView } from './components/BattleView';
import { MultiplayerView } from './components/MultiplayerView';
import { ShipDesigner } from './components/ShipDesigner';
import {
  PRESET_SHIPS,
  loadCustomBlocks,
  loadCustomShips,
  loadMatchHistory,
  saveCustomBlocks,
  saveCustomShips,
  saveMatchHistory,
} from './game/presets';
import { createUid } from './game/shipMath';
import type { AppMode, CustomBlockDef, MatchRecord, ShipBlueprint } from './game/types';

function readInviteRoomCode(): string | null {
  try {
    const raw = new URLSearchParams(window.location.search).get('room');
    const cleaned = (raw ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    return cleaned.length === 4 ? cleaned : null;
  } catch {
    return null;
  }
}

export default function App() {
  const [inviteRoomCode, setInviteRoomCode] = useState<string | null>(() => readInviteRoomCode());
  const [mode, setMode] = useState<AppMode>(() => (readInviteRoomCode() ? 'multiplayer' : 'battle'));
  const [customBlocks, setCustomBlocks] = useState<CustomBlockDef[]>(() => loadCustomBlocks());
  const [customShips, setCustomShips] = useState<ShipBlueprint[]>(() => loadCustomShips());
  const [history, setHistory] = useState<MatchRecord[]>(() => loadMatchHistory());
  const [draftShip, setDraftShip] = useState<ShipBlueprint>(() => ({
    ...PRESET_SHIPS[0],
    blocks: PRESET_SHIPS[0].blocks.map((b) => ({ ...b })),
  }));
  const [pendingBattleShipId, setPendingBattleShipId] = useState<string | undefined>(undefined);
  const [autoStartBattle, setAutoStartBattle] = useState<boolean>(false);

  const attachCustomBlocks = (bp: ShipBlueprint): ShipBlueprint => {
    const usedIds = new Set(
      bp.blocks.filter((b) => b.blockId === 'custom' && b.customBlockId).map((b) => b.customBlockId!),
    );
    if (usedIds.size === 0) return bp;
    const map = new Map<string, CustomBlockDef>();
    for (const c of bp.customBlocks ?? []) map.set(c.id, c);
    for (const c of customBlocks) map.set(c.id, c);
    return {
      ...bp,
      customBlocks: Array.from(map.values()).filter((c) => usedIds.has(c.id)),
    };
  };

  const allShips = useMemo(() => {
    const base = [...PRESET_SHIPS, ...customShips];
    const merged = !draftShip.isPreset && !base.some((s) => s.id === draftShip.id)
      ? [...base, draftShip]
      : base.map((s) => (s.id === draftShip.id && !s.isPreset ? draftShip : s));
    return merged.map((s) => attachCustomBlocks(s));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customShips, draftShip, customBlocks]);

  const handleSaveCustomBlock = (def: CustomBlockDef) => {
    setCustomBlocks((prev) => {
      const idx = prev.findIndex((c) => c.id === def.id);
      const next = idx >= 0 ? prev.map((c, i) => (i === idx ? def : c)) : [...prev, def];
      saveCustomBlocks(next);
      return next;
    });
  };

  const handleDeleteCustomBlock = (id: string) => {
    setCustomBlocks((prev) => {
      const next = prev.filter((c) => c.id !== id);
      saveCustomBlocks(next);
      return next;
    });
  };

  const handleSaveBlueprint = (bp: ShipBlueprint) => {
    const toSave: ShipBlueprint = attachCustomBlocks({
      ...bp,
      isPreset: false,
      blocks: bp.blocks.map((b) => ({ ...b })),
    });
    setCustomShips((prev) => {
      const idx = prev.findIndex((s) => s.id === toSave.id);
      const next =
        idx >= 0 ? prev.map((s, i) => (i === idx ? toSave : s)) : [...prev, toSave];
      saveCustomShips(next);
      return next;
    });
    setDraftShip(toSave);
  };

  const handleDeleteBlueprint = (id: string) => {
    setCustomShips((prev) => {
      const next = prev.filter((s) => s.id !== id);
      saveCustomShips(next);
      return next;
    });
    setDraftShip({
      ...PRESET_SHIPS[0],
      blocks: PRESET_SHIPS[0].blocks.map((b) => ({ ...b })),
    });
  };

  const handleLaunchFromHangar = (bp: ShipBlueprint) => {
    let targetBp = bp;
    // If preset was edited, clone to custom so battle uses exact bricks
    if (bp.isPreset) {
      const orig = PRESET_SHIPS.find((p) => p.id === bp.id);
      const changed =
        orig &&
        (orig.blocks.length !== bp.blocks.length ||
          (bp.modelScale ?? 1) !== (orig.modelScale ?? 1) ||
          JSON.stringify(orig.blocks) !== JSON.stringify(bp.blocks));
      if (changed) {
        targetBp = {
          ...bp,
          id: createUid('custom'),
          name: `${bp.name} 改`,
          isPreset: false,
          blocks: bp.blocks.map((b) => ({ ...b })),
        };
        handleSaveBlueprint(targetBp);
      }
    } else {
      handleSaveBlueprint(bp);
    }
    setPendingBattleShipId(targetBp.id);
    setAutoStartBattle(true);
    setMode('battle');
  };

  const handleEditInHangar = (shipId: string) => {
    const found = allShips.find((s) => s.id === shipId) ?? PRESET_SHIPS[0];
    setDraftShip({
      ...found,
      blocks: found.blocks.map((b) => ({ ...b })),
    });
    setMode('hangar');
  };

  const handleRecordMatch = (rec: MatchRecord) => {
    setHistory((prev) => {
      const next = [rec, ...prev].slice(0, 60);
      saveMatchHistory(next);
      return next;
    });
  };

  const handleImportFromMp = (bp: ShipBlueprint) => {
    if (Array.isArray(bp.customBlocks)) {
      for (const cb of bp.customBlocks) {
        handleSaveCustomBlock(cb);
      }
    }
    handleSaveBlueprint(bp);
  };

  const handleClearHistory = () => {
    setHistory([]);
    saveMatchHistory([]);
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-[#07090e] text-slate-100 overflow-hidden">
      {/* Clean 3-Zone Top Bar */}
      <header className="h-12 shrink-0 flex items-center justify-between gap-8 px-5 border-b border-[#1e293b] bg-[#0b0f17]">
        {/* Zone 1: Single-element brand wordmark */}
        <button
          onClick={() => setMode('battle')}
          className="font-display text-base font-bold tracking-wider text-slate-100 whitespace-nowrap shrink-0 hover:text-sky-300 transition-colors"
        >
          铝皮罐头大战
        </button>

        {/* Zone 2: Clean single-line navigation links */}
        <nav className="flex items-center gap-6 text-sm font-medium">
          {(
            [
              ['battle', '电子斗蛐蛐'],
              ['hangar', '机库设计'],
              ['multiplayer', '联机对战'],
              ['history', '战绩档案'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setMode(id)}
              className={`h-12 flex items-center border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                mode === id
                  ? 'border-sky-400 text-sky-300'
                  : 'border-transparent text-slate-400 hover:text-slate-100'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="flex items-center shrink-0">
          <button
            onClick={() => {
              if (mode === 'hangar') {
                handleLaunchFromHangar(draftShip);
              } else {
                setPendingBattleShipId(draftShip.id);
                setAutoStartBattle(true);
                setMode('battle');
              }
            }}
            className="px-4 py-1.5 text-xs font-semibold rounded bg-sky-500 text-slate-950 hover:bg-sky-400 transition-colors whitespace-nowrap shrink-0"
          >
            快速开战
          </button>
        </div>
      </header>

      {/* Main Workspace */}
      {mode === 'hangar' && (
        <ShipDesigner
          allShips={allShips}
          activeBlueprint={draftShip}
          customBlocks={customBlocks}
          onSaveCustomBlock={handleSaveCustomBlock}
          onDeleteCustomBlock={handleDeleteCustomBlock}
          onChangeBlueprint={setDraftShip}
          onSaveBlueprint={handleSaveBlueprint}
          onDeleteBlueprint={handleDeleteBlueprint}
          onLaunchBattle={handleLaunchFromHangar}
        />
      )}

      {mode === 'battle' && (
        <BattleView
          allShips={allShips}
          initialAlphaId={pendingBattleShipId}
          autoStart={autoStartBattle}
          onAutoStartConsumed={() => setAutoStartBattle(false)}
          onRecordMatch={handleRecordMatch}
          onEditInHangar={handleEditInHangar}
        />
      )}

      {mode === 'multiplayer' && (
        <MultiplayerView
          allShips={allShips}
          customBlocks={customBlocks}
          preferredShipId={draftShip.id}
          initialRoomCode={inviteRoomCode}
          onConsumeInviteCode={() => {
            setInviteRoomCode(null);
            try {
              const url = new URL(window.location.href);
              if (url.searchParams.has('room')) {
                url.searchParams.delete('room');
                window.history.replaceState({}, '', url.toString());
              }
            } catch {
              // ignore
            }
          }}
          onImportBlueprint={handleImportFromMp}
          onRecordMatch={handleRecordMatch}
        />
      )}

      {mode === 'history' && (
        <BattleLogView history={history} onClearHistory={handleClearHistory} />
      )}
    </div>
  );
}
