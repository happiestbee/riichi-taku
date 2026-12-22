import { describe, expect, it } from 'vitest';
import { RULE_PRESETS } from '../engine/rules';
import {
  calculateFinalStandings,
  calculateRyuukyokuDeltas,
  calculateScore,
} from '../engine/scoring';

describe('Riichi Scoring Engine', () => {
  const mjsRules = RULE_PRESETS.mahjong_soul; // kiriageMangan: false
  const stdRules = RULE_PRESETS.standard_hanchan; // kiriageMangan: true
  const emaRules = RULE_PRESETS.ema; // kazoeYakuman: false, doubleYakuman: false

  it('computes classic non-dealer Ron hands accurately', () => {
    // 1 han 30 fu = 1000
    expect(calculateScore({ han: 1, fu: 30, isDealer: false, isTsumo: false, honba: 0, riichiSticks: 0, rules: mjsRules }).ronBase).toBe(1000);
    // 2 han 30 fu = 2000
    expect(calculateScore({ han: 2, fu: 30, isDealer: false, isTsumo: false, honba: 0, riichiSticks: 0, rules: mjsRules }).ronBase).toBe(2000);
    // 3 han 30 fu = 3900
    expect(calculateScore({ han: 3, fu: 30, isDealer: false, isTsumo: false, honba: 0, riichiSticks: 0, rules: mjsRules }).ronBase).toBe(3900);
    // 3 han 40 fu = 5200
    expect(calculateScore({ han: 3, fu: 40, isDealer: false, isTsumo: false, honba: 0, riichiSticks: 0, rules: mjsRules }).ronBase).toBe(5200);
    // 4 han 30 fu without kiriage = 7700
    const noKiriage = calculateScore({ han: 4, fu: 30, isDealer: false, isTsumo: false, honba: 0, riichiSticks: 0, rules: mjsRules });
    expect(noKiriage.ronBase).toBe(7700);
    expect(noKiriage.limitLabel).toBe('');
    // 4 han 30 fu WITH kiriage = 8000 Mangan
    const withKiriage = calculateScore({ han: 4, fu: 30, isDealer: false, isTsumo: false, honba: 0, riichiSticks: 0, rules: stdRules });
    expect(withKiriage.ronBase).toBe(8000);
    expect(withKiriage.limitLabel).toBe('Mangan');
    // 3 han 60 fu WITH kiriage = 8000 Mangan
    expect(calculateScore({ han: 3, fu: 60, isDealer: false, isTsumo: false, honba: 0, riichiSticks: 0, rules: stdRules }).ronBase).toBe(8000);
    // 4 han 40 fu = 8000 Mangan even without kiriage
    expect(calculateScore({ han: 4, fu: 40, isDealer: false, isTsumo: false, honba: 0, riichiSticks: 0, rules: mjsRules }).ronBase).toBe(8000);
  });

  it('computes classic dealer Ron & Tsumo hands accurately', () => {
    // Dealer 1 han 30 fu Ron = 1500
    expect(calculateScore({ han: 1, fu: 30, isDealer: true, isTsumo: false, honba: 0, riichiSticks: 0, rules: mjsRules }).ronBase).toBe(1500);
    // Dealer 3 han 30 fu Ron = 5800
    expect(calculateScore({ han: 3, fu: 30, isDealer: true, isTsumo: false, honba: 0, riichiSticks: 0, rules: mjsRules }).ronBase).toBe(5800);
    // Dealer 4 han 30 fu without kiriage = 11600
    expect(calculateScore({ han: 4, fu: 30, isDealer: true, isTsumo: false, honba: 0, riichiSticks: 0, rules: mjsRules }).ronBase).toBe(11600);
    // Dealer Mangan Tsumo = 4000 all
    const dMangan = calculateScore({ han: 5, fu: 30, isDealer: true, isTsumo: true, honba: 0, riichiSticks: 0, rules: mjsRules });
    expect(dMangan.tsumoNonDealerBase).toBe(4000);
    expect(dMangan.handValue).toBe(12000);
    // Non-dealer Pinfu Tsumo (2 han 20 fu) = 400 / 700
    const pinfuTsumo = calculateScore({ han: 2, fu: 20, isDealer: false, isTsumo: true, honba: 0, riichiSticks: 0, rules: mjsRules });
    expect(pinfuTsumo.tsumoNonDealerBase).toBe(400);
    expect(pinfuTsumo.tsumoDealerBase).toBe(700);
    // Chiitoitsu Ron (2 han 25 fu) non-dealer = 1600, dealer = 2400
    expect(calculateScore({ han: 2, fu: 25, isDealer: false, isTsumo: false, honba: 0, riichiSticks: 0, rules: mjsRules }).ronBase).toBe(1600);
    expect(calculateScore({ han: 2, fu: 25, isDealer: true, isTsumo: false, honba: 0, riichiSticks: 0, rules: mjsRules }).ronBase).toBe(2400);
  });

  it('handles Haneman, Baiman, Sanbaiman, Kazoe Yakuman, and Double Yakuman', () => {
    expect(calculateScore({ han: 6, fu: 30, isDealer: false, isTsumo: false, honba: 0, riichiSticks: 0, rules: stdRules }).ronBase).toBe(12000);
    expect(calculateScore({ han: 8, fu: 30, isDealer: false, isTsumo: false, honba: 0, riichiSticks: 0, rules: stdRules }).ronBase).toBe(16000);
    expect(calculateScore({ han: 11, fu: 30, isDealer: false, isTsumo: false, honba: 0, riichiSticks: 0, rules: stdRules }).ronBase).toBe(24000);
    // 13 han Kazoe Yakuman vs EMA Sanbaiman cap
    const kazoe = calculateScore({ han: 13, fu: 30, isDealer: false, isTsumo: false, honba: 0, riichiSticks: 0, rules: stdRules });
    expect(kazoe.ronBase).toBe(32000);
    expect(kazoe.limitLabel).toBe('Kazoe Yakuman');
    const emaCap = calculateScore({ han: 13, fu: 30, isDealer: false, isTsumo: false, honba: 0, riichiSticks: 0, rules: emaRules });
    expect(emaCap.ronBase).toBe(24000);
    expect(emaCap.limitLabel).toBe('Sanbaiman');
    // Double Yakuman dealer Ron = 96,000 when allowed, 48,000 when disabled
    expect(calculateScore({ han: 26, fu: 30, yakumanCount: 2, isDealer: true, isTsumo: false, honba: 0, riichiSticks: 0, rules: stdRules }).ronBase).toBe(96000);
    expect(calculateScore({ han: 26, fu: 30, yakumanCount: 2, isDealer: true, isTsumo: false, honba: 0, riichiSticks: 0, rules: emaRules }).ronBase).toBe(48000);
  });

  it('applies Honba and Riichi stick pots accurately', () => {
    const res = calculateScore({
      han: 5,
      fu: 30,
      isDealer: false,
      isTsumo: true,
      honba: 2,
      riichiSticks: 3,
      rules: stdRules,
    });
    expect(res.tsumoNonDealerPay).toBe(2200);
    expect(res.tsumoDealerPay).toBe(4200);
    expect(res.totalWinPoints).toBe(2200 + 2200 + 4200 + 3000);
  });

  it('computes Ryuukyoku tenpai splits accurately', () => {
    expect(calculateRyuukyokuDeltas([true, false, false, false])).toEqual([3000, -1000, -1000, -1000]);
    expect(calculateRyuukyokuDeltas([true, true, false, false])).toEqual([1500, 1500, -1500, -1500]);
    expect(calculateRyuukyokuDeltas([true, true, true, false])).toEqual([1000, 1000, 1000, -3000]);
    expect(calculateRyuukyokuDeltas([false, false, false, false])).toEqual([0, 0, 0, 0]);
    expect(calculateRyuukyokuDeltas([true, true, true, true])).toEqual([0, 0, 0, 0]);
  });

  it('computes Uma + Oka standings summing to 0.0 and awards leftover riichi sticks to 1st', () => {
    const standings = calculateFinalStandings(
      [
        { name: 'Alice', score: 34200 },
        { name: 'Bob', score: 26800 },
        { name: 'Cara', score: 21000 },
        { name: 'Dan', score: 17000 },
      ],
      1, // 1 leftover riichi stick (total raw = 99,000 + 1,000 = 100,000)
      stdRules // 25k start, 30k return -> Oka = +20, Uma = +15/+5/-5/-15
    );
    expect(standings[0].name).toBe('Alice');
    expect(standings[0].adjustedPoints).toBe(35200);
    expect(standings[0].oka).toBe(20);
    expect(standings[0].finalScore).toBe(40.2); // (35.2 - 30) + 15 + 20 = 40.2
    const sum = standings.reduce((s, x) => s + x.finalScore, 0);
    expect(Math.round(sum * 10) / 10).toBe(0);
  });
});
