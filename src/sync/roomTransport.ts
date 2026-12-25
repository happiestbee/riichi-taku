import type { DataConnection, Peer as PeerInstance, PeerOptions } from 'peerjs';
import { renamePlayer, type GameState } from '../engine/gameState';
import type { SyncMode, SyncTransport } from '../store/interfaces';
import {
  createGuestPeerId,
  encodeSyncFrames,
  generateRoomCode,
  isValidRoomCode,
  isValidSyncMessage,
  normalizeRoomCode,
  peerIdFromRoomCode,
  shouldAcceptStateUpdate,
  SyncFrameDecoder,
  type RoomConnectionStatus,
  type RoomPeerInfo,
  type RoomRole,
  type SyncMessage,
} from './roomProtocol';

export interface RoomStatusSnapshot {
  role: RoomRole;
  status: RoomConnectionStatus;
  roomCode: string | null;
  localPeerId: string;
  localLabel: string;
  localNickname: string;
  localSeatIndex: number | null;
  peers: RoomPeerInfo[];
  revision: number;
  errorMessage: string | null;
  transportDetail: string;
}

type StatusListener = (snapshot: RoomStatusSnapshot) => void;
type StateListener = (state: GameState) => void;

/**
 * Live public STUN servers replacing PeerJS's dead default TURN hosts
 * (`eu-0.turn.peerjs.com` / `us-0.turn.peerjs.com` no longer resolve in DNS).
 */
const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

const HOST_OPEN_TIMEOUT_MS = 12_000;
const GUEST_CONNECT_TIMEOUT_MS = 10_000;
const MAX_GUEST_ATTEMPTS = 3;
const MAX_HOST_CODE_COLLISIONS = 3;
const MAX_HOST_RECONNECT_ATTEMPTS = 5;
const ICE_DISCONNECT_GRACE_MS = 4_000;

interface ViteSyncEnv {
  VITE_ICE_SERVERS_JSON?: string;
  VITE_TURN_URL?: string;
  VITE_TURN_USERNAME?: string;
  VITE_TURN_CREDENTIAL?: string;
  VITE_PEER_HOST?: string;
  VITE_PEER_PORT?: string;
  VITE_PEER_PATH?: string;
  VITE_PEER_SECURE?: string;
}

function readSyncEnv(): ViteSyncEnv {
  try {
    return ((import.meta as unknown as { env?: ViteSyncEnv }).env ?? {}) as ViteSyncEnv;
  } catch {
    return {};
  }
}

/**
 * Builds PeerJS options with live STUN servers and optional env-configured
 * TURN relays or self-hosted PeerServer settings.
 */
export function buildPeerOptions(envOverride?: ViteSyncEnv): PeerOptions {
  const env = envOverride ?? readSyncEnv();
  const iceServers: RTCIceServer[] = [];

  if (env.VITE_ICE_SERVERS_JSON) {
    try {
      const parsed = JSON.parse(env.VITE_ICE_SERVERS_JSON) as unknown;
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && typeof item === 'object' && 'urls' in item) {
            iceServers.push(item as RTCIceServer);
          }
        }
      }
    } catch {
      // Ignore malformed env JSON and fall back to defaults
    }
  }

  if (env.VITE_TURN_URL) {
    const urls = env.VITE_TURN_URL.split(',')
      .map((u) => u.trim())
      .filter(Boolean);
    if (urls.length > 0) {
      iceServers.push({
        urls: urls.length === 1 ? urls[0] : urls,
        ...(env.VITE_TURN_USERNAME ? { username: env.VITE_TURN_USERNAME } : {}),
        ...(env.VITE_TURN_CREDENTIAL ? { credential: env.VITE_TURN_CREDENTIAL } : {}),
      });
    }
  }

  iceServers.push(...DEFAULT_ICE_SERVERS);

  const options: PeerOptions = {
    debug: 0,
    pingInterval: 5000,
    config: {
      iceServers,
      iceCandidatePoolSize: 4,
    },
  };

  if (env.VITE_PEER_HOST) {
    options.host = env.VITE_PEER_HOST;
    if (env.VITE_PEER_PORT) {
      const port = Number(env.VITE_PEER_PORT);
      if (Number.isFinite(port) && port > 0) options.port = port;
    }
    if (env.VITE_PEER_PATH) {
      options.path = env.VITE_PEER_PATH;
    }
    if (env.VITE_PEER_SECURE !== undefined) {
      options.secure = env.VITE_PEER_SECURE !== 'false';
    }
  } else {
    // Explicitly enforce TLS on PeerJS cloud server even when testing on HTTP LAN IPs
    options.secure = true;
  }

  return options;
}

let cachedPeerCtor: (typeof import('peerjs'))['Peer'] | null = null;

async function loadPeerConstructor(): Promise<(typeof import('peerjs'))['Peer']> {
  if (cachedPeerCtor) return cachedPeerCtor;
  const mod = await import('peerjs');
  cachedPeerCtor = mod.Peer;
  return cachedPeerCtor;
}

/**
 * Multi-Phone Table Room Sync Manager implementing `SyncTransport`.
 *
 * Uses PeerJS WebRTC DataChannels (plain UTF-8 JSON framing with automatic chunking
 * over `raw` channels for maximum iOS Safari / Android Chrome reliability) AND a
 * simultaneous same-origin BroadcastChannel bridge so multi-tab sessions sync instantly.
 */
export class RoomSyncManager implements SyncTransport {
  private peer: PeerInstance | null = null;
  private hostConnections = new Map<string, DataConnection>();
  private guestConnection: DataConnection | null = null;
  private broadcastChannel: BroadcastChannel | null = null;

