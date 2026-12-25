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

export type RoomTransportKind = 'local' | 'cloud' | 'webrtc';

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
  transportKind: RoomTransportKind;
}

export interface PersistedRoomSession {
  roomCode: string;
  role: 'host' | 'guest';
  peerId: string;
  seatIndex: number | null;
  label: string;
  nickname: string;
  savedAt: number;
}

export interface RoomSyncManagerOptions {
  cloudApiUrl?: string;
  fetchImpl?: typeof fetch;
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  enableCloud?: boolean;
}

type StatusListener = (snapshot: RoomStatusSnapshot) => void;
type StateListener = (state: GameState) => void;

interface CloudApiPayload {
  ok?: boolean;
  exists?: boolean;
  notModified?: boolean;
  roomCode?: string;
  peerId?: string;
  revision?: number;
  state?: GameState;
  peers?: RoomPeerInfo[];
  updatedAt?: number;
  error?: string;
}

type CloudFetchResult =
  | { kind: 'ok'; status: number; data: CloudApiPayload }
  | { kind: 'not_found'; status: number; error: string }
  | { kind: 'bad_request'; status: number; error: string }
  | { kind: 'server_error'; status: number; error: string }
  | { kind: 'unavailable' }
  | { kind: 'network_error'; error: string };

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

const ROOM_SESSION_STORAGE_KEY = 'riichi_taku_room_session_v1';
const ROOM_SESSION_TTL_MS = 24 * 60 * 60 * 1000;

const CLOUD_ACTIVE_POLL_MS = 1_800;
const CLOUD_IDLE_POLL_MS = 3_200;
const CLOUD_ACTIVE_WINDOW_MS = 45_000;
const CLOUD_OFFLINE_RETRY_MS = 3_500;
const CLOUD_MIN_RESUME_POLL_GAP_MS = 400;
const CLOUD_SOFT_FAILURE_THRESHOLD = 3;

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
  VITE_ROOM_API_URL?: string;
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
 * TURN relays or self-hosted PeerServer settings (used as fallback when
 * `/api/room` is unavailable, e.g. local Vite dev without serverless APIs).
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

function defaultStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    // ignore private browsing / restricted storage
  }
  return null;
}

function isDocumentHidden(): boolean {
  return typeof document !== 'undefined' && document.visibilityState === 'hidden';
}

/**
 * Multi-Phone Table Room Sync Manager implementing `SyncTransport`.
 *
 * Primary transport: Cloud HTTPS Room API (`/api/room`) backed by Vercel Runtime Cache
 * + Private Vercel Blob. Works across any Wi-Fi or cellular 4G/5G network (zero NAT/CGNAT
 * issues), keeps rooms alive even when the host or guests lock/close their phones, and
 * persists membership in `localStorage` for instant silent resumption.
 *
 * Fallback transport: PeerJS WebRTC + same-origin `BroadcastChannel` automatically used
 * only if `/api/room` is absent (e.g., plain local `npm run dev`).
 */
export class RoomSyncManager implements SyncTransport {
  private readonly cloudApiUrl: string;
  private readonly fetchImpl: typeof fetch | null;
  private readonly storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  private readonly cloudEnabled: boolean;

  private peer: PeerInstance | null = null;
  private hostConnections = new Map<string, DataConnection>();
  private guestConnection: DataConnection | null = null;
  private broadcastChannel: BroadcastChannel | null = null;

  private role: RoomRole = 'none';
  private status: RoomConnectionStatus = 'idle';
  private transportKind: RoomTransportKind = 'local';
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

  // Cloud sync coordination
  private cloudPollTimer: ReturnType<typeof setTimeout> | null = null;
  private cloudPollInFlight = false;
  private cloudWriteInFlight = false;
  private cloudWriteSeq = 0;
  private pendingCloudState: GameState | null = null;
  private cloudLastActivityAt = 0;
  private cloudLastPollAt = 0;
  private cloudConsecutiveFailures = 0;
  private cloudNeedsJoinSync = false;

  // WebRTC timers
  private connectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private iceGraceTimer: ReturnType<typeof setTimeout> | null = null;

  private stateListeners = new Set<StateListener>();
  private statusListeners = new Set<StatusListener>();
  private lifecycleBound = false;

