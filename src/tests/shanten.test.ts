import { describe, expect, it } from 'vitest';
import { analyzePersonalHand, calculateShanten } from '../engine/shanten';
import type { TileId } from '../engine/tiles';

describe('Shanten, Waits & Furiten Engine', () => {
  it('identifies Tenpai and exact 9-way wait on Chuuren shape', () => {
    const hand: TileId[] = ['1m', '1m', '1m', '2m', '3m', '4m', '5m', '6m', '7m', '8m', '9m', '9m', '9m'];
    const analysis = analyzePersonalHand(hand, 0, []);
    expect(analysis.shanten).toBe(0);
    expect(analysis.isTenpai).toBe(true);
    expect(analysis.waits.map((w) => w.tile)).toEqual(['1m', '2m', '3m', '4m', '5m', '6m', '7m', '8m', '9m']);
    expect(analysis.isFuriten).toBe(false);
  });

  it('detects Furiten when any winning wait is in own discards', () => {
    // Waiting on 3m and 6m
    const hand: TileId[] = ['4m', '5m', '1p', '2p', '3p', '4p', '5p', '6p', '2s', '3s', '4s', '8s', '8s'];
    const clean = analyzePersonalHand(hand, 0, ['9s', '1z']);
    expect(clean.isTenpai).toBe(true);
    expect(clean.waits.map((w) => w.tile)).toEqual(['3m', '6m']);
    expect(clean.isFuriten).toBe(false);

    const furiten = analyzePersonalHand(hand, 0, ['9s', '3m']);
    expect(furiten.isFuriten).toBe(true);
    expect(furiten.furitenTiles).toEqual(['3m']);
  });

  it('handles Chiitoitsu 4-of-a-kind correctly (cannot count as 2 pairs)', () => {
    const hand: TileId[] = ['1m', '1m', '1m', '1m', '2p', '2p', '3p', '3p', '4s', '4s', '5s', '5s', '7z'];
    const res = calculateShanten(hand, 0);
    // 5 distinct pairs (1m counts as 1 pair, plus 2p, 3p, 4s, 5s) + 6 unique types -> 6 - 5 + (7-6) = 2 shanten for chiitoitsu
    expect(res.chiitoitsu).toBe(2);
  });

  it('computes open-hand shanten and waits after called melds', () => {
    // 2 called melds -> 7 closed tiles remaining
    const closed: TileId[] = ['4m', '5m', '7p', '8p', '9p', '6z', '6z'];
    const analysis = analyzePersonalHand(closed, 2, []);
    expect(analysis.shanten).toBe(0);
    expect(analysis.isTenpai).toBe(true);
    expect(analysis.waits.map((w) => w.tile)).toEqual(['3m', '6m']);
  });

  it('ranks optimal discards on a 14-tile hand', () => {
    // 14 tiles: discarding 1z reaches Tenpai waiting on 3m/6m (8 tiles)
    const drawn: TileId[] = ['4m', '5m', '1p', '2p', '3p', '4p', '5p', '6p', '2s', '3s', '4s', '8s', '8s', '1z'];
    const analysis = analyzePersonalHand(drawn, 0, []);
    expect(analysis.discardSuggestions[0].discard).toBe('1z');
    expect(analysis.discardSuggestions[0].resultingShanten).toBe(0);
    expect(analysis.discardSuggestions[0].totalUkeire).toBe(8);
  });
});
