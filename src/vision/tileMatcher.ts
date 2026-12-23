import { isAkaDora, tileToIndex, tilesToCounts, type TileId } from '../engine/tiles';

export interface ImagePatch {
  width: number;
  height: number;
  /** Standard RGBA Uint8ClampedArray (length = width * height * 4) */
  data: Uint8ClampedArray;
}

export interface TileDescriptor {
  /** 16x20 zero-mean unit-norm luminance grid (320 floats) */
  lumaGrid: number[];
  /** 8x10x3 unit-norm RGB chromaticity deviation grid (240 floats) */
  colorGrid: number[];
  /** 8x10 unit-norm Sobel edge magnitude grid (80 floats) */
  edgeGrid: number[];
  /** Mean interior edge magnitude (0..255 scale) — distinguishes blank Haku (5z) */
  edgeEnergy: number;
  /** Fraction of saturated red pixels in central 72% ROI */
  redRatio: number;
  /** Fraction of saturated red pixels in top half of central ROI (separates 0m vs 5m) */
  topHalfRedRatio: number;
  /** Mean brightness (0..255) */
  meanBrightness: number;
  /** Fraction of near-clipped white pixels (glare warning indicator) */
  glareRatio: number;
}

export interface CalibratedTemplate {
  id: string;
  tile: TileId;
  descriptor: TileDescriptor;
  thumbnailDataUrl: string;
  createdAt: number;
}

export interface TileMatchCandidate {
  tile: TileId;
  confidence: number;
  isAkaUpgrade?: boolean;
}

export interface MatchOptions {
  /** Restrict matching to only these tile types (e.g., player's closed hand in Discard mode!) */
  allowedTiles?: readonly TileId[];
  /** Already visible tiles (enforces max 4 copies per tile type) */
  usedTiles?: readonly TileId[];
  allowAka?: boolean;
  /** Minimum similarity score to report */
  minScore?: number;
}

const LUMA_W = 16;
const LUMA_H = 20;
const COARSE_W = 8;
const COARSE_H = 10;

function normalizeZeroMeanUnit(vec: number[]): number[] {
  const n = vec.length;
  if (n === 0) return vec;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += vec[i];
  mean /= n;

  let sqSum = 0;
  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const v = vec[i] - mean;
    out[i] = v;
    sqSum += v * v;
  }

  const norm = Math.sqrt(sqSum);
  if (norm < 1e-6) {
    return out.fill(0);
  }
  for (let i = 0; i < n; i++) {
    out[i] /= norm;
  }
  return out;
}

function normalizeUnit(vec: number[]): number[] {
  let sqSum = 0;
  for (let i = 0; i < vec.length; i++) sqSum += vec[i] * vec[i];
  const norm = Math.sqrt(sqSum);
  if (norm < 1e-6) return vec.map(() => 0);
  return vec.map((v) => v / norm);
}

function cosineDot(a: readonly number[], b: readonly number[]): number {
  const n = Math.min(a.length, b.length);
  let dot = 0;
  for (let i = 0; i < n; i++) {
    dot += a[i] * b[i];
  }
  return dot;
}

/**
 * Extracts an illumination-tolerant multi-cue visual descriptor from an RGBA image patch
 * cropped tightly around a single Mahjong tile face.
 */