  private role: RoomRole = 'none';
  private status: RoomConnectionStatus = 'idle';
  private currentRoomCode: string | null = null;
  private localPeerId = `local-${Math.random().toString(36).slice(2, 10)}`;
  private localLabel = 'Player';
  private localCustomNickname = '';
  private localSeatIndex: number | null = 0;
  private peers = new Map<string, RoomPeerInfo>();
  private revision = 0;
  private latestState: GameState | null = null;
  private errorMessage: string | null = null;
  private transportDetail = 'Local device only';

  private sessionSeq = 0;
  private hostSignalingOpen = false;
  private hostCodeFixed = false;
  private hostCodeCollisionRetries = 0;
  private hostReconnectAttempts = 0;
  private guestEverConnected = false;
  private viaBroadcastChannel = false;
  private seenProposals = new Set<string>();
  private seenProposalQueue: string[] = [];

  private connectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private iceGraceTimer: ReturnType<typeof setTimeout> | null = null;

  private stateListeners = new Set<StateListener>();
  private statusListeners = new Set<StatusListener>();
  private lifecycleBound = false;

  constructor() {
    this.bindBrowserLifecycle();
  }

  get mode(): SyncMode {
    return this.role === 'none' ? 'local' : 'room';
  }

  get roomCode(): string | undefined {
    return this.currentRoomCode ?? undefined;
  }

  getSnapshot(): RoomStatusSnapshot {
    return {
      role: this.role,
      status: this.status,
      roomCode: this.currentRoomCode,
      localPeerId: this.localPeerId,
      localLabel: this.localLabel,
      localNickname: this.localCustomNickname,
      localSeatIndex: this.localSeatIndex,
      peers: Array.from(this.peers.values()).sort((a, b) => a.joinedAt - b.joinedAt),
      revision: this.revision,
      errorMessage: this.errorMessage,
      transportDetail: this.transportDetail,
    };
  }

