import type { GameState } from '../engine/gameState';

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // Excludes ambiguous 0/O, 1/I
const PEER_PREFIX = 'riichi-taku-room-v1-';

export type RoomRole = 'none' | 'host' | 'guest';
export type RoomConnectionStatus = 'idle' | 'connecting' | 'hosting' | 'connected' | 'error';

export interface RoomPeerInfo {
  peerId: string;
  label: string;
  seatIndex: number | null; // 0..3 or null if spectator
  role: 'host' | 'guest';
  joinedAt: number;
}

export type SyncMessage =
  | {
      type: 'hello';
      peerId: string;
      label: string;
      seatIndex: number | null;
    }
  | {
      type: 'seat_claim';
      peerId: string;
      label: string;
      seatIndex: number | null;
    }
  | {
      type: 'state_sync';
      revision: number;
      senderId: string;
      state: GameState;
      peers: RoomPeerInfo[];
    }
  | {
      type: 'state_propose';
      revision: number;
      senderId: string;
      state: GameState;
    }
  | {
      type: 'peer_list';
      peers: RoomPeerInfo[];
    };

export function generateRoomCode(length = 4): string {
  let code = '';
  for (let i = 0; i < length; i++) {
    const idx = Math.floor(Math.random() * ROOM_ALPHABET.length);
    code += ROOM_ALPHABET[idx];
  }
  return code;
}

export function normalizeRoomCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
}

export function isValidRoomCode(code: string): boolean {
  const norm = normalizeRoomCode(code);
  return norm.length >= 4 && norm.length <= 6;
}

export function peerIdFromRoomCode(roomCode: string): string {
  return `${PEER_PREFIX}${normalizeRoomCode(roomCode)}`;
}

export function buildRoomJoinUrl(roomCode: string, baseUrl?: string): string {
  const origin =
    baseUrl ??
    (typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : 'https://riichi-taku.local/');
  const url = new URL(origin);
  url.searchParams.set('room', normalizeRoomCode(roomCode));
  return url.toString();
}

export function parseRoomCodeFromUrl(href?: string): string | null {
  try {
    const target = href ?? (typeof window !== 'undefined' ? window.location.href : '');
    if (!target) return null;
    const url = new URL(target);
    const param = url.searchParams.get('room');
    if (!param) return null;
    const norm = normalizeRoomCode(param);
    return isValidRoomCode(norm) ? norm : null;
  } catch {
    return null;
  }
}

/**
 * Determines whether an incoming synced state should replace local state.
 * Monotonic revision numbers prevent stale out-of-order packets from overwriting newer moves.
 */
export function shouldAcceptStateUpdate(
  currentRevision: number,
  incomingRevision: number,
  incomingSenderId: string,
  localPeerId: string
): boolean {
  if (incomingSenderId === localPeerId) return false;
  return incomingRevision > currentRevision;
}

export function isValidSyncMessage(data: unknown): data is SyncMessage {
  if (!data || typeof data !== 'object') return false;
  const msg = data as Record<string, unknown>;
  if (typeof msg.type !== 'string') return false;
  switch (msg.type) {
    case 'hello':
    case 'seat_claim':
      return typeof msg.peerId === 'string' && typeof msg.label === 'string';
    case 'state_sync':
      return (
        typeof msg.revision === 'number' &&
        typeof msg.senderId === 'string' &&
        typeof msg.state === 'object' &&
        msg.state !== null &&
        Array.isArray(msg.peers)
      );
    case 'state_propose':
      return (
        typeof msg.revision === 'number' &&
        typeof msg.senderId === 'string' &&
        typeof msg.state === 'object' &&
        msg.state !== null
      );
    case 'peer_list':
      return Array.isArray(msg.peers);
    default:
      return false;
  }
}