export function extractTileDescriptor(patch: ImagePatch): TileDescriptor {
  const { width, height, data } = patch;
  // Crop slightly inward (8% margin) to avoid background table edge bleed
  const marginX = Math.floor(width * 0.08);
  const marginY = Math.floor(height * 0.08);
  const roiW = Math.max(1, width - marginX * 2);
  const roiH = Math.max(1, height - marginY * 2);

  // 1. Sample 16x20 raw luma grid
  const rawLuma = new Array<number>(LUMA_W * LUMA_H).fill(0);
  let totalBrightness = 0;
  let glarePixels = 0;
  let totalPixels = 0;
  let redPixels = 0;
  let topRedPixels = 0;
  let topPixels = 0;

  for (let gy = 0; gy < LUMA_H; gy++) {
    const y0 = marginY + Math.floor((gy * roiH) / LUMA_H);
    const y1 = Math.max(y0 + 1, marginY + Math.floor(((gy + 1) * roiH) / LUMA_H));

    for (let gx = 0; gx < LUMA_W; gx++) {
      const x0 = marginX + Math.floor((gx * roiW) / LUMA_W);
      const x1 = Math.max(x0 + 1, marginX + Math.floor(((gx + 1) * roiW) / LUMA_W));

      let cellLuma = 0;
      let count = 0;
      for (let y = y0; y < y1 && y < height; y++) {
        const isTopHalf = y < marginY + roiH * 0.5;
        for (let x = x0; x < x1 && x < width; x++) {
          const offset = (y * width + x) * 4;
          const r = data[offset];
          const g = data[offset + 1];
          const b = data[offset + 2];
          const luma = 0.299 * r + 0.587 * g + 0.114 * b;
          cellLuma += luma;
          totalBrightness += luma;
          count++;
          totalPixels++;

          // Glare check: very bright & desaturated
          const maxC = Math.max(r, g, b);
          const minC = Math.min(r, g, b);
          if (luma > 246 && maxC - minC < 14) {
            glarePixels++;
          }

          // Saturated red ink check (works across warm/cool lighting)
          const isRed = r > 125 && r - g > 42 && r - b > 42 && r > g * 1.45;
          if (isRed) {
            redPixels++;
            if (isTopHalf) topRedPixels++;
          }
          if (isTopHalf) topPixels++;
        }
      }
      rawLuma[gy * LUMA_W + gx] = count > 0 ? cellLuma / count : 0;
    }
  }

  // 2. Sample 8x10x3 color chromaticity deviation grid
  const rawColor = new Array<number>(COARSE_W * COARSE_H * 3).fill(0);
  for (let gy = 0; gy < COARSE_H; gy++) {
    const y0 = marginY + Math.floor((gy * roiH) / COARSE_H);
    const y1 = Math.max(y0 + 1, marginY + Math.floor(((gy + 1) * roiH) / COARSE_H));

    for (let gx = 0; gx < COARSE_W; gx++) {
      const x0 = marginX + Math.floor((gx * roiW) / COARSE_W);
      const x1 = Math.max(x0 + 1, marginX + Math.floor(((gx + 1) * roiW) / COARSE_W));

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let count = 0;
      for (let y = y0; y < y1 && y < height; y++) {
        for (let x = x0; x < x1 && x < width; x++) {
          const offset = (y * width + x) * 4;
          sumR += data[offset];
          sumG += data[offset + 1];
          sumB += data[offset + 2];
          count++;
        }
      }
      if (count > 0) {
        const mr = sumR / count;
        const mg = sumG / count;
        const mb = sumB / count;
        const avg = (mr + mg + mb) / 3;
        const base = (gy * COARSE_W + gx) * 3;
        rawColor[base] = mr - avg;
        rawColor[base + 1] = mg - avg;
        rawColor[base + 2] = mb - avg;
      }
    }
  }

  // 3. Compute 8x10 edge magnitude grid from the 16x20 luma grid (2x2 pooled Sobel)
  const rawEdge = new Array<number>(COARSE_W * COARSE_H).fill(0);
  let edgeSum = 0;
  let edgeCount = 0;
  for (let y = 1; y < LUMA_H - 1; y++) {
    for (let x = 1; x < LUMA_W - 1; x++) {
      const tl = rawLuma[(y - 1) * LUMA_W + (x - 1)];
      const tc = rawLuma[(y - 1) * LUMA_W + x];
      const tr = rawLuma[(y - 1) * LUMA_W + (x + 1)];
      const ml = rawLuma[y * LUMA_W + (x - 1)];
      const mr = rawLuma[y * LUMA_W + (x + 1)];
      const bl = rawLuma[(y + 1) * LUMA_W + (x - 1)];
      const bc = rawLuma[(y + 1) * LUMA_W + x];
      const br = rawLuma[(y + 1) * LUMA_W + (x + 1)];

      const gxVal = -tl + tr - 2 * ml + 2 * mr - bl + br;
      const gyVal = -tl - 2 * tc - tr + bl + 2 * bc + br;
      const mag = Math.sqrt(gxVal * gxVal + gyVal * gyVal) / 4;

      const ex = Math.floor(x / 2);
      const ey = Math.floor(y / 2);
      rawEdge[ey * COARSE_W + ex] += mag;
      edgeSum += mag;
      edgeCount++;
    }
  }

  return {
    lumaGrid: normalizeZeroMeanUnit(rawLuma),
    colorGrid: normalizeUnit(rawColor),
    edgeGrid: normalizeUnit(rawEdge),
    edgeEnergy: edgeCount > 0 ? edgeSum / edgeCount : 0,
    redRatio: totalPixels > 0 ? redPixels / totalPixels : 0,
    topHalfRedRatio: topPixels > 0 ? topRedPixels / topPixels : 0,
    meanBrightness: totalPixels > 0 ? totalBrightness / totalPixels : 0,
    glareRatio: totalPixels > 0 ? glarePixels / totalPixels : 0,
  };
}

