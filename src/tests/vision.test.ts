import { describe, expect, it } from 'vitest';
import type { TileId } from '../engine/tiles';
import {
  computeDescriptorSimilarity,
  extractTileDescriptor,
  isLikelyRedFive,
  matchTileAgainstTemplates,
  StabilityVoter,
  type CalibratedTemplate,
  type ImagePatch,
} from '../vision/tileMatcher';
import {
  applyNms,
  computeBoxIoU,
  decodeYoloDetections,
  sortRackDetectionsLeftToRight,
} from '../vision/onnxDetector';

/** Helper to paint synthetic RGBA tile patches in pure Node for deterministic testing */
function createBlankPatch(w = 60, h = 80, bg: [number, number, number] = [245, 240, 228]): ImagePatch {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    data[i * 4] = bg[0];
    data[i * 4 + 1] = bg[1];
    data[i * 4 + 2] = bg[2];
    data[i * 4 + 3] = 255;
  }
  return { width: w, height: h, data };
}

function paintRect(
  patch: ImagePatch,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: [number, number, number]
): void {
  for (let y = Math.max(0, y0); y < Math.min(patch.height, y1); y++) {
    for (let x = Math.max(0, x0); x < Math.min(patch.width, x1); x++) {
      const idx = (y * patch.width + x) * 4;
      patch.data[idx] = color[0];
      patch.data[idx + 1] = color[1];
      patch.data[idx + 2] = color[2];
    }
  }
}

function createSyntheticTile(kind: 'haku' | 'chun' | 'hatsu' | '5p' | '0p' | '5m' | '0m'): ImagePatch {
  const p = createBlankPatch(60, 80);
  if (kind === 'haku') {
    return p;
  }
  if (kind === 'chun') {
    // Bold red center block (Chun)
    paintRect(p, 16, 20, 44, 60, [205, 35, 35]);
    return p;
  }
  if (kind === 'hatsu') {
    // Bold green double-bar pattern (Hatsu)
    paintRect(p, 12, 18, 25, 62, [22, 115, 58]);
    paintRect(p, 35, 18, 48, 62, [22, 115, 58]);
    return p;
  }
  if (kind === '5p') {
    // 4 blue/green corner pips + 1 small red center pip
    paintRect(p, 12, 14, 22, 24, [24, 70, 130]);
    paintRect(p, 38, 14, 48, 24, [24, 115, 60]);
    paintRect(p, 26, 36, 34, 44, [205, 35, 35]);
    paintRect(p, 12, 56, 22, 66, [24, 115, 60]);
    paintRect(p, 38, 56, 48, 66, [24, 70, 130]);
    return p;
  }
  if (kind === '0p') {
    // All 5 pips red!
    paintRect(p, 10, 12, 23, 25, [210, 32, 32]);
    paintRect(p, 37, 12, 50, 25, [210, 32, 32]);
    paintRect(p, 24, 34, 36, 46, [210, 32, 32]);
    paintRect(p, 10, 55, 23, 68, [210, 32, 32]);
    paintRect(p, 37, 55, 50, 68, [210, 32, 32]);
    return p;
  }
  if (kind === '5m') {
    // Black top 五 + red bottom 萬
    paintRect(p, 15, 14, 45, 34, [25, 30, 38]);
    paintRect(p, 15, 48, 45, 68, [205, 35, 35]);
    return p;
  }
  // 0m: Red top 五 + red bottom 萬
  paintRect(p, 15, 14, 45, 34, [210, 32, 32]);
  paintRect(p, 15, 48, 45, 68, [210, 32, 32]);
  return p;
}

