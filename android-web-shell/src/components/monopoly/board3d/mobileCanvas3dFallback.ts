import type { LocaleCode, ThemeMode } from '../../../shell/shellTypes';
import {
  BOARD_TILES,
  COLOR_GROUP_PALETTES,
  PLAYER_COLORS,
  TOKEN_BY_ID,
  formatVndK,
  getTileShortName,
} from '../boardData';
import {
  computeCompletedMonopolies,
  getTileBuildingAnchorNorm,
  getTileRectNorm,
} from '../monopolyBoardMath';
import { getMonopolyStrings } from '../monopolyStrings';
import type { MonopolyGameState } from '../monopolyTypes';
import { getLoadedTokenImage } from './mobileBoardAtlas';
import { Board3DSimulation, normToWorldXZ } from './mobileBoard3dSim';
import {
  buildOrbitViewProj,
  mat4Identity,
  projectWorldPoint,
  unprojectRayToBoardPlane,
} from './mobileWebglGeometry';

interface ProjectedQuad {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  x3: number;
  y3: number;
}

/**
 * Automatic seamless Canvas2D 3D Isometric / Perspective Fallback renderer.
 * Runs whenever `getContext('webgl2')` returns null (emulators, blocklisted GPUs, jsdom)
 * or when `webglcontextlost` fires, sharing the exact same camera, ray-pick, and simulation.
 */
export class MobileCanvas3dFallback {
  private lastViewProj: Float32Array = mat4Identity();

  render(
    canvas: HTMLCanvasElement,
    sim: Board3DSimulation,
    state: MonopolyGameState,
    locale: LocaleCode,
    theme: ThemeMode,
    selectedTileIndex: number | null,
    cssW: number,
    cssH: number,
    dpr: number,
    onAsyncDirty: () => void,
  ): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      // Still update viewProj so ray-picking works in headless/jsdom tests!
      const aspect = Math.max(0.2, cssW / Math.max(1, cssH));
      this.lastViewProj = buildOrbitViewProj(
        sim.camera.yaw,
        sim.camera.pitch,
        sim.camera.distance,
        sim.camera.targetX,
        sim.camera.targetZ,
        aspect,
      ).viewProj;
      return;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const isLight = theme === 'light';
    ctx.fillStyle = isLight ? '#e4eae4' : '#0b1612';
    ctx.fillRect(0, 0, cssW, cssH);

    const aspect = Math.max(0.2, cssW / Math.max(1, cssH));
    // Slight extra framing margin in Canvas2D fallback so corner tiles never touch viewport edges
    const { viewProj } = buildOrbitViewProj(
      sim.camera.yaw,
      sim.camera.pitch,
      sim.camera.distance * 1.06,
      sim.camera.targetX * 0.6,
      sim.camera.targetZ * 0.6,
      aspect,
    );
    this.lastViewProj = viewProj;

    const proj = (wx: number, wy: number, wz: number) =>
      projectWorldPoint(viewProj, wx, wy, wz, cssW, cssH);

    const fillPoly = (pts: Array<{ x: number; y: number }>, fill: string, stroke?: string, lw = 1) => {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      if (stroke) {
        ctx.lineWidth = lw;
        ctx.strokeStyle = stroke;
        ctx.stroke();
      }
    };

    const drawBox = (
      cx: number,
      baseY: number,
      cz: number,
      sx: number,
      sy: number,
      sz: number,
      topCol: string,
      sideCol: string,
      darkCol: string,
    ) => {
      const hx = sx * 0.5;
      const hz = sz * 0.5;
      const b0 = proj(cx - hx, baseY, cz - hz);
      const b1 = proj(cx + hx, baseY, cz - hz);
      const b2 = proj(cx + hx, baseY, cz + hz);
      const b3 = proj(cx - hx, baseY, cz + hz);
      const t0 = proj(cx - hx, baseY + sy, cz - hz);
      const t1 = proj(cx + hx, baseY + sy, cz - hz);
      const t2 = proj(cx + hx, baseY + sy, cz + hz);
      const t3 = proj(cx - hx, baseY + sy, cz + hz);

      const faces: Array<{ pts: Array<{ x: number; y: number }>; depth: number; col: string }> = [
        { pts: [b3, b2, t2, t3], depth: (b3.depth + b2.depth) * 0.5, col: sideCol },
        { pts: [b1, b0, t0, t1], depth: (b1.depth + b0.depth) * 0.5, col: darkCol },
        { pts: [b2, b1, t1, t2], depth: (b2.depth + b1.depth) * 0.5, col: darkCol },
        { pts: [b0, b3, t3, t0], depth: (b0.depth + b3.depth) * 0.5, col: sideCol },
      ];
      faces.sort((a, b) => b.depth - a.depth);
      for (const f of faces) fillPoly(f.pts, f.col);
      fillPoly([t0, t1, t2, t3], topCol, 'rgba(0,0,0,0.2)', 0.7);
    };

