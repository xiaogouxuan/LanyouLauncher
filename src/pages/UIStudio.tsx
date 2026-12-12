import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { convertFileSrc } from "@tauri-apps/api/core";
import {
  ArrowLeft,
  Download,
  Image as ImageIcon,
  LayoutPanelTop,
  Palette,
  RotateCcw,
  Save,
  Trash2,
  Upload,
  UserRound,
  ListOrdered,
  Layers,
  Blocks,
  Bookmark,
  GripVertical,
  Plus,
} from "lucide-react";
import { Titlebar } from "@/components/layout/Titlebar";
import { Button } from "@/components/ui/Button";
import { Switch } from "@/components/ui/Switch";
import { Slider } from "@/components/ui/Slider";
import { Badge } from "@/components/ui/Badge";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { LivePreview } from "@/components/studio/LivePreview";
import { ThemeWidgetView } from "@/components/theme/ThemeWidgetView";
import { useToast } from "@/components/ui/Toast";
import { useTranslation } from "@/i18n";
import { useSettingsStore } from "@/stores/settingsStore";
import { settingsService } from "@/services/settingsService";
import { BUILTIN_WALLPAPERS, builtinWallpaperImage } from "@/lib/wallpaperTheme";
import { blocksForScope, blockLabelKey, UI_BLOCKS } from "@/lib/uiBlocks";
import {
  BUILTIN_THEME_ID,
  BUTTON_SHAPES,
  DEFAULT_UI_THEME,
  HOME_LAYOUTS,
  NAV_POSITIONS,
  NAV_STYLES,
  THEME_DENSITIES,
  THEME_FONTS,
  createThemeId,
  createWidgetId,
  normalizeUITheme,
  WIDGET_KINDS,
  WIDGET_SCALES,
} from "@/lib/uiTheme";
import { REQUIRED_NAV_ITEMS } from "@/types/uiTheme";
import type { Settings } from "@/types/settings";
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
  UIThemeWidgetScope,
} from "@/types/uiTheme";

const PRESET_COLORS = ["#2F6BFF", "#6D5CE7", "#1A9BC4", "#20A66E", "#D98E20", "#DB5282"];

/** 画布当前页面决定新模块默认挂在哪一页 */
function scopeForPath(path: string): UIThemeWidgetScope {
  if (path === "/") return "home";
  if (path.startsWith("/versions")) return "versions";
  if (path.startsWith("/multiplayer")) return "multiplayer";
  if (path.startsWith("/accounts")) return "accounts";
  if (path.startsWith("/settings")) return "settings";
  return "all";
}