describe('Local Tile Vision Matcher', () => {
  const templates: CalibratedTemplate[] = (
    [
      ['5z', 'haku'],
      ['7z', 'chun'],
      ['6z', 'hatsu'],
      ['5p', '5p'],
      ['5m', '5m'],
    ] as const
  ).map(([tile, kind]) => ({
    id: `t_${tile}`,
    tile,
    descriptor: extractTileDescriptor(createSyntheticTile(kind)),
    thumbnailDataUrl: '',
    createdAt: 0,
  }));

  it('distinguishes blank White Dragon (5z), Red Dragon (7z), and Green Dragon (6z) cleanly', () => {
    const hakuQuery = extractTileDescriptor(createSyntheticTile('haku'));
    const hakuMatches = matchTileAgainstTemplates(hakuQuery, templates);
    expect(hakuMatches[0].tile).toBe('5z');
    expect(hakuMatches[0].confidence).toBeGreaterThan(0.9);

    const chunQuery = extractTileDescriptor(createSyntheticTile('chun'));
    const chunMatches = matchTileAgainstTemplates(chunQuery, templates);
    expect(chunMatches[0].tile).toBe('7z');
    expect(chunMatches[0].confidence).toBeGreaterThan(0.9);

    const hatsuQuery = extractTileDescriptor(createSyntheticTile('hatsu'));
    const hatsuMatches = matchTileAgainstTemplates(hatsuQuery, templates);
    expect(hatsuMatches[0].tile).toBe('6z');
    expect(hatsuMatches[0].confidence).toBeGreaterThan(0.9);

    // Cross-similarity between blank Haku and patterned Chun should be low
    expect(computeDescriptorSimilarity(hakuQuery, chunQuery)).toBeLessThan(0.35);
  });

  it('detects Red Fives (0p, 0m) via local color heuristic without misclassifying regular 5p/5m', () => {
    const regular5p = extractTileDescriptor(createSyntheticTile('5p'));
    const red0p = extractTileDescriptor(createSyntheticTile('0p'));
    const regular5m = extractTileDescriptor(createSyntheticTile('5m'));
    const red0m = extractTileDescriptor(createSyntheticTile('0m'));

    expect(isLikelyRedFive(regular5p, '5p')).toBe(false);
    expect(isLikelyRedFive(red0p, '5p')).toBe(true);
    expect(isLikelyRedFive(regular5m, '5m')).toBe(false);
    expect(isLikelyRedFive(red0m, '5m')).toBe(true);

    // When matched against a templates set that only calibrated normal 5p, a red 0p upgrades automatically!
    const matches = matchTileAgainstTemplates(red0p, templates, { allowAka: true });
    expect(matches[0].tile).toBe('0p');
    expect(matches[0].isAkaUpgrade).toBe(true);
  });

  it('enforces 4-copy max game constraint and Discard-mode closed-hand restriction', () => {
    const chunQuery = extractTileDescriptor(createSyntheticTile('chun'));

    // Already 4 copies of 7z visible -> 7z must be excluded
    const after4 = matchTileAgainstTemplates(chunQuery, templates, {
      usedTiles: ['7z', '7z', '7z', '7z'],
    });
    expect(after4.map((m) => m.tile)).not.toContain('7z');

    // Discard mode: only ['5z', '6z'] in closed hand -> only those candidates allowed
    const discardCandidates = matchTileAgainstTemplates(chunQuery, templates, {
      allowedTiles: ['5z', '6z'],
    });
    expect(discardCandidates.every((m) => m.tile === '5z' || m.tile === '6z')).toBe(true);
  });

  it('requires multi-frame temporal agreement and enforces post-lock cooldown in StabilityVoter', () => {
    const voter = new StabilityVoter({
      windowSize: 6,
      requiredAgree: 4,
      minConfidence: 0.7,
      cooldownMs: 1000,
    });

    // Low confidence ignored
    expect(voter.push('1m', 0.5, 100).lockedTile).toBeNull();
    // 3 good frames -> not locked yet (progress = 0.75)
    expect(voter.push('1m', 0.85, 200).lockedTile).toBeNull();
    expect(voter.push('1m', 0.88, 300).lockedTile).toBeNull();
    // Single frame flicker to 2m doesn't reset progress!
    expect(voter.push('2m', 0.8, 350).lockedTile).toBeNull();
    const third = voter.push('1m', 0.89, 400);
    expect(third.lockedTile).toBeNull();
    expect(third.agreementCount).toBe(3);

    // 4th agreeing frame locks!
    const locked = voter.push('1m', 0.91, 500);
    expect(locked.lockedTile).toBe('1m');
    expect(locked.progress).toBe(1);

    // Immediate next frame inside cooldown window is suppressed
    const cooled = voter.push('1m', 0.95, 900);
    expect(cooled.inCooldown).toBe(true);
    expect(cooled.lockedTile).toBeNull();

    // After cooldown expires, accepts new votes again
    const resumed = voter.push('7z', 0.92, 1600);
    expect(resumed.inCooldown).toBe(false);
    expect(resumed.candidate).toBe('7z');
  });
});

describe('ONNX YOLO Decoder & NMS', () => {
  it('decodes Ultralytics [1, 4+C, N] tensor, suppresses duplicate overlapping boxes, and sorts left-to-right', () => {
    // 3 classes: ['1m', '5p', '7z'], 3 anchors -> dims [1, 7, 3]
    const classMap: TileId[] = ['1m', '5p', '7z'];
    const numAnchors = 3;
    const channels = 7;
    const data = new Float32Array(channels * numAnchors);

    const setAnchor = (a: number, cx: number, cy: number, w: number, h: number, c0: number, c1: number, c2: number) => {
      data[0 * numAnchors + a] = cx;
      data[1 * numAnchors + a] = cy;
      data[2 * numAnchors + a] = w;
      data[3 * numAnchors + a] = h;
      data[4 * numAnchors + a] = c0;
      data[5 * numAnchors + a] = c1;
      data[6 * numAnchors + a] = c2;
    };

    // Anchor 0: 7z on right (x=300)
    setAnchor(0, 300, 100, 40, 60, 0.05, 0.05, 0.92);
    // Anchor 1: duplicate overlapping 7z slightly shifted with lower confidence -> should be suppressed by NMS!
    setAnchor(1, 304, 102, 40, 60, 0.05, 0.05, 0.71);
    // Anchor 2: 1m on left (x=80)
    setAnchor(2, 80, 100, 40, 60, 0.88, 0.02, 0.01);

    const boxes = decodeYoloDetections(data, [1, channels, numAnchors], {
      classMap,
      confThreshold: 0.4,
      iouThreshold: 0.45,
    });

    expect(boxes.length).toBe(2);
    const sorted = sortRackDetectionsLeftToRight(boxes);
    expect(sorted.map((b) => b.tile)).toEqual(['1m', '7z']);

    // Verify IoU math directly
    expect(
      computeBoxIoU({ x1: 0, y1: 0, x2: 10, y2: 10 }, { x1: 0, y1: 0, x2: 10, y2: 10 })
    ).toBeCloseTo(1, 5);
    expect(
      applyNms([
        { x1: 0, y1: 0, x2: 20, y2: 20, classIndex: 0, tile: '1m', confidence: 0.9 },
        { x1: 2, y1: 2, x2: 22, y2: 22, classIndex: 1, tile: '2m', confidence: 0.6 },
      ]).length
    ).toBe(1);
  });
});
