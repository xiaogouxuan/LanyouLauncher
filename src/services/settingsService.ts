import { invoke } from "@tauri-apps/api/core";
import type { Settings } from "@/types/settings";
import type { UITheme } from "@/types/uiTheme";
import { isStudioPreview } from "@/lib/studioPreview";

/** 自定义壁纸 data URL 缓存：首页取色与设置页预览共用，避免重复读大文件 */
const backgroundDataUrlCache = new Map<string, string>();

export interface SystemInfo {
  os: string;
  arch: string;
  family: string;
  total_memory_mb: number;
  recommended_memory_mb: number;
}

/** 设置写入队列，保证多次保存按发起顺序落盘 */
let saveQueue: Promise<unknown> = Promise.resolve();

export const settingsService = {
  async getSettings(): Promise<Settings> {
    return invoke<Settings>("get_settings");
  },

  async saveSettings(settings: Settings): Promise<void> {
    // 工坊预览只读：绝不能把草稿主题写进用户配置
    if (isStudioPreview()) return;
    return invoke("save_settings", { settings });
  },

  /**
   * 串行保存设置。
   * 连续改设置时如果并发写入，后发起的请求可能先落盘，
   * 导致旧值覆盖新值（例如换壁纸后又变回默认壁纸），这里用队列保证顺序。
   */
  queueSave(settings: Settings): Promise<void> {
    if (isStudioPreview()) return Promise.resolve();
    saveQueue = saveQueue
      .then(() => invoke("save_settings", { settings }))
      .catch(() => {});
    return saveQueue.then(() => undefined);
  },

  async detectJava(): Promise<[string, string][]> {
    return invoke<[string, string][]>("detect_java");
  },

  async selectJavaForVersion(versionId: string): Promise<[string, string]> {
    return invoke<[string, string]>("select_java_for_version", { versionId });
  },

  async getJavaVersion(javaPath: string): Promise<string> {
    return invoke<string>("get_java_version", { javaPath });
  },

  async getSystemInfo(): Promise<SystemInfo> {
    return invoke<string>("get_system_info").then((json) => JSON.parse(json));
  },

  /** 导入一张自定义壁纸到壁纸库，返回保存后的路径 */
  async importCustomWallpaper(): Promise<string | null> {
    return invoke<string | null>("import_custom_wallpaper");
  },

  /** 列出壁纸库中的自定义壁纸 */
  async listCustomWallpapers(): Promise<string[]> {
    return invoke<string[]>("list_custom_wallpapers");
  },

  /** 从壁纸库删除一张自定义壁纸 */
  async deleteCustomWallpaper(path: string): Promise<void> {
    return invoke("delete_custom_wallpaper", { path });
  },

  /** 读取自定义壁纸的 data URL，用于安全地读取像素做取色和文字对比度检测 */
  async readImageDataUrl(path: string): Promise<string> {
    const cached = backgroundDataUrlCache.get(path);
    if (cached) return cached;
    const dataUrl = await invoke<string>("read_image_data_url", { path });
    backgroundDataUrlCache.set(path, dataUrl);
    return dataUrl;
  },

  async downloadJava(major: number, mirror?: string): Promise<string> {
    return invoke<string>("download_java", { major, mirror });
  },

  /** 确保运行环境里有可用 Java：没有就自动下载最新 LTS 或指定主版本 */
  async ensureJavaRuntime(preferredMajor?: number): Promise<string> {
    return invoke<string>("ensure_java_runtime", { preferredMajor });
  },

  /** 检测 WebView2 运行时（Windows） */
  async checkWebview2(): Promise<{ installed: boolean; version: string | null }> {
    return invoke("check_webview2");
  },

  /** 获取 Adoptium 当前可下载的 Java 主版本 */
  async getJavaReleases(): Promise<{
    releases: number[];
    latest_lts: number;
    latest_feature: number;
  }> {
    return invoke("get_java_releases");
  },

  /** 在系统文件管理器中打开本地文件或目录 */
  async openPath(path: string): Promise<void> {
    return invoke("open_path", { path });
  },

  /** 在文件管理器中打开游戏目录 */
  async openGameDir(gameDir?: string): Promise<void> {
    return invoke("open_game_dir", { gameDir });
  },

  /** 列出主题库中保存过的界面主题 */
  async listUIThemes(): Promise<UITheme[]> {
    return invoke<UITheme[]>("list_ui_themes");
  },

  /** 保存界面主题到主题库 */
  async saveUITheme(theme: UITheme): Promise<UITheme> {
    return invoke<UITheme>("save_ui_theme", { theme });
  },

  /** 从主题库删除界面主题 */
  async deleteUITheme(id: string): Promise<void> {
    return invoke("delete_ui_theme", { id });
  },

  /** 导出 `.lui` 主题文件 */
  async exportUITheme(theme: UITheme): Promise<string | null> {
    return invoke<string | null>("export_ui_theme", { theme });
  },

  /** 从 `.lui` 文件导入主题，返回导入后的主题 */
  async importUITheme(): Promise<UITheme | null> {
    return invoke<UITheme | null>("import_ui_theme");
  },
};