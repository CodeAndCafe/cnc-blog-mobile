import type { LocaleCode, ThemeMode } from '../../../shell/shellTypes';
import {
  BOARD_TILES,
  COLOR_GROUP_PALETTES,
  PLAYER_COLORS,
  TOKEN_SPECS,
  formatVndK,
  getTileShortName,
  resolveMonopolyAssetUrl,
} from '../boardData';
import { computeCompletedMonopolies, getTileRectNorm } from '../monopolyBoardMath';
import { getMonopolyStrings } from '../monopolyStrings';
import type { MonopolyGameState, TokenId } from '../monopolyTypes';

export const ATLAS_SIZE = 1024;
const BOARD_PAD = 24;
const BOARD_SPAN = ATLAS_SIZE - BOARD_PAD * 2;

const imageCache = new Map<string, HTMLImageElement | 'error'>();

function getCachedImage(fileName: string, onLoad: () => void): HTMLImageElement | null {
  const existing = imageCache.get(fileName);
  if (existing === 'error') return null;
  if (existing) return existing.complete && existing.naturalWidth > 0 ? existing : null;

  if (typeof Image === 'undefined') return null;
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    onLoad();
  };
  img.onerror = () => {
    imageCache.set(fileName, 'error');
  };
  img.src = resolveMonopolyAssetUrl(fileName);
  imageCache.set(fileName, img);
  return img.complete && img.naturalWidth > 0 ? img : null;
}

export function getLoadedTokenImage(tokenId: TokenId, onLoad: () => void): HTMLImageElement | null {
  const spec = TOKEN_SPECS.find((t) => t.id === tokenId);
  if (!spec) return null;
  return getCachedImage(spec.artworkFile, onLoad);
}

