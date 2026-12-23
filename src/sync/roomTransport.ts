import type { DataConnection, Peer as PeerInstance } from 'peerjs';
import type { GameState } from '../engine/gameState';
import type { SyncMode, SyncTransport } from '../store/interfaces';
import {
  generateRoomCode,
  isValidSyncMessage,
  normalizeRoomCode,
  peerIdFromRoomCode,
  shouldAcceptStateUpdate,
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
  localSeatIndex: number | null;
  peers: RoomPeerInfo[];
  revision: number;
  errorMessage: string | null;
  transportDetail: string;
}

type StatusListener = (snapshot: RoomStatusSnapshot) => void;
type StateListener = (state: GameState) => void;

/**
 * Multi-Phone Table Room Sync Manager implementing `SyncTransport`.
 *
 * Uses PeerJS WebRTC DataChannels for cross-phone sync (4-letter Room Code + QR Join)
 * AND a simultaneous same-origin BroadcastChannel bridge so multi-tab local sessions
 * sync instantaneously with zero latency even offline.
 */
export class RoomSyncManager implements SyncTransport {
  private peer: PeerInstance | null = null;
  private hostConnections = new Map<string, DataConnection>();
  private guestConnection: DataConnection | null = null;
  private broadcastChannel: BroadcastChannel | null = null;

  private role: RoomRole = 'none';
  private status: RoomConnectionStatus = 'idle';
  private currentRoomCode: string | null = null;
  private localPeerId = `local_${Math.random().toString(36).slice(2, 10)}`;
  private localLabel = 'Player';
  private localSeatIndex: number | null = 0;
  private peers = new Map<string, RoomPeerInfo>();
  private revision = 0;
  private latestState: GameState | null = null;
  private errorMessage: string | null = null;
  private transportDetail = 'Local device only';

  private stateListeners = new Set<StateListener>();
  private statusListeners = new Set<StatusListener>();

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

  private emitStatus(): void {
    const snap = this.getSnapshot();
    for (const l of this.statusListeners) l(snap);
  }

  private emitRemoteState(state: GameState): void {
    this.latestState = state;
    for (const l of this.stateListeners) l(state);
  }

  private setupBroadcastChannel(roomCode: string): void {
    this.broadcastChannel?.close();
    if (typeof BroadcastChannel === 'undefined') return;
    const ch = new BroadcastChannel(`riichi-taku-room-${roomCode}`);
    ch.onmessage = (event) => {
      if (!isValidSyncMessage(event.data)) return;
      this.handleIncomingMessage(event.data, null);
    };
    this.broadcastChannel = ch;
  }

  private sendToAllConnections(msg: SyncMessage): void {
    this.broadcastChannel?.postMessage(msg);
    if (this.role === 'host') {
      for (const conn of this.hostConnections.values()) {
        if (conn.open) conn.send(msg);
      }
    } else if (this.role === 'guest' && this.guestConnection?.open) {
      this.guestConnection.send(msg);
    }
  }

