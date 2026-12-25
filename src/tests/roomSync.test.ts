import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMemoryRoomStore, createRoomRequestHandlers } from '../../api/_lib/roomStore';
import { createNewGame, previewWin, recordWin, renamePlayer, toggleRiichi } from '../engine/gameState';
import { RULE_PRESETS } from '../engine/rules';
import { KEEP_AWAKE_STORAGE_KEY, WakeLockManager, type WakeLockSentinelLike } from '../hooks/useWakeLock';
import {
  buildRoomJoinUrl,
  createGuestPeerId,
  encodeSyncFrames,
  generateRoomCode,
  isValidRoomCode,
  isValidSyncMessage,
  normalizeRoomCode,
  parseRoomCodeFromUrl,
  peerIdFromRoomCode,
  shouldAcceptStateUpdate,
  SyncFrameDecoder,
  type SyncMessage,
} from '../sync/roomProtocol';
import { buildPeerOptions, RoomSyncManager, type RoomSyncManagerOptions } from '../sync/roomTransport';

class FakeEventTarget {
  private listeners = new Map<string, Set<(...args: unknown[]) => void>>();

  on(event: string, fn: (...args: unknown[]) => void) {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(fn);
  }

  emit(event: string, ...args: unknown[]) {
    for (const fn of this.listeners.get(event) ?? []) {
      fn(...args);
    }
  }
}

class FakeDataConnection extends FakeEventTarget {
  static all: FakeDataConnection[] = [];
  peer: string;
  serialization: string;
  open = false;
  closed = false;
  sent: unknown[] = [];
  throwOnSend = false;
  remote: FakeDataConnection | null = null;

  constructor(peer: string, serialization = 'raw') {
    super();
    this.peer = peer;
    this.serialization = serialization;
    FakeDataConnection.all.push(this);
  }

  triggerOpen() {
    this.open = true;
    this.emit('open');
  }

  send(data: unknown) {
    if (this.throwOnSend) {
      throw new Error('DataChannel closed');
    }
    this.sent.push(data);
    if (this.remote && this.remote.open) {
      this.remote.emit('data', data);
    }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    const wasOpen = this.open;
    this.open = false;
    if (wasOpen) this.emit('close');
  }
}

class FakePeer extends FakeEventTarget {
  static instances: FakePeer[] = [];
  static registry = new Map<string, FakePeer>();
  static nextUnavailableIds = new Set<string>();

  id: string;
  options: unknown;
  disconnected = false;
  destroyed = false;
  reconnectCalls = 0;

  constructor(id: string, options?: unknown) {
    super();
    this.id = id;
    this.options = options;
    FakePeer.instances.push(this);

    queueMicrotask(() => {
      if (this.destroyed) return;
      if (FakePeer.nextUnavailableIds.has(id)) {
        FakePeer.nextUnavailableIds.delete(id);
        this.destroyed = true;
        this.emit('error', Object.assign(new Error(`ID "${id}" is taken`), { type: 'unavailable-id' }));
        this.emit('close');
        return;
      }
      FakePeer.registry.set(id, this);
      this.emit('open', id);
    });
  }

  connect(targetId: string, options?: { serialization?: string }) {
    const ser = options?.serialization ?? 'binary';
    const localConn = new FakeDataConnection(targetId, ser);
    queueMicrotask(() => {
      if (this.destroyed) return;
      const target = FakePeer.registry.get(targetId);
      if (!target || target.disconnected || target.destroyed) {
        this.emit(
          'error',
          Object.assign(new Error(`Could not connect to peer ${targetId}`), {
            type: 'peer-unavailable',
          })
        );
        return;
      }
      const remoteConn = new FakeDataConnection(this.id, ser);
      localConn.remote = remoteConn;
      remoteConn.remote = localConn;
      target.emit('connection', remoteConn);
      remoteConn.triggerOpen();
      localConn.triggerOpen();
    });
    return localConn;
  }

  reconnect() {
    this.reconnectCalls += 1;
    this.disconnected = false;
    FakePeer.registry.set(this.id, this);
    this.emit('open', this.id);
  }

  destroy() {
    this.destroyed = true;
    this.disconnected = true;
    if (FakePeer.registry.get(this.id) === this) {
      FakePeer.registry.delete(this.id);
    }
  }
}

vi.mock('peerjs', () => ({
  Peer: FakePeer,
}));

const activeManagers: RoomSyncManager[] = [];
function createManager(options?: RoomSyncManagerOptions): RoomSyncManager {
  const mgr = new RoomSyncManager(options);
  activeManagers.push(mgr);
  return mgr;
}

function createMemoryStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem(key: string) {
      return data.has(key) ? data.get(key)! : null;
    },
    setItem(key: string, value: string) {
      data.set(key, value);
    },
    removeItem(key: string) {
      data.delete(key);
    },
  };
}

function createMockCloudFetch() {
  const store = createMemoryRoomStore();
  const handlers = createRoomRequestHandlers(store);
  let requestCount = 0;
  let forceNetworkFailure = false;

  const fetchImpl: typeof fetch = async (input, init) => {
    requestCount += 1;
    if (forceNetworkFailure) {
      throw new Error('Offline network error');
    }
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const req = new Request(url, init);
    const outcome = req.method === 'POST' ? await handlers.handlePost(req) : await handlers.handleGet(req);
    return outcome.response;
  };

  return {
    store,
    handlers,
    fetchImpl,
    getRequestCount: () => requestCount,
    setNetworkFailure: (fail: boolean) => {
      forceNetworkFailure = fail;
    },
  };
}

const flushMicrotasks = async (turns = 10) => {
  for (let i = 0; i < turns; i++) {
    await Promise.resolve();
  }
};

afterEach(() => {
  while (activeManagers.length > 0) {
    activeManagers.pop()?.leaveRoom();
  }
  FakePeer.instances = [];
  FakePeer.registry.clear();
  FakePeer.nextUnavailableIds.clear();
  FakeDataConnection.all = [];
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('Multi-Phone Room Sync Protocol', () => {
  it('generates clean unambiguous 4-character room codes and PeerJS-valid guest IDs', () => {
    const peerJsIdRegex = /^[A-Za-z0-9]+(?:[ _-][A-Za-z0-9]+)*$/;
    for (let i = 0; i < 30; i++) {
      const code = generateRoomCode(4);
      expect(code).toHaveLength(4);
      expect(isValidRoomCode(code)).toBe(true);
      expect(code).not.toMatch(/[01OI]/);
      expect(peerIdFromRoomCode(code)).toMatch(peerJsIdRegex);
      expect(createGuestPeerId(code)).toMatch(peerJsIdRegex);
    }
    expect(createGuestPeerId('')).toMatch(peerJsIdRegex);
  });

  it('normalizes room codes and builds/parses QR join URLs cleanly', () => {
    expect(normalizeRoomCode(' k7-p2 ')).toBe('K7P2');
    expect(peerIdFromRoomCode('k7p2')).toBe('riichi-taku-room-v1-K7P2');

    const url = buildRoomJoinUrl('m4j9', 'https://taku.example.com/');
    expect(url).toBe('https://taku.example.com/?room=M4J9');
    expect(parseRoomCodeFromUrl(url)).toBe('M4J9');
    expect(parseRoomCodeFromUrl('https://taku.example.com/?room=ab')).toBeNull();
    expect(parseRoomCodeFromUrl('https://taku.example.com/')).toBeNull();
  });

  it('accepts strictly newer revisions from remote peers and rejects stale or echoed packets', () => {
    expect(shouldAcceptStateUpdate(5, 6, 'host_1', 'guest_2')).toBe(true);
    expect(shouldAcceptStateUpdate(5, 5, 'host_1', 'guest_2')).toBe(false);
    expect(shouldAcceptStateUpdate(5, 3, 'host_1', 'guest_2')).toBe(false);
    expect(shouldAcceptStateUpdate(5, 8, 'guest_2', 'guest_2')).toBe(false);
  });

  it('validates sync message payloads safely including leave messages', () => {
    const game = createNewGame(['A', 'B', 'C', 'D']);
    expect(
      isValidSyncMessage({
        type: 'state_sync',
        revision: 2,
        senderId: 'host',
        state: game,
        peers: [],
      })
    ).toBe(true);

    expect(
      isValidSyncMessage({
        type: 'hello',
        peerId: 'g1',
        label: 'Mika',
        seatIndex: 1,
      })
    ).toBe(true);

    expect(isValidSyncMessage({ type: 'leave', peerId: 'g1' })).toBe(true);
    expect(isValidSyncMessage({ type: 'unknown' })).toBe(false);
    expect(isValidSyncMessage(null)).toBe(false);
    expect(isValidSyncMessage({ type: 'state_sync', revision: 'bad' })).toBe(false);
  });

  it('encodes and decodes large multi-hand GameState payloads across multiple chunks safely', () => {
    // Use EMA rules (tobi: false) so 16 dealer wins all log without busting a player early
    let game = createNewGame(['Alice', 'Bob', 'Ken', 'Yuki'], RULE_PRESETS.ema);
    for (let i = 0; i < 16; i++) {
      game = recordWin(game, {
        isTsumo: false,
        loserIndex: (game.dealerIndex + 1) % 4,
        winners: [
          {
            winnerIndex: game.dealerIndex,
            han: 3,
            fu: 30,
            yakuNames: ['Riichi', 'Pinfu', 'Tanyao'],
          },
        ],
      });
    }
    expect(game.history).toHaveLength(16);

    const msg: SyncMessage = {
      type: 'state_sync',
      revision: 17,
      senderId: 'riichi-taku-room-v1-K7P2',
      state: game,
      peers: [
        { peerId: 'riichi-taku-room-v1-K7P2', label: 'Alice', seatIndex: 0, role: 'host', joinedAt: 1 },
      ],
    };

    // Force multi-chunk split with small frame cap
    const frames = encodeSyncFrames(msg, 2000);
    expect(frames.length).toBeGreaterThan(2);

    const decoder = new SyncFrameDecoder();
    // Deliver out-of-order to verify reassembly handles any order
    const shuffled = [...frames].reverse();
    let decoded: SyncMessage | null = null;
    for (const frame of shuffled) {
      decoded = decoder.decode(frame);
    }
    expect(decoded).not.toBeNull();
    expect(decoded?.type).toBe('state_sync');
    if (decoded?.type === 'state_sync') {
      expect(decoded.revision).toBe(17);
      expect(decoded.state.history).toHaveLength(16);
      expect(decoded.state.players[0].name).toBe('Alice');
    }
  });

  it('builds PeerJS options with live STUN servers and optional TURN/PeerServer env overrides', () => {
    const defaults = buildPeerOptions({});
    const iceServers = (defaults.config?.iceServers ?? []) as RTCIceServer[];
    const urls = iceServers.flatMap((s: RTCIceServer) => (Array.isArray(s.urls) ? s.urls : [s.urls]));
    expect(urls).toContain('stun:stun.l.google.com:19302');
    expect(urls).toContain('stun:stun.cloudflare.com:3478');
    expect(urls.some((u: string) => u.includes('turn.peerjs.com'))).toBe(false);
    expect(defaults.secure).toBe(true);

    const withTurn = buildPeerOptions({
      VITE_TURN_URL: 'turn:relay.example.com:443?transport=tcp,turns:relay.example.com:443',
      VITE_TURN_USERNAME: 'u1',
      VITE_TURN_CREDENTIAL: 'p1',
      VITE_PEER_HOST: 'sync.example.com',
      VITE_PEER_PORT: '9000',
      VITE_PEER_PATH: '/mahjong',
      VITE_PEER_SECURE: 'true',
    });
    expect(withTurn.host).toBe('sync.example.com');
    expect(withTurn.port).toBe(9000);
    expect(withTurn.path).toBe('/mahjong');
    expect(withTurn.secure).toBe(true);
    expect(withTurn.config?.iceServers?.[0]).toEqual({
      urls: ['turn:relay.example.com:443?transport=tcp', 'turns:relay.example.com:443'],
      username: 'u1',
      credential: 'p1',
    });
  });
});

describe('RoomSyncManager Host/Guest Connection Reliability', () => {
  it('connects host and guest over raw JSON framing, resolves authoritative seat names, and syncs state both ways', async () => {
    const host = createManager();
    const guest = createManager();
    const hostReceived: ReturnType<typeof createNewGame>[] = [];
    const guestReceived: ReturnType<typeof createNewGame>[] = [];
    host.subscribe((s) => hostReceived.push(s));
    guest.subscribe((s) => guestReceived.push(s));

    const initialGame = createNewGame(['Alice', 'Bob', 'Ken', 'Yuki']);
    const code = await host.hostRoom(initialGame, { preferredCode: 'K7P2', seatIndex: 0, label: 'Alice' });
    await flushMicrotasks();

    expect(code).toBe('K7P2');
    expect(host.getSnapshot().status).toBe('hosting');

    // Guest joins using stale local default label "South" for seat 1 -> Host resolves to "Bob"!
    await guest.joinRoom('K7P2', { seatIndex: 1, label: 'South' });
    await flushMicrotasks();

    const guestSnap = guest.getSnapshot();
    const hostSnap = host.getSnapshot();
    expect(guestSnap.status).toBe('connected');
    expect(guestReceived).toHaveLength(1);
    expect(guestReceived[0].players[1].name).toBe('Bob');

    const guestPeerOnHost = hostSnap.peers.find((p) => p.role === 'guest');
    expect(guestPeerOnHost?.label).toBe('Bob');
    expect(guestPeerOnHost?.seatIndex).toBe(1);

    // Guest declares Riichi -> Host accepts, bumps revision once (deduplicating BroadcastChannel + WebRTC), broadcasts back
    const afterRiichi = toggleRiichi(guestReceived[0], 1);
    guest.publishState(afterRiichi);
    await flushMicrotasks();

    expect(hostReceived).toHaveLength(1);
    expect(hostReceived[0].players[1].isRiichi).toBe(true);
    expect(host.getSnapshot().revision).toBe(3);
    expect(guest.getSnapshot().revision).toBe(3);

    // Clean leave updates host roster immediately
    guest.leaveRoom();
    await flushMicrotasks();
    expect(host.getSnapshot().peers).toHaveLength(1);
  });

  it('auto-regenerates a fresh room code when host hits unavailable-id collision', async () => {
    const host = createManager();
    const game = createNewGame(['Alice', 'Bob', 'Ken', 'Yuki']);

    // Force first 4 Math.random() calls to generate 'AAAA', then normal randomness afterward
    const originalMathRandom = Math.random;
    let calls = 0;
    vi.spyOn(Math, 'random').mockImplementation(() => {
      calls += 1;
      return calls <= 4 ? 0 : originalMathRandom();
    });
    FakePeer.nextUnavailableIds.add(peerIdFromRoomCode('AAAA'));

    await host.hostRoom(game, { seatIndex: 0, label: 'Alice' });
    await flushMicrotasks(20);

    const snap = host.getSnapshot();
    expect(snap.status).toBe('hosting');
    expect(snap.roomCode).not.toBe('AAAA');
    expect(snap.errorMessage).toBeNull();
  });

  it('transitions host to reconnecting on signaling disconnect and auto-reconnects', async () => {
    vi.useFakeTimers();
    const host = createManager();
    const game = createNewGame(['Alice', 'Bob', 'Ken', 'Yuki']);

    await host.hostRoom(game, { preferredCode: 'M4J9', seatIndex: 0, label: 'Alice' });
    await flushMicrotasks();
    expect(host.getSnapshot().status).toBe('hosting');

    const hostPeer = FakePeer.instances[FakePeer.instances.length - 1];
    hostPeer.disconnected = true;
    hostPeer.emit('disconnected');

    expect(host.getSnapshot().status).toBe('connecting');

    await vi.advanceTimersByTimeAsync(1100);
    await flushMicrotasks();

    expect(hostPeer.reconnectCalls).toBe(1);
    expect(host.getSnapshot().status).toBe('hosting');
  });

  it('automatically retries guest join on transient peer-unavailable until host comes online', async () => {
    vi.useFakeTimers();
    const host = createManager();
    const guest = createManager();
    const game = createNewGame(['Alice', 'Bob', 'Ken', 'Yuki']);

    // Guest joins BEFORE host finishes opening room 'R8N3'
    await guest.joinRoom('R8N3', { seatIndex: 2, label: 'West' });
    await flushMicrotasks();
    expect(guest.getSnapshot().status).toBe('connecting');

    // Host comes online shortly after
    await host.hostRoom(game, { preferredCode: 'R8N3', seatIndex: 0, label: 'Alice' });
    await flushMicrotasks();

    // Advance past guest's first retry delay (1600ms)
    await vi.advanceTimersByTimeAsync(2000);
    await flushMicrotasks(20);

    expect(guest.getSnapshot().status).toBe('connected');
    expect(host.getSnapshot().peers).toHaveLength(2);
  });

  it('keeps syncing healthy peers even if one guest DataConnection throws on send', async () => {
    const host = createManager();
    const guest1 = createManager();
    const guest2 = createManager();
    const guest2States: ReturnType<typeof createNewGame>[] = [];
    guest2.subscribe((s) => guest2States.push(s));

    const game = createNewGame(['Alice', 'Bob', 'Ken', 'Yuki']);
    await host.hostRoom(game, { preferredCode: 'P9W4', seatIndex: 0, label: 'Alice' });
    await flushMicrotasks();

    await guest1.joinRoom('P9W4', { seatIndex: 1, label: 'Bob' });
    await guest2.joinRoom('P9W4', { seatIndex: 2, label: 'Ken' });
    await flushMicrotasks();

    // Simulate guest1's server-side DataChannel throwing mid-broadcast
    const hostConnToGuest1 = FakeDataConnection.all.find(
      (c) => c.peer === guest1.getSnapshot().localPeerId
    );
    expect(hostConnToGuest1).toBeDefined();
    if (hostConnToGuest1) hostConnToGuest1.throwOnSend = true;

    const updated = toggleRiichi(game, 0);
    expect(() => host.publishState(updated)).not.toThrow();
    await flushMicrotasks();

    // Guest 2 still received the update cleanly!
    expect(guest2States[guest2States.length - 1].players[0].isRiichi).toBe(true);
  });

  it('safely handles empty winners array in previewWin without throwing', () => {
    const game = createNewGame(['A', 'B', 'C', 'D']);
    const preview = previewWin(game, { isTsumo: false, loserIndex: 0, winners: [] });
    expect(preview.deltas).toEqual([0, 0, 0, 0]);
    expect(preview.results).toEqual([]);
  });

  it('syncs custom player nicknames across host, guests, and seat switches cleanly', async () => {
    const host = createManager();
    const guest1 = createManager();
    const guest2 = createManager();
    const hostStates: ReturnType<typeof createNewGame>[] = [];
    const guest1States: ReturnType<typeof createNewGame>[] = [];
    const guest2States: ReturnType<typeof createNewGame>[] = [];
    host.subscribe((s) => hostStates.push(s));
    guest1.subscribe((s) => guest1States.push(s));
    guest2.subscribe((s) => guest2States.push(s));

    // Unit check renamePlayer helper
    const base = createNewGame(['East', 'South', 'West', 'North']);
    expect(renamePlayer(base, 0, '   ')).toBe(base);
    expect(renamePlayer(base, 0, '  Alex  ').players[0].name).toBe('Alex');

    // Host starts room on Seat 0 with custom nickname "Alex"
    await host.hostRoom(base, { preferredCode: 'N7K3', seatIndex: 0, nickname: 'Alex' });
    await flushMicrotasks();
    expect(host.getSnapshot().localNickname).toBe('Alex');
    expect(hostStates[hostStates.length - 1].players[0].name).toBe('Alex');

    // Guest 1 joins Seat 1 with custom nickname "Mika", Guest 2 joins Seat 2 with "Ken"
    await guest1.joinRoom('N7K3', { seatIndex: 1, nickname: 'Mika' });
    await guest2.joinRoom('N7K3', { seatIndex: 2, nickname: 'Ken' });
    await flushMicrotasks();

    // All devices see Alex (0), Mika (1), Ken (2) synced in table state & peer roster
    expect(hostStates[hostStates.length - 1].players[1].name).toBe('Mika');
    expect(hostStates[hostStates.length - 1].players[2].name).toBe('Ken');
    expect(guest1States[guest1States.length - 1].players[2].name).toBe('Ken');
    expect(guest2States[guest2States.length - 1].players[1].name).toBe('Mika');
    expect(host.getSnapshot().peers.find((p) => p.seatIndex === 1)?.label).toBe('Mika');

    // Guest 1 updates nickname mid-room -> propagates to Host & Guest 2
    guest1.updateNickname('Mika★');
    await flushMicrotasks();
    expect(hostStates[hostStates.length - 1].players[1].name).toBe('Mika★');
    expect(guest2States[guest2States.length - 1].players[1].name).toBe('Mika★');
    expect(host.getSnapshot().peers.find((p) => p.seatIndex === 1)?.label).toBe('Mika★');

    // Guest 1 switches from Seat 1 to Seat 3 -> Seat 3 becomes "Mika★" and Seat 1 resets to "South"
    guest1.claimSeat(3, 'North', 'Mika★');
    await flushMicrotasks();
    const latestHost = hostStates[hostStates.length - 1];
    expect(latestHost.players[3].name).toBe('Mika★');
    expect(latestHost.players[1].name).toBe('South');
    expect(guest2States[guest2States.length - 1].players[3].name).toBe('Mika★');
  });
});

describe('Cloud Room Sync API & Persistent Phone Sessions', () => {
  it('supports create, cross-network join, lightweight since-polling, guest writes while host is away, and host promotion on explicit leave', async () => {
    const cloud = createMockCloudFetch();
    const base = createNewGame(['East', 'South', 'West', 'North']);

    // Create room with host nickname
    const createRes = await cloud.fetchImpl('https://riichi-taku.test/api/room', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'create',
        preferredCode: 'C7M4',
        peerId: 'host-1',
        seatIndex: 0,
        nickname: 'Alex',
        state: base,
      }),
    });
    expect(createRes.status).toBe(200);
    const created = (await createRes.json()) as {
      ok: boolean;
      roomCode: string;
      revision: number;
      state: ReturnType<typeof createNewGame>;
      peers: { peerId: string; role: string; label: string }[];
    };
    expect(created.ok).toBe(true);
    expect(created.roomCode).toBe('C7M4');
    expect(created.revision).toBe(1);
    expect(created.state.players[0].name).toBe('Alex');

    // Polling with matching since revision returns notModified without resending full state
    const pollSameRes = await cloud.fetchImpl('https://riichi-taku.test/api/room?code=C7M4&since=1');
    const pollSame = (await pollSameRes.json()) as { notModified: boolean; state?: unknown; peers: unknown[] };
    expect(pollSame.notModified).toBe(true);
    expect(pollSame.state).toBeUndefined();
    expect(pollSame.peers).toHaveLength(1);

    // Guest joins on a different network (e.g. 5G) with nickname "Mika"
    const joinRes = await cloud.fetchImpl('https://riichi-taku.test/api/room', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'join',
        code: 'C7M4',
        peerId: 'guest-1',
        seatIndex: 1,
        nickname: 'Mika',
      }),
    });
    const joined = (await joinRes.json()) as {
      ok: boolean;
      revision: number;
      state: ReturnType<typeof createNewGame>;
      peers: { peerId: string; label: string }[];
    };
    expect(joined.ok).toBe(true);
    expect(joined.revision).toBe(2);
    expect(joined.state.players[1].name).toBe('Mika');
    expect(joined.peers).toHaveLength(2);

    // Guest updates game state directly even if host phone is closed
    const afterRiichi = toggleRiichi(joined.state, 1);
    const updateRes = await cloud.fetchImpl('https://riichi-taku.test/api/room', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'update_state',
        code: 'C7M4',
        peerId: 'guest-1',
        state: afterRiichi,
      }),
    });
    const updated = (await updateRes.json()) as { ok: boolean; revision: number };
    expect(updated.ok).toBe(true);
    expect(updated.revision).toBe(3);

    // Explicit host leave keeps room alive and promotes guest-1 to host
    const leaveRes = await cloud.fetchImpl('https://riichi-taku.test/api/room', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'leave', code: 'C7M4', peerId: 'host-1' }),
    });
    const left = (await leaveRes.json()) as { ok: boolean; peers: { peerId: string; role: string }[] };
    expect(left.ok).toBe(true);
    expect(left.peers).toHaveLength(1);
    expect(left.peers[0]).toMatchObject({ peerId: 'guest-1', role: 'host' });

    // Nonexistent room returns 404 JSON cleanly
    const missingRes = await cloud.fetchImpl('https://riichi-taku.test/api/room?code=ZZZZ');
    expect(missingRes.status).toBe(404);
  });

  it('keeps players in room after closing their phone and silently restores latest state on reopen', async () => {
    vi.useFakeTimers();
    const cloud = createMockCloudFetch();
    const hostStorage = createMemoryStorage();
    const guestStorage = createMemoryStorage();

    const host = createManager({
      enableCloud: true,
      cloudApiUrl: 'https://riichi-taku.test/api/room',
      fetchImpl: cloud.fetchImpl,
      storage: hostStorage,
    });
    const guest = createManager({
      enableCloud: true,
      cloudApiUrl: 'https://riichi-taku.test/api/room',
      fetchImpl: cloud.fetchImpl,
      storage: guestStorage,
    });

    const base = createNewGame(['East', 'South', 'West', 'North']);
    const code = await host.hostRoom(base, { preferredCode: 'W8P5', seatIndex: 0, nickname: 'Alex' });
    expect(code).toBe('W8P5');
    expect(host.getSnapshot().transportKind).toBe('cloud');
    expect(host.getSnapshot().status).toBe('hosting');

    await guest.joinRoom('W8P5', { seatIndex: 1, nickname: 'Mika' });
    expect(guest.getSnapshot().transportKind).toBe('cloud');
    expect(guest.getSnapshot().status).toBe('connected');

    const savedGuestPeerId = guest.getSavedSession()?.peerId;
    expect(savedGuestPeerId).toBeTruthy();

    // Simulate Guest closing Safari / locking phone completely (without tapping Leave Room)
    // and Host playing a round while Guest's phone is asleep!
    const hostUpdated = toggleRiichi(
      renamePlayer(renamePlayer(base, 0, 'Alex'), 1, 'Mika'),
      0
    );
    host.publishState(hostUpdated);
    await flushMicrotasks();

    // Guest reopens the site in a brand-new RoomSyncManager instance sharing the same localStorage
    const restoredGuest = createManager({
      enableCloud: true,
      cloudApiUrl: 'https://riichi-taku.test/api/room',
      fetchImpl: cloud.fetchImpl,
      storage: guestStorage,
    });
    const restoredStates: ReturnType<typeof createNewGame>[] = [];
    restoredGuest.subscribe((s) => restoredStates.push(s));

    const didRestore = await restoredGuest.restoreSession();
    expect(didRestore).toBe(true);
    expect(restoredGuest.getSnapshot().status).toBe('connected');
    expect(restoredGuest.getSnapshot().roomCode).toBe('W8P5');
    expect(restoredGuest.getSnapshot().localPeerId).toBe(savedGuestPeerId);
    expect(restoredGuest.getSnapshot().peers).toHaveLength(2); // Zero duplicate peers!
    expect(restoredStates[restoredStates.length - 1].players[0].isRiichi).toBe(true);

    // Restored guest makes a move -> host picks it up on next poll cycle cleanly
    const hostStates: ReturnType<typeof createNewGame>[] = [];
    host.subscribe((s) => hostStates.push(s));
    const afterGuestRiichi = toggleRiichi(restoredStates[restoredStates.length - 1], 1);
    restoredGuest.publishState(afterGuestRiichi);
    await flushMicrotasks();

    await vi.advanceTimersByTimeAsync(2000);
    await flushMicrotasks();
    expect(hostStates[hostStates.length - 1].players[1].isRiichi).toBe(true);

    // Explicit leave clears saved session cleanly
    restoredGuest.leaveRoom();
    expect(restoredGuest.getSavedSession()).toBeNull();
  });

  it('stays calm on transient 1–2 poll failures and recovers automatically without flashing error', async () => {
    vi.useFakeTimers();
    const cloud = createMockCloudFetch();
    const hostStorage = createMemoryStorage();
    const host = createManager({
      enableCloud: true,
      cloudApiUrl: 'https://riichi-taku.test/api/room',
      fetchImpl: cloud.fetchImpl,
      storage: hostStorage,
    });

    await host.hostRoom(createNewGame(['A', 'B', 'C', 'D']), { preferredCode: 'Q3V7', seatIndex: 0 });
    expect(host.getSnapshot().status).toBe('hosting');

    // Brief network blip (1 failed poll) -> status stays 'hosting' (no scary error!)
    cloud.setNetworkFailure(true);
    await vi.advanceTimersByTimeAsync(2000);
    await flushMicrotasks();
    expect(host.getSnapshot().status).toBe('hosting');
    expect(host.getSnapshot().errorMessage).toBeNull();

    // Sustained outage (3 total failed polls) -> gentle 'connecting' retry state, still no red error
    await vi.advanceTimersByTimeAsync(3600);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(3600);
    await flushMicrotasks();
    expect(host.getSnapshot().status).toBe('connecting');
    expect(host.getSnapshot().errorMessage).toBeNull();

    // Network returns -> automatically restores to 'hosting'
    cloud.setNetworkFailure(false);
    await vi.advanceTimersByTimeAsync(3600);
    await flushMicrotasks();
    expect(host.getSnapshot().status).toBe('hosting');
  });

  it('falls back gracefully to WebRTC when /api/room returns non-JSON HTML (local Vite dev)', async () => {
    const htmlFetch: typeof fetch = async () =>
      new Response('<!doctype html><html></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      });

    const host = createManager({
      enableCloud: true,
      cloudApiUrl: 'https://local.test/api/room',
      fetchImpl: htmlFetch,
      storage: createMemoryStorage(),
    });

    await host.hostRoom(createNewGame(['A', 'B', 'C', 'D']), { preferredCode: 'L4N8', seatIndex: 0 });
    await flushMicrotasks();

    expect(host.getSnapshot().transportKind).toBe('webrtc');
    expect(host.getSnapshot().status).toBe('hosting');
  });
});

