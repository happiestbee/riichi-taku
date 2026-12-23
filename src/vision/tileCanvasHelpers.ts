import { ALL_TILES_WITH_AKA, isAkaDora, type TileId } from '../engine/tiles';
import {
  extractTileDescriptor,
  type CalibratedTemplate,
  type ImagePatch,
  type TileDescriptor,
} from './tileMatcher';

export interface GuideBoxFraction {
  /** Center X fraction 0..1 */
  cx: number;
  /** Center Y fraction 0..1 */
  cy: number;
  /** Width fraction of video width */
  wFrac: number;
  /** Height fraction of video height (aspect ratio ~3:4 Mahjong tile) */
  hFrac: number;
}

export const DEFAULT_TILE_GUIDE: GuideBoxFraction = {
  cx: 0.5,
  cy: 0.5,
  wFrac: 0.34,
  hFrac: 0.56,
};

/**
 * Crops the centered Mahjong tile guide rectangle from an active HTMLVideoElement
 * into an ImagePatch + compact JPEG thumbnail dataURL.
 */
export function captureTileFromVideo(
  video: HTMLVideoElement,
  guide: GuideBoxFraction = DEFAULT_TILE_GUIDE,
  mirrorHorizontal = false
): { patch: ImagePatch; thumbnailDataUrl: string; canvas: HTMLCanvasElement } | null {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return null;

  // Enforce consistent 3:4 Mahjong tile aspect ratio centered inside frame
  const targetAspect = 0.72;
  let cropH = Math.round(vh * guide.hFrac);
  let cropW = Math.round(cropH * targetAspect);
  if (cropW > vw * 0.8) {
    cropW = Math.round(vw * 0.6);
    cropH = Math.round(cropW / targetAspect);
  }

  const sx = Math.max(0, Math.round(vw * guide.cx - cropW / 2));
  const sy = Math.max(0, Math.round(vh * guide.cy - cropH / 2));

  const outW = 72;
  const outH = 100;
  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  if (mirrorHorizontal) {
    ctx.translate(outW, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(video, sx, sy, cropW, cropH, 0, 0, outW, outH);

  const imgData = ctx.getImageData(0, 0, outW, outH);
  const thumbnailDataUrl = canvas.toDataURL('image/jpeg', 0.72);
  return {
    patch: { width: outW, height: outH, data: imgData.data },
    thumbnailDataUrl,
    canvas,
  };
}

/**
 * Captures the full video frame onto an offscreen canvas (used for full-rack ONNX YOLO scanning).
 */
export function captureFullFrameFromVideo(video: HTMLVideoElement): HTMLCanvasElement | null {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return null;
  const canvas = document.createElement('canvas');
  canvas.width = vw;
  canvas.height = vh;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, vw, vh);
  return canvas;
}

/**
 * Loads an uploaded File/Blob image onto a canvas and extracts a centered tile patch.
 */
export function loadImageFileToCanvas(file: File): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        URL.revokeObjectURL(url);
        reject(new Error('Could not initialize canvas context.'));
        return;
      }
      ctx.drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
      resolve(canvas);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to decode image file.'));
    };
    img.src = url;
  });
}

export function extractPatchFromCanvas(canvas: HTMLCanvasElement): {
  patch: ImagePatch;
  thumbnailDataUrl: string;
} {
  const outW = 72;
  const outH = 100;
  const scaled = document.createElement('canvas');
  scaled.width = outW;
  scaled.height = outH;
  const ctx = scaled.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(canvas, 0, 0, canvas.width, canvas.height, 0, 0, outW, outH);
  const imgData = ctx.getImageData(0, 0, outW, outH);
  return {
    patch: { width: outW, height: outH, data: imgData.data },
    thumbnailDataUrl: scaled.toDataURL('image/jpeg', 0.72),
  };
}

const MAN_KANJI = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
const WIND_CHARS = ['東', '南', '西', '北'];

