import {
  doraIndexFromIndicator,
  isAkaDora,
  isDragon,
  isGreenTile,
  isHonor,
  isSimple,
  isTerminal,
  isTerminalOrHonor,
  isWind,
  tileNumber,
  tileSuit,
  tileToIndex,
  WIND_TILE_INDEX,
  type TileId,
  type Wind,
} from './tiles';
import {
  decomposeWinningHand,
  isHandMenzen,
  type CalledMeld,
  type GroupMeld,
  type HandDecomposition,
} from './handDecomposer';
import { calculateFu, isStandardPinfu, type FuResult } from './fuCalculator';
import { calculateScore, type ScoreResult } from './scoring';
import type { RuleSet } from './rules';

export type YakuCategory = 'situational' | '1han' | '2han' | '3han' | '6han' | 'yakuman';

export interface YakuDefinition {
  id: string;
  name: string;
  jpName: string;
  kanji: string;
  hanClosed: number;
  /** 0 means closed-only (cannot be won open) */
  hanOpen: number;
  isYakuman?: boolean;
  yakumanMultiplier?: number;
  category: YakuCategory;
  description: string;
  exampleHand: TileId[];
}

export const YAKU_CATALOG: readonly YakuDefinition[] = [
  // Situational
  {
    id: 'riichi',
    name: 'Riichi',
    jpName: 'Riichi',
    kanji: '立直',
    hanClosed: 1,
    hanOpen: 0,
    category: 'situational',
    description: 'Declare ready (Tenpai) with a closed hand by betting a 1,000-point stick.',
    exampleHand: ['1m', '2m', '3m', '4p', '5p', '6p', '7s', '8s', '9s', '2s', '3s', '4s', '6p', '6p'],
  },
  {
    id: 'double_riichi',
    name: 'Double Riichi',
    jpName: 'Daburu Riichi',
    kanji: '両立直',
    hanClosed: 2,
    hanOpen: 0,
    category: 'situational',
    description: 'Declare Riichi on your very first uninterrupted turn.',
    exampleHand: ['2m', '3m', '4m', '5p', '6p', '7p', '2s', '3s', '4s', '6s', '7s', '8s', '9m', '9m'],
  },
  {
    id: 'ippatsu',
    name: 'Ippatsu',
    jpName: 'Ippatsu',
    kanji: '一発',
    hanClosed: 1,
    hanOpen: 0,
    category: 'situational',
    description: 'Win within one uninterrupted go-around after declaring Riichi.',
    exampleHand: ['1m', '2m', '3m', '4m', '5m', '6m', '2p', '3p', '4p', '7s', '8s', '9s', '5p', '5p'],
  },
  {
    id: 'menzen_tsumo',
    name: 'Fully Concealed Hand',
    jpName: 'Menzenchin Tsumohou',
    kanji: '門前清自摸和',
    hanClosed: 1,
    hanOpen: 0,
    category: 'situational',
    description: 'Win by self-draw (Tsumo) with a closed hand.',
    exampleHand: ['1m', '2m', '3m', '3p', '4p', '5p', '6s', '7s', '8s', '5m', '5m', '5m', '2p', '2p'],
  },
  {
    id: 'haitei',
    name: 'Under the Sea',
    jpName: 'Haitei Raoyue',
    kanji: '海底摸月',
    hanClosed: 1,
    hanOpen: 1,
    category: 'situational',
    description: 'Win by Tsumo on the very last drawable tile of the wall.',
    exampleHand: ['2m', '3m', '4m', '5p', '6p', '7p', '3s', '4s', '5s', '7z', '7z', '7z', '8p', '8p'],
  },
  {
    id: 'houtei',
    name: 'Under the River',
    jpName: 'Houtei Raoyui',
    kanji: '河底撈魚',
    hanClosed: 1,
    hanOpen: 1,
    category: 'situational',
    description: 'Win by Ron on the very last discard of the hand.',
    exampleHand: ['2m', '3m', '4m', '5p', '6p', '7p', '3s', '4s', '5s', '5z', '5z', '5z', '8p', '8p'],
  },
  {
    id: 'rinshan',
    name: 'After a Kan',
    jpName: 'Rinshan Kaihou',
    kanji: '嶺上開花',
    hanClosed: 1,
    hanOpen: 1,
    category: 'situational',
    description: 'Win by Tsumo on the dead-wall replacement tile drawn after declaring a Kan.',
    exampleHand: ['3m', '3m', '3m', '4p', '5p', '6p', '2s', '3s', '4s', '7s', '8s', '9s', '5p', '5p'],
  },
  {
    id: 'chankan',
    name: 'Robbing a Kan',
    jpName: 'Chankan',
    kanji: '搶槓',
    hanClosed: 1,
    hanOpen: 1,
    category: 'situational',
    description: 'Win by Ron off a tile an opponent adds to an open Pon to upgrade it into a Kan.',
    exampleHand: ['2m', '3m', '4m', '4p', '5p', '6p', '6s', '7s', '8s', '2p', '3p', '4p', '5s', '5s'],
  },

  // 1 Han
  {
    id: 'pinfu',
    name: 'Pinfu (All Sequences)',
    jpName: 'Pinfu',
    kanji: '平和',
    hanClosed: 1,
    hanOpen: 0,
    category: '1han',
    description: 'Closed hand with 4 sequences, a non-value pair, and a two-sided (Ryanmen) wait.',
    exampleHand: ['1m', '2m', '3m', '4p', '5p', '6p', '2s', '3s', '4s', '6s', '7s', '8s', '3p', '3p'],
  },
  {
    id: 'tanyao',
    name: 'All Simples',
    jpName: 'Tanyao',
    kanji: '断么九',
    hanClosed: 1,
    hanOpen: 1,
    category: '1han',
    description: 'Hand containing only numbered tiles 2–8 (no terminals 1/9 and no honors).',
    exampleHand: ['2m', '3m', '4m', '4p', '5p', '6p', '3s', '4s', '5s', '6s', '6s', '6s', '7p', '7p'],
  },
  {
    id: 'iipeikou',
    name: 'Pure Double Sequence',
    jpName: 'Iipeikou',
    kanji: '一盃口',
    hanClosed: 1,
    hanOpen: 0,
    category: '1han',
    description: 'Closed hand containing two identical sequences in the same suit.',
    exampleHand: ['2m', '3m', '4m', '2m', '3m', '4m', '5p', '6p', '7p', '3s', '4s', '5s', '8p', '8p'],
  },
  {
    id: 'yakuhai_haku',
    name: 'White Dragon (Haku)',
    jpName: 'Yakuhai (Haku)',
    kanji: '役牌・白',
    hanClosed: 1,
    hanOpen: 1,
    category: '1han',
    description: 'Triplet or Quad of White Dragons (白).',
    exampleHand: ['5z', '5z', '5z', '2m', '3m', '4m', '4p', '5p', '6p', '7s', '8s', '9s', '3s', '3s'],
  },
  {
    id: 'yakuhai_hatsu',
    name: 'Green Dragon (Hatsu)',
    jpName: 'Yakuhai (Hatsu)',
    kanji: '役牌・發',
    hanClosed: 1,
    hanOpen: 1,
    category: '1han',
    description: 'Triplet or Quad of Green Dragons (發).',
    exampleHand: ['6z', '6z', '6z', '2m', '3m', '4m', '4p', '5p', '6p', '7s', '8s', '9s', '3s', '3s'],
  },
  {
    id: 'yakuhai_chun',
    name: 'Red Dragon (Chun)',
    jpName: 'Yakuhai (Chun)',
    kanji: '役牌・中',
    hanClosed: 1,
    hanOpen: 1,
    category: '1han',
    description: 'Triplet or Quad of Red Dragons (中).',
    exampleHand: ['7z', '7z', '7z', '2m', '3m', '4m', '4p', '5p', '6p', '7s', '8s', '9s', '3s', '3s'],
  },
  {
    id: 'yakuhai_seat',
    name: 'Seat Wind',
    jpName: 'Jikaze',
    kanji: '自風',
    hanClosed: 1,
    hanOpen: 1,
    category: '1han',
    description: 'Triplet or Quad of your own Seat Wind.',
    exampleHand: ['2z', '2z', '2z', '1m', '2m', '3m', '5p', '6p', '7p', '3s', '4s', '5s', '8m', '8m'],
  },
  {
    id: 'yakuhai_round',
    name: 'Round Wind',
    jpName: 'Bakaze',
    kanji: '場風',
    hanClosed: 1,
    hanOpen: 1,
    category: '1han',
    description: 'Triplet or Quad of the prevailing Round Wind (stacks with Seat Wind for 2 Han).',
    exampleHand: ['1z', '1z', '1z', '1m', '2m', '3m', '5p', '6p', '7p', '3s', '4s', '5s', '8m', '8m'],
  },

  // 2 Han
  {
    id: 'chiitoitsu',
    name: 'Seven Pairs',
    jpName: 'Chiitoitsu',
    kanji: '七対子',
    hanClosed: 2,
    hanOpen: 0,
    category: '2han',
    description: 'Closed hand of 7 distinct pairs (fixed 25 Fu). Four identical tiles do not count as 2 pairs.',
    exampleHand: ['1m', '1m', '4m', '4m', '2p', '2p', '8p', '8p', '3s', '3s', '6s', '6s', '7z', '7z'],
  },
  {
    id: 'sanshoku_doujun',
    name: 'Mixed Triple Sequence',
    jpName: 'Sanshoku Doujun',
    kanji: '三色同順',
    hanClosed: 2,
    hanOpen: 1,
    category: '2han',
    description: 'Same numbered sequence across all three suits (Man, Pin, and Sou).',
    exampleHand: ['4m', '5m', '6m', '4p', '5p', '6p', '4s', '5s', '6s', '2m', '3m', '4m', '8p', '8p'],
  },
  {
    id: 'ittsuu',
    name: 'Pure Straight',
    jpName: 'Ikkitsuukan',
    kanji: '一気通貫',
    hanClosed: 2,
    hanOpen: 1,
    category: '2han',
    description: '1-2-3, 4-5-6, and 7-8-9 sequences in the same suit.',
    exampleHand: ['1s', '2s', '3s', '4s', '5s', '6s', '7s', '8s', '9s', '3p', '4p', '5p', '6m', '6m'],
  },
  {
    id: 'chanta',
    name: 'Half Outside Hand',
    jpName: 'Chanta',
    kanji: '混全帯么九',
    hanClosed: 2,
    hanOpen: 1,
    category: '2han',
    description: 'Every meld and the pair contains a terminal (1/9) or honor, with at least one sequence and one honor.',
    exampleHand: ['1m', '2m', '3m', '7p', '8p', '9p', '1s', '2s', '3s', '7z', '7z', '7z', '1z', '1z'],
  },
  {
    id: 'toitoi',
    name: 'All Triplets',
    jpName: 'Toitoihou',
    kanji: '対々和',
    hanClosed: 2,
    hanOpen: 2,
    category: '2han',
    description: 'All 4 melds are triplets or quads (no sequences).',
    exampleHand: ['2m', '2m', '2m', '5p', '5p', '5p', '8s', '8s', '8s', '1z', '1z', '1z', '6p', '6p'],
  },
  {
    id: 'sanankou',
    name: 'Three Concealed Triplets',
    jpName: 'Sanankou',
    kanji: '三暗刻',
    hanClosed: 2,
    hanOpen: 2,
    category: '2han',
    description: 'Three closed triplets or closed quads (hand itself may be open via the 4th meld).',
    exampleHand: ['3m', '3m', '3m', '6p', '6p', '6p', '9s', '9s', '9s', '4m', '5m', '6m', '2p', '2p'],
  },
  {
    id: 'sanshoku_doukou',
    name: 'Triple Triplets',
    jpName: 'Sanshoku Doukou',
    kanji: '三色同刻',
    hanClosed: 2,
    hanOpen: 2,
    category: '2han',
    description: 'Triplets or quads of the same number in all three suits.',
    exampleHand: ['5m', '5m', '5m', '5p', '5p', '5p', '5s', '5s', '5s', '2m', '3m', '4m', '7p', '7p'],
  },
  {
    id: 'sankantsu',
    name: 'Three Quads',
    jpName: 'Sankantsu',
    kanji: '三槓子',
    hanClosed: 2,
    hanOpen: 2,
    category: '2han',
    description: 'Hand containing three Kans (open or closed).',
    exampleHand: ['2m', '2m', '2m', '6p', '6p', '6p', '8s', '8s', '8s', '3p', '4p', '5p', '1z', '1z'],
  },
  {
    id: 'honroutou',
    name: 'All Terminals & Honors',
    jpName: 'Honroutou',
    kanji: '混老頭',
    hanClosed: 2,
    hanOpen: 2,
    category: '2han',
    description: 'Every tile is a terminal (1/9) or honor. Always combines with Toitoi or Chiitoitsu.',
    exampleHand: ['1m', '1m', '1m', '9p', '9p', '9p', '1s', '1s', '1s', '5z', '5z', '5z', '1z', '1z'],
  },
  {
    id: 'shousangen',
    name: 'Little Three Dragons',
    jpName: 'Shousangen',
    kanji: '小三元',
    hanClosed: 2,
    hanOpen: 2,
    category: '2han',
    description: 'Two Dragon triplets/quads plus a pair of the third Dragon (stacks with the 2 Yakuhai for 4+ Han).',
    exampleHand: ['5z', '5z', '5z', '6z', '6z', '6z', '7z', '7z', '2m', '3m', '4m', '5p', '6p', '7p'],
  },

  // 3 Han
  {
    id: 'honitsu',
    name: 'Half Flush',
    jpName: 'Honitsu',
    kanji: '混一色',
    hanClosed: 3,
    hanOpen: 2,
    category: '3han',
    description: 'All tiles belong to one numbered suit plus Honor tiles.',
    exampleHand: ['1p', '2p', '3p', '4p', '5p', '6p', '7p', '8p', '9p', '6z', '6z', '6z', '1z', '1z'],
  },
  {
    id: 'junchan',
    name: 'Fully Outside Hand',
    jpName: 'Junchan',
    kanji: '純全帯么九',
    hanClosed: 3,
    hanOpen: 2,
    category: '3han',
    description: 'Every meld and the pair contains a terminal (1 or 9), with no honors and at least one sequence.',
    exampleHand: ['1m', '2m', '3m', '7m', '8m', '9m', '1p', '2p', '3p', '9s', '9s', '9s', '1s', '1s'],
  },
  {
    id: 'ryanpeikou',
    name: 'Twice Pure Double Sequence',
    jpName: 'Ryanpeikou',
    kanji: '二盃口',
    hanClosed: 3,
    hanOpen: 0,
    category: '3han',
    description: 'Closed hand with two separate Iipeikou (two pairs of identical sequences). Supersedes Chiitoitsu.',
    exampleHand: ['2m', '3m', '4m', '2m', '3m', '4m', '5p', '6p', '7p', '5p', '6p', '7p', '8s', '8s'],
  },

  // 6 Han
  {
    id: 'chinitsu',
    name: 'Full Flush',
    jpName: 'Chinitsu',
    kanji: '清一色',
    hanClosed: 6,
    hanOpen: 5,
    category: '6han',
    description: 'All 14 tiles belong to a single numbered suit (no honors).',
    exampleHand: ['1m', '2m', '3m', '2m', '3m', '4m', '5m', '6m', '7m', '7m', '8m', '9m', '9m', '9m'],
  },

  // Yakuman
  {
    id: 'kokushi',
    name: 'Thirteen Orphans',
    jpName: 'Kokushi Musou',
    kanji: '国士無双',
    hanClosed: 13,
    hanOpen: 0,
    isYakuman: true,
    yakumanMultiplier: 1,
    category: 'yakuman',
    description: 'One of each of the 13 terminals and honors plus one duplicate. 13-way wait is Double Yakuman.',
    exampleHand: ['1m', '9m', '1p', '9p', '1s', '9s', '1z', '2z', '3z', '4z', '5z', '6z', '7z', '7z'],
  },
  {
    id: 'suuankou',
    name: 'Four Concealed Triplets',
    jpName: 'Suuankou',
    kanji: '四暗刻',
    hanClosed: 13,
    hanOpen: 0,
    isYakuman: true,
    yakumanMultiplier: 1,
    category: 'yakuman',
    description: 'Four closed triplets/quads. Winning on the single pair wait (Tanki) is Double Yakuman.',
    exampleHand: ['1m', '1m', '1m', '4p', '4p', '4p', '7s', '7s', '7s', '1z', '1z', '1z', '5m', '5m'],
  },
  {
    id: 'daisangen',
    name: 'Big Three Dragons',
    jpName: 'Daisangen',
    kanji: '大三元',
    hanClosed: 13,
    hanOpen: 13,
    isYakuman: true,
    yakumanMultiplier: 1,
    category: 'yakuman',
    description: 'Triplets or quads of all three Dragons (White, Green, and Red).',
    exampleHand: ['5z', '5z', '5z', '6z', '6z', '6z', '7z', '7z', '7z', '2m', '3m', '4m', '8p', '8p'],
  },
  {
    id: 'shousuushii',
    name: 'Little Four Winds',
    jpName: 'Shousuushii',
    kanji: '小四喜',
    hanClosed: 13,
    hanOpen: 13,
    isYakuman: true,
    yakumanMultiplier: 1,
    category: 'yakuman',
    description: 'Triplets/quads of three Winds plus a pair of the fourth Wind.',
    exampleHand: ['1z', '1z', '1z', '2z', '2z', '2z', '3z', '3z', '3z', '4z', '4z', '5m', '6m', '7m'],
  },
  {
    id: 'daisuushii',
    name: 'Big Four Winds',
    jpName: 'Daisuushii',
    kanji: '大四喜',
    hanClosed: 26,
    hanOpen: 26,
    isYakuman: true,
    yakumanMultiplier: 2,
    category: 'yakuman',
    description: 'Triplets/quads of all four Winds (Double Yakuman when enabled).',
    exampleHand: ['1z', '1z', '1z', '2z', '2z', '2z', '3z', '3z', '3z', '4z', '4z', '4z', '5p', '5p'],
  },
  {
    id: 'tsuuiisou',
    name: 'All Honors',
    jpName: 'Tsuuiisou',
    kanji: '字一色',
    hanClosed: 13,
    hanOpen: 13,
    isYakuman: true,
    yakumanMultiplier: 1,
    category: 'yakuman',
    description: 'Every tile in the hand is a Wind or Dragon.',
    exampleHand: ['1z', '1z', '1z', '2z', '2z', '2z', '5z', '5z', '5z', '7z', '7z', '7z', '6z', '6z'],
  },
  {
    id: 'chinroutou',
    name: 'All Terminals',
    jpName: 'Chinroutou',
    kanji: '清老頭',
    hanClosed: 13,
    hanOpen: 13,
    isYakuman: true,
    yakumanMultiplier: 1,
    category: 'yakuman',
    description: 'Every tile in the hand is a terminal (1 or 9).',
    exampleHand: ['1m', '1m', '1m', '9m', '9m', '9m', '1p', '1p', '1p', '9s', '9s', '9s', '1s', '1s'],
  },
  {
    id: 'ryuuiisou',
    name: 'All Green',
    jpName: 'Ryuuiisou',
    kanji: '緑一色',
    hanClosed: 13,
    hanOpen: 13,
    isYakuman: true,
    yakumanMultiplier: 1,
    category: 'yakuman',
    description: 'Hand composed exclusively of green tiles: 2s, 3s, 4s, 6s, 8s, and Green Dragon (發).',
    exampleHand: ['2s', '3s', '4s', '2s', '3s', '4s', '6s', '6s', '6s', '6z', '6z', '6z', '8s', '8s'],
  },
  {
    id: 'chuuren',
    name: 'Nine Gates',
    jpName: 'Chuuren Poutou',
    kanji: '九蓮宝燈',
    hanClosed: 13,
    hanOpen: 0,
    isYakuman: true,
    yakumanMultiplier: 1,
    category: 'yakuman',
    description: 'Closed hand of 1112345678999 + any tile in the same suit. 9-way wait is Double Yakuman.',
    exampleHand: ['1m', '1m', '1m', '2m', '3m', '4m', '5m', '6m', '7m', '8m', '9m', '9m', '9m', '5m'],
  },
  {
    id: 'suukantsu',
    name: 'Four Quads',
    jpName: 'Suukantsu',
    kanji: '四槓子',
    hanClosed: 13,
    hanOpen: 13,
    isYakuman: true,
    yakumanMultiplier: 1,
    category: 'yakuman',
    description: 'Hand containing four Kans (open or closed).',
    exampleHand: ['1m', '1m', '1m', '5p', '5p', '5p', '9s', '9s', '9s', '7z', '7z', '7z', '2z', '2z'],
  },
  {
    id: 'tenhou',
    name: 'Blessing of Heaven',
    jpName: 'Tenhou',
    kanji: '天和',
    hanClosed: 13,
    hanOpen: 0,
    isYakuman: true,
    yakumanMultiplier: 1,
    category: 'yakuman',
    description: 'Dealer wins immediately on their initial 14-tile hand.',
    exampleHand: ['1m', '2m', '3m', '4p', '5p', '6p', '7s', '8s', '9s', '2s', '3s', '4s', '7z', '7z'],
  },
  {
    id: 'chiihou',
    name: 'Blessing of Earth',
    jpName: 'Chiihou',
    kanji: '地和',
    hanClosed: 13,
    hanOpen: 0,
    isYakuman: true,
    yakumanMultiplier: 1,
    category: 'yakuman',
    description: 'Non-dealer wins on their very first uninterrupted draw.',
    exampleHand: ['1m', '2m', '3m', '4p', '5p', '6p', '7s', '8s', '9s', '2s', '3s', '4s', '5z', '5z'],
  },
];

