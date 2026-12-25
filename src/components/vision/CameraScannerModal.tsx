import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Cpu,
  Download,
  FlipHorizontal2,
  ImageUp,
  Layers,
  RefreshCw,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import { ALL_TILES_WITH_AKA, getTileName, type TileId } from '../../engine/tiles';
import {
  clearAllCalibrationTemplates,
  deleteTemplatesForTile,
  exportCalibrationPack,
  getCalibrationStats,
  importCalibrationPack,
  loadCalibrationTemplates,
  saveCalibrationTemplate,
} from '../../vision/calibrationStore';
import { sharedOnnxDetector, type YoloBox } from '../../vision/onnxDetector';
import {
  buildStarterTemplates,
  captureFullFrameFromVideo,
  captureTileFromVideo,
  extractPatchFromCanvas,
  loadImageFileToCanvas,
  renderStarterTileCanvas,
} from '../../vision/tileCanvasHelpers';
import {
  extractTileDescriptor,
  matchTileAgainstTemplates,
  StabilityVoter,
  type CalibratedTemplate,
  type TileMatchCandidate,
} from '../../vision/tileMatcher';
import { MahjongTile } from '../tiles/MahjongTile';

interface CameraScannerModalProps {
  closedTiles: readonly TileId[];
  calledMeldCount: number;
  visibleTiles: readonly TileId[];
  allowAka: boolean;
  onDrawTile: (tile: TileId) => void;
  onDiscardTile: (tileIndexInClosed: number) => void;
  onReplaceHandFromRackScan: (tiles: TileId[]) => void;
  onUndoHand: () => void;
  onClose: () => void;
}

type ModalTab = 'scan' | 'calibrate' | 'onnx';
type ScanActionMode = 'auto' | 'draw' | 'discard';

