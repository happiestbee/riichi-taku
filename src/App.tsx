import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Compass,
  Hand,
  History,
  LayoutList,
  PlusCircle,
  Trophy,
  Undo2,
  User,
  Wifi,
} from 'lucide-react';
import { useGameStore, type AppSection, type TableViewMode } from './store/useGameStore';
import { useHandStore } from './store/useHandStore';
import { CompassView } from './components/table/CompassView';
import { PortraitView } from './components/table/PortraitView';
import { PlayerSeatView } from './components/table/PlayerSeatView';
import { DoraModal } from './components/table/DoraModal';
import { NewGameModal } from './components/setup/NewGameModal';
import { WinModal, type WinAnalyzerDraft } from './components/scoring/WinModal';
import { DrawModal } from './components/scoring/DrawModal';
import { SpecialActionsModal } from './components/scoring/SpecialActionsModal';
import { PersonalHandTracker } from './components/hand/PersonalHandTracker';
import { HistoryView } from './components/history/HistoryView';
import { YakuReferenceView } from './components/reference/YakuReferenceView';
import { RoomSyncModal } from './components/sync/RoomSyncModal';
import { parseRoomCodeFromUrl } from './sync/roomProtocol';
import type { WinRecordPayload } from './engine/gameState';

export function App() {
  const {
    game,
    hasStartedGame,
    tableView,
    setTableView,
    toggleSoloSeatView,
    nickname,
    updateMyNickname,
    activeSection,
    setActiveSection,
    roomStatus,
    hostRoom,
    joinRoom,
    claimRoomSeat,
    retryRoomConnection,
    leaveRoom,
    startNewGame,
    rematch,
    onToggleRiichi,
    onRecordWin,
    onRecordExhaustiveDraw,
    onRecordAbortiveDraw,
    onRecordChombo,
    onManualAdjust,
    onSetDoraIndicators,
    onUndo,
    onFinishManually,
  } = useGameStore();

  const {
    hand,
    setSeatPlayerIndex,
    toggleAutoSort,
    drawTile,
    discardTileAt,
    removeTileAt,
    addCalledMeld,
    removeCalledMeld,
    loadSampleHand,
    undoHandAction,
    clearHand,
  } = useHandStore();

  const [showNewGame, setShowNewGame] = useState(false);
  const [winModalState, setWinModalState] = useState<{
    open: boolean;
    preselectedWinner?: number;
    draft?: WinAnalyzerDraft | null;
  }>({ open: false });
  const [showDrawModal, setShowDrawModal] = useState(false);
  const [showSpecialModal, setShowSpecialModal] = useState(false);
  const [showDoraModal, setShowDoraModal] = useState(false);
  const [showRoomModal, setShowRoomModal] = useState(false);
  const [urlRoomCode, setUrlRoomCode] = useState<string | null>(null);

  // Detect ?room=CODE invite links (from scanning a QR code on another phone)
  useEffect(() => {
    const code = parseRoomCodeFromUrl();
    if (code) {
      setUrlRoomCode(code);
      setShowRoomModal(true);
    }
  }, []);

  const openWinModal = (preselectedWinner?: number, draft?: WinAnalyzerDraft | null) => {
    setWinModalState({ open: true, preselectedWinner, draft: draft ?? null });
  };

  const handleConfirmWin = (payload: WinRecordPayload) => {
    onRecordWin(payload);
    setWinModalState({ open: false });
    setActiveSection('table');
  };

  const handleSendFromHandTracker = (draft: WinAnalyzerDraft) => {
    openWinModal(draft.winnerIndex, draft);
  };

  const navItems: { id: AppSection; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    {
      id: 'table',
      label: 'Table',
      icon: tableView === 'seat' ? User : tableView === 'compass' ? Compass : LayoutList,
    },
    { id: 'hand', label: 'My Hand', icon: Hand },
    { id: 'history', label: 'History', icon: History },
    { id: 'reference', label: 'Yaku Guide', icon: BookOpen },
  ];

  const isRoomSynced = roomStatus.role !== 'none' && roomStatus.roomCode !== null;
  const isRoomHealthy = roomStatus.status === 'hosting' || roomStatus.status === 'connected';
  const isRoomError = roomStatus.status === 'error';
  const effectiveSeatIndex =
    isRoomSynced && roomStatus.localSeatIndex !== null
      ? roomStatus.localSeatIndex
      : hand.seatPlayerIndex;

  const handleSelectMySeat = (seatIdx: number) => {
    setSeatPlayerIndex(seatIdx);
    if (isRoomSynced) {
      claimRoomSeat(seatIdx);
    }
  };

  const handleUpdateNickname = (nextNickname: string) => {
    updateMyNickname(nextNickname, effectiveSeatIndex);
  };

  const handleLeaveRoom = () => {
    leaveRoom();
    setUrlRoomCode(null);
    if (typeof window !== 'undefined') {
      try {
        const url = new URL(window.location.href);
        if (url.searchParams.has('room')) {
          url.searchParams.delete('room');
          window.history.replaceState({}, '', url.toString());
        }
      } catch {
        // ignore URL cleanup errors
      }
    }
  };

  return (
    <div className="flex min-h-screen flex-col">
      {/* Top App Bar */}
      <header className="sticky top-0 z-30 border-b border-[#d4a84b]/20 bg-[#081913]/92 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3 py-2.5 sm:px-5">
          {/* Brand */}
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-[#e7c167] to-[#b58328] font-jp text-lg font-black text-[#091c15] shadow">
              卓
            </div>
            <div className="leading-tight">
              <div className="text-sm font-extrabold tracking-tight text-[#f7f3e8]">
                Riichi Taku
              </div>
              <div className="hidden text-[10px] font-medium text-emerald-200/55 sm:block">
                Physical Mahjong Companion
              </div>
            </div>
          </div>

          {/* Desktop Center Nav */}
          <nav className="hidden items-center gap-1 rounded-xl border border-white/10 bg-white/[0.03] p-1 md:flex">
            {navItems.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveSection(id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all ${
                  activeSection === id
                    ? 'bg-[#194434] text-[#f7d98b] ring-1 ring-[#d4a84b]/50'
                    : 'text-emerald-200/70 hover:bg-white/5 hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </nav>

          {/* Right Controls */}
          <div className="flex items-center gap-1.5">
            {/* Multi-Phone Room Sync Pill */}
            <button
              type="button"
              onClick={() => setShowRoomModal(true)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-bold transition-all ${
                isRoomSynced
                  ? isRoomError
                    ? 'border-rose-400/60 bg-rose-500/20 text-rose-200'
                    : isRoomHealthy
                      ? 'border-emerald-400/55 bg-emerald-500/20 text-emerald-200'
                      : 'border-amber-400/55 bg-amber-500/20 text-amber-200'
                  : 'border-white/12 bg-white/5 text-emerald-100/85 hover:bg-white/10'
              }`}
              title={
                isRoomSynced
                  ? `Room ${roomStatus.roomCode}: ${roomStatus.transportDetail}`
                  : 'Sync table live across multiple phones'
              }
            >
              {isRoomSynced ? (
                <>
                  <span
                    className={`h-2 w-2 rounded-full ${
                      isRoomError
                        ? 'bg-rose-400'
                        : isRoomHealthy
                          ? 'bg-emerald-400 animate-pulse'
                          : 'bg-amber-400 animate-pulse'
                    }`}
                  />
                  <span className="font-mono">{roomStatus.roomCode}</span>
                  <span className="hidden sm:inline text-[10px] opacity-80">
                    {isRoomError
                      ? 'Offline'
                      : isRoomHealthy
                        ? `(${Math.max(1, roomStatus.peers.length)})`
                        : '...'}
                  </span>
                </>
              ) : (
                <>
                  <Wifi className="h-3.5 w-3.5 text-emerald-300" />
                  <span className="hidden sm:inline">Room Sync</span>
                </>
              )}
            </button>

            {activeSection === 'table' && (
              <button
                type="button"
                onClick={toggleSoloSeatView}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-bold transition-all ${
                  tableView === 'seat'
                    ? 'border-[#d4a84b] bg-[#d4a84b] text-[#091c15] shadow'
                    : 'border-[#d4a84b]/35 bg-[#d4a84b]/12 text-[#f3c969] hover:bg-[#d4a84b]/22'
                }`}
                title="Toggle My Seat solo display mode (just your own score & wind)"
              >
                <User className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">
                  {tableView === 'seat' ? 'All Seats' : 'My Seat'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={onUndo}
              disabled={game.undoStack.length === 0}
              className="inline-flex items-center gap-1 rounded-xl border border-white/12 bg-white/5 px-2.5 py-1.5 text-xs font-bold text-emerald-100/85 hover:bg-white/10 disabled:opacity-30"
              title="Undo last round event"
            >
              <Undo2 className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">Undo</span>
            </button>

            <button
              type="button"
              onClick={() => setShowNewGame(true)}
              className="inline-flex items-center gap-1 rounded-xl border border-white/12 bg-white/5 px-2.5 py-1.5 text-xs font-bold text-emerald-100/85 hover:bg-white/10"
              title="Start new game or change rules"
            >
              <PlusCircle className="h-3.5 w-3.5 text-[#f3c969]" />
              <span className="hidden lg:inline">New</span>
            </button>
          </div>
        </div>
      </header>

      {/* Game Finished Banner */}
      {game.isFinished && activeSection !== 'history' && (
        <div className="border-b border-[#d4a84b]/40 bg-gradient-to-r from-[#2c210e] via-[#1c3224] to-[#2c210e] px-4 py-2.5">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
            <div className="flex items-center gap-2 font-bold text-[#f7d98b]">
              <Trophy className="h-4 w-4 shrink-0" />
              <span>Match Complete: {game.finishReason}</span>
            </div>
            <button
              type="button"
              onClick={() => setActiveSection('history')}
              className="rounded-lg bg-[#d4a84b] px-3 py-1 text-xs font-extrabold text-[#091c15] hover:bg-[#e1ba62]"
            >
              View Final Standings →
            </button>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col p-3 pb-20 sm:p-5 md:pb-6">
        {activeSection === 'table' && (
          <div className="flex flex-1 flex-col gap-3">
            {/* 3-Mode Table Display Switcher: Compass | All Players | My Seat */}
            <div className="mx-auto flex w-full max-w-xl items-center justify-center">
              <div className="grid w-full grid-cols-3 gap-1 rounded-2xl border border-white/10 bg-[#081913]/90 p-1">
                {(
                  [
                    { id: 'compass', label: 'Compass', icon: Compass },
                    { id: 'portrait', label: 'All Players', icon: LayoutList },
                    { id: 'seat', label: 'My Seat Only', icon: User },
                  ] as { id: TableViewMode; label: string; icon: React.ComponentType<{ className?: string }> }[]
                ).map(({ id, label, icon: Icon }) => {
                  const active = tableView === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setTableView(id)}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-1.5 px-2 text-xs font-bold transition-all ${
                        active
                          ? 'bg-[#194434] text-[#f7d98b] ring-1 ring-[#d4a84b]/55 shadow'
                          : 'text-emerald-200/65 hover:bg-white/5 hover:text-white'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {tableView === 'compass' && (
              <div className="flex flex-1 flex-col">
                <CompassView
                  game={game}
                  mySeatIndex={isRoomSynced ? effectiveSeatIndex : null}
                  onToggleRiichi={onToggleRiichi}
                  onOpenWin={(winnerIdx) => openWinModal(winnerIdx)}
                  onOpenDraw={() => setShowDrawModal(true)}
                  onOpenSpecial={() => setShowSpecialModal(true)}
                  onOpenDora={() => setShowDoraModal(true)}
                />
              </div>
            )}

            {tableView === 'portrait' && (
              <PortraitView
                game={game}
                mySeatIndex={isRoomSynced ? effectiveSeatIndex : null}
                onToggleRiichi={onToggleRiichi}
                onOpenWin={(winnerIdx) => openWinModal(winnerIdx)}
                onOpenDraw={() => setShowDrawModal(true)}
                onOpenSpecial={() => setShowSpecialModal(true)}
                onOpenDora={() => setShowDoraModal(true)}
                onUndo={onUndo}
              />
            )}

            {tableView === 'seat' && (
              <PlayerSeatView
                game={game}
                mySeatIndex={effectiveSeatIndex}
                myNickname={nickname}
                isRoomSynced={isRoomSynced}
                onSelectSeat={handleSelectMySeat}
                onUpdateNickname={handleUpdateNickname}
                onToggleRiichi={onToggleRiichi}
                onOpenWin={(winnerIdx) => openWinModal(winnerIdx)}
                onOpenDraw={() => setShowDrawModal(true)}
                onOpenSpecial={() => setShowSpecialModal(true)}
                onOpenDora={() => setShowDoraModal(true)}
                onUndo={onUndo}
              />
            )}
          </div>
        )}

        {activeSection === 'hand' && (
          <PersonalHandTracker
            game={game}
            hand={{ ...hand, seatPlayerIndex: effectiveSeatIndex }}
            onSetSeat={handleSelectMySeat}
            onToggleAutoSort={toggleAutoSort}
            onDrawTile={drawTile}
            onDiscardAt={discardTileAt}
            onRemoveAt={removeTileAt}
            onAddMeld={addCalledMeld}
            onRemoveMeld={removeCalledMeld}
            onLoadSample={loadSampleHand}
            onUndo={undoHandAction}
            onClearHand={clearHand}
            onSendToWinScorer={handleSendFromHandTracker}
          />
        )}

        {activeSection === 'history' && (
          <HistoryView
            game={game}
            onUndo={onUndo}
            onRematch={rematch}
            onNewGame={() => setShowNewGame(true)}
          />
        )}

        {activeSection === 'reference' && <YakuReferenceView rules={game.rules} />}
      </main>

      {/* Mobile Bottom Navigation */}
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-[#d4a84b]/20 bg-[#081913]/95 px-2 py-1.5 backdrop-blur-md md:hidden">
        <div className="grid grid-cols-4 gap-1">
          {navItems.map(({ id, label, icon: Icon }) => {
            const active = activeSection === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveSection(id)}
                className={`flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[10px] font-bold transition-colors ${
                  active ? 'bg-[#194434] text-[#f7d98b]' : 'text-emerald-200/60'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Modals */}
      {(!hasStartedGame && !showRoomModal) || showNewGame ? (
        <NewGameModal
          initialNames={game.players.map((p) => p.name) as [string, string, string, string]}
          initialRules={game.rules}
          canClose={hasStartedGame}
          onStart={(names, rules) => {
            startNewGame(names, rules);
            setShowNewGame(false);
          }}
          onOpenJoinRoom={() => {
            setShowNewGame(false);
            setShowRoomModal(true);
          }}
          onClose={() => setShowNewGame(false)}
        />
      ) : null}

      {winModalState.open && (
        <WinModal
          game={game}
          preselectedWinner={winModalState.preselectedWinner}
          initialDraft={winModalState.draft}
          onConfirm={handleConfirmWin}
          onClose={() => setWinModalState({ open: false })}
        />
      )}

      {showDrawModal && (
        <DrawModal
          game={game}
          onConfirm={(tenpai) => {
            onRecordExhaustiveDraw(tenpai);
            setShowDrawModal(false);
          }}
          onClose={() => setShowDrawModal(false)}
        />
      )}

      {showSpecialModal && (
        <SpecialActionsModal
          game={game}
          onAbortiveDraw={onRecordAbortiveDraw}
          onChombo={onRecordChombo}
          onManualAdjust={onManualAdjust}
          onFinishGame={() => {
            onFinishManually();
            setActiveSection('history');
          }}
          onClose={() => setShowSpecialModal(false)}
        />
      )}

      {showDoraModal && (
        <DoraModal
          indicators={game.doraIndicators}
          allowAka={game.rules.akaDora}
          onChange={onSetDoraIndicators}
          onClose={() => setShowDoraModal(false)}
        />
      )}

      {showRoomModal && (
        <RoomSyncModal
          game={game}
          roomStatus={roomStatus}
          mySeatIndex={effectiveSeatIndex}
          myNickname={nickname}
          isSoloSeatMode={tableView === 'seat'}
          initialJoinCode={urlRoomCode}
          onHostRoom={hostRoom}
          onJoinRoom={joinRoom}
          onClaimSeat={claimRoomSeat}
          onUpdateNickname={handleUpdateNickname}
          onRetryConnection={retryRoomConnection}
          onToggleSoloSeatMode={toggleSoloSeatView}
          onSyncMyHandSeat={setSeatPlayerIndex}
          onLeaveRoom={handleLeaveRoom}
          onClose={() => setShowRoomModal(false)}
        />
      )}
    </div>
  );
}

export default App;
