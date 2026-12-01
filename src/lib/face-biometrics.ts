export interface FaceExtractionResult {
  ok: boolean;
  descriptor?: number[];
  previewDataUrl?: string;
  detectionSource?: "NATIVE_FACE_DETECTOR" | "GEOMETRIC_ROI";
  qualityScore?: number;
  error?: string;
}

export interface FaceMatchCandidate {
  subjectId: string;
  name: string;
  code?: string;
  descriptor: number[];
}

export interface FaceMatchResult {
  matched: boolean;
  subjectId?: string;
  name?: string;
  code?: string;
  confidence: number;
  reason?: string;
}

type BrowserFaceDetection = {
  boundingBox: { x: number; y: number; width: number; height: number };
};

interface NativeFaceDetectorCtor {
  new (options?: { fastMode?: boolean; maxDetectedFaces?: number }): {
    detect: (source: CanvasImageSource) => Promise<BrowserFaceDetection[]>;
  };
}

function l2Normalize(vec: number[]): number[] {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i++) {
    sumSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(sumSq);
  if (norm < 1e-8) return vec.map(() => 0);
  return vec.map((v) => Number((v / norm).toFixed(5)));
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom < 1e-8) return 0;
  return Math.max(0, Math.min(1, dot / denom));
}

async function loadImageFromSrc(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not load photo for face analysis."));
    img.src = src;
  });
}

function analyzeFaceQuality(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): { valid: boolean; reason?: string; qualityScore: number } {
  const totalPixels = width * height;
  if (totalPixels === 0) return { valid: false, reason: "Empty image frame.", qualityScore: 0 };

  const lumas = new Float32Array(totalPixels);
  let sum = 0;
  let skinCount = 0;

  for (let i = 0; i < totalPixels; i++) {
    const r = rgba[i * 4];
    const g = rgba[i * 4 + 1];
    const b = rgba[i * 4 + 2];
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
    const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
    lumas[i] = y;
    sum += y;
    if (cb >= 77 && cb <= 132 && cr >= 130 && cr <= 178 && y > 40) {
      skinCount++;
    }
  }

  const mean = sum / totalPixels;
  let varianceSum = 0;
  let edgeSum = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const diff = lumas[idx] - mean;
      varianceSum += diff * diff;
      if (x > 0 && y > 0) {
        const gx = Math.abs(lumas[idx] - lumas[idx - 1]);
        const gy = Math.abs(lumas[idx] - lumas[idx - width]);
        edgeSum += gx + gy;
      }
    }
  }

  const stdDev = Math.sqrt(varianceSum / totalPixels);
  const edgeMean = edgeSum / totalPixels;
  const skinRatio = skinCount / totalPixels;

  if (mean < 28) {
    return {
      valid: false,
      reason: "Camera frame is too dark. Improve lighting and uncover lens.",
      qualityScore: 0.1,
    };
  }
  if (mean > 242) {
    return {
      valid: false,
      reason: "Camera frame is overexposed. Avoid strong backlight.",
      qualityScore: 0.2,
    };
  }
  if (stdDev < 13 || edgeMean < 5.5) {
    return {
      valid: false,
      reason: "No clear face features detected (blurry or uniform surface).",
      qualityScore: 0.25,
    };
  }
  if (skinRatio < 0.08) {
    return {
      valid: false,
      reason: "No human face detected inside the scanning oval. Position face centered.",
      qualityScore: 0.3,
    };
  }

  const quality = Math.min(1, 0.4 + Math.min(stdDev / 70, 0.3) + Math.min(edgeMean / 35, 0.3));
  return { valid: true, qualityScore: Number(quality.toFixed(2)) };
}