    // 1. Sculpted 3D Tabletop Plinth
    drawBox(0, -0.055, 0, 1.07, 0.054, 1.07, '#5d341a', '#3a1f0f', '#271308');

    const boardQuad: ProjectedQuad = (() => {
      const a = proj(-0.5, 0, -0.5);
      const b = proj(0.5, 0, -0.5);
      const c = proj(0.5, 0, 0.5);
      const d = proj(-0.5, 0, 0.5);
      return { x0: a.x, y0: a.y, x1: b.x, y1: b.y, x2: c.x, y2: c.y, x3: d.x, y3: d.y };
    })();
    fillPoly(
      [
        { x: boardQuad.x0, y: boardQuad.y0 },
        { x: boardQuad.x1, y: boardQuad.y1 },
        { x: boardQuad.x2, y: boardQuad.y2 },
        { x: boardQuad.x3, y: boardQuad.y3 },
      ],
      '#132b21',
      '#dfa844',
      2,
    );

    const str = getMonopolyStrings(locale);
    const playerColorById = new Map<string, string>();
    state.players.forEach((p, idx) => {
      playerColorById.set(p.id, PLAYER_COLORS[idx % PLAYER_COLORS.length]);
    });
    const monopolies = computeCompletedMonopolies(state);
    const activePlayer = state.players[state.currentPlayerIndex];

