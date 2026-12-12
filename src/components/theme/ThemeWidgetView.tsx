import { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ChevronDown,
  Cpu,
  Download,
  FolderOpen,
  Gauge,
  Home,
  ListOrdered,
  Megaphone,
  MemoryStick,
  Network,
  Play,
  Plus,
  RefreshCw,
  Search,
  Server,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Square,
  Tag,
  Terminal,
  Upload,
  UserRound,
} from "lucide-react";
import { VersionIcon } from "@/components/game/VersionIcon";
import { useToast } from "@/components/ui/Toast";
import { useTranslation } from "@/i18n";
import { useAccountStore } from "@/stores/accountStore";
import { useLaunchStore } from "@/stores/launchStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useVersionStore } from "@/stores/versionStore";
import { launchService } from "@/services/launchService";
import { settingsService } from "@/services/settingsService";
import type { UIThemeWidget } from "@/types/uiTheme";

interface ThemeWidgetViewProps {
  widget: UIThemeWidget;
  /** 工坊画布模式下不触发真实操作，只用于选中与拖拽 */
  designMode?: boolean;
}

/** 从版本 id 里取出便于阅读的版本号，与首页保持一致 */
function displayVersionOf(id: string): string {
  const match = id.match(/1\.\d+(?:\.\d+)?/);
  return match ? match[0] : id;
}

const NAV_ICONS = {
  home: Home,
  download: Download,
  multiplayer: Network,
  accounts: UserRound,
  settings: Settings,
} as const;

const NAV_PATHS: Record<string, string> = {
  home: "/",
  download: "/versions",
  multiplayer: "/multiplayer",
  accounts: "/accounts",
  settings: "/settings",
};

/**
 * 主题模块：组件库里的每一项都对应启动器真实组件的外观与行为，
 * 主界面与工坊画布共用同一份渲染。
 */
