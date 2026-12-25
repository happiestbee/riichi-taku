import type { GameState } from '../engine/gameState';

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // Excludes ambiguous 0/O, 1/I
const PEER_PREFIX = 'riichi-taku-room-v1-';

/** Safe single-frame character budget well below WebRTC 16KB DataChannel SCTP limits */
export const MAX_WIRE_FRAME_CHARS = 12000;

export type RoomRole = 'none' | 'host' | 'guest';
export type RoomConnectionStatus = 'idle' | 'connecting' | 'hosting' | 'connected' | 'error';

export interface RoomPeerInfo {
  peerId: string;
  label: string;
  seatIndex: number | null; // 0..3 or null if spectator
  role: 'host' | 'guest';
  joinedAt: number;
  lastSeen?: number;
  hasCustomNickname?: boolean;
}

export type SyncMessage =
  | {
      type: 'hello';
      peerId: string;
      label: string;
      seatIndex: number | null;
      hasCustomNickname?: boolean;
    }
  | {
      type: 'seat_claim';
      peerId: string;
      label: string;
      seatIndex: number | null;
      hasCustomNickname?: boolean;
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
      proposalId?: string;
      state: GameState;
    }
  | {
      type: 'peer_list';
      peers: RoomPeerInfo[];
    }
  | {
      type: 'leave';
      peerId: string;
    };

interface ChunkEnvelope {
  __rtChunk: string;
  i: number;
  n: number;
  d: string;
}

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

/**
 * Generates a PeerJS-compliant alphanumeric-hyphen guest ID.
 * PeerJS validates peer IDs with `/^[A-Za-z0-9]+(?:[ _-][A-Za-z0-9]+)*$/`.
 */
export function createGuestPeerId(roomCode: string): string {
  const norm = normalizeRoomCode(roomCode) || 'ROOM';
  const rand = `${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-4)}`
    .replace(/[^a-z0-9]/gi, '')
    .slice(0, 10) || 'guest1';
  return `rt-g-${norm}-${rand}`;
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
    case 'leave':
      return typeof msg.peerId === 'string';
    default:
      return false;
  }
}

function isChunkEnvelope(data: unknown): data is ChunkEnvelope {
  if (!data || typeof data !== 'object') return false;
  const obj = data as Record<string, unknown>;
  return (
    typeof obj.__rtChunk === 'string' &&
    typeof obj.i === 'number' &&
    typeof obj.n === 'number' &&
    typeof obj.d === 'string' &&
    obj.n > 0 &&
    obj.i >= 0 &&
    obj.i < obj.n
  );
}

/**
 * Serializes a SyncMessage into one or more plain UTF-8 JSON strings safe for
 * cross-browser WebRTC DataChannels (avoids BinaryPack Safari bugs and 16KB JSON limits).
 */
export function encodeSyncFrames(
  msg: SyncMessage,
  maxFrameChars = MAX_WIRE_FRAME_CHARS
): string[] {
  const raw = JSON.stringify(msg);
  if (raw.length <= maxFrameChars) {
    return [raw];
  }

  const chunkId = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const total = Math.ceil(raw.length / maxFrameChars);
  const frames: string[] = [];
  for (let i = 0; i < total; i++) {
    const slice = raw.slice(i * maxFrameChars, (i + 1) * maxFrameChars);
    const env: ChunkEnvelope = { __rtChunk: chunkId, i, n: total, d: slice };
    frames.push(JSON.stringify(env));
  }
  return frames;
}

/**
 * Stateful per-connection decoder that accepts either plain SyncMessage objects,
 * JSON strings, or chunked JSON envelopes and yields validated SyncMessages.
 */
export class SyncFrameDecoder {
  private pending = new Map<string, { parts: (string | undefined)[]; received: number; total: number; createdAt: number }>();

  decode(raw: unknown): SyncMessage | null {
    // Prune stale incomplete chunk buffers (>30s old)
    const now = Date.now();
    if (this.pending.size > 0) {
      for (const [id, entry] of this.pending.entries()) {
        if (now - entry.createdAt > 30_000) {
          this.pending.delete(id);
        }
      }
    }

    let parsed: unknown = raw;
    if (typeof raw === 'string') {
      try {
        parsed = JSON.parse(raw);
      } catch {
        return null;
      }
    } else if (raw instanceof ArrayBuffer) {
      try {
        parsed = JSON.parse(new TextDecoder().decode(raw));
      } catch {
        return null;
      }
    } else if (ArrayBuffer.isView(raw)) {
      try {
        parsed = JSON.parse(new TextDecoder().decode(raw));
      } catch {
        return null;
      }
    }

    if (isChunkEnvelope(parsed)) {
      let entry = this.pending.get(parsed.__rtChunk);
      if (!entry) {
        entry = {
          parts: new Array<string | undefined>(parsed.n),
          received: 0,
          total: parsed.n,
          createdAt: now,
        };
        this.pending.set(parsed.__rtChunk, entry);
      }
      if (entry.parts[parsed.i] === undefined) {
        entry.parts[parsed.i] = parsed.d;
        entry.received += 1;
      }
      if (entry.received < entry.total) {
        return null;
      }
      this.pending.delete(parsed.__rtChunk);
      try {
        const joined = entry.parts.join('');
        const full = JSON.parse(joined);
        return isValidSyncMessage(full) ? full : null;
      } catch {
        return null;
      }
    }

    return isValidSyncMessage(parsed) ? parsed : null;
  }

  clear(): void {
    this.pending.clear();
  }
}
