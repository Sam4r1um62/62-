import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BookOpen,
  BoxSelect,
  Copy,
  Download,
  Eraser,
  FlipVertical2,
  Lock,
  Pencil,
  Play,
  Plus,
  RotateCw,
  Save,
  Search,
  Share2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { soundEngine } from '../game/audio';
import {
  BLOCK_CATALOG,
  BLOCK_LIST,
  CATEGORY_META,
  getRoleTagsForBlocks,
  resolveBlockDef,
} from '../game/catalog';
import {
  ECCM_META,
  GUIDANCE_ADDON_META,
  NATION_LIST,
  NATIONS,
  PART_FACTION_META,
  SEEKER_META,
  SHIP_BUDGET_TEMPLATES,
  WORLD_LORE,
  canNationUsePart,
  formatCost,
  getPartRelation,
} from '../game/factions';
import { decodeBlueprintCode, encodeBlueprintCode } from '../game/presets';
import {
  clampModelScale,
  computeShipStats,
  createUid,
  getBlockCost,
  mirrorRot,
  mirrorY,
  normalizeEccmModes,
  normalizeGuidanceModes,
  normalizeSeekers,
} from '../game/shipMath';
import {
  GRID_COLS,
  GRID_ROWS,
  type BlockCategory,
  type BlockId,
  type CustomBlockDef,
  type GuidanceAddon,
  type MissileEccm,
  type MissileSeeker,
  type NationId,
  type PlacedBlock,
  type ShipBlueprint,
} from '../game/types';
import { BlockIcon } from './BlockIcon';
import { CustomBlockModal } from './CustomBlockModal';
import { ShipCanvasEditor } from './ShipCanvasEditor';

interface ShipDesignerProps {
  allShips: ShipBlueprint[];
  activeBlueprint: ShipBlueprint;
  customBlocks: CustomBlockDef[];
  onSaveCustomBlock: (def: CustomBlockDef) => void;
  onDeleteCustomBlock: (id: string) => void;
  onChangeBlueprint: (bp: ShipBlueprint) => void;
  onSaveBlueprint: (bp: ShipBlueprint) => void;
  onDeleteBlueprint: (id: string) => void;
  onLaunchBattle: (bp: ShipBlueprint) => void;
}

type OriginFilter = 'usable' | 'neutral' | 'own' | 'ally' | 'all';

const SEEKER_KEYS: MissileSeeker[] = ['ir', 'arh', 'sarh'];
const ADDON_KEYS: GuidanceAddon[] = ['ins', 'datalink', 'hoj'];
const ECCM_KEYS: MissileEccm[] = ['narrow_fov', 'gate_off', 'sidelobe', 'doppler_filter', 'fpa'];