/**
 * Computes similarity in [0, 1] between two tile descriptors.
 * Properly handles blank White Dragon (Haku / 5z) where structural gradients are near zero.
 */
export function computeDescriptorSimilarity(a: TileDescriptor, b: TileDescriptor): number {
  const aBlank = a.edgeEnergy < 6.5;
  const bBlank = b.edgeEnergy < 6.5;

  // Both near-blank white tiles (e.g., Japanese blank Haku)
  if (aBlank && bBlank) {
    const energyDiff = Math.abs(a.edgeEnergy - b.edgeEnergy);
    const brightDiff = Math.abs(a.meanBrightness - b.meanBrightness) / 255;
    return Math.max(0, Math.min(1, 0.96 - energyDiff * 0.03 - brightDiff * 0.25));
  }

  // One is blank and the other has strong pattern -> poor match
  if (aBlank !== bBlank) {
    const energyGap = Math.abs(a.edgeEnergy - b.edgeEnergy);
    return Math.max(0, 0.35 - energyGap * 0.015);
  }

  const lumaSim = Math.max(0, (cosineDot(a.lumaGrid, b.lumaGrid) + 1) / 2);
  const colorSim = Math.max(0, (cosineDot(a.colorGrid, b.colorGrid) + 1) / 2);
  const edgeSim = Math.max(0, cosineDot(a.edgeGrid, b.edgeGrid));

  // Penalize large red-ratio mismatch (helps distinguish red 5s & red dragons from green/blue tiles)
  const redPenalty = Math.min(0.18, Math.abs(a.redRatio - b.redRatio) * 0.55);

  const score = 0.52 * lumaSim + 0.26 * colorSim + 0.22 * edgeSim - redPenalty;
  return Math.max(0, Math.min(1, score));
}

/**
 * Color heuristic separating Red Fives (Aka Dora: 0m, 0p, 0s) from regular 5m, 5p, 5s.
 */
export function isLikelyRedFive(desc: TileDescriptor, baseTile: TileId): boolean {
  if (baseTile === '5m') {
    // Regular 5m has black 五 on top and red 萬 on bottom; Red 0m has red 五 on top too!
    return desc.topHalfRedRatio > 0.055 && desc.redRatio > 0.12;
  }
  if (baseTile === '5p' || baseTile === '5s') {
    // Regular 5p/5s have only 1 red center pip/stick (~2-6%); Red 0p/0s have all 5 red (~14%+)
    return desc.redRatio > 0.11;
  }
  return false;
}

export function upgradeToAkaIfDetected(
  tile: TileId,
  desc: TileDescriptor,
  allowAka: boolean
): { tile: TileId; upgraded: boolean } {
  if (!allowAka || isAkaDora(tile)) return { tile, upgraded: false };
  if (tile === '5m' && isLikelyRedFive(desc, '5m')) return { tile: '0m', upgraded: true };
  if (tile === '5p' && isLikelyRedFive(desc, '5p')) return { tile: '0p', upgraded: true };
  if (tile === '5s' && isLikelyRedFive(desc, '5s')) return { tile: '0s', upgraded: true };
  return { tile, upgraded: false };
}

/**
 * Matches a query tile descriptor against calibrated templates, applying Mahjong rules
 * (4-copy max, Discard-mode closed-hand restriction, and Aka Dora detection).
 */