export interface SituationalFlags {
  riichi?: boolean;
  doubleRiichi?: boolean;
  ippatsu?: boolean;
  haitei?: boolean;
  houtei?: boolean;
  rinshan?: boolean;
  chankan?: boolean;
  tenhou?: boolean;
  chiihou?: boolean;
}

export interface HandEvalInput {
  /** Closed tiles INCLUDING the winning tile */
  closedTiles: readonly TileId[];
  calledMelds: readonly CalledMeld[];
  winTile: TileId;
  isTsumo: boolean;
  seatWind: Wind;
  roundWind: Wind;
  isDealer: boolean;
  honba: number;
  riichiSticks: number;
  doraIndicators?: readonly TileId[];
  uraDoraIndicators?: readonly TileId[];
  extraDora?: number;
  flags?: SituationalFlags;
  rules: Pick<RuleSet, 'akaDora' | 'kuitan' | 'kiriageMangan' | 'doubleYakuman' | 'kazoeYakuman'>;
}

export interface MatchedYaku {
  id: string;
  name: string;
  kanji: string;
  han: number;
  isYakuman: boolean;
  yakumanMultiplier: number;
}

export interface HandEvalResult {
  valid: boolean;
  error?: string;
  hasValidYaku: boolean;
  isMenzen: boolean;
  yaku: MatchedYaku[];
  doraCount: number;
  akaDoraCount: number;
  uraDoraCount: number;
  extraDoraCount: number;
  totalDora: number;
  han: number;
  fu: number;
  yakumanCount: number;
  fuBreakdown: FuResult;
  score: ScoreResult;
  decomposition: HandDecomposition | null;
}

