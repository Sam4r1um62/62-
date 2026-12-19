import { resolveBlockDef } from './catalog';
import { TEAM_META } from './factions';
import {
  CELL_WORLD_SIZE,
  type ArenaType,
  type Asteroid,
  type BattleShip,
  type BeamEffect,
  type ControlMode,
  type FlareDecoy,
  type Missile,
  type OverlayOptions,
  type Particle,
  type Projectile,
  type RuntimeBlock,
  type TowedDecoy,
} from './types';

export interface RenderableBattleState {
  ships: BattleShip[];
  projectiles: Projectile[];
  missiles: Missile[];
  beams: BeamEffect[];
  flares: FlareDecoy[];
  towedDecoys?: TowedDecoy[];
  particles: Particle[];
  asteroids: Asteroid[];
  arena: ArenaType;
  worldHalfW: number;
  worldHalfH: number;
  controlMode: ControlMode;
  activeShipId: string | null;
  shake: number;
  manualInput: { aimWorldX: number; aimWorldY: number };
}

interface Star {
  x: number;
  y: number;
  size: number;
  alpha: number;
  parallax: number;
}

export interface CameraState {
  x: number;
  y: number;
  zoom: number;
}

export class BattleRenderer {
  private stars: Star[] = [];
  public camera: CameraState = { x: 0, y: 0, zoom: 0.72 };
  public cameraMode: 'auto' | 'manual' = 'auto';

  constructor() {
    for (let i = 0; i < 240; i++) {
      this.stars.push({
        x: Math.random() * 3200 - 1600,
        y: Math.random() * 2200 - 1100,
        size: Math.random() < 0.14 ? 1.8 : 0.9 + Math.random() * 0.6,
        alpha: 0.25 + Math.random() * 0.65,
        parallax: 0.12 + Math.random() * 0.28,
      });
    }
  }

  public setCameraMode(mode: 'auto' | 'manual'): void {
    this.cameraMode = mode;
  }

  public adjustZoom(factor: number): void {
    this.camera.zoom = Math.max(0.14, Math.min(2.6, this.camera.zoom * factor));
  }

  public panByScreen(dx: number, dy: number): void {
    this.camera.x -= dx / Math.max(0.1, this.camera.zoom);
    this.camera.y -= dy / Math.max(0.1, this.camera.zoom);
  }