export function matchTileAgainstTemplates(
  query: TileDescriptor,
  templates: readonly CalibratedTemplate[],
  options: MatchOptions = {}
): TileMatchCandidate[] {
  if (templates.length === 0) return [];

  const allowAka = options.allowAka ?? true;
  const minScore = options.minScore ?? 0;
  const usedCounts = options.usedTiles ? tilesToCounts(options.usedTiles) : null;
  const usedAkaSet = new Set<TileId>(
    (options.usedTiles ?? []).filter((t) => t === '0m' || t === '0p' || t === '0s')
  );
  const allowedSet = options.allowedTiles ? new Set(options.allowedTiles) : null;
  const allowedIndices = options.allowedTiles
    ? new Set(options.allowedTiles.map(tileToIndex))
    : null;

  const scoresByTile = new Map<TileId, number[]>();

  for (const tmpl of templates) {
    if (!allowAka && isAkaDora(tmpl.tile)) continue;

    // In Discard mode, allow matching a calibrated 5p template even if the closed hand holds 0p
    if (allowedSet && allowedIndices) {
      const idx = tileToIndex(tmpl.tile);
      if (!allowedIndices.has(idx)) continue;
      if (isAkaDora(tmpl.tile) && !allowedSet.has(tmpl.tile)) continue;
    }

    if (usedCounts) {
      const idx = tileToIndex(tmpl.tile);
      if (usedCounts[idx] >= 4) continue;
      if (isAkaDora(tmpl.tile) && usedAkaSet.has(tmpl.tile)) continue;
    }

    const sim = computeDescriptorSimilarity(query, tmpl.descriptor);
    const list = scoresByTile.get(tmpl.tile) ?? [];
    list.push(sim);
    scoresByTile.set(tmpl.tile, list);
  }

  const ranked: TileMatchCandidate[] = [];
  for (const [tile, sims] of scoresByTile.entries()) {
    sims.sort((a, b) => b - a);
    // Combine best sample (80%) + second-best sample (20%) when multiple calibrations exist
    const combined = sims.length >= 2 ? sims[0] * 0.8 + sims[1] * 0.2 : sims[0];
    if (combined < minScore) continue;

    // Optional Red 5 color upgrade if user calibrated normal 5s but not explicit red 5s
    const { tile: maybeAka, upgraded } = upgradeToAkaIfDetected(tile, query, allowAka);
    const akaAllowed =
      upgraded &&
      !usedAkaSet.has(maybeAka) &&
      (!allowedSet || allowedSet.has(maybeAka)) &&
      !scoresByTile.has(maybeAka);

    ranked.push({
      tile: akaAllowed ? maybeAka : tile,
      confidence: combined,
      isAkaUpgrade: akaAllowed,
    });
  }

  ranked.sort((a, b) => b.confidence - a.confidence);
  return ranked.slice(0, 5);
}

export interface VoterConfig {
  windowSize?: number;
  requiredAgree?: number;
  minConfidence?: number;
  cooldownMs?: number;
}

export interface VoterStatus {
  lockedTile: TileId | null;
  candidate: TileId | null;
  agreementCount: number;
  requiredAgree: number;
  progress: number;
  inCooldown: boolean;
}

/**
 * Multi-frame temporal stability voter: eliminates single-frame flicker & glare misreads
 * by requiring `requiredAgree` frames out of the last `windowSize` frames to agree.
 */
export class StabilityVoter {
  private readonly windowSize: number;
  private readonly requiredAgree: number;
  private readonly minConfidence: number;
  private readonly cooldownMs: number;
  private buffer: { tile: TileId | null; confidence: number }[] = [];
  private lastLockTime = -Infinity;

  constructor(config: VoterConfig = {}) {
    this.windowSize = config.windowSize ?? 6;
    this.requiredAgree = config.requiredAgree ?? 4;
    this.minConfidence = config.minConfidence ?? 0.64;
    this.cooldownMs = config.cooldownMs ?? 1300;
  }

  reset(): void {
    this.buffer = [];
  }

  push(tile: TileId | null, confidence: number, nowMs = Date.now()): VoterStatus {
    if (nowMs - this.lastLockTime < this.cooldownMs) {
      return {
        lockedTile: null,
        candidate: tile,
        agreementCount: 0,
        requiredAgree: this.requiredAgree,
        progress: 0,
        inCooldown: true,
      };
    }

    const acceptedTile = tile && confidence >= this.minConfidence ? tile : null;
    this.buffer.push({ tile: acceptedTile, confidence });
    if (this.buffer.length > this.windowSize) {
      this.buffer.shift();
    }

    const counts = new Map<TileId, number>();
    for (const item of this.buffer) {
      if (!item.tile) continue;
      counts.set(item.tile, (counts.get(item.tile) ?? 0) + 1);
    }

    let topTile: TileId | null = null;
    let topCount = 0;
    for (const [t, c] of counts.entries()) {
      if (c > topCount) {
        topTile = t;
        topCount = c;
      }
    }

    if (topTile && topCount >= this.requiredAgree) {
      this.lastLockTime = nowMs;
      this.buffer = [];
      return {
        lockedTile: topTile,
        candidate: topTile,
        agreementCount: topCount,
        requiredAgree: this.requiredAgree,
        progress: 1,
        inCooldown: false,
      };
    }

    return {
      lockedTile: null,
      candidate: topTile,
      agreementCount: topCount,
      requiredAgree: this.requiredAgree,
      progress: Math.min(1, topCount / this.requiredAgree),
      inCooldown: false,
    };
  }
}