  subscribeStatus(listener: StatusListener): () => void {
    this.statusListeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  subscribe(onRemoteState: StateListener): () => void {
    this.stateListeners.add(onRemoteState);
    return () => {
      this.stateListeners.delete(onRemoteState);
    };
  }

  private bindBrowserLifecycle(): void {
    if (this.lifecycleBound || typeof window === 'undefined') return;
    this.lifecycleBound = true;

    const handleResume = () => {
      if (this.role === 'none' || !this.currentRoomCode) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

      if (this.role === 'host') {
        const needsReconnect =
          !this.hostSignalingOpen ||
          !this.peer ||
          this.peer.destroyed ||
          this.peer.disconnected ||
          this.status === 'error';
        if (needsReconnect) {
          this.hostReconnectAttempts = 0;
          this.recoverHostSignaling(this.sessionSeq);
        }
      } else if (this.role === 'guest') {
        const needsReconnect =
          !this.viaBroadcastChannel && (!this.guestConnection || !this.guestConnection.open);
        if (needsReconnect && this.status !== 'connecting') {
          this.retryConnection();
        }
      }
    };

    const handlePageHide = () => {
      if (this.role === 'none') return;
      this.sendToAllConnections({ type: 'leave', peerId: this.localPeerId });
      try {
        this.peer?.destroy();
      } catch {
        // ignore teardown errors
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleResume);
    }
    window.addEventListener('online', handleResume);
    window.addEventListener('pagehide', handlePageHide);
  }

  private emitStatus(): void {
    const snap = this.getSnapshot();
    for (const l of this.statusListeners) l(snap);
  }

  private emitRemoteState(state: GameState): void {
    this.latestState = state;
    for (const l of this.stateListeners) l(state);
  }

  private clearTimers(): void {
    if (this.connectTimer !== null) {
      clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.iceGraceTimer !== null) {
      clearTimeout(this.iceGraceTimer);
      this.iceGraceTimer = null;
    }
  }

  private destroyPeerOnly(): void {
    for (const conn of this.hostConnections.values()) {
      try {
        conn.close();
      } catch {
        // ignore
      }
    }
    this.hostConnections.clear();

    try {
      this.guestConnection?.close();
    } catch {
      // ignore
    }
    this.guestConnection = null;

    try {
      this.peer?.destroy();
    } catch {
      // ignore
    }
    this.peer = null;
    this.hostSignalingOpen = false;
  }

  private setupBroadcastChannel(roomCode: string): void {
    this.broadcastChannel?.close();
    this.broadcastChannel = null;
    if (typeof BroadcastChannel === 'undefined') return;
    const ch = new BroadcastChannel(`riichi-taku-room-${roomCode}`);
    ch.onmessage = (event) => {
      if (!isValidSyncMessage(event.data)) return;
      this.handleIncomingMessage(event.data, null);
    };
    this.broadcastChannel = ch;
  }

  private sendToConnection(conn: DataConnection, msg: SyncMessage): boolean {
    if (!conn.open) return false;
    try {
      const serialization = (conn as { serialization?: string }).serialization;
      if (serialization === 'raw' || serialization === 'none') {
        const frames = encodeSyncFrames(msg);
        for (const frame of frames) {
          conn.send(frame);
        }
      } else {
        conn.send(msg);
      }
      return true;
    } catch {
      return false;
    }
  }

  private sendToAllConnections(msg: SyncMessage): void {
    try {
      this.broadcastChannel?.postMessage(msg);
    } catch {
      // ignore BroadcastChannel errors on closed channels
    }
    if (this.role === 'host') {
      for (const [peerId, conn] of Array.from(this.hostConnections.entries())) {
        if (!conn.open) continue;
        const ok = this.sendToConnection(conn, msg);
        if (!ok) {
          // Prune broken connection safely without interrupting other peers
          if (this.hostConnections.get(peerId) === conn) {
            this.hostConnections.delete(peerId);
            this.peers.delete(peerId);
          }
        }
      }
    } else if (this.role === 'guest' && this.guestConnection?.open) {
      this.sendToConnection(this.guestConnection, msg);
    }
  }

  private resolveSeatLabel(seatIndex: number | null, fallback: string): string {
    if (seatIndex !== null && this.latestState?.players[seatIndex]?.name) {
      return this.latestState.players[seatIndex].name;
    }
    return fallback;
  }

  private syncPeerLabelsFromState(state: GameState): boolean {
    let changed = false;
    for (const [peerId, info] of this.peers.entries()) {
      if (info.seatIndex !== null && state.players[info.seatIndex]?.name) {
        const nextLabel = state.players[info.seatIndex].name;
        if (info.label !== nextLabel) {
          this.peers.set(peerId, { ...info, label: nextLabel });
          changed = true;
        }
      }
    }
    if (!this.localCustomNickname && this.localSeatIndex !== null && state.players[this.localSeatIndex]?.name) {
      this.localLabel = state.players[this.localSeatIndex].name;
    }
    return changed;
  }

  private applyPeerSeatNickname(
    state: GameState,
    prevSeatIndex: number | null,
    nextSeatIndex: number | null,
    prevLabel: string | null,
    nickname: string,
    peerId: string
  ): GameState {
    let nextState = state;
    const defaultSeatNames = ['East', 'South', 'West', 'North'];
    // If moving away from a seat that still carries this peer's old nickname and no other peer sits there,
    // restore the default wind label so the same nickname does not linger on two seats.
    if (
      prevSeatIndex !== null &&
      prevSeatIndex !== nextSeatIndex &&
      prevLabel &&
      nextState.players[prevSeatIndex]?.name === prevLabel
    ) {
      const otherInPrevSeat = Array.from(this.peers.values()).some(
        (p) => p.peerId !== peerId && p.seatIndex === prevSeatIndex
      );
      if (!otherInPrevSeat) {
        nextState = renamePlayer(
          nextState,
          prevSeatIndex,
          defaultSeatNames[prevSeatIndex] ?? `Player ${prevSeatIndex + 1}`
        );
      }
    }
    if (nextSeatIndex !== null && nickname.trim()) {
      nextState = renamePlayer(nextState, nextSeatIndex, nickname);
    }
    return nextState;
  }

  async hostRoom(
    initialState: GameState,
    options: { preferredCode?: string; seatIndex?: number | null; label?: string; nickname?: string } = {}
  ): Promise<string> {
    this.leaveRoom();
    const token = ++this.sessionSeq;

    const code = options.preferredCode
      ? normalizeRoomCode(options.preferredCode)
      : generateRoomCode(4);
    const hostPeerId = peerIdFromRoomCode(code);
    const trimmedNickname = (options.nickname ?? '').trim().slice(0, 18);
    const seatIndex = options.seatIndex ?? 0;

    let startingState = initialState;
    if (trimmedNickname && seatIndex !== null) {
      startingState = renamePlayer(startingState, seatIndex, trimmedNickname);
    }

    this.role = 'host';
    this.status = 'connecting';
    this.currentRoomCode = code;
    this.localPeerId = hostPeerId;
    this.localSeatIndex = seatIndex;
    this.localCustomNickname = trimmedNickname;
    this.localLabel =
      trimmedNickname ||
      options.label ||
      (this.localSeatIndex !== null ? startingState.players[this.localSeatIndex]?.name : 'Host') ||
      'Host';
    this.revision = 1;
    this.latestState = startingState;
    this.errorMessage = null;
    this.hostCodeFixed = Boolean(options.preferredCode);
    this.hostCodeCollisionRetries = 0;
    this.hostReconnectAttempts = 0;
    this.hostSignalingOpen = false;
    this.seenProposals.clear();
    this.seenProposalQueue = [];

    this.peers.clear();
    this.peers.set(hostPeerId, {
      peerId: hostPeerId,
      label: this.localLabel,
      seatIndex: this.localSeatIndex,
      role: 'host',
      joinedAt: Date.now(),
      hasCustomNickname: Boolean(trimmedNickname),
    });
    this.transportDetail = 'Registering room with sync server...';
    if (startingState !== initialState) {
      this.emitRemoteState(startingState);
    }
    this.emitStatus();

    // Always enable same-device BroadcastChannel immediately
    this.setupBroadcastChannel(code);

    await this.initHostPeer(token);
    return this.currentRoomCode ?? code;
  }

  private async initHostPeer(token: number): Promise<void> {
    if (token !== this.sessionSeq || this.role !== 'host' || !this.currentRoomCode) return;

    this.clearTimers();
    const code = this.currentRoomCode;
    const hostPeerId = peerIdFromRoomCode(code);

    try {
      const Peer = await loadPeerConstructor();
      if (token !== this.sessionSeq || this.role !== 'host') return;

      // Clean up any prior Peer instance before opening a fresh one
      try {
        this.peer?.destroy();
      } catch {
        // ignore
      }

      const peer = new Peer(hostPeerId, buildPeerOptions());
      this.peer = peer;

      this.connectTimer = setTimeout(() => {
        if (token !== this.sessionSeq || this.peer !== peer || this.hostSignalingOpen) return;
        this.status = 'error';
        this.transportDetail = 'Sync server unreachable (same-device tabs still sync)';
        this.errorMessage =
          'Timed out connecting to the sync server. Check internet access and tap Reconnect.';
        this.emitStatus();
      }, HOST_OPEN_TIMEOUT_MS);

      peer.on('open', () => {
        if (token !== this.sessionSeq || this.peer !== peer) return;
        this.clearTimers();
        this.hostSignalingOpen = true;
        this.hostReconnectAttempts = 0;
        this.status = 'hosting';
        this.errorMessage = null;
        this.transportDetail = 'Room live • Ready for phones to connect';
        this.emitStatus();
      });

      peer.on('connection', (conn) => {
        if (token !== this.sessionSeq || this.peer !== peer) {
          try {
            conn.close();
          } catch {
            // ignore
          }
          return;
        }
        this.attachHostConnection(conn, token);
      });

      peer.on('disconnected', () => {
        if (token !== this.sessionSeq || this.peer !== peer) return;
        this.hostSignalingOpen = false;
        this.status = 'connecting';
        this.transportDetail = 'Sync server paused (phone slept or switched apps) — reconnecting...';
        this.emitStatus();
        this.scheduleHostReconnect(token);
      });

      peer.on('close', () => {
        if (token !== this.sessionSeq || this.peer !== peer) return;
        this.hostSignalingOpen = false;
        if (this.reconnectTimer !== null) return;
        if (this.role === 'host') {
          this.status = 'error';
          this.transportDetail = 'Sync server connection closed';
          this.errorMessage = 'Room registration closed. Tap Reconnect to allow phones to join.';
          this.emitStatus();
        }
      });

      peer.on('error', (err) => {
        if (token !== this.sessionSeq || this.peer !== peer) return;
        const errType = (err as { type?: string }).type ?? '';

        if (errType === 'unavailable-id') {
          // If auto-generating a code on initial host startup, pick a new code transparently
          if (!this.hostSignalingOpen && !this.hostCodeFixed && this.hostCodeCollisionRetries < MAX_HOST_CODE_COLLISIONS) {
            this.hostCodeCollisionRetries += 1;
            const freshCode = generateRoomCode(4);
            const freshHostId = peerIdFromRoomCode(freshCode);
            const selfPeer = this.peers.get(this.localPeerId);
            this.peers.delete(this.localPeerId);
            this.currentRoomCode = freshCode;
            this.localPeerId = freshHostId;
            this.peers.set(freshHostId, {
              peerId: freshHostId,
              label: selfPeer?.label ?? this.localLabel,
              seatIndex: selfPeer?.seatIndex ?? this.localSeatIndex,
              role: 'host',
              joinedAt: selfPeer?.joinedAt ?? Date.now(),
              hasCustomNickname: selfPeer?.hasCustomNickname ?? Boolean(this.localCustomNickname),
            });
            this.setupBroadcastChannel(freshCode);
            this.peer = null;
            try {
              peer.destroy();
            } catch {
              // ignore
            }
            this.transportDetail = 'Room code in use — generating a fresh code...';
            this.emitStatus();
            void this.initHostPeer(token);
            return;
          }

          // Reconnecting right after a quick drop: old ID may take a few seconds to expire
          this.hostSignalingOpen = false;
          this.status = 'connecting';
          this.transportDetail = 'Waiting for previous room session to clear...';
          this.emitStatus();
          this.scheduleHostReconnect(token, 2500);
          return;
        }

        if (
          errType === 'browser-incompatible' ||
          errType === 'ssl-unavailable' ||
          errType === 'invalid-id' ||
          errType === 'invalid-key'
        ) {
          this.clearTimers();
          this.hostSignalingOpen = false;
          this.status = 'error';
          this.transportDetail = 'WebRTC unavailable in this browser';
          this.errorMessage = `Sync error: ${err.message}`;
          this.emitStatus();
          return;
        }

        // Per-guest WebRTC error while host signaling socket is still healthy
        if (
          this.hostSignalingOpen &&
          !peer.disconnected &&
          !peer.destroyed &&
          (errType === 'peer-unavailable' || errType === 'webrtc')
        ) {
          this.errorMessage = `A player had trouble connecting (${err.message}). Have them tap Retry or use the same Wi-Fi.`;
          this.emitStatus();
          return;
        }

        // Transient signaling/network outage — keep existing P2P channels & auto-reconnect
        this.hostSignalingOpen = false;
        this.status = 'connecting';
        this.transportDetail = 'Sync server interrupted — reconnecting...';
        this.errorMessage = `Sync notice: ${err.message}`;
        this.emitStatus();
        this.scheduleHostReconnect(token);
      });
    } catch (err) {
      if (token !== this.sessionSeq) return;
      this.hostSignalingOpen = false;
      this.status = 'error';
      this.transportDetail = 'WebRTC unavailable (same-device tabs still sync)';
      this.errorMessage = err instanceof Error ? err.message : 'WebRTC unavailable';
      this.emitStatus();
    }
  }

  private scheduleHostReconnect(token: number, delayOverrideMs?: number): void {
    if (token !== this.sessionSeq || this.role !== 'host') return;
    if (this.reconnectTimer !== null) return;

    if (this.hostReconnectAttempts >= MAX_HOST_RECONNECT_ATTEMPTS) {
      this.status = 'error';
      this.transportDetail = 'Sync server offline (existing phones stay synced if still open)';
      this.errorMessage =
        'Could not reconnect to the sync server. Tap Reconnect so other phones can join.';
      this.emitStatus();
      return;
    }

    const attempt = this.hostReconnectAttempts;
    this.hostReconnectAttempts += 1;
    const delay = delayOverrideMs ?? Math.min(8000, 1000 * Math.pow(2, attempt));

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.recoverHostSignaling(token);
    }, delay);
  }

  private recoverHostSignaling(token: number): void {
    if (token !== this.sessionSeq || this.role !== 'host' || !this.currentRoomCode) return;

    const peer = this.peer;
    if (peer && !peer.destroyed && peer.disconnected) {
      this.status = 'connecting';
      this.transportDetail = 'Reconnecting room to sync server...';
      this.emitStatus();
      try {
        peer.reconnect();
        return;
      } catch {
        // Fall through to full re-init
      }
    }

    if (!peer || peer.destroyed) {
      this.status = 'connecting';
      this.transportDetail = 'Re-registering room on sync server...';
      this.emitStatus();
      void this.initHostPeer(token);
    }
  }

  private attachHostConnection(conn: DataConnection, token: number): void {
    const decoder = new SyncFrameDecoder();
    let opened = false;
    let cleanedUp = false;

    const handleOpen = () => {
      if (opened || token !== this.sessionSeq || this.role !== 'host') return;
      opened = true;

      const existing = this.hostConnections.get(conn.peer);
      if (existing && existing !== conn) {
        try {
          existing.close();
        } catch {
          // ignore
        }
      }

      this.hostConnections.set(conn.peer, conn);
      this.errorMessage = null;

      if (this.latestState) {
        this.sendToConnection(conn, {
          type: 'state_sync',
          revision: this.revision,
          senderId: this.localPeerId,
          state: this.latestState,
          peers: Array.from(this.peers.values()),
        });
      }
      this.emitStatus();
    };

    const cleanup = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      decoder.clear();
      if (token !== this.sessionSeq || this.role !== 'host') return;

      // Only delete if a newer connection from this peer has not replaced it
      if (this.hostConnections.get(conn.peer) === conn) {
        this.hostConnections.delete(conn.peer);
        if (this.peers.delete(conn.peer)) {
          this.broadcastPeerList();
        }
        this.emitStatus();
      }
    };

    conn.on('data', (raw) => {
      if (token !== this.sessionSeq || this.role !== 'host') return;
      const msg = decoder.decode(raw);
      if (!msg) return;
      // Ensure hostConnections tracks this active connection even if data arrives alongside open
      if (!this.hostConnections.has(conn.peer)) {
        this.hostConnections.set(conn.peer, conn);
      }
      this.handleIncomingMessage(msg, conn);
    });

    conn.on('close', cleanup);

    conn.on('error', () => {
      cleanup();
    });

    conn.on('iceStateChanged', (state) => {
      if (token !== this.sessionSeq) return;
      if (state === 'failed' || state === 'closed') {
        try {
          conn.close();
        } catch {
          // ignore
        }
        cleanup();
      }
    });

    if (conn.open) {
      handleOpen();
    } else {
      conn.on('open', handleOpen);
    }
  }

  async joinRoom(
    rawRoomCode: string,
    options: { seatIndex?: number | null; label?: string; nickname?: string } = {}
  ): Promise<void> {
    this.leaveRoom();
    const token = ++this.sessionSeq;

    const code = normalizeRoomCode(rawRoomCode);
    if (!isValidRoomCode(code)) {
      this.status = 'error';
      this.errorMessage = 'Please enter a valid 4–6 character room code.';
      this.emitStatus();
      return;
    }

    const guestId = createGuestPeerId(code);
    const trimmedNickname = (options.nickname ?? '').trim().slice(0, 18);

    this.role = 'guest';
    this.status = 'connecting';
    this.currentRoomCode = code;
    this.localPeerId = guestId;
    this.localSeatIndex = options.seatIndex ?? null;
    this.localCustomNickname = trimmedNickname;
    this.localLabel = trimmedNickname || options.label || 'Guest';
    this.revision = 0;
    this.errorMessage = null;
    this.guestEverConnected = false;
    this.viaBroadcastChannel = false;
    this.peers.clear();
    this.transportDetail = `Connecting to room ${code}...`;
    this.emitStatus();

    this.setupBroadcastChannel(code);

    // Announce immediately over local BroadcastChannel in case Host is on same device
    try {
      this.broadcastChannel?.postMessage({
        type: 'hello',
        peerId: guestId,
        label: this.localLabel,
        seatIndex: this.localSeatIndex,
        hasCustomNickname: Boolean(this.localCustomNickname),
      } satisfies SyncMessage);
    } catch {
      // ignore
    }

    await this.attemptGuestJoin(token, 1);
  }

  private async attemptGuestJoin(token: number, attempt: number): Promise<void> {
    if (token !== this.sessionSeq || this.role !== 'guest' || !this.currentRoomCode) return;

    this.clearTimers();
    const code = this.currentRoomCode;
    const hostPeerId = peerIdFromRoomCode(code);

    // Tear down any previous WebRTC attempt cleanly before opening a new one
    this.destroyPeerOnly();

    // Use a fresh PeerJS-valid ID on retries so we never collide with a half-closed ID
    if (attempt > 1) {
      this.localPeerId = createGuestPeerId(code);
    }
    const guestId = this.localPeerId;
    // Always accept host's full authoritative state upon (re)connection
    this.revision = 0;

    if (!this.viaBroadcastChannel) {
      this.status = 'connecting';
      this.errorMessage = null;
      this.transportDetail =
        attempt > 1
          ? `Connecting to room ${code} (attempt ${attempt}/${MAX_GUEST_ATTEMPTS})...`
          : `Connecting to room ${code}...`;
      this.emitStatus();
    }

    const failAttempt = (reason: 'peer-unavailable' | 'timeout' | 'ice-failed' | 'network' | 'other', detail?: string) => {
      if (token !== this.sessionSeq || this.role !== 'guest') return;
      if (this.viaBroadcastChannel || this.guestConnection?.open) return;

      this.clearTimers();
      this.destroyPeerOnly();

      if (attempt < MAX_GUEST_ATTEMPTS) {
        const retryDelayMs = reason === 'peer-unavailable' ? 1600 * attempt : 1200 * attempt;
        this.status = 'connecting';
        this.transportDetail =
          reason === 'peer-unavailable'
            ? `Waiting for host room ${code} (retrying ${attempt + 1}/${MAX_GUEST_ATTEMPTS})...`
            : `Retrying connection to ${code} (${attempt + 1}/${MAX_GUEST_ATTEMPTS})...`;
        this.emitStatus();

        this.reconnectTimer = setTimeout(() => {
          this.reconnectTimer = null;
          void this.attemptGuestJoin(token, attempt + 1);
        }, retryDelayMs);
        return;
      }

      this.status = 'error';
      if (reason === 'peer-unavailable') {
        this.transportDetail = `Room ${code} unavailable`;
        this.errorMessage = `Room "${code}" not found. Make sure the host's screen is awake and showing "Room live", then tap Retry.`;
      } else if (reason === 'ice-failed' || reason === 'timeout') {
        this.transportDetail = 'Direct peer connection blocked or timed out';
        this.errorMessage =
          'Could not establish a direct phone-to-phone connection (likely cellular CGNAT or Wi-Fi isolation). Connect all phones to the same Wi-Fi network and tap Retry.';
      } else if (reason === 'network') {
        this.transportDetail = 'Sync server unreachable';
        this.errorMessage = 'Could not reach the sync server. Check your internet connection and tap Retry.';
      } else {
        this.transportDetail = 'Connection failed';
        this.errorMessage = detail ? `Sync error: ${detail}` : 'Failed to connect to table host.';
      }
      this.emitStatus();
    };

    try {
      const Peer = await loadPeerConstructor();
      if (token !== this.sessionSeq || this.role !== 'guest') return;

      const peer = new Peer(guestId, buildPeerOptions());
      this.peer = peer;

      this.connectTimer = setTimeout(() => {
        if (token !== this.sessionSeq || this.peer !== peer) return;
        failAttempt('timeout');
      }, GUEST_CONNECT_TIMEOUT_MS);

      peer.on('open', () => {
        if (token !== this.sessionSeq || this.peer !== peer) return;

        // Use 'raw' serialization with our deterministic chunked JSON framing so
        // iOS Safari <-> Android Chrome never hits BinaryPack or 16KB JSON errors.
        const conn = peer.connect(hostPeerId, {
          reliable: true,
          serialization: 'raw',
        });
        this.guestConnection = conn;

        const decoder = new SyncFrameDecoder();
        let opened = false;

        const handleOpen = () => {
          if (opened || token !== this.sessionSeq || this.guestConnection !== conn) return;
          opened = true;
          this.clearTimers();
          this.guestEverConnected = true;
          this.status = 'connected';
          this.errorMessage = null;
          this.transportDetail = `Connected to table ${code} via WebRTC`;
          this.sendToConnection(conn, {
            type: 'hello',
            peerId: this.localPeerId,
            label: this.localLabel,
            seatIndex: this.localSeatIndex,
            hasCustomNickname: Boolean(this.localCustomNickname),
          });
          this.emitStatus();
        };

        conn.on('data', (raw) => {
          if (token !== this.sessionSeq || this.guestConnection !== conn) return;
          const msg = decoder.decode(raw);
          if (!msg) return;
          this.handleIncomingMessage(msg, conn);
        });

        conn.on('iceStateChanged', (state) => {
          if (token !== this.sessionSeq || this.guestConnection !== conn) return;
          if (state === 'checking' && !opened && !this.viaBroadcastChannel) {
            this.transportDetail = `Negotiating peer link to ${code}...`;
            this.emitStatus();
          } else if (state === 'connected' || state === 'completed') {
            if (this.iceGraceTimer !== null) {
              clearTimeout(this.iceGraceTimer);
              this.iceGraceTimer = null;
            }
          } else if (state === 'disconnected' && opened && !this.viaBroadcastChannel) {
            if (this.iceGraceTimer === null) {
              this.iceGraceTimer = setTimeout(() => {
                this.iceGraceTimer = null;
                if (token !== this.sessionSeq || this.guestConnection !== conn) return;
                this.status = 'connecting';
                this.transportDetail = `Link paused — reconnecting to ${code}...`;
                this.emitStatus();
                void this.attemptGuestJoin(token, 1);
              }, ICE_DISCONNECT_GRACE_MS);
            }
          } else if (state === 'failed') {
            decoder.clear();
            failAttempt('ice-failed');
          }
        });

        conn.on('close', () => {
          decoder.clear();
          if (token !== this.sessionSeq || this.guestConnection !== conn) return;
          if (this.viaBroadcastChannel) return;

          if (opened || this.guestEverConnected) {
            // Host dropped or mobile phone slept — auto-reconnect cleanly
            this.status = 'connecting';
            this.transportDetail = `Disconnected from ${code} — reconnecting...`;
            this.errorMessage = null;
            this.emitStatus();
            this.reconnectTimer = setTimeout(() => {
              this.reconnectTimer = null;
              void this.attemptGuestJoin(token, 1);
            }, 1200);
          } else {
            failAttempt('ice-failed');
          }
        });

        conn.on('error', (err) => {
          decoder.clear();
          if (token !== this.sessionSeq || this.guestConnection !== conn) return;
          const msg = err instanceof Error ? err.message : String(err);
          failAttempt('ice-failed', msg);
        });

        if (conn.open) {
          handleOpen();
        } else {
          conn.on('open', handleOpen);
        }
      });

      peer.on('disconnected', () => {
        if (token !== this.sessionSeq || this.peer !== peer) return;
        // If our direct DataChannel is already open, keep syncing uninterrupted and quietly reconnect signaling
        if (this.guestConnection?.open || this.viaBroadcastChannel) {
          try {
            if (!peer.destroyed) peer.reconnect();
          } catch {
            // ignore
          }
          return;
        }
        failAttempt('network');
      });

      peer.on('error', (err) => {
        if (token !== this.sessionSeq || this.peer !== peer) return;
        if (this.guestConnection?.open || this.viaBroadcastChannel) return;

        const errType = (err as { type?: string }).type ?? '';
        if (errType === 'peer-unavailable') {
          failAttempt('peer-unavailable');
        } else if (errType === 'unavailable-id') {
          // Collision on our generated guest ID -> retry immediately with a new ID
          failAttempt('other', err.message);
        } else if (
          errType === 'network' ||
          errType === 'server-error' ||
          errType === 'socket-error' ||
          errType === 'socket-closed'
        ) {
          failAttempt('network', err.message);
        } else {
          failAttempt('other', err.message);
        }
      });
    } catch (err) {
      if (token !== this.sessionSeq) return;
      failAttempt('other', err instanceof Error ? err.message : 'Failed to initialize WebRTC');
    }
  }

  /**
   * Re-attempts signaling/WebRTC connection for the active Host or Guest room
   * without leaving the room or changing the room code.
   */
  retryConnection(): void {
    if (this.role === 'none' || !this.currentRoomCode) return;

    if (this.role === 'host') {
      const token = ++this.sessionSeq;
      this.hostReconnectAttempts = 0;
      this.hostCodeFixed = true; // Preserve current room code on manual retry
      this.status = 'connecting';
      this.errorMessage = null;
      this.transportDetail = `Reconnecting room ${this.currentRoomCode}...`;
      this.emitStatus();
      void this.initHostPeer(token);
      return;
    }

    if (this.role === 'guest') {
      const token = ++this.sessionSeq;
      this.guestEverConnected = false;
      this.viaBroadcastChannel = false;
      this.revision = 0;
      this.errorMessage = null;
      this.status = 'connecting';
      this.transportDetail = `Reconnecting to room ${this.currentRoomCode}...`;
      this.emitStatus();

      try {
        this.broadcastChannel?.postMessage({
          type: 'hello',
          peerId: this.localPeerId,
          label: this.localLabel,
          seatIndex: this.localSeatIndex,
          hasCustomNickname: Boolean(this.localCustomNickname),
        } satisfies SyncMessage);
      } catch {
        // ignore
      }

      void this.attemptGuestJoin(token, 1);
    }
  }

  claimSeat(seatIndex: number | null, label: string, nickname?: string): void {
    if (nickname !== undefined) {
      this.localCustomNickname = nickname.trim().slice(0, 18);
    }
    const hasCustomNickname = Boolean(this.localCustomNickname);
    const prevSeatIndex = this.localSeatIndex;
    const prevLabel = this.localLabel;
    const resolvedLabel = hasCustomNickname
      ? this.localCustomNickname
      : this.resolveSeatLabel(seatIndex, label);

    this.localSeatIndex = seatIndex;
    this.localLabel = resolvedLabel;

    if (this.role === 'host') {
      const existing = this.peers.get(this.localPeerId);
      if (existing) {
        this.peers.set(this.localPeerId, {
          ...existing,
          seatIndex,
          label: resolvedLabel,
          hasCustomNickname,
        });
      }

      if (hasCustomNickname && this.latestState) {
        const nextState = this.applyPeerSeatNickname(
          this.latestState,
          prevSeatIndex,
          seatIndex,
          prevLabel,
          this.localCustomNickname,
          this.localPeerId
        );
        if (nextState !== this.latestState) {
          this.latestState = nextState;
          this.revision += 1;
          this.emitRemoteState(nextState);
          this.sendToAllConnections({
            type: 'state_sync',
            revision: this.revision,
            senderId: this.localPeerId,
            state: nextState,
            peers: Array.from(this.peers.values()),
          });
          this.emitStatus();
          return;
        }
      }

      this.broadcastPeerList();
      this.emitStatus();
    } else if (this.role === 'guest') {
      this.sendToAllConnections({
        type: 'seat_claim',
        peerId: this.localPeerId,
        label: resolvedLabel,
        seatIndex,
        hasCustomNickname,
      });
      this.emitStatus();
    }
  }

  updateNickname(nickname: string): void {
    const trimmed = nickname.trim().slice(0, 18);
    const fallbackLabel =
      this.localSeatIndex !== null
        ? this.latestState?.players[this.localSeatIndex]?.name ?? `Seat ${this.localSeatIndex + 1}`
        : this.role === 'host'
          ? 'Host'
          : 'Guest';
    this.claimSeat(this.localSeatIndex, fallbackLabel, trimmed);
  }

  publishState(state: GameState): void {
    this.latestState = state;
    if (this.role === 'none') return;

    if (this.role === 'host') {
      this.syncPeerLabelsFromState(state);
      this.revision += 1;
      const msg: SyncMessage = {
        type: 'state_sync',
        revision: this.revision,
        senderId: this.localPeerId,
        state,
        peers: Array.from(this.peers.values()),
      };
      this.sendToAllConnections(msg);
      this.emitStatus();
    } else if (this.role === 'guest') {
      // Do NOT advance local authoritative `this.revision` on guest proposals so
      // concurrent host `state_sync` packets at `revision + 1` are never dropped.
      const proposalId = `${this.localPeerId}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      const msg: SyncMessage = {
        type: 'state_propose',
        revision: this.revision + 1,
        senderId: this.localPeerId,
        proposalId,
        state,
      };
      this.sendToAllConnections(msg);
      this.emitStatus();
    }
  }

  leaveRoom(): void {
    if (this.role !== 'none') {
      this.sendToAllConnections({ type: 'leave', peerId: this.localPeerId });
    }

    this.sessionSeq += 1;
    this.clearTimers();
    this.destroyPeerOnly();

    this.broadcastChannel?.close();
    this.broadcastChannel = null;

    this.role = 'none';
    this.status = 'idle';
    this.currentRoomCode = null;
    this.peers.clear();
    this.revision = 0;
    this.errorMessage = null;
    this.transportDetail = 'Local device only';
    this.hostCodeFixed = false;
    this.hostCodeCollisionRetries = 0;
    this.hostReconnectAttempts = 0;
    this.guestEverConnected = false;
    this.viaBroadcastChannel = false;
    this.seenProposals.clear();
    this.seenProposalQueue = [];
    this.emitStatus();
  }

  private broadcastPeerList(): void {
    if (this.role !== 'host') return;
    this.sendToAllConnections({
      type: 'peer_list',
      peers: Array.from(this.peers.values()),
    });
  }

  private rememberProposal(proposalId: string): boolean {
    if (this.seenProposals.has(proposalId)) return false;
    this.seenProposals.add(proposalId);
    this.seenProposalQueue.push(proposalId);
    if (this.seenProposalQueue.length > 100) {
      const oldest = this.seenProposalQueue.shift();
      if (oldest) this.seenProposals.delete(oldest);
    }
    return true;
  }

  private handleIncomingMessage(msg: SyncMessage, sourceConn: DataConnection | null): void {
    if (this.role === 'host') {
      if (msg.type === 'hello' || msg.type === 'seat_claim') {
        if (msg.peerId === this.localPeerId) return;

        const existingPeer = this.peers.get(msg.peerId);
        const trimmedMsgLabel = msg.label.trim().slice(0, 18);
        const hasCustomNickname = Boolean(msg.hasCustomNickname && trimmedMsgLabel);
        const resolvedLabel = hasCustomNickname
          ? trimmedMsgLabel
          : this.resolveSeatLabel(msg.seatIndex, trimmedMsgLabel || 'Guest');

        this.peers.set(msg.peerId, {
          peerId: msg.peerId,
          label: resolvedLabel,
          seatIndex: msg.seatIndex,
          role: 'guest',
          joinedAt: existingPeer?.joinedAt ?? Date.now(),
          hasCustomNickname,
        });

        let stateUpdated = false;
        if (hasCustomNickname && this.latestState) {
          const nextState = this.applyPeerSeatNickname(
            this.latestState,
            existingPeer?.seatIndex ?? null,
            msg.seatIndex,
            existingPeer?.hasCustomNickname ? existingPeer.label : null,
            trimmedMsgLabel,
            msg.peerId
          );
          if (nextState !== this.latestState) {
            this.latestState = nextState;
            this.revision += 1;
            this.emitRemoteState(nextState);
            stateUpdated = true;
          }
        }

        // Send full authoritative state + updated peer list
        if (this.latestState) {
          const syncMsg: SyncMessage = {
            type: 'state_sync',
            revision: this.revision,
            senderId: this.localPeerId,
            state: this.latestState,
            peers: Array.from(this.peers.values()),
          };
          if (stateUpdated) {
            // Broadcast updated player names & peer roster to ALL phones at the table
            this.sendToAllConnections(syncMsg);
          } else if (sourceConn?.open) {
            this.sendToConnection(sourceConn, syncMsg);
            this.broadcastPeerList();
          } else {
            try {
              this.broadcastChannel?.postMessage(syncMsg);
            } catch {
              // ignore
            }
            this.broadcastPeerList();
          }
        } else {
          this.broadcastPeerList();
        }
        this.emitStatus();
      } else if (msg.type === 'leave') {
        if (msg.peerId === this.localPeerId) return;
        const conn = this.hostConnections.get(msg.peerId);
        if (conn) {
          this.hostConnections.delete(msg.peerId);
          try {
            conn.close();
          } catch {
            // ignore
          }
        }
        if (this.peers.delete(msg.peerId)) {
          this.broadcastPeerList();
          this.emitStatus();
        }
      } else if (msg.type === 'state_propose') {
        if (msg.senderId === this.localPeerId) return;
        if (msg.proposalId && !this.rememberProposal(msg.proposalId)) {
          // Deduplicate identical proposals arriving over both BroadcastChannel and WebRTC
          return;
        }
        this.revision = Math.max(this.revision, msg.revision) + 1;
        this.latestState = msg.state;
        this.syncPeerLabelsFromState(msg.state);
        this.emitRemoteState(msg.state);

        const broadcast: SyncMessage = {
          type: 'state_sync',
          revision: this.revision,
          senderId: this.localPeerId,
          state: msg.state,
          peers: Array.from(this.peers.values()),
        };
        this.sendToAllConnections(broadcast);
        this.emitStatus();
      }
      return;
    }

    if (this.role === 'guest') {
      if (msg.type === 'state_sync') {
        if (sourceConn === null) {
          this.viaBroadcastChannel = true;
          this.clearTimers();
        }
        this.peers.clear();
        for (const p of msg.peers) this.peers.set(p.peerId, p);

        if (this.status !== 'connected') {
          this.status = 'connected';
          this.guestEverConnected = true;
          this.errorMessage = null;
          this.transportDetail = sourceConn
            ? `Connected to table ${this.currentRoomCode} via WebRTC`
            : `Connected to table ${this.currentRoomCode} (local device sync)`;
        }

        const shouldAccept =
          this.revision === 0 ||
          shouldAcceptStateUpdate(this.revision, msg.revision, msg.senderId, this.localPeerId);

        if (shouldAccept) {
          this.revision = msg.revision;
          if (!this.localCustomNickname && this.localSeatIndex !== null && msg.state.players[this.localSeatIndex]?.name) {
            this.localLabel = msg.state.players[this.localSeatIndex].name;
          }
          this.emitRemoteState(msg.state);
        }
        this.emitStatus();
      } else if (msg.type === 'peer_list') {
        this.peers.clear();
        for (const p of msg.peers) this.peers.set(p.peerId, p);
        this.emitStatus();
      } else if (msg.type === 'leave' && msg.peerId === peerIdFromRoomCode(this.currentRoomCode ?? '')) {
        this.clearTimers();
        this.status = 'error';
        this.viaBroadcastChannel = false;
        this.errorMessage = 'The host ended this room.';
        this.transportDetail = 'Host left the room';
        this.emitStatus();
      }
    }
  }
}

export const sharedRoomSync = new RoomSyncManager();