  public fitAll(sim: RenderableBattleState, width: number, height: number): void {
    const alive = sim.ships.filter((s) => s.alive);
    const list = alive.length > 0 ? alive : sim.ships;
    if (list.length === 0) {
      this.camera.x = 0;
      this.camera.y = 0;
      this.camera.zoom = 0.55;
      return;
    }
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const s of list) {
      const pad = Math.max(150, s.stats.boundingRadius + 40);
      minX = Math.min(minX, s.x - pad);
      maxX = Math.max(maxX, s.x + pad);
      minY = Math.min(minY, s.y - pad * 0.88);
      maxY = Math.max(maxY, s.y + pad * 0.88);
    }
    this.camera.x = (minX + maxX) / 2;
    this.camera.y = (minY + maxY) / 2;
    const spanW = Math.max(780, maxX - minX + 260);
    const spanH = Math.max(520, maxY - minY + 240);
    this.camera.zoom = Math.max(0.14, Math.min(1.6, Math.min(width / spanW, height / spanH)));
  }

  public focusShip(ship: BattleShip | null): void {
    if (!ship) return;
    this.camera.x = ship.x;
    this.camera.y = ship.y;
    this.camera.zoom = Math.max(0.55, Math.min(1.4, this.camera.zoom));
  }

  public updateCamera(sim: RenderableBattleState, width: number, height: number, dt: number): void {
    if (this.cameraMode === 'manual') return;
    const alive = sim.ships.filter((s) => s.alive);
    if (alive.length === 0) return;

    let targetX = 0;
    let targetY = 0;
    let targetZoom = 0.75;

    if (sim.controlMode === 'manual') {
      const pilot =
        sim.ships.find((s) => s.id === sim.activeShipId) ??
        sim.ships.find((s) => s.team === 'alpha' && s.alive) ??
        null;
      if (pilot && pilot.alive) {
        const enemy = sim.ships.find((s) => s.id === pilot.targetId && s.alive);
        if (enemy) {
          targetX = pilot.x * 0.72 + enemy.x * 0.28;
          targetY = pilot.y * 0.72 + enemy.y * 0.28;
          const dist = Math.hypot(enemy.x - pilot.x, enemy.y - pilot.y);
          const span = Math.max(760, dist * 1.45);
          targetZoom = Math.min(width / span, height / (span * 0.68));
        } else {
          targetX = pilot.x;
          targetY = pilot.y;
          targetZoom = 0.92;
        }
      }
    } else {
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const s of alive) {
        const pad = Math.max(150, s.stats.boundingRadius + 30);
        minX = Math.min(minX, s.x - pad);
        maxX = Math.max(maxX, s.x + pad);
        minY = Math.min(minY, s.y - pad * 0.88);
        maxY = Math.max(maxY, s.y + pad * 0.88);
      }
      targetX = (minX + maxX) / 2;
      targetY = (minY + maxY) / 2;
      const spanW = Math.max(780, maxX - minX + 260);
      const spanH = Math.max(520, maxY - minY + 240);
      targetZoom = Math.min(width / spanW, height / spanH);
    }

    targetZoom = Math.max(0.16, Math.min(1.45, targetZoom));
    const lerp = Math.min(1, dt * 4.5);
    this.camera.x += (targetX - this.camera.x) * lerp;
    this.camera.y += (targetY - this.camera.y) * lerp;
    this.camera.zoom += (targetZoom - this.camera.zoom) * lerp;
  }

  public screenToWorld(sx: number, sy: number, width: number, height: number): { x: number; y: number } {
    return {
      x: (sx - width / 2) / this.camera.zoom + this.camera.x,
      y: (sy - height / 2) / this.camera.zoom + this.camera.y,
    };
  }

  public render(
    ctx: CanvasRenderingContext2D,
    sim: RenderableBattleState,
    width: number,
    height: number,
    overlays: OverlayOptions,
  ): void {
    ctx.save();

    // Base deep obsidian space fill
    if (sim.arena === 'binary') {
      const grad = ctx.createRadialGradient(
        width * 0.85,
        height * 0.15,
        40,
        width * 0.5,
        height * 0.5,
        Math.max(width, height) * 0.9,
      );
      grad.addColorStop(0, '#2a150b');
      grad.addColorStop(0.35, '#130b0e');
      grad.addColorStop(1, '#07090e');
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = '#07090e';
    }
    ctx.fillRect(0, 0, width, height);

    // Subtle orbital horizon curve in bottom background
    ctx.save();
    ctx.beginPath();
    ctx.arc(width * 0.5, height * 2.55, height * 1.92, Math.PI * 1.15, Math.PI * 1.85);
    ctx.strokeStyle = sim.arena === 'binary' ? 'rgba(251, 146, 60, 0.14)' : 'rgba(56, 189, 248, 0.11)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    // Parallax starfield
    for (const s of this.stars) {
      const sx = ((s.x - this.camera.x * s.parallax) % (width + 100) + width + 100) % (width + 100) - 50;
      const sy = ((s.y - this.camera.y * s.parallax) % (height + 100) + height + 100) % (height + 100) - 50;
      ctx.fillStyle = `rgba(226, 232, 240, ${s.alpha})`;
      ctx.fillRect(sx, sy, s.size, s.size);
    }

    // Apply world transform + subtle shake
    const shakeX = sim.shake > 0.2 ? (Math.random() - 0.5) * sim.shake : 0;
    const shakeY = sim.shake > 0.2 ? (Math.random() - 0.5) * sim.shake : 0;
    ctx.translate(width / 2 + shakeX, height / 2 + shakeY);
    ctx.scale(this.camera.zoom, this.camera.zoom);
    ctx.translate(-this.camera.x, -this.camera.y);

    // Tactical coordinate grid
    this.drawGrid(ctx, sim.worldHalfW, sim.worldHalfH);

    // Arena boundary rectangle
    ctx.strokeStyle = 'rgba(51, 65, 85, 0.55)';
    ctx.lineWidth = 2;
    ctx.setLineDash([14, 10]);
    ctx.strokeRect(-sim.worldHalfW, -sim.worldHalfH, sim.worldHalfW * 2, sim.worldHalfH * 2);
    ctx.setLineDash([]);

    // Asteroids
    for (const ast of sim.asteroids) {
      ctx.save();
      ctx.translate(ast.x, ast.y);
      ctx.rotate(ast.angle);
      ctx.beginPath();
      ast.vertices.forEach((v, idx) => {
        const px = Math.cos(v.a) * v.r;
        const py = Math.sin(v.a) * v.r;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.fillStyle = '#1e2430';
      ctx.fill();
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      // Subtle crater highlight
      ctx.beginPath();
      ctx.arc(-ast.radius * 0.2, -ast.radius * 0.18, ast.radius * 0.22, 0, Math.PI * 2);
      ctx.fillStyle = '#141922';
      ctx.fill();
      ctx.restore();
    }

    // Overlays underneath ships
    for (const ship of sim.ships) {
      if (!ship.alive) continue;
      if (overlays.sensorRings && ship.team === 'alpha') {
        const activeRange = Math.max(
          ship.activeRadar ? ship.stats.radarRange : 0,
          ship.stats.irSensorRange * 0.72,
        );
        if (activeRange > 100) {
          ctx.beginPath();
          ctx.arc(ship.x, ship.y, activeRange, 0, Math.PI * 2);
          ctx.strokeStyle = ship.activeRadar ? 'rgba(56, 189, 248, 0.13)' : 'rgba(168, 85, 247, 0.13)';
          ctx.lineWidth = 1.2;
          ctx.setLineDash([6, 8]);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }
      if (overlays.thermalRings) {
        const irRadius = Math.max(55, Math.min(340, ship.currentIr * 1.45));
        ctx.beginPath();
        ctx.arc(ship.x, ship.y, irRadius, 0, Math.PI * 2);
        const heatAlpha = Math.min(0.45, 0.08 + ship.currentIr / 520);
        ctx.strokeStyle =
          ship.currentIr > 140
            ? `rgba(239, 68, 68, ${heatAlpha})`
            : ship.currentIr > 65
              ? `rgba(245, 158, 11, ${heatAlpha})`
              : `rgba(16, 185, 129, ${heatAlpha * 0.8})`;
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 6]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      // Waypoint indicator
      if (ship.orders.waypoint && ship.team === 'alpha' && sim.controlMode === 'command') {
        ctx.beginPath();
        ctx.moveTo(ship.x, ship.y);
        ctx.lineTo(ship.orders.waypoint.x, ship.orders.waypoint.y);
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([6, 6]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(ship.orders.waypoint.x, ship.orders.waypoint.y, 10, 0, Math.PI * 2);
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }
      // RWR threat compass arcs around ships with warning receiver
      if (overlays.rwrRings && ship.rwr && ship.rwr.threats.length > 0) {
        const isFocus = ship.id === sim.activeShipId;
        const r = Math.max(88, ship.stats.boundingRadius * 0.85 + 22);
        if (isFocus || ship.rwr.status === 'launch') {
          ctx.save();
          ctx.beginPath();
          ctx.arc(ship.x, ship.y, r, 0, Math.PI * 2);
          ctx.strokeStyle =
            ship.rwr.status === 'launch'
              ? 'rgba(239, 68, 68, 0.32)'
              : ship.rwr.status === 'lock'
                ? 'rgba(245, 158, 11, 0.24)'
                : 'rgba(56, 189, 248, 0.16)';
          ctx.lineWidth = 1.2;
          ctx.setLineDash([4, 6]);
          ctx.stroke();
          ctx.setLineDash([]);
          for (const thr of ship.rwr.threats.slice(0, 10)) {
            const halfSpan = thr.kind === 'launch' ? 0.18 : thr.kind === 'lock' ? 0.13 : 0.09;
            ctx.beginPath();
            ctx.arc(ship.x, ship.y, r, thr.angle - halfSpan, thr.angle + halfSpan);
            ctx.strokeStyle =
              thr.kind === 'launch'
                ? '#ef4444'
                : thr.hasHoj
                  ? '#c084fc'
                  : thr.kind === 'lock'
                    ? '#f59e0b'
                    : '#38bdf8';
            ctx.lineWidth = thr.kind === 'launch' ? 3.2 : 2.1;
            ctx.stroke();
          }
          ctx.restore();
        }
      }
    }

    // Aim lines / target lock lines
    if (overlays.aimLines) {
      for (const ship of sim.ships) {
        if (!ship.alive || !ship.targetId) continue;
        const t = sim.ships.find((s) => s.id === ship.targetId && s.alive);
        if (!t) continue;
        const tc = TEAM_META[ship.team]?.color ?? '#38bdf8';
        ctx.beginPath();
        ctx.moveTo(ship.x, ship.y);
        ctx.lineTo(t.x, t.y);
        ctx.strokeStyle = hexToRgba(tc, 0.16);
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 10]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // Debris & smoke behind active projectiles
    for (const pt of sim.particles) {
      if (pt.kind === 'text') continue;
      const ratio = Math.max(0, pt.life / pt.maxLife);
      ctx.save();
      ctx.globalAlpha = pt.alpha * ratio;
      if (pt.kind === 'debris') {
        ctx.translate(pt.x, pt.y);
        ctx.rotate(pt.angle ?? 0);
        ctx.fillStyle = pt.color;
        ctx.fillRect(-pt.size / 2, -pt.size / 2, pt.size, pt.size * 0.72);
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 0.6;
        ctx.strokeRect(-pt.size / 2, -pt.size / 2, pt.size, pt.size * 0.72);
      } else if (pt.kind === 'ring') {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
        ctx.strokeStyle = pt.color;
        ctx.lineWidth = 2.8 * ratio;
        ctx.stroke();
      } else {
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size * (pt.kind === 'plume' ? 0.8 + (1 - ratio) * 0.8 : 1), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Towed Decoys (tether cable + glowing lure pod behind ship)
    if (sim.towedDecoys && sim.towedDecoys.length > 0) {
      for (const d of sim.towedDecoys) {
        if (!d.active || d.hp <= 0) continue;
        const owner = sim.ships.find((s) => s.id === d.ownerId && s.alive);
        if (!owner) continue;
        const sternX = owner.x - Math.cos(owner.angle) * (owner.stats.boundingRadius * 0.45);
        const sternY = owner.y - Math.sin(owner.angle) * (owner.stats.boundingRadius * 0.45);
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(sternX, sternY);
        ctx.lineTo(d.x, d.y);
        ctx.strokeStyle = 'rgba(244, 63, 94, 0.45)';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(d.x, d.y, 11, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(244, 63, 94, 0.2)';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(d.x, d.y, 4.2, 0, Math.PI * 2);
        ctx.fillStyle = '#fb7185';
        ctx.fill();
        ctx.strokeStyle = '#fef3c7';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();
      }
    }

    // Ships (drawn block by block! Also draw dimmed derelict hulks if crew knocked out)
    for (const ship of sim.ships) {
      if (!ship.alive && !ship.crewKnockedOut) continue;
      this.drawShip(ctx, ship, sim.activeShipId === ship.id, overlays);
    }

    // Flares & Chaff Decoys
    for (const flr of sim.flares) {
      const a = Math.max(0, flr.life / flr.maxLife);
      ctx.save();
      if (flr.kind === 'chaff') {
        ctx.beginPath();
        ctx.arc(flr.x, flr.y, 16 * (1.2 - a * 0.4) + 4, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(148, 163, 184, ${a * 0.2})`;
        ctx.fill();
        ctx.fillStyle = `rgba(226, 232, 240, ${a * 0.85})`;
        for (let k = 0; k < 5; k++) {
          const ang = k * 1.25 + flr.life * 1.8;
          const r = 4 + (k % 3) * 4.5;
          ctx.fillRect(flr.x + Math.cos(ang) * r - 1, flr.y + Math.sin(ang) * r - 1, 2.2, 1.4);
        }
      } else {
        ctx.beginPath();
        ctx.arc(flr.x, flr.y, 12 * a + 3, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(251, 191, 36, ${a * 0.35})`;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(flr.x, flr.y, 3.6, 0, Math.PI * 2);
        ctx.fillStyle = '#fef3c7';
        ctx.fill();
      }
      ctx.restore();
    }

    // Projectiles (tracers & railgun plasma streaks)
    for (const p of sim.projectiles) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(p.prevX - p.vx * 0.012, p.prevY - p.vy * 0.012);
      ctx.lineTo(p.x, p.y);
      ctx.strokeStyle = p.color;
      ctx.lineWidth = p.kind === 'railgun' ? 2.6 : p.radius * 1.1;
      ctx.lineCap = 'round';
      ctx.stroke();
      if (p.kind === 'railgun') {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 3.2, 0, Math.PI * 2);
        ctx.fillStyle = '#e0f2fe';
        ctx.fill();
      }
      ctx.restore();
    }

    // Datalink / SARH illumination lines
    for (const m of sim.missiles) {
      if (!m.datalinkSourceId) continue;
      const src = sim.ships.find((s) => s.id === m.datalinkSourceId && s.alive);
      if (!src) continue;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(src.x, src.y);
      ctx.lineTo(m.x, m.y);
      ctx.strokeStyle =
        m.seeker === 'sarh' ? 'rgba(6, 182, 212, 0.32)' : 'rgba(192, 132, 252, 0.28)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 7]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Guided Missiles (IR, ARH, SARH, HOJ)
    for (const m of sim.missiles) {
      const isHoj =
        (Array.isArray(m.guidanceModes)
          ? m.guidanceModes.includes('hoj')
          : m.guidanceMode === 'hoj') &&
        m.hasLock &&
        !m.spoofedById;
      if (m.trail.length > 1) {
        ctx.beginPath();
        m.trail.forEach((pt, idx) => {
          if (idx === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        });
        if (m.spoofedById) {
          ctx.strokeStyle = 'rgba(251, 191, 36, 0.58)';
        } else if (m.gateOffTimer > 0) {
          ctx.strokeStyle = 'rgba(248, 250, 252, 0.65)';
        } else if (m.sidelobeActive) {
          ctx.strokeStyle = 'rgba(192, 132, 252, 0.72)';
        } else if (m.seeker === 'sarh') {
          ctx.strokeStyle = 'rgba(6, 182, 212, 0.62)';
        } else if (m.seeker === 'arh') {
          ctx.strokeStyle = isHoj ? 'rgba(192, 132, 252, 0.65)' : 'rgba(56, 189, 248, 0.6)';
        } else {
          ctx.strokeStyle = hexToRgba(TEAM_META[m.team]?.color ?? '#f87171', 0.55);
        }
        ctx.lineWidth = m.seeker === 'sarh' ? 2.1 : 1.8;
        ctx.stroke();
      }
      ctx.save();
      ctx.translate(m.x, m.y);
      ctx.rotate(m.angle);
      ctx.fillStyle =
        m.seeker === 'sarh' ? '#67e8f9' : m.seeker === 'arh' ? '#bae6fd' : '#f8fafc';
      ctx.fillRect(-5, -1.8, 10, 3.6);
      if (m.burning) {
        ctx.fillStyle = m.seeker === 'ir' ? '#fb923c' : isHoj ? '#c084fc' : '#38bdf8';
        ctx.beginPath();
        ctx.moveTo(-5, -2.2);
        ctx.lineTo(-12 - Math.random() * 4, 0);
        ctx.lineTo(-5, 2.2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Lasers & PD Beams
    for (const beam of sim.beams) {
      const a = Math.max(0, beam.life / beam.maxLife);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.beginPath();
      ctx.moveTo(beam.x1, beam.y1);
      ctx.lineTo(beam.x2, beam.y2);
      ctx.strokeStyle = beam.color;
      ctx.lineWidth = beam.width * 2.1;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(beam.x1, beam.y1);
      ctx.lineTo(beam.x2, beam.y2);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(1, beam.width * 0.7);
      ctx.stroke();
      ctx.restore();
    }

    // Manual pilot aiming crosshair
    if (sim.controlMode === 'manual') {
      const mx = sim.manualInput.aimWorldX;
      const my = sim.manualInput.aimWorldY;
      ctx.save();
      ctx.translate(mx, my);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, 14, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-22, 0);
      ctx.lineTo(-9, 0);
      ctx.moveTo(9, 0);
      ctx.lineTo(22, 0);
      ctx.moveTo(0, -22);
      ctx.lineTo(0, -9);
      ctx.moveTo(0, 9);
      ctx.lineTo(0, 22);
      ctx.stroke();
      ctx.restore();
    }

    // Floating combat callout text
    for (const pt of sim.particles) {
      if (pt.kind !== 'text' || !pt.text) continue;
      const a = Math.max(0, pt.life / pt.maxLife);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.font = '600 13px "Noto Sans SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = pt.color;
      ctx.fillText(pt.text, pt.x, pt.y);
      ctx.restore();
    }

    ctx.restore();
  }

  private drawGrid(ctx: CanvasRenderingContext2D, halfW: number, halfH: number): void {
    const step = 160;
    ctx.strokeStyle = 'rgba(30, 41, 59, 0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = -halfW; x <= halfW; x += step) {
      ctx.moveTo(x, -halfH);
      ctx.lineTo(x, halfH);
    }
    for (let y = -halfH; y <= halfH; y += step) {
      ctx.moveTo(-halfW, y);
      ctx.lineTo(halfW, y);
    }
    ctx.stroke();
  }

  private drawShip(
    ctx: CanvasRenderingContext2D,
    ship: BattleShip,
    isActive: boolean,
    overlays: OverlayOptions,
  ): void {
    const teamColor = TEAM_META[ship.team]?.color ?? '#38bdf8';
    const heatNorm = Math.min(1, Math.max(0, (ship.tempK - 300) / 1000));

    // Selection ring around active controlled ship
    const shipRingR = Math.max(76, ship.stats.boundingRadius * 0.82);
    if (isActive) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(ship.x, ship.y, shipRingR, 0, Math.PI * 2);
      ctx.strokeStyle = hexToRgba(teamColor, 0.42);
      ctx.lineWidth = 1.4;
      ctx.setLineDash([8, 6]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Active electronic jammer distortion ring
    if (ship.alive && ship.jammingActive) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(ship.x, ship.y, shipRingR + 18, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(192, 132, 252, 0.28)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([3, 6, 10, 6]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Velocity vector arrow
    if (overlays.vectors) {
      const spd = Math.hypot(ship.vx, ship.vy);
      if (spd > 6) {
        const vx = ship.vx * 0.72;
        const vy = ship.vy * 0.72;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(ship.x, ship.y);
        ctx.lineTo(ship.x + vx, ship.y + vy);
        ctx.strokeStyle = hexToRgba(teamColor, 0.65);
        ctx.lineWidth = 1.5;
        ctx.stroke();
        const a = Math.atan2(vy, vx);
        ctx.beginPath();
        ctx.moveTo(ship.x + vx, ship.y + vy);
        ctx.lineTo(ship.x + vx - Math.cos(a - 0.45) * 7, ship.y + vy - Math.sin(a - 0.45) * 7);
        ctx.lineTo(ship.x + vx - Math.cos(a + 0.45) * 7, ship.y + vy - Math.sin(a + 0.45) * 7);
        ctx.closePath();
        ctx.fillStyle = teamColor;
        ctx.fill();
        ctx.restore();
      }
    }

    // Render modular blocks in ship local space
    ctx.save();
    if (!ship.alive && ship.crewKnockedOut) {
      ctx.globalAlpha = 0.42;
    }
    ctx.translate(ship.x, ship.y);
    ctx.rotate(ship.angle);

    for (const b of ship.blocks) {
      if (b.destroyed) continue;
      this.drawShipBlock(
        ctx,
        b,
        teamColor,
        heatNorm,
        ship.radiatorAnim,
        ship.activeRadar,
        ship.modelScale ?? 1,
      );
    }
    ctx.restore();

    // Compact ship telemetry label directly above ship
    if (overlays.labels) {
      const aliveHp = ship.blocks.reduce((sum, b) => sum + (b.destroyed ? 0 : b.hp), 0);
      const maxHp = Math.max(1, ship.blocks.reduce((sum, b) => sum + b.maxHp, 0));
      const hpPct = Math.round((aliveHp / maxHp) * 100);
      const crewAlive = ship.crew.filter((c) => c.alive).length;
      const lx = ship.x;
      const ly = ship.y - Math.max(78, ship.stats.boundingRadius * 0.62 + 24);
      ctx.save();
      ctx.font = '600 11px "Noto Sans SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = !ship.alive ? '#fb7185' : teamColor;
      ctx.fillText(!ship.alive ? `${ship.name} (失能)` : ship.name, lx, ly - 10);

      // Tiny hull bar + heat indicator
      const barW = 58;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.fillRect(lx - barW / 2, ly - 6, barW, 4);
      ctx.fillStyle = !ship.alive ? '#64748b' : teamColor;
      ctx.fillRect(lx - barW / 2, ly - 6, barW * (hpPct / 100), 4);

      ctx.font = '500 10px "JetBrains Mono", monospace';
      ctx.fillStyle = ship.overheated ? '#ef4444' : ship.rwr?.missileWarning ? '#fb7185' : '#94a3b8';
      ctx.fillText(
        `${hpPct}% · ${Math.round(ship.deltaVRemaining)}m/s · ${Math.round(ship.tempK)}K · 员${crewAlive}/${ship.crew.length}`,
        lx,
        ly + 7,
      );
      ctx.restore();
    }
  }

  private drawShipBlock(
    ctx: CanvasRenderingContext2D,
    b: RuntimeBlock,
    teamColor: string,
    heatNorm: number,
    radAnim: number,
    activeRadar: boolean,
    modelScale: number,
  ): void {
    const def = resolveBlockDef(b.blockId, b.customBlockId, undefined, b.customDef);
    const s = CELL_WORLD_SIZE;
    const h = s / 2;

    ctx.save();
    ctx.translate(b.localX, b.localY);
    if (modelScale !== 1) {
      ctx.scale(modelScale, modelScale);
    }

    // Base block body
    if (b.blockId === 'custom' && b.customDef) {
      ctx.save();
      ctx.rotate((b.rot * Math.PI) / 2);
      ctx.fillStyle = b.flash > 0.22 ? '#e2e8f0' : b.customDef.color;
      ctx.strokeStyle = b.customDef.accentColor;
      ctx.lineWidth = 1;
      if (b.customDef.shape === 'wedge') {
        ctx.beginPath();
        ctx.moveTo(-h, -h);
        ctx.lineTo(h * 0.92, -h * 0.35);
        ctx.lineTo(h * 0.92, h * 0.35);
        ctx.lineTo(-h, h);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (b.customDef.shape === 'hex') {
        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2;
          const px = Math.cos(a) * h * 0.96;
          const py = Math.sin(a) * h * 0.96;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (b.customDef.shape === 'hollow') {
        ctx.fillRect(-h + 0.6, -h + 0.6, s - 1.2, s - 1.2);
        ctx.strokeRect(-h + 0.6, -h + 0.6, s - 1.2, s - 1.2);
        ctx.fillStyle = '#07090e';
        ctx.fillRect(-h * 0.48, -h * 0.48, s * 0.48, s * 0.48);
        ctx.strokeRect(-h * 0.48, -h * 0.48, s * 0.48, s * 0.48);
      } else {
        ctx.fillRect(-h + 0.6, -h + 0.6, s - 1.2, s - 1.2);
        ctx.strokeRect(-h + 0.6, -h + 0.6, s - 1.2, s - 1.2);
      }
      ctx.restore();
    } else if (def.id === 'angled' || def.id === 'ram_armor' || def.id === 'us_ram' || def.id === 'de_angled') {
      ctx.save();
      ctx.rotate((b.rot * Math.PI) / 2);
      ctx.beginPath();
      ctx.moveTo(-h, -h);
      ctx.lineTo(h * 0.9, -h * 0.35);
      ctx.lineTo(h * 0.9, h * 0.35);
      ctx.lineTo(-h, h);
      ctx.closePath();
      ctx.fillStyle = b.flash > 0.2 ? '#e2e8f0' : def.color;
      ctx.fill();
      ctx.strokeStyle = def.accentColor;
      ctx.lineWidth = def.radarCrossSection < 0 ? 1.15 : 1;
      ctx.stroke();
      ctx.restore();
    } else if (def.isRadiator && def.isRetractable) {
      const finScale = 0.28 + radAnim * 0.95;
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(-h + 1, -h + 1, s - 2, s - 2);
      const glowColor = getHeatGlowColor(heatNorm);
      ctx.fillStyle = glowColor;
      ctx.fillRect(-h * 0.88, -h * finScale, s * 0.88, s * finScale);
      ctx.strokeStyle = heatNorm > 0.4 ? '#fca5a5' : def.accentColor;
      ctx.lineWidth = 0.9;
      ctx.strokeRect(-h * 0.88, -h * finScale, s * 0.88, s * finScale);
    } else if (def.isRadiator) {
      ctx.fillStyle = getHeatGlowColor(heatNorm * 0.9);
      ctx.fillRect(-h + 1.5, -h + 2.5, s - 3, s - 5);
      ctx.strokeStyle = def.accentColor;
      ctx.lineWidth = 0.9;
      ctx.strokeRect(-h + 1.5, -h + 2.5, s - 3, s - 5);
    } else {
      ctx.fillStyle = b.flash > 0.25 ? '#f1f5f9' : def.color;
      ctx.fillRect(-h + 0.6, -h + 0.6, s - 1.2, s - 1.2);
      ctx.strokeStyle = def.faction !== 'neutral' ? def.accentColor : 'rgba(148, 163, 184, 0.35)';
      ctx.lineWidth = def.faction !== 'neutral' ? 0.95 : 0.8;
      ctx.strokeRect(-h + 0.6, -h + 0.6, s - 1.2, s - 1.2);
    }

    // Specific block details
    if (b.blockId === 'core') {
      ctx.fillStyle = teamColor;
      ctx.beginPath();
      ctx.arc(0, 0, h * 0.48, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(0, 0, h * 0.22, 0, Math.PI * 2);
      ctx.fill();
    } else if (def.powerGen >= 20 && def.heatGen >= 5) {
      ctx.fillStyle = def.faction !== 'neutral' ? def.accentColor : '#c084fc';
      ctx.beginPath();
      ctx.arc(0, 0, h * 0.42, 0, Math.PI * 2);
      ctx.fill();
    } else if (def.id === 'fuel' || (def.fuelMass ?? 0) > 0) {
      ctx.fillStyle = 'rgba(14, 165, 233, 0.45)';
      ctx.fillRect(-h + 3, -h + 3.5, s - 6, s - 7);
    } else if (def.category === 'thermal' && !def.isRadiator && def.heatCap >= 35) {
      ctx.fillStyle = heatNorm > 0.55 ? '#fb923c' : def.accentColor || '#6366f1';
      ctx.fillRect(-h + 3, -h + 3, s - 6, s - 6);
    } else if (def.towedDecoyHp) {
      ctx.strokeStyle = '#fb7185';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 0, h * 0.45, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#fb7185';
      ctx.beginPath();
      ctx.arc(0, 0, 2.2, 0, Math.PI * 2);
      ctx.fill();
    } else if (def.rwrRange && !def.radarRange && !def.irSensorRange) {
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(0, 0, h * 0.52, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, h * 0.22, 0, Math.PI * 2);
      ctx.fillStyle = '#fbbf24';
      ctx.fill();
    } else if (def.radarRange) {
      ctx.strokeStyle = activeRadar ? def.accentColor : '#475569';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, 0, h * 0.5, -Math.PI * 0.6, Math.PI * 0.6);
      ctx.stroke();
    } else if (def.irSensorRange) {
      ctx.fillStyle = def.accentColor || '#f472b6';
      ctx.beginPath();
      ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
      ctx.fill();
    } else if (def.jammerPower) {
      ctx.strokeStyle = activeRadar ? def.accentColor : '#475569';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 0, h * 0.38, 0, Math.PI * 2);
      ctx.stroke();
      if (activeRadar) {
        ctx.beginPath();
        ctx.arc(0, 0, h * 0.68, -Math.PI * 0.4, Math.PI * 0.4);
        ctx.stroke();
      }
    } else if (def.gyroTorque) {
      ctx.strokeStyle = def.accentColor;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(0, 0, h * 0.52, 0, Math.PI * 2);
      ctx.stroke();
    } else if (def.thrusterKind && def.thrusterKind !== 'rcs') {
      ctx.save();
      ctx.rotate((b.rot * Math.PI) / 2);
      ctx.fillStyle = def.accentColor;
      ctx.beginPath();
      ctx.moveTo(0, -h * 0.45);
      ctx.lineTo(h * 0.85, -h * 0.72);
      ctx.lineTo(h * 0.85, h * 0.72);
      ctx.lineTo(0, h * 0.45);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else if (def.weaponKind) {
      ctx.save();
      ctx.rotate(b.turretAngle);
      const rc = b.recoilOffset;
      ctx.fillStyle = def.accentColor;
      if (b.blockId === 'railgun' || (def.weaponKind === 'direct' && (def.projectileSpeed ?? 0) > 0)) {
        ctx.fillRect(-3 - rc, -3.2, 16, 2);
        ctx.fillRect(-3 - rc, 1.2, 16, 2);
      } else if (b.blockId === 'howitzer') {
        ctx.fillRect(-2 - rc, -3, 14, 6);
      } else if (b.blockId === 'autocannon' || def.weaponKind === 'chemical') {
        ctx.fillRect(-1 - rc, -1.6, 12, 3.2);
      } else if (def.weaponKind === 'direct' || def.weaponKind === 'pd') {
        ctx.beginPath();
        ctx.arc(0, 0, 4.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillRect(0, -1.4, 9, 2.8);
      } else if (def.weaponKind === 'guided') {
        ctx.fillStyle =
          def.missileSeeker === 'arh'
            ? '#38bdf8'
            : def.missileSeeker === 'sarh'
              ? '#06b6d4'
              : '#ef4444';
        ctx.fillRect(-4, -4.5, 9, 3);
        ctx.fillRect(-4, 1.5, 9, 3);
      }
      ctx.restore();
    }

    // Damage darkening crack overlay
    const hpRatio = b.hp / b.maxHp;
    if (hpRatio < 0.7) {
      ctx.fillStyle = `rgba(7, 9, 14, ${(1 - hpRatio) * 0.65})`;
      ctx.fillRect(-h + 0.6, -h + 0.6, s - 1.2, s - 1.2);
    }

    ctx.restore();
  }
}

function getHeatGlowColor(norm: number): string {
  const n = Math.max(0, Math.min(1, norm));
  if (n < 0.28) return '#1e423d';
  if (n < 0.55) return '#6b5324';
  if (n < 0.8) return '#d95b1e';
  return '#ff5555';
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(56, 189, 248, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
