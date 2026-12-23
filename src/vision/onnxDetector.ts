import { ALL_STANDARD_TILES, type TileId } from '../engine/tiles';
import { extractTileDescriptor, upgradeToAkaIfDetected, type ImagePatch } from './tileMatcher';

export const DEFAULT_YOLO_CLASS_MAP: readonly TileId[] = [
  ...ALL_STANDARD_TILES,
  '0m',
  '0p',
  '0s',
];

export interface YoloBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  classIndex: number;
  tile: TileId;
  confidence: number;
}

export function computeBoxIoU(a: Pick<YoloBox, 'x1' | 'y1' | 'x2' | 'y2'>, b: Pick<YoloBox, 'x1' | 'y1' | 'x2' | 'y2'>): number {
  const interX1 = Math.max(a.x1, b.x1);
  const interY1 = Math.max(a.y1, b.y1);
  const interX2 = Math.min(a.x2, b.x2);
  const interY2 = Math.min(a.y2, b.y2);

  const interW = Math.max(0, interX2 - interX1);
  const interH = Math.max(0, interY2 - interY1);
  const interArea = interW * interH;
  if (interArea <= 0) return 0;

  const areaA = Math.max(0, a.x2 - a.x1) * Math.max(0, a.y2 - a.y1);
  const areaB = Math.max(0, b.x2 - b.x1) * Math.max(0, b.y2 - b.y1);
  const union = areaA + areaB - interArea;
  return union > 0 ? interArea / union : 0;
}

/**
 * Class-agnostic Non-Maximum Suppression (prevents duplicate overlapping boxes on the same physical tile).
 */
export function applyNms(boxes: readonly YoloBox[], iouThreshold = 0.45): YoloBox[] {
  const sorted = [...boxes].sort((a, b) => b.confidence - a.confidence);
  const kept: YoloBox[] = [];

  for (const candidate of sorted) {
    const overlaps = kept.some((existing) => computeBoxIoU(existing, candidate) > iouThreshold);
    if (!overlaps) {
      kept.push(candidate);
    }
  }
  return kept;
}

/**
 * Decodes standard YOLOv8 / YOLOv11 output tensors shaped either:
 *  - `[1, 4 + numClasses, numAnchors]` (standard Ultralytics export)
 *  - `[1, numAnchors, 4 + numClasses]` (transposed export)
 */
export function decodeYoloDetections(
  outputData: Float32Array | number[],
  dims: readonly number[],
  options: {
    confThreshold?: number;
    iouThreshold?: number;
    classMap?: readonly TileId[];
    scaleX?: number;
    scaleY?: number;
    padX?: number;
    padY?: number;
  } = {}
): YoloBox[] {
  if (dims.length !== 3 || dims[0] !== 1) return [];

  const classMap = options.classMap ?? DEFAULT_YOLO_CLASS_MAP;
  const confThreshold = options.confThreshold ?? 0.35;
  const iouThreshold = options.iouThreshold ?? 0.45;
  const scaleX = options.scaleX ?? 1;
  const scaleY = options.scaleY ?? 1;
  const padX = options.padX ?? 0;
  const padY = options.padY ?? 0;

  const d1 = dims[1];
  const d2 = dims[2];
  // Detect layout using classMap size when unambiguous, else Ultralytics default (channels < anchors)
  const expectedChannels = 4 + classMap.length;
  const channelsFirst =
    d1 === expectedChannels && d2 !== expectedChannels
      ? true
      : d2 === expectedChannels && d1 !== expectedChannels
        ? false
        : d1 < d2;
  const numChannels = channelsFirst ? d1 : d2;
  const numAnchors = channelsFirst ? d2 : d1;
  const numClasses = numChannels - 4;
  if (numClasses <= 0) return [];

  const getVal = (anchor: number, channel: number): number =>
    channelsFirst
      ? outputData[channel * numAnchors + anchor]
      : outputData[anchor * numChannels + channel];

  const rawBoxes: YoloBox[] = [];

  for (let a = 0; a < numAnchors; a++) {
    let bestClass = -1;
    let bestConf = confThreshold;

    for (let c = 0; c < numClasses; c++) {
      const score = getVal(a, 4 + c);
      if (score > bestConf) {
        bestConf = score;
        bestClass = c;
      }
    }

    if (bestClass < 0 || bestClass >= classMap.length) continue;

    const cx = getVal(a, 0);
    const cy = getVal(a, 1);
    const w = getVal(a, 2);
    const h = getVal(a, 3);

    const x1 = (cx - w / 2 - padX) * scaleX;
    const y1 = (cy - h / 2 - padY) * scaleY;
    const x2 = (cx + w / 2 - padX) * scaleX;
    const y2 = (cy + h / 2 - padY) * scaleY;

    rawBoxes.push({
      x1,
      y1,
      x2,
      y2,
      classIndex: bestClass,
      tile: classMap[bestClass],
      confidence: bestConf,
    });
  }

  return applyNms(rawBoxes, iouThreshold);
}

/**
 * Sorts detected tiles along a physical rack left-to-right.
 */