function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div
      className="grid gap-0.5 rounded-btn bg-surface-container p-0.5"
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          onClick={() => onChange(option.value)}
          className={`h-7 px-1 rounded-[4px] text-[11.5px] font-medium whitespace-nowrap transition-colors ${
            value === option.value
              ? "bg-primary text-white"
              : "text-on-surface-variant hover:bg-surface-hover hover:text-on-surface"
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <p className="text-[11.5px] text-on-surface-variant">{label}</p>
      {children}
    </div>
  );
}

function PanelSection({
  id,
  icon,
  title,
  children,
}: {
  id: string;
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="ui-panel rounded-card p-3.5 scroll-mt-3">
      <div className="flex items-center gap-2 mb-3">
        <span className="text-primary">{icon}</span>
        <h3 className="text-[12.5px] font-semibold text-on-surface">{title}</h3>
      </div>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

export default function UIStudio() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { settings, updateSetting } = useSettingsStore();

  const [draft, setDraft] = useState<UITheme>(() => {
    // 背景以当前实际设置为准：主题里可能还没保存过壁纸，
    // 直接拿主题默认值会把用户刚选的壁纸覆盖掉
    const base = normalizeUITheme(settings.ui_theme);
    return normalizeUITheme({
      ...base,
      background: {
        wallpaper: settings.wallpaper || base.background.wallpaper,
        image: settings.background_image || base.background.image,
        opacity: settings.background_opacity,
        blur: settings.background_blur,
      },
    });
  });
  const [savedThemes, setSavedThemes] = useState<UITheme[]>([]);
  const [deleteTarget, setDeleteTarget] = useState<UITheme | null>(null);
  const [busy, setBusy] = useState(false);
  /** 预览当前停留的页面 */
  const [previewPath, setPreviewPath] = useState("/");
  /** 左侧面板分组：组件库 / 图层 / 我的主题 */
  const [panelTab, setPanelTab] = useState<"library" | "layers" | "themes">("library");
  const [selectedWidgetId, setSelectedWidgetId] = useState<string | null>(null);
  /** 画布上选中的内置组件 */
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  /** 壁纸库里的自定义图片 */
  const [customWallpapers, setCustomWallpapers] = useState<string[]>([]);
  const [wallpaperTab, setWallpaperTab] = useState<"color" | "green" | "custom">("color");
  const [importingWallpaper, setImportingWallpaper] = useState(false);
  /** 从组件库直接拖拽：跟着鼠标的真实组件 + 是否进入画布 */
  const [libraryDrag, setLibraryDrag] = useState<{
    kind: UIThemeWidgetKind;
    x: number;
    y: number;
    over: boolean;
  } | null>(null);
  /** 右键菜单：内置组件或画布模块 */
  const [contextMenu, setContextMenu] = useState<{
    type: "block" | "widget";
    id: string;
    x: number;
    y: number;
  } | null>(null);
  const libraryDragRef = useRef<{
    kind: UIThemeWidgetKind;
    startX: number;
    startY: number;
    started: boolean;
  } | null>(null);

  const previewPages = [
    { path: "/", label: t("nav.home") },
    { path: "/versions", label: t("nav.download") },
    { path: "/multiplayer", label: t("nav.multiplayer") },
    { path: "/accounts", label: t("nav.accounts") },
    { path: "/settings", label: t("nav.settings") },
  ];

  const refreshThemes = () => {
    settingsService
      .listUIThemes()
      .then((list) => setSavedThemes(list))
      .catch(() => setSavedThemes([]));
  };

  useEffect(() => {
    refreshThemes();
    settingsService
      .listCustomWallpapers()
      .then((list) => setCustomWallpapers(list))
      .catch(() => setCustomWallpapers([]));
  }, []);

  /** 判定“未保存”的基准：主题本身 + 当前实际背景设置 */
  const baseline = useMemo(
    () =>
      normalizeUITheme({
        ...settings.ui_theme,
        background: {
          wallpaper: settings.wallpaper || settings.ui_theme.background.wallpaper,
          image: settings.background_image || settings.ui_theme.background.image,
          opacity: settings.background_opacity,
          blur: settings.background_blur,
        },
      }),
    [
      settings.ui_theme,
      settings.wallpaper,
      settings.background_image,
      settings.background_opacity,
      settings.background_blur,
    ],
  );

  const dirty = useMemo(
    () => JSON.stringify(normalizeUITheme(draft)) !== JSON.stringify(baseline),
    [draft, baseline],
  );

  const updateTheme = (updater: (theme: UITheme) => UITheme) => {
    setDraft((prev) => {
      const next = updater(prev);
      return { ...next, builtin: false };
    });
  };

  const updateToken = <K extends keyof UIThemeTokens,>(key: K, value: UIThemeTokens[K]) => {
    updateTheme((theme) => ({ ...theme, tokens: { ...theme.tokens, [key]: value } }));
  };

  /** 画布当前页面对应的模块范围 */
  const currentScope = scopeForPath(previewPath);
  const widgets = draft.layout.widgets;
  const visibleWidgets = widgets.filter(
    (widget) => widget.scope === "all" || widget.scope === currentScope,
  );
  const selectedWidget = widgets.find((widget) => widget.id === selectedWidgetId) ?? null;
  /** 已删除的内置组件 */
  const hiddenBlocks = useMemo(() => new Set(draft.hidden ?? []), [draft.hidden]);
  const currentPageBlocks = useMemo(() => blocksForScope(currentScope), [currentScope]);
  const selectedBlock = UI_BLOCKS.find((block) => block.id === selectedBlockId) ?? null;

  /** 删除 / 恢复内置组件：写进主题后，真实界面和画布会同时生效 */
  const toggleBlock = (id: string) => {
    updateTheme((theme) => {
      const hidden = theme.hidden ?? [];
      return {
        ...theme,
        hidden: hidden.includes(id) ? hidden.filter((key) => key !== id) : [...hidden, id],
      };
    });
    setSelectedBlockId(id);
    setSelectedWidgetId(null);
  };

  const addWidget = (kind: UIThemeWidgetKind, x: number, y: number) => {
    if (widgets.length >= 24) {
      showToast("info", t("studio.widget.limit"));
      return;
    }
    const widget: UIThemeWidget = {
      id: createWidgetId(),
      kind,
      scope: currentScope,
      x,
      y,
      scale: "md",
      radius: null,
      opacity: 1,
      text: "",
    };
    updateTheme((theme) => ({
      ...theme,
      layout: { widgets: [...theme.layout.widgets, widget] },
    }));
    setSelectedWidgetId(widget.id);
    setSelectedBlockId(null);
  };

  /**
   * 组件库直接拖拽：按下就开始跟踪，拖动时显示真实组件跟随鼠标，
   * 松开在画布里就直接落到松开的位置，不需要点击或双击。
   */
  const beginLibraryDrag = (
    event: React.PointerEvent<HTMLDivElement>,
    kind: UIThemeWidgetKind,
  ) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const element = event.currentTarget;
    const startX = event.clientX;
    const startY = event.clientY;
    element.setPointerCapture?.(event.pointerId);
    libraryDragRef.current = { kind, startX, startY, started: false };
    setContextMenu(null);

    const canvasRect = () =>
      document.querySelector<HTMLElement>("[data-studio-canvas]")?.getBoundingClientRect() ?? null;

    const handleMove = (moveEvent: PointerEvent) => {
      const drag = libraryDragRef.current;
      if (!drag) return;
      if (!drag.started && Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) < 7) {
        return;
      }
      drag.started = true;
      const rect = canvasRect();
      const over =
        !!rect &&
        moveEvent.clientX >= rect.left &&
        moveEvent.clientX <= rect.right &&
        moveEvent.clientY >= rect.top &&
        moveEvent.clientY <= rect.bottom;
      setLibraryDrag({ kind: drag.kind, x: moveEvent.clientX, y: moveEvent.clientY, over });
    };

    const finish = (upEvent: PointerEvent, cancelled: boolean) => {
      const drag = libraryDragRef.current;
      libraryDragRef.current = null;
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
      window.removeEventListener("pointercancel", handleCancel);
      try {
        element.releasePointerCapture?.(event.pointerId);
      } catch {
        // 指针已经释放时忽略
      }
      setLibraryDrag(null);
      if (!drag?.started || cancelled) return;
      const rect = canvasRect();
      if (
        !rect ||
        upEvent.clientX < rect.left ||
        upEvent.clientX > rect.right ||
        upEvent.clientY < rect.top ||
        upEvent.clientY > rect.bottom
      ) {
        return;
      }
      const x = Math.min(96, Math.max(0, ((upEvent.clientX - rect.left) / rect.width) * 100));
      const y = Math.min(96, Math.max(0, ((upEvent.clientY - rect.top) / rect.height) * 100));
      addWidget(drag.kind, x, y);
    };

    const handleUp = (upEvent: PointerEvent) => finish(upEvent, false);
    const handleCancel = (upEvent: PointerEvent) => finish(upEvent, true);

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    window.addEventListener("pointercancel", handleCancel);
  };

  // 右键菜单：点击空白、滚动或按 Esc 关闭
  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("click", close);
    window.addEventListener("keydown", onKey);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("blur", close);
    };
  }, [contextMenu]);

  const updateWidget = (id: string, patch: Partial<UIThemeWidget>) => {
    updateTheme((theme) => ({
      ...theme,
      layout: {
        widgets: theme.layout.widgets.map((widget) =>
          widget.id === id ? { ...widget, ...patch } : widget,
        ),
      },
    }));
  };

  const removeWidget = (id: string) => {
    updateTheme((theme) => ({
      ...theme,
      layout: { widgets: theme.layout.widgets.filter((widget) => widget.id !== id) },
    }));
    setSelectedWidgetId((current) => (current === id ? null : current));
  };

  // 选中模块后按 Delete / Backspace 直接删除
  useEffect(() => {
    if (!selectedWidgetId) return;
    const handler = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (event.key !== "Delete" && event.key !== "Backspace") return;
      event.preventDefault();
      removeWidget(selectedWidgetId);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
    // removeWidget 每次渲染都会重建，这里只关心选中项变化
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedWidgetId]);

  /** 组件库分类：按钮 / 卡片 / 导航 / 状态 */
  const LIBRARY_GROUPS: { key: string; labelKey: string }[] = [
    { key: "button", labelKey: "studio.group.button" },
    { key: "card", labelKey: "studio.group.card" },
    { key: "nav", labelKey: "studio.group.nav" },
    { key: "status", labelKey: "studio.group.status" },
  ];

  /** 组件库全量清单：每一项都来自启动器真实界面 */
  const libraryItems: {
    kind: UIThemeWidgetKind;
    group: string;
    page: "home" | "versions" | "multiplayer" | "accounts" | "settings" | "all";
  }[] = [
    { kind: "quickLaunch", group: "button", page: "home" },
    { kind: "stopButton", group: "button", page: "home" },
    { kind: "openFolderButton", group: "button", page: "home" },
    { kind: "refreshButton", group: "button", page: "versions" },
    { kind: "installButton", group: "button", page: "versions" },
    { kind: "addAccountButton", group: "button", page: "accounts" },
    { kind: "importButton", group: "button", page: "home" },
    { kind: "studioButton", group: "button", page: "settings" },

    { kind: "versionCard", group: "card", page: "home" },
    { kind: "accountCard", group: "card", page: "home" },
    { kind: "multiplayerCard", group: "card", page: "home" },
    { kind: "serverCard", group: "card", page: "multiplayer" },
    { kind: "recommendationCard", group: "card", page: "home" },
    { kind: "systemCard", group: "card", page: "home" },
    { kind: "memoryCard", group: "card", page: "settings" },
    { kind: "notice", group: "card", page: "home" },

    { kind: "navBar", group: "nav", page: "all" },
    { kind: "pageTitle", group: "nav", page: "all" },
    { kind: "pageTabs", group: "nav", page: "versions" },
    { kind: "searchBar", group: "nav", page: "all" },
    { kind: "accountBadge", group: "nav", page: "all" },

    { kind: "logPanel", group: "status", page: "home" },
    { kind: "progressCard", group: "status", page: "home" },
    { kind: "versionBadge", group: "status", page: "versions" },
  ];

  const widgetKindLabel = (kind: UIThemeWidgetKind) => t(`studio.widget.${kind}`);

  /** 组件库缩略图：直接渲染真实组件，拖进画布后就是同样的样子 */
  const previewWidgetOf = (kind: UIThemeWidgetKind): UIThemeWidget => ({
    id: `preview-${kind}`,
    kind,
    scope: "all",
    x: 0,
    y: 0,
    scale: "md",
    radius: null,
    opacity: 1,
    text: "",
  });
  // 能 1:1 放下的组件就按真实尺寸显示，避免看起来像截图
  const previewScale: Partial<Record<UIThemeWidgetKind, number>> = {
    versionCard: 0.5,
    accountCard: 0.95,
    multiplayerCard: 0.95,
    serverCard: 0.95,
    recommendationCard: 0.9,
    systemCard: 0.9,
    notice: 0.85,
    navBar: 0.6,
    pageTitle: 0.8,
    pageTabs: 0.9,
    searchBar: 0.85,
    logPanel: 0.75,
    progressCard: 0.9,
  };
  const previewHeight: Partial<Record<UIThemeWidgetKind, number>> = {
    quickLaunch: 64,
    stopButton: 58,
    openFolderButton: 56,
    refreshButton: 56,
    installButton: 58,
    addAccountButton: 56,
    importButton: 56,
    studioButton: 56,
    versionCard: 78,
    accountCard: 60,
    multiplayerCard: 60,
    serverCard: 60,
    recommendationCard: 116,
    systemCard: 108,
    memoryCard: 62,
    notice: 66,
    navBar: 46,
    pageTitle: 64,
    pageTabs: 46,
    searchBar: 48,
    accountBadge: 42,
    logPanel: 92,
    progressCard: 80,
    versionBadge: 40,
  };
  const scaleOf = (kind: UIThemeWidgetKind) => previewScale[kind] ?? 1;
  const heightOf = (kind: UIThemeWidgetKind) => previewHeight[kind] ?? 60;
  /** 组件缩略图铺当前草稿壁纸，看起来和真实界面一致 */
  const previewWallpaperStyle: React.CSSProperties = draft.background.image
    ? {
        backgroundImage: `url("${convertFileSrc(draft.background.image)}")`,
        backgroundSize: "cover",
        backgroundPosition: "center",
      }
    : draft.background.wallpaper.startsWith("solid:")
      ? { backgroundColor: draft.background.wallpaper.slice(6) }
      : {
          backgroundImage: `url(${builtinWallpaperImage(draft.background.wallpaper)})`,
          backgroundSize: "cover",
          backgroundPosition: "center",
        };

  /** 把主题写入设置并落盘，界面会立即跟着变化 */
  const persistTheme = (theme: UITheme) => {
    const next: Settings = {
      ...settings,
      ui_theme: theme,
      theme_color: theme.tokens.primary,
      theme_color_auto: false,
      wallpaper: theme.background.image ? "" : theme.background.wallpaper,
      background_image: theme.background.image,
      background_opacity: theme.background.opacity,
      background_blur: theme.background.blur,
    };

    updateSetting("ui_theme", next.ui_theme);
    updateSetting("theme_color", next.theme_color);
    updateSetting("theme_color_auto", next.theme_color_auto);
    updateSetting("wallpaper", next.wallpaper);
    updateSetting("background_image", next.background_image);
    updateSetting("background_opacity", next.background_opacity);
    updateSetting("background_blur", next.background_blur);
    settingsService.queueSave(next);
  };

  const handleSave = async () => {
    setBusy(true);
    try {
      let theme = normalizeUITheme(draft);
      if (theme.id === BUILTIN_THEME_ID) {
        // 基于默认主题改动时生成新 id，避免覆盖内置默认主题
        theme = { ...theme, builtin: false, id: createThemeId() };
      }
      if (!theme.builtin) {
        theme = await settingsService.saveUITheme(theme);
      }
      setDraft(theme);
      persistTheme(theme);
      refreshThemes();
      showToast("success", t("studio.saved"));
    } catch (error) {
      showToast("error", String(error));
    } finally {
      setBusy(false);
    }
  };

  const applySavedTheme = (theme: UITheme) => {
    setDraft(normalizeUITheme(theme));
    persistTheme(normalizeUITheme(theme));
    showToast("success", t("studio.saved"));
  };

  const handleReset = () => {
    setDraft(normalizeUITheme(DEFAULT_UI_THEME));
    showToast("info", t("studio.resetDone"));
  };

  /** 选择内置壁纸：清空自定义图片，避免两张背景互相覆盖 */
  const selectBuiltinWallpaper = (id: string) => {
    updateTheme((theme) => ({
      ...theme,
      background: { ...theme.background, wallpaper: id, image: "" },
    }));
  };

  /** 选择壁纸库里的图片 */
  const selectCustomWallpaper = (path: string) => {
    updateTheme((theme) => ({
      ...theme,
      background: { ...theme.background, image: path, wallpaper: "" },
    }));
  };

  /** 从本地导入一张壁纸到壁纸库，并立即用到当前主题 */
  const handleImportWallpaper = async () => {
    setImportingWallpaper(true);
    try {
      const path = await settingsService.importCustomWallpaper();
      if (path) {
        const list = await settingsService.listCustomWallpapers();
        setCustomWallpapers(list);
        selectCustomWallpaper(path);
        setWallpaperTab("custom");
      }
    } catch (error) {
      showToast("error", String(error));
    } finally {
      setImportingWallpaper(false);
    }
  };

  /** 推荐位开关属于普通设置，立即落盘，避免只改了内存状态 */
  const handleToggleRecommendations = (value: boolean) => {
    updateSetting("home_show_recommendations", value);
    settingsService.queueSave({ ...settings, home_show_recommendations: value });
  };

  const handleImport = async () => {
    setBusy(true);
    try {
      const theme = await settingsService.importUITheme();
      if (theme) {
        setDraft(normalizeUITheme(theme));
        refreshThemes();
        showToast("success", t("studio.imported", { name: theme.name }));
      }
    } catch (error) {
      showToast("error", t("studio.importFailed", { detail: String(error) }));
    } finally {
      setBusy(false);
    }
  };

  const handleExport = async () => {
    setBusy(true);
    try {
      const path = await settingsService.exportUITheme(normalizeUITheme(draft));
      if (path) showToast("success", t("studio.exported", { path }));
    } catch (error) {
      showToast("error", t("studio.exportFailed", { detail: String(error) }));
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await settingsService.deleteUITheme(deleteTarget.id);
      showToast("success", t("studio.themeDeleted"));
      refreshThemes();
    } catch (error) {
      showToast("error", String(error));
    }
  };

  const navPositionLabel =
    draft.nav.position === "bottom"
      ? t("studio.navBottom")
      : draft.nav.position === "top"
        ? t("studio.navTop")
        : draft.nav.position === "left"
          ? t("studio.navLeft")
          : t("studio.navRight");
  const homeLayoutLabel =
    draft.home.layout === "split"
      ? t("studio.layoutSplit")
      : draft.home.layout === "center"
        ? t("studio.layoutCenter")
        : t("studio.layoutStack");

  return (
    <div className="studio-root h-full flex flex-col bg-surface rounded-window overflow-hidden">
      <Titlebar />

      <header className="h-14 shrink-0 flex items-center gap-3 px-4 border-b border-outline-variant bg-surface-high">
        <button
          type="button"
          onClick={() => navigate("/settings")}
          className="w-8 h-8 flex items-center justify-center rounded-btn text-on-surface-variant hover:bg-surface-hover hover:text-on-surface"
          title={String(t("studio.back"))}
        >
          <ArrowLeft size={16} />
        </button>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="text-[14px] font-semibold text-on-surface truncate">
              {t("studio.title")}
            </h1>
            {dirty && <Badge variant="warning">{t("studio.unsaved")}</Badge>}
          </div>
          <p className="text-[11px] text-on-surface-subtle truncate">{t("studio.subtitle")}</p>
        </div>

        <div className="ml-auto flex items-center gap-1.5 shrink-0">
          <Button variant="quiet" size="sm" onClick={handleReset} disabled={busy}>
            <RotateCcw size={13} />
            {t("studio.reset")}
          </Button>
          <Button variant="tonal" size="sm" onClick={handleImport} disabled={busy}>
            <Upload size={13} />
            {t("studio.import")}
          </Button>
          <Button variant="tonal" size="sm" onClick={handleExport} disabled={busy}>
            <Download size={13} />
            {t("studio.export")}
          </Button>
          <Button size="sm" onClick={handleSave} disabled={busy}>
            <Save size={13} />
            {t("studio.save")}
          </Button>
        </div>
      </header>

      <div className="flex-1 flex min-h-0">
        {/* 左侧分组栏 */}
        <nav className="w-[54px] shrink-0 flex flex-col items-center gap-1 py-2 border-r border-outline-variant bg-surface-container">
          {(
            [
              { key: "library", icon: <Blocks size={16} />, label: t("studio.tabLibrary") },
              { key: "layers", icon: <Layers size={16} />, label: t("studio.tabLayers") },
              { key: "themes", icon: <Bookmark size={16} />, label: t("studio.tabThemes") },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setPanelTab(tab.key)}
              className={`w-[42px] flex flex-col items-center gap-1 rounded-btn py-1.5 transition-colors ${
                panelTab === tab.key
                  ? "bg-primary/12 text-primary"
                  : "text-on-surface-variant hover:bg-surface-hover hover:text-on-surface"
              }`}
              title={tab.label}
            >
              {tab.icon}
              <span className="text-[9.5px] font-medium leading-none">{tab.label}</span>
            </button>
          ))}
        </nav>

        {/* 左侧面板 */}
        <aside className="w-[238px] shrink-0 overflow-y-auto p-3 border-r border-outline-variant bg-surface-container">
          {panelTab === "library" && (
            <div className="space-y-2">
              <h2 className="text-[12px] font-semibold text-on-surface">{t("studio.library")}</h2>
              <p className="text-[10.5px] leading-relaxed text-on-surface-subtle">
                {t("studio.libraryHint")}
              </p>
              {LIBRARY_GROUPS.map((group) => {
                const groupItems = libraryItems.filter((item) => item.group === group.key);
                return (
                  <div key={group.key} className="space-y-1.5 pt-1.5">
                    <div className="flex items-center justify-between">
                      <p className="text-[10px] font-medium uppercase tracking-wide text-on-surface-subtle">
                        {t(group.labelKey)}
                      </p>
                      <span className="text-[9.5px] text-on-surface-subtle">{groupItems.length}</span>
                    </div>
                    {groupItems.map((item) => (
                      <div
                        key={item.kind}
                        onPointerDown={(event) => beginLibraryDrag(event, item.kind)}
                        className="group select-none touch-none overflow-hidden rounded-btn border border-outline-variant bg-surface-high cursor-grab active:cursor-grabbing hover:border-primary/40 transition-colors"
                        title={widgetKindLabel(item.kind)}
                      >
                        {/* 真实组件缩略图：与启动器里完全同一套渲染 */}
                        <div className="relative overflow-hidden" style={{ height: heightOf(item.kind) }}>
                          <div className="absolute inset-0" style={previewWallpaperStyle} />
                          <div
                            className="pointer-events-none absolute left-2 top-1/2 origin-left"
                            style={{ transform: `translateY(-50%) scale(${scaleOf(item.kind)})` }}
                          >
                            <ThemeWidgetView widget={previewWidgetOf(item.kind)} designMode />
                          </div>
                          <GripVertical
                            size={12}
                            className="absolute right-1 top-1 text-white/70 opacity-0 transition-opacity group-hover:opacity-100"
                          />
                        </div>
                        <div className="flex items-center gap-1 px-2 py-1">
                          <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-on-surface">
                            {widgetKindLabel(item.kind)}
                          </span>
                          <span className="shrink-0 rounded-full bg-surface-container px-1.5 py-0.5 text-[8.5px] text-on-surface-subtle">
                            {t(`studio.scope.${item.page}`)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          )}

          {panelTab === "layers" && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="text-[12px] font-semibold text-on-surface">{t("studio.layers")}</h2>
                <span className="text-[10px] text-on-surface-subtle">
                  {t("studio.layerCount", { count: String(widgets.length) })}
                </span>
              </div>
              <p className="text-[10.5px] leading-relaxed text-on-surface-subtle">
                {t("studio.layersHint")}
              </p>

              <div className="space-y-1 pt-1">
                <p className="text-[10px] font-medium uppercase tracking-wide text-on-surface-subtle">
                  {t("studio.builtin.title")}
                </p>
                {currentPageBlocks.map((block) => {
                  const hidden = hiddenBlocks.has(block.id);
                  return (
                    <div
                      key={block.id}
                      className={`group flex items-center gap-1.5 rounded-btn px-2 py-1.5 transition-colors ${
                        selectedBlockId === block.id && !hidden
                          ? "bg-primary/12"
                          : "hover:bg-surface-hover"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedBlockId(block.id);
                          setSelectedWidgetId(null);
                        }}
                        className={`min-w-0 flex-1 truncate text-left text-[11.5px] ${
                          hidden ? "text-on-surface-subtle line-through" : "text-on-surface"
                        }`}
                      >
                        {t(blockLabelKey(block.id))}
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleBlock(block.id)}
                        className="h-6 rounded-[4px] px-1.5 text-[10.5px] text-on-surface-variant hover:bg-surface-hover hover:text-on-surface"
                      >
                        {hidden ? t("studio.builtin.restore") : t("studio.builtin.remove")}
                      </button>
                    </div>
                  );
                })}
              </div>

              {widgets.length === 0 ? (
                <p className="py-2 text-[10.5px] text-on-surface-subtle">{t("studio.layersEmpty")}</p>
              ) : (
                <div className="space-y-1 pt-1">
                  {widgets.map((widget) => (
                    <div
                      key={widget.id}
                      className={`group flex items-center gap-1.5 rounded-btn px-2 py-1.5 transition-colors ${
                        selectedWidgetId === widget.id
                          ? "bg-primary/12"
                          : "hover:bg-surface-hover"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedWidgetId(widget.id);
                          setSelectedBlockId(null);
                          setPreviewPath(
                            widget.scope === "all" ? previewPath : `/${widget.scope === "home" ? "" : widget.scope}`,
                          );
                        }}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p className="truncate text-[11.5px] font-medium text-on-surface">
                          {widgetKindLabel(widget.kind)}
                        </p>
                        <p className="truncate text-[10px] text-on-surface-subtle">
                          {t(`studio.scope.${widget.scope}`)}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => removeWidget(widget.id)}
                        className="flex h-6 w-6 items-center justify-center rounded-[4px] text-on-surface-subtle opacity-0 transition-opacity group-hover:opacity-100 hover:bg-danger-container hover:text-danger"
                        title={String(t("studio.widget.remove"))}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {panelTab === "themes" && (
            <div className="space-y-2">
              <h2 className="text-[12px] font-semibold text-on-surface">{t("studio.myThemes")}</h2>
              {savedThemes.length === 0 ? (
                <p className="py-2 text-[10.5px] text-on-surface-subtle">{t("studio.noThemes")}</p>
              ) : (
                <div className="space-y-1 pt-1">
                  {savedThemes.map((theme) => (
                    <div
                      key={theme.id}
                      className="group flex items-center gap-1 rounded-btn px-2 py-1.5 hover:bg-surface-hover"
                    >
                      <button
                        type="button"
                        onClick={() => applySavedTheme(theme)}
                        className="min-w-0 flex-1 text-left"
                        title={theme.name}
                      >
                        <p className="truncate text-[11.5px] font-medium text-on-surface">
                          {theme.name}
                        </p>
                        <p className="truncate text-[10px] text-on-surface-subtle">
                          {theme.author}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(theme)}
                        className="flex h-6 w-6 items-center justify-center rounded-[4px] text-on-surface-subtle opacity-0 transition-opacity group-hover:opacity-100 hover:bg-danger-container hover:text-danger"
                        title={String(t("studio.deleteTheme"))}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </aside>

        {/* 中间画布 */}
        <main className="flex-1 min-w-0 min-h-0 flex flex-col bg-surface-container-low px-6 pb-3 pt-4">
          <div className="mx-auto flex min-h-0 w-full max-w-[1180px] flex-1 flex-col gap-2">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-[12.5px] font-semibold text-on-surface">{t("studio.preview")}</h2>
                <p className="text-[10.5px] text-on-surface-subtle">{t("studio.previewHint")}</p>
              </div>
              <span className="text-[10.5px] text-on-surface-subtle">
                {navPositionLabel} · {homeLayoutLabel}
              </span>
            </div>

            {/* 页面切换：预览的是启动器本体的真实页面 */}
            <div className="flex flex-wrap items-center gap-1">
              {previewPages.map((page) => (
                <button
                  key={page.path}
                  type="button"
                  onClick={() => setPreviewPath(page.path)}
                  className={`h-7 px-2.5 rounded-[4px] text-[11.5px] font-medium transition-colors ${
                    previewPath === page.path
                      ? "bg-primary text-white"
                      : "text-on-surface-variant hover:bg-surface-hover hover:text-on-surface"
                  }`}
                >
                  {page.label}
                </button>
              ))}
            </div>

            <div className="min-h-[320px] flex-1">
              <LivePreview
                settings={settings}
                theme={draft}
                path={previewPath}
                onRouteChange={setPreviewPath}
                widgets={visibleWidgets}
                selectedWidgetId={selectedWidgetId}
                onSelectWidget={(id) => {
                  setSelectedWidgetId(id);
                  if (id) setSelectedBlockId(null);
                }}
                onMoveWidget={(id, x, y) => updateWidget(id, { x, y })}
                selectedBlockId={selectedBlockId}
                onSelectBlock={(id) => {
                  setSelectedBlockId(id);
                  setSelectedWidgetId(null);
                  setContextMenu(null);
                }}
                onContextMenuBlock={(id, x, y) => {
                  setSelectedBlockId(id);
                  setSelectedWidgetId(null);
                  setContextMenu({ type: "block", id, x, y });
                }}
                onContextMenuWidget={(id, x, y) => {
                  setSelectedWidgetId(id);
                  setSelectedBlockId(null);
                  setContextMenu({ type: "widget", id, x, y });
                }}
                dropActive={!!libraryDrag?.over}
              />
            </div>
            <p className="text-center text-[10.5px] text-on-surface-subtle">
              {t("studio.canvasHint")}
            </p>
            <p className="text-center text-[10.5px] text-on-surface-subtle">
              {t("studio.themeInfo")} · {draft.name || t("studio.namePlaceholder")} ·{" "}
              {draft.author || t("studio.authorPlaceholder")}
            </p>
          </div>
        </main>

        {/* 右侧属性 */}
        <aside className="w-[300px] shrink-0 overflow-y-auto p-3 space-y-3 border-l border-outline-variant bg-surface-container">
          <div className="flex items-center justify-between">
            <h2 className="text-[12px] font-semibold text-on-surface">{t("studio.properties")}</h2>
            <span className="text-[10px] text-on-surface-subtle">{draft.format} v{draft.version}</span>
          </div>

          {selectedBlock && (
            <PanelSection
              id="studio-section-builtin"
              icon={<LayoutPanelTop size={13} />}
              title={t(blockLabelKey(selectedBlock.id))}
            >
              <p className="text-[10.5px] leading-relaxed text-on-surface-subtle">
                {t("studio.blockHint")}
              </p>
              <div className="flex gap-1.5">
                <Button
                  variant={hiddenBlocks.has(selectedBlock.id) ? "tonal" : "danger"}
                  size="sm"
                  onClick={() => {
                    toggleBlock(selectedBlock.id);
                    setSelectedBlockId(null);
                  }}
                >
                  {hiddenBlocks.has(selectedBlock.id) ? (
                    <RotateCcw size={12} />
                  ) : (
                    <Trash2 size={12} />
                  )}
                  {hiddenBlocks.has(selectedBlock.id)
                    ? t("studio.builtin.restore")
                    : t("studio.builtin.remove")}
                </Button>
              </div>
            </PanelSection>
          )}

          {selectedWidget && (
            <PanelSection
              id="studio-section-widget"
              icon={<Blocks size={13} />}
              title={widgetKindLabel(selectedWidget.kind)}
            >
              <Field label={t("studio.widget.scope")}>
                <div className="grid grid-cols-3 gap-1">
                  {(["all", "home", "versions", "multiplayer", "accounts", "settings"] as const).map(
                    (scope) => (
                      <button
                        key={scope}
                        type="button"
                        onClick={() => updateWidget(selectedWidget.id, { scope })}
                        className={`h-7 rounded-[4px] text-[11px] font-medium transition-colors ${
                          selectedWidget.scope === scope
                            ? "bg-primary text-white"
                            : "bg-surface-high text-on-surface-variant hover:bg-surface-hover hover:text-on-surface"
                        }`}
                      >
                        {t(`studio.scope.${scope}`)}
                      </button>
                    ),
                  )}
                </div>
              </Field>
              <Field label={t("studio.widget.size")}>
                <Segmented
                  value={selectedWidget.scale}
                  onChange={(value) => updateWidget(selectedWidget.id, { scale: value })}
                  options={WIDGET_SCALES.map((value) => ({
                    value,
                    label: t(
                      value === "sm"
                        ? "studio.widget.sizeSm"
                        : value === "md"
                          ? "studio.widget.sizeMd"
                          : "studio.widget.sizeLg",
                    ),
                  }))}
                />
              </Field>
              {selectedWidget.kind === "notice" && (
                <Field label={t("studio.widget.noticeText")}>
                  <textarea
                    value={selectedWidget.text}
                    maxLength={80}
                    rows={3}
                    placeholder={t("studio.widget.noticePlaceholder")}
                    onChange={(event) =>
                      updateWidget(selectedWidget.id, { text: event.target.value })
                    }
                    className="w-full resize-none rounded-input border border-outline-variant bg-surface-high px-2.5 py-2 text-[12.5px] text-on-surface outline-none focus:border-primary"
                  />
                </Field>
              )}
              <Slider
                min={0}
                max={28}
                value={selectedWidget.radius ?? draft.tokens.radius}
                onChange={(value) => updateWidget(selectedWidget.id, { radius: value })}
                label={t("studio.widget.radius")}
                formatValue={(value) => `${value} px`}
              />
              <Slider
                min={0.3}
                max={1}
                step={0.05}
                value={selectedWidget.opacity}
                onChange={(value) => updateWidget(selectedWidget.id, { opacity: value })}
                label={t("studio.widget.opacity")}
                formatValue={(value) => `${Math.round(value * 100)}%`}
              />
              <div className="flex gap-1.5">
                <Button
                  variant="quiet"
                  size="sm"
                  onClick={() => updateWidget(selectedWidget.id, { radius: null })}
                >
                  {t("studio.widget.followTheme")}
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => removeWidget(selectedWidget.id)}
                >
                  <Trash2 size={12} />
                  {t("studio.widget.remove")}
                </Button>
              </div>
            </PanelSection>
          )}

          <PanelSection id="studio-section-info" icon={<UserRound size={13} />} title={t("studio.themeInfo")}>
            <Field label={t("studio.name")}>
              <input
                value={draft.name}
                maxLength={40}
                placeholder={t("studio.namePlaceholder")}
                onChange={(event) =>
                  updateTheme((theme) => ({ ...theme, name: event.target.value }))
                }
                className="w-full h-8 px-2.5 rounded-input bg-surface-high border border-outline-variant text-[12.5px] text-on-surface outline-none focus:border-primary"
              />
            </Field>
            <Field label={t("studio.author")}>
              <input
                value={draft.author}
                maxLength={40}
                placeholder={t("studio.authorPlaceholder")}
                onChange={(event) =>
                  updateTheme((theme) => ({ ...theme, author: event.target.value }))
                }
                className="w-full h-8 px-2.5 rounded-input bg-surface-high border border-outline-variant text-[12.5px] text-on-surface outline-none focus:border-primary"
              />
            </Field>
          </PanelSection>

          <PanelSection id="studio-section-nav" icon={<LayoutPanelTop size={13} />} title={t("studio.nav")}>
            <Field label={t("studio.navPosition")}>
              <Segmented<NavPosition>
                value={draft.nav.position}
                onChange={(value) =>
                  updateTheme((theme) => ({ ...theme, nav: { ...theme.nav, position: value } }))
                }
                options={NAV_POSITIONS.map((value) => ({
                  value,
                  label: t(
                    value === "bottom"
                      ? "studio.navBottom"
                      : value === "top"
                        ? "studio.navTop"
                        : value === "left"
                          ? "studio.navLeft"
                          : "studio.navRight",
                  ),
                }))}
              />
            </Field>
            <Field label={t("studio.navStyle")}>
              <Segmented<NavStyle>
                value={draft.nav.style}
                onChange={(value) =>
                  updateTheme((theme) => ({ ...theme, nav: { ...theme.nav, style: value } }))
                }
                options={NAV_STYLES.map((value) => ({
                  value,
                  label: t(
                    value === "text"
                      ? "studio.styleText"
                      : value === "pill"
                        ? "studio.stylePill"
                        : "studio.styleUnderline",
                  ),
                }))}
              />
            </Field>
            <div className="flex items-center justify-between">
              <span className="text-[11.5px] text-on-surface-variant">{t("studio.showLabels")}</span>
              <Switch
                checked={draft.nav.show_labels}
                onChange={(value) =>
                  updateTheme((theme) => ({ ...theme, nav: { ...theme.nav, show_labels: value } }))
                }
              />
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[11.5px] text-on-surface-variant">{t("studio.showAccount")}</span>
              <Switch
                checked={draft.nav.show_account}
                onChange={(value) =>
                  updateTheme((theme) => ({ ...theme, nav: { ...theme.nav, show_account: value } }))
                }
              />
            </div>
            <Field label={t("studio.navItems")}>
              <div className="grid grid-cols-2 gap-1">
                {REQUIRED_NAV_ITEMS.map((key) => {
                  const active = draft.nav.items.includes(key);
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() =>
                        updateTheme((theme) => {
                          const items = theme.nav.items.includes(key)
                            ? theme.nav.items.filter((item) => item !== key)
                            : [...theme.nav.items, key];
                          // 至少保留一个导航入口，避免把界面彻底锁死
                          return {
                            ...theme,
                            nav: {
                              ...theme.nav,
                              items: items.length > 0 ? items : theme.nav.items,
                            },
                          };
                        })
                      }
                      className={`h-7 rounded-[4px] px-1 text-[11px] font-medium transition-colors ${
                        active
                          ? "bg-primary text-white"
                          : "bg-surface-high text-on-surface-variant hover:bg-surface-hover hover:text-on-surface"
                      }`}
                    >
                      {t(`nav.${key}`)}
                    </button>
                  );
                })}
              </div>
            </Field>
          </PanelSection>

          <PanelSection id="studio-section-home" icon={<ListOrdered size={13} />} title={t("studio.home")}>
            <Field label={t("studio.homeLayout")}>
              <Segmented<HomeLayout>
                value={draft.home.layout}
                onChange={(value) =>
                  updateTheme((theme) => ({ ...theme, home: { ...theme.home, layout: value } }))
                }
                options={HOME_LAYOUTS.map((value) => ({
                  value,
                  label: t(
                    value === "split"
                      ? "studio.layoutSplit"
                      : value === "center"
                        ? "studio.layoutCenter"
                        : "studio.layoutStack",
                  ),
                }))}
              />
            </Field>
            <div className="flex items-center justify-between">
              <span className="text-[11.5px] text-on-surface-variant">
                {t("studio.showRecommendations")}
              </span>
              <Switch
                checked={settings.home_show_recommendations}
                onChange={handleToggleRecommendations}
              />
            </div>
          </PanelSection>

          <PanelSection id="studio-section-look" icon={<Palette size={13} />} title={t("studio.look")}>
            <Field label={t("studio.primaryColor")}>
              <div className="flex items-center gap-1.5 flex-wrap">
                {PRESET_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    onClick={() => updateToken("primary", color)}
                    className={`w-6 h-6 rounded-full flex items-center justify-center ${
                      draft.tokens.primary.toLowerCase() === color.toLowerCase()
                        ? "ring-1 ring-primary ring-offset-1 ring-offset-surface"
                        : ""
                    }`}
                    style={{ backgroundColor: color }}
                    aria-label={color}
                  />
                ))}
                <input
                  type="color"
                  value={draft.tokens.primary}
                  onChange={(event) => updateToken("primary", event.target.value)}
                  className="w-6 h-6 rounded-full border border-outline-variant bg-transparent cursor-pointer overflow-hidden"
                  title={String(t("studio.primaryColor"))}
                />
              </div>
            </Field>
            <Slider
              min={2}
              max={14}
              value={draft.tokens.radius}
              onChange={(value) => updateToken("radius", value)}
              label={t("studio.radius")}
              formatValue={(value) => `${value} px`}
            />
            <Field label={t("studio.buttonShape")}>
              <Segmented<UIThemeButtonShape>
                value={draft.tokens.button_shape}
                onChange={(value) => updateToken("button_shape", value)}
                options={BUTTON_SHAPES.map((value) => ({
                  value,
                  label: t(
                    value === "rounded"
                      ? "studio.shapeRounded"
                      : value === "pill"
                        ? "studio.shapePill"
                        : "studio.shapeSquare",
                  ),
                }))}
              />
            </Field>
            <Field label={t("studio.font")}>
              <Segmented<UIThemeFont>
                value={draft.tokens.font}
                onChange={(value) => updateToken("font", value)}
                options={THEME_FONTS.map((value) => ({
                  value,
                  label: t(
                    value === "system"
                      ? "studio.fontSystem"
                      : value === "serif"
                        ? "studio.fontSerif"
                        : "studio.fontMono",
                  ),
                }))}
              />
            </Field>
            <Field label={t("studio.density")}>
              <Segmented<UIThemeDensity>
                value={draft.tokens.density}
                onChange={(value) => updateToken("density", value)}
                options={THEME_DENSITIES.map((value) => ({
                  value,
                  label: t(
                    value === "compact"
                      ? "studio.densityCompact"
                      : value === "normal"
                        ? "studio.densityNormal"
                        : "studio.densityRelaxed",
                  ),
                }))}
              />
            </Field>
          </PanelSection>

          <PanelSection
            id="studio-section-background"
            icon={<ImageIcon size={13} />}
            title={t("studio.background")}
          >
            <Field label={t("studio.wallpaperGroup")}>
              <div className="space-y-1.5">
                <div className="grid grid-cols-3 gap-1 rounded-btn bg-surface-container p-0.5">
                  {(
                    [
                      { id: "color", label: t("settings.wallpaperCategoryColor") },
                      { id: "green", label: t("settings.wallpaperCategoryGreen") },
                      { id: "custom", label: t("settings.wallpaperCategoryCustom") },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setWallpaperTab(tab.id)}
                      className={`h-7 rounded-[4px] text-[11px] font-medium transition-colors ${
                        wallpaperTab === tab.id
                          ? "bg-primary text-white"
                          : "text-on-surface-variant hover:bg-surface-hover hover:text-on-surface"
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {wallpaperTab !== "custom" ? (
                  <div className="grid grid-cols-4 gap-1.5">
                    {BUILTIN_WALLPAPERS.filter((item) => item.category === wallpaperTab).map(
                      (wallpaper) => (
                        <button
                          key={wallpaper.id}
                          type="button"
                          onClick={() => selectBuiltinWallpaper(wallpaper.id)}
                          className={`relative overflow-hidden rounded-[5px] h-[38px] ${
                            !draft.background.image &&
                            draft.background.wallpaper === wallpaper.id
                              ? "ring-1 ring-primary"
                              : "opacity-80 hover:opacity-100"
                          }`}
                          title={t(wallpaper.nameKey)}
                        >
                          <img
                            src={builtinWallpaperImage(wallpaper.id)}
                            alt={t(wallpaper.nameKey)}
                            className="w-full h-full object-cover"
                          />
                        </button>
                      ),
                    )}
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <div className="grid grid-cols-4 gap-1.5">
                      {customWallpapers.map((path) => (
                        <button
                          key={path}
                          type="button"
                          onClick={() => selectCustomWallpaper(path)}
                          className={`relative overflow-hidden rounded-[5px] h-[38px] ${
                            draft.background.image === path
                              ? "ring-1 ring-primary"
                              : "opacity-80 hover:opacity-100"
                          }`}
                          title={path}
                        >
                          <img
                            src={convertFileSrc(path)}
                            alt=""
                            className="w-full h-full object-cover"
                          />
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={handleImportWallpaper}
                        disabled={importingWallpaper}
                        className="flex h-[38px] items-center justify-center rounded-[5px] border border-dashed border-outline text-on-surface-subtle hover:border-primary hover:text-primary disabled:opacity-60"
                        title={String(t("studio.importWallpaper"))}
                      >
                        <Plus size={14} />
                      </button>
                    </div>
                    {customWallpapers.length === 0 && (
                      <p className="text-[10px] leading-snug text-on-surface-subtle">
                        {t("studio.customWallpaperEmpty")}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </Field>
            <Slider
              min={0.2}
              max={1}
              step={0.05}
              value={draft.background.opacity}
              onChange={(value) =>
                updateTheme((theme) => ({
                  ...theme,
                  background: { ...theme.background, opacity: value },
                }))
              }
              label={t("studio.backgroundOpacity")}
              formatValue={(value) => `${Math.round(value * 100)}%`}
            />
            <Slider
              min={0}
              max={20}
              value={draft.background.blur}
              onChange={(value) =>
                updateTheme((theme) => ({
                  ...theme,
                  background: { ...theme.background, blur: value },
                }))
              }
              label={t("studio.backgroundBlur")}
              formatValue={(value) => `${value} px`}
            />
          </PanelSection>
        </aside>
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title={t("studio.deleteTheme")}
        message={t("studio.deleteConfirm", { name: deleteTarget?.name ?? "" })}
        confirmText={t("common.delete")}
        danger
      />

      {/* 拖拽期间铺满窗口，避免鼠标移到 iframe 上后丢失拖动事件 */}
      {libraryDrag &&
        createPortal(
          <div className="fixed inset-0 z-[9998] cursor-grabbing" />,
          document.body,
        )}

      {/* 从组件库拖动时跟随鼠标的真实组件 */}
      {libraryDrag &&
        createPortal(
          <div
            className="pointer-events-none fixed z-[9999] -translate-x-1/2 -translate-y-1/2"
            style={{ left: libraryDrag.x, top: libraryDrag.y }}
          >
            <div
              className={`overflow-hidden rounded-card border bg-surface-high shadow-2xl transition-colors ${
                libraryDrag.over ? "border-primary ring-2 ring-primary/40" : "border-outline-variant"
              }`}
              style={{ width: 240, height: Math.max(72, heightOf(libraryDrag.kind) + 8) }}
            >
              <div
                className="origin-top-left p-2"
                style={{ transform: `scale(${scaleOf(libraryDrag.kind) * 0.8})`, transformOrigin: "top left" }}
              >
                <ThemeWidgetView widget={previewWidgetOf(libraryDrag.kind)} designMode />
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* 右键菜单：内置组件和画布模块都能直接删除 */}
      {contextMenu &&
        createPortal(
          <div
            className="fixed z-[10000] w-[172px] rounded-card border border-outline-variant bg-surface-high/98 p-1 shadow-2xl backdrop-blur-md"
            style={{
              left: Math.min(contextMenu.x, window.innerWidth - 188),
              top: Math.min(contextMenu.y, window.innerHeight - 108),
            }}
            onClick={(event) => event.stopPropagation()}
            onContextMenu={(event) => event.preventDefault()}
          >
            <button
              type="button"
              onClick={() => {
                if (contextMenu.type === "block") toggleBlock(contextMenu.id);
                else removeWidget(contextMenu.id);
                setContextMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-[4px] px-2 py-1.5 text-left text-[11.5px] text-danger hover:bg-danger-container"
            >
              <Trash2 size={12} />
              {t("studio.builtin.remove")}
            </button>
            <button
              type="button"
              onClick={() => {
                if (contextMenu.type === "block") {
                  setSelectedBlockId(contextMenu.id);
                  setSelectedWidgetId(null);
                } else {
                  setSelectedWidgetId(contextMenu.id);
                  setSelectedBlockId(null);
                }
                setContextMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-[4px] px-2 py-1.5 text-left text-[11.5px] text-on-surface hover:bg-surface-hover"
            >
              <ListOrdered size={12} />
              {t("studio.contextProperties")}
            </button>
          </div>,
          document.body,
        )}
    </div>
  );
}
