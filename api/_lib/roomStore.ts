import { get as blobGet, put as blobPut } from '@vercel/blob';
import { getCache } from '@vercel/functions';

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const DEFAULT_SEAT_NAMES = ['East', 'South', 'West', 'North'];
export const ROOM_TTL_SECONDS = 24 * 60 * 60; // 24 hours
export const ROOM_TTL_MS = ROOM_TTL_SECONDS * 1000;
const MAX_STATE_BYTES = 512 * 1024; // 512 KB sanity guard

export interface CloudPlayerState {
  id: number;
  name: string;
  score: number;
  isRiichi: boolean;
  [key: string]: unknown;
}

export interface CloudGameState {
  players: CloudPlayerState[];
  [key: string]: unknown;
}

export interface CloudPeerRecord {
  peerId: string;
  label: string;
  seatIndex: number | null;
  role: 'host' | 'guest';
  joinedAt: number;
  lastSeen: number;
  hasCustomNickname?: boolean;
}

export interface CloudRoomRecord {
  roomCode: string;
  revision: number;
  state: CloudGameState;
  peers: CloudPeerRecord[];
  createdAt: number;
  updatedAt: number;
}

export interface RoomPersistence {
  load(code: string): Promise<CloudRoomRecord | null>;
  save(record: CloudRoomRecord): Promise<void>;
}

const JSON_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store, no-cache, must-revalidate',
};

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: JSON_HEADERS,
  });
}

export function normalizeCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
}

export function isValidCode(code: string): boolean {
  return code.length >= 4 && code.length <= 6;
}

function generateCode(length = 4): string {
  let code = '';
  for (let i = 0; i < length; i++) {
    code += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
  }
  return code;
}

function sanitizePeerId(raw: unknown, prefix: string, code: string): string {
  if (typeof raw === 'string') {
    const cleaned = raw.trim().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
    if (cleaned.length >= 3) return cleaned;
  }
  const rand = `${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-4)}`;
  return `${prefix}-${code}-${rand}`;
}

function sanitizeSeatIndex(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw <= 3) {
    return raw;
  }
  return null;
}

function sanitizeNickname(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, 18);
}

function isValidGameState(raw: unknown): raw is CloudGameState {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.players) || obj.players.length !== 4) return false;
  for (const p of obj.players) {
    if (!p || typeof p !== 'object') return false;
    const player = p as Record<string, unknown>;
    if (typeof player.name !== 'string' || typeof player.score !== 'number') return false;
  }
  return true;
}

function renameSeatInState(state: CloudGameState, seatIndex: number, nextName: string): CloudGameState {
  const trimmed = nextName.trim().slice(0, 18);
  if (!trimmed || seatIndex < 0 || seatIndex >= state.players.length) return state;
  if (state.players[seatIndex].name === trimmed) return state;
  const players = state.players.map((p, idx) => (idx === seatIndex ? { ...p, name: trimmed } : p));
  return { ...state, players };
}

function applyPeerSeatNickname(
  state: CloudGameState,
  peers: CloudPeerRecord[],
  prevSeatIndex: number | null,
  nextSeatIndex: number | null,
  prevNicknameLabel: string | null,
  nickname: string,
  peerId: string
): CloudGameState {
  let nextState = state;
  if (
    prevSeatIndex !== null &&
    prevSeatIndex !== nextSeatIndex &&
    prevNicknameLabel &&
    nextState.players[prevSeatIndex]?.name === prevNicknameLabel
  ) {
    const otherInPrevSeat = peers.some(
      (p) => p.peerId !== peerId && p.seatIndex === prevSeatIndex
    );
    if (!otherInPrevSeat) {
      nextState = renameSeatInState(
        nextState,
        prevSeatIndex,
        DEFAULT_SEAT_NAMES[prevSeatIndex] ?? `Player ${prevSeatIndex + 1}`
      );
    }
  }
  if (nextSeatIndex !== null && nickname.trim()) {
    nextState = renameSeatInState(nextState, nextSeatIndex, nickname);
  }
  return nextState;
}

function syncPeerLabelsFromState(peers: CloudPeerRecord[], state: CloudGameState): CloudPeerRecord[] {
  return peers.map((peer) => {
    if (peer.seatIndex !== null && state.players[peer.seatIndex]?.name) {
      const seatName = state.players[peer.seatIndex].name;
      if (peer.label !== seatName) {
        return { ...peer, label: seatName };
      }
    }
    return peer;
  });
}

