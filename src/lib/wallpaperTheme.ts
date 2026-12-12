/** 壁纸文字色调：light = 白字，dark = 深色字 */
export type TextTone = "light" | "dark";

export interface WallpaperTone {
  /** 顶部页面标题 */
  top: TextTone;
  /** 中部问候语 */
  mid: TextTone;
  /** 底部导航 */
  bottom: TextTone;
}

/** 内置壁纸分类 */
export type WallpaperCategory = "color" | "green";

/**
 * 内置壁纸与配套主题色。
 * 每张壁纸取画面里最有代表性的色相作为主色，选中壁纸时整站主色一起切换；
 * 色值都压暗到白字仍可读的亮度，避免按钮文字发虚。
 *
 * tone 是按画面实际明暗预先测好的文字色调：
 * 取样失败（例如自定义壁纸读不到像素）时先用它打底，
 * 保证任何情况下都不会退回默认的深灰文字。
 */
export const BUILTIN_WALLPAPERS = [
  {
    // 暮色里的孤舟与远山，取暖橙
    id: "color-1",
    category: "color",
    nameKey: "settings.wallpaperCalmBoat",
    themeColor: "#C2713D",
    tone: { top: "light", mid: "dark", bottom: "dark" },
  },
  {
    // 几何彩环，取湖蓝
    id: "color-2",
    category: "color",
    nameKey: "settings.wallpaperGeometric",
    themeColor: "#2C8DD3",
    tone: { top: "dark", mid: "dark", bottom: "dark" },
  },
  {
    // 蓝色流体，取深海蓝
    id: "color-3",
    category: "color",
    nameKey: "settings.wallpaperBlueFluid",
    themeColor: "#1E8BB9",
    tone: { top: "dark", mid: "dark", bottom: "dark" },
  },
  {
    // 紫粉流体，取深紫
    id: "color-4",
    category: "color",
    nameKey: "settings.wallpaperVioletFluid",
    themeColor: "#301BA7",
    tone: { top: "dark", mid: "dark", bottom: "dark" },
  },
  {
    // 银杏叶与浅绿底色，取叶脉绿
    id: "green-1",
    category: "green",
    nameKey: "settings.wallpaperGinkgo",
    themeColor: "#4E7A18",
    tone: { top: "dark", mid: "dark", bottom: "dark" },
  },
  {
    // 麦田里的一朵花，取田野绿
    id: "green-2",
    category: "green",
    nameKey: "settings.wallpaperPoppyField",
    themeColor: "#6E8414",
    tone: { top: "dark", mid: "dark", bottom: "dark" },
  },
  {
    // 破土而出的新芽，取嫩芽绿
    id: "green-3",
    category: "green",
    nameKey: "settings.wallpaperSeedling",
    themeColor: "#3F7A12",
    tone: { top: "dark", mid: "dark", bottom: "light" },
  },
  {
    // 秋叶与晴空，取远山青
    id: "green-4",
    category: "green",
    nameKey: "settings.wallpaperAutumnSky",
    themeColor: "#22788F",
    tone: { top: "dark", mid: "dark", bottom: "dark" },
  },
] as const;

/** 品牌蓝，也是没有壁纸时的默认主题色 */
export const BRAND_THEME_COLOR = "#2F6BFF";

export function builtinWallpaperById(id: string) {
  return BUILTIN_WALLPAPERS.find((item) => item.id === id) ?? null;
}

/** 内置壁纸图片地址 */
export function builtinWallpaperImage(id: string): string {
  return `/img/wallpapers/${id}.jpg`;
}

export function builtinWallpaperThemeColor(wallpaper: string): string | null {
  return builtinWallpaperById(wallpaper)?.themeColor ?? null;
}

export function builtinWallpaperTone(wallpaper: string): WallpaperTone | null {
  return builtinWallpaperById(wallpaper)?.tone ?? null;
}

export function builtinWallpaperCategory(wallpaper: string): WallpaperCategory | null {
  return builtinWallpaperById(wallpaper)?.category ?? null;
}

/** 同一张自定义壁纸只解析一次，首页与设置页共享结果 */
const accentCache = new Map<string, string | null>();