export function ThemeWidgetView({ widget, designMode = false }: ThemeWidgetViewProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const settings = useSettingsStore((s) => s.settings);
  const activeAccount = useAccountStore((s) => s.activeAccount);
  const installedVersions = useVersionStore((s) => s.installedVersions);
  const logs = useLaunchStore((s) => s.logs);
  const launchProgress = useLaunchStore((s) => s.launchProgress);
  const [launching, setLaunching] = useState(false);

  const activeVersion =
    installedVersions.find(
      (version) => version.id === (localStorage.getItem("lanyou.last_selected_version") ?? ""),
    ) ?? installedVersions[0];

  const radius = widget.radius === null ? "var(--radius-card)" : `${widget.radius}px`;
  const surfaceStyle = { borderRadius: radius, opacity: widget.opacity };
  const buttonStyle = { borderRadius: radius, opacity: widget.opacity };
  const gameDir = activeVersion?.game_dir || settings.default_game_dir || "";
  const progressPercent =
    launchProgress.total > 0
      ? Math.min(100, Math.round((launchProgress.step / launchProgress.total) * 100))
      : 0;

  /** 与首页一致的启动流程，保证删掉内置按钮后仍然能进游戏 */
  const launchGame = async () => {
    if (designMode) return;
    if (!activeAccount) {
      showToast("error", t("home.selectAccount"));
      navigate("/accounts");
      return;
    }
    if (!activeVersion) {
      showToast("error", t("home.selectVersion"));
      return;
    }
    setLaunching(true);
    try {
      const info = await settingsService.getSystemInfo().catch(() => null);
      const percent = Math.min(80, Math.max(25, settings.memory_percent || 50));
      const memory = info?.total_memory_mb
        ? Math.round((info.total_memory_mb * percent) / 100)
        : settings.default_memory || 4096;
      await launchService.startGame({
        version_id: activeVersion.id,
        account_id: activeAccount.id,
        java_path: settings.java_paths[0] || activeVersion.java_path || "java",
        memory_min: Math.max(512, Math.floor(memory * 0.25)),
        memory_max: memory,
        jvm_args: [],
        resolution_width: 1280,
        resolution_height: 720,
        game_dir: activeVersion.game_dir || settings.default_game_dir || null,
      });
      showToast("success", t("home.launchSuccess"));
    } catch (error) {
      showToast("error", String(error));
    } finally {
      setLaunching(false);
    }
  };

  const stopGame = async () => {
    if (designMode) return;
    try {
      await launchService.stopGame();
      showToast("success", t("launch.gameStopped"));
    } catch (error) {
      showToast("error", String(error));
    }
  };

  const openFolder = async () => {
    if (designMode) return;
    if (!gameDir) {
      showToast("error", t("studio.widget.noFolder"));
      return;
    }
    try {
      await settingsService.openPath(gameDir);
    } catch (error) {
      showToast("error", String(error));
    }
  };

  const go = (path: string) => {
    if (!designMode) navigate(path);
  };

  /** 按钮类组件共用外观，主按钮和次级按钮都取自启动器真实样式 */
  const actionButton = (
    icon: React.ReactNode,
    label: string,
    onClick: () => void,
    primary = false,
  ) => (
    <button
      type="button"
      onClick={onClick}
      className={
        primary
          ? "pointer-events-auto flex h-11 min-w-[136px] select-none items-center justify-center gap-2 rounded-[4px] bg-primary px-5 text-[13px] font-semibold text-white transition-opacity hover:opacity-90"
          : "pointer-events-auto flex h-10 select-none items-center justify-center gap-2 rounded-[4px] border border-outline-variant bg-surface-high/95 px-4 text-[12.5px] font-medium text-on-surface transition-colors hover:bg-surface-hover"
      }
      style={buttonStyle}
    >
      {icon}
      <span className="whitespace-nowrap">{label}</span>
    </button>
  );

  switch (widget.kind) {
    case "notice":
      return (
        <div
          className="pointer-events-auto select-none border border-outline-variant bg-surface-high/95 px-3 py-2.5"
          style={surfaceStyle}
        >
          <div className="flex items-center gap-1.5 text-[11px] text-on-surface-subtle">
            <Megaphone size={12} className="text-primary" />
            <span className="font-medium">{t("studio.widget.noticeTitle")}</span>
          </div>
          <p className="mt-1 text-[12px] leading-snug text-on-surface break-words">
            {widget.text.trim() || t("studio.widget.noticeDefault")}
          </p>
        </div>
      );

    case "quickLaunch":
      return (
        <button
          type="button"
          onClick={launchGame}
          disabled={launching}
          className="pointer-events-auto flex h-12 min-w-[136px] select-none items-center justify-center gap-2 rounded-[4px] bg-primary px-7 text-[13.5px] font-semibold text-white transition-opacity hover:opacity-90 disabled:pointer-events-none disabled:opacity-60"
          style={{ opacity: widget.opacity }}
        >
          {launching ? (
            <span className="tabular-nums">…</span>
          ) : (
            <Play size={15} fill="currentColor" />
          )}
          <span className="whitespace-nowrap">
            {launching ? t("launch.launching") : t("home.launchGame")}
          </span>
        </button>
      );

    case "stopButton":
      return actionButton(
        <Square size={14} fill="currentColor" />,
        t("launch.stop"),
        stopGame,
      );

    case "openFolderButton":
      return actionButton(<FolderOpen size={14} />, t("studio.widget.openFolder"), openFolder);

    case "refreshButton":
      return actionButton(<RefreshCw size={14} />, t("studio.widget.refresh"), () => go("/versions"));

    case "installButton":
      return actionButton(
        <Download size={14} />,
        t("studio.widget.install"),
        () => go("/versions"),
        true,
      );

    case "addAccountButton":
      return actionButton(
        <Plus size={14} />,
        t("account.addAccount"),
        () => go("/accounts"),
      );

    case "importButton":
      return actionButton(<Upload size={14} />, t("studio.widget.importPack"), () => {
        if (designMode) return;
        navigate("/");
        showToast("info", t("studio.widget.importHint"));
      });

    case "studioButton":
      return actionButton(
        <SlidersHorizontal size={14} />,
        t("studio.widget.openStudio"),
        () => go("/studio"),
      );

    case "versionCard":
      return (
        <button
          type="button"
          onClick={() => go("/")}
          className="pointer-events-auto block select-none text-left"
          style={{ opacity: widget.opacity }}
        >
          <span className="wallpaper-text-low flex items-center gap-1.5 text-[12px] font-medium tracking-wide">
            <VersionIcon version={activeVersion} size={13} />
            <span className="max-w-[150px] truncate">
              {activeVersion ? activeVersion.id : t("studio.widget.noVersion")}
            </span>
            <ChevronDown size={13} className="shrink-0 opacity-70" />
          </span>
          <span className="wallpaper-text-low mt-1.5 block truncate font-bold leading-none tracking-[-0.01em] tabular-nums text-[clamp(40px,6.5vw,64px)]">
            {activeVersion ? displayVersionOf(activeVersion.id) : "—"}
          </span>
        </button>
      );

    case "accountCard":
      return (
        <button
          type="button"
          onClick={() => go("/accounts")}
          className="pointer-events-auto flex w-[200px] select-none items-center gap-2.5 border border-outline-variant bg-surface-high/95 px-3 py-2.5 text-left"
          style={surfaceStyle}
        >
          <span className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full bg-surface-container text-primary">
            {activeAccount?.avatar_url ? (
              <img
                src={activeAccount.avatar_url}
                alt={activeAccount.username}
                className="h-full w-full object-cover"
              />
            ) : (
              <UserRound size={13} />
            )}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[12.5px] font-semibold text-on-surface">
              {activeAccount?.username ?? t("studio.widget.noAccount")}
            </span>
            <span className="block truncate text-[10.5px] text-on-surface-subtle">
              {t("studio.widget.accountTitle")}
            </span>
          </span>
        </button>
      );

    case "multiplayerCard":
      return (
        <button
          type="button"
          onClick={() => go("/multiplayer")}
          className="pointer-events-auto flex w-[200px] select-none items-center gap-2.5 border border-outline-variant bg-surface-high/95 px-3 py-2.5 text-left"
          style={surfaceStyle}
        >
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-btn)] bg-surface-container text-primary">
            <Network size={13} />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[12.5px] font-semibold text-on-surface">
              {t("studio.widget.multiplayerTitle")}
            </span>
            <span className="block truncate text-[10.5px] text-on-surface-subtle">
              {t("studio.widget.multiplayerHint")}
            </span>
          </span>
        </button>
      );

    case "serverCard":
      return (
        <button
          type="button"
          onClick={() => go("/multiplayer")}
          className="pointer-events-auto flex w-[210px] select-none items-center gap-2.5 border border-outline-variant bg-surface-high/95 px-3 py-2.5 text-left"
          style={surfaceStyle}
        >
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-btn)] bg-surface-container text-primary">
            <Server size={13} />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[12.5px] font-semibold text-on-surface">
              {t("studio.widget.serverTitle")}
            </span>
            <span className="block truncate text-[10.5px] text-on-surface-subtle">
              {t("studio.widget.notConnected")}
            </span>
          </span>
          <span className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full bg-on-surface-subtle/50" />
        </button>
      );

    case "recommendationCard":
      return (
        <button
          type="button"
          onClick={() => go("/versions")}
          className="pointer-events-auto block w-[228px] select-none border border-outline-variant bg-surface-high/95 p-3 text-left"
          style={surfaceStyle}
        >
          <span className="flex items-center gap-1.5 text-[11px] text-on-surface-subtle">
            <Sparkles size={12} className="text-primary" />
            <span className="font-medium">{t("studio.widget.recommendTitle")}</span>
          </span>
          <span className="mt-2 flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-[6px] bg-primary/12 text-primary">
              <Sparkles size={13} />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-[11.5px] font-medium text-on-surface">
                {t("home.modFallbackSodium")}
              </span>
              <span className="block truncate text-[10px] text-on-surface-subtle">
                {t("home.modFallbackSodiumDesc")}
              </span>
            </span>
          </span>
          <span className="mt-1.5 flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-[6px] bg-surface-container text-on-surface-variant">
              <ListOrdered size={13} />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-[11.5px] font-medium text-on-surface">
                {t("home.modFallbackJei")}
              </span>
              <span className="block truncate text-[10px] text-on-surface-subtle">
                {t("home.modFallbackJeiDesc")}
              </span>
            </span>
          </span>
        </button>
      );

    case "systemCard":
      return (
        <div
          className="pointer-events-auto w-[216px] select-none border border-outline-variant bg-surface-high/95 p-3"
          style={surfaceStyle}
        >
          <div className="flex items-center gap-1.5 text-[11px] text-on-surface-subtle">
            <Cpu size={12} className="text-primary" />
            <span className="font-medium">{t("studio.widget.systemTitle")}</span>
          </div>
          <div className="mt-2 space-y-1 text-[10.5px]">
            <div className="flex justify-between gap-2">
              <span className="text-on-surface-subtle">{t("launch.memory")}</span>
              <span className="truncate text-on-surface">{settings.default_memory} MB</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-on-surface-subtle">{t("studio.widget.javaLabel")}</span>
              <span className="truncate text-on-surface">
                {settings.java_paths[0]?.split(/[\\/]/).pop() || "java"}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-on-surface-subtle">{t("studio.widget.versionLabel")}</span>
              <span className="truncate text-on-surface">
                {activeVersion ? displayVersionOf(activeVersion.id) : "—"}
              </span>
            </div>
          </div>
        </div>
      );

    case "memoryCard":
      return (
        <button
          type="button"
          onClick={() => go("/settings")}
          className="pointer-events-auto flex w-[210px] select-none items-center gap-3 border border-outline-variant bg-surface-high/95 px-3 py-2.5 text-left"
          style={surfaceStyle}
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-btn)] bg-surface-container text-primary">
            <MemoryStick size={14} />
          </span>
          <span className="min-w-0">
            <span className="block text-[10px] text-on-surface-subtle">{t("launch.memory")}</span>
            <span className="block text-[14px] font-semibold tabular-nums text-on-surface">
              {settings.memory_percent}%
            </span>
          </span>
          <span className="ml-auto text-[10px] text-on-surface-subtle">
            {settings.default_memory} MB
          </span>
        </button>
      );

    case "navBar":
      return (
        <div
          className="pointer-events-auto flex select-none items-center gap-1 border border-outline-variant bg-surface-high/95 p-1"
          style={{ ...surfaceStyle, borderRadius: 999 }}
        >
          {settings.ui_theme.nav.items.map((key) => {
            const Icon = NAV_ICONS[key as keyof typeof NAV_ICONS] ?? Home;
            return (
              <button
                key={key}
                type="button"
                onClick={() => go(NAV_PATHS[key] ?? "/")}
                className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11.5px] font-medium text-on-surface-variant transition-colors hover:bg-surface-hover hover:text-on-surface"
              >
                <Icon size={13} />
                {settings.ui_theme.nav.show_labels && t(`nav.${key}`)}
              </button>
            );
          })}
        </div>
      );

    case "pageTitle":
      return (
        <div
          className="pointer-events-auto max-w-[260px] select-none"
          style={{ opacity: widget.opacity }}
        >
          <p className="text-[10px] font-medium uppercase tracking-[0.14em] text-on-surface-subtle">
            {t("studio.widget.pageEyebrow")}
          </p>
          <p className="wallpaper-text mt-1 truncate text-[24px] font-semibold tracking-tight">
            {widget.text.trim() || t("studio.widget.pageTitleDefault")}
          </p>
        </div>
      );

    case "pageTabs":
      return (
        <div
          className="pointer-events-auto flex select-none items-center gap-0.5 border border-outline-variant bg-surface-high/95 p-1"
          style={{ ...surfaceStyle, borderRadius: 9 }}
        >
          {[
            t("studio.widget.tabAll"),
            t("version.installed"),
            t("version.notInstalled"),
          ].map((label, index) => (
            <span
              key={label}
              className={`rounded-[5px] px-2.5 py-1 text-[11px] font-medium ${
                index === 0
                  ? "bg-primary text-white"
                  : "text-on-surface-variant hover:bg-surface-hover"
              }`}
            >
              {label}
            </span>
          ))}
        </div>
      );

    case "searchBar":
      return (
        <div
          className="pointer-events-auto flex h-9 w-[248px] select-none items-center gap-2 border border-outline-variant bg-surface-high/95 px-3"
          style={{ ...surfaceStyle, borderRadius: 999 }}
        >
          <Search size={13} className="shrink-0 text-on-surface-subtle" />
          <span className="truncate text-[11.5px] text-on-surface-subtle">
            {t("studio.widget.searchPlaceholder")}
          </span>
        </div>
      );

    case "accountBadge":
      return (
        <button
          type="button"
          onClick={() => go("/accounts")}
          className="pointer-events-auto flex select-none items-center gap-2 border border-outline-variant bg-surface-high/95 py-1.5 pl-1.5 pr-3 text-left"
          style={{ ...surfaceStyle, borderRadius: 999 }}
        >
          <span className="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-full bg-surface-container text-primary">
            {activeAccount?.avatar_url ? (
              <img
                src={activeAccount.avatar_url}
                alt={activeAccount.username}
                className="h-full w-full object-cover"
              />
            ) : (
              <UserRound size={12} />
            )}
          </span>
          <span className="max-w-[120px] truncate text-[11.5px] font-medium text-on-surface">
            {activeAccount?.username ?? t("studio.widget.noAccount")}
          </span>
        </button>
      );

    case "logPanel":
      return (
        <div
          className="pointer-events-auto w-[280px] select-none border border-outline-variant bg-surface-high/95 p-3"
          style={surfaceStyle}
        >
          <div className="flex items-center gap-1.5 text-[11px] text-on-surface-subtle">
            <Terminal size={12} className="text-primary" />
            <span className="font-medium">{t("studio.widget.logsTitle")}</span>
          </div>
          <div className="mt-2 space-y-1 font-mono text-[9.5px] leading-relaxed text-on-surface-variant">
            {(logs.length > 0
              ? logs.slice(-2).map((entry) => entry.message)
              : [t("studio.widget.logsIdle")]
            ).map((line, index) => (
              <p key={`${index}-${line.slice(0, 8)}`} className="truncate">
                {line}
              </p>
            ))}
          </div>
        </div>
      );

    case "progressCard":
      return (
        <div
          className="pointer-events-auto w-[230px] select-none border border-outline-variant bg-surface-high/95 p-3"
          style={surfaceStyle}
        >
          <div className="flex items-center justify-between text-[11px] text-on-surface-subtle">
            <span className="flex items-center gap-1.5">
              <Gauge size={12} className="text-primary" />
              {t("studio.widget.progressTitle")}
            </span>
            <span className="tabular-nums text-on-surface">{progressPercent}%</span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-container">
            <div
              className="h-full rounded-full bg-primary transition-all"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
          <p className="mt-1.5 truncate text-[10px] text-on-surface-subtle">
            {launchProgress.label || t("studio.widget.progressIdle")}
          </p>
        </div>
      );

    case "versionBadge":
      return (
        <button
          type="button"
          onClick={() => go("/versions")}
          className="pointer-events-auto flex select-none items-center gap-1.5 border border-outline-variant bg-surface-high/95 px-3 py-1.5 text-[11px] text-on-surface"
          style={{ ...surfaceStyle, borderRadius: 999 }}
        >
          <Tag size={11} className="text-primary" />
          <span className="max-w-[160px] truncate">
            {activeVersion ? activeVersion.id : t("studio.widget.noVersion")}
          </span>
        </button>
      );

    default:
      return (
        <button
          type="button"
          onClick={() => go("/versions")}
          className="pointer-events-auto flex w-[200px] select-none items-center gap-2.5 border border-outline-variant bg-surface-high/95 px-3 py-2.5 text-left"
          style={surfaceStyle}
        >
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-btn)] bg-surface-container text-primary">
            <ListOrdered size={13} />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[12.5px] font-semibold text-on-surface">
              {t("studio.widget.versionTitle")}
            </span>
            <span className="block truncate text-[10.5px] text-on-surface-subtle">
              {activeVersion ? activeVersion.id : t("studio.widget.noVersion")}
            </span>
          </span>
        </button>
      );
  }
}
