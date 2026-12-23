import React, { useState } from 'react';
import { Dices, Play, Settings2, Wifi, X } from 'lucide-react';
import { RULE_PRESETS, UMA_PRESETS, type RuleSet } from '../../engine/rules';
import { WIND_KANJI, WIND_LABEL, WINDS } from '../../engine/tiles';

interface NewGameModalProps {
  initialNames?: [string, string, string, string];
  initialRules: RuleSet;
  canClose: boolean;
  onStart: (names: [string, string, string, string], rules: RuleSet) => void;
  onOpenJoinRoom?: () => void;
  onClose?: () => void;
}

export const NewGameModal: React.FC<NewGameModalProps> = ({
  initialNames = ['Player 1', 'Player 2', 'Player 3', 'Player 4'],
  initialRules,
  canClose,
  onStart,
  onOpenJoinRoom,
  onClose,
}) => {
  const [names, setNames] = useState<[string, string, string, string]>([...initialNames]);
  const [rules, setRules] = useState<RuleSet>({
    ...initialRules,
    uma: [...initialRules.uma] as [number, number, number, number],
  });
  const [showCustom, setShowCustom] = useState(false);

  const shuffleSeats = () => {
    const copy = [...names];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    setNames(copy as [string, string, string, string]);
  };

  const applyPreset = (presetKey: string) => {
    const preset = RULE_PRESETS[presetKey];
    if (!preset) return;
    setRules({ ...preset, uma: [...preset.uma] as [number, number, number, number] });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onStart(names, rules);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-5 backdrop-blur-md">
      <form
        onSubmit={handleSubmit}
        className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl border border-[#d4a84b]/40 bg-[#0d241c] shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 bg-[#091a14] px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#e7c167] to-[#b58328] font-jp text-xl font-black text-[#0a1d16]">
              卓
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-[#f7f3e8]">New Riichi Table</h2>
              <p className="text-xs text-emerald-200/65">Set seats, choose ruleset, and deal the tiles.</p>
            </div>
          </div>
          {canClose && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-emerald-200/70 hover:bg-white/10 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* Player Names & Seats */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#f3c969]">
                Starting Seats (Counter-Clockwise)
              </h3>
              <button
                type="button"
                onClick={shuffleSeats}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#d4a84b]/35 bg-[#d4a84b]/10 px-2.5 py-1 text-xs font-semibold text-[#f3c969] hover:bg-[#d4a84b]/20"
              >
                <Dices className="h-3.5 w-3.5" />
                Randomize Seats
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {WINDS.map((wind, idx) => (
                <div
                  key={wind}
                  className="flex items-center gap-2.5 rounded-xl border border-white/12 bg-[#081a14] p-2"
                >
                  <div
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg font-jp text-lg font-black ${
                      idx === 0
                        ? 'bg-[#d4a84b] text-[#091c15]'
                        : 'bg-white/10 text-[#f3e8c8]'
                    }`}
                  >
                    {WIND_KANJI[wind]}
                  </div>
                  <div className="flex-1">
                    <label className="block text-[10px] font-semibold uppercase tracking-wider text-emerald-200/55">
                      {WIND_LABEL[wind]} {idx === 0 ? '• Starting Dealer' : ''}
                    </label>
                    <input
                      type="text"
                      value={names[idx]}
                      onChange={(e) => {
                        const next = [...names] as [string, string, string, string];
                        next[idx] = e.target.value;
                        setNames(next);
                      }}
                      placeholder={`Player ${idx + 1}`}
                      maxLength={18}
                      className="w-full bg-transparent text-sm font-bold text-[#f7f3e8] outline-none placeholder:text-white/25"
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Rule Presets */}
          <section className="space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#f3c969]">
              Ruleset Preset
            </h3>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {Object.values(RULE_PRESETS).map((preset) => {
                const active = rules.id === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyPreset(preset.id)}
                    className={`rounded-xl border p-3 text-left transition-all ${
                      active
                        ? 'border-[#d4a84b] bg-[#d4a84b]/15 shadow-[0_0_16px_rgba(212,168,75,0.12)]'
                        : 'border-white/10 bg-[#091b15] hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold text-[#f7f3e8]">{preset.name}</span>
                      {active && (
                        <span className="rounded bg-[#d4a84b] px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-[#091c15]">
                          Selected
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-emerald-200/65">
                      {preset.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Custom Rules Accordion */}
          <section className="rounded-2xl border border-white/10 bg-[#081a14]">
            <button
              type="button"
              onClick={() => setShowCustom((v) => !v)}
              className="flex w-full items-center justify-between px-4 py-3 text-xs font-bold text-[#e6c473]"
            >
              <span className="inline-flex items-center gap-2">
                <Settings2 className="h-4 w-4" />
                Customize Rules (Points, Uma, Aka Dora, Kiriage, Tobi)
              </span>
              <span>{showCustom ? 'Hide' : 'Show'}</span>
            </button>

            {showCustom && (
              <div className="space-y-4 border-t border-white/10 p-4 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-emerald-200/65">Game Length</label>
                    <select
                      value={rules.gameLength}
                      onChange={(e) =>
                        setRules((r) => ({ ...r, id: 'custom', name: 'Custom Rules', gameLength: e.target.value as 'hanchan' | 'tonpuusen' }))
                      }
                      className="w-full rounded-lg border border-white/15 bg-[#0f2920] px-2.5 py-2 text-sm text-white"
                    >
                      <option value="hanchan">Hanchan (East + South)</option>
                      <option value="tonpuusen">Tonpuusen (East Only)</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-emerald-200/65">Uma</label>
                    <select
                      value={rules.uma.join(',')}
                      onChange={(e) => {
                        const vals = e.target.value.split(',').map(Number) as [number, number, number, number];
                        setRules((r) => ({ ...r, id: 'custom', name: 'Custom Rules', uma: vals }));
                      }}
                      className="w-full rounded-lg border border-white/15 bg-[#0f2920] px-2.5 py-2 text-sm text-white"
                    >
                      {UMA_PRESETS.map((u) => (
                        <option key={u.label} value={u.values.join(',')}>
                          {u.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-emerald-200/65">Starting Points</label>
                    <select
                      value={rules.startingPoints}
                      onChange={(e) =>
                        setRules((r) => ({ ...r, id: 'custom', name: 'Custom Rules', startingPoints: Number(e.target.value) }))
                      }
                      className="w-full rounded-lg border border-white/15 bg-[#0f2920] px-2.5 py-2 text-sm text-white"
                    >
                      {[20000, 25000, 30000, 35000].map((pts) => (
                        <option key={pts} value={pts}>
                          {pts.toLocaleString()}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-emerald-200/65">Return Target (Oka)</label>
                    <select
                      value={rules.returnPoints}
                      onChange={(e) =>
                        setRules((r) => ({ ...r, id: 'custom', name: 'Custom Rules', returnPoints: Number(e.target.value) }))
                      }
                      className="w-full rounded-lg border border-white/15 bg-[#0f2920] px-2.5 py-2 text-sm text-white"
                    >
                      {[25000, 30000, 35000].map((pts) => (
                        <option key={pts} value={pts}>
                          {pts.toLocaleString()}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Rule Toggles */}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {(
                    [
                      ['akaDora', 'Aka Dora (Red Fives)', '3 red fives count as +1 Dora each'],
                      ['kuitan', 'Open Tanyao (Kuitan)', 'Allow All Simples on open hands'],
                      ['kiriageMangan', 'Kiriage Mangan', 'Round 4h 30f & 3h 60f up to Mangan'],
                      ['doubleYakuman', 'Double / Stacked Yakuman', 'Allow 2x & combined Yakuman'],
                      ['kazoeYakuman', 'Kazoe Yakuman', '13+ Han scores as Yakuman'],
                      ['tobi', 'Tobi (Bust Rule)', 'End game if anyone drops below 0'],
                      ['agariYame', 'Agari-yame', 'Dealer ends All Last if in 1st place'],
                    ] as const
                  ).map(([key, label, desc]) => (
                    <label
                      key={key}
                      className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-white/10 bg-white/[0.03] p-2.5 hover:bg-white/[0.06]"
                    >
                      <input
                        type="checkbox"
                        checked={rules[key]}
                        onChange={(e) =>
                          setRules((r) => ({
                            ...r,
                            id: 'custom',
                            name: 'Custom Rules',
                            [key]: e.target.checked,
                          }))
                        }
                        className="mt-0.5 h-4 w-4 accent-[#d4a84b]"
                      />
                      <div>
                        <div className="font-semibold text-[#f5f1e6]">{label}</div>
                        <div className="text-[10px] text-emerald-200/55">{desc}</div>
                      </div>
                    </label>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-white/10 bg-[#091a14] px-5 py-3.5">
          {onOpenJoinRoom ? (
            <button
              type="button"
              onClick={onOpenJoinRoom}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/10 px-3.5 py-2.5 text-xs font-bold text-emerald-200 hover:bg-emerald-500/20"
            >
              <Wifi className="h-3.5 w-3.5" />
              Join Synced Room
            </button>
          ) : (
            <div />
          )}
          <div className="flex items-center gap-2">
            {canClose && onClose && (
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-white/15 px-4 py-2.5 text-sm font-semibold text-emerald-100/80 hover:bg-white/10"
              >
                Cancel
              </button>
            )}
            <button
              type="submit"
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-b from-[#e4bc5d] to-[#c49231] px-6 py-2.5 text-sm font-extrabold text-[#0a1d16] shadow-lg hover:brightness-110"
            >
              <Play className="h-4 w-4 fill-current" />
              Start Game
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