function getAllTileIndices(closedTiles: readonly TileId[], calledMelds: readonly CalledMeld[]): number[] {
  const result: number[] = closedTiles.map(tileToIndex);
  for (const m of calledMelds) {
    for (const t of m.tiles) {
      result.push(tileToIndex(t));
    }
  }
  return result;
}

function getAllTiles(closedTiles: readonly TileId[], calledMelds: readonly CalledMeld[]): TileId[] {
  const result: TileId[] = [...closedTiles];
  for (const m of calledMelds) {
    result.push(...m.tiles);
  }
  return result;
}

function checkChuurenPoutou(
  closedTiles: readonly TileId[],
  calledMelds: readonly CalledMeld[],
  winTile: TileId
): { matched: boolean; isNineWait: boolean } {
  if (calledMelds.length > 0 || closedTiles.length !== 14) {
    return { matched: false, isNineWait: false };
  }
  const indices = closedTiles.map(tileToIndex);
  const firstSuit = tileSuit(indices[0]);
  if (firstSuit === 'z') return { matched: false, isNineWait: false };
  if (!indices.every((idx) => tileSuit(idx) === firstSuit)) {
    return { matched: false, isNineWait: false };
  }

  const base = firstSuit === 'm' ? 0 : firstSuit === 'p' ? 9 : 18;
  const counts = new Array<number>(9).fill(0);
  for (const idx of indices) {
    counts[idx - base]++;
  }

  const required = [3, 1, 1, 1, 1, 1, 1, 1, 3];
  for (let i = 0; i < 9; i++) {
    if (counts[i] < required[i]) return { matched: false, isNineWait: false };
  }

  // Check if removing winTile leaves exact [3,1,1,1,1,1,1,1,3]
  const winOffset = tileToIndex(winTile) - base;
  const after = [...counts];
  after[winOffset]--;
  const isNineWait = required.every((req, i) => after[i] === req);
  return { matched: true, isNineWait };
}

