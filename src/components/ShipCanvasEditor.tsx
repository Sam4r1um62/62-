import React, { useCallback, useEffect, useRef, useState } from 'react';
import { resolveBlockDef } from '../game/catalog';
import { PART_FACTION_META } from '../game/factions';
import { isHeatsinkBlock, isRamArmorBlock, isReactorBlock, mirrorRot, mirrorY } from '../game/shipMath';
import {
  GRID_COLS,
  GRID_ROWS,
  type BlockId,
  type CustomBlockDef,
  type PlacedBlock,
} from '../game/types';

interface ShipCanvasEditorProps {
  blocks: PlacedBlock[];
  customBlocks: CustomBlockDef[];
  brushBlockId: BlockId;
  brushCustomBlockId?: string;
  brushRot: number;
  tool: 'place' | 'erase' | 'select';
  mirror: boolean;
  selectedUids: Set<string>;
  disconnectedSet: Set<string>;
  comX: number;
  comY: number;
  onCellAction: (gx: number, gy: number, forceErase: boolean, isDrag: boolean) => void;
  onSelectionChange: (uids: Set<string>, additive?: boolean) => void;
  onFitRef?: React.MutableRefObject<(() => void) | null>;
  onZoomChange?: (zoomPx: number) => void;
  zoomStepRef?: React.MutableRefObject<((delta: number) => void) | null>;
}

