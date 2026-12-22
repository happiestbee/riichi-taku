export type GameLength = 'hanchan' | 'tonpuusen';
export type ChomboRule = 'mangan_reverse' | 'flat_8000' | 'flat_12000';

export interface RuleSet {
  id: string;
  name: string;
  description: string;
  gameLength: GameLength;
  startingPoints: number;
  returnPoints: number;
  uma: [number, number, number, number];
  akaDora: boolean;
  kuitan: boolean;
  kiriageMangan: boolean;
  doubleYakuman: boolean;
  kazoeYakuman: boolean;
  tobi: boolean;
  agariYame: boolean;
  chomboRule: ChomboRule;
}

export const UMA_PRESETS: { label: string; values: [number, number, number, number] }[] = [
  { label: '+15 / +5 / -5 / -15 (Standard)', values: [15, 5, -5, -15] },
  { label: '+20 / +10 / -10 / -20 (Jansou)', values: [20, 10, -10, -20] },
  { label: '+30 / +10 / -10 / -30 (Aggressive)', values: [30, 10, -10, -30] },
  { label: '+10 / +5 / -5 / -10 (Mild)', values: [10, 5, -5, -10] },
  { label: 'No Uma (0 / 0 / 0 / 0)', values: [0, 0, 0, 0] },
];

export const RULE_PRESETS: Record<string, RuleSet> = {
  standard_hanchan: {
    id: 'standard_hanchan',
    name: 'Standard Hanchan',
    description: 'East + South rounds, 25k start / 30k return, Red 5s, Kuitan, Kiriage Mangan.',
    gameLength: 'hanchan',
    startingPoints: 25000,
    returnPoints: 30000,
    uma: [15, 5, -5, -15],
    akaDora: true,
    kuitan: true,
    kiriageMangan: true,
    doubleYakuman: true,
    kazoeYakuman: true,
    tobi: true,
    agariYame: true,
    chomboRule: 'mangan_reverse',
  },
  tonpuusen: {
    id: 'tonpuusen',
    name: 'East-Only (Tonpuusen)',
    description: 'Fast 4-hand East game, 25k start / 30k return, Red 5s, Kuitan, Kiriage Mangan.',
    gameLength: 'tonpuusen',
    startingPoints: 25000,
    returnPoints: 30000,
    uma: [15, 5, -5, -15],
    akaDora: true,
    kuitan: true,
    kiriageMangan: true,
    doubleYakuman: true,
    kazoeYakuman: true,
    tobi: true,
    agariYame: true,
    chomboRule: 'mangan_reverse',
  },
  mahjong_soul: {
    id: 'mahjong_soul',
    name: 'Mahjong Soul / Tenhou',
    description: 'Online standard: 25k/25k, Red 5s, Kuitan, no Kiriage Mangan, Double Yakuman & Tobi on.',
    gameLength: 'hanchan',
    startingPoints: 25000,
    returnPoints: 25000,
    uma: [15, 5, -5, -15],
    akaDora: true,
    kuitan: true,
    kiriageMangan: false,
    doubleYakuman: true,
    kazoeYakuman: true,
    tobi: true,
    agariYame: true,
    chomboRule: 'mangan_reverse',
  },
  ema: {
    id: 'ema',
    name: 'EMA Tournament',
    description: '30k/30k, no Red 5s, no Kiriage Mangan, no Kazoe/Double Yakuman, no Tobi.',
    gameLength: 'hanchan',
    startingPoints: 30000,
    returnPoints: 30000,
    uma: [15, 5, -5, -15],
    akaDora: false,
    kuitan: true,
    kiriageMangan: false,
    doubleYakuman: false,
    kazoeYakuman: false,
    tobi: false,
    agariYame: false,
    chomboRule: 'mangan_reverse',
  },
};

export const DEFAULT_RULES: RuleSet = { ...RULE_PRESETS.standard_hanchan };