export function ShipDesigner({
  allShips,
  activeBlueprint,
  customBlocks,
  onSaveCustomBlock,
  onDeleteCustomBlock,
  onChangeBlueprint,
  onSaveBlueprint,
  onDeleteBlueprint,
  onLaunchBattle,
}: ShipDesignerProps) {
  const [category, setCategory] = useState<BlockCategory | 'all'>('weapon');
  const [originFilter, setOriginFilter] = useState<OriginFilter>('usable');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [shipBudgetId, setShipBudgetId] = useState<string>('unlimited');
  const [showLore, setShowLore] = useState<boolean>(false);

  const [brushBlockId, setBrushBlockId] = useState<BlockId>('autocannon');
  const [brushCustomBlockId, setBrushCustomBlockId] = useState<string | undefined>(undefined);
  const [brushRot, setBrushRot] = useState<number>(0);
  const [tool, setTool] = useState<'place' | 'erase' | 'select'>('place');
  const [mirror, setMirror] = useState<boolean>(true);
  const [zoomPx, setZoomPx] = useState<number>(18);
  const [selectedUids, setSelectedUids] = useState<Set<string>>(new Set());
  const [toast, setToast] = useState<string | null>(null);
  const [editingCustomBlock, setEditingCustomBlock] = useState<CustomBlockDef | null | 'new'>(null);
  const [showImportCode, setShowImportCode] = useState(false);
  const [importCodeText, setImportCodeText] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const fitRef = useRef<(() => void) | null>(null);
  const zoomStepRef = useRef<((delta: number) => void) | null>(null);

  const activeNation: NationId = activeBlueprint.nation ?? 'free';
  const nationMeta = NATIONS[activeNation];

  const mergedCustomBlocks = useMemo(() => {
    const map = new Map<string, CustomBlockDef>();
    for (const c of activeBlueprint.customBlocks ?? []) map.set(c.id, c);
    for (const c of customBlocks) map.set(c.id, c);
    return Array.from(map.values());
  }, [activeBlueprint.customBlocks, customBlocks]);

  const modelScale = clampModelScale(activeBlueprint.modelScale);

  const stats = useMemo(
    () => computeShipStats(activeBlueprint, mergedCustomBlocks),
    [activeBlueprint, mergedCustomBlocks],
  );

  // Selected blocks list (keep valid UIDs only)
  const selectedBlocks = useMemo(
    () => activeBlueprint.blocks.filter((b) => selectedUids.has(b.uid)),
    [activeBlueprint.blocks, selectedUids],
  );
  const primarySelectedBlock = selectedBlocks.length === 1 ? selectedBlocks[0] : null;
  const selectedGuidedBlocks = useMemo(
    () =>
      selectedBlocks.filter((b) => {
        const def = resolveBlockDef(b.blockId, b.customBlockId, mergedCustomBlocks);
        return def.weaponKind === 'guided';
      }),
    [selectedBlocks, mergedCustomBlocks],
  );

  const disconnectedSet = useMemo(
    () => new Set(stats.disconnectedUids),
    [stats.disconnectedUids],
  );

  const restrictedBlockCount = useMemo(() => {
    let n = 0;
    for (const b of activeBlueprint.blocks) {
      if (b.blockId === 'custom') continue;
      const def = BLOCK_CATALOG[b.blockId];
      if (def && !canNationUsePart(activeNation, def.faction)) n += 1;
    }
    return n;
  }, [activeBlueprint.blocks, activeNation]);

  const blockMap = useMemo(() => {
    const m = new Map<string, PlacedBlock>();
    for (const b of activeBlueprint.blocks) m.set(`${b.gx},${b.gy}`, b);
    return m;
  }, [activeBlueprint.blocks]);

  const budgetTemplate = useMemo(
    () => SHIP_BUDGET_TEMPLATES.find((t) => t.id === shipBudgetId) ?? SHIP_BUDGET_TEMPLATES[0],
    [shipBudgetId],
  );
  const overBudget = budgetTemplate.limit > 0 && stats.totalCost > budgetTemplate.limit;

  const bundleBlueprint = (bp: ShipBlueprint): ShipBlueprint => {
    const usedIds = new Set(
      bp.blocks.filter((b) => b.blockId === 'custom' && b.customBlockId).map((b) => b.customBlockId!),
    );
    const bundled = mergedCustomBlocks.filter((c) => usedIds.has(c.id));
    return {
      ...bp,
      nation: bp.nation ?? 'free',
      canvasCols: GRID_COLS,
      canvasRows: GRID_ROWS,
      modelScale: clampModelScale(bp.modelScale),
      customBlocks: bundled,
    };
  };

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2400);
  };

  // Clear stale selection if blocks removed externally
  useEffect(() => {
    setSelectedUids((prev) => {
      if (prev.size === 0) return prev;
      const alive = new Set(activeBlueprint.blocks.map((b) => b.uid));
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (alive.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [activeBlueprint.blocks]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        if (selectedBlocks.length > 0) {
          rotateSelectedBlocks();
        } else {
          setBrushRot((r) => (r + 1) % 4);
        }
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedBlocks.length > 0) {
          e.preventDefault();
          deleteSelectedBlocks();
        }
      } else if (e.key === 'Escape') {
        setSelectedUids(new Set());
      } else if (selectedBlocks.length > 0) {
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          nudgeSelectedBlocks(0, -1);
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          nudgeSelectedBlocks(0, 1);
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          nudgeSelectedBlocks(-1, 0);
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          nudgeSelectedBlocks(1, 0);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const handleSelectPalette = (id: BlockId, customId?: string) => {
    if (id !== 'custom') {
      const def = BLOCK_CATALOG[id];
      if (def && !canNationUsePart(activeNation, def.faction)) {
        const pf = PART_FACTION_META[def.faction];
        showToast(`当前国家「${nationMeta.name}」无法使用 ${pf.label} 部件`);
        return;
      }
    }
    setBrushBlockId(id);
    setBrushCustomBlockId(customId);
    const def =
      id === 'custom' && customId
        ? resolveBlockDef('custom', customId, mergedCustomBlocks)
        : BLOCK_CATALOG[id];
    setBrushRot(def.defaultRot);
    setTool('place');
    setSelectedUids(new Set());
  };

  const applyCellAction = (gx: number, gy: number, forceErase = false, isDrag = false) => {
    soundEngine.unlock();
    const key = `${gx},${gy}`;
    const existing = blockMap.get(key);

    if (forceErase || tool === 'erase') {
      if (!existing) return;
      const toRemove = new Set([key]);
      if (mirror) {
        const my = mirrorY(gy);
        if (my !== gy) {
          const mBlock = blockMap.get(`${gx},${my}`);
          if (mBlock && mBlock.blockId !== 'core') toRemove.add(`${gx},${my}`);
        }
      }
      const next = activeBlueprint.blocks.filter((b) => !toRemove.has(`${b.gx},${b.gy}`));
      onChangeBlueprint({ ...activeBlueprint, blocks: next });
      soundEngine.playSnap();
      return;
    }

    if (existing) {
      if (!isDrag) setSelectedUids(new Set([existing.uid]));
      return;
    }

    if (
      brushBlockId === 'core' &&
      activeBlueprint.blocks.some((b) => b.blockId === 'core')
    ) {
      showToast('只能安装 1 个指挥核心舱');
      return;
    }

    if (brushBlockId === 'custom' && !brushCustomBlockId) {
      showToast('请先选择或新建一个自定义结构');
      return;
    }

    const def = resolveBlockDef(brushBlockId, brushCustomBlockId, mergedCustomBlocks);
    if (brushBlockId !== 'custom' && !canNationUsePart(activeNation, def.faction)) {
      showToast(`「${nationMeta.name}」条约禁止安装该归属部件`);
      return;
    }

    const nextBlocks = [...activeBlueprint.blocks];
    const primary: PlacedBlock = {
      uid: createUid('b'),
      blockId: brushBlockId,
      ...(brushBlockId === 'custom' && brushCustomBlockId ? { customBlockId: brushCustomBlockId } : {}),
      gx,
      gy,
      rot: def.rotatable ? brushRot : def.defaultRot,
      paramValue: def.param?.defaultValue,
    };
    nextBlocks.push(primary);

    if (mirror && brushBlockId !== 'core') {
      const my = mirrorY(gy);
      if (my !== gy && !blockMap.has(`${gx},${my}`)) {
        nextBlocks.push({
          uid: createUid('b'),
          blockId: brushBlockId,
          ...(brushBlockId === 'custom' && brushCustomBlockId ? { customBlockId: brushCustomBlockId } : {}),
          gx,
          gy: my,
          rot: def.rotatable ? mirrorRot(brushRot) : def.defaultRot,
          paramValue: def.param?.defaultValue,
        });
      }
    }

    onChangeBlueprint({ ...activeBlueprint, blocks: nextBlocks });
    if (!isDrag) setSelectedUids(new Set([primary.uid]));
    soundEngine.playSnap();
  };

  // Batch helpers
  const expandWithMirror = (targets: PlacedBlock[]): Set<string> => {
    const out = new Set<string>(targets.map((b) => b.uid));
    if (!mirror || targets.length > 1) return out;
    const t = targets[0];
    const my = mirrorY(t.gy);
    for (const b of activeBlueprint.blocks) {
      if (
        b.gx === t.gx &&
        b.gy === my &&
        b.blockId === t.blockId &&
        b.customBlockId === t.customBlockId
      ) {
        out.add(b.uid);
      }
    }
    return out;
  };

  const rotateSelectedBlocks = () => {
    if (selectedBlocks.length === 0) return;
    let changed = false;
    const next = activeBlueprint.blocks.map((b) => {
      if (!selectedUids.has(b.uid)) return b;
      const def = resolveBlockDef(b.blockId, b.customBlockId, mergedCustomBlocks);
      if (!def.rotatable) return b;
      changed = true;
      return { ...b, rot: (b.rot + 1) % 4 };
    });
    if (changed) {
      onChangeBlueprint({ ...activeBlueprint, blocks: next });
      soundEngine.playSnap();
    }
  };

  const deleteSelectedBlocks = () => {
    if (selectedBlocks.length === 0) return;
    const removeUids = new Set<string>();
    for (const b of selectedBlocks) {
      if (b.blockId !== 'core') removeUids.add(b.uid);
    }
    if (removeUids.size === 0) {
      showToast('指挥核心舱不可批量删除');
      return;
    }
    const next = activeBlueprint.blocks.filter((b) => !removeUids.has(b.uid));
    onChangeBlueprint({ ...activeBlueprint, blocks: next });
    setSelectedUids(new Set());
    soundEngine.playSnap();
    showToast(`已移除 ${removeUids.size} 个部件`);
  };

  const nudgeSelectedBlocks = (dx: number, dy: number) => {
    if (selectedBlocks.length === 0) return;
    const selSet = new Set(selectedBlocks.map((b) => b.uid));
    const staticCoords = new Set<string>();
    for (const b of activeBlueprint.blocks) {
      if (!selSet.has(b.uid)) staticCoords.add(`${b.gx},${b.gy}`);
    }
    for (const b of selectedBlocks) {
      const nx = b.gx + dx;
      const ny = b.gy + dy;
      if (nx < 0 || nx >= GRID_COLS || ny < 0 || ny >= GRID_ROWS) {
        showToast('已到达画布边界');
        return;
      }
      if (staticCoords.has(`${nx},${ny}`)) {
        showToast('目标格位已被其他部件占用');
        return;
      }
    }
    const next = activeBlueprint.blocks.map((b) =>
      selSet.has(b.uid) ? { ...b, gx: b.gx + dx, gy: b.gy + dy } : b,
    );
    onChangeBlueprint({ ...activeBlueprint, blocks: next });
    soundEngine.playSnap();
  };

  const selectSameType = () => {
    if (!primarySelectedBlock) return;
    const matches = activeBlueprint.blocks
      .filter(
        (b) =>
          b.blockId === primarySelectedBlock.blockId &&
          b.customBlockId === primarySelectedBlock.customBlockId,
      )
      .map((b) => b.uid);
    setSelectedUids(new Set(matches));
    showToast(`已选中全部同类部件（${matches.length} 个）`);
  };

  const updateSelectedParam = (value: number) => {
    if (selectedBlocks.length === 0) return;
    const targetUids = expandWithMirror(selectedBlocks);
    const refDef = resolveBlockDef(
      selectedBlocks[0].blockId,
      selectedBlocks[0].customBlockId,
      mergedCustomBlocks,
    );
    const refKey = refDef.param?.key;
    const next = activeBlueprint.blocks.map((b) => {
      if (!targetUids.has(b.uid)) return b;
      const def = resolveBlockDef(b.blockId, b.customBlockId, mergedCustomBlocks);
      if (def.param?.key !== refKey) return b;
      return { ...b, paramValue: value };
    });
    onChangeBlueprint({ ...activeBlueprint, blocks: next });
  };

  const toggleGuidanceForSelected = (addon: GuidanceAddon | 'clear') => {
    if (selectedGuidedBlocks.length === 0) return;
    const targetUids = expandWithMirror(selectedGuidedBlocks);
    const sample = selectedGuidedBlocks[0];
    const sampleDef = resolveBlockDef(sample.blockId, sample.customBlockId, mergedCustomBlocks);
    const sampleModes = normalizeGuidanceModes(
      sample.guidanceModes,
      sample.guidanceMode ?? sampleDef.defaultGuidanceModes?.[0],
    );
    const enable = addon !== 'clear' && !sampleModes.includes(addon);

    const next = activeBlueprint.blocks.map((b) => {
      if (!targetUids.has(b.uid)) return b;
      const def = resolveBlockDef(b.blockId, b.customBlockId, mergedCustomBlocks);
      if (def.weaponKind !== 'guided') return b;
      const cur =
        b.guidanceModes !== undefined || b.guidanceMode !== undefined
          ? normalizeGuidanceModes(b.guidanceModes, b.guidanceMode)
          : normalizeGuidanceModes(def.defaultGuidanceModes);
      let nextModes: GuidanceAddon[];
      if (addon === 'clear') {
        nextModes = [];
      } else if (enable) {
        nextModes = cur.includes(addon) ? cur : [...cur, addon];
      } else {
        nextModes = cur.filter((m) => m !== addon);
      }
      return {
        ...b,
        guidanceModes: nextModes,
        guidanceMode: nextModes[0] ?? 'none',
      };
    });
    onChangeBlueprint({ ...activeBlueprint, blocks: next });
    soundEngine.playSnap();
  };

  const toggleSeekerForSelected = (seeker: MissileSeeker) => {
    if (selectedGuidedBlocks.length === 0) return;
    const targetUids = expandWithMirror(selectedGuidedBlocks);
    const sample = selectedGuidedBlocks[0];
    const sampleDef = resolveBlockDef(sample.blockId, sample.customBlockId, mergedCustomBlocks);
    const sampleSeekers = normalizeSeekers(
      sample.seekers,
      sampleDef.defaultSeekers?.[0] ?? sampleDef.missileSeeker,
    );
    const enable = !sampleSeekers.includes(seeker);

    const next = activeBlueprint.blocks.map((b) => {
      if (!targetUids.has(b.uid)) return b;
      const def = resolveBlockDef(b.blockId, b.customBlockId, mergedCustomBlocks);
      if (def.weaponKind !== 'guided') return b;
      const cur =
        b.seekers && b.seekers.length > 0
          ? normalizeSeekers(b.seekers)
          : normalizeSeekers(def.defaultSeekers, def.missileSeeker);
      let nextSeekers: MissileSeeker[];
      if (enable) {
        nextSeekers = cur.includes(seeker) ? cur : [...cur, seeker];
      } else {
        nextSeekers = cur.filter((s) => s !== seeker);
        if (nextSeekers.length === 0) nextSeekers = [cur[0]];
      }
      return { ...b, seekers: nextSeekers };
    });
    onChangeBlueprint({ ...activeBlueprint, blocks: next });
    soundEngine.playSnap();
  };

  const toggleEccmForSelected = (eccm: MissileEccm | 'clear') => {
    if (selectedGuidedBlocks.length === 0) return;
    const targetUids = expandWithMirror(selectedGuidedBlocks);
    const sample = selectedGuidedBlocks[0];
    const sampleDef = resolveBlockDef(sample.blockId, sample.customBlockId, mergedCustomBlocks);
    const sampleEccm = normalizeEccmModes(sample.eccmModes, sampleDef.defaultEccm);
    const enable = eccm !== 'clear' && !sampleEccm.includes(eccm);

    const next = activeBlueprint.blocks.map((b) => {
      if (!targetUids.has(b.uid)) return b;
      const def = resolveBlockDef(b.blockId, b.customBlockId, mergedCustomBlocks);
      if (def.weaponKind !== 'guided') return b;
      const cur = normalizeEccmModes(b.eccmModes, def.defaultEccm);
      let nextEccm: MissileEccm[];
      if (eccm === 'clear') {
        nextEccm = [];
      } else if (enable) {
        nextEccm = cur.includes(eccm) ? cur : [...cur, eccm];
      } else {
        nextEccm = cur.filter((m) => m !== eccm);
      }
      return { ...b, eccmModes: nextEccm };
    });
    onChangeBlueprint({ ...activeBlueprint, blocks: next });
    soundEngine.playSnap();
  };

  const handleDuplicate = () => {
    const copy = bundleBlueprint({
      ...activeBlueprint,
      id: createUid('custom'),
      name: `${activeBlueprint.name.replace(/ 改$/, '')} 改`,
      isPreset: false,
      nation: activeNation,
      blocks: activeBlueprint.blocks.map((b) => ({ ...b, uid: createUid('b') })),
    });
    onSaveBlueprint(copy);
    onChangeBlueprint(copy);
    showToast('已复制为自定义蓝图');
  };

  const handleNewBlank = () => {
    const fresh: ShipBlueprint = {
      id: createUid('custom'),
      name: '新建铝皮罐头',
      role: '自定义设计',
      summary: '从核心舱开始自由拼装',
      isPreset: false,
      nation: activeNation,
      shipClass: 'custom',
      accent: nationMeta.accent,
      aiStyle: 'balanced',
      canvasCols: GRID_COLS,
      canvasRows: GRID_ROWS,
      modelScale: 1,
      blocks: [
        {
          uid: createUid('b'),
          blockId: 'core',
          gx: Math.floor(GRID_COLS / 2),
          gy: Math.floor(GRID_ROWS / 2),
          rot: 0,
        },
      ],
    };
    onChangeBlueprint(fresh);
    setSelectedUids(new Set([fresh.blocks[0].uid]));
    showToast('已新建空白船体');
  };

  const handleSave = () => {
    if (activeBlueprint.isPreset) {
      handleDuplicate();
      return;
    }
    onSaveBlueprint(bundleBlueprint(activeBlueprint));
    showToast('已保存至本地船坞');
  };

  const handleExport = () => {
    const bundled = bundleBlueprint(activeBlueprint);
    const blob = new Blob([JSON.stringify(bundled, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeBlueprint.name || 'ship'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyShareCode = async () => {
    const code = encodeBlueprintCode(bundleBlueprint(activeBlueprint));
    try {
      await navigator.clipboard.writeText(code);
      showToast('已复制蓝图分享码，可直接发给好友导入');
    } catch {
      setImportCodeText(code);
      setShowImportCode(true);
    }
  };

  const handleImportCodeSubmit = () => {
    const parsed = decodeBlueprintCode(importCodeText);
    if (!parsed) {
      showToast('分享码无效，请检查是否完整复制');
      return;
    }
    if (Array.isArray(parsed.customBlocks)) {
      for (const cb of parsed.customBlocks) onSaveCustomBlock(cb);
    }
    onSaveBlueprint(parsed);
    onChangeBlueprint(parsed);
    setShowImportCode(false);
    setImportCodeText('');
    showToast(`已导入蓝图「${parsed.name}」`);
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const raw = String(reader.result);
        const parsed = decodeBlueprintCode(raw) ?? (JSON.parse(raw) as ShipBlueprint);
        if (parsed && Array.isArray(parsed.blocks)) {
          if (Array.isArray(parsed.customBlocks)) {
            for (const cb of parsed.customBlocks) onSaveCustomBlock(cb);
          }
          const imported: ShipBlueprint = {
            ...parsed,
            id: createUid('custom'),
            nation: parsed.nation ?? 'free',
            isPreset: false,
          };
          onSaveBlueprint(imported);
          onChangeBlueprint(imported);
          showToast('已导入蓝图');
        }
      } catch {
        showToast('蓝图文件格式无效');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  // Palette filtering: category + origin + roleTag + search
  const categoryPool = useMemo(
    () =>
      category === 'all'
        ? BLOCK_LIST
        : BLOCK_LIST.filter((b) => b.category === category),
    [category],
  );

  const availableRoleTags = useMemo(
    () => getRoleTagsForBlocks(categoryPool),
    [categoryPool],
  );

  useEffect(() => {
    if (roleFilter !== 'all' && !availableRoleTags.includes(roleFilter)) {
      setRoleFilter('all');
    }
  }, [availableRoleTags, roleFilter]);

  const filteredBlocks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return categoryPool.filter((def) => {
      const rel = getPartRelation(activeNation, def.faction);
      if (originFilter === 'usable' && rel === 'locked') return false;
      if (originFilter === 'neutral' && rel !== 'neutral') return false;
      if (originFilter === 'own' && rel !== 'own') return false;
      if (originFilter === 'ally' && rel !== 'ally') return false;
      if (roleFilter !== 'all' && def.roleTag !== roleFilter) return false;
      if (q) {
        const hay = `${def.name} ${def.shortName} ${def.series ?? ''} ${def.roleTag} ${def.description}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [activeNation, categoryPool, originFilter, roleFilter, searchQuery]);

  const filteredCustoms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return mergedCustomBlocks.filter((cb) => {
      if (category !== 'all' && (cb.category ?? 'structure') !== category) return false;
      if (q && !cb.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [category, mergedCustomBlocks, searchQuery]);

  const radarValues = [
    { label: '火力', val: Math.min(1, stats.estimatedDps / 340) },
    { label: '装甲', val: Math.min(1, stats.totalHp / 4200) },
    { label: 'Δv', val: Math.min(1, stats.deltaV / 6800) },
    { label: '机动', val: Math.min(1, (stats.forwardAccel * 0.65 + stats.turnRateDeg * 0.08) / 14) },
    { label: '散热', val: Math.min(1, (stats.coolingOpen + stats.heatCap * 0.14) / 120) },
    { label: '隐身', val: Math.min(1, Math.max(0.08, 1 - stats.irIdleClosed / 145)) },
  ];

  // Grouped preset options by nation
  const presetGroups = useMemo(() => {
    const presets = allShips.filter((s) => s.isPreset);
    const groups: Array<{ label: string; ships: ShipBlueprint[] }> = [];
    for (const nm of NATION_LIST) {
      const ships = presets.filter((s) => s.nation === nm.id);
      if (ships.length > 0) {
        groups.push({ label: `${nm.name} · ${nm.seriesName}`, ships });
      }
    }
    return groups;
  }, [allShips]);

  return (
    <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[316px_1fr_340px] bg-[#07090e] overflow-hidden">
      {/* LEFT PANEL: Ship Library, Nation & Filtered Brick Palette */}
      <aside className="flex flex-col min-h-0 border-r border-[#1e293b] bg-[#0b0f17] overflow-hidden">
        {/* Ship Selector & Nation */}
        <div className="p-3 border-b border-[#1e293b] space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">舰船蓝图</span>
            <div className="flex items-center gap-0.5">
              <button
                onClick={handleNewBlank}
                className="px-2 py-0.5 text-[11px] text-slate-300 hover:text-white hover:bg-slate-800 rounded transition-colors whitespace-nowrap"
              >
                新建
              </button>
              <button onClick={handleDuplicate} title="复制蓝图" className="p-1 text-slate-400 hover:text-white hover:bg-slate-800 rounded">
                <Copy className="w-3.5 h-3.5" />
              </button>
              <button onClick={handleCopyShareCode} title="复制离线分享码" className="p-1 text-sky-400 hover:text-sky-200 hover:bg-slate-800 rounded">
                <Share2 className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => {
                  setImportCodeText('');
                  setShowImportCode(true);
                }}
                title="粘贴分享码导入"
                className="px-1.5 py-0.5 text-[10px] text-slate-400 hover:text-white hover:bg-slate-800 rounded"
              >
                码
              </button>
              <button onClick={handleExport} title="导出 JSON" className="p-1 text-slate-400 hover:text-white hover:bg-slate-800 rounded">
                <Download className="w-3.5 h-3.5" />
              </button>
              <button onClick={() => fileInputRef.current?.click()} title="导入 JSON" className="p-1 text-slate-400 hover:text-white hover:bg-slate-800 rounded">
                <Upload className="w-3.5 h-3.5" />
              </button>
              <input ref={fileInputRef} type="file" accept="application/json" onChange={handleImportFile} className="hidden" />
            </div>
          </div>

          <select
            value={activeBlueprint.id}
            onChange={(e) => {
              const found = allShips.find((s) => s.id === e.target.value);
              if (found) {
                onChangeBlueprint({
                  ...found,
                  nation: found.nation ?? 'free',
                  blocks: found.blocks.map((b) => ({ ...b })),
                });
                setSelectedUids(new Set());
              }
            }}
            className="w-full px-2.5 py-1.5 text-xs bg-[#111827] border border-[#243044] rounded text-slate-100 focus:outline-none focus:border-sky-400"
          >
            {presetGroups.map((g) => (
              <optgroup key={g.label} label={g.label}>
                {g.ships.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {s.role}
                  </option>
                ))}
              </optgroup>
            ))}
            {allShips.some((s) => !s.isPreset) && (
              <optgroup label="我的自定义设计">
                {allShips
                  .filter((s) => !s.isPreset)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      [{NATIONS[s.nation ?? 'free'].shortName}] {s.name} · {s.role}
                    </option>
                  ))}
              </optgroup>
            )}
          </select>

          {/* Ship Name + Delete */}
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={activeBlueprint.name}
              onChange={(e) => onChangeBlueprint({ ...activeBlueprint, name: e.target.value })}
              disabled={activeBlueprint.isPreset}
              placeholder="输入舰名"
              className="flex-1 min-w-0 px-2 py-1 text-xs bg-[#0f141d] border border-[#1e293b] rounded text-slate-100 disabled:text-slate-400 focus:outline-none focus:border-sky-400"
            />
            {!activeBlueprint.isPreset && (
              <button
                onClick={() => onDeleteBlueprint(activeBlueprint.id)}
                title="删除自定义蓝图"
                className="p-1.5 text-rose-400 hover:bg-rose-500/15 rounded"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Nation selector + Lore button */}
          <div className="flex items-center gap-1.5">
            <select
              value={activeNation}
              onChange={(e) => {
                const nextNation = e.target.value as NationId;
                onChangeBlueprint({ ...activeBlueprint, nation: nextNation });
                showToast(`已切换为「${NATIONS[nextNation].name}」（${NATIONS[nextNation].bloc}）`);
              }}
              aria-label="选择国家"
              className="flex-1 min-w-0 px-2 py-1 text-xs bg-[#111827] border border-[#243044] rounded text-slate-100 focus:outline-none focus:border-sky-400"
            >
              {NATION_LIST.map((nm) => (
                <option key={nm.id} value={nm.id}>
                  国家: {nm.name}（{nm.seriesName}）
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setShowLore(true)}
              className="px-2 py-1 text-[11px] rounded border border-[#243044] bg-[#111827] text-slate-300 hover:border-sky-400 flex items-center gap-1 shrink-0"
              title="查看世界观与盟国关系"
            >
              <BookOpen className="w-3 h-3" />
              剧情
            </button>
          </div>

          {/* Compact Ally readout */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-slate-400">
            <span style={{ color: nationMeta.accent }} className="font-semibold">
              {nationMeta.bloc}
            </span>
            <span>
              {activeNation === 'intl'
                ? '仅限无归属通用件'
                : activeNation === 'free'
                  ? '全系列无限制'
                  : `盟国: ${nationMeta.allies.map((a) => PART_FACTION_META[a].short).join('/')}`}
            </span>
          </div>
        </div>

        {/* Category Tabs */}
        <div className="grid grid-cols-4 gap-1 p-2 border-b border-[#1e293b] bg-[#0d131d]">
          <button
            onClick={() => setCategory('all')}
            className={`px-1.5 py-1 text-[11px] font-medium rounded transition-colors ${
              category === 'all'
                ? 'bg-sky-500/20 text-sky-300 border border-sky-400/50'
                : 'text-slate-400 border border-transparent hover:text-slate-200 hover:bg-slate-800/60'
            }`}
          >
            全部
          </button>
          {CATEGORY_META.map((cat) => (
            <button
              key={cat.id}
              onClick={() => setCategory(cat.id)}
              className={`px-1.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                category === cat.id
                  ? 'bg-sky-500/20 text-sky-300 border border-sky-400/50'
                  : 'text-slate-400 border border-transparent hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              {cat.short}
            </button>
          ))}
        </div>

        {/* Search + Origin + Role Filters */}
        <div className="p-2 border-b border-[#1e293b] bg-[#0a0f18] space-y-1.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜索部件名、系列、作用…"
              className="w-full pl-7 pr-6 py-1 text-xs bg-[#111827] border border-[#243044] rounded text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-200"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <select
              value={originFilter}
              onChange={(e) => setOriginFilter(e.target.value as OriginFilter)}
              aria-label="归属筛选"
              className="px-2 py-1 text-[11px] bg-[#111827] border border-[#243044] rounded text-slate-200 focus:outline-none focus:border-sky-400"
            >
              <option value="usable">归属: 全部可用</option>
              <option value="neutral">归属: 无归属通用</option>
              <option value="own">归属: 本国系列</option>
              <option value="ally">归属: 盟国系列</option>
              <option value="all">归属: 显示全部(含锁定)</option>
            </select>
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              aria-label="作用筛选"
              className="px-2 py-1 text-[11px] bg-[#111827] border border-[#243044] rounded text-slate-200 focus:outline-none focus:border-sky-400"
            >
              <option value="all">作用: 全部</option>
              {availableRoleTags.map((tag) => (
                <option key={tag} value={tag}>
                  {tag}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Brick Palette List */}
        <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
          {/* Custom block creator */}
          <div className="space-y-1.5 pb-2 mb-1.5 border-b border-[#1e293b]">
            <button
              type="button"
              onClick={() => setEditingCustomBlock('new')}
              className="w-full px-2 py-1.5 text-xs font-medium rounded border border-dashed border-sky-400/60 bg-sky-500/8 text-sky-300 hover:bg-sky-500/15 flex items-center justify-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              新建自定义积木
            </button>
            {filteredCustoms.map((cb) => {
              const active =
                tool === 'place' &&
                brushBlockId === 'custom' &&
                brushCustomBlockId === cb.id;
              return (
                <div
                  key={cb.id}
                  onClick={() => handleSelectPalette('custom', cb.id)}
                  className={`w-full p-2 rounded border transition-colors flex items-start gap-2 cursor-pointer ${
                    active
                      ? 'bg-sky-500/15 border-sky-400/80'
                      : 'bg-[#101622] border-[#1e293b] hover:border-slate-600'
                  }`}
                >
                  <div className="shrink-0 rounded bg-[#07090e] p-0.5 border border-[#1e293b]">
                    <BlockIcon blockId="custom" rot={0} size={32} customDef={cb} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-semibold text-sky-100 truncate">{cb.name}</span>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingCustomBlock(cb);
                          }}
                          className="p-0.5 text-slate-400 hover:text-sky-300 rounded"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteCustomBlock(cb.id);
                            if (brushCustomBlockId === cb.id) {
                              setBrushBlockId('frame');
                              setBrushCustomBlockId(undefined);
                            }
                          }}
                          className="p-0.5 text-slate-400 hover:text-rose-400 rounded"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                    <div className="mt-0.5 flex flex-wrap gap-x-2 text-[10px] font-mono-num text-slate-400">
                      <span>{cb.mass}t</span>
                      <span>HP {cb.hp}</span>
                      {cb.damage ? <span className="text-amber-400">伤{cb.damage}</span> : null}
                      {cb.thrust ? <span className="text-sky-400">推{cb.thrust}</span> : null}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {filteredBlocks.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">
              当前筛选下无匹配部件
            </div>
          ) : (
            filteredBlocks.map((def) => {
              const rel = getPartRelation(activeNation, def.faction);
              const locked = rel === 'locked';
              const active = tool === 'place' && brushBlockId === def.id;
              const pf = PART_FACTION_META[def.faction];
              return (
                <button
                  key={def.id}
                  onClick={() => handleSelectPalette(def.id)}
                  className={`w-full text-left p-2 rounded border transition-colors flex items-start gap-2 ${
                    locked
                      ? 'bg-[#0c1018] border-[#182130] opacity-50 hover:opacity-75'
                      : active
                        ? 'bg-sky-500/12 border-sky-400/70'
                        : 'bg-[#101622] border-[#1e293b] hover:border-slate-600'
                  }`}
                >
                  <div className="shrink-0 rounded bg-[#07090e] p-0.5 border border-[#1e293b]">
                    <BlockIcon blockId={def.id} rot={def.defaultRot} size={32} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-semibold text-slate-100 truncate">
                        {def.name}
                      </span>
                      <span className="text-[10px] font-mono-num text-amber-300/90 shrink-0">
                        {def.cost}Cr
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[10px]">
                      <span style={{ color: pf.color }} className="font-medium">
                        {def.series ?? '通用'}
                      </span>
                      <span className="text-slate-600">·</span>
                      <span className="text-slate-400">{def.roleTag}</span>
                      <span className="text-slate-600">·</span>
                      <span className="font-mono-num text-slate-500">{def.mass}t</span>
                      {locked && (
                        <span className="ml-auto inline-flex items-center gap-0.5 text-rose-400">
                          <Lock className="w-2.5 h-2.5" />
                          禁用
                        </span>
                      )}
                      {rel === 'ally' && (
                        <span className="ml-auto text-emerald-400/80">盟</span>
                      )}
                    </div>
                    <p className="mt-0.5 text-[10px] text-slate-400 leading-snug line-clamp-2">
                      {def.description}
                    </p>
                    <div className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-[10px] font-mono-num text-slate-500">
                      <span>HP {def.hp}</span>
                      {def.damage ? <span className="text-amber-400">伤 {def.damage}</span> : null}
                      {def.thrust ? <span className="text-sky-400">推 {def.thrust}</span> : null}
                      {def.cooling >= 2 ? <span className="text-emerald-400">散 {def.cooling}</span> : null}
                      {def.heatCap >= 40 ? <span className="text-indigo-400">热 {def.heatCap}</span> : null}
                      {def.powerGen > 0 ? <span className="text-purple-300">+{def.powerGen}MW</span> : null}
                      {def.radarCrossSection < 0 ? (
                        <span className="text-indigo-300">RCS {def.radarCrossSection}</span>
                      ) : null}
                      {def.rwrRange ? <span className="text-amber-300">RWR {def.rwrRange}</span> : null}
                      {def.towedDecoyHp ? <span className="text-purple-300">拖诱</span> : null}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* CENTER: Interactive 41x41 Brick Grid Canvas */}
      <main className="flex flex-col min-h-0 min-w-0 bg-[#07090e] relative overflow-hidden">
        {/* Workbench Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-[#1e293b] bg-[#0b0f17]">
          <div className="flex items-center gap-1">
            <button
              onClick={() => setTool('place')}
              className={`px-2.5 py-1.5 text-xs font-medium rounded border transition-colors whitespace-nowrap ${
                tool === 'place'
                  ? 'bg-sky-500/20 text-sky-200 border-sky-400/60'
                  : 'bg-[#111827] text-slate-400 border-[#243044] hover:text-slate-100'
              }`}
            >
              拼装
            </button>
            <button
              onClick={() => setTool('select')}
              className={`px-2.5 py-1.5 text-xs font-medium rounded border flex items-center gap-1 transition-colors whitespace-nowrap ${
                tool === 'select'
                  ? 'bg-sky-500/20 text-sky-200 border-sky-400/60'
                  : 'bg-[#111827] text-slate-400 border-[#243044] hover:text-slate-100'
              }`}
            >
              <BoxSelect className="w-3.5 h-3.5" />
              框选
            </button>
            <button
              onClick={() => setTool('erase')}
              className={`px-2.5 py-1.5 text-xs font-medium rounded border flex items-center gap-1 transition-colors whitespace-nowrap ${
                tool === 'erase'
                  ? 'bg-rose-500/20 text-rose-200 border-rose-400/60'
                  : 'bg-[#111827] text-slate-400 border-[#243044] hover:text-slate-100'
              }`}
            >
              <Eraser className="w-3.5 h-3.5" />
              拆除
            </button>
            <button
              onClick={() => setMirror((m) => !m)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded border flex items-center gap-1 transition-colors whitespace-nowrap ${
                mirror
                  ? 'bg-emerald-500/18 text-emerald-200 border-emerald-400/60'
                  : 'bg-[#111827] text-slate-400 border-[#243044] hover:text-slate-100'
              }`}
            >
              <FlipVertical2 className="w-3.5 h-3.5" />
              镜像
            </button>
            <button
              onClick={() => {
                if (selectedBlocks.length > 0) rotateSelectedBlocks();
                else setBrushRot((r) => (r + 1) % 4);
              }}
              className="px-2.5 py-1.5 text-xs font-medium rounded border bg-[#111827] text-slate-300 border-[#243044] hover:text-white flex items-center gap-1 whitespace-nowrap"
            >
              <RotateCw className="w-3.5 h-3.5" />
              旋转
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Budget readout + selector */}
            <div className={`flex items-center gap-1.5 px-2 py-1 rounded border text-[11px] font-mono-num ${
              overBudget
                ? 'border-rose-500/70 bg-rose-500/15 text-rose-200'
                : 'border-[#243044] bg-[#111827] text-amber-300'
            }`}>
              <select
                value={shipBudgetId}
                onChange={(e) => setShipBudgetId(e.target.value)}
                aria-label="单舰预算模板"
                className="bg-transparent text-slate-200 focus:outline-none text-[11px]"
              >
                {SHIP_BUDGET_TEMPLATES.map((t) => (
                  <option key={t.id} value={t.id} className="bg-[#111827]">
                    {t.label}
                  </option>
                ))}
              </select>
              <span className="border-l border-[#243044] pl-1.5">
                {formatCost(stats.totalCost)}
                {budgetTemplate.limit > 0 ? ` / ${budgetTemplate.limit}` : ''}
              </span>
            </div>

            {/* Model Scale */}
            <div className="flex items-center gap-1.5 px-2 py-1 rounded border border-[#243044] bg-[#111827]">
              <span className="text-[11px] text-slate-400">缩放</span>
              <input
                type="range"
                min={0.35}
                max={2.5}
                step={0.05}
                value={modelScale}
                onChange={(e) =>
                  onChangeBlueprint({ ...activeBlueprint, modelScale: Number(e.target.value) })
                }
                className="eng-slider w-16"
              />
              <span className="font-mono-num text-[11px] text-sky-300 w-8 text-right">
                {modelScale.toFixed(2)}×
              </span>
            </div>

            <select
              value={activeBlueprint.aiStyle ?? 'balanced'}
              onChange={(e) =>
                onChangeBlueprint({
                  ...activeBlueprint,
                  aiStyle: e.target.value as ShipBlueprint['aiStyle'],
                })
              }
              aria-label="AI战术倾向"
              className="px-2 py-1.5 text-xs bg-[#111827] border border-[#243044] rounded text-slate-200"
            >
              <option value="balanced">AI: 均衡</option>
              <option value="brawler">AI: 突击</option>
              <option value="sniper">AI: 狙击</option>
              <option value="missile">AI: 风筝</option>
              <option value="stealth">AI: 隐身</option>
            </select>

            <button
              onClick={handleSave}
              className="px-2.5 py-1.5 text-xs font-medium rounded border border-[#243044] bg-[#111827] text-slate-100 hover:bg-slate-800 flex items-center gap-1 whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5" />
              {activeBlueprint.isPreset ? '另存' : '保存'}
            </button>
            <button
              onClick={() => onLaunchBattle(bundleBlueprint(activeBlueprint))}
              disabled={!stats.valid}
              className="px-3 py-1.5 text-xs font-semibold rounded bg-sky-500 text-slate-950 hover:bg-sky-400 disabled:opacity-40 flex items-center gap-1 whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              出战
            </button>
          </div>
        </div>

        {/* Batch selection action strip */}
        {selectedBlocks.length > 0 && (
          <div className="px-3 py-1.5 border-b border-sky-500/35 bg-sky-500/10 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-sky-200 font-mono-num">
              <span>已选中 {selectedBlocks.length} 块</span>
              {primarySelectedBlock && (
                <button
                  type="button"
                  onClick={selectSameType}
                  className="px-2 py-0.5 text-[11px] rounded border border-sky-400/50 bg-[#0b0f17]/70 hover:bg-sky-500/20"
                >
                  选中同类
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedUids(new Set())}
                className="px-2 py-0.5 text-[11px] rounded border border-[#243044] bg-[#0b0f17]/70 text-slate-300 hover:text-white"
              >
                取消选择
              </button>
            </div>
            <div className="flex items-center gap-1">
              <button onClick={() => nudgeSelectedBlocks(-1, 0)} title="左移" className="p-1 rounded border border-[#243044] bg-[#0b0f17] text-slate-200 hover:border-sky-400">
                <ArrowLeft className="w-3 h-3" />
              </button>
              <button onClick={() => nudgeSelectedBlocks(0, -1)} title="上移" className="p-1 rounded border border-[#243044] bg-[#0b0f17] text-slate-200 hover:border-sky-400">
                <ArrowUp className="w-3 h-3" />
              </button>
              <button onClick={() => nudgeSelectedBlocks(0, 1)} title="下移" className="p-1 rounded border border-[#243044] bg-[#0b0f17] text-slate-200 hover:border-sky-400">
                <ArrowDown className="w-3 h-3" />
              </button>
              <button onClick={() => nudgeSelectedBlocks(1, 0)} title="右移" className="p-1 rounded border border-[#243044] bg-[#0b0f17] text-slate-200 hover:border-sky-400">
                <ArrowRight className="w-3 h-3" />
              </button>
              <button onClick={rotateSelectedBlocks} className="ml-1 px-2 py-0.5 text-[11px] rounded border border-[#243044] bg-[#0b0f17] text-slate-200 hover:border-sky-400">
                批量旋转
              </button>
              <button onClick={deleteSelectedBlocks} className="px-2 py-0.5 text-[11px] rounded border border-rose-500/50 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25">
                批量拆除
              </button>
            </div>
          </div>
        )}

        {/* Viewport status strip */}
        <div className="px-3 py-1 border-b border-[#151e2c] bg-[#0a0f18] flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
          <span className="font-mono-num">
            {GRID_COLS}×{GRID_ROWS} · 格位 {stats.totalBlocks} · 连通 {stats.connectedCount}/{stats.totalBlocks} · 半径 {Math.round(stats.boundingRadius)}m · 质心 ({stats.comX.toFixed(1)}, {stats.comY.toFixed(1)})
          </span>
          <div className="flex items-center gap-1">
            <button onClick={() => zoomStepRef.current?.(-4)} className="px-1.5 py-0.5 rounded border border-[#243044] bg-[#111827] hover:border-sky-400 text-slate-300">−</button>
            <span className="font-mono-num text-slate-300 w-9 text-center">{zoomPx}px</span>
            <button onClick={() => zoomStepRef.current?.(4)} className="px-1.5 py-0.5 rounded border border-[#243044] bg-[#111827] hover:border-sky-400 text-slate-300">+</button>
            <button onClick={() => fitRef.current?.()} className="px-1.5 py-0.5 rounded border border-[#243044] bg-[#111827] hover:border-sky-400 text-slate-400 hover:text-slate-200">适应</button>
          </div>
        </div>

        {/* Canvas */}
        <div className="flex-1 min-h-0 relative">
          <ShipCanvasEditor
            blocks={activeBlueprint.blocks}
            customBlocks={mergedCustomBlocks}
            brushBlockId={brushBlockId}
            brushCustomBlockId={brushCustomBlockId}
            brushRot={brushRot}
            tool={tool}
            mirror={mirror}
            selectedUids={selectedUids}
            disconnectedSet={disconnectedSet}
            comX={stats.comX}
            comY={stats.comY}
            onCellAction={applyCellAction}
            onSelectionChange={(next) => setSelectedUids(next)}
            onFitRef={fitRef}
            onZoomChange={setZoomPx}
            zoomStepRef={zoomStepRef}
          />
        </div>

        {/* Bottom hint & validation bar */}
        <div className="px-3 py-1 border-t border-[#151e2c] bg-[#0a0f18] text-[10px] text-slate-500 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
            <span>框选模式：拖拽多选 · Shift 增删 · 方向键平移</span>
            <span>滚轮缩放 · 空格拖拽视口 · Del 删除</span>
          </div>
          <div className="flex flex-wrap gap-2 text-[11px]">
            {restrictedBlockCount > 0 && (
              <span className="text-amber-300">
                ▲ 含 {restrictedBlockCount} 块非本国/盟国部件
              </span>
            )}
            {overBudget && (
              <span className="text-rose-400 font-medium">
                ▲ 超预算 +{formatCost(stats.totalCost - budgetTemplate.limit)}
              </span>
            )}
            {stats.errors.map((err, i) => (
              <span key={i} className="text-rose-400 font-medium">✖ {err}</span>
            ))}
          </div>
        </div>

        {toast && (
          <div className="fixed bottom-6 left-1/2 -translate-x-1/2 px-4 py-2 bg-[#111827] border border-sky-400/60 text-xs text-sky-100 rounded z-50">
            {toast}
          </div>
        )}
      </main>

      {/* RIGHT PANEL: Inspector (Single / Batch Missile ECCM & Seeker) + Metrics */}
      <aside className="flex flex-col min-h-0 border-l border-[#1e293b] bg-[#0b0f17] overflow-y-auto">
        <div className="p-3.5 border-b border-[#1e293b]">
          <div className="text-xs font-medium text-slate-400 mb-2">
            {selectedBlocks.length > 1
              ? `批量参数编辑（${selectedBlocks.length} 块）`
              : primarySelectedBlock
                ? '模块参数与导引配置'
                : '未选中模块'}
          </div>

          {selectedBlocks.length > 0 ? (() => {
            const first = selectedBlocks[0];
            const customDef =
              first.blockId === 'custom' && first.customBlockId
                ? mergedCustomBlocks.find((c) => c.id === first.customBlockId)
                : undefined;
            const firstDef = resolveBlockDef(first.blockId, first.customBlockId, mergedCustomBlocks, customDef);
            const allSameParamKey =
              Boolean(firstDef.param) &&
              selectedBlocks.every((b) => {
                const d = resolveBlockDef(b.blockId, b.customBlockId, mergedCustomBlocks);
                return d.param?.key === firstDef.param?.key;
              });
            const paramVal = first.paramValue ?? firstDef.param?.defaultValue ?? 1;

            // Guided summary for single or batch missile editing
            const guidedSample = selectedGuidedBlocks[0];
            const guidedDef = guidedSample
              ? resolveBlockDef(guidedSample.blockId, guidedSample.customBlockId, mergedCustomBlocks)
              : null;
            const activeSeekers = guidedSample && guidedDef
              ? guidedSample.seekers && guidedSample.seekers.length > 0
                ? normalizeSeekers(guidedSample.seekers)
                : normalizeSeekers(guidedDef.defaultSeekers, guidedDef.missileSeeker)
              : [];
            const activeAddons = guidedSample && guidedDef
              ? guidedSample.guidanceModes !== undefined || guidedSample.guidanceMode !== undefined
                ? normalizeGuidanceModes(guidedSample.guidanceModes, guidedSample.guidanceMode)
                : normalizeGuidanceModes(guidedDef.defaultGuidanceModes)
              : [];
            const activeEccm = guidedSample && guidedDef
              ? normalizeEccmModes(guidedSample.eccmModes, guidedDef.defaultEccm)
              : [];

            return (
              <div className="space-y-2.5">
                {primarySelectedBlock && (
                  <>
                    <div className="flex items-center gap-2.5">
                      <div className="p-1 bg-[#07090e] border border-[#1e293b] rounded">
                        <BlockIcon
                          blockId={primarySelectedBlock.blockId}
                          rot={primarySelectedBlock.rot}
                          size={34}
                          paramValue={paramVal}
                          customDef={customDef}
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-semibold text-slate-100 truncate">{firstDef.name}</div>
                        <div className="text-[10px] font-mono-num text-slate-400">
                          ({primarySelectedBlock.gx},{primarySelectedBlock.gy}) · {primarySelectedBlock.rot * 90}° ·{' '}
                          <span className="text-amber-300">
                            {formatCost(getBlockCost(primarySelectedBlock, mergedCustomBlocks, customDef))}
                          </span>
                        </div>
                      </div>
                      {customDef && (
                        <button
                          type="button"
                          onClick={() => setEditingCustomBlock(customDef)}
                          className="px-2 py-1 text-[11px] rounded border border-[#243044] text-sky-300 hover:border-sky-400"
                        >
                          编辑
                        </button>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-400 leading-relaxed">{firstDef.description}</p>
                  </>
                )}

                {allSameParamKey && firstDef.param && (
                  <div className="p-2.5 bg-[#101622] border border-[#1e293b] rounded space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-300 font-medium">{firstDef.param.label}</span>
                      <span className="font-mono-num text-sky-300 font-semibold">
                        {firstDef.param.key === 'retracted'
                          ? paramVal >= 0.5 ? '展开' : '收起'
                          : `${paramVal.toFixed(1)}${firstDef.param.unit}`}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={firstDef.param.min}
                      max={firstDef.param.max}
                      step={firstDef.param.step}
                      value={paramVal}
                      onChange={(e) => updateSelectedParam(Number(e.target.value))}
                      className="eng-slider w-full"
                    />
                  </div>
                )}

                {/* Guided Missile Multi-Mode Seeker, Addons & ECCM */}
                {selectedGuidedBlocks.length > 0 && (
                  <div className="space-y-2">
                    {/* Multi-mode Seekers */}
                    <div className="p-2.5 bg-[#101622] border border-[#1e293b] rounded space-y-1.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-200 font-medium">多模导引头（可多选）</span>
                        <span className="text-sky-300 font-mono-num">
                          {selectedGuidedBlocks.length > 1 ? `同步${selectedGuidedBlocks.length}座` : `${activeSeekers.length}模`}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-1">
                        {SEEKER_KEYS.map((sk) => {
                          const meta = SEEKER_META[sk];
                          const on = activeSeekers.includes(sk);
                          return (
                            <button
                              key={sk}
                              type="button"
                              onClick={() => toggleSeekerForSelected(sk)}
                              className={`px-1.5 py-1 text-[10px] rounded border transition-colors ${
                                on
                                  ? 'bg-sky-500/25 text-sky-100 border-sky-400/80 font-medium'
                                  : 'bg-[#0b0f17] text-slate-400 border-[#1e293b] hover:text-slate-200'
                              }`}
                            >
                              {on ? '✓ ' : ''}{meta.short}
                              <span className="block text-[9px] text-amber-300/80 font-mono-num">+{meta.extraCost}Cr</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Guidance Addons */}
                    <div className="p-2.5 bg-[#101622] border border-[#1e293b] rounded space-y-1.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-200 font-medium">额外导引方式（可多选）</span>
                        <button
                          type="button"
                          onClick={() => toggleGuidanceForSelected('clear')}
                          className="text-[10px] text-slate-500 hover:text-slate-300"
                        >
                          清空
                        </button>
                      </div>
                      <div className="grid grid-cols-3 gap-1">
                        {ADDON_KEYS.map((ak) => {
                          const meta = GUIDANCE_ADDON_META[ak];
                          const on = activeAddons.includes(ak);
                          return (
                            <button
                              key={ak}
                              type="button"
                              title={meta.desc}
                              onClick={() => toggleGuidanceForSelected(ak)}
                              className={`px-1.5 py-1 text-[10px] rounded border transition-colors ${
                                on
                                  ? 'bg-purple-500/25 text-purple-100 border-purple-400/80 font-medium'
                                  : 'bg-[#0b0f17] text-slate-400 border-[#1e293b] hover:text-slate-200'
                              }`}
                            >
                              {on ? '✓ ' : ''}{meta.label}
                              <span className="block text-[9px] text-amber-300/80 font-mono-num">+{meta.cost}Cr</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* ECCM Counter-Countermeasures */}
                    <div className="p-2.5 bg-[#101622] border border-[#1e293b] rounded space-y-1.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-200 font-medium">抗干扰能力（可同时拥有）</span>
                        <button
                          type="button"
                          onClick={() => toggleEccmForSelected('clear')}
                          className="text-[10px] text-slate-500 hover:text-slate-300"
                        >
                          清空
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-1">
                        {ECCM_KEYS.map((ek) => {
                          const meta = ECCM_META[ek];
                          const on = activeEccm.includes(ek);
                          return (
                            <button
                              key={ek}
                              type="button"
                              title={meta.desc}
                              onClick={() => toggleEccmForSelected(ek)}
                              className={`px-2 py-1 text-[10px] rounded border text-left transition-colors ${
                                on
                                  ? 'bg-emerald-500/22 text-emerald-100 border-emerald-400/80 font-medium'
                                  : 'bg-[#0b0f17] text-slate-400 border-[#1e293b] hover:text-slate-200'
                              }`}
                            >
                              <div className="flex items-center justify-between">
                                <span>{on ? '✓ ' : ''}{meta.short}</span>
                                <span className="text-[9px] text-amber-300/85 font-mono-num">+{meta.cost}</span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                      <div className="text-[10px] text-slate-500 leading-snug">
                        {activeEccm.length === 0
                          ? '未加装抗干扰套件，易被诱饵、箔条与电子干扰欺骗。'
                          : activeEccm.map((id) => ECCM_META[id].desc).join('；')}
                      </div>
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-2 pt-1">
                  <button
                    onClick={rotateSelectedBlocks}
                    className="flex-1 px-2.5 py-1.5 text-xs bg-[#111827] border border-[#243044] hover:border-sky-400 rounded text-slate-200 flex items-center justify-center gap-1"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    旋转
                  </button>
                  <button
                    onClick={deleteSelectedBlocks}
                    className="flex-1 px-2.5 py-1.5 text-xs bg-rose-500/10 border border-rose-500/40 hover:bg-rose-500/20 rounded text-rose-300 flex items-center justify-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    拆除
                  </button>
                </div>
              </div>
            );
          })() : (
            <p className="text-xs text-slate-500 leading-relaxed">
              点击已装部件或切换「框选」工具批量拉框，可统一调整参数、导引头、额外导引方式及抗干扰能力。
            </p>
          )}
        </div>

        {/* Performance Radar */}
        <div className="p-3 border-b border-[#1e293b] flex flex-col items-center">
          <div className="w-full flex items-center justify-between mb-0.5">
            <span className="text-xs font-medium text-slate-400">综合性能包线</span>
            <span className="text-[11px] font-mono-num text-slate-500">DPS ≈ {stats.estimatedDps}</span>
          </div>
          <svg width="200" height="162" viewBox="0 0 210 175">
            <g transform="translate(105, 89)">
              {[0.33, 0.66, 1].map((lvl) => (
                <polygon
                  key={lvl}
                  points={radarValues
                    .map((_, i) => {
                      const a = (i / 6) * Math.PI * 2 - Math.PI / 2;
                      return `${Math.cos(a) * 58 * lvl},${Math.sin(a) * 58 * lvl}`;
                    })
                    .join(' ')}
                  fill="none"
                  stroke="#1e293b"
                  strokeWidth="1"
                />
              ))}
              {radarValues.map((rv, i) => {
                const a = (i / 6) * Math.PI * 2 - Math.PI / 2;
                return (
                  <g key={rv.label}>
                    <line x1="0" y1="0" x2={Math.cos(a) * 58} y2={Math.sin(a) * 58} stroke="#1e293b" strokeWidth="1" />
                    <text x={Math.cos(a) * 74} y={Math.sin(a) * 72 + 4} textAnchor="middle" fill="#94a3b8" fontSize="11">
                      {rv.label}
                    </text>
                  </g>
                );
              })}
              <polygon
                points={radarValues
                  .map((rv, i) => {
                    const a = (i / 6) * Math.PI * 2 - Math.PI / 2;
                    return `${Math.cos(a) * 58 * rv.val},${Math.sin(a) * 58 * rv.val}`;
                  })
                  .join(' ')}
                fill="rgba(56, 189, 248, 0.2)"
                stroke="#38bdf8"
                strokeWidth="1.8"
              />
            </g>
          </svg>
        </div>

        {/* Metrics */}
        <div className="p-3.5 space-y-2 text-xs">
          <div className="grid grid-cols-2 gap-1.5">
            <MetricBox label="总造价" value={`${stats.totalCost}`} unit="Cr" accent={overBudget ? 'text-rose-400' : 'text-amber-300'} />
            <MetricBox label="总 Δv" value={`${stats.deltaV}`} unit="m/s" accent="text-sky-300" />
            <MetricBox label="满/干重" value={`${stats.wetMass}/${stats.dryMass}`} unit="t" />
            <MetricBox label="结构血量" value={`${stats.totalHp}`} unit="HP" />
            <MetricBox label="主推加速" value={`${stats.forwardAccel}`} unit="m/s²" />
            <MetricBox label="转向角速" value={`${stats.turnRateDeg}`} unit="°/s" />
          </div>

          <div className="pt-2 border-t border-[#1e293b] space-y-1.5">
            <StatRow
              label="电力平衡"
              value={`${stats.powerGen} / ${stats.powerUseCombat} MW`}
              tone={stats.powerGen >= stats.powerUseCombat ? 'text-emerald-400' : 'text-amber-400'}
            />
            <StatRow
              label="散热 (开/收)"
              value={`${stats.coolingOpen} / ${stats.coolingRetracted} MW`}
              tone={stats.coolingOpen >= stats.heatGenIdle * 1.4 ? 'text-emerald-400' : 'text-amber-400'}
            />
            <StatRow label="相变热容" value={`${stats.heatCap} MJ`} />
            <StatRow
              label="热信号 (收/开/推)"
              value={`${stats.irIdleClosed} / ${stats.irIdleOpen} / ${stats.irFullBurn}`}
              tone={stats.irIdleClosed < 45 ? 'text-purple-300' : 'text-orange-300'}
            />
            <StatRow label="雷达 / 红外" value={`${stats.radarRange} / ${stats.irSensorRange}`} />
            <StatRow
              label="RCS / 干扰"
              value={`${stats.rcs} m² / ${Math.round(stats.jammerPower * 100)}%`}
              tone={stats.rcs < 130 ? 'text-indigo-300' : 'text-slate-200'}
            />
            <StatRow
              label="RWR 告警"
              value={stats.rwrRange > 0 ? `${stats.rwrRange} (${Math.round(stats.rwrPrecision * 100)}%)` : '未装备'}
              tone={stats.rwrRange > 0 ? 'text-amber-300' : 'text-slate-500'}
            />
            <StatRow
              label="拖曳诱饵"
              value={stats.towedDecoyCount > 0 ? `${stats.towedDecoyCount} 具` : '无'}
              tone={stats.towedDecoyCount > 0 ? 'text-purple-300' : 'text-slate-500'}
            />
            <StatRow label="乘员" value={`${stats.crewTotal}人 (备${stats.crewReserves})`} />
            <StatRow
              label="武装"
              value={`化${stats.weaponCounts.chemical} · 直${stats.weaponCounts.direct} · 导${stats.weaponCounts.guided} · 防${stats.weaponCounts.pd}`}
            />
          </div>
        </div>
      </aside>

      {/* World Lore & Alliance Modal */}
      {showLore && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          onClick={() => setShowLore(false)}
        >
          <div
            className="w-full max-w-2xl max-h-[85vh] overflow-y-auto bg-[#0b0f17] border border-[#243044] rounded-lg p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between border-b border-[#1e293b] pb-3">
              <div>
                <div className="text-[11px] font-mono-num text-sky-400">{WORLD_LORE.era}</div>
                <h2 className="font-display text-lg font-bold text-slate-100 mt-0.5">
                  {WORLD_LORE.title}
                </h2>
              </div>
              <button onClick={() => setShowLore(false)} className="text-slate-400 hover:text-white p-1">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">{WORLD_LORE.summary}</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {WORLD_LORE.blocs.map((bl) => (
                <div key={bl.name} className="p-2.5 rounded border border-[#1e293b] bg-[#101622] space-y-1">
                  <div className="text-xs font-semibold" style={{ color: bl.color }}>{bl.name}</div>
                  <div className="text-[10px] text-slate-400">{bl.members}</div>
                  <p className="text-[10px] text-slate-500 leading-snug">{bl.desc}</p>
                </div>
              ))}
            </div>
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-slate-300">各国条约与装备谱系</div>
              <div className="divide-y divide-[#1e293b] border border-[#1e293b] rounded">
                {NATION_LIST.map((nm) => (
                  <div key={nm.id} className="p-2.5 text-xs flex flex-col gap-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold" style={{ color: nm.accent }}>
                        {nm.name} · 「{nm.seriesName}」
                      </span>
                      <span className="text-[10px] text-slate-400">
                        {nm.id === 'intl'
                          ? '盟国：无（仅通用件）'
                          : nm.id === 'free'
                            ? '盟国：无限制'
                            : `盟国：${nm.allies.map((a) => PART_FACTION_META[a].short).join('、')}`}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400">{nm.doctrine}</div>
                    <div className="text-[10px] text-slate-500 leading-snug">{nm.lore}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Universal Custom Block Editor Modal */}
      {editingCustomBlock !== null && (
        <CustomBlockModal
          initial={editingCustomBlock === 'new' ? null : editingCustomBlock}
          defaultCategory={category === 'all' ? 'structure' : category}
          onSave={(def) => {
            onSaveCustomBlock(def);
            setCategory(def.category ?? 'structure');
            setBrushBlockId('custom');
            setBrushCustomBlockId(def.id);
            const resolved = resolveBlockDef('custom', def.id, [...mergedCustomBlocks, def], def);
            setBrushRot(resolved.defaultRot);
            setTool('place');
            setEditingCustomBlock(null);
            showToast(`已保存自定义积木「${def.name}」`);
          }}
          onDelete={(id) => {
            onDeleteCustomBlock(id);
            setEditingCustomBlock(null);
            if (brushCustomBlockId === id) {
              setBrushBlockId('frame');
              setBrushCustomBlockId(undefined);
            }
            showToast('已删除自定义积木');
          }}
          onClose={() => setEditingCustomBlock(null)}
        />
      )}

      {/* Offline Share Code Modal */}
      {showImportCode && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          onClick={() => setShowImportCode(false)}
        >
          <div
            className="w-full max-w-lg bg-[#0b0f17] border border-[#243044] rounded-lg p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-sm font-semibold text-slate-100">导入 / 查看蓝图分享码</div>
            <p className="text-[11px] text-slate-400">
              粘贴好友发来的 TINCAN1:... 分享码或 JSON 文本，自动还原船体与内嵌自定义结构。
            </p>
            <textarea
              value={importCodeText}
              onChange={(e) => setImportCodeText(e.target.value)}
              rows={5}
              placeholder="在此粘贴 TINCAN1:..."
              className="w-full p-2.5 text-xs font-mono-num bg-[#07090e] border border-[#243044] rounded text-slate-200 focus:outline-none focus:border-sky-400"
            />
            <div className="flex items-center justify-end gap-2">
              <button onClick={() => setShowImportCode(false)} className="px-3 py-1.5 text-xs rounded border border-[#243044] text-slate-300 hover:text-white">
                关闭
              </button>
              <button onClick={handleImportCodeSubmit} className="px-3.5 py-1.5 text-xs font-semibold rounded bg-sky-500 text-slate-950 hover:bg-sky-400">
                立即导入
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function MetricBox({
  label,
  value,
  unit,
  accent = 'text-slate-100',
}: {
  label: string;
  value: string;
  unit: string;
  accent?: string;
}) {
  return (
    <div className="p-2 bg-[#101622] border border-[#1e293b] rounded">
      <div className="text-[10px] text-slate-500">{label}</div>
      <div className={`mt-0.5 font-mono-num text-xs font-semibold ${accent}`}>
        {value}
        <span className="text-[10px] font-normal text-slate-500 ml-0.5">{unit}</span>
      </div>
    </div>
  );
}

function StatRow({
  label,
  value,
  tone = 'text-slate-200',
}: {
  label: string;
  value: string;
  tone?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-slate-500">{label}</span>
      <span className={`font-mono-num text-[11px] font-medium ${tone}`}>{value}</span>
    </div>
  );
}