export const CameraScannerModal: React.FC<CameraScannerModalProps> = ({
  closedTiles,
  calledMeldCount,
  visibleTiles,
  allowAka,
  onDrawTile,
  onDiscardTile,
  onReplaceHandFromRackScan,
  onUndoHand,
  onClose,
}) => {
  const [tab, setTab] = useState<ModalTab>('scan');
  const [scanMode, setScanMode] = useState<ScanActionMode>('auto');
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('user');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  // Calibration state
  const [templates, setTemplates] = useState<CalibratedTemplate[]>([]);
  const [selectedCalTile, setSelectedCalTile] = useState<TileId>('1m');
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // Live scanning HUD state
  const [liveCandidates, setLiveCandidates] = useState<TileMatchCandidate[]>([]);
  const [lockProgress, setLockProgress] = useState(0);
  const [glareWarning, setGlareWarning] = useState<'ok' | 'glare' | 'dark'>('ok');
  const [lastCommit, setLastCommit] = useState<{ action: 'draw' | 'discard'; tile: TileId } | null>(
    null
  );

  // ONNX state
  const [onnxLoadedName, setOnnxLoadedName] = useState<string>(sharedOnnxDetector.modelName);
  const [onnxConf, setOnnxConf] = useState(0.35);
  const [onnxError, setOnnxError] = useState<string | null>(null);
  const [onnxBusy, setOnnxBusy] = useState(false);
  const [rackDetections, setRackDetections] = useState<YoloBox[]>([]);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const mountedRef = useRef(true);
  const voterRef = useRef<StabilityVoter>(
    new StabilityVoter({ windowSize: 6, requiredAgree: 4, minConfidence: 0.62, cooldownMs: 1400 })
  );
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const photoScanInputRef = useRef<HTMLInputElement | null>(null);
  const calPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const onnxModelInputRef = useRef<HTMLInputElement | null>(null);
  const onnxPhotoInputRef = useRef<HTMLInputElement | null>(null);

  const expectedReady = (4 - calledMeldCount) * 3 + 1;
  const expectedDrawn = expectedReady + 1;
  const effectiveAction: 'draw' | 'discard' =
    scanMode === 'auto'
      ? closedTiles.length >= expectedDrawn
        ? 'discard'
        : 'draw'
      : scanMode;

  const calStats = useMemo(() => getCalibrationStats(templates), [templates]);

  // Load saved IndexedDB calibration templates on open
  useEffect(() => {
    loadCalibrationTemplates().then(setTemplates);
  }, []);

  // Stop camera cleanly on unmount
  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopCamera();
    };
  }, [stopCamera]);

  // Re-attach live stream when returning to Scan/Calibrate tab after visiting ONNX tab
  useEffect(() => {
    if ((tab === 'scan' || tab === 'calibrate') && cameraActive && streamRef.current && videoRef.current) {
      if (videoRef.current.srcObject !== streamRef.current) {
        videoRef.current.srcObject = streamRef.current;
        void videoRef.current.play().catch(() => {
          // ignore autoplay rejections
        });
      }
    }
  }, [tab, cameraActive]);

  const startCamera = useCallback(
    async (facing: 'environment' | 'user' = facingMode) => {
      stopCamera();
      setCameraError(null);
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError(
          'Live camera API unavailable in this browser context. You can still use "Scan Tile Photo" or "Load Starter Pack" below.'
        );
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facing },
            width: { ideal: 960 },
            height: { ideal: 720 },
          },
          audio: false,
        });
        if (!mountedRef.current) {
          for (const track of stream.getTracks()) track.stop();
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        voterRef.current.reset();
        setCameraActive(true);
      } catch (err) {
        setCameraError(
          err instanceof Error
            ? `Camera access denied or unavailable (${err.message}). Use "Scan Tile Photo" below as an offline fallback.`
            : 'Camera unavailable. Use "Scan Tile Photo" below.'
        );
      }
    },
    [facingMode, stopCamera]
  );

  const commitDetectedTile = useCallback(
    (tile: TileId, action: 'draw' | 'discard') => {
      if (action === 'draw') {
        if (closedTiles.length >= expectedDrawn) return;
        onDrawTile(tile);
        setLastCommit({ action: 'draw', tile });
      } else {
        const idx = closedTiles.lastIndexOf(tile);
        if (idx !== -1) {
          onDiscardTile(idx);
          setLastCommit({ action: 'discard', tile });
        }
      }
    },
    [closedTiles, expectedDrawn, onDrawTile, onDiscardTile]
  );

  // Live 6 FPS matching loop while camera is active on Scan tab
  useEffect(() => {
    if (!cameraActive || tab !== 'scan' || templates.length === 0) {
      setLockProgress(0);
      return;
    }

    const interval = window.setInterval(() => {
      const video = videoRef.current;
      if (!video || video.readyState < 2) return;

      const captured = captureTileFromVideo(video, undefined, facingMode === 'user');
      if (!captured) return;

      const desc = extractTileDescriptor(captured.patch);
      if (desc.meanBrightness < 48) setGlareWarning('dark');
      else if (desc.glareRatio > 0.32) setGlareWarning('glare');
      else setGlareWarning('ok');

      const candidates = matchTileAgainstTemplates(desc, templates, {
        allowedTiles: effectiveAction === 'discard' ? closedTiles : undefined,
        usedTiles: effectiveAction === 'draw' ? visibleTiles : undefined,
        allowAka,
        minScore: 0.45,
      });

      setLiveCandidates(candidates.slice(0, 3));

      const top = candidates[0] ?? null;
      const vote = voterRef.current.push(top?.tile ?? null, top?.confidence ?? 0, Date.now());
      setLockProgress(vote.progress);

      if (vote.lockedTile) {
        commitDetectedTile(vote.lockedTile, effectiveAction);
      }
    }, 165);

    return () => window.clearInterval(interval);
  }, [
    cameraActive,
    tab,
    templates,
    facingMode,
    effectiveAction,
    closedTiles,
    visibleTiles,
    allowAka,
    commitDetectedTile,
  ]);

  const handleLoadStarterPack = async () => {
    const starter = buildStarterTemplates();
    for (const tmpl of starter) {
      await saveCalibrationTemplate(tmpl);
    }
    const all = await loadCalibrationTemplates();
    setTemplates(all);
    setStatusNotice(
      'Loaded 37-tile Starter Reference Pack locally into IndexedDB. Flash tiles or replace any tile with real camera samples for ~98%+ accuracy!'
    );
  };

  const handleCaptureCalibrationSample = async () => {
    const video = videoRef.current;
    if (!video || !cameraActive) return;
    const captured = captureTileFromVideo(video, undefined, facingMode === 'user');
    if (!captured) return;

    const desc = extractTileDescriptor(captured.patch);
    const tmpl: CalibratedTemplate = {
      id: `cal_${selectedCalTile}_${Date.now()}`,
      tile: selectedCalTile,
      descriptor: desc,
      thumbnailDataUrl: captured.thumbnailDataUrl,
      createdAt: Date.now(),
    };
    await saveCalibrationTemplate(tmpl);
    const all = await loadCalibrationTemplates();
    setTemplates(all);
    setStatusNotice(`Saved calibration sample for ${getTileName(selectedCalTile)}!`);

    // Advance to next tile automatically
    const curIdx = ALL_TILES_WITH_AKA.indexOf(selectedCalTile);
    if (curIdx >= 0 && curIdx + 1 < ALL_TILES_WITH_AKA.length) {
      setSelectedCalTile(ALL_TILES_WITH_AKA[curIdx + 1]);
    }
  };

  const handleCalibrateFromPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const canvas = await loadImageFileToCanvas(file);
      const { patch, thumbnailDataUrl } = extractPatchFromCanvas(canvas);
      const tmpl: CalibratedTemplate = {
        id: `cal_${selectedCalTile}_${Date.now()}`,
        tile: selectedCalTile,
        descriptor: extractTileDescriptor(patch),
        thumbnailDataUrl,
        createdAt: Date.now(),
      };
      await saveCalibrationTemplate(tmpl);
      setTemplates(await loadCalibrationTemplates());
      setStatusNotice(`Saved photo calibration sample for ${getTileName(selectedCalTile)}.`);
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : 'Failed to process photo.');
    }
  };

  const handleScanSinglePhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const canvas = await loadImageFileToCanvas(file);
      const { patch } = extractPatchFromCanvas(canvas);
      const desc = extractTileDescriptor(patch);
      const matches = matchTileAgainstTemplates(desc, templates, {
        allowedTiles: effectiveAction === 'discard' ? closedTiles : undefined,
        usedTiles: effectiveAction === 'draw' ? visibleTiles : undefined,
        allowAka,
      });
      setLiveCandidates(matches.slice(0, 3));
      if (matches[0]) {
        commitDetectedTile(matches[0].tile, effectiveAction);
      }
    } catch (err) {
      setCameraError(err instanceof Error ? err.message : 'Could not scan photo.');
    }
  };

  const handleRunSyntheticSelfTest = () => {
    // Picks a tile valid for current mode, renders it to canvas, and runs it through the real matcher!
    const testTile: TileId =
      effectiveAction === 'discard' && closedTiles.length > 0
        ? closedTiles[closedTiles.length - 1]
        : '7z';
    const canvas = renderStarterTileCanvas(testTile);
    const { patch } = extractPatchFromCanvas(canvas);
    const desc = extractTileDescriptor(patch);
    const matches = matchTileAgainstTemplates(desc, templates, {
      allowedTiles: effectiveAction === 'discard' ? closedTiles : undefined,
      usedTiles: effectiveAction === 'draw' ? visibleTiles : undefined,
      allowAka,
    });
    setLiveCandidates(matches.slice(0, 3));
    if (matches[0]) {
      commitDetectedTile(matches[0].tile, effectiveAction);
    }
  };

  const handleExportCalibration = () => {
    const json = exportCalibrationPack(templates);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `riichi-taku-calibration-${calStats.uniqueStandardTiles}tiles.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportCalibration = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const loaded = await importCalibrationPack(text);
      setTemplates(loaded);
      setStatusNotice(`Imported ${loaded.length} tile templates successfully!`);
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : 'Invalid calibration JSON.');
    }
  };

  const handleLoadOnnxModel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setOnnxError(null);
    setOnnxBusy(true);
    try {
      await sharedOnnxDetector.loadFromFile(file);
      setOnnxLoadedName(sharedOnnxDetector.modelName);
    } catch (err) {
      setOnnxError(err instanceof Error ? err.message : 'Failed to load ONNX model.');
    } finally {
      setOnnxBusy(false);
    }
  };

  const handleOnnxScanCanvas = async (canvas: HTMLCanvasElement) => {
    setOnnxError(null);
    setOnnxBusy(true);
    try {
      const boxes = await sharedOnnxDetector.detectCanvas(canvas, {
        confThreshold: onnxConf,
        allowAka,
      });
      setRackDetections(boxes);
      if (boxes.length === 0) {
        setOnnxError('No tiles detected above confidence threshold. Try lowering threshold or improving lighting.');
      }
    } catch (err) {
      setOnnxError(err instanceof Error ? err.message : 'ONNX inference failed.');
    } finally {
      setOnnxBusy(false);
    }
  };

  const handleOnnxRackFromCamera = async () => {
    if (!videoRef.current || !cameraActive) return;
    const frame = captureFullFrameFromVideo(videoRef.current);
    if (frame) await handleOnnxScanCanvas(frame);
  };

  const handleOnnxRackFromPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const canvas = await loadImageFileToCanvas(file);
      await handleOnnxScanCanvas(canvas);
    } catch (err) {
      setOnnxError(err instanceof Error ? err.message : 'Could not decode image.');
    }
  };

  const samplesByTile = useMemo(() => {
    const map = new Map<TileId, CalibratedTemplate[]>();
    for (const t of templates) {
      const arr = map.get(t.tile) ?? [];
      arr.push(t);
      map.set(t.tile, arr);
    }
    return map;
  }, [templates]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/82 p-2 sm:p-4 backdrop-blur-sm">
      <div className="flex max-h-[94vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-[#d4a84b]/45 bg-[#0c221a] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 bg-[#081913] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#d4a84b]/20 text-[#f3c969] border border-[#d4a84b]/40">
              <Camera className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-[#f7f3e8]">
                Local Camera Tile Scanner
              </h2>
              <p className="text-[11px] text-emerald-200/65">
                100% on-device offline recognition • {calStats.uniqueStandardTiles}/34 tiles calibrated
                {onnxLoadedName ? ` • ONNX: ${onnxLoadedName}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="rounded-lg p-1.5 text-emerald-200/70 hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="grid grid-cols-3 gap-1.5 border-b border-white/10 bg-[#091c15] px-4 py-2">
          {(
            [
              { id: 'scan', label: 'Live Scan', icon: Camera },
              {
                id: 'calibrate',
                label: `Calibrate (${calStats.uniqueStandardTiles}/34)`,
                icon: Layers,
              },
              { id: 'onnx', label: 'ONNX YOLO Slot', icon: Cpu },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition-all ${
                tab === id
                  ? 'bg-[#1a4636] text-[#f7d98b] ring-1 ring-[#d4a84b]/55'
                  : 'text-emerald-200/65 hover:bg-white/5 hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {/* Shared Camera Viewport (shown on Scan & Calibrate tabs) */}
          {(tab === 'scan' || tab === 'calibrate') && (
            <div className="relative overflow-hidden rounded-2xl border border-white/15 bg-[#05100c]">
              <div className="relative aspect-[16/10] w-full max-h-[290px] flex items-center justify-center bg-black/50">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className={`h-full w-full object-cover ${
                    facingMode === 'user' ? '-scale-x-100' : ''
                  } ${cameraActive ? 'opacity-100' : 'opacity-0'}`}
                />

                {!cameraActive && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-4 text-center">
                    <VideoOff className="h-9 w-9 text-emerald-200/40" />
                    <div className="max-w-sm text-xs text-emerald-100/75">
                      {cameraError ??
                        'Prop your phone behind your tile rack (front camera) or point the rear camera at tiles to scan draws & discards locally.'}
                    </div>
                    <button
                      type="button"
                      onClick={() => startCamera(facingMode)}
                      className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-b from-[#e4bc5d] to-[#c49231] px-4 py-2 text-xs font-extrabold text-[#091c15] shadow hover:brightness-110"
                    >
                      <Video className="h-4 w-4" />
                      Enable Camera ({facingMode === 'user' ? 'Front' : 'Rear'})
                    </button>
                  </div>
                )}

                {/* Tile Framing Reticle Overlay */}
                {cameraActive && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <div
                      className={`relative h-[64%] aspect-[3/4] rounded-xl border-2 transition-colors ${
                        lockProgress >= 0.75
                          ? 'border-emerald-400 shadow-[0_0_24px_rgba(52,211,153,0.55)]'
                          : 'border-[#f3c969]/85'
                      }`}
                    >
                      {/* Corner accents */}
                      <div className="absolute -top-1 -left-1 h-4 w-4 border-t-4 border-l-4 border-[#f3c969] rounded-tl" />
                      <div className="absolute -top-1 -right-1 h-4 w-4 border-t-4 border-r-4 border-[#f3c969] rounded-tr" />
                      <div className="absolute -bottom-1 -left-1 h-4 w-4 border-b-4 border-l-4 border-[#f3c969] rounded-bl" />
                      <div className="absolute -bottom-1 -right-1 h-4 w-4 border-b-4 border-r-4 border-[#f3c969] rounded-br" />

                      {/* Stability Lock Progress Bar */}
                      {tab === 'scan' && lockProgress > 0 && (
                        <div className="absolute inset-x-2 bottom-2 h-1.5 overflow-hidden rounded-full bg-black/60">
                          <div
                            className="h-full bg-emerald-400 transition-all duration-150"
                            style={{ width: `${Math.round(lockProgress * 100)}%` }}
                          />
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Camera Controls Floating Top Bar */}
                <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const next = facingMode === 'user' ? 'environment' : 'user';
                      setFacingMode(next);
                      if (cameraActive) startCamera(next);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-black/65 px-2.5 py-1.5 text-[11px] font-bold text-white backdrop-blur hover:bg-black/80"
                    title="Flip Front / Rear Camera"
                  >
                    <FlipHorizontal2 className="h-3.5 w-3.5" />
                    {facingMode === 'user' ? 'Front' : 'Rear'}
                  </button>
                  {cameraActive && (
                    <button
                      type="button"
                      onClick={stopCamera}
                      className="rounded-lg bg-rose-600/80 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-rose-600"
                    >
                      Stop
                    </button>
                  )}
                </div>

                {/* Live Glare / Lighting Indicator */}
                {cameraActive && tab === 'scan' && (
                  <div className="absolute bottom-2.5 left-2.5">
                    <span
                      className={`rounded-lg px-2 py-1 text-[10px] font-bold backdrop-blur ${
                        glareWarning === 'ok'
                          ? 'bg-emerald-950/75 text-emerald-200'
                          : 'bg-amber-950/85 text-amber-200'
                      }`}
                    >
                      {glareWarning === 'ok'
                        ? 'Lighting OK • Hold tile steady'
                        : glareWarning === 'glare'
                          ? 'High glare — tilt tile slightly'
                          : 'Low light — brighten tile face'}
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 1: LIVE SCAN */}
          {tab === 'scan' && (
            <div className="space-y-3.5">
              {/* Auto / Draw / Discard Mode Selector */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/10 bg-[#081a14] p-3">
                <div className="flex items-center gap-1.5">
                  {(
                    [
                      ['auto', 'Auto (Draw ↔ Discard)'],
                      ['draw', 'Draw Only'],
                      ['discard', 'Discard Only'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setScanMode(id)}
                      className={`rounded-lg px-2.5 py-1.5 text-xs font-bold ${
                        scanMode === id
                          ? 'bg-[#d4a84b] text-[#091c15]'
                          : 'bg-white/5 text-emerald-100/75 hover:bg-white/10'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <span
                  className={`rounded-lg px-2.5 py-1 text-xs font-extrabold uppercase ${
                    effectiveAction === 'draw'
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/35'
                      : 'bg-rose-500/20 text-rose-200 border border-rose-400/35'
                  }`}
                >
                  Next Scan: {effectiveAction === 'draw' ? 'DRAW' : 'DISCARD (Hand Only)'}
                </span>
              </div>

              {/* Prompt if 0 templates calibrated */}
              {templates.length === 0 && (
                <div className="rounded-2xl border border-amber-400/40 bg-amber-950/35 p-4 space-y-2.5">
                  <div className="flex items-start gap-2 text-xs text-amber-100">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                    <div>
                      <strong>No tile set calibrated yet.</strong> Either calibrate your real
                      physical tiles in the <strong>Calibrate</strong> tab, or load the instant
                      37-tile Starter Reference Pack to test right away.
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleLoadStarterPack}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#d4a84b] px-3.5 py-2 text-xs font-extrabold text-[#091c15] hover:bg-[#e2ba60]"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Load Starter 37-Tile Pack
                    </button>
                    <button
                      type="button"
                      onClick={() => setTab('calibrate')}
                      className="rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-bold text-white hover:bg-white/10"
                    >
                      Calibrate My Physical Set →
                    </button>
                  </div>
                </div>
              )}

              {/* Live Match Candidates & Photo Fallback */}
              {templates.length > 0 && (
                <div className="rounded-2xl border border-white/12 bg-[#081a14] p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-[#f3c969]">
                      Top Matches (Tap any tile to commit immediately)
                    </span>
                    <div className="flex items-center gap-1.5">
                      <input
                        ref={photoScanInputRef}
                        type="file"
                        accept="image/*"
                        capture="environment"
                        onChange={handleScanSinglePhoto}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => photoScanInputRef.current?.click()}
                        className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] font-bold text-emerald-100 hover:bg-white/10"
                      >
                        <ImageUp className="h-3.5 w-3.5" />
                        Scan Tile Photo
                      </button>
                      <button
                        type="button"
                        onClick={handleRunSyntheticSelfTest}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold text-emerald-200 hover:bg-emerald-500/25"
                        title="Runs the real pixel descriptor matcher against a test tile"
                      >
                        <RefreshCw className="h-3 w-3" />
                        Test Scan
                      </button>
                    </div>
                  </div>

                  {liveCandidates.length === 0 ? (
                    <p className="text-xs text-emerald-200/50">
                      Hold a tile inside the frame (or tap "Scan Tile Photo" / "Test Scan") to see live match confidence.
                    </p>
                  ) : (
                    <div className="grid grid-cols-3 gap-2">
                      {liveCandidates.map((cand, idx) => (
                        <button
                          key={`${cand.tile}-${idx}`}
                          type="button"
                          onClick={() => commitDetectedTile(cand.tile, effectiveAction)}
                          className={`flex items-center gap-2.5 rounded-xl border p-2 text-left transition-all ${
                            idx === 0
                              ? 'border-emerald-400/60 bg-emerald-950/50'
                              : 'border-white/10 bg-white/[0.03] hover:bg-white/10'
                          }`}
                        >
                          <MahjongTile tile={cand.tile} size="xs" />
                          <div className="min-w-0">
                            <div className="truncate text-xs font-extrabold text-white">
                              {getTileName(cand.tile)}
                            </div>
                            <div className="font-mono text-[11px] font-bold text-emerald-300">
                              {Math.round(cand.confidence * 100)}%
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Last Committed Action + 1-Tap Undo */}
                  {lastCommit && (
                    <div className="flex items-center justify-between rounded-xl border border-emerald-400/35 bg-emerald-950/50 px-3 py-2 text-xs">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                        <span>
                          {lastCommit.action === 'draw' ? 'Drew' : 'Discarded'}{' '}
                          <strong className="text-[#f7d98b]">{getTileName(lastCommit.tile)}</strong>{' '}
                          ({closedTiles.length} tiles in rack)
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onUndoHand();
                          setLastCommit(null);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1 font-bold text-white hover:bg-white/20"
                      >
                        <Undo2 className="h-3 w-3" /> Undo
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Quick ONNX Full-Rack Scan Shortcut if model loaded */}
              {onnxLoadedName && cameraActive && (
                <button
                  type="button"
                  disabled={onnxBusy}
                  onClick={handleOnnxRackFromCamera}
                  className="w-full rounded-xl border border-[#d4a84b]/50 bg-[#d4a84b]/15 py-2.5 text-xs font-extrabold text-[#f3c969] hover:bg-[#d4a84b]/25"
                >
                  {onnxBusy ? 'Running ONNX YOLO...' : `Snap Full 14-Tile Rack with ${onnxLoadedName}`}
                </button>
              )}
            </div>
          )}

          {/* TAB 2: CALIBRATE MY TILE SET */}
          {tab === 'calibrate' && (
            <div className="space-y-4">
              {/* Stats & Actions Bar */}
              <div className="rounded-2xl border border-white/12 bg-[#081a14] p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-extrabold text-[#f7f3e8]">
                      Tile Set Coverage: {calStats.uniqueStandardTiles}/34 ({calStats.coveragePercent}%)
                    </div>
                    <div className="text-[11px] text-emerald-200/60">
                      {calStats.totalSamples} total samples • {calStats.uniqueAkaTiles}/3 Red 5s • ~{calStats.approxStorageKB} KB stored offline in IndexedDB
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleLoadStarterPack}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#d4a84b]/40 bg-[#d4a84b]/15 px-2.5 py-1.5 text-[11px] font-bold text-[#f3c969] hover:bg-[#d4a84b]/25"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Load Starter Pack
                    </button>
                    <button
                      type="button"
                      disabled={templates.length === 0}
                      onClick={handleExportCalibration}
                      className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-bold text-emerald-100 hover:bg-white/10 disabled:opacity-35"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Export
                    </button>
                    <input
                      ref={importInputRef}
                      type="file"
                      accept="application/json"
                      onChange={handleImportCalibration}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => importInputRef.current?.click()}
                      className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-bold text-emerald-100 hover:bg-white/10"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      Import
                    </button>
                    {templates.length > 0 && (
                      <button
                        type="button"
                        onClick={async () => {
                          await clearAllCalibrationTemplates();
                          setTemplates([]);
                          setStatusNotice('Cleared all calibration templates.');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-400/35 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-bold text-rose-200 hover:bg-rose-500/20"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Reset
                      </button>
                    )}
                  </div>
                </div>

                {/* Progress bar */}
                <div className="h-2 overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full bg-gradient-to-r from-emerald-500 to-[#e4bc5d] transition-all"
                    style={{ width: `${calStats.coveragePercent}%` }}
                  />
                </div>

                {/* Active tile capture controls */}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#d4a84b]/30 bg-[#0d271e] p-3">
                  <div className="flex items-center gap-3">
                    <MahjongTile tile={selectedCalTile} size="sm" highlight="gold" />
                    <div>
                      <div className="text-xs font-extrabold text-[#f7f3e8]">
                        Calibrating: {getTileName(selectedCalTile)}
                      </div>
                      <div className="text-[11px] text-emerald-200/65">
                        {(samplesByTile.get(selectedCalTile)?.length ?? 0)} sample(s) saved — tip:
                        capture 1–2 angles for best accuracy.
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={!cameraActive}
                      onClick={handleCaptureCalibrationSample}
                      className="rounded-xl bg-[#d4a84b] px-3.5 py-2 text-xs font-extrabold text-[#091c15] hover:bg-[#e2ba60] disabled:opacity-35"
                    >
                      Capture Frame
                    </button>
                    <input
                      ref={calPhotoInputRef}
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={handleCalibrateFromPhoto}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => calPhotoInputRef.current?.click()}
                      className="rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-bold text-white hover:bg-white/10"
                    >
                      From Photo
                    </button>
                    {(samplesByTile.get(selectedCalTile)?.length ?? 0) > 0 && (
                      <button
                        type="button"
                        onClick={async () => {
                          await deleteTemplatesForTile(selectedCalTile);
                          setTemplates(await loadCalibrationTemplates());
                        }}
                        className="rounded-xl border border-rose-400/35 bg-rose-500/10 px-2.5 py-2 text-xs text-rose-200 hover:bg-rose-500/20"
                        title="Delete samples for this tile"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {statusNotice && (
                  <div className="rounded-xl border border-emerald-400/35 bg-emerald-950/45 px-3 py-2 text-xs text-emerald-200">
                    {statusNotice}
                  </div>
                )}
              </div>

              {/* 37-Tile Calibration Grid */}
              <div className="rounded-2xl border border-white/12 bg-[#081a14] p-3.5">
                <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-emerald-200/65">
                  Select Tile to Calibrate (Green badge = calibrated)
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {ALL_TILES_WITH_AKA.map((tile) => {
                    const count = samplesByTile.get(tile)?.length ?? 0;
                    const selected = tile === selectedCalTile;
                    return (
                      <div key={tile} className="relative">
                        <MahjongTile
                          tile={tile}
                          size="xs"
                          selected={selected}
                          dimmed={count === 0 && !selected}
                          onClick={() => setSelectedCalTile(tile)}
                        />
                        {count > 0 && (
                          <span className="pointer-events-none absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-emerald-500 px-1 text-[9px] font-black text-[#061a12]">
                            {count}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: ONNX YOLO PLUG-IN SLOT */}
          {tab === 'onnx' && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-white/12 bg-[#081a14] p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-extrabold text-[#f7f3e8]">
                      ONNX Runtime Web — Local YOLOv8 / YOLOv11 Slot
                    </h3>
                    <p className="mt-0.5 text-xs text-emerald-200/70">
                      Drop in any local YOLOv8n/YOLOv11n Riichi Mahjong <code>.onnx</code> model for
                      full 14-tile rack photo detection. Runs 100% offline in WebAssembly — your
                      photos never leave your device.
                    </p>
                  </div>
                  {onnxLoadedName && (
                    <span className="shrink-0 rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold text-emerald-200">
                      Loaded
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={onnxModelInputRef}
                    type="file"
                    accept=".onnx"
                    onChange={handleLoadOnnxModel}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={onnxBusy}
                    onClick={() => onnxModelInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-b from-[#e4bc5d] to-[#c49231] px-4 py-2 text-xs font-extrabold text-[#091c15] hover:brightness-110 disabled:opacity-45"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    {onnxBusy ? 'Loading Model...' : onnxLoadedName ? 'Replace .onnx Model' : 'Load Local .onnx Model'}
                  </button>

                  {onnxLoadedName && (
                    <>
                      <input
                        ref={onnxPhotoInputRef}
                        type="file"
                        accept="image/*"
                        capture="environment"
                        onChange={handleOnnxRackFromPhoto}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={onnxBusy}
                        onClick={() => onnxPhotoInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-extrabold text-[#071c14] hover:bg-emerald-400"
                      >
                        <ImageUp className="h-3.5 w-3.5" />
                        Scan 14-Tile Rack Photo
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          sharedOnnxDetector.unload();
                          setOnnxLoadedName('');
                          setRackDetections([]);
                        }}
                        className="rounded-xl border border-rose-400/35 bg-rose-500/10 px-3 py-2 text-xs font-bold text-rose-200 hover:bg-rose-500/20"
                      >
                        Unload
                      </button>
                    </>
                  )}
                </div>

                {onnxLoadedName && (
                  <div className="flex items-center gap-3 text-xs text-emerald-200/80 pt-1">
                    <span className="font-mono text-[#f3c969]">{onnxLoadedName}</span>
                    <label className="ml-auto flex items-center gap-2">
                      <span>Min Confidence: {Math.round(onnxConf * 100)}%</span>
                      <input
                        type="range"
                        min={0.15}
                        max={0.85}
                        step={0.05}
                        value={onnxConf}
                        onChange={(e) => setOnnxConf(Number(e.target.value))}
                        className="accent-[#d4a84b]"
                      />
                    </label>
                  </div>
                )}

                {onnxError && (
                  <div className="rounded-xl border border-amber-400/40 bg-amber-950/40 px-3 py-2 text-xs text-amber-200">
                    {onnxError}
                  </div>
                )}

                <div className="rounded-xl border border-white/10 bg-black/25 p-3 text-[11px] text-emerald-200/65 space-y-1">
                  <div className="font-bold text-emerald-100">Expected Model Specification:</div>
                  <div>• Input: 640×640 RGB NCHW float32 tensor (standard Ultralytics YOLOv8/v11 export)</div>
                  <div>
                    • Class Order: <code>1m..9m, 1p..9p, 1s..9s, 1z..7z</code> (+ optional{' '}
                    <code>0m, 0p, 0s</code> — Red 5s are also auto-detected by pixel color check!)
                  </div>
                </div>
              </div>

              {/* Detected Full Rack Preview */}
              {rackDetections.length > 0 && (
                <div className="rounded-2xl border border-emerald-400/40 bg-emerald-950/35 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-emerald-200">
                      Detected {rackDetections.length} Tiles (Left → Right)
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        onReplaceHandFromRackScan(rackDetections.map((b) => b.tile));
                        stopCamera();
                        onClose();
                      }}
                      className="rounded-xl bg-[#d4a84b] px-4 py-1.5 text-xs font-extrabold text-[#091c15] hover:bg-[#e1ba62]"
                    >
                      Load into My Rack →
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {rackDetections.map((b, i) => (
                      <div key={i} className="flex flex-col items-center">
                        <MahjongTile tile={b.tile} size="xs" />
                        <span className="mt-0.5 text-[9px] font-mono text-emerald-200/75">
                          {Math.round(b.confidence * 100)}%
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-white/10 bg-[#081913] px-5 py-3">
          <span className="text-[11px] text-emerald-200/55">
            Rack: <strong>{closedTiles.length}</strong> closed tiles
          </span>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="rounded-xl bg-[#d4a84b] px-5 py-2 text-xs sm:text-sm font-extrabold text-[#091c15] hover:bg-[#e1ba62]"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