/** Builds a lightweight cache signature so the 1024x1024 atlas only redraws when visual board state changes. */
export function computeAtlasSignature(
  state: MonopolyGameState,
  locale: LocaleCode,
  theme: ThemeMode,
  selectedTileIndex: number | null,
  imageLoadGen: number,
): string {
  const activePos = state.players[state.currentPlayerIndex]?.position ?? -1;
  let propSig = '';
  for (let i = 0; i < 40; i += 1) {
    const p = state.properties[i];
    if (!p || !p.ownerId) continue;
    propSig += `${i}:${p.ownerId}:${p.mortgaged ? 1 : 0}:${p.hotel ? 5 : p.houses};`;
  }
  return `${locale}|${theme}|${selectedTileIndex ?? -1}|${activePos}|${state.bankHousesRemaining}|${state.bankHotelsRemaining}|${state.freeParkingPot}|${state.rules.freeParkingPot ? 1 : 0}|${imageLoadGen}|${propSig}`;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.arcTo(x + w, y, x + w, y + rad, rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.arcTo(x + w, y + h, x + w - rad, y + h, rad);
  ctx.lineTo(x + rad, y + h);
  ctx.arcTo(x, y + h, x, y + h - rad, rad);
  ctx.lineTo(x, y + rad);
  ctx.arcTo(x, y, x + rad, y, rad);
  ctx.closePath();
}

/** Paints the full 40-tile Vietnamese Monopoly board onto a 1024x1024 Canvas2D atlas. */
export function renderMonopolyBoardAtlas(
  canvas: HTMLCanvasElement,
  state: MonopolyGameState,
  locale: LocaleCode,
  theme: ThemeMode,
  selectedTileIndex: number | null,
  onImageLoaded: () => void,
): boolean {
  if (canvas.width !== ATLAS_SIZE || canvas.height !== ATLAS_SIZE) {
    canvas.width = ATLAS_SIZE;
    canvas.height = ATLAS_SIZE;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;

  const str = getMonopolyStrings(locale);
  const isLight = theme === 'light';
  const tileBg = isLight ? '#f9f5eb' : '#1d2722';
  const tileInk = isLight ? '#18221d' : '#f4efe3';
  const tileBorder = isLight ? 'rgba(62, 48, 24, 0.34)' : 'rgba(223, 168, 68, 0.36)';

  // 1. Luxury dark-mahogany lacquer outer border + gold filigree inset
  const frameGrad = ctx.createLinearGradient(0, 0, ATLAS_SIZE, ATLAS_SIZE);
  frameGrad.addColorStop(0, '#5d341a');
  frameGrad.addColorStop(0.5, '#341b0d');
  frameGrad.addColorStop(1, '#6c4122');
  ctx.fillStyle = frameGrad;
  ctx.fillRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);

  ctx.strokeStyle = 'rgba(223, 168, 68, 0.72)';
  ctx.lineWidth = 4;
  ctx.strokeRect(10, 10, ATLAS_SIZE - 20, ATLAS_SIZE - 20);

  // Inner backing behind tile grid
  ctx.fillStyle = isLight ? '#d2b47c' : '#2a2216';
  ctx.fillRect(BOARD_PAD, BOARD_PAD, BOARD_SPAN, BOARD_SPAN);

  const playerColorById = new Map<string, string>();
  state.players.forEach((p, idx) => {
    playerColorById.set(p.id, PLAYER_COLORS[idx % PLAYER_COLORS.length]);
  });
  const monopolies = computeCompletedMonopolies(state);
  const activePlayer = state.players[state.currentPlayerIndex];

  // 2. Center Vietnamese Medallion Arena
  const centerX = BOARD_PAD + (1.5 / 12) * BOARD_SPAN;
  const centerY = BOARD_PAD + (1.5 / 12) * BOARD_SPAN;
  const centerW = (9 / 12) * BOARD_SPAN;
  const centerH = (9 / 12) * BOARD_SPAN;

  const centerGrad = ctx.createRadialGradient(
    centerX + centerW * 0.5,
    centerY + centerH * 0.5,
    30,
    centerX + centerW * 0.5,
    centerY + centerH * 0.5,
    centerW * 0.65,
  );
  centerGrad.addColorStop(0, '#1e4b38');
  centerGrad.addColorStop(1, '#0b1e16');
  ctx.fillStyle = centerGrad;
  ctx.fillRect(centerX, centerY, centerW, centerH);

  const centerImg = getCachedImage('board-center.webp', onImageLoaded);
  if (centerImg) {
    ctx.save();
    ctx.globalAlpha = 0.44;
    ctx.drawImage(centerImg, centerX, centerY, centerW, centerH);
    ctx.restore();
  }

  // Ornate center double gold border
  ctx.strokeStyle = 'rgba(223, 168, 68, 0.55)';
  ctx.lineWidth = 3;
  ctx.strokeRect(centerX + 12, centerY + 12, centerW - 24, centerH - 24);
  ctx.strokeStyle = 'rgba(223, 168, 68, 0.25)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(centerX + 20, centerY + 20, centerW - 40, centerH - 40);

  // Supply bar along top of center arena
  ctx.save();
  ctx.font = '800 18px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const supplyTxt = `${str.supplyHouses}: ${state.bankHousesRemaining}/32   ·   ${str.supplyHotels}: ${state.bankHotelsRemaining}/12${
    state.rules.freeParkingPot ? `   ·   ${str.supplyPot}: ${formatVndK(state.freeParkingPot)}` : ''
  }`;
  drawRoundedRect(ctx, centerX + 54, centerY + 34, centerW - 108, 36, 18);
  ctx.fillStyle = 'rgba(9, 22, 17, 0.8)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(223, 168, 68, 0.55)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#f8e4b0';
  ctx.fillText(supplyTxt, centerX + centerW * 0.5, centerY + 53);
  ctx.restore();

  // Chance & Community Chest angled deck slots
  const drawDeckSlot = (
    dx: number,
    dy: number,
    angle: number,
    imgFile: string,
    fallback: string,
    bg: string,
  ) => {
    ctx.save();
    ctx.translate(dx, dy);
    ctx.rotate(angle);
    drawRoundedRect(ctx, -56, -74, 112, 148, 12);
    ctx.fillStyle = bg;
    ctx.fill();
    const deckImg = getCachedImage(imgFile, onImageLoaded);
    if (deckImg) {
      ctx.save();
      ctx.clip();
      ctx.drawImage(deckImg, -56, -74, 112, 148);
      ctx.restore();
    } else {
      ctx.fillStyle = '#fde68a';
      ctx.font = '900 18px -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(fallback, 0, 0);
    }
    drawRoundedRect(ctx, -56, -74, 112, 148, 12);
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(248, 228, 176, 0.78)';
    ctx.stroke();
    ctx.restore();
  };

  drawDeckSlot(centerX + 128, centerY + 215, -0.22, 'deck-chance.webp', str.deckChance, '#9a3412');
  drawDeckSlot(
    centerX + centerW - 128,
    centerY + 215,
    0.22,
    'deck-chest.webp',
    str.deckChest,
    '#065f46',
  );

  // Center Vietnamese crest medallion
  ctx.save();
  drawRoundedRect(ctx, centerX + centerW * 0.5 - 156, centerY + 122, 312, 86, 18);
  ctx.fillStyle = 'rgba(10, 24, 18, 0.86)';
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = '#dfa844';
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#e8c374';
  ctx.font = '800 15px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(str.boardEyebrow, centerX + centerW * 0.5, centerY + 148);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 30px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(str.gameTitle.toUpperCase(), centerX + centerW * 0.5, centerY + 182);
  ctx.restore();

  // Subtle dice arena target ring in lower center
  ctx.save();
  ctx.beginPath();
  ctx.arc(centerX + centerW * 0.5, centerY + centerH * 0.64, 118, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(8, 22, 16, 0.45)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(223, 168, 68, 0.35)';
  ctx.stroke();
  ctx.restore();

  // 3 Regional monuments strip at bottom of center arena
  const monuments = ['monument-north.webp', 'monument-central.webp', 'monument-south.webp'] as const;
  monuments.forEach((mFile, idx) => {
    const mImg = getCachedImage(mFile, onImageLoaded);
    if (!mImg) return;
    const mx = centerX + centerW * 0.5 - 120 + idx * 90;
    const my = centerY + centerH - 96;
    ctx.save();
    drawRoundedRect(ctx, mx, my, 60, 60, 12);
    ctx.clip();
    ctx.drawImage(mImg, mx, my, 60, 60);
    ctx.restore();
    drawRoundedRect(ctx, mx, my, 60, 60, 12);
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(248, 228, 176, 0.55)';
    ctx.stroke();
  });

  // 3. Draw all 40 tiles with crisp 4-side inward orientation
  for (const tile of BOARD_TILES) {
    const r = getTileRectNorm(tile.index);
    const tx = BOARD_PAD + r.x * BOARD_SPAN;
    const ty = BOARD_PAD + r.y * BOARD_SPAN;
    const tw = r.w * BOARD_SPAN;
    const th = r.h * BOARD_SPAN;
    const prop = state.properties[tile.index];
    const ownerColor = prop?.ownerId ? playerColorById.get(prop.ownerId) : undefined;
    const palette = tile.colorGroup ? COLOR_GROUP_PALETTES[tile.colorGroup] : undefined;
    const isSelected = selectedTileIndex === tile.index;
    const isActive = Boolean(activePlayer && !activePlayer.bankrupt && activePlayer.position === tile.index);
    const isMonopoly = Boolean(tile.colorGroup && monopolies.has(tile.colorGroup));

    // Base tile fill
    ctx.fillStyle = tileBg;
    ctx.fillRect(tx + 1, ty + 1, tw - 2, th - 2);

    if (isActive) {
      ctx.fillStyle = 'rgba(223, 168, 68, 0.24)';
      ctx.fillRect(tx + 1, ty + 1, tw - 2, th - 2);
    }

    // Inward-facing color band
    let innerX = tx + 2;
    let innerY = ty + 2;
    let innerW = tw - 4;
    let innerH = th - 4;

    if (palette) {
      const bandThick = r.side === 'left' || r.side === 'right' ? tw * 0.23 : th * 0.23;
      ctx.fillStyle = palette.hex;
      if (r.side === 'bottom') {
        ctx.fillRect(tx + 1, ty + 1, tw - 2, bandThick);
        innerY += bandThick;
        innerH -= bandThick;
      } else if (r.side === 'top') {
        ctx.fillRect(tx + 1, ty + th - bandThick - 1, tw - 2, bandThick);
        innerH -= bandThick;
      } else if (r.side === 'left') {
        ctx.fillRect(tx + tw - bandThick - 1, ty + 1, bandThick, th - 2);
        innerW -= bandThick;
      } else if (r.side === 'right') {
        ctx.fillRect(tx + 1, ty + 1, bandThick, th - 2);
        innerX += bandThick;
        innerW -= bandThick;
      }
    }

    // Special Tile 10 Split: Barred Jail Cell (upper-right) + Just Visiting L-lane
    if (tile.index === 10) {
      const cellW = tw * 0.62;
      const cellH = th * 0.62;
      const cellX = tx + tw - cellW - 3;
      const cellY = ty + 3;
      ctx.fillStyle = isLight ? '#fee2e2' : '#3a1a1a';
      ctx.fillRect(cellX, cellY, cellW, cellH);
      ctx.strokeStyle = '#dc2626';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(cellX, cellY, cellW, cellH);
      ctx.strokeStyle = isLight ? '#475569' : '#cbd5e1';
      ctx.lineWidth = 2;
      for (let b = 1; b <= 3; b += 1) {
        const bx = cellX + (cellW * b) / 4;
        ctx.beginPath();
        ctx.moveTo(bx, cellY + 2);
        ctx.lineTo(bx, cellY + cellH - 2);
        ctx.stroke();
      }
      ctx.fillStyle = isLight ? '#991b1b' : '#fecaca';
      ctx.font = '900 16px -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(str.jailCellLabel, cellX + cellW * 0.5, cellY + cellH * 0.52);

      ctx.fillStyle = tileInk;
      ctx.font = '800 13px -apple-system, sans-serif';
      ctx.fillText(str.jailVisitLabel, tx + tw * 0.34, ty + th - 16);
    } else {
      // Optional artwork icon
      const art = tile.artworkFile ? getCachedImage(tile.artworkFile, onImageLoaded) : null;
      const cx = innerX + innerW * 0.5;
      let textTop = innerY + innerH * 0.34;
      if (art) {
        const iconSize = Math.min(innerW * 0.54, innerH * 0.44, 48);
        ctx.drawImage(art, cx - iconSize * 0.5, innerY + 4, iconSize, iconSize);
        textTop = innerY + iconSize + 14;
      }

      // Crisp localized short label
      const label = getTileShortName(tile, locale);
      ctx.fillStyle = tileInk;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const fontSize = r.side === 'corner' ? 14 : 12;
      ctx.font = `800 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;

      const maxChars = r.side === 'corner' ? 11 : 10;
      if (label.length > maxChars && label.includes(' ')) {
        const parts = label.split(' ');
        const mid = Math.ceil(parts.length / 2);
        ctx.fillText(parts.slice(0, mid).join(' '), cx, textTop, innerW - 6);
        ctx.fillText(parts.slice(mid).join(' '), cx, textTop + fontSize + 1, innerW - 6);
      } else {
        ctx.fillText(label, cx, textTop + 4, innerW - 6);
      }

      if (tile.price) {
        ctx.fillStyle = isLight ? '#9a6418' : '#e8c374';
        ctx.font = '800 11.5px -apple-system, sans-serif';
        ctx.fillText(formatVndK(tile.price), cx, innerY + innerH - 11, innerW - 4);
      } else if (tile.taxAmount) {
        ctx.fillStyle = '#dc2626';
        ctx.font = '800 11.5px -apple-system, sans-serif';
        ctx.fillText(`-${formatVndK(tile.taxAmount)}`, cx, innerY + innerH - 11, innerW - 4);
      }
    }

    // Tile grid divider
    ctx.strokeStyle = tileBorder;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(tx + 1, ty + 1, tw - 2, th - 2);

    // Owner glowing border + corner gem + Monopoly gold highlight
    if (ownerColor) {
      ctx.strokeStyle = ownerColor;
      ctx.lineWidth = isMonopoly ? 4.5 : 3.2;
      ctx.strokeRect(tx + 3, ty + 3, tw - 6, th - 6);

      if (isMonopoly) {
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.85)';
        ctx.lineWidth = 1.8;
        ctx.strokeRect(tx + 6, ty + 6, tw - 12, th - 12);
      }

      ctx.beginPath();
      ctx.arc(tx + tw - 10, ty + th - 10, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = ownerColor;
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
    }

    // Mortgaged stamp overlay
    if (prop?.mortgaged) {
      ctx.save();
      ctx.translate(tx + tw * 0.5, ty + th * 0.5);
      ctx.rotate(-0.28);
      ctx.fillStyle = 'rgba(153, 27, 27, 0.78)';
      ctx.fillRect(-tw * 0.44, -10, tw * 0.88, 20);
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 10px -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(str.mortgagedStamp, 0, 1, tw * 0.82);
      ctx.restore();
    }

    // Selected tile crisp gold frame
    if (isSelected) {
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 4.5;
      ctx.strokeRect(tx + 2, ty + 2, tw - 4, th - 4);
    }
  }

  return true;
}

