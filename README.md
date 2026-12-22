# Riichi Taku • 立直卓

A physical-tile **Riichi Mahjong** companion web app & offline-ready PWA for tracking scores, winds, dealership, Honba & Riichi sticks, Yaku/Fu hand evaluation, and personal draw/discard hand tracking.

## Features (Phase 1 Base Helper)

- **Dual Table Views (1-Tap Switch)**
  - **Center-Table Compass View**: 4-way rotated (`0°`, `-90°`, `180°`, `+90°`) tabletop layout for placing a phone or tablet flat in the center of the mahjong table. Tap any player's score to compare live point differentials across all seats.
  - **Portrait Scorekeeper View**: Upright handheld scorekeeper with live rankings (`1st`–`4th`), deltas, dealer highlight, and 1-tap Riichi declarations.
- **Complete Riichi Rules Engine**
  - Presets for **Standard Hanchan**, **East-Only (Tonpuusen)**, **Mahjong Soul / Tenhou**, and **EMA Tournament**, plus full custom toggles (starting/return points, Uma/Oka, Aka Dora, Open Tanyao/Kuitan, Kiriage Mangan, Double/Stacked Yakuman, Kazoe Yakuman, Tobi bust, Agari-yame).
  - Automatic dealership rotation, counter-clockwise wind shifts, Honba & Riichi pot tracking, Exhaustive Draw (Ryuukyoku) splits, Abortive Draws, Chombo penalties, Double/Triple Ron, and multi-step Undo.
- **3-in-1 Win Scorer**
  - **14-Tile Hand Analyzer**: Build closed tiles + called melds (Chi/Pon/Kan) + winning tile + Dora/Aka/Ura Dora & situational flags for automatic Yaku detection and itemized Fu breakdown.
  - **Yaku Checklist + Guided Fu Helper**: Interactive checklist that disables closed-only yaku on open hands and computes open-hand Han adjustments.
  - **Quick Han / Fu Grid**: Fast 2-tap scoring for experienced players.
- **Personal Hand Tracker**
  - Track your own 13/14-tile physical hand, called melds, and discard river (`Kawa`).
  - Live **Shanten** count, **Winning Waits (Machi)** with remaining tile counts, **Furiten warnings**, top discard suggestions, full draw/discard turn log, and 1-tap export straight to the 14-Tile Win Analyzer.
- **Yaku Reference Guide & Han/Fu Payout Chart**
  - Searchable catalog of all 35+ Riichi Yaku & Yakuman with rendered SVG example hands and live Dealer/Non-Dealer payout tables.

## Architecture & Phase 2 Readiness

All Mahjong logic lives in pure, zero-UI TypeScript modules under `src/engine/`, and `src/store/interfaces.ts` defines clean extension seams for Phase 2:
- `TileInputSource` — plug-in seam for **100% local camera tile scanning** (in-browser CV / ONNX / local tile-set calibration).
- `SyncTransport` — plug-in seam for **multi-phone room sync** across 4 players' devices.

## Development

```bash
npm install
npm run dev       # Start local dev server
npm test          # Run Vitest engine test suite
npm run build     # Type-check & build production PWA bundle
```
