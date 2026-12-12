/** 导航位置：底部 / 顶部 / 左侧 / 右侧 */
export type NavPosition = "bottom" | "top" | "left" | "right";
/** 导航样式：纯文字 / 胶囊 / 下划线 */
export type NavStyle = "text" | "pill" | "underline";
/** 首页布局：左右分栏 / 居中 / 上下堆叠 */
export type HomeLayout = "split" | "center" | "stack";
/** 字体方案，只使用系统自带字体，避免缺席字体导致布局崩坏 */
export type UIThemeFont = "system" | "serif" | "mono";
/** 按钮形状 */
export type UIThemeButtonShape = "rounded" | "pill" | "square";
/** 界面密度 */
export type UIThemeDensity = "compact" | "normal" | "relaxed";

export interface UIThemeTokens {
  /** 主题主色 */
  primary: string;
  /** 全局圆角（2 - 14） */
  radius: number;
  font: UIThemeFont;
  button_shape: UIThemeButtonShape;
  density: UIThemeDensity;
}

export interface UIThemeNav {
  position: NavPosition;
  style: NavStyle;
  show_labels: boolean;
  show_account: boolean;
  /** 导航项顺序，不允许删除必要入口 */
  items: string[];
}

/** 首页内置组件，用户可以在工坊里删掉它们，用组件库重新搭建 */
export type UIThemeHomeBuiltin = "version" | "actions" | "launch";

export interface UIThemeHome {
  layout: HomeLayout;
  /** 被用户隐藏的内置组件 */
  hidden: UIThemeHomeBuiltin[];
}

export interface UIThemeBackground {
  /** 内置壁纸 id 或 solid:#RRGGBB */
  wallpaper: string;
  /** 自定义壁纸文件路径；非空时优先于内置壁纸 */
  image: string;
  opacity: number;
  blur: number;
}

/** 可拖拽模块类型，全部对应启动器内真实存在的功能入口 */
export type UIThemeWidgetKind =
  | "quickLaunch"
  | "stopButton"
  | "openFolderButton"
  | "refreshButton"
  | "installButton"
  | "addAccountButton"
  | "importButton"
  | "studioButton"
  | "versionCard"
  | "accountCard"
  | "multiplayerCard"
  | "serverCard"
  | "recommendationCard"
  | "systemCard"
  | "memoryCard"
  | "notice"
  | "navBar"
  | "pageTitle"
  | "pageTabs"
  | "searchBar"
  | "accountBadge"
  | "logPanel"
  | "progressCard"
  | "versionBadge";

/** 模块尺寸档位 */
export type UIThemeWidgetScale = "sm" | "md" | "lg";

/** 模块生效范围：全部页面或指定页面 */
export type UIThemeWidgetScope =
  | "all"
  | "home"
  | "versions"
  | "multiplayer"
  | "accounts"
  | "settings";

/** 用户从组件库拖到画布上的模块 */
export interface UIThemeWidget {
  id: string;
  kind: UIThemeWidgetKind;
  /** 生效页面，让同一套主题可以分别设计每个界面 */
  scope: UIThemeWidgetScope;
  /** 相对画布的百分比坐标，取值 0 - 100 */
  x: number;
  y: number;
  scale: UIThemeWidgetScale;
  /** 单个模块的圆角覆盖，null 表示跟随主题 */
  radius: number | null;
  opacity: number;
  /** 公告模块的自定义文字，其余模块忽略该字段 */
  text: string;
}

export interface UIThemeLayout {
  widgets: UIThemeWidget[];
}

/** `.lui` 主题文件结构：纯数据，不含任何可执行内容 */
export interface UITheme {
  format: "lanyou-ui";
  version: number;
  id: string;
  name: string;
  author: string;
  /** 内置主题不可删除 */
  builtin: boolean;
  tokens: UIThemeTokens;
  nav: UIThemeNav;
  home: UIThemeHome;
  background: UIThemeBackground;
  /** 画布上自由摆放的模块 */
  layout: UIThemeLayout;
  /** 被用户删除的内置组件 id，例如 home.version、accounts.header */
  hidden: string[];
  created_at: string;
}

/** 必须保留的导航入口，主题不能把它们删掉 */
export const REQUIRED_NAV_ITEMS = [
  "home",
  "download",
  "multiplayer",
  "accounts",
  "settings",
] as const;