interface MarqueeRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export function ShipCanvasEditor({
  blocks,
  customBlocks,
  brushBlockId,
  brushCustomBlockId,
  brushRot,
  tool,
  mirror,
  selectedUids,
  disconnectedSet,
  comX,
  comY,
  onCellAction,
  onSelectionChange,
  onFitRef,
  onZoomChange,
  zoomStepRef,
}: ShipCanvasEditorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [size, setSize] = useState({ w: 800, h: 560 });
  const [cellPx, setCellPx] = useState(18);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [hoverCell, setHoverCell] = useState<{ gx: number; gy: number } | null>(null);
  const [marquee, setMarquee] = useState<MarqueeRect | null>(null);

  const dragModeRef = useRef<'none' | 'paint' | 'erase' | 'pan' | 'select'>('none');
  const lastCellKeyRef = useRef<string | null>(null);
  const panStartRef = useRef({ mx: 0, my: 0, px: 0, py: 0 });
  const marqueeStartRef = useRef<{ x: number; y: number; shift: boolean }>({ x: 0, y: 0, shift: false });
  const spaceDownRef = useRef(false);

  const blockMapRef = useRef<Map<string, PlacedBlock>>(new Map());
  useEffect(() => {
    const m = new Map<string, PlacedBlock>();
    for (const b of blocks) m.set(`${b.gx},${b.gy}`, b);
    blockMapRef.current = m;
  }, [blocks]);

  const fitView = useCallback(() => {
    const w = size.w;
    const h = size.h;
    if (w < 40 || h < 40) return;

    if (blocks.length > 0) {
      let minX = GRID_COLS;
      let maxX = 0;
      let minY = GRID_ROWS;
      let maxY = 0;
      for (const b of blocks) {
        if (b.gx < minX) minX = b.gx;
        if (b.gx > maxX) maxX = b.gx;
        if (b.gy < minY) minY = b.gy;
        if (b.gy > maxY) maxY = b.gy;
      }
      const spanCols = Math.max(12, maxX - minX + 6);
      const spanRows = Math.max(10, maxY - minY + 6);
      const ideal = Math.max(10, Math.min(34, Math.floor(Math.min(w / spanCols, h / spanRows))));
      const cx = (minX + maxX + 1) / 2 - GRID_COLS / 2;
      const cy = (minY + maxY + 1) / 2 - GRID_ROWS / 2;
      setCellPx(ideal);
      setPan({ x: -cx * ideal, y: -cy * ideal });
      onZoomChange?.(ideal);
    } else {
      const ideal = Math.max(10, Math.min(22, Math.floor(Math.min((w - 28) / GRID_COLS, (h - 28) / GRID_ROWS))));
      setCellPx(ideal);
      setPan({ x: 0, y: 0 });
      onZoomChange?.(ideal);
    }
  }, [blocks, size.w, size.h, onZoomChange]);

  const hasAutoFitRef = useRef(false);
  useEffect(() => {
    if (!hasAutoFitRef.current && size.w > 100 && size.h > 100) {
      hasAutoFitRef.current = true;
      fitView();
    }
  }, [size.w, size.h, fitView]);

  useEffect(() => {
    if (onFitRef) onFitRef.current = fitView;
    if (zoomStepRef) {
      zoomStepRef.current = (delta: number) => {
        setCellPx((prev) => {
          const next = Math.max(8, Math.min(48, prev + delta));
          const ratio = next / prev;
          setPan((p) => ({ x: p.x * ratio, y: p.y * ratio }));
          onZoomChange?.(next);
          return next;
        });
      };
    }
  }, [fitView, onFitRef, onZoomChange, zoomStepRef]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(200, Math.floor(entry.contentRect.width));
        const h = Math.max(200, Math.floor(entry.contentRect.height));
        setSize({ w, h });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.code === 'Space') spaceDownRef.current = true;
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') spaceDownRef.current = false;
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  }, []);

  const gridOrigin = useCallback(() => {
    const gridW = GRID_COLS * cellPx;
    const gridH = GRID_ROWS * cellPx;
    return {
      ox: size.w / 2 + pan.x - gridW / 2,
      oy: size.h / 2 + pan.y - gridH / 2,
      gridW,
      gridH,
    };
  }, [cellPx, pan.x, pan.y, size.w, size.h]);

  const pointerToCell = useCallback(
    (clientX: number, clientY: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;
      const { ox, oy } = gridOrigin();
      const gx = Math.floor((sx - ox) / cellPx);
      const gy = Math.floor((sy - oy) / cellPx);
      if (gx < 0 || gx >= GRID_COLS || gy < 0 || gy >= GRID_ROWS) return null;
      return { gx, gy };
    },
    [cellPx, gridOrigin],
  );

  // Render crisp 60fps canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(size.w * dpr);
    canvas.height = Math.round(size.h * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#07090e';
    ctx.fillRect(0, 0, size.w, size.h);

    const { ox, oy, gridW, gridH } = gridOrigin();

    ctx.fillStyle = '#0a0f18';
    ctx.fillRect(ox, oy, gridW, gridH);

    // Center symmetry bands (41x41 => index 20)
    const midRow = Math.floor(GRID_ROWS / 2);
    const midCol = Math.floor(GRID_COLS / 2);
    ctx.fillStyle = 'rgba(56, 189, 248, 0.04)';
    ctx.fillRect(ox, oy + midRow * cellPx, gridW, cellPx);
    ctx.fillRect(ox + midCol * cellPx, oy, cellPx, gridH);

    // Grid lines
    ctx.beginPath();
    for (let x = 0; x <= GRID_COLS; x++) {
      const px = ox + x * cellPx;
      ctx.moveTo(px, oy);
      ctx.lineTo(px, oy + gridH);
    }
    for (let y = 0; y <= GRID_ROWS; y++) {
      const py = oy + y * cellPx;
      ctx.moveTo(ox, py);
      ctx.lineTo(ox + gridW, py);
    }
    ctx.strokeStyle = 'rgba(30, 41, 59, 0.65)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Major lines every 5 cells
    ctx.beginPath();
    for (let x = 0; x <= GRID_COLS; x += 5) {
      const px = ox + x * cellPx;
      ctx.moveTo(px, oy);
      ctx.lineTo(px, oy + gridH);
    }
    for (let y = 0; y <= GRID_ROWS; y += 5) {
      const py = oy + y * cellPx;
      ctx.moveTo(ox, py);
      ctx.lineTo(ox + gridW, py);
    }
    ctx.strokeStyle = 'rgba(51, 65, 85, 0.72)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Symmetry mirror dashed line
    const symY = oy + (GRID_ROWS / 2) * cellPx;
    if (mirror) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(ox, symY);
      ctx.lineTo(ox + gridW, symY);
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.45)';
      ctx.setLineDash([5, 5]);
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();
    }

    // Outer border
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(ox, oy, gridW, gridH);

    // Bow chevron on right edge
    ctx.fillStyle = 'rgba(56, 189, 248, 0.55)';
    ctx.beginPath();
    const chevronY = oy + (GRID_ROWS / 2) * cellPx;
    ctx.moveTo(ox + gridW + 4, chevronY - 7);
    ctx.lineTo(ox + gridW + 13, chevronY);
    ctx.lineTo(ox + gridW + 4, chevronY + 7);
    ctx.closePath();
    ctx.fill();

    // Placed blocks
    for (const b of blocks) {
      const bx = ox + b.gx * cellPx;
      const by = oy + b.gy * cellPx;
      const isSelected = selectedUids.has(b.uid);
      const isDisc = disconnectedSet.has(b.uid);
      drawEditorBlock(ctx, b.blockId, b.customBlockId, customBlocks, b.rot, bx, by, cellPx, 1);

      if (isSelected) {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
        ctx.fillRect(bx, by, cellPx, cellPx);
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2;
        ctx.strokeRect(bx + 1, by + 1, cellPx - 2, cellPx - 2);
      } else if (isDisc) {
        ctx.save();
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([3, 2]);
        ctx.strokeRect(bx + 1, by + 1, cellPx - 2, cellPx - 2);
        ctx.restore();
      }
    }

    // Hover preview / ghost
    if (hoverCell && dragModeRef.current !== 'pan' && dragModeRef.current !== 'select') {
      const { gx, gy } = hoverCell;
      const hx = ox + gx * cellPx;
      const hy = oy + gy * cellPx;
      if (tool === 'erase') {
        ctx.fillStyle = 'rgba(244, 63, 94, 0.22)';
        ctx.strokeStyle = 'rgba(244, 63, 94, 0.85)';
        ctx.lineWidth = 1.5;
        ctx.fillRect(hx, hy, cellPx, cellPx);
        ctx.strokeRect(hx + 0.5, hy + 0.5, cellPx - 1, cellPx - 1);
        if (mirror) {
          const my = mirrorY(gy);
          if (my !== gy) {
            ctx.fillRect(hx, oy + my * cellPx, cellPx, cellPx);
            ctx.strokeRect(hx + 0.5, oy + my * cellPx + 0.5, cellPx - 1, cellPx - 1);
          }
        }
      } else if (tool === 'select') {
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.75)';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(hx + 0.5, hy + 0.5, cellPx - 1, cellPx - 1);
      } else {
        drawEditorBlock(ctx, brushBlockId, brushCustomBlockId, customBlocks, brushRot, hx, hy, cellPx, 0.52);
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(hx + 0.5, hy + 0.5, cellPx - 1, cellPx - 1);
        if (mirror && brushBlockId !== 'core') {
          const my = mirrorY(gy);
          if (my !== gy) {
            const def = resolveBlockDef(brushBlockId, brushCustomBlockId, customBlocks);
            const mRot = def.rotatable ? mirrorRot(brushRot) : def.defaultRot;
            drawEditorBlock(ctx, brushBlockId, brushCustomBlockId, customBlocks, mRot, hx, oy + my * cellPx, cellPx, 0.36);
          }
        }
      }
    }

    // Center of Mass crosshair marker
    const comPx = ox + (comX + 0.5) * cellPx;
    const comPy = oy + (comY + 0.5) * cellPx;
    ctx.save();
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.92)';
    ctx.fillStyle = 'rgba(251, 191, 36, 0.16)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(comPx, comPy, Math.max(7, cellPx * 0.38), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(comPx - 11, comPy);
    ctx.lineTo(comPx + 11, comPy);
    ctx.moveTo(comPx, comPy - 11);
    ctx.lineTo(comPx, comPy + 11);
    ctx.stroke();
    ctx.fillStyle = '#fde68a';
    ctx.beginPath();
    ctx.arc(comPx, comPy, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Marquee box-select overlay
    if (marquee) {
      const rx = Math.min(marquee.x0, marquee.x1);
      const ry = Math.min(marquee.y0, marquee.y1);
      const rw = Math.abs(marquee.x1 - marquee.x0);
      const rh = Math.abs(marquee.y1 - marquee.y0);
      ctx.save();
      ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.restore();
    }
  }, [
    blocks,
    brushBlockId,
    brushCustomBlockId,
    brushRot,
    cellPx,
    comX,
    comY,
    customBlocks,
    disconnectedSet,
    gridOrigin,
    hoverCell,
    marquee,
    mirror,
    selectedUids,
    size.h,
    size.w,
    tool,
  ]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    if (e.button === 1 || e.altKey || spaceDownRef.current) {
      dragModeRef.current = 'pan';
      panStartRef.current = { mx: e.clientX, my: e.clientY, px: pan.x, py: pan.y };
      return;
    }

    if (tool === 'select' && e.button === 0) {
      dragModeRef.current = 'select';
      marqueeStartRef.current = { x: sx, y: sy, shift: e.shiftKey };
      setMarquee({ x0: sx, y0: sy, x1: sx, y1: sy });
      return;
    }

    const cell = pointerToCell(e.clientX, e.clientY);
    if (!cell) {
      dragModeRef.current = 'pan';
      panStartRef.current = { mx: e.clientX, my: e.clientY, px: pan.x, py: pan.y };
      return;
    }

    // Shift-click on an occupied cell in place mode toggles multi-selection
    if (e.shiftKey && e.button === 0) {
      const existing = blockMapRef.current.get(`${cell.gx},${cell.gy}`);
      if (existing) {
        const next = new Set(selectedUids);
        if (next.has(existing.uid)) next.delete(existing.uid);
        else next.add(existing.uid);
        onSelectionChange(next, true);
        return;
      }
    }

    const forceErase = e.button === 2 || tool === 'erase';
    dragModeRef.current = forceErase ? 'erase' : 'paint';
    lastCellKeyRef.current = `${cell.gx},${cell.gy}`;
    onCellAction(cell.gx, cell.gy, forceErase, false);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (dragModeRef.current === 'pan') {
      const dx = e.clientX - panStartRef.current.mx;
      const dy = e.clientY - panStartRef.current.my;
      setPan({ x: panStartRef.current.px + dx, y: panStartRef.current.py + dy });
      return;
    }
    if (dragModeRef.current === 'select') {
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      setMarquee({
        x0: marqueeStartRef.current.x,
        y0: marqueeStartRef.current.y,
        x1: sx,
        y1: sy,
      });
      return;
    }
    const cell = pointerToCell(e.clientX, e.clientY);
    setHoverCell(cell);
    if (!cell || dragModeRef.current === 'none') return;
    const key = `${cell.gx},${cell.gy}`;
    if (key === lastCellKeyRef.current) return;
    lastCellKeyRef.current = key;
    onCellAction(cell.gx, cell.gy, dragModeRef.current === 'erase', true);
  };

  const handlePointerUp = () => {
    if (dragModeRef.current === 'select' && marquee) {
      const dx = Math.abs(marquee.x1 - marquee.x0);
      const dy = Math.abs(marquee.y1 - marquee.y0);
      const { ox, oy } = gridOrigin();

      if (dx < 5 && dy < 5) {
        // Click select single cell
        const gx = Math.floor((marquee.x0 - ox) / cellPx);
        const gy = Math.floor((marquee.y0 - oy) / cellPx);
        const hit = blockMapRef.current.get(`${gx},${gy}`);
        if (marqueeStartRef.current.shift) {
          const next = new Set(selectedUids);
          if (hit) {
            if (next.has(hit.uid)) next.delete(hit.uid);
            else next.add(hit.uid);
          }
          onSelectionChange(next, true);
        } else {
          onSelectionChange(hit ? new Set([hit.uid]) : new Set(), false);
        }
      } else {
        // Box select all intersecting blocks
        const minX = Math.min(marquee.x0, marquee.x1);
        const maxX = Math.max(marquee.x0, marquee.x1);
        const minY = Math.min(marquee.y0, marquee.y1);
        const maxY = Math.max(marquee.y0, marquee.y1);
        const next = marqueeStartRef.current.shift ? new Set(selectedUids) : new Set<string>();
        for (const b of blocks) {
          const bx0 = ox + b.gx * cellPx;
          const by0 = oy + b.gy * cellPx;
          const bx1 = bx0 + cellPx;
          const by1 = by0 + cellPx;
          if (bx1 >= minX && bx0 <= maxX && by1 >= minY && by0 <= maxY) {
            next.add(b.uid);
          }
        }
        onSelectionChange(next, marqueeStartRef.current.shift);
      }
      setMarquee(null);
    }
    dragModeRef.current = 'none';
    lastCellKeyRef.current = null;
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    const nextPx = Math.max(8, Math.min(48, cellPx * factor));
    if (Math.abs(nextPx - cellPx) < 0.01) return;

    const { ox, oy } = gridOrigin();
    const worldGx = (sx - ox) / cellPx;
    const worldGy = (sy - oy) / cellPx;
    const nextOx = sx - worldGx * nextPx;
    const nextOy = sy - worldGy * nextPx;
    setCellPx(nextPx);
    setPan({
      x: nextOx - size.w / 2 + (GRID_COLS * nextPx) / 2,
      y: nextOy - size.h / 2 + (GRID_ROWS * nextPx) / 2,
    });
    onZoomChange?.(Math.round(nextPx));
  };

  return (
    <div ref={containerRef} className="w-full h-full relative select-none overflow-hidden bg-[#07090e]">
      <canvas
        ref={canvasRef}
        className={`w-full h-full block touch-none ${
          tool === 'select' ? 'cursor-default' : 'cursor-crosshair'
        }`}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={() => {
          setHoverCell(null);
          if (dragModeRef.current !== 'pan' && dragModeRef.current !== 'select') {
            dragModeRef.current = 'none';
          }
        }}
        onWheel={handleWheel}
      />
      {hoverCell && (
        <div className="pointer-events-none absolute top-2.5 left-3 px-2 py-0.5 rounded bg-[#0b0f17]/90 border border-[#1e293b] text-[11px] font-mono-num text-slate-300">
          格位 ({hoverCell.gx}, {hoverCell.gy})
          {selectedUids.size > 1 && (
            <span className="ml-2 text-sky-300">已框选 {selectedUids.size} 块</span>
          )}
        </div>
      )}
    </div>
  );
}