describe('In-Game Mode Screen Wake Lock Manager', () => {
  function createFakeWakeEnv(options: { failFirstAcquire?: boolean; supported?: boolean } = {}) {
    const storage = createMemoryStorage();
    const docListeners = new Map<string, Set<() => void>>();
    const winListeners = new Map<string, Set<() => void>>();
    let visibilityState: DocumentVisibilityState = 'visible';
    let requestCalls = 0;
    let releaseCalls = 0;
    let currentReleaseCbs: (() => void)[] = [];

    const doc = {
      get visibilityState() {
        return visibilityState;
      },
      addEventListener(type: string, fn: () => void) {
        let set = docListeners.get(type);
        if (!set) {
          set = new Set();
          docListeners.set(type, set);
        }
        set.add(fn);
      },
      removeEventListener(type: string, fn: () => void) {
        docListeners.get(type)?.delete(fn);
      },
    };

    const win = {
      addEventListener(type: string, fn: () => void) {
        let set = winListeners.get(type);
        if (!set) {
          set = new Set();
          winListeners.set(type, set);
        }
        set.add(fn);
      },
      removeEventListener(type: string, fn: () => void) {
        winListeners.get(type)?.delete(fn);
      },
    };

    const nav =
      options.supported === false
        ? {}
        : {
            wakeLock: {
              async request(_type: 'screen'): Promise<WakeLockSentinelLike> {
                requestCalls += 1;
                if (options.failFirstAcquire && requestCalls === 1) {
                  throw new Error('NotAllowedError');
                }
                let released = false;
                const cbs: (() => void)[] = [];
                currentReleaseCbs = cbs;
                return {
                  get released() {
                    return released;
                  },
                  async release() {
                    if (released) return;
                    released = true;
                    releaseCalls += 1;
                    for (const cb of [...cbs]) cb();
                  },
                  addEventListener(_type: 'release', listener: () => void) {
                    cbs.push(listener);
                  },
                  removeEventListener(_type: 'release', listener: () => void) {
                    const idx = cbs.indexOf(listener);
                    if (idx >= 0) cbs.splice(idx, 1);
                  },
                };
              },
            },
          };

    return {
      storage,
      doc,
      win,
      nav,
      getRequestCalls: () => requestCalls,
      getReleaseCalls: () => releaseCalls,
      setVisibility(next: DocumentVisibilityState) {
        visibilityState = next;
        for (const fn of docListeners.get('visibilitychange') ?? []) fn();
      },
      simulateOsRelease() {
        for (const cb of [...currentReleaseCbs]) cb();
      },
      triggerPointerDown() {
        for (const fn of winListeners.get('pointerdown') ?? []) fn();
      },
    };
  }

  it('acquires, persists, auto-reacquires after phone lock/unlock, and cleanly releases', async () => {
    const env = createFakeWakeEnv();
    const mgr = new WakeLockManager({
      navigator: env.nav,
      document: env.doc as unknown as Document,
      window: env.win as unknown as Window,
      storage: env.storage,
    });

    expect(mgr.getState()).toMatchObject({ enabled: false, active: false, supported: true });

    mgr.toggle();
    await flushMicrotasks();
    expect(mgr.getState()).toMatchObject({ enabled: true, active: true });
    expect(env.storage.getItem(KEEP_AWAKE_STORAGE_KEY)).toBe('1');
    expect(env.getRequestCalls()).toBe(1);

    // Phone locks -> browser hides tab and releases sentinel
    env.setVisibility('hidden');
    env.simulateOsRelease();
    expect(mgr.getState()).toMatchObject({ enabled: true, active: false });

    // User unlocks phone -> visibility returns to 'visible' -> automatically re-acquires!
    env.setVisibility('visible');
    await flushMicrotasks();
    expect(env.getRequestCalls()).toBe(2);
    expect(mgr.getState()).toMatchObject({ enabled: true, active: true });

    // User turns off In-Game Mode -> releases cleanly and persists '0'
    mgr.toggle();
    await flushMicrotasks();
    expect(mgr.getState()).toMatchObject({ enabled: false, active: false });
    expect(env.storage.getItem(KEEP_AWAKE_STORAGE_KEY)).toBe('0');
    expect(env.getReleaseCalls()).toBe(1);
    mgr.destroy();
  });

  it('retries wake lock on first pointer gesture if cold-start restore was blocked by browser policy', async () => {
    const env = createFakeWakeEnv({ failFirstAcquire: true });
    env.storage.setItem(KEEP_AWAKE_STORAGE_KEY, '1');

    const mgr = new WakeLockManager({
      navigator: env.nav,
      document: env.doc as unknown as Document,
      window: env.win as unknown as Window,
      storage: env.storage,
    });
    await flushMicrotasks();
    expect(mgr.getState()).toMatchObject({ enabled: true, active: false, waitingForGesture: true });

    env.triggerPointerDown();
    await flushMicrotasks();
    expect(mgr.getState()).toMatchObject({ enabled: true, active: true, waitingForGesture: false });
    mgr.destroy();
  });

  it('reports unsupported cleanly when navigator.wakeLock is unavailable', () => {
    const env = createFakeWakeEnv({ supported: false });
    const mgr = new WakeLockManager({
      navigator: env.nav,
      document: env.doc as unknown as Document,
      window: env.win as unknown as Window,
      storage: env.storage,
    });
    expect(mgr.getState().supported).toBe(false);
    mgr.destroy();
  });
});
