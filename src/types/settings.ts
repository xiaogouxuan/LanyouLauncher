export type ThemeMode = "light" | "dark" | "system";
export type DownloadSource = "official" | "bmclapi";
export type JavaMirror = "tsinghua" | "nju" | "adoptium";
export type UIMaterial = "solid" | "frosted" | "liquid";
/** 游戏进程优先级 */
export type GamePriority = "low" | "normal" | "high" | "extreme";

export type { UITheme } from "./uiTheme";
import type { UITheme } from "./uiTheme";

export interface Settings {
  language: string;
  theme: ThemeMode;
  download_source: DownloadSource;
  java_paths: string[];
  default_memory: number;
  default_game_dir: string;
  auto_update: boolean;
  wallpaper: string;
  background_image: string;
  background_opacity: number;
  background_blur: number;
  theme_color: string;
  /** 主题色是否跟随内置壁纸：选壁纸时为 true，手动选色后自动关闭 */
  theme_color_auto: boolean;
  ui_material: UIMaterial;
  close_after_launch: boolean;
  default_isolation: boolean;
  /** Java 下载镜像，默认清华大学 */
  java_mirror: JavaMirror;
  /** 是否已完成首次启动的 Java 运行环境准备 */
  first_launch_done: boolean;
  /** 首页是否显示“为你推荐”，默认关闭 */
  home_show_recommendations: boolean;
  /** 自动分配给游戏的内存比例（物理内存百分比，默认 50） */
  memory_percent: number;
  /** 游戏进程优先级 */
  game_priority: GamePriority;
  /** 当前启用的界面主题（蓝柚界面工坊产出） */
  ui_theme: UITheme;
}