/** Generates a crisp 3x2 ivory dice pip atlas canvas (384x256) for WebGL2 3D dice. */
export function createDiceAtlasCanvas(): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const layouts: ReadonlyArray<ReadonlyArray<[number, number]>> = [
    [[0, 0]], // 1
    [[-0.45, -0.45], [0.45, 0.45]], // 2
    [[-0.48, -0.48], [0, 0], [0.48, 0.48]], // 3
    [[-0.45, -0.45], [0.45, -0.45], [-0.45, 0.45], [0.45, 0.45]], // 4
    [[-0.48, -0.48], [0.48, -0.48], [0, 0], [-0.48, 0.48], [0.48, 0.48]], // 5
    [[-0.45, -0.52], [0.45, -0.52], [-0.45, 0], [0.45, 0], [-0.45, 0.52], [0.45, 0.52]], // 6
  ];

  for (let face = 0; face < 6; face += 1) {
    const col = face % 3;
    const row = Math.floor(face / 3);
    const fx = col * 128;
    const fy = row * 128;

    const grad = ctx.createRadialGradient(fx + 52, fy + 48, 8, fx + 64, fy + 64, 92);
    grad.addColorStop(0, '#fffdf5');
    grad.addColorStop(0.75, '#f5ebd6');
    grad.addColorStop(1, '#d8c5a0');
    ctx.fillStyle = grad;
    ctx.fillRect(fx, fy, 128, 128);

    ctx.strokeStyle = 'rgba(138, 110, 66, 0.55)';
    ctx.lineWidth = 5;
    ctx.strokeRect(fx + 4, fy + 4, 120, 120);

    const isRed = face === 0 || face === 3;
    const pipR = face === 0 ? 15 : 11.5;
    for (const [pu, pv] of layouts[face]) {
      const px = fx + 64 + pu * 64;
      const py = fy + 64 + pv * 64;
      ctx.beginPath();
      ctx.arc(px, py, pipR, 0, Math.PI * 2);
      ctx.fillStyle = isRed ? '#c92a2a' : '#18181b';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(px - pipR * 0.28, py - pipR * 0.28, pipR * 0.3, 0, Math.PI * 2);
      ctx.fillStyle = isRed ? 'rgba(255, 210, 210, 0.55)' : 'rgba(255, 255, 255, 0.3)';
      ctx.fill();
    }
  }
  return canvas;
}