function resolveSeatLabel(state: CloudGameState, seatIndex: number | null, fallback: string): string {
  if (seatIndex !== null && state.players[seatIndex]?.name) {
    return state.players[seatIndex].name;
  }
  return fallback;
}

function isRoomRecord(raw: unknown): raw is CloudRoomRecord {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  return (
    typeof obj.roomCode === 'string' &&
    typeof obj.revision === 'number' &&
    Array.isArray(obj.peers) &&
    typeof obj.updatedAt === 'number' &&
    isValidGameState(obj.state)
  );
}

/**
 * In-memory persistence adapter for unit tests and local dev without Vercel storage credentials.
 */
export function createMemoryRoomStore(): RoomPersistence {
  const map = new Map<string, CloudRoomRecord>();
  return {
    async load(code: string): Promise<CloudRoomRecord | null> {
      const rec = map.get(code) ?? null;
      if (!rec) return null;
      if (Date.now() - rec.updatedAt > ROOM_TTL_MS) {
        map.delete(code);
        return null;
      }
      return JSON.parse(JSON.stringify(rec)) as CloudRoomRecord;
    },
    async save(record: CloudRoomRecord): Promise<void> {
      map.set(record.roomCode, JSON.parse(JSON.stringify(record)) as CloudRoomRecord);
    },
  };
}

const localFallbackStore = createMemoryRoomStore();

function hasBlobCredentials(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
}

function roomCacheKey(code: string): string {
  return `room:${code}`;
}

function roomBlobPath(code: string): string {
  return `rooms/${code}.json`;
}

/**
 * Two-tier Vercel persistence:
 * 1. Vercel Runtime Cache (regional low-latency KV shared across Fluid Compute instances)
 *    handles virtually all polling reads with zero Blob read ops.
 * 2. Private Vercel Blob durably persists room state across cold periods, cache evictions,
 *    and multi-hour breaks.
 */
export function createVercelRoomStore(): RoomPersistence {
  const tryCacheGet = async (code: string): Promise<CloudRoomRecord | null> => {
    try {
      const cache = getCache({ namespace: 'riichi-taku-rooms' });
      const cached = await cache.get(roomCacheKey(code));
      if (isRoomRecord(cached)) {
        if (Date.now() - cached.updatedAt <= ROOM_TTL_MS) {
          return cached;
        }
      }
    } catch {
      // Runtime Cache unavailable outside Vercel runtime — fall through safely
    }
    return null;
  };

  const tryCacheSet = async (record: CloudRoomRecord): Promise<boolean> => {
    try {
      const cache = getCache({ namespace: 'riichi-taku-rooms' });
      await cache.set(roomCacheKey(record.roomCode), record, {
        ttl: ROOM_TTL_SECONDS,
        name: 'room-state',
      });
      return true;
    } catch {
      return false;
    }
  };

  return {
    async load(code: string): Promise<CloudRoomRecord | null> {
      const cached = await tryCacheGet(code);
      if (cached) return cached;

      if (hasBlobCredentials()) {
        try {
          const result = await blobGet(roomBlobPath(code), {
            access: 'private',
            useCache: false,
          });
          if (result && result.statusCode === 200) {
            const text = await new Response(result.stream).text();
            const parsed: unknown = JSON.parse(text);
            if (isRoomRecord(parsed)) {
              if (Date.now() - parsed.updatedAt > ROOM_TTL_MS) {
                return null;
              }
              void tryCacheSet(parsed);
              return parsed;
            }
          }
          return null;
        } catch (err) {
          console.error('[roomStore] Blob read failed for room', code, err);
          return null;
        }
      }

      return localFallbackStore.load(code);
    },

    async save(record: CloudRoomRecord): Promise<void> {
      const cachePromise = tryCacheSet(record);

      if (hasBlobCredentials()) {
        const blobPromise = blobPut(roomBlobPath(record.roomCode), JSON.stringify(record), {
          access: 'private',
          addRandomSuffix: false,
          allowOverwrite: true,
          contentType: 'application/json',
        });
        await Promise.all([cachePromise, blobPromise]);
        return;
      }

      const cached = await cachePromise;
      if (!cached) {
        await localFallbackStore.save(record);
      }
    },
  };
}

export interface RoomActionOutcome {
  action: 'poll' | 'create' | 'join' | 'claim_seat' | 'update_state' | 'leave' | 'invalid';
  outcome: 'ok' | 'not_modified' | 'not_found' | 'bad_request' | 'error';
  response: Response;
}