function buildDescriptorFromCanvas(canvas: HTMLCanvasElement): {
  descriptor: number[];
  valid: boolean;
  reason?: string;
  qualityScore: number;
} {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    return { descriptor: [], valid: false, reason: "Canvas unavailable.", qualityScore: 0 };
  }

  const imgData = ctx.getImageData(0, 0, w, h).data;
  const quality = analyzeFaceQuality(imgData, w, h);
  if (!quality.valid) {
    return { descriptor: [], valid: false, reason: quality.reason, qualityScore: quality.qualityScore };
  }

  const lumas = new Float32Array(w * h);
  const cbs = new Float32Array(w * h);
  const crs = new Float32Array(w * h);
  let meanLuma = 0;

  for (let i = 0; i < w * h; i++) {
    const r = imgData[i * 4];
    const g = imgData[i * 4 + 1];
    const b = imgData[i * 4 + 2];
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    const cb = -0.168736 * r - 0.331264 * g + 0.5 * b;
    const cr = 0.5 * r - 0.418688 * g - 0.081312 * b;
    lumas[i] = y;
    cbs[i] = cb;
    crs[i] = cr;
    meanLuma += y;
  }
  meanLuma /= w * h;

  let stdSum = 0;
  for (let i = 0; i < w * h; i++) {
    const d = lumas[i] - meanLuma;
    stdSum += d * d;
  }
  const stdLuma = Math.max(1e-5, Math.sqrt(stdSum / (w * h)));

  // 1) 8x8 normalized luminance grid (64 dims)
  const lumGrid: number[] = [];
  const bw8 = w / 8;
  const bh8 = h / 8;
  for (let gy = 0; gy < 8; gy++) {
    for (let gx = 0; gx < 8; gx++) {
      let sum = 0;
      let count = 0;
      const xStart = Math.floor(gx * bw8);
      const xEnd = Math.floor((gx + 1) * bw8);
      const yStart = Math.floor(gy * bh8);
      const yEnd = Math.floor((gy + 1) * bh8);
      for (let py = yStart; py < yEnd; py++) {
        for (let px = xStart; px < xEnd; px++) {
          sum += (lumas[py * w + px] - meanLuma) / stdLuma;
          count++;
        }
      }
      lumGrid.push(count > 0 ? sum / count : 0);
    }
  }

  // 2) 8x8 gradient magnitude grid (64 dims) for eyes/brows/nose/mouth structure
  const gradGrid: number[] = [];
  for (let gy = 0; gy < 8; gy++) {
    for (let gx = 0; gx < 8; gx++) {
      let gradSum = 0;
      let count = 0;
      const xStart = Math.max(1, Math.floor(gx * bw8));
      const xEnd = Math.min(w - 1, Math.floor((gx + 1) * bw8));
      const yStart = Math.max(1, Math.floor(gy * bh8));
      const yEnd = Math.min(h - 1, Math.floor((gy + 1) * bh8));
      for (let py = yStart; py < yEnd; py++) {
        for (let px = xStart; px < xEnd; px++) {
          const dx = lumas[py * w + px + 1] - lumas[py * w + px - 1];
          const dy = lumas[(py + 1) * w + px] - lumas[(py - 1) * w + px];
          gradSum += Math.sqrt(dx * dx + dy * dy) / stdLuma;
          count++;
        }
      }
      gradGrid.push(count > 0 ? gradSum / count : 0);
    }
  }

  // 3) 4x8 chrominance structure (32 Cb + 32 Cr = 64 dims)
  const cbGrid: number[] = [];
  const crGrid: number[] = [];
  const bw4 = w / 4;
  for (let gy = 0; gy < 8; gy++) {
    for (let gx = 0; gx < 4; gx++) {
      let cbSum = 0;
      let crSum = 0;
      let count = 0;
      const xStart = Math.floor(gx * bw4);
      const xEnd = Math.floor((gx + 1) * bw4);
      const yStart = Math.floor(gy * bh8);
      const yEnd = Math.floor((gy + 1) * bh8);
      for (let py = yStart; py < yEnd; py++) {
        for (let px = xStart; px < xEnd; px++) {
          cbSum += cbs[py * w + px] / 40;
          crSum += crs[py * w + px] / 40;
          count++;
        }
      }
      cbGrid.push(count > 0 ? cbSum / count : 0);
      crGrid.push(count > 0 ? crSum / count : 0);
    }
  }

  const descriptor = l2Normalize([
    ...l2Normalize(lumGrid),
    ...l2Normalize(gradGrid),
    ...l2Normalize([...cbGrid, ...crGrid]),
  ]);

  return { descriptor, valid: true, qualityScore: quality.qualityScore };
}