/**
 * 从用户上传的壁纸中提取主题色。
 *
 * 统计整张图里占比最高的高饱和色相，再把亮度压到与内置壁纸主色接近的区间，
 * 这样按钮白字依然清晰，同时界面上又能看出这张图的色调。
 */
export async function extractImageAccentColor(src: string): Promise<string | null> {
  if (accentCache.has(src)) return accentCache.get(src) ?? null;

  const image = await loadImage(src);
  if (!image) {
    accentCache.set(src, null);
    return null;
  }

  const color = pickDominantColor(image.source, image.width, image.height);
  accentCache.set(src, color);
  return color;
}

interface LoadedImage {
  source: CanvasImageSource;
  width: number;
  height: number;
}

/**
 * 读取图片用于取色。
 * Tauri 的 asset 协议下跨源图片可能无法直接解码，失败时回退到 fetch + createImageBitmap。
 */
async function loadImage(src: string): Promise<LoadedImage | null> {
  const image = await new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });

  if (image && image.naturalWidth > 0) {
    return { source: image, width: image.naturalWidth, height: image.naturalHeight };
  }

  try {
    const response = await fetch(src);
    if (!response.ok) return null;
    const bitmap = await createImageBitmap(await response.blob());
    return { source: bitmap, width: bitmap.width, height: bitmap.height };
  } catch {
    return null;
  }
}

function pickDominantColor(
  source: CanvasImageSource,
  naturalWidth: number,
  naturalHeight: number,
): string | null {
  const width = 96;
  const height = Math.max(1, Math.round((naturalHeight / naturalWidth) * width));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;

  try {
    ctx.drawImage(source, 0, 0, width, height);
  } catch {
    return null;
  }

  let pixels: Uint8ClampedArray;
  try {
    pixels = ctx.getImageData(0, 0, width, height).data;
  } catch {
    return null;
  }

  // 按 4 bit/通道分桶累加：权重 = 饱和度，避免灰白天空、黑色阴影抢走主色
  const buckets = new Map<number, { weight: number; r: number; g: number; b: number }>();
  for (let i = 0; i < pixels.length; i += 4) {
    const alpha = pixels[i + 3];
    if (alpha < 128) continue;

    const r = pixels[i];
    const g = pixels[i + 1];
    const b = pixels[i + 2];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const lightness = (max + min) / 510;
    const saturation = max === min ? 0 : (max - min) / (255 - Math.abs(max + min - 255));

    if (saturation < 0.18) continue;
    if (lightness < 0.1 || lightness > 0.92) continue;

    const weight = saturation * saturation;
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.weight += weight;
      bucket.r += r * weight;
      bucket.g += g * weight;
      bucket.b += b * weight;
    } else {
      buckets.set(key, { weight, r: r * weight, g: g * weight, b: b * weight });
    }
  }

  let best: { weight: number; r: number; g: number; b: number } | null = null;
  for (const bucket of buckets.values()) {
    if (!best || bucket.weight > best.weight) best = bucket;
  }
  if (!best || best.weight <= 0) return null;

  const r = Math.round(best.r / best.weight);
  const g = Math.round(best.g / best.weight);
  const b = Math.round(best.b / best.weight);
  return normalizeAccent(r, g, b);
}

/** 把取到的颜色压到可用作主色的亮度，保证白字对比度 */
function normalizeAccent(r: number, g: number, b: number): string {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;

  let hue = 0;
  if (delta !== 0) {
    if (max === rn) hue = ((gn - bn) / delta) % 6;
    else if (max === gn) hue = (bn - rn) / delta + 2;
    else hue = (rn - gn) / delta + 4;
    hue *= 60;
    if (hue < 0) hue += 360;
  }

  const saturation = Math.min(0.72, Math.max(0.5, delta === 0 ? 0.5 : delta / (1 - Math.abs(max + min - 1))));
  // 与内置壁纸主色保持同一亮度区间，白字不会发虚
  const lightness = Math.min(0.5, Math.max(0.38, (max + min) / 2));

  return hslToHex(hue, saturation, lightness);
}

function hslToHex(h: number, s: number, l: number): string {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;

  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];

  const toHex = (value: number) =>
    Math.round((value + m) * 255)
      .toString(16)
      .padStart(2, "0");

  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}
