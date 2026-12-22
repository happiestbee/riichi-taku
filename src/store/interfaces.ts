import type { GameState } from '../engine/gameState';
import type { TileId } from '../engine/tiles';

/**
 * Phase 2 Seam: TileInputSource
 * Abstracts where personal-hand tile draws & discards originate.
 * Phase 1 uses 'manual'; Phase 2 plugs in 'camera-local' (in-browser CV / ONNX / local set calibration)
 * without changing any Personal Hand Tracker or scoring engine logic.
 */
export type TileInputMode = 'manual' | 'camera-local';

export interface TileInputEvent {
  action: 'draw' | 'discard' | 'scan_hand';
  tiles: TileId[];
  confidence?: number;
  timestamp: number;
}

export interface TileInputSource {
  readonly mode: TileInputMode;
  isSupported(): boolean;
  start?(onEvent: (event: TileInputEvent) => void): Promise<void>;
  stop?(): void;
}

/**
 * Phase 2 Seam: SyncTransport
 * Abstracts table state synchronization across multiple phones at the same mahjong table.
 * Phase 1 uses local-only storage; Phase 2 plugs in WebRTC / Room Code sync while keeping
 * each player's personal hand strictly local & private.
 */
export type SyncMode = 'local' | 'room';

export interface SyncTransport {
  readonly mode: SyncMode;
  readonly roomCode?: string;
  publishState(state: GameState): void;
  subscribe(onRemoteState: (state: GameState) => void): () => void;
}