/**
 * Renders a crisp canonical Japanese Riichi tile onto a 72x100 canvas
 * (used to seed an instant Starter Reference Pack for trying camera/photo scanning before full manual calibration).
 */
export function renderStarterTileCanvas(tile: TileId): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 72;
  canvas.height = 100;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

  // Ivory face
  ctx.fillStyle = '#fbf7ec';
  ctx.fillRect(0, 0, 72, 100);

  const red = isAkaDora(tile);
  const suit = tile[1];
  const rawNum = Number(tile[0]);
  const num = rawNum === 0 ? 5 : rawNum;

  const INK_DARK = '#16202a';
  const INK_BLUE = red ? '#c92a2a' : '#16457a';
  const INK_RED = '#c92a2a';
  const INK_GREEN = red ? '#c92a2a' : '#176b3b';

  const drawDot = (x: number, y: number, r: number, color: string) => {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, r * 0.48, 0, Math.PI * 2);
    ctx.strokeStyle = '#fbf7ec';
    ctx.lineWidth = Math.max(1.3, r * 0.16);
    ctx.stroke();
  };

  const drawStick = (x: number, y: number, h: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(x - 4, y, 8, h);
    ctx.fillStyle = '#fbf7ec';
    ctx.fillRect(x - 4, y + h / 2 - 1, 8, 2);
  };

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (suit === 'm') {
    ctx.font = 'bold 31px serif';
    ctx.fillStyle = red ? INK_RED : INK_DARK;
    ctx.fillText(MAN_KANJI[num - 1], 36, 30);
    ctx.font = 'bold 34px serif';
    ctx.fillStyle = INK_RED;
    ctx.fillText('萬', 36, 68);
  } else if (suit === 'p') {
    if (num === 1) {
      drawDot(36, 50, 21, INK_RED);
      drawDot(36, 50, 10, INK_GREEN);
    } else if (num === 2) {
      drawDot(36, 28, 11, INK_GREEN);
      drawDot(36, 72, 11, INK_BLUE);
    } else if (num === 3) {
      drawDot(20, 24, 9.5, INK_BLUE);
      drawDot(36, 50, 9.5, INK_RED);
      drawDot(52, 76, 9.5, INK_GREEN);
    } else if (num === 4) {
      drawDot(22, 28, 10, INK_BLUE);
      drawDot(50, 28, 10, INK_GREEN);
      drawDot(22, 72, 10, INK_GREEN);
      drawDot(50, 72, 10, INK_BLUE);
    } else if (num === 5) {
      drawDot(20, 25, 9, INK_BLUE);
      drawDot(52, 25, 9, INK_GREEN);
      drawDot(36, 50, 9, INK_RED);
      drawDot(20, 75, 9, INK_GREEN);
      drawDot(52, 75, 9, INK_BLUE);
    } else if (num === 6) {
      drawDot(22, 22, 8.8, INK_GREEN);
      drawDot(50, 22, 8.8, INK_GREEN);
      drawDot(22, 54, 8.8, INK_RED);
      drawDot(50, 54, 8.8, INK_RED);
      drawDot(22, 78, 8.8, INK_RED);
      drawDot(50, 78, 8.8, INK_RED);
    } else if (num === 7) {
      drawDot(18, 20, 7.5, INK_GREEN);
      drawDot(36, 28, 7.5, INK_GREEN);
      drawDot(54, 36, 7.5, INK_GREEN);
      drawDot(22, 58, 8, INK_RED);
      drawDot(50, 58, 8, INK_RED);
      drawDot(22, 80, 8, INK_RED);
      drawDot(50, 80, 8, INK_RED);
    } else if (num === 8) {
      [19, 39, 60, 80].forEach((y) => {
        drawDot(22, y, 7.8, INK_BLUE);
        drawDot(50, y, 7.8, INK_BLUE);
      });
    } else if (num === 9) {
      [21, 50, 79].forEach((y, ri) => {
        const c = ri === 0 ? INK_GREEN : ri === 1 ? INK_RED : INK_BLUE;
        drawDot(18, y, 7.4, c);
        drawDot(36, y, 7.4, c);
        drawDot(54, y, 7.4, c);
      });
    }
  } else if (suit === 's') {
    if (num === 1) {
      ctx.beginPath();
      ctx.ellipse(36, 55, 16, 20, 0, 0, Math.PI * 2);
      ctx.fillStyle = INK_GREEN;
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(36, 52, 11, 7, 0, 0, Math.PI * 2);
      ctx.fillStyle = INK_RED;
      ctx.fill();
    } else if (num === 2) {
      drawStick(36, 15, 29, INK_BLUE);
      drawStick(36, 55, 29, INK_GREEN);
    } else if (num === 3) {
      drawStick(36, 15, 28, INK_BLUE);
      drawStick(22, 55, 28, INK_GREEN);
      drawStick(50, 55, 28, INK_GREEN);
    } else if (num === 4) {
      drawStick(22, 16, 28, INK_BLUE);
      drawStick(50, 16, 28, INK_GREEN);
      drawStick(22, 55, 28, INK_GREEN);
      drawStick(50, 55, 28, INK_BLUE);
    } else if (num === 5) {
      drawStick(19, 16, 28, INK_GREEN);
      drawStick(53, 16, 28, INK_BLUE);
      drawStick(36, 36, 27, INK_RED);
      drawStick(19, 55, 28, INK_BLUE);
      drawStick(53, 55, 28, INK_GREEN);
    } else if (num === 6) {
      [19, 36, 53].forEach((x) => {
        drawStick(x, 16, 28, INK_GREEN);
        drawStick(x, 55, 28, INK_BLUE);
      });
    } else if (num === 7) {
      drawStick(36, 10, 21, INK_RED);
      [19, 36, 53].forEach((x) => {
        drawStick(x, 36, 22, INK_GREEN);
        drawStick(x, 63, 22, INK_BLUE);
      });
    } else if (num === 8) {
      [16, 29, 43, 56].forEach((x) => {
        drawStick(x, 15, 28, INK_GREEN);
        drawStick(x, 56, 28, INK_BLUE);
      });
    } else if (num === 9) {
      [12, 39, 66].forEach((y) => {
        drawStick(19, y, 21, INK_GREEN);
        drawStick(36, y, 21, INK_RED);
        drawStick(53, y, 21, INK_BLUE);
      });
    }
  } else {
    if (num <= 4) {
      ctx.font = 'bold 46px serif';
      ctx.fillStyle = INK_DARK;
      ctx.fillText(WIND_CHARS[num - 1], 36, 52);
    } else if (num === 5) {
      ctx.strokeStyle = '#c0cbd6';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(13, 14, 46, 72);
    } else if (num === 6) {
      ctx.font = 'bold 46px serif';
      ctx.fillStyle = INK_GREEN;
      ctx.fillText('發', 36, 52);
    } else {
      ctx.font = 'bold 48px serif';
      ctx.fillStyle = INK_RED;
      ctx.fillText('中', 36, 52);
    }
  }

  return canvas;
}

/**
 * Generates an instant 37-tile starter reference template pack from canonical SVG-style renders.
 * Users can test immediately and then override with real physical tile photos for maximum accuracy.
 */
export function buildStarterTemplates(): CalibratedTemplate[] {
  const now = Date.now();
  return ALL_TILES_WITH_AKA.map((tile) => {
    const canvas = renderStarterTileCanvas(tile);
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const descriptor: TileDescriptor = extractTileDescriptor({
      width: canvas.width,
      height: canvas.height,
      data: imgData.data,
    });
    return {
      id: `starter_${tile}`,
      tile,
      descriptor,
      thumbnailDataUrl: canvas.toDataURL('image/jpeg', 0.72),
      createdAt: now,
    };
  });
}
