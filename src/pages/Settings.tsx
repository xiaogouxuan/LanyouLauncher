import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { convertFileSrc } from "@tauri-apps/api/core";
import {
  Globe,
  Palette,
  Download,
  Coffee,
  Cpu,
  Shield,
  Info,
  Image,
  X,
  ArrowUpRight,
  Check,
  Github,
  AlertTriangle,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { Switch } from "@/components/ui/Switch";
import { Select } from "@/components/ui/Select";
import { Slider } from "@/components/ui/Slider";
import { PageTransition } from "@/components/common/PageTransition";
import { useHiddenBlocks } from "@/lib/uiBlocks";
import { UpdateDialog } from "@/components/update/UpdateDialog";
import { useTranslation } from "@/i18n";
import { useUIStore } from "@/stores/uiStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useToast } from "@/components/ui/Toast";
import { APP_NAME, APP_VERSION, GITEE_REPO, BILIBILI_URL, AUTHOR_NAME, AUTHOR_URL, CONTACT_EMAIL } from "@/utils/constants";
import { formatMemory } from "@/utils/format";
import { settingsService, type SystemInfo } from "@/services/settingsService";
import { updateService, type UpdateRelease } from "@/services/updateService";
import type { ThemeMode, DownloadSource, UIMaterial, JavaMirror, GamePriority } from "@/types/settings";
import { BUILTIN_WALLPAPERS, builtinWallpaperCategory, builtinWallpaperImage, builtinWallpaperThemeColor, extractImageAccentColor } from "@/lib/wallpaperTheme";

const THEME_COLORS = ["#2F6BFF", "#6D5CE7", "#1A9BC4", "#20A66E", "#D98E20", "#DB5282"];

function Section({
  icon,
  title,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="ui-panel rounded-card overflow-hidden">
      <div className="flex items-center gap-2.5 px-4 h-11">
        <span className="w-5 h-5 rounded-[4px] bg-primary/10 text-primary flex items-center justify-center">
          {icon}
        </span>
        <h3 className="text-[13px] font-semibold text-on-surface">{title}</h3>
      </div>
      <div>{children}</div>
    </section>
  );
}

function Row({
  label,
  description,
  children,
}: {
  label: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3 border-b border-outline-variant last:border-b-0">
      <div className="min-w-0">
        <p className="text-[13px] text-on-surface">{label}</p>
        {description && <p className="text-[11px] text-on-surface-subtle mt-0.5">{description}</p>}
      </div>
      <div className="flex items-center gap-2 flex-shrink-0">{children}</div>
    </div>
  );
}

export default function Settings() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { theme, setTheme, language, setLanguage } = useUIStore();
  const { settings, updateSetting, hydrated } = useSettingsStore();

  const languageOptions = [
    { value: "zh-CN", label: t("settings.langZhCN") },
    { value: "en-US", label: t("settings.langEnUS") },
  ];

  const themeOptions = [
    { value: "light", label: t("settings.themeLight") },
    { value: "dark", label: t("settings.themeDark") },
    { value: "system", label: t("settings.themeSystem") },
  ];

  const materialOptions = [
    { value: "solid", label: t("settings.uiMaterialSolid") },
    { value: "frosted", label: t("settings.uiMaterialFrosted") },
    { value: "liquid", label: t("settings.uiMaterialLiquid") },
  ];

  /**
   * 自定义壁纸提取出的主题色，与首页共用同一套算法；
   * 内置壁纸则直接用预设的配套色。
   */
  const [customAccent, setCustomAccent] = useState<string | null>(null);

  useEffect(() => {
    if (!settings.background_image || !settings.theme_color_auto) {
      setCustomAccent(null);
      return;
    }

    let disposed = false;

    (async () => {
      let src = "";
      try {
        // 与首页一致：由后端读取文件，确保能拿到像素做取色
        src = await settingsService.readImageDataUrl(settings.background_image);
      } catch {
        try {
          src = convertFileSrc(settings.background_image);
        } catch {
          return;
        }
      }
      const color = await extractImageAccentColor(src);
      if (!disposed) setCustomAccent(color);
    })();

    return () => {
      disposed = true;
    };
  }, [settings.background_image, settings.theme_color_auto]);

  /**
   * 用了壁纸时，调色盘第一项就换成壁纸的配套主题色：
   * 内置壁纸用预设色，自定义壁纸用自动提取的色。
   */
  const wallpaperThemeColor = settings.background_image
    ? customAccent
    : settings.wallpaper.startsWith("solid:")
      ? settings.wallpaper.slice(6)
      : builtinWallpaperThemeColor(settings.wallpaper);
  const themeColors = wallpaperThemeColor
    ? [
        wallpaperThemeColor,
        ...THEME_COLORS.filter(
          (color) => color.toLowerCase() !== wallpaperThemeColor.toLowerCase(),
        ),
      ]
    : THEME_COLORS;
  /** 实际生效的主色：跟随壁纸时用壁纸配套色，调色盘的选中态也以它为准 */
  const activeThemeColor =
    settings.theme_color_auto && wallpaperThemeColor
      ? wallpaperThemeColor
      : settings.theme_color;

  const priorityOptions = [
    { value: "low", label: t("settings.priorityLow") },
    { value: "normal", label: t("settings.priorityNormal") },
    { value: "high", label: t("settings.priorityHigh") },
    { value: "extreme", label: t("settings.priorityExtreme") },
  ];

  const downloadSourceOptions = [
    { value: "official", label: t("settings.downloadOfficial") },
    { value: "bmclapi", label: t("settings.downloadMirror") },
  ];

  const javaMirrorOptions = [
    { value: "tsinghua", label: t("settings.javaMirrorTsinghua") },
    { value: "nju", label: t("settings.javaMirrorNju") },
    { value: "adoptium", label: t("settings.javaMirrorAdoptium") },
  ];

  // 可选 Java 版本从 Adoptium 实时获取，避免界面写死版本号
  const [javaMajor, setJavaMajor] = useState(21);
  const [javaReleases, setJavaReleases] = useState<number[]>([8, 11, 17, 21, 25]);
  const javaMajorOptions = javaReleases.map((major) => ({
    value: String(major),
    label: t("settings.javaVersionOption", { major: String(major) }),
  }));

  const handleOpenUrl = async (url: string) => {
    try {
      const { open } = await import("@tauri-apps/plugin-shell");
      open(url);
    } catch {
      window.open(url, "_blank");
    }
  };

  const [detectingJava, setDetectingJava] = useState(false);
  const [activeTab, setActiveTab] = useState("general");
  const hiddenBlocks = useHiddenBlocks();
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateRelease, setUpdateRelease] = useState<UpdateRelease | null>(null);
  const [selectingBg, setSelectingBg] = useState(false);
  const [downloadingJava, setDownloadingJava] = useState<number | null>(null);
  const [detectedJava, setDetectedJava] = useState<[string, string][]>([]);
  const [systemInfo, setSystemInfo] = useState<SystemInfo | null>(null);
  /** 壁纸分类页签：色彩 / 绿植 / 自定义 / 纯色 */
  const [wallpaperTab, setWallpaperTab] = useState<"color" | "green" | "custom" | "solid">("color");
  /** 壁纸库中的自定义壁纸路径 */
  const [customWallpapers, setCustomWallpapers] = useState<string[]>([]);

  /** 按物理内存比例换算出的实际分配内存，与首页启动参数保持一致 */
  const autoMemoryPreview = (() => {
    const percent = Math.min(80, Math.max(25, settings.memory_percent || 50));
    if (!systemInfo) return settings.default_memory || 4096;
    const total = systemInfo.total_memory_mb;
    const target = Math.round((total * percent) / 100);
    return Math.max(1024, Math.min(target, Math.max(1024, total - 2048)));
  })();

  useEffect(() => {
    // 设置已由根节点统一从磁盘加载过，这里不再重复读取，
    // 否则返回首页再进入本页时会用磁盘旧值覆盖刚才的修改（例如刚换的壁纸）。
    settingsService
      .getSystemInfo()
      .then((info) => setSystemInfo(info))
      .catch(() => {});
    settingsService
      .getJavaReleases()
      .then((info) => {
        if (info.releases.length === 0) return;
        setJavaReleases(info.releases);
        setJavaMajor((current) =>
          info.releases.includes(current) ? current : info.latest_lts,
        );
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    // 未完成首次加载前不写盘，避免把默认设置覆盖到用户配置上。
    if (!hydrated) return;
    settingsService.queueSave(settings);
  }, [settings, hydrated]);

  // 读取壁纸库中的自定义壁纸
  useEffect(() => {
    settingsService
      .listCustomWallpapers()
      .then((list) => setCustomWallpapers(list))
      .catch(() => setCustomWallpapers([]));
  }, []);

  // 进入页面时把页签定位到当前正在使用的壁纸分类
  useEffect(() => {
    if (!hydrated) return;
    if (settings.background_image) {
      setWallpaperTab("custom");
    } else if (settings.wallpaper.startsWith("solid:")) {
      setWallpaperTab("solid");
    } else {
      const category = builtinWallpaperCategory(settings.wallpaper);
      if (category) setWallpaperTab(category);
    }
    // 只在首次加载完成后定位一次，之后由用户手动切换
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated]);

  const handleDetectJava = async () => {
    setDetectingJava(true);
    try {
      const detected = await settingsService.detectJava();
      setDetectedJava(detected);
      const paths = detected.map(([path]) => path);
      updateSetting("java_paths", paths);
      showToast("success", t("settings.javaDetected", { count: String(paths.length) }));
    } catch (error) {
      showToast("error", String(error));
    } finally {
      setDetectingJava(false);
    }
  };

  const handleDownloadJava = async (major: number) => {
    setDownloadingJava(major);
    try {
      const path = await settingsService.downloadJava(major, settings.java_mirror);
      const paths = Array.from(new Set([...settings.java_paths, path]));
      updateSetting("java_paths", paths);
      const version = await settingsService.getJavaVersion(path).catch(() => "");
      setDetectedJava((prev) => Array.from(new Map([...prev, [path, version]])));
      showToast("success", t("settings.javaDownloadComplete", { major: String(major) }));
    } catch (error) {
      showToast("error", `${t("settings.javaDownloadFailed")}: ${String(error)}`);
    } finally {
      setDownloadingJava(null);
    }
  };

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    try {
      const release = await updateService.checkUpdate();
      if (release) {
        setUpdateRelease(release);
      } else {
        showToast("success", t("update.noUpdate"));
      }
    } catch (error) {
      showToast("error", String(error));
    } finally {
      setCheckingUpdate(false);
    }
  };

  /** 导入自定义壁纸到壁纸库，并立即切换过去 */
  const handleImportBackground = async () => {
    setSelectingBg(true);
    try {
      const path = await settingsService.importCustomWallpaper();
      if (path) {
        const list = await settingsService.listCustomWallpapers();
        setCustomWallpapers(list);
        // 上传图片后主题色跟随图片自动提取，用户之后仍可在调色盘里手动覆盖
        updateSetting("theme_color_auto", true);
        updateSetting("wallpaper", "");
        updateSetting("background_image", path);
        setWallpaperTab("custom");
        showToast("success", t("settings.backgroundSet"));
      }
    } catch (error) {
      showToast("error", String(error));
    } finally {
      setSelectingBg(false);
    }
  };

  const handleSelectCustomWallpaper = (path: string) => {
    updateSetting("wallpaper", "");
    updateSetting("theme_color_auto", true);
    updateSetting("background_image", path);
  };

  /** 从壁纸库删除一张图；如果正在使用，则一起清空当前壁纸 */
  const handleDeleteCustomWallpaper = async (path: string) => {
    try {
      await settingsService.deleteCustomWallpaper(path);
      const list = await settingsService.listCustomWallpapers();
      setCustomWallpapers(list);
      if (settings.background_image === path) {
        updateSetting("background_image", "");
      }
    } catch (error) {
      showToast("error", String(error));
    }
  };

  const handleSelectSolidWallpaper = (color: string) => {
    updateSetting("background_image", "");
    updateSetting("wallpaper", `solid:${color}`);
    // 纯色壁纸同样跟随主题色，颜色变化时整站一起切换
    updateSetting("theme_color_auto", true);
    showToast("success", t("settings.backgroundSet"));
  };

  /** 不使用壁纸：保留当前主色，避免界面突然变回默认蓝 */
  const handleClearWallpaper = () => {
    updateSetting("theme_color", activeThemeColor);
    updateSetting("theme_color_auto", false);
    updateSetting("wallpaper", "");
    updateSetting("background_image", "");
  };

  const javaList =
    detectedJava.length > 0
      ? detectedJava
      : settings.java_paths.map((path) => [path, ""] as [string, string]);

  const wallpaperActive = "border-primary ring-1 ring-primary";
  const wallpaperIdle = "border-outline-variant hover:border-outline";

  const tabs = [
    { id: "general", label: t("settings.general") },
    { id: "appearance", label: t("settings.appearance") },
    { id: "download", label: t("settings.download") },
    { id: "java", label: t("settings.java") },
    { id: "memory", label: t("settings.memory") },
    { id: "update", label: t("settings.update") },
    { id: "about", label: t("settings.about") },
  ];

  const wallpaperTabs = [
    { id: "color", label: t("settings.wallpaperCategoryColor") },
    { id: "green", label: t("settings.wallpaperCategoryGreen") },
    { id: "custom", label: t("settings.wallpaperCategoryCustom") },
    { id: "solid", label: t("settings.wallpaperCategorySolid") },
  ] as const;

  return (
    <PageTransition>
      <div className="p-5 max-w-[860px] mx-auto">
        {!hiddenBlocks.has("settings.header") && (
          <h1
            data-ui-block="settings.header"
            className="wallpaper-text text-[18px] font-semibold tracking-tight"
          >
            {t("settings.title")}
          </h1>
        )}

        {!hiddenBlocks.has("settings.tabs") && (
        <div
          data-ui-block="settings.tabs"
          className="ui-panel mt-3 inline-flex max-w-full items-center gap-0.5 p-1 rounded-[9px] overflow-x-auto"
        >
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`h-7 px-3 rounded-[6px] text-[12.5px] font-medium whitespace-nowrap transition-colors ${
                activeTab === tab.id
                  ? "bg-primary text-white"
                  : "text-on-surface-variant hover:bg-surface-hover hover:text-on-surface"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        )}

        {/* 每个设置分类有自己的入场方式，靠 settings-tab-<id> 区分 */}
        {!hiddenBlocks.has("settings.content") && (
        <div
          key={activeTab}
          data-ui-block="settings.content"
          className={`settings-panel settings-tab-${activeTab} mt-4 space-y-3.5`}
        >
        {activeTab === "general" && (
        <Section icon={<Globe size={15} />} title={t("settings.general")}>
          <Row label={t("settings.language")}>
            <Select
              className="w-[150px]"
              options={languageOptions}
              value={language}
              onChange={(v) => {
                setLanguage(v);
                updateSetting("language", v);
              }}
            />
          </Row>
          <Row label={t("settings.theme")}>
            <Select
              className="w-[150px]"
              options={themeOptions}
              value={theme}
              onChange={(v) => {
                setTheme(v as ThemeMode);
                updateSetting("theme", v as ThemeMode);
              }}
            />
          </Row>
          <Row label={t("settings.closeAfterLaunch")}>
            <Switch
              checked={settings.close_after_launch}
              onChange={(v) => updateSetting("close_after_launch", v)}
            />
          </Row>
          <Row
            label={t("settings.defaultIsolation")}
            description={t("settings.defaultIsolationHint")}
          >
            <Switch
              checked={settings.default_isolation}
              onChange={(v) => updateSetting("default_isolation", v)}
            />
          </Row>
        </Section>
        )}

        {activeTab === "appearance" && (
        <Section icon={<Palette size={15} />} title={t("settings.appearance")}>
          <Row label={t("settings.uiStudio")} description={t("settings.uiStudioHint")}>
            <Button size="sm" onClick={() => navigate("/studio")}>
              <Palette size={13} />
              {t("settings.uiStudioOpen")}
            </Button>
          </Row>
          <Row label={t("settings.themeColor")}>
            <div className="flex items-center gap-1.5">
              {themeColors.map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => {
                    updateSetting("theme_color", color);
                    updateSetting("theme_color_auto", false);
                  }}
                  className={`w-6 h-6 rounded-full flex items-center justify-center transition-transform hover:scale-105 ${
                    activeThemeColor.toLowerCase() === color.toLowerCase()
                      ? "ring-1 ring-primary"
                      : ""
                  }`}
                  style={{ backgroundColor: color }}
                  aria-label={color}
                >
                  {activeThemeColor.toLowerCase() === color.toLowerCase() && (
                    <Check size={12} className="text-white" />
                  )}
                </button>
              ))}
              <input
                type="color"
                value={activeThemeColor}
                onChange={(e) => {
                  updateSetting("theme_color", e.target.value);
                  updateSetting("theme_color_auto", false);
                }}
                className="w-6 h-6 rounded-full border border-outline-variant bg-transparent cursor-pointer overflow-hidden"
                title={t("settings.themeColor")}
              />
            </div>
          </Row>

          <Row
            label={t("settings.themeColorAuto")}
            description={t("settings.themeColorAutoHint")}
          >
            <Switch
              checked={settings.theme_color_auto}
              onChange={(v) => updateSetting("theme_color_auto", v)}
            />
          </Row>

          <Row label={t("settings.uiMaterial")}>
            <Select
              className="w-[150px]"
              options={materialOptions}
              value={settings.ui_material}
              onChange={(v) => updateSetting("ui_material", v as UIMaterial)}
            />
          </Row>
          {settings.ui_material === "liquid" && (
            <div className="flex items-start gap-2 px-4 py-2.5 border-t border-outline-variant">
              <AlertTriangle size={13} className="shrink-0 mt-0.5 text-warning" />
              <p className="text-[11px] leading-relaxed text-on-surface-variant">
                {t("settings.uiMaterialLiquidHint")}
              </p>
            </div>
          )}

          <Row
            label={t("settings.showHomeRecommendations")}
            description={t("settings.showHomeRecommendationsHint")}
          >
            <Switch
              checked={settings.home_show_recommendations}
              onChange={(v) => updateSetting("home_show_recommendations", v)}
            />
          </Row>

          <div className="px-4 py-3 border-b border-outline-variant">
            <div className="flex items-center justify-between gap-3 mb-2">
              <p className="text-[13px] text-on-surface">{t("settings.wallpaper")}</p>
              <button
                type="button"
                onClick={handleClearWallpaper}
                className={`h-7 px-2.5 rounded-[4px] text-[11.5px] transition-colors ${
                  settings.wallpaper === "" && !settings.background_image
                    ? "bg-primary/12 text-primary"
                    : "text-on-surface-variant hover:bg-surface-hover"
                }`}
              >
                {t("settings.wallpaperNone")}
              </button>
            </div>

            {/* 壁纸分类：色彩 / 绿植 / 自定义 / 纯色 */}
            <div className="flex flex-wrap items-center gap-1 mb-3">
              {wallpaperTabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setWallpaperTab(tab.id)}
                  className={`h-7 px-2.5 rounded-[4px] text-[11.5px] transition-colors ${
                    wallpaperTab === tab.id
                      ? "bg-primary/12 text-primary"
                      : "text-on-surface-variant hover:bg-surface-hover"
                  }`}
                >
                  {tab.label}
                  {tab.id === "custom" && customWallpapers.length > 0 && (
                    <span className="ml-1 text-[10px] opacity-70">{customWallpapers.length}</span>
                  )}
                </button>
              ))}
            </div>

            {(wallpaperTab === "color" || wallpaperTab === "green") && (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(158px,1fr))] gap-2">
                {BUILTIN_WALLPAPERS.filter((item) => item.category === wallpaperTab).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      updateSetting("background_image", "");
                      updateSetting("wallpaper", item.id);
                      // 内置壁纸自带配套主题色，切换壁纸时整站主色一起换掉
                      updateSetting("theme_color", item.themeColor);
                      updateSetting("theme_color_auto", true);
                    }}
                    className={`relative h-[92px] rounded-[6px] border overflow-hidden transition-colors ${
                      settings.wallpaper === item.id ? wallpaperActive : wallpaperIdle
                    }`}
                  >
                    <img
                      src={builtinWallpaperImage(item.id)}
                      alt=""
                      className="absolute inset-0 w-full h-full object-cover"
                    />
                    <span className="absolute inset-x-0 bottom-0 px-2 py-1 text-[10.5px] text-white bg-black/45 truncate text-left">
                      {t(item.nameKey)}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {wallpaperTab === "custom" && (
              <>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(158px,1fr))] gap-2">
                  {customWallpapers.map((path) => (
                    <div key={path} className="relative">
                      <button
                        type="button"
                        onClick={() => handleSelectCustomWallpaper(path)}
                        className={`relative block w-full h-[92px] rounded-[6px] border overflow-hidden transition-colors ${
                          settings.background_image === path ? wallpaperActive : wallpaperIdle
                        }`}
                      >
                        <img
                          src={convertFileSrc(path)}
                          alt=""
                          className="absolute inset-0 w-full h-full object-cover"
                        />
                        <span className="absolute inset-x-0 bottom-0 px-2 py-1 text-[10.5px] text-white bg-black/45 truncate text-left">
                          {path.split(/[\\/]/).pop()}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteCustomWallpaper(path)}
                        title={t("settings.deleteWallpaper")}
                        className="absolute top-1 right-1 w-5 h-5 flex items-center justify-center rounded-[3px] bg-black/45 text-white hover:bg-black/65"
                      >
                        <X size={11} />
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={handleImportBackground}
                    disabled={selectingBg}
                    className="h-[92px] rounded-[6px] border border-dashed border-outline text-[11.5px] text-on-surface-variant
                      flex flex-col items-center justify-center gap-1 hover:bg-surface-hover disabled:opacity-60"
                  >
                    <Image size={16} />
                    {t("settings.selectBackground")}
                  </button>
                </div>
                <p className="mt-2 text-[10.5px] text-on-surface-subtle">
                  {t("settings.customWallpaperHint", { count: String(customWallpapers.length) })}
                </p>
              </>
            )}

            {wallpaperTab === "solid" && (
              <div className="flex items-center gap-3">
                <div
                  className={`relative w-[120px] h-[68px] shrink-0 rounded-[6px] border overflow-hidden transition-colors ${
                    settings.wallpaper.startsWith("solid:") ? wallpaperActive : wallpaperIdle
                  } bg-surface-container`}
                >
                  <input
                    type="color"
                    value={
                      settings.wallpaper.startsWith("solid:")
                        ? settings.wallpaper.slice(6)
                        : "#2F6BFF"
                    }
                    onChange={(e) => handleSelectSolidWallpaper(e.target.value)}
                    className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                    title={t("settings.wallpaperSolid")}
                  />
                  <span
                    className="pointer-events-none absolute inset-0"
                    style={{
                      backgroundColor: settings.wallpaper.startsWith("solid:")
                        ? settings.wallpaper.slice(6)
                        : "#2F6BFF",
                    }}
                  />
                </div>
                <p className="text-[11.5px] leading-relaxed text-on-surface-variant">
                  {t("settings.wallpaperSolidHint")}
                </p>
              </div>
            )}
          </div>

          <div className="px-4 py-3 border-b border-outline-variant">
            <Slider
              min={0.05}
              max={1}
              step={0.05}
              value={settings.background_opacity}
              onChange={(v) => updateSetting("background_opacity", v)}
              label={t("settings.backgroundOpacity")}
              formatValue={(v) => `${Math.round(v * 100)}%`}
            />
          </div>
          <div className="px-4 py-3">
            <Slider
              min={0}
              max={32}
              step={1}
              value={settings.background_blur}
              onChange={(v) => updateSetting("background_blur", v)}
              label={t("settings.backgroundBlur")}
              formatValue={(v) => `${Math.round((v / 32) * 100)}%`}
            />
          </div>
        </Section>
        )}

        {activeTab === "download" && (
        <Section icon={<Download size={15} />} title={t("settings.download")}>
          <Row label={t("settings.downloadSource")}>
            <Select
              className="w-[170px]"
              options={downloadSourceOptions}
              value={settings.download_source}
              onChange={(v) => updateSetting("download_source", v as DownloadSource)}
            />
          </Row>
        </Section>
        )}

        {activeTab === "java" && (
        <Section icon={<Coffee size={15} />} title={t("settings.java")}>
          <div className="px-4 py-3 border-b border-outline-variant">
            <div className="flex items-center justify-between gap-4 mb-2">
              <p className="text-[13px] text-on-surface">{t("settings.javaPath")}</p>
              <Button size="sm" variant="tonal" onClick={handleDetectJava} loading={detectingJava}>
                {t("settings.autoDetect")}
              </Button>
            </div>
            {javaList.length === 0 ? (
              <p className="text-[11.5px] text-on-surface-subtle">{t("settings.noJavaFound")}</p>
            ) : (
              <div className="space-y-1.5">
                {javaList.map(([path, version], index) => (
                  <div key={`${path}-${index}`} className="flex items-center justify-between gap-3">
                    <p className="text-[11.5px] text-on-surface-variant truncate flex-1 font-mono" title={path}>
                      {path}
                    </p>
                    {version && (
                      <Badge variant="info" className="flex-shrink-0">
                        {version}
                      </Badge>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
          <Row label={t("settings.javaMirror")} description={t("settings.javaMirrorHint")}>
            <Select
              className="w-[190px]"
              options={javaMirrorOptions}
              value={settings.java_mirror}
              onChange={(v) => updateSetting("java_mirror", v as JavaMirror)}
            />
          </Row>
          <div className="px-4 py-3 border-b border-outline-variant">
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-[13px] text-on-surface">{t("settings.downloadJavaVersion")}</p>
                <p className="text-[11px] text-on-surface-subtle mt-0.5">
                  {t("settings.javaDownloadHint")}
                </p>
              </div>
              <div className="flex items-center gap-1.5 flex-shrink-0">
                <Select
                  className="w-[110px]"
                  options={javaMajorOptions}
                  value={String(javaMajor)}
                  onChange={(v) => setJavaMajor(Number(v))}
                />
                <Button
                  size="sm"
                  variant="outlined"
                  onClick={() => handleDownloadJava(javaMajor)}
                  loading={downloadingJava === javaMajor}
                  disabled={downloadingJava !== null}
                >
                  {downloadingJava === javaMajor
                    ? t("settings.downloadingJava", { major: String(javaMajor) })
                    : t("settings.downloadSelectedJava")}
                </Button>
              </div>
            </div>
          </div>
          <div className="flex items-start gap-2 px-4 py-2.5">
            <Info size={13} className="shrink-0 mt-0.5 text-primary" />
            <p className="text-[11px] leading-relaxed text-on-surface-subtle">
              {t("settings.autoDownloadJavaHint")}
            </p>
          </div>
        </Section>
        )}

        {activeTab === "memory" && (
        <Section icon={<Cpu size={15} />} title={t("settings.memory")}>
          <div className="px-4 py-3 border-b border-outline-variant">
            <div className="flex items-center justify-between text-[12px]">
              <span className="text-on-surface-variant">{t("settings.memoryPercent")}</span>
              <span className="text-on-surface font-medium tabular-nums">
                {settings.memory_percent}%
              </span>
            </div>
            <div className="mt-3">
              <Slider
                min={25}
                max={80}
                step={5}
                value={settings.memory_percent}
                onChange={(v) => updateSetting("memory_percent", v)}
                formatValue={(value) => `${value}%`}
              />
            </div>
            <div className="flex items-center justify-between text-[12px] mt-2">
              <span className="text-on-surface-variant">{t("settings.autoMemoryPreview")}</span>
              <span className="text-on-surface font-medium tabular-nums">
                {formatMemory(autoMemoryPreview)}
              </span>
            </div>
            {systemInfo && (
              <p className="mt-1 text-[11px] text-on-surface-subtle">
                {t("settings.totalMemory", {
                  total: formatMemory(systemInfo.total_memory_mb),
                })}
              </p>
            )}
          </div>

          <Row label={t("settings.gamePriority")} description={t("settings.gamePriorityHint")}>
            <Select
              className="w-[132px]"
              options={priorityOptions}
              value={settings.game_priority}
              onChange={(v) => updateSetting("game_priority", v as GamePriority)}
            />
          </Row>

          {settings.game_priority === "extreme" && (
            <div className="flex items-start gap-2 px-4 py-2.5 border-t border-outline-variant">
              <AlertTriangle size={13} className="shrink-0 mt-0.5 text-warning" />
              <p className="text-[11px] leading-relaxed text-on-surface-variant">
                {t("settings.gamePriorityExtremeHint")}
              </p>
            </div>
          )}
        </Section>
        )}

        {activeTab === "update" && (
        <Section icon={<Shield size={15} />} title={t("settings.update")}>
          <Row label={t("settings.autoUpdate")}>
            <Switch
              checked={settings.auto_update}
              onChange={(v) => updateSetting("auto_update", v)}
            />
          </Row>
          <Row label={t("settings.checkUpdate")}>
            <Button size="sm" variant="tonal" onClick={handleCheckUpdate} loading={checkingUpdate}>
              {t("settings.checkUpdate")}
            </Button>
          </Row>
        </Section>
        )}

        {activeTab === "about" && (
        <Section icon={<Info size={15} />} title={t("settings.about")}>
          <button
            type="button"
            onClick={() => handleOpenUrl(GITEE_REPO)}
            className="w-full flex items-center justify-between gap-3 px-4 py-3 border-b border-outline-variant hover:bg-surface-hover/50 transition-colors text-left"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-btn bg-primary/12 flex items-center justify-center flex-shrink-0 overflow-hidden">
                <img src="/logo.png" alt={APP_NAME} className="w-7 h-7 object-contain" />
              </div>
              <div>
                <p className="text-[13px] font-medium text-on-surface">{APP_NAME}</p>
                <p className="text-[11px] text-on-surface-subtle mt-0.5">
                  {t("settings.version")} {APP_VERSION}
                </p>
              </div>
            </div>
            <ArrowUpRight size={15} className="text-on-surface-subtle flex-shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => handleOpenUrl(AUTHOR_URL)}
            className="w-full flex items-center justify-between gap-3 px-4 py-3 border-b border-outline-variant hover:bg-surface-hover/50 transition-colors text-left"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-btn bg-primary/12 flex items-center justify-center flex-shrink-0 text-primary">
                <Github size={17} />
              </div>
              <div>
                <p className="text-[13px] font-medium text-on-surface">{AUTHOR_NAME}</p>
                <p className="text-[11px] text-on-surface-subtle mt-0.5">{t("settings.authorRole")}</p>
              </div>
            </div>
            <ArrowUpRight size={15} className="text-on-surface-subtle flex-shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => handleOpenUrl(BILIBILI_URL)}
            className="w-full flex items-center justify-between gap-3 px-4 py-3 border-b border-outline-variant hover:bg-surface-hover/50 transition-colors text-left"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-btn bg-primary/12 flex items-center justify-center flex-shrink-0 overflow-hidden">
                <img src="/team.webp" alt={t("settings.developer")} className="w-9 h-9 object-cover" />
              </div>
              <div>
                <p className="text-[13px] font-medium text-on-surface">{t("settings.developer")}</p>
                <p className="text-[11px] text-on-surface-subtle mt-0.5">{t("settings.bilibili")}</p>
              </div>
            </div>
            <ArrowUpRight size={15} className="text-on-surface-subtle flex-shrink-0" />
          </button>

          <div className="px-4 py-3 space-y-1.5">
            <p className="text-[11px] text-on-surface-subtle">{t("settings.copyright")}</p>
            <p className="text-[11px] text-on-surface-subtle">
              {t("settings.contact")}: {CONTACT_EMAIL}
            </p>
            <p className="text-[11px] text-on-surface-subtle">
              {t("settings.openSource")}:{" "}
              <button
                type="button"
                onClick={() => handleOpenUrl(GITEE_REPO)}
                className="text-primary hover:underline"
              >
                {GITEE_REPO}
              </button>
            </p>
          </div>
        </Section>
        )}
        </div>
        )}

        <UpdateDialog
          open={Boolean(updateRelease)}
          release={updateRelease}
          onClose={() => setUpdateRelease(null)}
        />
      </div>
    </PageTransition>
  );
}