function drawEditorBlock(
  ctx: CanvasRenderingContext2D,
  blockId: BlockId,
  customBlockId: string | undefined,
  customBlocks: CustomBlockDef[],
  rot: number,
  x: number,
  y: number,
  cellPx: number,
  alpha: number,
) {
  const customDef =
    blockId === 'custom' && customBlockId
      ? customBlocks.find((c) => c.id === customBlockId)
      : undefined;
  const def = resolveBlockDef(blockId, customBlockId, customBlocks, customDef);
  const cx = x + cellPx / 2;
  const cy = y + cellPx / 2;
  const scale = cellPx / 16;
  const s = 14.4;
  const h = s / 2;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  if (blockId === 'custom' && customDef) {
    ctx.save();
    ctx.rotate((rot * Math.PI) / 2);
    ctx.fillStyle = customDef.color;
    ctx.strokeStyle = customDef.accentColor;
    ctx.lineWidth = 1;
    if (customDef.shape === 'wedge') {
      ctx.beginPath();
      ctx.moveTo(-h, -h);
      ctx.lineTo(h * 0.9, -h * 0.35);
      ctx.lineTo(h * 0.9, h * 0.35);
      ctx.lineTo(-h, h);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (customDef.shape === 'hex') {
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const px = Math.cos(a) * h * 0.96;
        const py = Math.sin(a) * h * 0.96;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (customDef.shape === 'hollow') {
      ctx.fillRect(-h, -h, s, s);
      ctx.strokeRect(-h, -h, s, s);
      ctx.fillStyle = '#07090e';
      ctx.fillRect(-h * 0.48, -h * 0.48, s * 0.48, s * 0.48);
      ctx.strokeRect(-h * 0.48, -h * 0.48, s * 0.48, s * 0.48);
    } else {
      ctx.fillRect(-h, -h, s, s);
      ctx.strokeRect(-h, -h, s, s);
    }
    if (customDef.category === 'weapon' && customDef.weaponKind === 'guided') {
      ctx.fillStyle = customDef.missileSeeker === 'arh' ? '#38bdf8' : customDef.missileSeeker === 'sarh' ? '#06b6d4' : '#ef4444';
      ctx.fillRect(-3.6, -3.9, 7.2, 2);
      ctx.fillRect(-3.6, 1.9, 7.2, 2);
    } else if (customDef.category === 'weapon' && customDef.weaponKind === 'direct' && (customDef.projectileSpeed ?? 0) > 0) {
      ctx.fillStyle = customDef.accentColor;
      ctx.fillRect(-3, -2.4, 10, 1.5);
      ctx.fillRect(-3, 0.9, 10, 1.5);
    } else if (customDef.category === 'weapon' && customDef.weaponKind) {
      ctx.fillStyle = customDef.accentColor;
      ctx.fillRect(-2, -1.6, 8.6, 3.2);
    } else if (customDef.category === 'thermal') {
      ctx.fillStyle = customDef.accentColor;
      ctx.globalAlpha = alpha * 0.55;
      ctx.fillRect(-4.8, -3, 9.6, 6);
    } else if (customDef.category === 'propulsion') {
      ctx.fillStyle = customDef.accentColor;
      ctx.beginPath();
      ctx.moveTo(-3, -2.4);
      ctx.lineTo(5.4, -4.8);
      ctx.lineTo(5.4, 4.8);
      ctx.lineTo(-3, 2.4);
      ctx.closePath();
      ctx.fill();
    } else if (customDef.category === 'avionics') {
      ctx.strokeStyle = customDef.accentColor;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(0, 0, 3.8, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
    ctx.restore();
    return;
  }

  const isWedge =
    blockId === 'angled' ||
    blockId === 'ram_armor' ||
    blockId === 'de_angled' ||
    blockId === 'us_ram';
  const isReactor = isReactorBlock(def) || blockId === 'reactor';
  const isHeatsink = isHeatsinkBlock(def) || blockId === 'heatsink';
  const isRam = isRamArmorBlock(def);

  if (isWedge) {
    ctx.save();
    ctx.rotate((rot * Math.PI) / 2);
    ctx.beginPath();
    ctx.moveTo(-h, -h);
    ctx.lineTo(h * 0.9, -h * 0.35);
    ctx.lineTo(h * 0.9, h * 0.35);
    ctx.lineTo(-h, h);
    ctx.closePath();
    ctx.fillStyle = def.color;
    ctx.fill();
    ctx.strokeStyle = def.accentColor;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  } else {
    ctx.fillStyle = def.color;
    ctx.fillRect(-h, -h, s, s);
    ctx.strokeStyle = def.accentColor;
    ctx.globalAlpha = alpha * 0.72;
    ctx.lineWidth = 0.85;
    ctx.strokeRect(-h, -h, s, s);
    ctx.globalAlpha = alpha;
  }

  // Inner iconography (property-driven for all nation blocks)
  if (blockId === 'core') {
    ctx.fillStyle = '#0ea5e9';
    ctx.beginPath();
    ctx.arc(0, 0, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#07090e';
    ctx.beginPath();
    ctx.arc(0, 0, 1.9, 0, Math.PI * 2);
    ctx.fill();
  } else if (blockId === 'crew_pod') {
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(-2.1, -1.2, 1.4, 0, Math.PI * 2);
    ctx.arc(2.1, -1.2, 1.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(-4, 1.6, 8, 2.4);
  } else if (blockId === 'frame' || blockId === 'fr_frame') {
    ctx.strokeStyle = def.accentColor;
    ctx.lineWidth = 0.95;
    ctx.beginPath();
    ctx.moveTo(-5, -5);
    ctx.lineTo(5, 5);
    ctx.moveTo(-5, 5);
    ctx.lineTo(5, -5);
    ctx.stroke();
  } else if (isReactor) {
    ctx.fillStyle = def.accentColor;
    ctx.beginPath();
    ctx.arc(0, 0, 3.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(0, 0, 1.6, 0, Math.PI * 2);
    ctx.fill();
  } else if (blockId === 'fuel') {
    ctx.fillStyle = 'rgba(56, 189, 248, 0.52)';
    ctx.fillRect(-4.2, -4.4, 8.4, 8.8);
  } else if (isHeatsink) {
    ctx.fillStyle = def.accentColor;
    ctx.fillRect(-3.6, -3.6, 7.2, 7.2);
  } else if (def.isRadiator) {
    ctx.fillStyle = def.accentColor;
    ctx.globalAlpha = alpha * 0.85;
    ctx.fillRect(-5.2, -3.2, 10.4, 6.4);
    ctx.globalAlpha = alpha;
  } else if (def.towedDecoyHp) {
    ctx.strokeStyle = def.accentColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-4.5, 0);
    ctx.lineTo(2, 0);
    ctx.stroke();
    ctx.fillStyle = def.accentColor;
    ctx.beginPath();
    ctx.moveTo(5.2, 0);
    ctx.lineTo(1.5, -3);
    ctx.lineTo(1.5, 3);
    ctx.closePath();
    ctx.fill();
  } else if (blockId === 'rwr_pod' || (def.rwrRange && !def.radarRange && !def.irSensorRange)) {
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(0, 0, 4.1, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.arc(0, 0, 1.6, 0, Math.PI * 2);
    ctx.fill();
  } else if (def.radarRange) {
    ctx.save();
    ctx.rotate((rot * Math.PI) / 2);
    ctx.strokeStyle = def.accentColor;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(-1, 0, 4.4, -Math.PI * 0.55, Math.PI * 0.55);
    ctx.stroke();
    ctx.restore();
  } else if (def.irSensorRange) {
    ctx.fillStyle = def.accentColor;
    ctx.beginPath();
    ctx.arc(0, 0, 2.8, 0, Math.PI * 2);
    ctx.fill();
  } else if (def.jammerPower) {
    ctx.strokeStyle = def.accentColor;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(0, 0, 3.8, 0, Math.PI * 2);
    ctx.stroke();
  } else if (def.ecmCharges) {
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(-3.5, -3.5, 2.2, 2.2);
    ctx.fillRect(1.3, -3.5, 2.2, 2.2);
    ctx.fillRect(-3.5, 1.3, 2.2, 2.2);
    ctx.fillRect(1.3, 1.3, 2.2, 2.2);
  } else if (def.gyroTorque) {
    ctx.strokeStyle = def.accentColor;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(0, 0, 4.2, 0, Math.PI * 2);
    ctx.stroke();
  } else if (def.thrusterKind === 'rcs') {
    ctx.fillStyle = def.accentColor;
    ctx.beginPath();
    ctx.arc(0, 0, 2.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(-5, -0.7, 10, 1.4);
    ctx.fillRect(-0.7, -5, 1.4, 10);
  } else if (def.thrusterKind) {
    ctx.save();
    ctx.rotate((rot * Math.PI) / 2);
    ctx.fillStyle = def.accentColor;
    ctx.beginPath();
    ctx.moveTo(-3.2, -2.6);
    ctx.lineTo(5.6, -5);
    ctx.lineTo(5.6, 5);
    ctx.lineTo(-3.2, 2.6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  } else if (def.weaponKind) {
    ctx.save();
    ctx.rotate((rot * Math.PI) / 2);
    ctx.fillStyle = def.accentColor;
    if (def.weaponKind === 'direct' && (def.projectileSpeed ?? 0) > 0) {
      ctx.fillRect(-3, -2.5, 10, 1.6);
      ctx.fillRect(-3, 0.9, 10, 1.6);
    } else if (def.weaponKind === 'guided') {
      ctx.fillRect(-3.6, -4.1, 7.2, 2.1);
      ctx.fillRect(-3.6, -1.0, 7.2, 2.1);
      ctx.fillRect(-3.6, 2.1, 7.2, 2.1);
      if ((def.defaultSeekers?.length ?? 1) >= 2) {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(3.8, 0, 1.4, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (def.weaponKind === 'pd') {
      ctx.beginPath();
      ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillRect(-2, -1.6, 8.6, 3.2);
    }
    ctx.restore();
  } else if (isRam && !isWedge) {
    ctx.fillStyle = def.accentColor;
    ctx.globalAlpha = alpha * 0.45;
    ctx.fillRect(-3, -3, 6, 6);
  }

  // Tiny faction indicator dot in top-left corner for non-neutral parts
  if (def.faction !== 'neutral') {
    const fc = PART_FACTION_META[def.faction]?.color;
    if (fc) {
      ctx.fillStyle = fc;
      ctx.fillRect(-h + 0.8, -h + 0.8, 2.6, 2.6);
    }
  }

  ctx.restore();
}
