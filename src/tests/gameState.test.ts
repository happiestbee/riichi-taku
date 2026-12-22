import { describe, expect, it } from 'vitest';
import {
  createNewGame,
  getPlayerSeatWind,
  recordAbortiveDraw,
  recordChombo,
  recordExhaustiveDraw,
  recordWin,
  toggleRiichi,
  undoLastEvent,
} from '../engine/gameState';
import { RULE_PRESETS } from '../engine/rules';

describe('Game State & Round Progression', () => {
  it('toggles Riichi cleanly and refunds on cancel', () => {
    let g = createNewGame(['A', 'B', 'C', 'D']);
    g = toggleRiichi(g, 1);
    expect(g.players[1].isRiichi).toBe(true);
    expect(g.players[1].score).toBe(24000);
    expect(g.riichiSticks).toBe(1);

    g = toggleRiichi(g, 1);
    expect(g.players[1].isRiichi).toBe(false);
    expect(g.players[1].score).toBe(25000);
    expect(g.riichiSticks).toBe(0);
  });

  it('keeps dealer and increments Honba on Dealer win (Renchan), rotates on Non-dealer win', () => {
    let g = createNewGame(['EastP', 'SouthP', 'WestP', 'NorthP']);
    g = toggleRiichi(g, 0); // EastP puts 1000 in pot

    // EastP (dealer) wins Mangan Ron off SouthP -> +12000 + 1000 riichi pot
    g = recordWin(g, {
      isTsumo: false,
      loserIndex: 1,
      winners: [{ winnerIndex: 0, han: 5, fu: 30, yakuNames: ['Riichi', 'Dora 4'] }],
    });
    expect(g.dealerIndex).toBe(0);
    expect(g.roundWind).toBe('east');
    expect(g.roundNumber).toBe(1);
    expect(g.honba).toBe(1);
    expect(g.riichiSticks).toBe(0);
    expect(g.players[0].score).toBe(24000 + 13000); // 37,000
    expect(g.players[1].score).toBe(25000 - 12000); // 13,000

    // SouthP (non-dealer) wins 2000 Ron off WestP with 1 honba (+300) -> Dealership passes to SouthP!
    g = recordWin(g, {
      isTsumo: false,
      loserIndex: 2,
      winners: [{ winnerIndex: 1, han: 2, fu: 30, yakuNames: ['Tanyao', 'Dora 1'] }],
    });
    expect(g.dealerIndex).toBe(1);
    expect(g.roundWind).toBe('east');
    expect(g.roundNumber).toBe(2);
    expect(g.honba).toBe(0);
    expect(getPlayerSeatWind(g, 1)).toBe('east');
    expect(getPlayerSeatWind(g, 2)).toBe('south');
    expect(getPlayerSeatWind(g, 3)).toBe('west');
    expect(getPlayerSeatWind(g, 0)).toBe('north');
    expect(g.players[1].score).toBe(13000 + 2300);
    expect(g.players[2].score).toBe(25000 - 2300);
  });

  it('gives Riichi pot & Honba to closest counter-clockwise winner on Double Ron', () => {
    let g = createNewGame(['A', 'B', 'C', 'D']);
    g = toggleRiichi(g, 3); // D puts 1000 in pot
    g = recordAbortiveDraw(g, 'four_winds'); // Honba becomes 1, riichi stick stays

    // Loser is A (0). Winners are B (1) and D (3). Closest counter-clockwise from 0 is 1 (B)!
    g = recordWin(g, {
      isTsumo: false,
      loserIndex: 0,
      winners: [
        { winnerIndex: 3, han: 1, fu: 30, yakuNames: ['Tanyao'] }, // 1000
        { winnerIndex: 1, han: 2, fu: 30, yakuNames: ['Yakuhai', 'Dora 1'] }, // 2000 + 300 honba + 1000 riichi
      ],
    });
    expect(g.players[1].score).toBe(25000 + 2000 + 300 + 1000);
    expect(g.players[3].score).toBe(24000 + 1000);
    expect(g.players[0].score).toBe(25000 - 2300 - 1000);
  });

  it('transitions East 4 -> South 1 and ends game cleanly after South 4 (and supports multi-step Undo)', () => {
    let g = createNewGame(['A', 'B', 'C', 'D'], RULE_PRESETS.tonpuusen);

    // 3 non-dealer wins advance East 1 -> East 2 -> East 3 -> East 4
    for (let r = 0; r < 3; r++) {
      const winner = (g.dealerIndex + 1) % 4;
      const loser = (g.dealerIndex + 2) % 4;
      g = recordWin(g, {
        isTsumo: false,
        loserIndex: loser,
        winners: [{ winnerIndex: winner, han: 1, fu: 30, yakuNames: ['Tanyao'] }],
      });
    }
    expect(g.roundWind).toBe('east');
    expect(g.roundNumber).toBe(4);
    expect(g.isFinished).toBe(false);

    // Exhaustive draw with Dealer Noten ends Tonpuusen
    g = recordExhaustiveDraw(g, [true, true, false, false]); // Dealer is index 3 (Noten)
    expect(g.isFinished).toBe(true);

    // Undo brings us cleanly back to East 4 live!
    g = undoLastEvent(g);
    expect(g.isFinished).toBe(false);
    expect(g.roundNumber).toBe(4);
    expect(g.dealerIndex).toBe(3);
  });

  it('handles Chombo by refunding Riichi sticks placed this hand and not rotating dealer', () => {
    let g = createNewGame(['A', 'B', 'C', 'D']);
    g = toggleRiichi(g, 1); // B bet 1000
    g = recordChombo(g, 1); // B committed Chombo (non-dealer -> pays 4000 to dealer A, 2000 to C & D)
    expect(g.dealerIndex).toBe(0);
    expect(g.honba).toBe(0);
    expect(g.riichiSticks).toBe(0);
    expect(g.players[1].score).toBe(25000 - 8000); // Riichi 1000 refunded, then -8000
    expect(g.players[0].score).toBe(25000 + 4000);
    expect(g.players[2].score).toBe(25000 + 2000);
    expect(g.players[3].score).toBe(25000 + 2000);
  });

  it('triggers Tobi when a player drops below 0', () => {
    let g = createNewGame(['A', 'B', 'C', 'D'], RULE_PRESETS.standard_hanchan);
    // Yakuman Ron off B (32,000) -> B drops to -7,000
    g = recordWin(g, {
      isTsumo: false,
      loserIndex: 1,
      winners: [{ winnerIndex: 2, han: 13, fu: 30, yakumanCount: 1, yakuNames: ['Daisangen'] }],
    });
    expect(g.players[1].score).toBe(-7000);
    expect(g.isFinished).toBe(true);
    expect(g.finishReason).toContain('Tobi');
  });

  it('transitions East 4 -> South 1 in Hanchan and triggers Agari-yame in South 4 All Last', () => {
    let g = createNewGame(['A', 'B', 'C', 'D'], RULE_PRESETS.standard_hanchan);
    // Advance 4 non-dealer wins -> East 1, 2, 3, 4 -> South 1
    for (let r = 0; r < 4; r++) {
      const winner = (g.dealerIndex + 1) % 4;
      const loser = (g.dealerIndex + 2) % 4;
      g = recordWin(g, {
        isTsumo: false,
        loserIndex: loser,
        winners: [{ winnerIndex: winner, han: 1, fu: 30, yakuNames: ['Tanyao'] }],
      });
    }
    expect(g.roundWind).toBe('south');
    expect(g.roundNumber).toBe(1);
    expect(g.dealerIndex).toBe(0);
    expect(g.isFinished).toBe(false);

    // Advance South 1, 2, 3 -> South 4 (Dealer is index 3 = D)
    for (let r = 0; r < 3; r++) {
      const winner = (g.dealerIndex + 1) % 4;
      const loser = (g.dealerIndex + 2) % 4;
      g = recordWin(g, {
        isTsumo: false,
        loserIndex: loser,
        winners: [{ winnerIndex: winner, han: 1, fu: 30, yakuNames: ['Tanyao'] }],
      });
    }
    expect(g.roundWind).toBe('south');
    expect(g.roundNumber).toBe(4);
    expect(g.dealerIndex).toBe(3);

    // Dealer D wins Mangan Ron off A -> D jumps well past 30k into 1st -> Agari-yame ends game!
    g = recordWin(g, {
      isTsumo: false,
      loserIndex: 0,
      winners: [{ winnerIndex: 3, han: 5, fu: 30, yakuNames: ['Riichi', 'Pinfu', 'Dora 3'] }],
    });
    expect(g.isFinished).toBe(true);
    expect(g.finishReason).toContain('Agari-yame');
  });
});
