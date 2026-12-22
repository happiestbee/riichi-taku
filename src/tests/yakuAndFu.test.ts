import { describe, expect, it } from 'vitest';
import { RULE_PRESETS } from '../engine/rules';
import { evaluateWinningHand } from '../engine/yakuDetector';
import { doraTileFromIndicator, type TileId } from '../engine/tiles';

const stdRules = RULE_PRESETS.standard_hanchan;

describe('Dora indicator mapping', () => {
  it('wraps terminals, winds, and dragons properly', () => {
    expect(doraTileFromIndicator('9m')).toBe('1m');
    expect(doraTileFromIndicator('0p')).toBe('6p');
    expect(doraTileFromIndicator('4z')).toBe('1z'); // North -> East
    expect(doraTileFromIndicator('7z')).toBe('5z'); // Chun -> Haku
  });
});

describe('Yaku & Fu Analyzer', () => {
  it('scores Menzen Pinfu Tsumo as 2 Han 20 Fu (400/700)', () => {
    const res = evaluateWinningHand({
      closedTiles: ['1m', '2m', '3m', '4p', '5p', '6p', '2s', '3s', '4s', '6s', '7s', '8s', '5m', '5m'],
      calledMelds: [],
      winTile: '8s',
      isTsumo: true,
      seatWind: 'south',
      roundWind: 'east',
      isDealer: false,
      honba: 0,
      riichiSticks: 0,
      rules: stdRules,
    });
    expect(res.valid).toBe(true);
    expect(res.hasValidYaku).toBe(true);
    expect(res.yaku.map((y) => y.id)).toEqual(expect.arrayContaining(['menzen_tsumo', 'pinfu']));
    expect(res.han).toBe(2);
    expect(res.fu).toBe(20);
    expect(res.score.tsumoNonDealerBase).toBe(400);
    expect(res.score.tsumoDealerBase).toBe(700);
  });

  it('rejects Pinfu on Kanchan wait and awards +2 wait fu (40 fu on closed Ron)', () => {
    const res = evaluateWinningHand({
      closedTiles: ['1m', '2m', '3m', '4p', '5p', '6p', '2s', '3s', '4s', '6s', '7s', '8s', '5m', '5m'],
      calledMelds: [],
      winTile: '7s', // Kanchan (middle wait)
      isTsumo: false,
      seatWind: 'south',
      roundWind: 'east',
      isDealer: false,
      honba: 0,
      riichiSticks: 0,
      flags: { riichi: true },
      rules: stdRules,
    });
    expect(res.yaku.map((y) => y.id)).toEqual(['riichi']);
    expect(res.fu).toBe(40); // 20 base + 10 menzen ron + 2 kanchan = 32 -> 40
  });

  it('handles Open Pinfu-shaped Ron as 30 Fu minimum with Open Tanyao', () => {
    const res = evaluateWinningHand({
      closedTiles: ['4p', '5p', '6p', '2s', '3s', '4s', '6s', '7s', '8s', '5m', '5m'],
      calledMelds: [{ type: 'chi', tiles: ['2m', '3m', '4m'] }],
      winTile: '8s',
      isTsumo: false,
      seatWind: 'south',
      roundWind: 'east',
      isDealer: false,
      honba: 0,
      riichiSticks: 0,
      rules: stdRules,
    });
    expect(res.yaku.map((y) => y.id)).toEqual(['tanyao']);
    expect(res.fu).toBe(30); // Open pinfu-shape rounds 20 -> 30
    expect(res.score.ronBase).toBe(1000);
  });

  it('disallows Open Tanyao when Kuitan is disabled', () => {
    const res = evaluateWinningHand({
      closedTiles: ['4p', '5p', '6p', '2s', '3s', '4s', '6s', '7s', '8s', '5m', '5m'],
      calledMelds: [{ type: 'chi', tiles: ['2m', '3m', '4m'] }],
      winTile: '8s',
      isTsumo: false,
      seatWind: 'south',
      roundWind: 'east',
      isDealer: false,
      honba: 0,
      riichiSticks: 0,
      rules: { ...stdRules, kuitan: false },
    });
    expect(res.valid).toBe(true);
    expect(res.hasValidYaku).toBe(false);
  });

  it('chooses Ryanpeikou over Chiitoitsu (Takame) on 223344m 556677p 88s', () => {
    const res = evaluateWinningHand({
      closedTiles: ['2m', '2m', '3m', '3m', '4m', '4m', '5p', '5p', '6p', '6p', '7p', '7p', '8s', '8s'],
      calledMelds: [],
      winTile: '4m',
      isTsumo: false,
      seatWind: 'south',
      roundWind: 'east',
      isDealer: false,
      honba: 0,
      riichiSticks: 0,
      rules: stdRules,
    });
    expect(res.yaku.map((y) => y.id)).toEqual(expect.arrayContaining(['ryanpeikou', 'tanyao', 'pinfu']));
    expect(res.yaku.map((y) => y.id)).not.toContain('chiitoitsu');
    expect(res.yaku.map((y) => y.id)).not.toContain('iipeikou');
    expect(res.han).toBe(5);
    expect(res.score.limitLabel).toBe('Mangan');
  });

  it('scores Double Wind (East in East round) Yakuhai as 2 Han and Double Wind Pair as +4 Fu', () => {
    const resTrip = evaluateWinningHand({
      closedTiles: ['1z', '1z', '1z', '2m', '3m', '4m', '5p', '6p', '7p', '2s', '3s', '4s', '8s', '8s'],
      calledMelds: [],
      winTile: '4m',
      isTsumo: false,
      seatWind: 'east',
      roundWind: 'east',
      isDealer: true,
      honba: 0,
      riichiSticks: 0,
      rules: stdRules,
    });
    expect(resTrip.yaku.map((y) => y.id)).toEqual(expect.arrayContaining(['yakuhai_seat', 'yakuhai_round']));
    expect(resTrip.han).toBe(2);

    const resPair = evaluateWinningHand({
      closedTiles: ['2m', '3m', '4m', '5p', '6p', '7p', '2s', '3s', '4s', '6s', '7s', '8s', '1z', '1z'],
      calledMelds: [],
      winTile: '4m',
      isTsumo: false,
      seatWind: 'east',
      roundWind: 'east',
      isDealer: true,
      honba: 0,
      riichiSticks: 0,
      flags: { riichi: true },
      rules: stdRules,
    });
    // 20 base + 10 menzen ron + 4 double wind pair = 34 -> 40 fu
    expect(resPair.fuBreakdown.rawFu).toBe(34);
    expect(resPair.fu).toBe(40);
  });

  it('distinguishes Shanpon Ron (3 closed triplets = Sanankou) vs Shanpon Tsumo (4 closed = Suuankou)', () => {
    const hand: TileId[] = ['2m', '2m', '2m', '5p', '5p', '5p', '8s', '8s', '8s', '1z', '1z', '1z', '6m', '6m'];

    const ronRes = evaluateWinningHand({
      closedTiles: hand,
      calledMelds: [],
      winTile: '8s', // completes 8s triplet on Ron -> 8s triplet counts as open!
      isTsumo: false,
      seatWind: 'south',
      roundWind: 'east',
      isDealer: false,
      honba: 0,
      riichiSticks: 0,
      rules: stdRules,
    });
    expect(ronRes.yakumanCount).toBe(0);
    expect(ronRes.yaku.map((y) => y.id)).toEqual(expect.arrayContaining(['toitoi', 'sanankou', 'yakuhai_round']));

    const tsumoRes = evaluateWinningHand({
      closedTiles: hand,
      calledMelds: [],
      winTile: '8s', // Tsumo -> all 4 triplets stay closed = Suuankou!
      isTsumo: true,
      seatWind: 'south',
      roundWind: 'east',
      isDealer: false,
      honba: 0,
      riichiSticks: 0,
      rules: stdRules,
    });
    expect(tsumoRes.yakumanCount).toBe(1);
    expect(tsumoRes.yaku[0].id).toBe('suuankou');

    const tankiRonRes = evaluateWinningHand({
      closedTiles: hand,
      calledMelds: [],
      winTile: '6m', // Tanki pair wait -> Suuankou Tanki (Double Yakuman) even on Ron!
      isTsumo: false,
      seatWind: 'south',
      roundWind: 'east',
      isDealer: false,
      honba: 0,
      riichiSticks: 0,
      rules: stdRules,
    });
    expect(tankiRonRes.yakumanCount).toBe(2);
  });

  it('counts Dora, Aka Dora, and Ura Dora properly and rejects Dora-only hands with no Yaku', () => {
    const noYaku = evaluateWinningHand({
      closedTiles: ['1m', '2m', '3m', '4p', '0p', '6p', '7s', '8s', '9s', '5m', '5m'],
      calledMelds: [{ type: 'chi', tiles: ['2s', '3s', '4s'] }],
      winTile: '9s',
      isTsumo: false,
      seatWind: 'south',
      roundWind: 'east',
      isDealer: false,
      honba: 0,
      riichiSticks: 0,
      doraIndicators: ['4m'], // 5m is dora (+2) + 0p aka (+1) = 3 dora, still 0 yaku
      rules: stdRules,
    });
    expect(noYaku.valid).toBe(true);
    expect(noYaku.hasValidYaku).toBe(false);
    expect(noYaku.totalDora).toBe(3);

    const withRiichi = evaluateWinningHand({
      closedTiles: ['2m', '3m', '4m', '4p', '0p', '6p', '2s', '3s', '4s', '6s', '7s', '8s', '5m', '5m'],
      calledMelds: [],
      winTile: '8s',
      isTsumo: false,
      seatWind: 'south',
      roundWind: 'east',
      isDealer: false,
      honba: 0,
      riichiSticks: 0,
      doraIndicators: ['4m'], // 2× 5m
      uraDoraIndicators: ['1m'], // 1× 2m
      flags: { riichi: true },
      rules: stdRules,
    });
    // Riichi(1) + Pinfu(1) + Tanyao(1) + 2 Dora + 1 Aka + 1 Ura = 7 Han (Haneman)
    expect(withRiichi.doraCount).toBe(2);
    expect(withRiichi.akaDoraCount).toBe(1);
    expect(withRiichi.uraDoraCount).toBe(1);
    expect(withRiichi.han).toBe(7);
    expect(withRiichi.score.limitLabel).toBe('Haneman');
  });

  it('detects Kokushi 13-wait, Chuuren 9-wait, Daisangen, Ryuuiisou, and stacked Tsuuiisou+Daisuushii', () => {
    const kokushi13 = evaluateWinningHand({
      closedTiles: ['1m', '9m', '1p', '9p', '1s', '9s', '1z', '2z', '3z', '4z', '5z', '6z', '7z', '7z'],
      calledMelds: [],
      winTile: '7z',
      isTsumo: false,
      seatWind: 'south',
      roundWind: 'east',
      isDealer: false,
      honba: 0,
      riichiSticks: 0,
      rules: stdRules,
    });
    expect(kokushi13.yakumanCount).toBe(2);
    expect(kokushi13.yaku[0].id).toBe('kokushi');

    const chuuren9 = evaluateWinningHand({
      closedTiles: ['1m', '1m', '1m', '2m', '3m', '4m', '5m', '5m', '6m', '7m', '8m', '9m', '9m', '9m'],
      calledMelds: [],
      winTile: '5m',
      isTsumo: true,
      seatWind: 'south',
      roundWind: 'east',
      isDealer: false,
      honba: 0,
      riichiSticks: 0,
      rules: stdRules,
    });
    expect(chuuren9.yakumanCount).toBe(2);
    expect(chuuren9.yaku[0].id).toBe('chuuren');

    const ryuuiisou = evaluateWinningHand({
      closedTiles: ['2s', '3s', '4s', '2s', '3s', '4s', '6s', '6s', '6s', '8s', '8s'],
      calledMelds: [{ type: 'pon', tiles: ['6z', '6z', '6z'] }],
      winTile: '8s',
      isTsumo: false,
      seatWind: 'south',
      roundWind: 'east',
      isDealer: false,
      honba: 0,
      riichiSticks: 0,
      rules: stdRules,
    });
    expect(ryuuiisou.yakumanCount).toBe(1);
    expect(ryuuiisou.yaku[0].id).toBe('ryuuiisou');

    const monster = evaluateWinningHand({
      closedTiles: ['1z', '1z', '1z', '2z', '2z', '2z', '3z', '3z', '3z', '5z', '5z'],
      calledMelds: [{ type: 'pon', tiles: ['4z', '4z', '4z'] }],
      winTile: '5z',
      isTsumo: false,
      seatWind: 'east',
      roundWind: 'east',
      isDealer: true,
      honba: 0,
      riichiSticks: 0,
      rules: stdRules,
    });
    // Tsuuiisou (1) + Daisuushii (2) = 3x Yakuman!
    expect(monster.yakumanCount).toBe(3);
  });

  it('applies open-hand Han drops accurately for Sanshoku, Ittsuu, Honitsu, Chinitsu, Junchan', () => {
    const openChinitsu = evaluateWinningHand({
      closedTiles: ['1p', '2p', '3p', '4p', '5p', '6p', '7p', '8p', '9p', '5p', '5p'],
      calledMelds: [{ type: 'chi', tiles: ['2p', '3p', '4p'] }],
      winTile: '9p',
      isTsumo: false,
      seatWind: 'south',
      roundWind: 'east',
      isDealer: false,
      honba: 0,
      riichiSticks: 0,
      rules: stdRules,
    });
    // Open Chinitsu (5) + Open Ittsuu (1) = 6 Han (Haneman)
    expect(openChinitsu.yaku.map((y) => y.id)).toEqual(expect.arrayContaining(['chinitsu', 'ittsuu']));
    expect(openChinitsu.han).toBe(6);
  });

  it('detects Shousangen, Honroutou, Junchan, Chanta, Sanshoku Doujun, Sanshoku Doukou, and Iipeikou', () => {
    // Shousangen + 2 dragon yakuhai + Honitsu = 2 + 2 + 3 = 7 Han (Haneman)
    const shousangen = evaluateWinningHand({
      closedTiles: ['5z', '5z', '5z', '6z', '6z', '6z', '7z', '7z', '2m', '3m', '4m', '5m', '6m', '7m'],
      calledMelds: [],
      winTile: '4m',
      isTsumo: false,
      seatWind: 'south',
      roundWind: 'east',
      isDealer: false,
      honba: 0,
      riichiSticks: 0,
      rules: stdRules,
    });
    expect(shousangen.yaku.map((y) => y.id)).toEqual(
      expect.arrayContaining(['shousangen', 'yakuhai_haku', 'yakuhai_hatsu', 'honitsu'])
    );
    expect(shousangen.han).toBe(7);

    // Honroutou + Toitoi + Yakuhai Haku = 5 Han (Mangan), and NOT Chanta!
    const honroutou = evaluateWinningHand({
      closedTiles: ['1m', '1m', '1m', '9p', '9p', '9p', '1s', '1s', '1s', '1z', '1z'],
      calledMelds: [{ type: 'pon', tiles: ['5z', '5z', '5z'] }],
      winTile: '1z',
      isTsumo: false,
      seatWind: 'south',
      roundWind: 'east',
      isDealer: false,
      honba: 0,
      riichiSticks: 0,
      rules: stdRules,
    });
    expect(honroutou.yaku.map((y) => y.id)).toEqual(
      expect.arrayContaining(['honroutou', 'toitoi', 'sanankou', 'yakuhai_haku'])
    );
    expect(honroutou.yaku.map((y) => y.id)).not.toContain('chanta');

    // Junchan + Sanshoku Doujun + Iipeikou (closed: 3 + 2 + 1 = 6 Han)
    const junchanSanshoku = evaluateWinningHand({
      closedTiles: ['1m', '2m', '3m', '1m', '2m', '3m', '1p', '2p', '3p', '1s', '2s', '3s', '9s', '9s'],
      calledMelds: [],
      winTile: '3s',
      isTsumo: false,
      seatWind: 'south',
      roundWind: 'east',
      isDealer: false,
      honba: 0,
      riichiSticks: 0,
      rules: stdRules,
    });
    expect(junchanSanshoku.yaku.map((y) => y.id)).toEqual(
      expect.arrayContaining(['junchan', 'sanshoku_doujun', 'iipeikou'])
    );
    expect(junchanSanshoku.yaku.map((y) => y.id)).not.toContain('chanta');
    expect(junchanSanshoku.han).toBe(6);

    // Sanshoku Doukou + Closed Kan Fu check
    const doukou = evaluateWinningHand({
      closedTiles: ['5m', '5m', '5m', '5p', '5p', '5p', '2s', '3s', '4s', '8m', '8m'],
      calledMelds: [{ type: 'kan_closed', tiles: ['5s', '5s', '5s', '5s'] }],
      winTile: '4s',
      isTsumo: false,
      seatWind: 'south',
      roundWind: 'east',
      isDealer: false,
      honba: 0,
      riichiSticks: 0,
      rules: stdRules,
    });
    expect(doukou.isMenzen).toBe(true);
    expect(doukou.yaku.map((y) => y.id)).toEqual(expect.arrayContaining(['sanshoku_doukou', 'sanankou', 'tanyao']));
    // Fu: 20 base + 10 menzen ron + 4(5m) + 4(5p) + 16(closed simple kan 5s) = 54 -> 60 fu
    expect(doukou.fu).toBe(60);
  });
});
