# Riichi Taku • 立直卓

A physical-tile **Riichi Mahjong** companion web app & offline-ready PWA for tracking scores, winds, dealership, Honba & Riichi sticks, Yaku/Fu hand evaluation, personal draw/discard hand tracking, **100% local camera tile scanning**, and **multi-phone live room sync**.

## Features

### Phase 1 — Tabletop Companion & Hand Engine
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
  - Searchable catalog of 42 Riichi Yaku & Yakuman with rendered SVG example hands and live Dealer/Non-Dealer payout tables.

### Phase 2 — Local Camera Scanner & Multi-Phone Room Sync
- **100% Local Camera Tile Scanner (`src/vision/`)**
  - **Live Draw ↔ Discard Auto-Scanner**: Front/rear camera overlay inside **My Hand** with a 3:4 tile framing reticle, live glare/brightness meter, **multi-frame stability voting** (prevents flicker & accidental double-draws), and automatic **Red 5 (Aka Dora)** color detection. In Discard mode, constrains candidate tiles strictly to your closed hand.
  - **On-Device Tile-Set Calibration (IndexedDB)**: Calibrate your exact physical tile set once offline (or load the instant 37-tile Starter Reference Pack) and **Export / Import** the `.json` calibration pack so all 4 players at your table can share one calibration.
  - **Optional ONNX Runtime Web YOLO Slot**: Lazy-loaded local WASM inference slot for dropping in any YOLOv8/YOLOv11 Riichi Mahjong `.onnx` model to snap full 14-tile racks offline.
- **Multi-Phone Table Room Sync (`src/sync/`)**
  - **4-Character Room Code & Scannable QR Join**: Peer-to-peer WebRTC sync (`peerjs`) plus same-device `BroadcastChannel` bridge. All 4 phones stay in sync on scores, winds, dealership, Riichi sticks, Honba, Dora, and round history, while every player's **My Hand** stays strictly private on their own device.

## Development

```bash
npm install
npm run dev       # Start local dev server (add --host to open on phones on same Wi-Fi)
npm test          # Run Vitest test suite (39 tests across engine, vision, and sync)
npm run build     # Type-check & build production PWA bundle
```