export function createRoomRequestHandlers(store: RoomPersistence) {
  async function handleGet(request: Request): Promise<RoomActionOutcome> {
    try {
      const url = new URL(request.url);
      const code = normalizeCode(url.searchParams.get('code'));
      if (!isValidCode(code)) {
        return {
          action: 'poll',
          outcome: 'bad_request',
          response: jsonResponse({ ok: false, error: 'Invalid room code.' }, 400),
        };
      }

      const sinceParam = url.searchParams.get('since');
      const sinceRev = sinceParam !== null ? Number(sinceParam) : null;

      const room = await store.load(code);
      if (!room) {
        return {
          action: 'poll',
          outcome: 'not_found',
          response: jsonResponse(
            { ok: false, exists: false, error: `Room "${code}" not found or expired.` },
            404
          ),
        };
      }

      const peers = [...room.peers].sort((a, b) => a.joinedAt - b.joinedAt);
      const notModified =
        sinceRev !== null && Number.isFinite(sinceRev) && sinceRev > 0 && sinceRev === room.revision;

      if (notModified) {
        return {
          action: 'poll',
          outcome: 'not_modified',
          response: jsonResponse({
            ok: true,
            exists: true,
            notModified: true,
            roomCode: room.roomCode,
            revision: room.revision,
            peers,
            updatedAt: room.updatedAt,
          }),
        };
      }

      return {
        action: 'poll',
        outcome: 'ok',
        response: jsonResponse({
          ok: true,
          exists: true,
          notModified: false,
          roomCode: room.roomCode,
          revision: room.revision,
          state: room.state,
          peers,
          updatedAt: room.updatedAt,
        }),
      };
    } catch (err) {
      console.error('[api/room] GET error:', err);
      return {
        action: 'poll',
        outcome: 'error',
        response: jsonResponse({ ok: false, error: 'Failed to read room state.' }, 500),
      };
    }
  }

  async function handlePost(request: Request): Promise<RoomActionOutcome> {
    let body: Record<string, unknown>;
    try {
      const rawText = await request.text();
      if (rawText.length > MAX_STATE_BYTES) {
        return {
          action: 'invalid',
          outcome: 'bad_request',
          response: jsonResponse({ ok: false, error: 'Payload too large.' }, 413),
        };
      }
      const parsed: unknown = JSON.parse(rawText);
      if (!parsed || typeof parsed !== 'object') {
        return {
          action: 'invalid',
          outcome: 'bad_request',
          response: jsonResponse({ ok: false, error: 'Invalid JSON body.' }, 400),
        };
      }
      body = parsed as Record<string, unknown>;
    } catch {
      return {
        action: 'invalid',
        outcome: 'bad_request',
        response: jsonResponse({ ok: false, error: 'Malformed JSON body.' }, 400),
      };
    }

    const action = typeof body.action === 'string' ? body.action : '';
    const now = Date.now();

    try {
      if (action === 'create') {
        if (!isValidGameState(body.state)) {
          return {
            action: 'create',
            outcome: 'bad_request',
            response: jsonResponse({ ok: false, error: 'Invalid initial game state.' }, 400),
          };
        }

        const preferred = normalizeCode(body.preferredCode);
        let code = '';
        if (preferred && isValidCode(preferred)) {
          code = preferred;
        } else {
          for (let i = 0; i < 6; i++) {
            const candidate = generateCode(4);
            const existing = await store.load(candidate);
            if (!existing) {
              code = candidate;
              break;
            }
          }
          if (!code) code = generateCode(5);
        }

        const seatIndex = sanitizeSeatIndex(body.seatIndex);
        const nickname = sanitizeNickname(body.nickname);
        const rawLabel = sanitizeNickname(body.label);
        const peerId = sanitizePeerId(body.peerId, 'rt-h', code);

        let initialState: CloudGameState = body.state;
        if (nickname && seatIndex !== null) {
          initialState = renameSeatInState(initialState, seatIndex, nickname);
        }

        const label =
          nickname ||
          rawLabel ||
          resolveSeatLabel(initialState, seatIndex, 'Host');

        const hostPeer: CloudPeerRecord = {
          peerId,
          label,
          seatIndex,
          role: 'host',
          joinedAt: now,
          lastSeen: now,
          hasCustomNickname: Boolean(nickname),
        };

        const record: CloudRoomRecord = {
          roomCode: code,
          revision: 1,
          state: initialState,
          peers: [hostPeer],
          createdAt: now,
          updatedAt: now,
        };

        await store.save(record);

        return {
          action: 'create',
          outcome: 'ok',
          response: jsonResponse({
            ok: true,
            exists: true,
            roomCode: record.roomCode,
            peerId,
            revision: record.revision,
            state: record.state,
            peers: record.peers,
            updatedAt: record.updatedAt,
          }),
        };
      }

      if (action === 'join') {
        const code = normalizeCode(body.code);
        if (!isValidCode(code)) {
          return {
            action: 'join',
            outcome: 'bad_request',
            response: jsonResponse({ ok: false, error: 'Please enter a valid 4–6 character room code.' }, 400),
          };
        }

        const room = await store.load(code);
        if (!room) {
          return {
            action: 'join',
            outcome: 'not_found',
            response: jsonResponse(
              { ok: false, exists: false, error: `Room "${code}" not found. Double-check the code with your table.` },
              404
            ),
          };
        }

        const peerId = sanitizePeerId(body.peerId, 'rt-g', code);
        const seatIndex = sanitizeSeatIndex(body.seatIndex);
        const nickname = sanitizeNickname(body.nickname);
        const rawLabel = sanitizeNickname(body.label);
        const existingPeer = room.peers.find((p) => p.peerId === peerId);
        const hasCustomNickname = Boolean(nickname);

        let nextState = room.state;
        let nextRevision = room.revision;

        if (hasCustomNickname) {
          const updated = applyPeerSeatNickname(
            nextState,
            room.peers,
            existingPeer?.seatIndex ?? null,
            seatIndex,
            existingPeer?.hasCustomNickname ? existingPeer.label : null,
            nickname,
            peerId
          );
          if (updated !== nextState) {
            nextState = updated;
            nextRevision += 1;
          }
        }

        const resolvedLabel = hasCustomNickname
          ? nickname
          : resolveSeatLabel(nextState, seatIndex, rawLabel || existingPeer?.label || 'Guest');

        const nextPeer: CloudPeerRecord = {
          peerId,
          label: resolvedLabel,
          seatIndex,
          role: existingPeer?.role ?? (body.role === 'host' && room.peers.length === 0 ? 'host' : 'guest'),
          joinedAt: existingPeer?.joinedAt ?? now,
          lastSeen: now,
          hasCustomNickname,
        };

        const peersWithoutSelf = room.peers.filter((p) => p.peerId !== peerId);
        const nextPeers = syncPeerLabelsFromState([...peersWithoutSelf, nextPeer], nextState).sort(
          (a, b) => a.joinedAt - b.joinedAt
        );

        const nextRecord: CloudRoomRecord = {
          ...room,
          revision: nextRevision,
          state: nextState,
          peers: nextPeers,
          updatedAt: now,
        };

        await store.save(nextRecord);

        return {
          action: 'join',
          outcome: 'ok',
          response: jsonResponse({
            ok: true,
            exists: true,
            roomCode: nextRecord.roomCode,
            peerId,
            revision: nextRecord.revision,
            state: nextRecord.state,
            peers: nextRecord.peers,
            updatedAt: nextRecord.updatedAt,
          }),
        };
      }

      if (action === 'claim_seat') {
        const code = normalizeCode(body.code);
        if (!isValidCode(code)) {
          return {
            action: 'claim_seat',
            outcome: 'bad_request',
            response: jsonResponse({ ok: false, error: 'Invalid room code.' }, 400),
          };
        }

        const room = await store.load(code);
        if (!room) {
          return {
            action: 'claim_seat',
            outcome: 'not_found',
            response: jsonResponse({ ok: false, exists: false, error: `Room "${code}" not found.` }, 404),
          };
        }

        const peerId = sanitizePeerId(body.peerId, 'rt-g', code);
        const seatIndex = sanitizeSeatIndex(body.seatIndex);
        const nickname = sanitizeNickname(body.nickname);
        const rawLabel = sanitizeNickname(body.label);
        const existingPeer = room.peers.find((p) => p.peerId === peerId);
        const hasCustomNickname = Boolean(nickname);

        let nextState = room.state;
        let nextRevision = room.revision;

        if (hasCustomNickname) {
          const updated = applyPeerSeatNickname(
            nextState,
            room.peers,
            existingPeer?.seatIndex ?? null,
            seatIndex,
            existingPeer?.hasCustomNickname ? existingPeer.label : null,
            nickname,
            peerId
          );
          if (updated !== nextState) {
            nextState = updated;
            nextRevision += 1;
          }
        }

        const resolvedLabel = hasCustomNickname
          ? nickname
          : resolveSeatLabel(nextState, seatIndex, rawLabel || existingPeer?.label || 'Player');

        const updatedPeer: CloudPeerRecord = {
          peerId,
          label: resolvedLabel,
          seatIndex,
          role: existingPeer?.role ?? 'guest',
          joinedAt: existingPeer?.joinedAt ?? now,
          lastSeen: now,
          hasCustomNickname,
        };

        const nextPeers = syncPeerLabelsFromState(
          [...room.peers.filter((p) => p.peerId !== peerId), updatedPeer],
          nextState
        ).sort((a, b) => a.joinedAt - b.joinedAt);

        const nextRecord: CloudRoomRecord = {
          ...room,
          revision: nextRevision,
          state: nextState,
          peers: nextPeers,
          updatedAt: now,
        };

        await store.save(nextRecord);

        return {
          action: 'claim_seat',
          outcome: 'ok',
          response: jsonResponse({
            ok: true,
            exists: true,
            roomCode: nextRecord.roomCode,
            peerId,
            revision: nextRecord.revision,
            state: nextRecord.state,
            peers: nextRecord.peers,
            updatedAt: nextRecord.updatedAt,
          }),
        };
      }

      if (action === 'update_state') {
        const code = normalizeCode(body.code);
        if (!isValidCode(code) || !isValidGameState(body.state)) {
          return {
            action: 'update_state',
            outcome: 'bad_request',
            response: jsonResponse({ ok: false, error: 'Invalid room code or game state.' }, 400),
          };
        }

        const room = await store.load(code);
        if (!room) {
          return {
            action: 'update_state',
            outcome: 'not_found',
            response: jsonResponse({ ok: false, exists: false, error: `Room "${code}" not found.` }, 404),
          };
        }

        const peerId = typeof body.peerId === 'string' ? body.peerId : '';
        const nextPeers = syncPeerLabelsFromState(
          room.peers.map((p) => (p.peerId === peerId ? { ...p, lastSeen: now } : p)),
          body.state
        ).sort((a, b) => a.joinedAt - b.joinedAt);

        const nextRecord: CloudRoomRecord = {
          ...room,
          revision: room.revision + 1,
          state: body.state,
          peers: nextPeers,
          updatedAt: now,
        };

        await store.save(nextRecord);

        return {
          action: 'update_state',
          outcome: 'ok',
          response: jsonResponse({
            ok: true,
            exists: true,
            roomCode: nextRecord.roomCode,
            revision: nextRecord.revision,
            state: nextRecord.state,
            peers: nextRecord.peers,
            updatedAt: nextRecord.updatedAt,
          }),
        };
      }

      if (action === 'leave') {
        const code = normalizeCode(body.code);
        const peerId = typeof body.peerId === 'string' ? body.peerId : '';
        if (!isValidCode(code)) {
          return {
            action: 'leave',
            outcome: 'bad_request',
            response: jsonResponse({ ok: false, error: 'Invalid room code.' }, 400),
          };
        }

        const room = await store.load(code);
        if (!room) {
          return {
            action: 'leave',
            outcome: 'ok',
            response: jsonResponse({ ok: true, left: true, peers: [] }),
          };
        }

        const remaining = room.peers.filter((p) => p.peerId !== peerId);
        // If host explicitly leaves while others remain, promote the earliest remaining player
        // so the room stays seamlessly active with a designated host.
        if (remaining.length > 0 && !remaining.some((p) => p.role === 'host')) {
          remaining.sort((a, b) => a.joinedAt - b.joinedAt);
          remaining[0] = { ...remaining[0], role: 'host' };
        }

        const nextRecord: CloudRoomRecord = {
          ...room,
          peers: remaining,
          updatedAt: now,
        };

        await store.save(nextRecord);

        return {
          action: 'leave',
          outcome: 'ok',
          response: jsonResponse({
            ok: true,
            left: true,
            roomCode: nextRecord.roomCode,
            peers: nextRecord.peers,
          }),
        };
      }

      return {
        action: 'invalid',
        outcome: 'bad_request',
        response: jsonResponse({ ok: false, error: `Unknown action "${action}".` }, 400),
      };
    } catch (err) {
      console.error('[api/room] POST error:', action, err);
      const metricAction =
        action === 'create' ||
        action === 'join' ||
        action === 'claim_seat' ||
        action === 'update_state' ||
        action === 'leave'
          ? action
          : 'invalid';
      return {
        action: metricAction,
        outcome: 'error',
        response: jsonResponse({ ok: false, error: 'Room sync server error. Please retry.' }, 500),
      };
    }
  }

  return { handleGet, handlePost };
}