    // 2. Project & paint all 40 tiles crisply on y = 0
    const tileFill = isLight ? '#f9f5eb' : '#1e2823';
    const tileInk = isLight ? '#1c2420' : '#f4efe4';
    for (const tile of BOARD_TILES) {
      const r = getTileRectNorm(tile.index);
      const w0 = normToWorldXZ(r.x, r.y);
      const w1 = normToWorldXZ(r.x + r.w, r.y);
      const w2 = normToWorldXZ(r.x + r.w, r.y + r.h);
      const w3 = normToWorldXZ(r.x, r.y + r.h);
      const p0 = proj(w0.x, 0.001, w0.z);
      const p1 = proj(w1.x, 0.001, w1.z);
      const p2 = proj(w2.x, 0.001, w2.z);
      const p3 = proj(w3.x, 0.001, w3.z);

      const prop = state.properties[tile.index];
      const ownerColor = prop?.ownerId ? playerColorById.get(prop.ownerId) : undefined;
      const isSelected = selectedTileIndex === tile.index;
      const isMono = Boolean(tile.colorGroup && monopolies.has(tile.colorGroup));
      const isActive = Boolean(activePlayer && !activePlayer.bankrupt && activePlayer.position === tile.index);
      const isSpotlightTile = Boolean(sim.cardSpotlight && sim.cardSpotlight.tileIndex === tile.index);
      const spotIsChance = sim.cardSpotlight?.deck === 'chance';

      fillPoly(
        [p0, p1, p2, p3],
        isSpotlightTile
          ? spotIsChance
            ? 'rgba(251, 191, 36, 0.85)'
            : 'rgba(56, 189, 248, 0.82)'
          : isActive
            ? isLight
              ? '#fef3c7'
              : '#332c19'
            : tileFill,
        isSpotlightTile
          ? spotIsChance
            ? '#ef4444'
            : '#14b8a6'
          : isSelected
            ? '#facc15'
            : ownerColor ?? 'rgba(202, 152, 64, 0.48)',
        isSpotlightTile ? 3.2 : isSelected ? 2.4 : ownerColor ? (isMono ? 2.2 : 1.7) : 0.85,
      );

      // Inward color band
      if (tile.colorGroup) {
        const pal = COLOR_GROUP_PALETTES[tile.colorGroup];
        const bFrac = 0.24;
        let bx0 = r.x;
        let by0 = r.y;
        let bx1 = r.x + r.w;
        let by1 = r.y + r.h;
        if (r.side === 'bottom') by1 = r.y + r.h * bFrac;
        else if (r.side === 'top') by0 = r.y + r.h * (1 - bFrac);
        else if (r.side === 'left') bx0 = r.x + r.w * (1 - bFrac);
        else if (r.side === 'right') bx1 = r.x + r.w * bFrac;
        const bw0 = normToWorldXZ(bx0, by0);
        const bw1 = normToWorldXZ(bx1, by0);
        const bw2 = normToWorldXZ(bx1, by1);
        const bw3 = normToWorldXZ(bx0, by1);
        fillPoly(
          [
            proj(bw0.x, 0.002, bw0.z),
            proj(bw1.x, 0.002, bw1.z),
            proj(bw2.x, 0.002, bw2.z),
            proj(bw3.x, 0.002, bw3.z),
          ],
          pal.hex,
        );
      }

      // Tile center label when tile projects large enough to read cleanly
      const centerW = normToWorldXZ(r.cx, r.cy);
      const cp = proj(centerW.x, 0.002, centerW.z);
      const tileScreenW = Math.hypot(p1.x - p0.x, p1.y - p0.y);
      if (tileScreenW >= 18) {
        ctx.save();
        ctx.fillStyle = tileInk;
        ctx.font = `700 ${Math.max(7, Math.min(10, Math.round(tileScreenW * 0.26)))}px -apple-system, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(getTileShortName(tile, locale), cp.x, cp.y - 2, tileScreenW * 0.92);
        if (tile.price) {
          ctx.fillStyle = '#dfa844';
          ctx.font = `800 ${Math.max(6.5, Math.min(9, Math.round(tileScreenW * 0.22)))}px -apple-system, sans-serif`;
          ctx.fillText(formatVndK(tile.price), cp.x, cp.y + 8, tileScreenW * 0.9);
        }
        ctx.restore();
      }
    }

    // Center emblem label + matching center deck spotlight glow
    if (sim.cardSpotlight) {
      const sp = sim.cardSpotlight;
      const dp = proj(sp.deckWx, 0.005, sp.deckWz);
      const isCh = sp.deck === 'chance';
      const pulse = 0.85 + 0.2 * Math.sin(sim.timeSec * 9);
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(dp.x, dp.y, cssW * 0.08 * pulse, cssW * 0.048 * pulse, 0, 0, Math.PI * 2);
      ctx.fillStyle = isCh ? 'rgba(251, 191, 36, 0.36)' : 'rgba(56, 189, 248, 0.36)';
      ctx.fill();
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = isCh ? '#ef4444' : '#14b8a6';
      ctx.stroke();
      ctx.restore();
    }

    const cMid = proj(0, 0.002, -0.08);
    ctx.save();
    ctx.fillStyle = '#e8c374';
    ctx.font = '800 9px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(str.boardEyebrow, cMid.x, cMid.y - 10);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 14px -apple-system, sans-serif';
    ctx.fillText(str.gameTitle.toUpperCase(), cMid.x, cMid.y + 6);
    ctx.restore();

    // 3. Collect painter-sorted 3D drawables (buildings, tokens, dice, VFX particles)
    const drawables: Array<{ depth: number; draw: () => void }> = [];

    // Buildings
    for (const tile of BOARD_TILES) {
      const prop = state.properties[tile.index];
      if (!prop || (!prop.hotel && prop.houses <= 0)) continue;
      const dropT = sim.buildingDropTimers.get(tile.index);
      const dropY = dropT !== undefined ? Math.pow(1 - Math.min(1, dropT / 0.65), 2) * 0.16 : 0;

      if (prop.hotel) {
        const anchor = getTileBuildingAnchorNorm(tile.index, 0, 1);
        const w = normToWorldXZ(anchor.x, anchor.y);
        const p = proj(w.x, 0.02 + dropY, w.z);
        drawables.push({
          depth: p.depth,
          draw: () => drawBox(w.x, 0.002 + dropY, w.z, 0.04, 0.046, 0.028, '#dfa844', '#dc2626', '#991b1b'),
        });
      } else {
        for (let i = 0; i < prop.houses; i += 1) {
          const anchor = getTileBuildingAnchorNorm(tile.index, i, prop.houses);
          const w = normToWorldXZ(anchor.x, anchor.y);
          const p = proj(w.x, 0.015 + dropY, w.z);
          drawables.push({
            depth: p.depth,
            draw: () => drawBox(w.x, 0.002 + dropY, w.z, 0.016, 0.024, 0.016, '#4ade80', '#16a34a', '#15803d'),
          });
        }
      }
    }

    // Upright Pedestal Tokens
    for (const tok of sim.tokens.values()) {
      const gp = proj(tok.x, 0.002, tok.z);
      const tp = proj(tok.x, tok.y + 0.042, tok.z);
      drawables.push({
        depth: gp.depth,
        draw: () => {
          const r = Math.max(10, Math.min(20, (cssW / Math.max(0.8, sim.camera.distance)) * 0.042));
          // Active rotating gold ring
          if (tok.isTurn) {
            ctx.save();
            ctx.beginPath();
            ctx.ellipse(gp.x, gp.y, r * 1.25, r * 0.65, 0, 0, Math.PI * 2);
            ctx.lineWidth = 2.2;
            ctx.strokeStyle = '#facc15';
            ctx.stroke();
            ctx.restore();
          }
          // Brass pedestal disc
          ctx.save();
          ctx.beginPath();
          ctx.ellipse(gp.x, gp.y, r * 0.85, r * 0.42, 0, 0, Math.PI * 2);
          ctx.fillStyle = '#c88a2e';
          ctx.fill();
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = tok.color;
          ctx.stroke();

          // Upright token medallion
          const img = getLoadedTokenImage(tok.tokenId, onAsyncDirty);
          ctx.beginPath();
          ctx.arc(tp.x, tp.y, r * 0.82, 0, Math.PI * 2);
          ctx.fillStyle = '#111c17';
          ctx.fill();
          ctx.lineWidth = 2.2;
          ctx.strokeStyle = tok.color;
          ctx.stroke();
          if (img) {
            ctx.save();
            ctx.beginPath();
            ctx.arc(tp.x, tp.y, r * 0.72, 0, Math.PI * 2);
            ctx.clip();
            ctx.drawImage(img, tp.x - r * 0.72, tp.y - r * 0.72, r * 1.44, r * 1.44);
            ctx.restore();
          } else {
            ctx.fillStyle = '#ffffff';
            ctx.font = '800 9px -apple-system, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(TOKEN_BY_ID[tok.tokenId].symbol, tp.x, tp.y);
          }
          ctx.restore();
        },
      });
    }

    // 3D Ivory Dice
    const d = sim.dice;
    const drawDieAt = (wx: number, wy: number, wz: number, val: number) => {
      const p = proj(wx, wy, wz);
      drawables.push({
        depth: p.depth,
        draw: () => {
          drawBox(wx, wy - 0.026, wz, 0.056, 0.056, 0.056, '#fffdf5', '#efe2c6', '#cbb68e');
          const topP = proj(wx, wy + 0.032, wz);
          ctx.save();
          ctx.fillStyle = val === 1 || val === 4 ? '#c92a2a' : '#18181b';
          ctx.font = '900 12px -apple-system, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(String(val), topP.x, topP.y);
          ctx.restore();
        },
      });
    };
    drawDieAt(d.x1, d.y1, d.z1, d.values[0]);
    drawDieAt(d.x2, d.y2, d.z2, d.values[1]);

    // 3D VFX particles (Coins, Bezier Rent Streams, Ripples, Jail Bars, Confetti)
    for (const pt of sim.particles) {
      const localAge = pt.age - pt.delay;
      if (localAge < 0) continue;
      const p = proj(pt.x, pt.y, pt.z);
      drawables.push({
        depth: p.depth,
        draw: () => {
          const r = Math.max(3, cssW * pt.scale * 0.45);
          if (pt.kind === 'coin' || pt.kind === 'bezier_coin') {
            ctx.beginPath();
            ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
            ctx.fillStyle = '#eab308';
            ctx.fill();
            ctx.lineWidth = 1;
            ctx.strokeStyle = '#fffbeb';
            ctx.stroke();
          } else if (pt.kind === 'ripple') {
            const t = Math.min(1, localAge / pt.life);
            const rr = (0.04 + t * pt.scale) * cssW * 0.42;
            ctx.save();
            ctx.globalAlpha = 1 - t;
            ctx.beginPath();
            ctx.ellipse(p.x, p.y, rr, rr * 0.52, 0, 0, Math.PI * 2);
            ctx.lineWidth = 2;
            ctx.strokeStyle = `rgb(${Math.round(pt.color[0] * 255)},${Math.round(pt.color[1] * 255)},${Math.round(pt.color[2] * 255)})`;
            ctx.stroke();
            ctx.restore();
          } else if (pt.kind === 'jail_bar') {
            const pBot = proj(pt.x, Math.max(0.002, pt.y - 0.055), pt.z);
            const pTop = proj(pt.x, pt.y + 0.055, pt.z);
            ctx.beginPath();
            ctx.moveTo(pBot.x, pBot.y);
            ctx.lineTo(pTop.x, pTop.y);
            ctx.lineWidth = 3;
            ctx.strokeStyle = '#e2e8f0';
            ctx.stroke();
          } else {
            ctx.fillStyle = `rgb(${Math.round(pt.color[0] * 255)},${Math.round(pt.color[1] * 255)},${Math.round(pt.color[2] * 255)})`;
            ctx.fillRect(p.x - r * 0.5, p.y - r * 0.5, r, r * 0.65);
          }
        },
      });
    }

    drawables.sort((a, b) => b.depth - a.depth);
    for (const item of drawables) item.draw();
  }

  rayPickBoardWorld(ndcX: number, ndcY: number): { x: number; z: number } | null {
    return unprojectRayToBoardPlane(this.lastViewProj, ndcX, ndcY);
  }
}
