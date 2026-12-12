import { create } from "zustand";
import type { Settings } from "@/types/settings";
import { DEFAULT_UI_THEME, normalizeUITheme } from "@/lib/uiTheme";

interface SettingsState {
  settings: Settings;
  loading: boolean;
  /** 是否已从磁盘加载过一次，未加载前不得把默认值写回磁盘 */
  hydrated: boolean;
  setSettings: (settings: Settings) => void;
  setLoading: (loading: boolean) => void;
  updateSetting: <K extends keyof Settings>(key: K, value: Settings[K]) => void;
}

const defaultSettings: Settings = {
  language: "zh-CN",
  theme: "system",
  download_source: "official",
  java_paths: [],
  default_memory: 4096,
  default_game_dir: "",
  auto_update: true,
  wallpaper: "color-1",
  background_image: "",
  background_opacity: 1,
  background_blur: 0,
  theme_color: "#2F6BFF",
  theme_color_auto: true,
  ui_material: "solid",
  close_after_launch: false,
  default_isolation: true,
  java_mirror: "tsinghua",
  first_launch_done: false,
  home_show_recommendations: false,
  memory_percent: 50,
  game_priority: "normal",
  ui_theme: DEFAULT_UI_THEME,
};

/** 旧版本的设置文件没有 ui_theme，读取时补齐并校验，避免界面变量为 undefined */
function migrateSettings(settings: Settings): Settings {
  return {
    ...settings,
    wallpaper: /^img\d+$/.test(settings.wallpaper) ? "color-1" : settings.wallpaper,
    ui_theme: normalizeUITheme(settings.ui_theme),
  };
}

export const useSettingsStore = create<SettingsState>()((set) => ({
  settings: defaultSettings,
  loading: false,
  hydrated: false,
  // 旧版本的内置壁纸（img1~img4）已替换为新壁纸库，读取时统一迁移到第一张
  setSettings: (settings) =>
    set({
      settings: migrateSettings(settings),
      hydrated: true,
    }),
  setLoading: (loading) => set({ loading }),
  updateSetting: (key, value) =>
    set((s) => ({
      settings: { ...s.settings, [key]: value },
    })),
}));