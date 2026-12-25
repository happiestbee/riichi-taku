import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  Check,
  Copy,
  Link2,
  LogOut,
  Radio,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sun,
  User,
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
  myNickname: string;
  isSoloSeatMode: boolean;
  keepAwakeEnabled: boolean;
  keepAwakeActive: boolean;
  keepAwakeSupported: boolean;
  initialJoinCode?: string | null;
  onHostRoom: (seatIndex: number | null, nickname?: string) => Promise<string>;
  onJoinRoom: (roomCode: string, seatIndex: number | null, nickname?: string) => Promise<void>;
  onClaimSeat: (seatIndex: number | null, nickname?: string) => void;
  onUpdateNickname: (nickname: string) => void;
  onRetryConnection: () => void;
  onToggleSoloSeatMode: () => void;
  onToggleKeepAwake: () => void;
  onSyncMyHandSeat: (seatIndex: number) => void;
  onLeaveRoom: () => void;
  onClose: () => void;
}

async function copyTextWithFallback(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy textarea copy (needed on HTTP LAN origins & some mobile WebViews)
    }
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export const RoomSyncModal: React.FC<RoomSyncModalProps> = ({
  game,
  roomStatus,
  mySeatIndex,
  myNickname,
  isSoloSeatMode,
  keepAwakeEnabled,
  keepAwakeActive,
  keepAwakeSupported,
  initialJoinCode,
  onHostRoom,
  onJoinRoom,
  onClaimSeat,
  onUpdateNickname,
  onRetryConnection,
  onToggleSoloSeatMode,
  onToggleKeepAwake,
  onSyncMyHandSeat,
  onLeaveRoom,
  onClose,
}) => {
  const [joinCode, setJoinCode] = useState(initialJoinCode ?? '');
  const [selectedSeat, setSelectedSeat] = useState<number>(mySeatIndex);
  const [nicknameDraft, setNicknameDraft] = useState<string>(myNickname);
  const [nicknameSaved, setNicknameSaved] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedType, setCopiedType] = useState<'code' | 'link' | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (initialJoinCode) {
      setJoinCode(normalizeRoomCode(initialJoinCode));
    }
  }, [initialJoinCode]);

  useEffect(() => {
    if (roomStatus.localSeatIndex !== null && roomStatus.role !== 'none') {
      setSelectedSeat(roomStatus.localSeatIndex);
    } else {
      setSelectedSeat(mySeatIndex);
    }
  }, [roomStatus.localSeatIndex, roomStatus.role, mySeatIndex]);

  useEffect(() => {
    setNicknameDraft(myNickname);
  }, [myNickname]);

  const isActive = roomStatus.role !== 'none' && roomStatus.roomCode !== null;
  const isHealthy = roomStatus.status === 'hosting' || roomStatus.status === 'connected';
  const showQrCode =
    Boolean(qrDataUrl) &&
    ((roomStatus.role === 'host' && roomStatus.status !== 'error') ||
      (roomStatus.role === 'guest' && roomStatus.status === 'connected'));
  const showRosterAndSeats = roomStatus.role === 'host' || roomStatus.status === 'connected';
  const joinUrl = roomStatus.roomCode ? buildRoomJoinUrl(roomStatus.roomCode) : '';

  const activeSeatIdx =
    roomStatus.role !== 'none' && roomStatus.localSeatIndex !== null
      ? roomStatus.localSeatIndex
      : selectedSeat;
  const activeSeatWind = getPlayerSeatWind(game, activeSeatIdx);
  const previewDisplayName =
    nicknameDraft.trim() || game.players[activeSeatIdx]?.name || `Seat ${activeSeatIdx + 1}`;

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
    const ok = await copyTextWithFallback(text);
    if (ok) {
      setCopiedType(kind);
      window.setTimeout(() => setCopiedType(null), 1800);
    }
  };

  const handleStartHost = async () => {
    setBusy(true);
    try {
      await onHostRoom(selectedSeat, nicknameDraft);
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
      await onJoinRoom(joinCode, selectedSeat, nicknameDraft);
      onSyncMyHandSeat(selectedSeat);
    } finally {
      setBusy(false);
    }
  };

  const handleSwitchSeat = (seatIdx: number) => {
    setSelectedSeat(seatIdx);
    onClaimSeat(seatIdx, nicknameDraft);
    onSyncMyHandSeat(seatIdx);
  };

  const handleSaveNickname = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateNickname(nicknameDraft);
    setNicknameSaved(true);
    window.setTimeout(() => setNicknameSaved(false), 1600);
  };

  const joinCard = (
    <form
      onSubmit={handleJoin}
      className={`rounded-2xl border p-4 space-y-3 ${
        initialJoinCode
          ? 'border-emerald-400/50 bg-emerald-950/35 shadow-[0_0_24px_rgba(16,185,129,0.12)]'
          : 'border-white/12 bg-[#091c15]'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-extrabold text-[#f7f3e8]">
          <Smartphone className="h-4 w-4 text-emerald-300" />
          Join a Table with Room Code
        </div>
        {initialJoinCode && (
          <span className="rounded-md bg-emerald-500/20 border border-emerald-400/40 px-2 py-0.5 text-[10px] font-extrabold uppercase text-emerald-200">
            Invite Detected
          </span>
        )}
      </div>
      <div className="flex gap-2">
        <input
          type="text"
          value={joinCode}
          onChange={(e) => setJoinCode(normalizeRoomCode(e.target.value))}
          placeholder="e.g. K7P2"
          maxLength={6}
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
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
  );

  const hostCard = (
    <div className="rounded-2xl border border-[#d4a84b]/35 bg-[#091c15] p-4 space-y-2.5">
      <div className="flex items-center gap-2 text-sm font-extrabold text-[#f7f3e8]">
        <Radio className="h-4 w-4 text-[#f3c969]" />
        Host a New Synced Table
      </div>
      <p className="text-xs text-emerald-200/65">
        Generates a 4-character Room Code and scannable QR code. Works across any Wi-Fi or 4G/5G
        network and stays connected even when players lock or close their phones.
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
  );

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
              {/* Nickname input before hosting or joining */}
              <div className="rounded-2xl border border-white/12 bg-[#091c15] p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="room-nickname-input"
                    className="text-[11px] font-bold uppercase tracking-wider text-[#f3c969]"
                  >
                    Your Nickname
                  </label>
                  <span className="inline-flex items-center gap-1 rounded-lg border border-[#d4a84b]/35 bg-[#d4a84b]/12 px-2 py-0.5 text-[11px] font-bold text-[#f7d98b]">
                    <span className="font-jp">{WIND_KANJI[activeSeatWind]}</span>
                    <span>{WIND_LABEL[activeSeatWind]}</span>
                    <span className="opacity-60">•</span>
                    <span className="max-w-[110px] truncate">{previewDisplayName}</span>
                  </span>
                </div>
                <input
                  id="room-nickname-input"
                  type="text"
                  value={nicknameDraft}
                  onChange={(e) => setNicknameDraft(e.target.value.slice(0, 18))}
                  placeholder="Optional (e.g. Alex) — updates your seat name"
                  maxLength={18}
                  className="w-full rounded-xl border border-white/15 bg-[#0d271e] px-3.5 py-2 text-sm font-bold text-[#f7f3e8] outline-none placeholder:font-normal placeholder:text-emerald-200/35 focus:border-[#d4a84b]"
                />
              </div>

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

              {/* Put Join first when user scanned a QR code / invite link */}
              {initialJoinCode ? (
                <>
                  {joinCard}
                  {hostCard}
                </>
              ) : (
                <>
                  {hostCard}
                  {joinCard}
                </>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {/* Active Room Card + QR */}
              <div
                className={`rounded-2xl border bg-[#081a14] p-4 ${
                  roomStatus.status === 'error'
                    ? 'border-rose-400/50'
                    : roomStatus.status === 'connecting'
                      ? 'border-amber-400/45'
                      : 'border-[#d4a84b]/40'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`h-2.5 w-2.5 rounded-full ${
                          isHealthy
                            ? 'bg-emerald-400 animate-pulse'
                            : roomStatus.status === 'connecting'
                              ? 'bg-amber-400 animate-pulse'
                              : 'bg-rose-400'
                        }`}
                      />
                      <span className="text-xs font-bold uppercase tracking-wider text-emerald-200/75">
                        {roomStatus.role === 'host'
                          ? roomStatus.status === 'hosting'
                            ? 'Hosting Room • Live'
                            : roomStatus.status === 'connecting'
                              ? 'Hosting Room • Connecting'
                              : 'Hosting Room • Offline'
                          : roomStatus.status === 'connected'
                            ? 'Joined Room • Live'
                            : roomStatus.status === 'connecting'
                              ? 'Joining Room...'
                              : 'Connection Failed'}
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

                <div className="mt-1.5 text-[11px] text-emerald-200/70">
                  {roomStatus.transportDetail}
                </div>

                {roomStatus.errorMessage && (
                  <div className="mt-2.5 flex items-start gap-2 rounded-xl border border-rose-400/40 bg-rose-950/45 px-3 py-2.5 text-xs text-rose-100">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
                    <div className="flex-1">{roomStatus.errorMessage}</div>
                  </div>
                )}

                {roomStatus.status === 'error' && (
                  <button
                    type="button"
                    onClick={onRetryConnection}
                    className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-b from-[#e4bc5d] to-[#c49231] py-2.5 text-xs font-extrabold text-[#091c15] shadow hover:brightness-110"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    {roomStatus.role === 'host' ? 'Reconnect Room' : 'Retry Connection'}
                  </button>
                )}

                {/* Scannable QR Code */}
                {showQrCode && (
                  <div className="mt-4 flex flex-col items-center rounded-2xl border border-white/10 bg-[#0d271e]/70 p-3.5">
                    <img
                      src={qrDataUrl}
                      alt={`QR Code for room ${roomStatus.roomCode}`}
                      className={`h-44 w-44 rounded-xl border-4 border-[#fbf7ec] shadow-lg transition-opacity ${
                        roomStatus.status === 'connecting' ? 'opacity-65' : 'opacity-100'
                      }`}
                    />
                    <p className="mt-2 text-center text-[11px] text-emerald-200/75">
                      {roomStatus.status === 'connecting' ? (
                        <span className="text-amber-200 font-semibold">
                          Registering room {roomStatus.roomCode}... wait a moment before friends scan.
                        </span>
                      ) : (
                        <>
                          Other players scan this QR code with their phone camera to join room{' '}
                          <strong className="font-mono text-[#f3c969]">{roomStatus.roomCode}</strong>.
                          <span className="mt-1 block text-[10px] text-emerald-200/60">
                            {roomStatus.transportKind === 'cloud'
                              ? 'Works across any Wi-Fi or 4G/5G network. Players stay connected even if they lock or close their phone.'
                              : 'Local peer fallback active. Players can join with the code or QR link.'}
                          </span>
                        </>
                      )}
                    </p>
                  </div>
                )}
              </div>

              {/* My Nickname & Solo Placard Mode Toggle */}
              {showRosterAndSeats && (
                <>
                  <div className="rounded-2xl border border-[#d4a84b]/30 bg-[#091c15] p-3.5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#f3c969]">
                        <User className="h-3.5 w-3.5" />
                        Your Profile
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-lg border border-[#d4a84b]/40 bg-[#d4a84b]/15 px-2 py-0.5 font-jp text-xs font-extrabold text-[#f7d98b]">
                        {WIND_KANJI[activeSeatWind]} {WIND_LABEL[activeSeatWind]}
                      </span>
                    </div>

                    <form onSubmit={handleSaveNickname} className="flex gap-2">
                      <input
                        type="text"
                        value={nicknameDraft}
                        onChange={(e) => setNicknameDraft(e.target.value.slice(0, 18))}
                        placeholder="Set your nickname..."
                        maxLength={18}
                        className="flex-1 rounded-xl border border-white/15 bg-[#0d271e] px-3 py-2 text-xs sm:text-sm font-bold text-[#f7f3e8] outline-none placeholder:font-normal placeholder:text-emerald-200/40 focus:border-[#d4a84b]"
                      />
                      <button
                        type="submit"
                        className="inline-flex items-center gap-1 rounded-xl bg-[#d4a84b] px-3.5 py-2 text-xs font-extrabold text-[#091c15] hover:bg-[#e1ba62]"
                      >
                        {nicknameSaved ? (
                          <>
                            <Check className="h-3.5 w-3.5" />
                            Saved
                          </>
                        ) : (
                          'Save'
                        )}
                      </button>
                    </form>

                    {/* Toggle My Seat Solo Display Mode */}
                    <div className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5">
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[#f7f3e8]">My Seat Display Mode</div>
                        <div className="text-[11px] text-emerald-200/60">
                          Show only your wind, name & score on this phone in front of you.
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onToggleSoloSeatMode();
                          if (!isSoloSeatMode) onClose();
                        }}
                        className={`shrink-0 rounded-xl border px-3 py-1.5 text-xs font-extrabold transition-all ${
                          isSoloSeatMode
                            ? 'border-[#d4a84b] bg-[#d4a84b] text-[#091c15]'
                            : 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                        }`}
                      >
                        {isSoloSeatMode ? 'On • My Seat' : 'Switch to My Seat'}
                      </button>
                    </div>

                    {/* In-Game Mode (Keep Screen On) Toggle */}
                    <div className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-[#f7f3e8]">
                          <Sun className="h-3.5 w-3.5 text-amber-300" />
                          <span>In-Game Mode (Keep Screen On)</span>
                        </div>
                        <div className="text-[11px] text-emerald-200/60">
                          {keepAwakeSupported
                            ? keepAwakeEnabled && keepAwakeActive
                              ? 'Active — your phone screen will stay awake during the match.'
                              : 'Prevents your phone screen from dimming or auto-locking while playing.'
                            : 'Not supported in this browser. Open in Safari or Chrome over HTTPS.'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={onToggleKeepAwake}
                        className={`shrink-0 rounded-xl border px-3 py-1.5 text-xs font-extrabold transition-all ${
                          keepAwakeEnabled
                            ? 'border-amber-400 bg-amber-400 text-[#091c15]'
                            : 'border-white/15 bg-white/5 text-emerald-100 hover:bg-white/10'
                        }`}
                      >
                        {keepAwakeEnabled ? 'On • Awake' : 'Turn On'}
                      </button>
                    </div>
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
                            className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs ${
                              isSelf
                                ? 'border-[#d4a84b]/45 bg-[#d4a84b]/10'
                                : 'border-white/10 bg-white/[0.03]'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
                              <span className="truncate font-bold text-[#f7f3e8]">{peer.label}</span>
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
                            <span className="shrink-0 font-jp text-xs font-bold text-emerald-200/90">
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
                      My Active Seat (syncs Wind, Score Display & My Hand)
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
                </>
              )}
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