  constructor(options: RoomSyncManagerOptions = {}) {
    const env = readSyncEnv();
    this.cloudApiUrl = options.cloudApiUrl ?? env.VITE_ROOM_API_URL ?? '/api/room';
    this.fetchImpl =
      options.fetchImpl ?? (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    this.storage = options.storage !== undefined ? options.storage : defaultStorage();
    this.cloudEnabled =
      options.enableCloud !== undefined
        ? options.enableCloud
        : typeof window !== 'undefined' && this.fetchImpl !== null;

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
      transportKind: this.transportKind,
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

  // ---------------------------------------------------------------------------
  // Persistent Session Storage (survives phone lock, app switch, tab close)
  // ---------------------------------------------------------------------------

  getSavedSession(): PersistedRoomSession | null {
    if (!this.storage) return null;
    try {
      const raw = this.storage.getItem(ROOM_SESSION_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<PersistedRoomSession>;
      if (
        !parsed ||
        typeof parsed.roomCode !== 'string' ||
        !isValidRoomCode(parsed.roomCode) ||
        (parsed.role !== 'host' && parsed.role !== 'guest') ||
        typeof parsed.peerId !== 'string' ||
        !parsed.peerId ||
        typeof parsed.savedAt !== 'number'
      ) {
        return null;
      }
      if (Date.now() - parsed.savedAt > ROOM_SESSION_TTL_MS) {
        this.clearSavedSession();
        return null;
      }
      return {
        roomCode: normalizeRoomCode(parsed.roomCode),
        role: parsed.role,
        peerId: parsed.peerId,
        seatIndex:
          typeof parsed.seatIndex === 'number' && parsed.seatIndex >= 0 && parsed.seatIndex <= 3
            ? parsed.seatIndex
            : null,
        label: typeof parsed.label === 'string' ? parsed.label : 'Player',
        nickname: typeof parsed.nickname === 'string' ? parsed.nickname : '',
        savedAt: parsed.savedAt,
      };
    } catch {
      return null;
    }
  }

  private persistCurrentSession(): void {
    if (!this.storage || this.role === 'none' || !this.currentRoomCode) return;
    const session: PersistedRoomSession = {
      roomCode: this.currentRoomCode,
      role: this.role,
      peerId: this.localPeerId,
      seatIndex: this.localSeatIndex,
      label: this.localLabel,
      nickname: this.localCustomNickname,
      savedAt: Date.now(),
    };
    try {
      this.storage.setItem(ROOM_SESSION_STORAGE_KEY, JSON.stringify(session));
    } catch {
      // ignore storage quota errors
    }
  }

  private clearSavedSession(): void {
    if (!this.storage) return;
    try {
      this.storage.removeItem(ROOM_SESSION_STORAGE_KEY);
    } catch {
      // ignore
    }
  }

  /**
   * Restores a previously saved room session seamlessly after closing/reopening
   * the browser or returning to the PWA. Returns `true` if a room was restored.
   */
  async restoreSession(options: { skipIfDifferentFromCode?: string | null } = {}): Promise<boolean> {
    if (this.role !== 'none') return true;
    const saved = this.getSavedSession();
    if (!saved) return false;

    if (
      options.skipIfDifferentFromCode &&
      normalizeRoomCode(options.skipIfDifferentFromCode) !== saved.roomCode
    ) {
      return false;
    }

    if (!this.cloudEnabled || !this.fetchImpl) {
      return false;
    }

    const token = ++this.sessionSeq;
    this.role = saved.role;
    this.transportKind = 'cloud';
    this.status = saved.role === 'host' ? 'hosting' : 'connected';
    this.currentRoomCode = saved.roomCode;
    this.localPeerId = saved.peerId;
    this.localSeatIndex = saved.seatIndex;
    this.localLabel = saved.label;
    this.localCustomNickname = saved.nickname;
    this.revision = 0;
    this.errorMessage = null;
    this.cloudConsecutiveFailures = 0;
    this.cloudLastActivityAt = Date.now();
    this.transportDetail = 'Cloud Sync live • Syncing latest scores...';
    this.peers.clear();
    this.peers.set(saved.peerId, {
      peerId: saved.peerId,
      label: saved.label,
      seatIndex: saved.seatIndex,
      role: saved.role,
      joinedAt: saved.savedAt,
      hasCustomNickname: Boolean(saved.nickname),
    });
    this.emitStatus();
    this.setupBroadcastChannel(saved.roomCode);

    // Lightweight GET first: zero Blob writes if this device is still on the roster!
    const getRes = await this.cloudGet(saved.roomCode, 0);
    if (token !== this.sessionSeq) return false;

    if (getRes.kind === 'ok' && getRes.data.exists) {
      const peers = Array.isArray(getRes.data.peers) ? getRes.data.peers : [];
      const stillInRoster = peers.some((p) => p.peerId === saved.peerId);

      if (stillInRoster) {
        this.applyCloudSnapshot(getRes.data, true);
        this.transportDetail = this.healthyCloudDetail();
        this.persistCurrentSession();
        this.emitStatus();
        this.scheduleCloudPoll(token);
        return true;
      }

      // Room still exists, re-register this peer seamlessly using the same peerId
      const rejoinRes = await this.cloudPost({
        action: 'join',
        code: saved.roomCode,
        peerId: saved.peerId,
        seatIndex: saved.seatIndex,
        label: saved.label,
        nickname: saved.nickname,
        role: saved.role,
      });
      if (token !== this.sessionSeq) return false;

      if (rejoinRes.kind === 'ok') {
        this.applyCloudSnapshot(rejoinRes.data, true);
        this.transportDetail = this.healthyCloudDetail();
        this.persistCurrentSession();
        this.emitStatus();
        this.scheduleCloudPoll(token);
        return true;
      }
    }

    if (getRes.kind === 'not_found' || getRes.kind === 'unavailable') {
      // Room expired (>24h) or API unavailable — reset quietly without alarming the user
      this.resetToIdle(true);
      return false;
    }

    // Transient network error on cold start: keep saved room active & sync as soon as online!
    this.cloudNeedsJoinSync = true;
    this.transportDetail = 'Waiting for internet — will sync automatically';
    this.emitStatus();
    this.scheduleCloudPoll(token, CLOUD_OFFLINE_RETRY_MS);
    return true;
  }

  // ---------------------------------------------------------------------------
  // Browser Lifecycle (zero-friction sleep/wake — NEVER leaves on phone lock!)
  // ---------------------------------------------------------------------------

  private bindBrowserLifecycle(): void {
    if (this.lifecycleBound || typeof window === 'undefined') return;
    this.lifecycleBound = true;

    const handleVisibilityChange = () => {
      if (this.role === 'none' || !this.currentRoomCode) return;

      if (this.transportKind === 'cloud') {
        if (isDocumentHidden()) {
          // Pause polling quietly while locked/backgrounded; keep status green!
          this.clearCloudPollTimer();
          return;
        }
        // Returned to foreground: catch up immediately in one silent GET
        this.triggerCloudResumeSync();
        return;
      }

      if (isDocumentHidden()) return;
      this.resumeWebRtcIfNeeded();
    };

    const handleOnlineOrFocus = () => {
      if (this.role === 'none' || !this.currentRoomCode) return;
      if (isDocumentHidden()) return;

      if (this.transportKind === 'cloud') {
        this.triggerCloudResumeSync();
        return;
      }
      this.resumeWebRtcIfNeeded();
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }
    window.addEventListener('online', handleOnlineOrFocus);
    window.addEventListener('focus', handleOnlineOrFocus);
  }

  private triggerCloudResumeSync(): void {
    if (this.transportKind !== 'cloud' || this.role === 'none' || !this.currentRoomCode) return;
    const now = Date.now();
    if (now - this.cloudLastPollAt < CLOUD_MIN_RESUME_POLL_GAP_MS && !this.pendingCloudState) {
      if (this.cloudPollTimer === null) {
        this.scheduleCloudPoll(this.sessionSeq);
      }
      return;
    }
    const token = this.sessionSeq;
    this.clearCloudPollTimer();
    if (this.pendingCloudState) {
      void this.flushPendingCloudWrite(token);
    }
    void this.pollCloudRoom(token, true);
  }

  private resumeWebRtcIfNeeded(): void {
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
  }

  // ---------------------------------------------------------------------------
  // Cloud HTTPS Transport Helpers
  // ---------------------------------------------------------------------------

  private healthyCloudDetail(): string {
    return this.role === 'host'
      ? 'Cloud Sync live • Works on any Wi-Fi/5G & stays connected when locked'
      : 'Cloud Sync live • Stays connected even when you lock your phone';
  }

  private async parseCloudResponse(res: Response): Promise<CloudFetchResult> {
    const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
    if (!contentType.includes('application/json')) {
      return { kind: 'unavailable' };
    }

    let data: CloudApiPayload;
    try {
      data = (await res.json()) as CloudApiPayload;
    } catch {
      return { kind: 'unavailable' };
    }

    if (!data || typeof data !== 'object' || typeof data.ok !== 'boolean') {
      return { kind: 'unavailable' };
    }

    if (res.ok && data.ok) {
      return { kind: 'ok', status: res.status, data };
    }
    if (res.status === 404 || data.exists === false) {
      return {
        kind: 'not_found',
        status: res.status,
        error: data.error ?? 'Room not found or expired.',
      };
    }
    if (res.status >= 400 && res.status < 500) {
      return {
        kind: 'bad_request',
        status: res.status,
        error: data.error ?? 'Invalid room sync request.',
      };
    }
    return {
      kind: 'server_error',
      status: res.status,
      error: data.error ?? 'Room sync server error.',
    };
  }

  private async cloudGet(code: string, since: number): Promise<CloudFetchResult> {
    if (!this.fetchImpl) return { kind: 'unavailable' };
    try {
      const sep = this.cloudApiUrl.includes('?') ? '&' : '?';
      const url = `${this.cloudApiUrl}${sep}code=${encodeURIComponent(code)}&since=${encodeURIComponent(String(since))}`;
      const res = await this.fetchImpl(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });
      return await this.parseCloudResponse(res);
    } catch (err) {
      return {
        kind: 'network_error',
        error: err instanceof Error ? err.message : 'Network unavailable',
      };
    }
  }

  private async cloudPost(payload: Record<string, unknown>): Promise<CloudFetchResult> {
    if (!this.fetchImpl) return { kind: 'unavailable' };
    try {
      const res = await this.fetchImpl(this.cloudApiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        cache: 'no-store',
        body: JSON.stringify(payload),
      });
      return await this.parseCloudResponse(res);
    } catch (err) {
      return {
        kind: 'network_error',
        error: err instanceof Error ? err.message : 'Network unavailable',
      };
    }
  }

  private applyCloudSnapshot(data: CloudApiPayload, allowSameOrOlderRevision = false): void {
    if (data.roomCode) {
      this.currentRoomCode = normalizeRoomCode(data.roomCode);
    }
    if (typeof data.peerId === 'string' && data.peerId) {
      this.localPeerId = data.peerId;
    }

    if (Array.isArray(data.peers)) {
      this.peers.clear();
      for (const peer of data.peers) {
        this.peers.set(peer.peerId, peer);
      }
      // Reflect host promotion if original host left explicitly
      const selfPeer = this.peers.get(this.localPeerId);
      if (selfPeer && selfPeer.role !== this.role) {
        this.role = selfPeer.role;
        this.persistCurrentSession();
      }
    }

    const incomingRev = typeof data.revision === 'number' ? data.revision : 0;
    const shouldUpdateState =
      Boolean(data.state) &&
      !data.notModified &&
      (allowSameOrOlderRevision || this.revision === 0 || incomingRev > this.revision);

    if (shouldUpdateState && data.state) {
      this.revision = Math.max(this.revision, incomingRev);
      this.cloudLastActivityAt = Date.now();
      if (
        !this.localCustomNickname &&
        this.localSeatIndex !== null &&
        data.state.players[this.localSeatIndex]?.name
      ) {
        this.localLabel = data.state.players[this.localSeatIndex].name;
      }
      this.emitRemoteState(data.state);
    } else if (incomingRev > this.revision) {
      this.revision = incomingRev;
    }

    this.cloudConsecutiveFailures = 0;
    this.errorMessage = null;
    this.status = this.role === 'host' ? 'hosting' : 'connected';
    this.transportDetail = this.healthyCloudDetail();
  }

  private clearCloudPollTimer(): void {
    if (this.cloudPollTimer !== null) {
      clearTimeout(this.cloudPollTimer);
      this.cloudPollTimer = null;
    }
  }

  private scheduleCloudPoll(token: number, delayOverrideMs?: number): void {
    if (token !== this.sessionSeq || this.transportKind !== 'cloud' || this.role === 'none') return;
    if (isDocumentHidden()) return;

    this.clearCloudPollTimer();
    const recentlyActive = Date.now() - this.cloudLastActivityAt < CLOUD_ACTIVE_WINDOW_MS;
    const delay =
      delayOverrideMs ?? (recentlyActive ? CLOUD_ACTIVE_POLL_MS : CLOUD_IDLE_POLL_MS);

    this.cloudPollTimer = setTimeout(() => {
      this.cloudPollTimer = null;
      void this.pollCloudRoom(token, false);
    }, delay);
  }

  private async pollCloudRoom(token: number, forceFullCheck: boolean): Promise<void> {
    if (token !== this.sessionSeq || this.transportKind !== 'cloud' || this.role === 'none' || !this.currentRoomCode) {
      return;
    }
    if (isDocumentHidden()) return;
    if (this.cloudPollInFlight) {
      this.scheduleCloudPoll(token);
      return;
    }

    this.cloudPollInFlight = true;
    this.cloudLastPollAt = Date.now();
    const startWriteSeq = this.cloudWriteSeq;

    try {
      // If we started while offline and never finished registering with cloud, re-join cleanly first
      if (this.cloudNeedsJoinSync) {
        const rejoin = await this.cloudPost({
          action: 'join',
          code: this.currentRoomCode,
          peerId: this.localPeerId,
          seatIndex: this.localSeatIndex,
          label: this.localLabel,
          nickname: this.localCustomNickname,
          role: this.role,
        });
        if (token !== this.sessionSeq) return;
        if (rejoin.kind === 'ok') {
          this.cloudNeedsJoinSync = false;
          if (this.cloudWriteSeq === startWriteSeq) {
            this.applyCloudSnapshot(rejoin.data, true);
            this.emitStatus();
          }
          return;
        }
        if (rejoin.kind === 'not_found') {
          this.handleCloudRoomExpired(rejoin.error);
          return;
        }
        this.handleCloudSoftFailure();
        return;
      }

      const since = forceFullCheck && this.revision === 0 ? 0 : this.revision;
      const res = await this.cloudGet(this.currentRoomCode, since);
      if (token !== this.sessionSeq) return;

      // Discard stale GET if a local mutation ran while this GET was in flight
      if (this.cloudWriteSeq !== startWriteSeq) {
        return;
      }

      if (res.kind === 'ok') {
        const prevPeersJson = JSON.stringify(Array.from(this.peers.values()));
        const prevStatus = this.status;
        const prevRev = this.revision;
        this.applyCloudSnapshot(res.data, false);

        const nextPeersJson = JSON.stringify(Array.from(this.peers.values()));
        if (prevRev !== this.revision || prevPeersJson !== nextPeersJson || prevStatus !== this.status) {
          this.emitStatus();
        }
        if (this.pendingCloudState && !this.cloudWriteInFlight) {
          void this.flushPendingCloudWrite(token);
        }
        return;
      }

      if (res.kind === 'not_found') {
        this.handleCloudRoomExpired(res.error);
        return;
      }

      this.handleCloudSoftFailure();
    } finally {
      this.cloudPollInFlight = false;
      if (
        token === this.sessionSeq &&
        this.transportKind === 'cloud' &&
        this.status !== 'error' &&
        !isDocumentHidden()
      ) {
        const retryDelay =
          this.cloudConsecutiveFailures > 0 ? CLOUD_OFFLINE_RETRY_MS : undefined;
        this.scheduleCloudPoll(token, retryDelay);
      }
    }
  }

  private handleCloudSoftFailure(): void {
    this.cloudConsecutiveFailures += 1;
    // Stay calm on brief 1–2 packet blips; only notify user after sustained foreground outage
    if (this.cloudConsecutiveFailures >= CLOUD_SOFT_FAILURE_THRESHOLD) {
      this.status = 'connecting';
      this.transportDetail = 'Connection paused — retrying automatically...';
      this.errorMessage = null;
      this.emitStatus();
    }
  }

  private handleCloudRoomExpired(message: string): void {
    this.clearCloudPollTimer();
    this.clearSavedSession();
    this.status = 'error';
    this.errorMessage = message || 'This room expired after 24 hours of inactivity.';
    this.transportDetail = 'Room expired';
    this.emitStatus();
  }

  private async flushPendingCloudWrite(token: number): Promise<void> {
    if (
      token !== this.sessionSeq ||
      this.transportKind !== 'cloud' ||
      this.role === 'none' ||
      !this.currentRoomCode ||
      this.cloudWriteInFlight
    ) {
      return;
    }

    const stateToSend = this.pendingCloudState;
    if (!stateToSend) return;
    this.pendingCloudState = null;
    this.cloudWriteInFlight = true;

    try {
      const res = await this.cloudPost({
        action: 'update_state',
        code: this.currentRoomCode,
        peerId: this.localPeerId,
        state: stateToSend,
      });
      if (token !== this.sessionSeq) return;

      if (res.kind === 'ok') {
        if (typeof res.data.revision === 'number') {
          this.revision = Math.max(this.revision, res.data.revision);
        }
        if (Array.isArray(res.data.peers)) {
          this.peers.clear();
          for (const p of res.data.peers) this.peers.set(p.peerId, p);
        }
        this.cloudConsecutiveFailures = 0;
        this.errorMessage = null;
        this.status = this.role === 'host' ? 'hosting' : 'connected';
        this.transportDetail = this.healthyCloudDetail();
        this.emitStatus();
      } else if (res.kind === 'not_found') {
        this.handleCloudRoomExpired(res.error);
      } else {
        // Re-queue latest state so it flushes as soon as connectivity returns
        if (!this.pendingCloudState) {
          this.pendingCloudState = stateToSend;
        }
        this.handleCloudSoftFailure();
      }
    } finally {
      this.cloudWriteInFlight = false;
      if (
        token === this.sessionSeq &&
        this.transportKind === 'cloud' &&
        this.pendingCloudState &&
        this.cloudConsecutiveFailures === 0
      ) {
        void this.flushPendingCloudWrite(token);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Common Helpers
  // ---------------------------------------------------------------------------

  private emitStatus(): void {
    const snap = this.getSnapshot();
    for (const l of this.statusListeners) l(snap);
  }

  private emitRemoteState(state: GameState): void {
    this.latestState = state;
    for (const l of this.stateListeners) l(state);
  }

  private clearTimers(): void {
    this.clearCloudPollTimer();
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
    if (this.transportKind !== 'webrtc') return;
    if (this.role === 'host') {
      for (const [peerId, conn] of Array.from(this.hostConnections.entries())) {
        if (!conn.open) continue;
        const ok = this.sendToConnection(conn, msg);
        if (!ok) {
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

  private resetToIdle(clearStorage: boolean): void {
    this.sessionSeq += 1;
    this.clearTimers();
    this.destroyPeerOnly();

    this.broadcastChannel?.close();
    this.broadcastChannel = null;

    if (clearStorage) {
      this.clearSavedSession();
    }

    this.role = 'none';
    this.status = 'idle';
    this.transportKind = 'local';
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
    this.pendingCloudState = null;
    this.cloudWriteInFlight = false;
    this.cloudPollInFlight = false;
    this.cloudConsecutiveFailures = 0;
    this.cloudNeedsJoinSync = false;
    this.emitStatus();
  }

  // ---------------------------------------------------------------------------
  // Host Room (Cloud-first with WebRTC fallback)
  // ---------------------------------------------------------------------------

  async hostRoom(
    initialState: GameState,
    options: { preferredCode?: string; seatIndex?: number | null; label?: string; nickname?: string } = {}
  ): Promise<string> {
    this.leaveRoom();
    const token = ++this.sessionSeq;

    const preferredCode = options.preferredCode ? normalizeRoomCode(options.preferredCode) : '';
    const trimmedNickname = (options.nickname ?? '').trim().slice(0, 18);
    const seatIndex = options.seatIndex ?? 0;

    let startingState = initialState;
    if (trimmedNickname && seatIndex !== null) {
      startingState = renamePlayer(startingState, seatIndex, trimmedNickname);
    }

    const fallbackCode = preferredCode || generateRoomCode(4);
    const localLabel =
      trimmedNickname ||
      options.label ||
      (seatIndex !== null ? startingState.players[seatIndex]?.name : 'Host') ||
      'Host';

    this.role = 'host';
    this.status = 'connecting';
    this.currentRoomCode = fallbackCode;
    this.localSeatIndex = seatIndex;
    this.localCustomNickname = trimmedNickname;
    this.localLabel = localLabel;
    this.revision = 1;
    this.latestState = startingState;
    this.errorMessage = null;
    this.hostCodeFixed = Boolean(options.preferredCode);
    this.hostCodeCollisionRetries = 0;
    this.hostReconnectAttempts = 0;
    this.hostSignalingOpen = false;
    this.seenProposals.clear();
    this.seenProposalQueue = [];
    this.cloudConsecutiveFailures = 0;
    this.cloudNeedsJoinSync = false;
    this.pendingCloudState = null;

    if (startingState !== initialState) {
      this.emitRemoteState(startingState);
    }

    // 1. Try Cloud Room Sync API first (works across 5G / different Wi-Fi & survives phone lock!)
    if (this.cloudEnabled && this.fetchImpl) {
      this.transportKind = 'cloud';
      this.transportDetail = 'Creating cloud room...';
      this.emitStatus();

      const cloudPeerId = `rt-h-${fallbackCode}-${Math.random().toString(36).slice(2, 8)}`;
      const res = await this.cloudPost({
        action: 'create',
        ...(preferredCode ? { preferredCode } : {}),
        peerId: cloudPeerId,
        seatIndex,
        label: localLabel,
        nickname: trimmedNickname,
        state: startingState,
      });

      if (token !== this.sessionSeq) return this.currentRoomCode ?? fallbackCode;

      if (res.kind === 'ok' && res.data.roomCode) {
        this.localPeerId = res.data.peerId ?? cloudPeerId;
        this.currentRoomCode = normalizeRoomCode(res.data.roomCode);
        this.cloudLastActivityAt = Date.now();
        this.applyCloudSnapshot(res.data, true);
        this.setupBroadcastChannel(this.currentRoomCode);
        this.persistCurrentSession();
        this.emitStatus();
        this.scheduleCloudPoll(token);
        return this.currentRoomCode;
      }

      if (res.kind !== 'unavailable') {
        this.status = 'error';
        this.transportDetail = 'Could not create cloud room';
        this.errorMessage =
          res.kind === 'network_error'
            ? 'Could not reach the sync server. Check internet access and tap Reconnect.'
            : res.kind === 'ok'
              ? 'Sync server returned an incomplete room response.'
              : res.error;
        this.emitStatus();
        return this.currentRoomCode ?? fallbackCode;
      }
      // If `/api/room` is absent (local Vite dev without API), fall through to WebRTC!
    }

    // 2. Fallback: PeerJS WebRTC + BroadcastChannel
    this.transportKind = 'webrtc';
    const hostPeerId = peerIdFromRoomCode(fallbackCode);
    this.localPeerId = hostPeerId;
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
    this.emitStatus();

    this.setupBroadcastChannel(fallbackCode);
    await this.initHostPeer(token);
    return this.currentRoomCode ?? fallbackCode;
  }

  // ---------------------------------------------------------------------------
  // Join Room (Cloud-first with WebRTC fallback)
  // ---------------------------------------------------------------------------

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
    const seatIndex = options.seatIndex ?? null;
    const label = trimmedNickname || options.label || 'Guest';

    this.role = 'guest';
    this.status = 'connecting';
    this.currentRoomCode = code;
    this.localPeerId = guestId;
    this.localSeatIndex = seatIndex;
    this.localCustomNickname = trimmedNickname;
    this.localLabel = label;
    this.revision = 0;
    this.errorMessage = null;
    this.guestEverConnected = false;
    this.viaBroadcastChannel = false;
    this.cloudConsecutiveFailures = 0;
    this.cloudNeedsJoinSync = false;
    this.pendingCloudState = null;
    this.peers.clear();
    this.transportDetail = `Connecting to room ${code}...`;
    this.emitStatus();

    // 1. Try Cloud Room Sync API first (works across cellular 4G/5G & different Wi-Fi!)
    if (this.cloudEnabled && this.fetchImpl) {
      this.transportKind = 'cloud';
      const res = await this.cloudPost({
        action: 'join',
        code,
        peerId: guestId,
        seatIndex,
        label,
        nickname: trimmedNickname,
      });

      if (token !== this.sessionSeq) return;

      if (res.kind === 'ok' && res.data.exists) {
        this.cloudLastActivityAt = Date.now();
        this.applyCloudSnapshot(res.data, true);
        this.setupBroadcastChannel(code);
        this.persistCurrentSession();
        this.emitStatus();
        this.scheduleCloudPoll(token);
        return;
      }

      if (res.kind === 'not_found' || res.kind === 'bad_request') {
        this.status = 'error';
        this.transportDetail = `Room ${code} not found`;
        this.errorMessage = res.error;
        this.emitStatus();
        return;
      }

      if (res.kind !== 'unavailable') {
        this.status = 'error';
        this.transportDetail = 'Could not reach room sync server';
        this.errorMessage =
          res.kind === 'network_error'
            ? 'Could not reach the sync server. Check your internet connection and tap Retry.'
            : res.kind === 'ok'
              ? `Room "${code}" not found.`
              : res.error;
        this.emitStatus();
        return;
      }
      // Fall through to WebRTC only when `/api/room` does not exist on this host
    }

    // 2. Fallback: PeerJS WebRTC + BroadcastChannel
    this.transportKind = 'webrtc';
    this.setupBroadcastChannel(code);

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

  // ---------------------------------------------------------------------------
  // Retry Connection
  // ---------------------------------------------------------------------------

  retryConnection(): void {
    if (this.role === 'none' || !this.currentRoomCode) return;

    if (this.transportKind === 'cloud') {
      const token = ++this.sessionSeq;
      this.clearCloudPollTimer();
      this.cloudConsecutiveFailures = 0;
      this.errorMessage = null;
      this.status = 'connecting';
      this.transportDetail = `Connecting to room ${this.currentRoomCode}...`;
      this.emitStatus();

      if (this.role === 'host' && this.revision <= 1 && this.latestState && !this.getSavedSession()) {
        // Initial host creation failed before cloud room existed — recreate it
        void (async () => {
          const res = await this.cloudPost({
            action: 'create',
            preferredCode: this.currentRoomCode ?? undefined,
            peerId: this.localPeerId,
            seatIndex: this.localSeatIndex,
            label: this.localLabel,
            nickname: this.localCustomNickname,
            state: this.latestState,
          });
          if (token !== this.sessionSeq) return;
          if (res.kind === 'ok') {
            this.cloudLastActivityAt = Date.now();
            this.applyCloudSnapshot(res.data, true);
            this.persistCurrentSession();
            this.emitStatus();
            this.scheduleCloudPoll(token);
          } else {
            this.status = 'error';
            this.errorMessage =
              res.kind === 'network_error'
                ? 'Could not reach the sync server. Check internet access and tap Reconnect.'
                : res.kind === 'unavailable'
                  ? 'Cloud sync endpoint unavailable.'
                  : res.error;
            this.emitStatus();
          }
        })();
        return;
      }

      // Re-join existing cloud room
      void (async () => {
        const res = await this.cloudPost({
          action: 'join',
          code: this.currentRoomCode,
          peerId: this.localPeerId,
          seatIndex: this.localSeatIndex,
          label: this.localLabel,
          nickname: this.localCustomNickname,
          role: this.role,
        });
        if (token !== this.sessionSeq) return;
        if (res.kind === 'ok') {
          this.cloudNeedsJoinSync = false;
          this.cloudLastActivityAt = Date.now();
          this.applyCloudSnapshot(res.data, true);
          this.persistCurrentSession();
          this.emitStatus();
          this.scheduleCloudPoll(token);
        } else {
          this.status = 'error';
          this.errorMessage =
            res.kind === 'network_error'
              ? 'Still offline. Check your internet connection and tap Retry.'
              : res.kind === 'unavailable'
                ? 'Cloud sync endpoint unavailable.'
                : res.error;
          this.emitStatus();
        }
      })();
      return;
    }

    if (this.role === 'host') {
      const token = ++this.sessionSeq;
      this.hostReconnectAttempts = 0;
      this.hostCodeFixed = true;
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

  // ---------------------------------------------------------------------------
  // Seat Claims, Nicknames, State Publishing, and Explicit Leave
  // ---------------------------------------------------------------------------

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

    if (this.transportKind === 'cloud' && this.role !== 'none' && this.currentRoomCode) {
      const token = this.sessionSeq;
      this.cloudWriteSeq += 1;
      this.cloudLastActivityAt = Date.now();

      // Optimistic local update for zero-latency feel
      const existing = this.peers.get(this.localPeerId);
      this.peers.set(this.localPeerId, {
        peerId: this.localPeerId,
        label: resolvedLabel,
        seatIndex,
        role: existing?.role ?? (this.role === 'host' ? 'host' : 'guest'),
        joinedAt: existing?.joinedAt ?? Date.now(),
        hasCustomNickname,
      });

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
          this.emitRemoteState(nextState);
        }
      }

      this.persistCurrentSession();
      this.emitStatus();

      void (async () => {
        const res = await this.cloudPost({
          action: 'claim_seat',
          code: this.currentRoomCode,
          peerId: this.localPeerId,
          seatIndex,
          label: resolvedLabel,
          nickname: this.localCustomNickname,
        });
        if (token !== this.sessionSeq) return;
        if (res.kind === 'ok') {
          this.applyCloudSnapshot(res.data, false);
          this.persistCurrentSession();
          this.emitStatus();
          // Also notify same-device tabs instantaneously
          if (this.latestState) {
            try {
              this.broadcastChannel?.postMessage({
                type: 'state_sync',
                revision: this.revision,
                senderId: this.localPeerId,
                state: this.latestState,
                peers: Array.from(this.peers.values()),
              } satisfies SyncMessage);
            } catch {
              // ignore
            }
          }
        } else if (res.kind === 'not_found') {
          this.handleCloudRoomExpired(res.error);
        } else {
          this.handleCloudSoftFailure();
        }
      })();
      return;
    }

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

    if (this.transportKind === 'cloud' && this.currentRoomCode) {
      this.cloudWriteSeq += 1;
      this.cloudLastActivityAt = Date.now();
      this.syncPeerLabelsFromState(state);
      this.pendingCloudState = state;

      // Instant same-device tab notification
      try {
        this.broadcastChannel?.postMessage({
          type: 'state_sync',
          revision: this.revision + 1,
          senderId: this.localPeerId,
          state,
          peers: Array.from(this.peers.values()),
        } satisfies SyncMessage);
      } catch {
        // ignore
      }

      this.emitStatus();
      void this.flushPendingCloudWrite(this.sessionSeq);
      return;
    }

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
    if (this.role !== 'none' && this.currentRoomCode) {
      if (this.transportKind === 'cloud') {
        const leavingCode = this.currentRoomCode;
        const leavingPeerId = this.localPeerId;
        void this.cloudPost({
          action: 'leave',
          code: leavingCode,
          peerId: leavingPeerId,
        });
      } else {
        this.sendToAllConnections({ type: 'leave', peerId: this.localPeerId });
      }
    }

    this.resetToIdle(true);
  }

  // ---------------------------------------------------------------------------
  // WebRTC Fallback Implementation (used only when `/api/room` is unavailable)
  // ---------------------------------------------------------------------------

  private async initHostPeer(token: number): Promise<void> {
    if (token !== this.sessionSeq || this.role !== 'host' || !this.currentRoomCode) return;

    this.clearTimers();
    const code = this.currentRoomCode;
    const hostPeerId = peerIdFromRoomCode(code);

    try {
      const Peer = await loadPeerConstructor();
      if (token !== this.sessionSeq || this.role !== 'host') return;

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
        this.transportDetail = 'Sync server paused — reconnecting...';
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

        if (
          this.hostSignalingOpen &&
          !peer.disconnected &&
          !peer.destroyed &&
          (errType === 'peer-unavailable' || errType === 'webrtc')
        ) {
          this.errorMessage = `A player had trouble connecting (${err.message}). Have them tap Retry.`;
          this.emitStatus();
          return;
        }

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
      this.transportDetail = 'Sync server offline';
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
      if (!this.hostConnections.has(conn.peer)) {
        this.hostConnections.set(conn.peer, conn);
      }
      this.handleIncomingMessage(msg, conn);
    });

    conn.on('close', cleanup);
    conn.on('error', () => cleanup());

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

  private async attemptGuestJoin(token: number, attempt: number): Promise<void> {
    if (token !== this.sessionSeq || this.role !== 'guest' || !this.currentRoomCode) return;

    this.clearTimers();
    const code = this.currentRoomCode;
    const hostPeerId = peerIdFromRoomCode(code);

    this.destroyPeerOnly();

    if (attempt > 1) {
      this.localPeerId = createGuestPeerId(code);
    }
    const guestId = this.localPeerId;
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
        this.errorMessage = `Room "${code}" not found. Double-check the room code and tap Retry.`;
      } else if (reason === 'ice-failed' || reason === 'timeout') {
        this.transportDetail = 'Direct peer connection timed out';
        this.errorMessage = 'Could not establish a peer connection. Check internet and tap Retry.';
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
    // In Cloud Sync mode, BroadcastChannel gives instant 0ms sync between tabs on the same phone
    if (this.transportKind === 'cloud') {
      if (msg.type === 'state_sync' && msg.senderId !== this.localPeerId) {
        if (msg.revision > this.revision) {
          this.revision = msg.revision;
          this.peers.clear();
          for (const p of msg.peers) this.peers.set(p.peerId, p);
          this.emitRemoteState(msg.state);
          this.emitStatus();
        }
      }
      return;
    }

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

        if (this.latestState) {
          const syncMsg: SyncMessage = {
            type: 'state_sync',
            revision: this.revision,
            senderId: this.localPeerId,
            state: this.latestState,
            peers: Array.from(this.peers.values()),
          };
          if (stateUpdated) {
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
