import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Link2,
  LogOut,
  Radio,
  ShieldCheck,
  Smartphone,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import { getPlayerSeatWind, type GameState } from '../../engine/gameState';
import { WIND_KANJI, WIND_LABEL } from '../../engine/tiles';
import { buildRoomJoinUrl, isValidRoomCode, normalizeRoomCode } from '../../sync/roomProtocol';
import type { RoomStatusSnapshot } from '../../sync/roomTransport';

interface RoomSyncModalProps {
  game: GameState;
  roomStatus: RoomStatusSnapshot;
  mySeatIndex: number;
  initialJoinCode?: string | null;
  onHostRoom: (seatIndex: number | null) => Promise<string>;
  onJoinRoom: (roomCode: string, seatIndex: number | null) => Promise<void>;
  onClaimSeat: (seatIndex: number | null) => void;
  onSyncMyHandSeat: (seatIndex: number) => void;
  onLeaveRoom: () => void;
  onClose: () => void;
}

export const RoomSyncModal: React.FC<RoomSyncModalProps> = ({
  game,
  roomStatus,
  mySeatIndex,
  initialJoinCode,
  onHostRoom,
  onJoinRoom,
  onClaimSeat,
  onSyncMyHandSeat,
  onLeaveRoom,
  onClose,
}) => {
  const [joinCode, setJoinCode] = useState(initialJoinCode ?? '');
  const [selectedSeat, setSelectedSeat] = useState<number>(mySeatIndex);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedType, setCopiedType] = useState<'code' | 'link' | null>(null);
  const [busy, setBusy] = useState(false);

  const isActive = roomStatus.role !== 'none' && roomStatus.roomCode !== null;
  const joinUrl = roomStatus.roomCode ? buildRoomJoinUrl(roomStatus.roomCode) : '';

  useEffect(() => {
    if (!joinUrl) {
      setQrDataUrl('');
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(joinUrl, {
      width: 220,
      margin: 2,
      color: { dark: '#0b211a', light: '#fbf7ec' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [joinUrl]);

  const handleCopy = async (text: string, kind: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedType(kind);
      window.setTimeout(() => setCopiedType(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleStartHost = async () => {
    setBusy(true);
    try {
      await onHostRoom(selectedSeat);
      onSyncMyHandSeat(selectedSeat);
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidRoomCode(joinCode)) return;
    setBusy(true);
    try {
      await onJoinRoom(joinCode, selectedSeat);
      onSyncMyHandSeat(selectedSeat);
    } finally {
      setBusy(false);
    }
  };

  const handleSwitchSeat = (seatIdx: number) => {
    setSelectedSeat(seatIdx);
    onClaimSeat(seatIdx);
    onSyncMyHandSeat(seatIdx);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-5 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-[#d4a84b]/45 bg-[#0c221a] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 bg-[#081913] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-300 border border-emerald-400/35">
              <Wifi className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-[#f7f3e8]">Multi-Phone Table Sync</h2>
              <p className="text-[11px] text-emerald-200/65">
                Sync scores, winds, Riichi & Honba live across all 4 phones.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-emerald-200/70 hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Privacy assurance pill */}
          <div className="flex items-start gap-2.5 rounded-2xl border border-emerald-400/25 bg-emerald-950/40 p-3 text-xs text-emerald-100/85">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
            <span>
              <strong>Private Hands Guaranteed:</strong> Only shared table state (scores, winds,
              dealer, Riichi sticks, Dora, and round log) syncs. Your <strong>My Hand</strong> rack
              & camera scans stay 100% private on your phone.
            </span>
          </div>

          {!isActive ? (
            <div className="space-y-4">
              {/* Seat selection before hosting or joining */}
              <div>
                <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-[#f3c969]">
                  Select Your Seat at the Table
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {game.players.map((p, idx) => {
                    const wind = getPlayerSeatWind(game, idx);
                    const active = selectedSeat === idx;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setSelectedSeat(idx)}
                        className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs font-bold transition-all ${
                          active
                            ? 'border-[#d4a84b] bg-[#d4a84b]/20 text-[#f7d98b]'
                            : 'border-white/10 bg-[#081a14] text-emerald-100/75 hover:border-white/25'
                        }`}
                      >
                        <span className="font-jp text-base">{WIND_KANJI[wind]}</span>
                        <div className="min-w-0">
                          <div className="truncate">{p.name}</div>
                          <div className="text-[10px] font-normal text-emerald-200/55">
                            {WIND_LABEL[wind]} Seat
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Option 1: Host */}
              <div className="rounded-2xl border border-[#d4a84b]/35 bg-[#091c15] p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-sm font-extrabold text-[#f7f3e8]">
                  <Radio className="h-4 w-4 text-[#f3c969]" />
                  Host a New Synced Table
                </div>
                <p className="text-xs text-emerald-200/65">
                  Generates a 4-character Room Code and scannable QR code for the other 3 players to
                  join your current match immediately.
                </p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleStartHost}
                  className="w-full rounded-xl bg-gradient-to-b from-[#e4bc5d] to-[#c49231] py-2.5 text-sm font-extrabold text-[#091c15] shadow hover:brightness-110 disabled:opacity-45"
                >
                  {busy ? 'Creating Room...' : 'Create Room & QR Code'}
                </button>
              </div>

              {/* Option 2: Join */}
              <form
                onSubmit={handleJoin}
                className="rounded-2xl border border-white/12 bg-[#091c15] p-4 space-y-3"
              >
                <div className="flex items-center gap-2 text-sm font-extrabold text-[#f7f3e8]">
                  <Smartphone className="h-4 w-4 text-emerald-300" />
                  Join a Table with Room Code
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={joinCode}
                    onChange={(e) => setJoinCode(normalizeRoomCode(e.target.value))}
                    placeholder="e.g. K7P2"
                    maxLength={6}
                    className="w-36 rounded-xl border border-white/15 bg-[#0d271e] px-3.5 py-2.5 text-center font-mono text-lg font-black uppercase tracking-[0.25em] text-[#f7d98b] outline-none focus:border-[#d4a84b]"
                  />
                  <button
                    type="submit"
                    disabled={!isValidRoomCode(joinCode) || busy}
                    className="flex-1 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-extrabold text-[#071c14] hover:bg-emerald-400 disabled:opacity-35"
                  >
                    {busy ? 'Joining...' : 'Join Room'}
                  </button>
                </div>
              </form>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Active Room Card + QR */}
              <div className="rounded-2xl border border-[#d4a84b]/40 bg-[#081a14] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`h-2.5 w-2.5 rounded-full ${
                          roomStatus.status === 'hosting' || roomStatus.status === 'connected'
                            ? 'bg-emerald-400 animate-pulse'
                            : roomStatus.status === 'connecting'
                              ? 'bg-amber-400 animate-pulse'
                              : 'bg-rose-400'
                        }`}
                      />
                      <span className="text-xs font-bold uppercase tracking-wider text-emerald-200/75">
                        {roomStatus.role === 'host' ? 'Hosting Room' : 'Joined Room'}
                      </span>
                    </div>
                    <div className="mt-1 font-mono text-3xl font-black tracking-[0.22em] text-[#f3c969]">
                      {roomStatus.roomCode}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleCopy(roomStatus.roomCode ?? '', 'code')}
                      className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-bold text-emerald-100 hover:bg-white/10"
                    >
                      {copiedType === 'code' ? (
                        <Check className="h-3.5 w-3.5 text-emerald-300" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      Code
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopy(joinUrl, 'link')}
                      className="inline-flex items-center gap-1 rounded-xl border border-[#d4a84b]/35 bg-[#d4a84b]/15 px-2.5 py-1.5 text-xs font-bold text-[#f3c969] hover:bg-[#d4a84b]/25"
                    >
                      {copiedType === 'link' ? (
                        <Check className="h-3.5 w-3.5 text-emerald-300" />
                      ) : (
                        <Link2 className="h-3.5 w-3.5" />
                      )}
                      Invite Link
                    </button>
                  </div>
                </div>

                <div className="mt-1 text-[11px] text-emerald-200/65">
                  {roomStatus.transportDetail}
                </div>

                {roomStatus.errorMessage && (
                  <div className="mt-2 rounded-xl border border-amber-400/35 bg-amber-950/40 px-3 py-2 text-xs text-amber-200">
                    {roomStatus.errorMessage}
                  </div>
                )}

                {/* Scannable QR Code */}
                {qrDataUrl && (
                  <div className="mt-4 flex flex-col items-center rounded-2xl border border-white/10 bg-[#0d271e]/70 p-3.5">
                    <img
                      src={qrDataUrl}
                      alt={`QR Code for room ${roomStatus.roomCode}`}
                      className="h-44 w-44 rounded-xl border-4 border-[#fbf7ec] shadow-lg"
                    />
                    <p className="mt-2 text-center text-[11px] text-emerald-200/70">
                      Other players scan this QR code with their phone camera to join room{' '}
                      <strong className="font-mono text-[#f3c969]">{roomStatus.roomCode}</strong>.
                    </p>
                  </div>
                )}
              </div>

              {/* Connected Phones Roster */}
              <div className="rounded-2xl border border-white/12 bg-[#091c15] p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#f3c969]">
                    <Users className="h-3.5 w-3.5" />
                    Connected Devices ({Math.max(1, roomStatus.peers.length)})
                  </span>
                  <span className="text-[10px] font-mono text-emerald-200/50">
                    Rev #{roomStatus.revision}
                  </span>
                </div>

                <div className="space-y-1.5">
                  {roomStatus.peers.map((peer) => {
                    const isSelf = peer.peerId === roomStatus.localPeerId;
                    const seatWind =
                      peer.seatIndex !== null ? getPlayerSeatWind(game, peer.seatIndex) : null;
                    return (
                      <div
                        key={peer.peerId}
                        className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <span className="h-2 w-2 rounded-full bg-emerald-400" />
                          <span className="font-bold text-[#f7f3e8]">{peer.label}</span>
                          {isSelf && (
                            <span className="rounded bg-[#d4a84b]/25 px-1.5 py-0.5 text-[9px] font-bold text-[#f3c969]">
                              You
                            </span>
                          )}
                          {peer.role === 'host' && (
                            <span className="rounded bg-white/10 px-1.5 py-0.5 text-[9px] font-bold uppercase text-emerald-200">
                              Host
                            </span>
                          )}
                        </div>
                        <span className="font-jp text-xs font-bold text-emerald-200/80">
                          {seatWind ? `${WIND_KANJI[seatWind]} ${WIND_LABEL[seatWind]}` : 'Spectator'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Switch My Seat */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-200/65">
                  My Active Seat (syncs My Hand Wind)
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {game.players.map((p, idx) => {
                    const w = getPlayerSeatWind(game, idx);
                    const active = roomStatus.localSeatIndex === idx;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handleSwitchSeat(idx)}
                        className={`rounded-xl border py-1.5 text-center text-xs font-bold ${
                          active
                            ? 'border-[#d4a84b] bg-[#d4a84b]/25 text-[#f7d98b]'
                            : 'border-white/10 bg-[#081a14] text-emerald-100/75 hover:bg-white/10'
                        }`}
                      >
                        <div className="font-jp text-sm">{WIND_KANJI[w]}</div>
                        <div className="truncate px-1 text-[10px]">{p.name}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-white/10 bg-[#081913] px-5 py-3.5">
          {isActive ? (
            <button
              type="button"
              onClick={onLeaveRoom}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-400/40 bg-rose-500/15 px-3.5 py-2 text-xs font-bold text-rose-200 hover:bg-rose-500/25"
            >
              <LogOut className="h-3.5 w-3.5" />
              Leave Room
            </button>
          ) : (
            <div />
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-[#d4a84b] px-5 py-2 text-xs sm:text-sm font-extrabold text-[#091c15] hover:bg-[#e1ba62]"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
