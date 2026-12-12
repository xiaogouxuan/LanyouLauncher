import type {
  HomeLayout,
  NavPosition,
  NavStyle,
  UITheme,
  UIThemeButtonShape,
  UIThemeDensity,
  UIThemeFont,
  UIThemeTokens,
  UIThemeWidget,
  UIThemeWidgetKind,
  UIThemeWidgetScale,
  UIThemeWidgetScope,
} from "@/types/uiTheme";
import { REQUIRED_NAV_ITEMS } from "@/types/uiTheme";

/** 字体方案：只使用系统字体，任何机器上都不会缺字 */
export const UI_FONT_STACKS: Record<UIThemeFont, string> = {
  system:
    '"Segoe UI Variable Text", "Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", system-ui, sans-serif',
  serif:
    'Georgia, "Songti SC", "SimSun", "Noto Serif CJK SC", "Times New Roman", serif',
  mono:
    '"Cascadia Mono", Consolas, "Sarasa Mono SC", "Microsoft YaHei UI", ui-monospace, monospace',
};

/** 界面密度系数：只影响共享组件与导航的间距，不缩放文字 */
export const UI_DENSITY_FACTOR: Record<UIThemeDensity, number> = {
  compact: 0.9,
  normal: 1,
  relaxed: 1.12,
};

export const NAV_POSITIONS: NavPosition[] = ["bottom", "top", "left", "right"];
export const NAV_STYLES: NavStyle[] = ["text", "pill", "underline"];
export const HOME_LAYOUTS: HomeLayout[] = ["split", "center", "stack"];
export const BUTTON_SHAPES: UIThemeButtonShape[] = ["rounded", "pill", "square"];
export const THEME_FONTS: UIThemeFont[] = ["system", "serif", "mono"];
export const THEME_DENSITIES: UIThemeDensity[] = ["compact", "normal", "relaxed"];
export const WIDGET_KINDS: UIThemeWidgetKind[] = [
  "quickLaunch",
  "stopButton",
  "openFolderButton",
  "refreshButton",
  "installButton",
  "addAccountButton",
  "importButton",
  "studioButton",
  "versionCard",
  "accountCard",
  "multiplayerCard",
  "serverCard",
  "recommendationCard",
  "systemCard",
  "memoryCard",
  "notice",
  "navBar",
  "pageTitle",
  "pageTabs",
  "searchBar",
  "accountBadge",
  "logPanel",
  "progressCard",
  "versionBadge",
];
export const WIDGET_SCALES: UIThemeWidgetScale[] = ["sm", "md", "lg"];
export const WIDGET_SCOPES: UIThemeWidgetScope[] = [
  "all",
  "home",
  "versions",
  "multiplayer",
  "accounts",
  "settings",
];

export const BUILTIN_THEME_ID = "lanyou-default";

/** 默认主题：与当前启动器外观一致，保证升级后界面不变 */
export const DEFAULT_UI_THEME: UITheme = {
  format: "lanyou-ui",
  version: 1,
  id: BUILTIN_THEME_ID,
  name: "蓝柚默认",
  author: "LanyouLauncher",
  builtin: true,
  tokens: {
    primary: "#2F6BFF",
    radius: 6,
    font: "system",
    button_shape: "rounded",
    density: "normal",
  },
  nav: {
    position: "bottom",
    style: "text",
    show_labels: true,
    show_account: true,
    items: [...REQUIRED_NAV_ITEMS],
  },
  home: { layout: "split", hidden: [] },
  background: { wallpaper: "color-1", image: "", opacity: 1, blur: 0 },
  layout: { widgets: [] },
  hidden: [],
  created_at: "2026-01-01T00:00:00.000Z",
};

