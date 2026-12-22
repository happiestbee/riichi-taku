import React, { useMemo, useState } from 'react';
import { BookOpen, Calculator, Search } from 'lucide-react';
import type { RuleSet } from '../../engine/rules';
import { calculateScore } from '../../engine/scoring';
import { YAKU_CATALOG, type YakuCategory } from '../../engine/yakuDetector';
import { MahjongTile } from '../tiles/MahjongTile';

interface YakuReferenceViewProps {
  rules: RuleSet;
}

const CATEGORY_FILTERS: { id: 'all' | YakuCategory; label: string }[] = [
  { id: 'all', label: 'All Yaku' },
  { id: 'situational', label: 'Situational' },
  { id: '1han', label: '1 Han' },
  { id: '2han', label: '2 Han' },
  { id: '3han', label: '3 Han' },
  { id: '6han', label: '6 Han' },
  { id: 'yakuman', label: 'Yakuman' },
];

const TABLE_FUS = [20, 25, 30, 40, 50, 60, 70];

export const YakuReferenceView: React.FC<YakuReferenceViewProps> = ({ rules }) => {
  const [tab, setTab] = useState<'yaku' | 'chart'>('yaku');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'all' | YakuCategory>('all');
  const [openOnly, setOpenOnly] = useState(false);
  const [chartDealer, setChartDealer] = useState(false);

  const filteredYaku = useMemo(() => {
    const q = query.trim().toLowerCase();
    return YAKU_CATALOG.filter((y) => {
      if (category !== 'all' && y.category !== category) return false;
      if (openOnly && y.hanOpen === 0) return false;
      if (!q) return true;
      return (
        y.name.toLowerCase().includes(q) ||
        y.jpName.toLowerCase().includes(q) ||
        y.kanji.includes(q) ||
        y.description.toLowerCase().includes(q)
      );
    });
  }, [query, category, openOnly]);

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 pb-6">
      {/* Header & Toggle */}
      <div className="felt-surface flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#d4a84b]/35 p-4 shadow-xl">
        <div>
          <h2 className="text-lg font-extrabold text-[#f7f3e8]">Yaku Guide & Scoring Chart</h2>
          <p className="text-xs text-emerald-200/65">
            Instant table reference synced to your current rules ({rules.kiriageMangan ? 'Kiriage Mangan ON' : 'Kiriage Mangan OFF'}).
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-white/10 bg-[#081a14] p-1">
          <button
            type="button"
            onClick={() => setTab('yaku')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold ${
              tab === 'yaku'
                ? 'bg-[#1a4636] text-[#f7d98b] ring-1 ring-[#d4a84b]/50'
                : 'text-emerald-200/65 hover:text-white'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            Yaku List ({YAKU_CATALOG.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('chart')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold ${
              tab === 'chart'
                ? 'bg-[#1a4636] text-[#f7d98b] ring-1 ring-[#d4a84b]/50'
                : 'text-emerald-200/65 hover:text-white'
            }`}
          >
            <Calculator className="h-3.5 w-3.5" />
            Han / Fu Chart
          </button>
        </div>
      </div>

      {/* YAKU LIST TAB */}
      {tab === 'yaku' && (
        <div className="space-y-3">
          {/* Search & Filters */}
          <div className="rounded-2xl border border-white/12 bg-[#091c15] p-3.5 space-y-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-emerald-200/50" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search Yaku (e.g. Pinfu, Sanshoku, Flush, 役牌)..."
                  className="w-full rounded-xl border border-white/12 bg-[#0d271e] py-2 pl-9 pr-3 text-xs sm:text-sm text-white outline-none focus:border-[#d4a84b]"
                />
              </div>

              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/12 bg-[#0d271e] px-3 py-2 text-xs font-semibold text-emerald-100">
                <input
                  type="checkbox"
                  checked={openOnly}
                  onChange={(e) => setOpenOnly(e.target.checked)}
                  className="accent-[#d4a84b]"
                />
                Open-Allowed Only
              </label>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {CATEGORY_FILTERS.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategory(cat.id)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-bold ${
                    category === cat.id
                      ? 'border-[#d4a84b] bg-[#d4a84b] text-[#091c15]'
                      : 'border-white/10 bg-white/5 text-emerald-100/75 hover:bg-white/10'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          </div>

          {/* Yaku Cards */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {filteredYaku.map((y) => (
              <div
                key={y.id}
                className="flex flex-col justify-between rounded-2xl border border-white/12 bg-[#091c15] p-4 shadow"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-jp text-lg font-extrabold text-[#f3c969]">
                          {y.kanji}
                        </span>
                        <span className="text-sm font-bold text-[#f7f3e8]">{y.name}</span>
                      </div>
                      <div className="text-[11px] text-emerald-200/55">{y.jpName}</div>
                    </div>

                    <div className="flex shrink-0 flex-col items-end gap-1 text-[10px] font-extrabold">
                      {y.isYakuman ? (
                        <span className="rounded-md bg-gradient-to-r from-[#e4bc5d] to-[#c48d28] px-2 py-0.5 text-[#091c15]">
                          {y.yakumanMultiplier === 2 ? 'DOUBLE YAKUMAN' : 'YAKUMAN'}
                        </span>
                      ) : (
                        <>
                          <span className="rounded-md border border-[#d4a84b]/45 bg-[#d4a84b]/15 px-2 py-0.5 text-[#f7d98b]">
                            Closed: {y.hanClosed} Han
                          </span>
                          <span
                            className={`rounded-md px-2 py-0.5 ${
                              y.hanOpen > 0
                                ? 'border border-emerald-400/35 bg-emerald-500/15 text-emerald-200'
                                : 'border border-rose-400/30 bg-rose-500/10 text-rose-200/80'
                            }`}
                          >
                            {y.hanOpen > 0 ? `Open: ${y.hanOpen} Han` : 'Closed Only'}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <p className="mt-2 text-xs leading-relaxed text-emerald-100/75">
                    {y.description}
                  </p>
                </div>

                {/* Visual Example Hand (always 1 unbroken 14-tile row) */}
                <div className="mt-3 flex flex-nowrap items-center justify-between gap-0.5 overflow-x-auto rounded-xl bg-black/25 p-2">
                  {y.exampleHand.map((tile, idx) => (
                    <MahjongTile
                      key={`${y.id}-${idx}`}
                      tile={tile}
                      size="xs"
                      className="!w-[23px] !h-[33px] sm:!w-[26px] sm:!h-[37px]"
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SCORING CHART TAB */}
      {tab === 'chart' && (
        <div className="space-y-4 rounded-2xl border border-white/12 bg-[#091c15] p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold text-[#f7f3e8]">
                {chartDealer ? 'Dealer (Oya • 親) Payouts' : 'Non-Dealer (Ko • 子) Payouts'}
              </h3>
              <p className="text-xs text-emerald-200/60">
                Top value = Ron • Bottom value = Tsumo ({chartDealer ? 'each player pays' : 'non-dealer / dealer'})
              </p>
            </div>
            <div className="inline-flex rounded-xl border border-white/10 bg-[#0d271e] p-1">
              <button
                type="button"
                onClick={() => setChartDealer(false)}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                  !chartDealer ? 'bg-[#d4a84b] text-[#091c15]' : 'text-emerald-200/75'
                }`}
              >
                Non-Dealer (Ko)
              </button>
              <button
                type="button"
                onClick={() => setChartDealer(true)}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                  chartDealer ? 'bg-[#d4a84b] text-[#091c15]' : 'text-emerald-200/75'
                }`}
              >
                Dealer (Oya)
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-center text-xs">
              <thead>
                <tr className="border-b border-white/10 text-emerald-200/65">
                  <th className="py-2 px-2 text-left">Fu \ Han</th>
                  {[1, 2, 3, 4].map((h) => (
                    <th key={h} className="py-2 px-2 font-bold text-[#f3c969]">
                      {h} Han
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/8">
                {TABLE_FUS.map((fu) => (
                  <tr key={fu} className="hover:bg-white/[0.03]">
                    <td className="py-2.5 px-2 text-left font-mono font-bold text-emerald-200">
                      {fu} Fu
                    </td>
                    {[1, 2, 3, 4].map((han) => {
                      const impossible =
                        (fu === 20 && han === 1) || (fu === 25 && han === 1);
                      if (impossible) {
                        return (
                          <td key={han} className="py-2.5 px-2 text-white/25">
                            —
                          </td>
                        );
                      }
                      const ron = calculateScore({
                        han,
                        fu,
                        isDealer: chartDealer,
                        isTsumo: false,
                        honba: 0,
                        riichiSticks: 0,
                        rules,
                      });
                      const tsumo = calculateScore({
                        han,
                        fu,
                        isDealer: chartDealer,
                        isTsumo: true,
                        honba: 0,
                        riichiSticks: 0,
                        rules,
                      });
                      const isPinfuTsumoOnly = fu === 20;
                      const isChiitoiRonOnly = fu === 25 && han === 2;

                      return (
                        <td
                          key={han}
                          className={`py-2 px-2 ${ron.limitLabel === 'Mangan' ? 'bg-[#d4a84b]/10' : ''}`}
                        >
                          <div className="font-mono font-extrabold text-[#f7f3e8]">
                            {isPinfuTsumoOnly ? '—' : ron.ronBase.toLocaleString()}
                          </div>
                          <div className="font-mono text-[10px] text-emerald-300/80">
                            {isChiitoiRonOnly ? '—' : tsumo.paymentSummary}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Limit Hands Summary */}
          <div className="grid grid-cols-2 gap-2 pt-2 sm:grid-cols-5">
            {[
              { label: 'Mangan (5h)', han: 5, yak: 0 },
              { label: 'Haneman (6–7h)', han: 6, yak: 0 },
              { label: 'Baiman (8–10h)', han: 8, yak: 0 },
              { label: 'Sanbaiman (11–12h)', han: 11, yak: 0 },
              { label: 'Yakuman (13+h)', han: 13, yak: 1 },
            ].map((lim) => {
              const ron = calculateScore({
                han: lim.han,
                fu: 30,
                yakumanCount: lim.yak,
                isDealer: chartDealer,
                isTsumo: false,
                honba: 0,
                riichiSticks: 0,
                rules,
              });
              const tsumo = calculateScore({
                han: lim.han,
                fu: 30,
                yakumanCount: lim.yak,
                isDealer: chartDealer,
                isTsumo: true,
                honba: 0,
                riichiSticks: 0,
                rules,
              });
              return (
                <div
                  key={lim.label}
                  className="rounded-xl border border-[#d4a84b]/30 bg-[#0d271e] p-3 text-center"
                >
                  <div className="text-[10px] font-bold uppercase text-[#f3c969]">{lim.label}</div>
                  <div className="mt-1 font-mono text-base font-black text-white">
                    {ron.ronBase.toLocaleString()}
                  </div>
                  <div className="font-mono text-[11px] text-emerald-300">
                    {tsumo.paymentSummary}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
