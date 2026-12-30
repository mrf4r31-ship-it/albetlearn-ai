"use client";

import type { PoseCalibrationEntry } from "@/lib/companion/manifest";

const MASK_W = 128;
const MASK_H = 206;
const ALPHA_THRESHOLD = 20;

interface CachedAlphaMask {
  width: number;
  height: number;
  alpha: Uint8Array;
}

const alphaMaskCache = new Map<string, CachedAlphaMask>();
const inflightMasks = new Set<string>();

/**
 * Downsamples an active character frame to an offscreen ~128x206 alpha buffer once per URL.
 * Used for exact silhouette click-through (transparent pixels pass clicks to UI behind Makima).
 */
export function ensureAlphaMaskLoaded(url: string): void {
  if (
    typeof window === "undefined" ||
    !url ||
    alphaMaskCache.has(url) ||
    inflightMasks.has(url)
  ) {
    return;
  }
  inflightMasks.add(url);

  const img = new Image();
  img.crossOrigin = "anonymous";
  img.decoding = "async";
  img.onload = () => {
    inflightMasks.delete(url);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = MASK_W;
      canvas.height = MASK_H;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;
      ctx.clearRect(0, 0, MASK_W, MASK_H);
      ctx.drawImage(img, 0, 0, MASK_W, MASK_H);
      const data = ctx.getImageData(0, 0, MASK_W, MASK_H).data;
      const alpha = new Uint8Array(MASK_W * MASK_H);
      for (let i = 0; i < MASK_W * MASK_H; i++) {
        alpha[i] = data[i * 4 + 3];
      }
      alphaMaskCache.set(url, { width: MASK_W, height: MASK_H, alpha });
    } catch {
      // Ignore tainted canvas or headless decode restrictions
    }
  };
  img.onerror = () => {
    inflightMasks.delete(url);
  };
  img.src = url;
}

/**
 * Converts a DOM coordinate inside the character rect into calibrated WebGL UV space
 * (u: 0..1 left->right, v: 0..1 bottom->top), accounting for inverse POSE_CALIBRATION.
 */
export function domPointToCalibratedUv(
  clientX: number,
  clientY: number,
  rect: DOMRect,
  calibration?: PoseCalibrationEntry
): {
  rawU: number;
  rawV: number;
  calU: number;
  calV: number;
  normX: number;
  normYTop: number;
} {
  const normX = rect.width > 0 ? (clientX - rect.left) / rect.width : 0.5;
  const normYTop = rect.height > 0 ? (clientY - rect.top) / rect.height : 0.5;
  const rawU = Math.max(0, Math.min(1, normX));
  const rawV = Math.max(0, Math.min(1, 1 - normYTop));

  if (!calibration) {
    return { rawU, rawV, calU: rawU, calV: rawV, normX, normYTop };
  }

  // Match fragment shader's calibrateUv() exactly:
  // pivot = (0.5, cal.originY); shifted = uv - (cal.offsetX, cal.offsetY);
  // out = (shifted - pivot) / max(cal.scale, 0.01) + pivot
  const pivotX = 0.5;
  const pivotY = calibration.originY;
  const scale = Math.max(calibration.scale, 0.01);
  const calU = (rawU - calibration.offsetX - pivotX) / scale + pivotX;
  const calV = (rawV - calibration.offsetY - pivotY) / scale + pivotY;

  return { rawU, rawV, calU, calV, normX, normYTop };
}

/**
 * Returns true if the pixel at the given calibrated WebGL UV is opaque (on Makima's silhouette).
 * While a frame's alpha mask is still loading, uses a conservative central silhouette fallback
 * so immediate clicks on her body work while outer transparent corners remain click-through.
 */
export function isSilhouetteOpaqueAtUv(
  url: string,
  calU: number,
  calV: number
): boolean {
  if (calU < 0.002 || calU > 0.998 || calV < 0.002 || calV > 0.998) {
    return false;
  }

  const mask = alphaMaskCache.get(url);
  if (!mask) {
    ensureAlphaMaskLoaded(url);
    // Conservative silhouette ellipse fallback before mask decodes
    const nx = (calU - 0.51) / 0.34;
    const ny = (calV - 0.48) / 0.47;
    return nx * nx + ny * ny <= 1.0;
  }

  const px = Math.max(0, Math.min(mask.width - 1, Math.round(calU * (mask.width - 1))));
  // Canvas imageData row 0 is top (v = 1), row H-1 is bottom (v = 0)
  const py = Math.max(
    0,
    Math.min(mask.height - 1, Math.round((1 - calV) * (mask.height - 1)))
  );

  // Sample a tiny 3x3 neighborhood max so thin hair strands / edges feel forgiving
  let maxA = 0;
  for (let dy = -1; dy <= 1; dy++) {
    const sy = py + dy;
    if (sy < 0 || sy >= mask.height) continue;
    const rowOff = sy * mask.width;
    for (let dx = -1; dx <= 1; dx++) {
      const sx = px + dx;
      if (sx < 0 || sx >= mask.width) continue;
      const a = mask.alpha[rowOff + sx];
      if (a > maxA) maxA = a;
    }
  }
  return maxA >= ALPHA_THRESHOLD;
}

export function isSilhouetteOpaqueAtClientPoint(
  url: string,
  clientX: number,
  clientY: number,
  rect: DOMRect,
  calibration?: PoseCalibrationEntry
): boolean {
  if (
    clientX < rect.left ||
    clientX > rect.right ||
    clientY < rect.top ||
    clientY > rect.bottom
  ) {
    return false;
  }
  const { calU, calV } = domPointToCalibratedUv(
    clientX,
    clientY,
    rect,
    calibration
  );
  return isSilhouetteOpaqueAtUv(url, calU, calV);
}