function clamp(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function pick<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

function isHexColor(value: unknown): value is string {
  return typeof value === "string" && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(value);
}

/** 生成模块 id，保证同一主题内不重复 */
export function createWidgetId(): string {
  return `widget-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

/** 收敛画布模块：位置越界会被拉回，非法类型直接丢弃 */
function normalizeWidgets(input: unknown): UIThemeWidget[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const widgets: UIThemeWidget[] = [];
  for (const raw of input) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Partial<UIThemeWidget>;
    if (!WIDGET_KINDS.includes(item.kind as UIThemeWidgetKind)) continue;
    const id =
      typeof item.id === "string" && item.id.trim() ? item.id.trim().slice(0, 64) : createWidgetId();
    if (seen.has(id)) continue;
    seen.add(id);
    widgets.push({
      id,
      kind: item.kind as UIThemeWidgetKind,
      scope: WIDGET_SCOPES.includes(item.scope as UIThemeWidgetScope)
        ? (item.scope as UIThemeWidgetScope)
        : "all",
      x: clamp(Number(item.x), 0, 96, 8),
      y: clamp(Number(item.y), 0, 96, 8),
      scale: WIDGET_SCALES.includes(item.scale as UIThemeWidgetScale)
        ? (item.scale as UIThemeWidgetScale)
        : "md",
      radius:
        item.radius === null || item.radius === undefined
          ? null
          : Math.round(clamp(Number(item.radius), 0, 28, 6)),
      opacity: clamp(Number(item.opacity), 0.3, 1, 1),
      text: typeof item.text === "string" ? item.text.slice(0, 80) : "",
    });
    // 画布最多容纳 24 个模块，避免布局彻底失控
    if (widgets.length >= 24) break;
  }
  return widgets;
}

/** 把外部传入的主题（旧设置、导入文件）收敛成合法结构 */
export function normalizeUITheme(input: unknown): UITheme {
  const source = (input && typeof input === "object" ? input : {}) as Partial<UITheme>;
  const tokens = (source.tokens ?? {}) as Partial<UIThemeTokens>;
  const nav = (source.nav ?? {}) as Partial<UITheme["nav"]>;
  const home = (source.home ?? {}) as Partial<UITheme["home"]>;
  const background = (source.background ?? {}) as Partial<UITheme["background"]>;

  // 旧版本把首页三个组件记在 home.hidden 里，这里迁移到全局隐藏列表
  const legacyHomeHidden: string[] = Array.isArray(home.hidden)
    ? home.hidden.map((key) => `home.${String(key)}`)
    : [];
  const hiddenList = Array.isArray(source.hidden)
    ? source.hidden.filter((key): key is string => typeof key === "string")
    : [];
  const hidden = Array.from(new Set([...hiddenList, ...legacyHomeHidden]))
    .filter((key) => key.length > 0 && key.length <= 64)
    .slice(0, 80);

  // 导航项允许用户自由删除；全部删光时回退到默认入口，保证界面还能用
  const knownItems = [...REQUIRED_NAV_ITEMS] as string[];
  const items = Array.isArray(nav.items)
    ? Array.from(new Set(nav.items.filter((item): item is string => typeof item === "string" && knownItems.includes(item))))
    : [];
  if (items.length === 0) items.push(...knownItems);

  return {
    format: "lanyou-ui",
    version: 1,
    id:
      typeof source.id === "string" && source.id.trim()
        ? source.id.trim().slice(0, 64)
        : BUILTIN_THEME_ID,
    name:
      typeof source.name === "string" && source.name.trim()
        ? source.name.trim().slice(0, 40)
        : DEFAULT_UI_THEME.name,
    author:
      typeof source.author === "string" && source.author.trim()
        ? source.author.trim().slice(0, 40)
        : DEFAULT_UI_THEME.author,
    builtin: source.builtin === true,
    tokens: {
      primary: isHexColor(tokens.primary) ? tokens.primary : DEFAULT_UI_THEME.tokens.primary,
      radius: Math.round(clamp(Number(tokens.radius), 2, 14, DEFAULT_UI_THEME.tokens.radius)),
      font: pick(tokens.font, THEME_FONTS, DEFAULT_UI_THEME.tokens.font),
      button_shape: pick(
        tokens.button_shape,
        BUTTON_SHAPES,
        DEFAULT_UI_THEME.tokens.button_shape,
      ),
      density: pick(tokens.density, THEME_DENSITIES, DEFAULT_UI_THEME.tokens.density),
    },
    nav: {
      position: pick(nav.position, NAV_POSITIONS, DEFAULT_UI_THEME.nav.position),
      style: pick(nav.style, NAV_STYLES, DEFAULT_UI_THEME.nav.style),
      show_labels: nav.show_labels !== false,
      show_account: nav.show_account !== false,
      items,
    },
    home: {
      layout: pick(home.layout, HOME_LAYOUTS, DEFAULT_UI_THEME.home.layout),
      hidden: [],
    },
    layout: { widgets: normalizeWidgets((source.layout as Partial<UITheme["layout"]> | undefined)?.widgets) },
    background: {
      wallpaper:
        typeof background.wallpaper === "string" && background.wallpaper.trim()
          ? background.wallpaper.trim()
          : DEFAULT_UI_THEME.background.wallpaper,
      image: typeof background.image === "string" ? background.image.trim() : "",
      opacity: clamp(Number(background.opacity), 0.2, 1, DEFAULT_UI_THEME.background.opacity),
      blur: clamp(Number(background.blur), 0, 20, DEFAULT_UI_THEME.background.blur),
    },
    hidden,
    created_at:
      typeof source.created_at === "string" && source.created_at
        ? source.created_at
        : new Date().toISOString(),
  };
}

/** 校验导入文件：格式不对直接拒绝，避免把乱七八糟的 JSON 当主题 */
export function parseUIThemeFile(raw: unknown): UITheme | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Partial<UITheme>;
  if (value.format !== "lanyou-ui") return null;
  if (value.version !== 1) return null;
  return normalizeUITheme(value);
}

/** 生成唯一 id，避免同名主题互相覆盖 */
export function createThemeId(): string {
  return `theme-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const value = hex.replace("#", "");
  const full =
    value.length === 3
      ? value
          .split("")
          .map((char) => char + char)
          .join("")
      : value;
  if (full.length !== 6) return null;
  const number = Number.parseInt(full, 16);
  if (Number.isNaN(number)) return null;
  return { r: (number >> 16) & 255, g: (number >> 8) & 255, b: number & 255 };
}

/** 主题对应的圆角，按钮形状单独处理 */
export function themeRadii(tokens: UIThemeTokens): {
  card: number;
  button: number;
  input: number;
  window: number;
} {
  const radius = Math.round(clamp(tokens.radius, 2, 14, 6));
  const button =
    tokens.button_shape === "pill" ? 999 : tokens.button_shape === "square" ? 0 : radius;
  return { card: radius + 1, button, input: radius, window: radius + 2 };
}

/** 生成可挂到元素上的 CSS 变量，用于工坊预览与全局应用 */
export function uiThemeCssVars(theme: UITheme): Record<string, string> {
  const radii = themeRadii(theme.tokens);
  const rgb = hexToRgb(theme.tokens.primary);
  const vars: Record<string, string> = {
    "--radius-card": `${radii.card}px`,
    "--radius-btn": `${radii.button}px`,
    "--radius-input": `${radii.input}px`,
    "--radius-window": `${radii.window}px`,
    "--ui-font-family": UI_FONT_STACKS[theme.tokens.font],
    "--ui-density": String(UI_DENSITY_FACTOR[theme.tokens.density]),
  };
  if (rgb) {
    const triple = `${rgb.r} ${rgb.g} ${rgb.b}`;
    vars["--accent-color"] = theme.tokens.primary;
    vars["--accent-rgb"] = triple;
    vars["--theme-color"] = theme.tokens.primary;
    vars["--theme-color-rgb"] = `${rgb.r}, ${rgb.g}, ${rgb.b}`;
    vars["--accent-soft"] = `color-mix(in srgb, ${theme.tokens.primary} 12%, transparent)`;
    vars["--accent-muted"] = `color-mix(in srgb, ${theme.tokens.primary} 7%, transparent)`;
    vars["--accent-border"] = `color-mix(in srgb, ${theme.tokens.primary} 32%, transparent)`;
    vars["--nav-pill-text"] = isLightColor(rgb) ? "#15161A" : "#FFFFFF";
  }
  return vars;
}

function isLightColor(rgb: { r: number; g: number; b: number }): boolean {
  const luminance = (0.2126 * rgb.r + 0.7152 * rgb.g + 0.0722 * rgb.b) / 255;
  return luminance > 0.62;
}

/** 把主题套用到整个启动器（主色由设置里的 theme_color 统一管理，这里只负责布局变量） */
export function applyUITheme(theme: UITheme): void {
  const root = document.documentElement;
  const radii = themeRadii(theme.tokens);
  root.style.setProperty("--radius-card", `${radii.card}px`);
  root.style.setProperty("--radius-btn", `${radii.button}px`);
  root.style.setProperty("--radius-input", `${radii.input}px`);
  root.style.setProperty("--radius-window", `${radii.window}px`);
  root.style.setProperty("--ui-font-family", UI_FONT_STACKS[theme.tokens.font]);
  root.style.setProperty("--ui-density", String(UI_DENSITY_FACTOR[theme.tokens.density]));
  root.dataset.uiNav = theme.nav.position;
}