export function sortRackDetectionsLeftToRight(boxes: readonly YoloBox[]): YoloBox[] {
  return [...boxes].sort((a, b) => {
    const cxA = (a.x1 + a.x2) / 2;
    const cxB = (b.x1 + b.x2) / 2;
    return cxA - cxB;
  });
}

/**
 * Lazy-loaded ONNX Runtime Web wrapper for local YOLOv8/YOLOv11 Riichi tile models.
 * Only downloads/initializes `onnxruntime-web` when a user explicitly loads a `.onnx` file.
 */
export class OnnxTileDetector {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private session: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private ort: any = null;
  private inputName = 'images';
  private inputSize = 640;
  public modelName = '';
  public classMap: readonly TileId[] = DEFAULT_YOLO_CLASS_MAP;

  get isLoaded(): boolean {
    return this.session !== null;
  }

  async loadFromFile(file: File, customClassMap?: readonly TileId[]): Promise<void> {
    const buffer = await file.arrayBuffer();
    await this.loadFromBuffer(buffer, file.name, customClassMap);
  }

  async loadFromBuffer(
    buffer: ArrayBuffer,
    name: string,
    customClassMap?: readonly TileId[]
  ): Promise<void> {
    const ort = await import('onnxruntime-web');
    this.ort = ort;
    if (customClassMap) this.classMap = customClassMap;

    const session = await ort.InferenceSession.create(new Uint8Array(buffer), {
      executionProviders: ['wasm'],
    });
    this.session = session;
    this.inputName = session.inputNames[0] ?? 'images';
    this.modelName = name;
  }

  unload(): void {
    this.session = null;
    this.modelName = '';
  }

  /**
   * Runs local YOLO detection on an HTMLCanvasElement / ImageData source and returns
   * left-to-right sorted Mahjong tile detections (with automatic Red 5 color post-check).
   */
  async detectCanvas(
    sourceCanvas: HTMLCanvasElement,
    options: { confThreshold?: number; allowAka?: boolean } = {}
  ): Promise<YoloBox[]> {
    if (!this.session || !this.ort) {
      throw new Error('ONNX model is not loaded.');
    }

    const S = this.inputSize;
    const srcW = sourceCanvas.width;
    const srcH = sourceCanvas.height;
    const ratio = Math.min(S / srcW, S / srcH);
    const newW = Math.round(srcW * ratio);
    const newH = Math.round(srcH * ratio);
    const padX = Math.floor((S - newW) / 2);
    const padY = Math.floor((S - newH) / 2);

    const canvas = document.createElement('canvas');
    canvas.width = S;
    canvas.height = S;
    const ctx = canvas.getContext('2d');
    if (!ctx) return [];

    ctx.fillStyle = '#727272';
    ctx.fillRect(0, 0, S, S);
    ctx.drawImage(sourceCanvas, 0, 0, srcW, srcH, padX, padY, newW, newH);

    const imgData = ctx.getImageData(0, 0, S, S).data;
    const floatData = new Float32Array(3 * S * S);
    const planeSize = S * S;

    for (let i = 0; i < planeSize; i++) {
      floatData[i] = imgData[i * 4] / 255;
      floatData[planeSize + i] = imgData[i * 4 + 1] / 255;
      floatData[planeSize * 2 + i] = imgData[i * 4 + 2] / 255;
    }

    const tensor = new this.ort.Tensor('float32', floatData, [1, 3, S, S]);
    const outputs = await this.session.run({ [this.inputName]: tensor });
    const firstOutput = outputs[this.session.outputNames[0]];

    const boxes = decodeYoloDetections(firstOutput.data as Float32Array, firstOutput.dims, {
      confThreshold: options.confThreshold ?? 0.35,
      classMap: this.classMap,
      scaleX: 1 / ratio,
      scaleY: 1 / ratio,
      padX,
      padY,
    });

    const sorted = sortRackDetectionsLeftToRight(boxes);

    // Post-check Red 5s using local pixel color heuristic when allowAka is enabled
    const srcCtx = sourceCanvas.getContext('2d');
    if ((options.allowAka ?? true) && srcCtx) {
      return sorted.map((box) => {
        if (box.tile !== '5m' && box.tile !== '5p' && box.tile !== '5s') return box;
        const bx = Math.max(0, Math.floor(box.x1));
        const by = Math.max(0, Math.floor(box.y1));
        const bw = Math.max(4, Math.min(srcW - bx, Math.floor(box.x2 - box.x1)));
        const bh = Math.max(4, Math.min(srcH - by, Math.floor(box.y2 - box.y1)));
        const crop = srcCtx.getImageData(bx, by, bw, bh);
        const patch: ImagePatch = { width: bw, height: bh, data: crop.data };
        const desc = extractTileDescriptor(patch);
        const { tile: maybeAka } = upgradeToAkaIfDetected(box.tile, desc, true);
        return { ...box, tile: maybeAka };
      });
    }

    return sorted;
  }
}

export const sharedOnnxDetector = new OnnxTileDetector();