export async function extractFaceDescriptorFromSource(
  source: HTMLVideoElement | HTMLImageElement | string
): Promise<FaceExtractionResult> {
  if (typeof window === "undefined") {
    return { ok: false, error: "Face biometrics require a browser context." };
  }

  let el: HTMLVideoElement | HTMLImageElement;
  if (typeof source === "string") {
    try {
      el = await loadImageFromSrc(source);
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "Unable to load source image." };
    }
  } else {
    el = source;
  }

  const srcW =
    el instanceof HTMLVideoElement ? el.videoWidth : el.naturalWidth || el.width || 0;
  const srcH =
    el instanceof HTMLVideoElement ? el.videoHeight : el.naturalHeight || el.height || 0;

  if (srcW < 32 || srcH < 32) {
    return { ok: false, error: "Source resolution too small or camera stream not ready." };
  }

  // Try Chromium native FaceDetector first for precise bounding box alignment
  let cropX = Math.round(srcW * 0.22);
  let cropY = Math.round(srcH * 0.14);
  let cropW = Math.round(srcW * 0.56);
  let cropH = Math.round(srcH * 0.72);
  let detectionSource: "NATIVE_FACE_DETECTOR" | "GEOMETRIC_ROI" = "GEOMETRIC_ROI";

  const NativeDetector = (window as unknown as { FaceDetector?: NativeFaceDetectorCtor })
    .FaceDetector;

  if (NativeDetector) {
    try {
      const detector = new NativeDetector({ fastMode: true, maxDetectedFaces: 1 });
      const faces = await detector.detect(el);
      if (faces.length > 0) {
        const box = faces[0].boundingBox;
        cropX = Math.max(0, Math.round(box.x));
        cropY = Math.max(0, Math.round(box.y));
        cropW = Math.min(srcW - cropX, Math.round(box.width));
        cropH = Math.min(srcH - cropY, Math.round(box.height));
        detectionSource = "NATIVE_FACE_DETECTOR";
      } else {
        return {
          ok: false,
          error: "No face detected in frame. Look straight at the camera inside the frame guide.",
        };
      }
    } catch {
      // Fallback cleanly to centered ROI
    }
  }

  // Fallback portrait optimization: for uploaded portrait photos, center square crop works better than narrow oval
  if (detectionSource === "GEOMETRIC_ROI" && el instanceof HTMLImageElement) {
    cropX = Math.round(srcW * 0.15);
    cropY = Math.round(srcH * 0.08);
    cropW = Math.round(srcW * 0.7);
    cropH = Math.round(srcH * 0.8);
  }

  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return { ok: false, error: "2D Canvas context unavailable." };

  ctx.drawImage(el, cropX, cropY, Math.max(16, cropW), Math.max(16, cropH), 0, 0, 64, 64);

  const extracted = buildDescriptorFromCanvas(canvas);
  if (!extracted.valid) {
    return {
      ok: false,
      error: extracted.reason || "Could not verify face quality.",
      qualityScore: extracted.qualityScore,
    };
  }

  // Generate compact 160x160 JPEG thumbnail preview for biometric audit
  const thumbCanvas = document.createElement("canvas");
  thumbCanvas.width = 160;
  thumbCanvas.height = 160;
  const tCtx = thumbCanvas.getContext("2d");
  tCtx?.drawImage(el, cropX, cropY, Math.max(16, cropW), Math.max(16, cropH), 0, 0, 160, 160);
  const previewDataUrl = thumbCanvas.toDataURL("image/jpeg", 0.78);

  return {
    ok: true,
    descriptor: extracted.descriptor,
    previewDataUrl,
    detectionSource,
    qualityScore: extracted.qualityScore,
  };
}

export function findBestFaceMatch(
  probe: number[],
  candidates: FaceMatchCandidate[],
  threshold = 0.84
): FaceMatchResult {
  if (!candidates || candidates.length === 0) {
    return {
      matched: false,
      confidence: 0,
      reason: "No face-enrolled profiles found in the active roster.",
    };
  }

  const scored = candidates
    .map((c) => ({
      ...c,
      score: cosineSimilarity(probe, c.descriptor),
    }))
    .sort((a, b) => b.score - a.score);

  const best = scored[0];
  const second = scored[1];

  if (!best || best.score < threshold) {
    return {
      matched: false,
      confidence: Number(((best?.score || 0) * 100).toFixed(1)),
      reason: `Face did not match any enrolled profile (best similarity ${((best?.score || 0) * 100).toFixed(1)}%, required ${(threshold * 100).toFixed(0)}%).`,
    };
  }

  if (second && second.score > threshold - 0.04 && best.score - second.score < 0.02) {
    return {
      matched: false,
      confidence: Number((best.score * 100).toFixed(1)),
      reason: `Ambiguous match between ${best.name} and ${second.name}. Adjust lighting or re-scan closer.`,
    };
  }

  return {
    matched: true,
    subjectId: best.subjectId,
    name: best.name,
    code: best.code,
    confidence: Number((best.score * 100).toFixed(1)),
  };
}