  async hostRoom(
    initialState: GameState,
    options: { preferredCode?: string; seatIndex?: number | null; label?: string } = {}
  ): Promise<string> {
    this.leaveRoom();

    const code = options.preferredCode ? normalizeRoomCode(options.preferredCode) : generateRoomCode(4);
    const hostPeerId = peerIdFromRoomCode(code);

    this.role = 'host';
    this.status = 'connecting';
    this.currentRoomCode = code;
    this.localPeerId = hostPeerId;
    this.localSeatIndex = options.seatIndex ?? 0;
    this.localLabel =
      options.label ??
      (this.localSeatIndex !== null ? initialState.players[this.localSeatIndex]?.name : 'Host') ??
      'Host';
    this.revision = 1;
    this.latestState = initialState;
    this.errorMessage = null;
    this.peers.clear();
    this.peers.set(hostPeerId, {
      peerId: hostPeerId,
      label: this.localLabel,
      seatIndex: this.localSeatIndex,
      role: 'host',
      joinedAt: Date.now(),
    });
    this.transportDetail = 'Starting WebRTC room...';
    this.emitStatus();

    // Always enable same-device BroadcastChannel immediately
    this.setupBroadcastChannel(code);

    try {
      const { Peer } = await import('peerjs');
      const peer = new Peer(hostPeerId, { debug: 0 });
      this.peer = peer;

      peer.on('open', () => {
        this.status = 'hosting';
        this.errorMessage = null;
        this.transportDetail = 'WebRTC Peer-to-Peer active (ready for phones)';
        this.emitStatus();
      });

      peer.on('connection', (conn) => {
        conn.on('open', () => {
          this.hostConnections.set(conn.peer, conn);
          if (this.latestState) {
            conn.send({
              type: 'state_sync',
              revision: this.revision,
              senderId: this.localPeerId,
              state: this.latestState,
              peers: Array.from(this.peers.values()),
            } satisfies SyncMessage);
          }
        });

        conn.on('data', (raw) => {
          if (!isValidSyncMessage(raw)) return;
          this.handleIncomingMessage(raw, conn);
        });

        conn.on('close', () => {
          this.hostConnections.delete(conn.peer);
          this.peers.delete(conn.peer);
          this.broadcastPeerList();
          this.emitStatus();
        });
      });

      peer.on('error', (err) => {
        // Keep local BroadcastChannel hosting alive even if cloud PeerJS signaling is offline
        this.status = 'hosting';
        this.transportDetail = 'Local browser sync active (WebRTC signaling offline)';
        this.errorMessage = `WebRTC notice: ${err.message}`;
        this.emitStatus();
      });
    } catch (err) {
      this.status = 'hosting';
      this.transportDetail = 'Local browser sync active';
      this.errorMessage = err instanceof Error ? err.message : 'WebRTC unavailable';
      this.emitStatus();
    }

    return code;
  }

  async joinRoom(
    rawRoomCode: string,
    options: { seatIndex?: number | null; label?: string } = {}
  ): Promise<void> {
    this.leaveRoom();

    const code = normalizeRoomCode(rawRoomCode);
    const hostPeerId = peerIdFromRoomCode(code);
    const guestId = `guest_${code}_${Math.random().toString(36).slice(2, 8)}`;

    this.role = 'guest';
    this.status = 'connecting';
    this.currentRoomCode = code;
    this.localPeerId = guestId;
    this.localSeatIndex = options.seatIndex ?? null;
    this.localLabel = options.label ?? 'Guest';
    this.revision = 0;
    this.errorMessage = null;
    this.peers.clear();
    this.transportDetail = `Connecting to room ${code}...`;
    this.emitStatus();

    this.setupBroadcastChannel(code);

    // Announce immediately over local BroadcastChannel in case Host is on same device
    this.broadcastChannel?.postMessage({
      type: 'hello',
      peerId: guestId,
      label: this.localLabel,
      seatIndex: this.localSeatIndex,
    } satisfies SyncMessage);

    try {
      const { Peer } = await import('peerjs');
      const peer = new Peer(guestId, { debug: 0 });
      this.peer = peer;

      peer.on('open', () => {
        const conn = peer.connect(hostPeerId, { reliable: true });
        this.guestConnection = conn;

        conn.on('open', () => {
          this.status = 'connected';
          this.errorMessage = null;
          this.transportDetail = `Connected to table ${code} via WebRTC`;
          conn.send({
            type: 'hello',
            peerId: guestId,
            label: this.localLabel,
            seatIndex: this.localSeatIndex,
          } satisfies SyncMessage);
          this.emitStatus();
        });

        conn.on('data', (raw) => {
          if (!isValidSyncMessage(raw)) return;
          this.handleIncomingMessage(raw, conn);
        });

        conn.on('close', () => {
          if (this.role === 'guest') {
            this.status = 'error';
            this.errorMessage = 'Disconnected from table host.';
            this.emitStatus();
          }
        });

        conn.on('error', (err) => {
          this.status = 'error';
          this.errorMessage = `Connection error: ${err.message}`;
          this.emitStatus();
        });
      });

      peer.on('error', (err) => {
        if (this.status !== 'connected') {
          this.status = 'error';
          this.errorMessage =
            err.type === 'peer-unavailable'
              ? `Room "${code}" not found. Check the code on the host's screen.`
              : `Sync error: ${err.message}`;
          this.emitStatus();
        }
      });
    } catch (err) {
      this.status = 'error';
      this.errorMessage = err instanceof Error ? err.message : 'Failed to connect.';
      this.emitStatus();
    }
  }

