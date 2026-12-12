import { useMemo } from "react";
import { useSettingsStore } from "@/stores/settingsStore";
import type { UITheme } from "@/types/uiTheme";

/** 内置组件所属页面 */
export type UIBlockScope =
  | "all"
  | "home"
  | "versions"
  | "multiplayer"
  | "accounts"
  | "settings";

export interface UIBlockDef {
  /** 写入主题 hidden 的稳定 id */
  id: string;
  scope: UIBlockScope;
  /** 工坊里显示的名称 */
  labelKey: string;
}

/**
 * 启动器里所有可被用户删除的内置组件。
 * 页面用 data-ui-block 标记，工坊据此选中、删除与恢复。
 */
export const UI_BLOCKS: UIBlockDef[] = [
  { id: "chrome.nav", scope: "all", labelKey: "studio.block.nav" },

  { id: "home.version", scope: "home", labelKey: "studio.block.homeVersion" },
  { id: "home.actions", scope: "home", labelKey: "studio.block.homeActions" },
  { id: "home.launch", scope: "home", labelKey: "studio.block.homeLaunch" },
  { id: "home.recommendations", scope: "home", labelKey: "studio.block.homeRecommendations" },
  { id: "home.logs", scope: "home", labelKey: "studio.block.homeLogs" },
  { id: "home.noVersion", scope: "home", labelKey: "studio.block.homeNoVersion" },

  { id: "versions.header", scope: "versions", labelKey: "studio.block.versionsHeader" },
  { id: "versions.installed", scope: "versions", labelKey: "studio.block.versionsInstalled" },
  { id: "versions.available", scope: "versions", labelKey: "studio.block.versionsAvailable" },

  { id: "multiplayer.header", scope: "multiplayer", labelKey: "studio.block.multiplayerHeader" },
  { id: "multiplayer.role", scope: "multiplayer", labelKey: "studio.block.multiplayerRole" },
  { id: "multiplayer.room", scope: "multiplayer", labelKey: "studio.block.multiplayerRoom" },
  { id: "multiplayer.core", scope: "multiplayer", labelKey: "studio.block.multiplayerCore" },
  { id: "multiplayer.hostSettings", scope: "multiplayer", labelKey: "studio.block.multiplayerHostSettings" },
  { id: "multiplayer.logs", scope: "multiplayer", labelKey: "studio.block.multiplayerLogs" },

  { id: "accounts.header", scope: "accounts", labelKey: "studio.block.accountsHeader" },
  { id: "accounts.list", scope: "accounts", labelKey: "studio.block.accountsList" },

  { id: "settings.header", scope: "settings", labelKey: "studio.block.settingsHeader" },
  { id: "settings.tabs", scope: "settings", labelKey: "studio.block.settingsTabs" },
  { id: "settings.content", scope: "settings", labelKey: "studio.block.settingsContent" },
];

export function blockLabelKey(id: string): string {
  return UI_BLOCKS.find((block) => block.id === id)?.labelKey ?? id;
}

/** 某个页面上可删除的组件（包含全局组件） */
export function blocksForScope(scope: UIBlockScope): UIBlockDef[] {
  return UI_BLOCKS.filter((block) => block.scope === "all" || block.scope === scope);
}

export function isBlockHidden(theme: UITheme, id: string): boolean {
  return (theme.hidden ?? []).includes(id);
}

/** 页面里读取当前被隐藏的组件集合，主题变化时自动刷新 */
export function useHiddenBlocks(): Set<string> {
  const hidden = useSettingsStore((s) => s.settings.ui_theme.hidden);
  return useMemo(() => new Set(hidden ?? []), [hidden]);
}