function meldContainsTerminalOrHonor(m: GroupMeld): boolean {
  if (m.type === 'shuntsu') {
    const n = tileNumber(m.tileIndex);
    return n === 1 || n === 7;
  }
  return isTerminalOrHonor(m.tileIndex);
}

function meldContainsTerminal(m: GroupMeld): boolean {
  if (m.type === 'shuntsu') {
    const n = tileNumber(m.tileIndex);
    return n === 1 || n === 7;
  }
  return isTerminal(m.tileIndex);
}

function evaluateDecomposition(
  decomp: HandDecomposition,
  input: HandEvalInput,
  allIndices: number[],
  doraInfo: { dora: number; aka: number; ura: number; extra: number }
): HandEvalResult {
  const flags = input.flags ?? {};
  const menzen = decomp.isMenzen;
  const yakumanList: MatchedYaku[] = [];

  // 1. Check Yakuman
  if (flags.tenhou && input.isDealer && menzen && input.isTsumo) {
    yakumanList.push({ id: 'tenhou', name: 'Blessing of Heaven', kanji: '天和', han: 13, isYakuman: true, yakumanMultiplier: 1 });
  }
  if (flags.chiihou && !input.isDealer && menzen && input.isTsumo) {
    yakumanList.push({ id: 'chiihou', name: 'Blessing of Earth', kanji: '地和', han: 13, isYakuman: true, yakumanMultiplier: 1 });
  }

  if (decomp.kind === 'kokushi') {
    const mult = decomp.isThirteenWait && input.rules.doubleYakuman ? 2 : 1;
    yakumanList.push({
      id: 'kokushi',
      name: decomp.isThirteenWait ? 'Thirteen Orphans (13-Wait)' : 'Thirteen Orphans',
      kanji: decomp.isThirteenWait ? '国士無双十三面待ち' : '国士無双',
      han: 13 * mult,
      isYakuman: true,
      yakumanMultiplier: mult,
    });
  }

  if (allIndices.every(isHonor)) {
    yakumanList.push({ id: 'tsuuiisou', name: 'All Honors', kanji: '字一色', han: 13, isYakuman: true, yakumanMultiplier: 1 });
  }

  if (allIndices.every(isTerminal)) {
    yakumanList.push({ id: 'chinroutou', name: 'All Terminals', kanji: '清老頭', han: 13, isYakuman: true, yakumanMultiplier: 1 });
  }

  if (allIndices.every(isGreenTile)) {
    yakumanList.push({ id: 'ryuuiisou', name: 'All Green', kanji: '緑一色', han: 13, isYakuman: true, yakumanMultiplier: 1 });
  }

  const chuuren = checkChuurenPoutou(input.closedTiles, input.calledMelds, input.winTile);
  if (chuuren.matched) {
    const mult = chuuren.isNineWait && input.rules.doubleYakuman ? 2 : 1;
    yakumanList.push({
      id: 'chuuren',
      name: chuuren.isNineWait ? 'True Nine Gates (9-Wait)' : 'Nine Gates',
      kanji: chuuren.isNineWait ? '純正九蓮宝燈' : '九蓮宝燈',
      han: 13 * mult,
      isYakuman: true,
      yakumanMultiplier: mult,
    });
  }

  if (decomp.kind === 'standard') {
    const closedTriplets = decomp.melds.filter(
      (m) => !m.isOpen && (m.type === 'koutsu' || m.type === 'kantsu')
    );
    if (closedTriplets.length === 4) {
      const isTanki = decomp.waitType === 'tanki';
      const mult = isTanki && input.rules.doubleYakuman ? 2 : 1;
      yakumanList.push({
        id: 'suuankou',
        name: isTanki ? 'Four Concealed Triplets (Pair Wait)' : 'Four Concealed Triplets',
        kanji: isTanki ? '四暗刻単騎' : '四暗刻',
        han: 13 * mult,
        isYakuman: true,
        yakumanMultiplier: mult,
      });
    }

    const dragonMelds = decomp.melds.filter((m) => (m.type === 'koutsu' || m.type === 'kantsu') && isDragon(m.tileIndex));
    if (dragonMelds.length === 3) {
      yakumanList.push({ id: 'daisangen', name: 'Big Three Dragons', kanji: '大三元', han: 13, isYakuman: true, yakumanMultiplier: 1 });
    }

    const windMelds = decomp.melds.filter((m) => (m.type === 'koutsu' || m.type === 'kantsu') && isWind(m.tileIndex));
    if (windMelds.length === 4) {
      const mult = input.rules.doubleYakuman ? 2 : 1;
      yakumanList.push({ id: 'daisuushii', name: 'Big Four Winds', kanji: '大四喜', han: 13 * mult, isYakuman: true, yakumanMultiplier: mult });
    } else if (windMelds.length === 3 && isWind(decomp.pairIndex)) {
      yakumanList.push({ id: 'shousuushii', name: 'Little Four Winds', kanji: '小四喜', han: 13, isYakuman: true, yakumanMultiplier: 1 });
    }

    const kans = decomp.melds.filter((m) => m.type === 'kantsu');
    if (kans.length === 4) {
      yakumanList.push({ id: 'suukantsu', name: 'Four Quads', kanji: '四槓子', han: 13, isYakuman: true, yakumanMultiplier: 1 });
    }
  }

  const fuBreakdown = calculateFu(decomp, input.isTsumo, input.seatWind, input.roundWind);
  const totalDora = doraInfo.dora + doraInfo.aka + doraInfo.ura + doraInfo.extra;

  if (yakumanList.length > 0) {
    const rawYakumanCount = yakumanList.reduce((sum, y) => sum + y.yakumanMultiplier, 0);
    const effectiveCount = input.rules.doubleYakuman ? rawYakumanCount : 1;
    const score = calculateScore({
      han: effectiveCount * 13,
      fu: fuBreakdown.roundedFu,
      yakumanCount: effectiveCount,
      isDealer: input.isDealer,
      isTsumo: input.isTsumo,
      honba: input.honba,
      riichiSticks: input.riichiSticks,
      rules: input.rules,
    });
    return {
      valid: true,
      hasValidYaku: true,
      isMenzen: menzen,
      yaku: yakumanList,
      doraCount: doraInfo.dora,
      akaDoraCount: doraInfo.aka,
      uraDoraCount: doraInfo.ura,
      extraDoraCount: doraInfo.extra,
      totalDora: 0, // Dora does not add to Yakuman
      han: effectiveCount * 13,
      fu: fuBreakdown.roundedFu,
      yakumanCount: effectiveCount,
      fuBreakdown,
      score,
      decomposition: decomp,
    };
  }

  // 2. Standard Yaku
  const yaku: MatchedYaku[] = [];
  const addYaku = (id: string, name: string, kanji: string, han: number) => {
    yaku.push({ id, name, kanji, han, isYakuman: false, yakumanMultiplier: 0 });
  };

  // Situational
  if (menzen) {
    if (flags.doubleRiichi) {
      addYaku('double_riichi', 'Double Riichi', '両立直', 2);
    } else if (flags.riichi) {
      addYaku('riichi', 'Riichi', '立直', 1);
    }
    if (flags.ippatsu && (flags.riichi || flags.doubleRiichi)) {
      addYaku('ippatsu', 'Ippatsu', '一発', 1);
    }
    if (input.isTsumo) {
      addYaku('menzen_tsumo', 'Menzen Tsumo', '門前清自摸和', 1);
    }
  }
  if (flags.haitei && input.isTsumo) {
    addYaku('haitei', 'Haitei Raoyue', '海底摸月', 1);
  }
  if (flags.houtei && !input.isTsumo) {
    addYaku('houtei', 'Houtei Raoyui', '河底撈魚', 1);
  }
  if (flags.rinshan && input.isTsumo) {
    addYaku('rinshan', 'Rinshan Kaihou', '嶺上開花', 1);
  }
  if (flags.chankan && !input.isTsumo) {
    addYaku('chankan', 'Chankan', '搶槓', 1);
  }

  // Tanyao
  if (allIndices.every(isSimple) && (menzen || input.rules.kuitan)) {
    addYaku('tanyao', 'Tanyao', '断么九', 1);
  }

  // Flush checks (Chinitsu / Honitsu)
  const suitsPresent = new Set(allIndices.filter((i) => !isHonor(i)).map(tileSuit));
  const hasHonors = allIndices.some(isHonor);
  if (suitsPresent.size === 1 && !hasHonors) {
    addYaku('chinitsu', 'Chinitsu', '清一色', menzen ? 6 : 5);
  } else if (suitsPresent.size === 1 && hasHonors) {
    addYaku('honitsu', 'Honitsu', '混一色', menzen ? 3 : 2);
  }

  // Honroutou (all terminals + honors, mixed)
  const allTermOrHonor = allIndices.every(isTerminalOrHonor);
  if (allTermOrHonor && hasHonors && allIndices.some(isTerminal)) {
    addYaku('honroutou', 'Honroutou', '混老頭', 2);
  }

  if (decomp.kind === 'chiitoitsu') {
    addYaku('chiitoitsu', 'Chiitoitsu', '七対子', 2);
  }

  if (decomp.kind === 'standard') {
    // Pinfu
    if (isStandardPinfu(decomp, input.seatWind, input.roundWind)) {
      addYaku('pinfu', 'Pinfu', '平和', 1);
    }

    // Iipeikou / Ryanpeikou (closed only)
    const shuntsu = decomp.melds.filter((m) => m.type === 'shuntsu');
    if (menzen && shuntsu.length >= 2) {
      const countsByStart = new Map<number, number>();
      for (const s of shuntsu) {
        countsByStart.set(s.tileIndex, (countsByStart.get(s.tileIndex) ?? 0) + 1);
      }
      let duplicatePairs = 0;
      for (const c of countsByStart.values()) {
        duplicatePairs += Math.floor(c / 2);
      }
      if (duplicatePairs === 2) {
        addYaku('ryanpeikou', 'Ryanpeikou', '二盃口', 3);
      } else if (duplicatePairs === 1) {
        addYaku('iipeikou', 'Iipeikou', '一盃口', 1);
      }
    }

    // Triplets / Quads
    const triplets = decomp.melds.filter((m) => m.type === 'koutsu' || m.type === 'kantsu');
    const closedTriplets = triplets.filter((m) => !m.isOpen);
    const kans = decomp.melds.filter((m) => m.type === 'kantsu');

    // Yakuhai
    const seatIdx = WIND_TILE_INDEX[input.seatWind];
    const roundIdx = WIND_TILE_INDEX[input.roundWind];
    for (const t of triplets) {
      if (t.tileIndex === 31) addYaku('yakuhai_haku', 'Yakuhai (White)', '役牌・白', 1);
      if (t.tileIndex === 32) addYaku('yakuhai_hatsu', 'Yakuhai (Green)', '役牌・發', 1);
      if (t.tileIndex === 33) addYaku('yakuhai_chun', 'Yakuhai (Red)', '役牌・中', 1);
      if (t.tileIndex === seatIdx) addYaku('yakuhai_seat', 'Seat Wind', '自風', 1);
      if (t.tileIndex === roundIdx) addYaku('yakuhai_round', 'Round Wind', '場風', 1);
    }

    // Shousangen
    const dragonTriplets = triplets.filter((m) => isDragon(m.tileIndex));
    if (dragonTriplets.length === 2 && isDragon(decomp.pairIndex)) {
      addYaku('shousangen', 'Shousangen', '小三元', 2);
    }

    // Toitoi
    if (triplets.length === 4) {
      addYaku('toitoi', 'Toitoi', '対々和', 2);
    }

    // Sanankou
    if (closedTriplets.length === 3) {
      addYaku('sanankou', 'Sanankou', '三暗刻', 2);
    }

    // Sankantsu
    if (kans.length === 3) {
      addYaku('sankantsu', 'Sankantsu', '三槓子', 2);
    }

    // Sanshoku Doujun
    if (shuntsu.length >= 3) {
      for (let num = 1; num <= 7; num++) {
        const hasM = shuntsu.some((s) => s.tileIndex === num - 1);
        const hasP = shuntsu.some((s) => s.tileIndex === 9 + num - 1);
        const hasS = shuntsu.some((s) => s.tileIndex === 18 + num - 1);
        if (hasM && hasP && hasS) {
          addYaku('sanshoku_doujun', 'Sanshoku Doujun', '三色同順', menzen ? 2 : 1);
          break;
        }
      }
    }

    // Sanshoku Doukou
    if (triplets.length >= 3) {
      for (let num = 1; num <= 9; num++) {
        const hasM = triplets.some((t) => t.tileIndex === num - 1);
        const hasP = triplets.some((t) => t.tileIndex === 9 + num - 1);
        const hasS = triplets.some((t) => t.tileIndex === 18 + num - 1);
        if (hasM && hasP && hasS) {
          addYaku('sanshoku_doukou', 'Sanshoku Doukou', '三色同刻', 2);
          break;
        }
      }
    }

    // Ittsuu (Pure Straight)
    if (shuntsu.length >= 3) {
      for (const base of [0, 9, 18]) {
        const has123 = shuntsu.some((s) => s.tileIndex === base);
        const has456 = shuntsu.some((s) => s.tileIndex === base + 3);
        const has789 = shuntsu.some((s) => s.tileIndex === base + 6);
        if (has123 && has456 && has789) {
          addYaku('ittsuu', 'Ittsuu (Pure Straight)', '一気通貫', menzen ? 2 : 1);
          break;
        }
      }
    }

    // Junchan / Chanta (requires at least one sequence; otherwise it's Honroutou)
    if (shuntsu.length >= 1) {
      const allJunchan =
        isTerminal(decomp.pairIndex) && decomp.melds.every(meldContainsTerminal);
      const allChanta =
        isTerminalOrHonor(decomp.pairIndex) && decomp.melds.every(meldContainsTerminalOrHonor);
      if (allJunchan) {
        addYaku('junchan', 'Junchan', '純全帯么九', menzen ? 3 : 2);
      } else if (allChanta) {
        addYaku('chanta', 'Chanta', '混全帯么九', menzen ? 2 : 1);
      }
    }
  }

  const yakuHan = yaku.reduce((sum, y) => sum + y.han, 0);
  const hasValidYaku = yaku.length > 0;
  const totalHan = hasValidYaku ? yakuHan + totalDora : 0;

  const score = calculateScore({
    han: Math.max(1, totalHan),
    fu: fuBreakdown.roundedFu,
    yakumanCount: 0,
    isDealer: input.isDealer,
    isTsumo: input.isTsumo,
    honba: input.honba,
    riichiSticks: input.riichiSticks,
    rules: input.rules,
  });

  return {
    valid: true,
    hasValidYaku,
    isMenzen: menzen,
    yaku,
    doraCount: doraInfo.dora,
    akaDoraCount: doraInfo.aka,
    uraDoraCount: doraInfo.ura,
    extraDoraCount: doraInfo.extra,
    totalDora,
    han: totalHan,
    fu: fuBreakdown.roundedFu,
    yakumanCount: 0,
    fuBreakdown,
    score,
    decomposition: decomp,
  };
}