  claimSeat(seatIndex: number | null, label: string): void {
    this.localSeatIndex = seatIndex;
    this.localLabel = label;

    if (this.role === 'host') {
      const existing = this.peers.get(this.localPeerId);
      if (existing) {
        this.peers.set(this.localPeerId, { ...existing, seatIndex, label });
      }
      this.broadcastPeerList();
      this.emitStatus();
    } else if (this.role === 'guest') {
      this.sendToAllConnections({
        type: 'seat_claim',
        peerId: this.localPeerId,
        label,
        seatIndex,
      });
      this.emitStatus();
    }
  }

  publishState(state: GameState): void {
    this.latestState = state;
    if (this.role === 'none') return;

    this.revision += 1;

    if (this.role === 'host') {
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
      const msg: SyncMessage = {
        type: 'state_propose',
        revision: this.revision,
        senderId: this.localPeerId,
        state,
      };
      this.sendToAllConnections(msg);
      this.emitStatus();
    }
  }

  leaveRoom(): void {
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

    this.broadcastChannel?.close();
    this.broadcastChannel = null;

    this.role = 'none';
    this.status = 'idle';
    this.currentRoomCode = null;
    this.peers.clear();
    this.revision = 0;
    this.errorMessage = null;
    this.transportDetail = 'Local device only';
    this.emitStatus();
  }

  private broadcastPeerList(): void {
    if (this.role !== 'host') return;
    this.sendToAllConnections({
      type: 'peer_list',
      peers: Array.from(this.peers.values()),
    });
  }

  private handleIncomingMessage(msg: SyncMessage, sourceConn: DataConnection | null): void {
    if (this.role === 'host') {
      if (msg.type === 'hello' || msg.type === 'seat_claim') {
        this.peers.set(msg.peerId, {
          peerId: msg.peerId,
          label: msg.label,
          seatIndex: msg.seatIndex,
          role: 'guest',
          joinedAt: this.peers.get(msg.peerId)?.joinedAt ?? Date.now(),
        });

        // Send full authoritative state + updated peer list
        if (this.latestState) {
          const syncMsg: SyncMessage = {
            type: 'state_sync',
            revision: this.revision,
            senderId: this.localPeerId,
            state: this.latestState,
            peers: Array.from(this.peers.values()),
          };
          if (sourceConn?.open) sourceConn.send(syncMsg);
          this.broadcastChannel?.postMessage(syncMsg);
        }
        this.broadcastPeerList();
        this.emitStatus();
      } else if (msg.type === 'state_propose') {
        if (msg.senderId === this.localPeerId) return;
        // Host accepts guest action, bumps authoritative revision, and fans out to all phones
        this.revision = Math.max(this.revision, msg.revision) + 1;
        this.latestState = msg.state;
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
        this.peers.clear();
        for (const p of msg.peers) this.peers.set(p.peerId, p);
        if (this.status !== 'connected') {
          this.status = 'connected';
          this.errorMessage = null;
          this.transportDetail = `Connected to table ${this.currentRoomCode}`;
        }
        if (shouldAcceptStateUpdate(this.revision, msg.revision, msg.senderId, this.localPeerId)) {
          this.revision = msg.revision;
          this.emitRemoteState(msg.state);
        }
        this.emitStatus();
      } else if (msg.type === 'peer_list') {
        this.peers.clear();
        for (const p of msg.peers) this.peers.set(p.peerId, p);
        this.emitStatus();
      }
    }
  }
}

export const sharedRoomSync = new RoomSyncManager();