export function evaluateWinningHand(input: HandEvalInput): HandEvalResult {
  const expectedClosed = (4 - input.calledMelds.length) * 3 + 2;
  const emptyFu: FuResult = { rawFu: 0, roundedFu: 0, isPinfuShape: false, items: [] };
  const emptyScore = calculateScore({
    han: 1,
    fu: 30,
    isDealer: input.isDealer,
    isTsumo: input.isTsumo,
    honba: input.honba,
    riichiSticks: input.riichiSticks,
    rules: input.rules,
  });

  if (input.closedTiles.length !== expectedClosed) {
    return {
      valid: false,
      error: `Expected ${expectedClosed} closed tiles (including winning tile), got ${input.closedTiles.length}.`,
      hasValidYaku: false,
      isMenzen: isHandMenzen(input.calledMelds),
      yaku: [],
      doraCount: 0,
      akaDoraCount: 0,
      uraDoraCount: 0,
      extraDoraCount: 0,
      totalDora: 0,
      han: 0,
      fu: 0,
      yakumanCount: 0,
      fuBreakdown: emptyFu,
      score: emptyScore,
      decomposition: null,
    };
  }

  // Validate max 4 of any tile type across hand + melds
  const allTiles = getAllTiles(input.closedTiles, input.calledMelds);
  const allIndices = getAllTileIndices(input.closedTiles, input.calledMelds);
  const counts = new Array<number>(34).fill(0);
  for (const idx of allIndices) {
    counts[idx]++;
    if (counts[idx] > 4) {
      return {
        valid: false,
        error: 'More than 4 copies of the same tile in hand.',
        hasValidYaku: false,
        isMenzen: isHandMenzen(input.calledMelds),
        yaku: [],
        doraCount: 0,
        akaDoraCount: 0,
        uraDoraCount: 0,
        extraDoraCount: 0,
        totalDora: 0,
        han: 0,
        fu: 0,
        yakumanCount: 0,
        fuBreakdown: emptyFu,
        score: emptyScore,
        decomposition: null,
      };
    }
  }

  const decomps = decomposeWinningHand(
    input.closedTiles,
    input.calledMelds,
    input.winTile,
    input.isTsumo
  );

  if (decomps.length === 0) {
    return {
      valid: false,
      error: 'Hand is not a complete winning shape (4 melds + 1 pair, Seven Pairs, or Thirteen Orphans).',
      hasValidYaku: false,
      isMenzen: isHandMenzen(input.calledMelds),
      yaku: [],
      doraCount: 0,
      akaDoraCount: 0,
      uraDoraCount: 0,
      extraDoraCount: 0,
      totalDora: 0,
      han: 0,
      fu: 0,
      yakumanCount: 0,
      fuBreakdown: emptyFu,
      score: emptyScore,
      decomposition: null,
    };
  }

  // Compute Dora counts across all tiles (closed + called melds)
  let dora = 0;
  for (const ind of input.doraIndicators ?? []) {
    const targetIdx = doraIndexFromIndicator(ind);
    for (const idx of allIndices) {
      if (idx === targetIdx) dora++;
    }
  }

  let ura = 0;
  const hasRiichi = Boolean(input.flags?.riichi || input.flags?.doubleRiichi);
  if (hasRiichi) {
    for (const ind of input.uraDoraIndicators ?? []) {
      const targetIdx = doraIndexFromIndicator(ind);
      for (const idx of allIndices) {
        if (idx === targetIdx) ura++;
      }
    }
  }

  const aka = input.rules.akaDora ? allTiles.filter(isAkaDora).length : 0;
  const extra = Math.max(0, input.extraDora ?? 0);
  const doraInfo = { dora, aka, ura, extra };

  // Evaluate every decomposition and pick the highest-scoring valid interpretation (Takame)
  let best: HandEvalResult | null = null;
  for (const decomp of decomps) {
    const candidate = evaluateDecomposition(decomp, input, allIndices, doraInfo);
    if (!best) {
      best = candidate;
      continue;
    }
    // Prefer a decomposition that actually has a valid Yaku over one with no Yaku
    if (candidate.hasValidYaku && !best.hasValidYaku) {
      best = candidate;
      continue;
    }
    if (!candidate.hasValidYaku && best.hasValidYaku) {
      continue;
    }
    if (candidate.score.handValue > best.score.handValue) {
      best = candidate;
    } else if (candidate.score.handValue === best.score.handValue) {
      if (candidate.han > best.han || (candidate.han === best.han && candidate.fu > best.fu)) {
        best = candidate;
      }
    }
  }

  return best!;
}
