import type { Account } from "@/types/account";
import type { Settings } from "@/types/settings";
import type { VersionInfo } from "@/types/version";

/** 预览窗口用查询参数识别，避免主窗口误入预览模式 */
export const STUDIO_PREVIEW_PARAM = "studioPreview";
/** 预览快照存在同源 localStorage 里，iframe 首次加载时直接读取 */
export const STUDIO_PREVIEW_STORAGE_KEY = "lanyou.studio.preview";
/** 父子窗口通信频道 */
export const STUDIO_PREVIEW_CHANNEL = "lanyou-studio-preview";

export interface StudioPreviewSnapshot {
  settings: Settings;
  accounts: Account[];
  activeAccount: Account | null;
  installedVersions: VersionInfo[];
  /** 预览窗口打开时停留的页面 */
  initialPath: string;
}

export type StudioPreviewMessage =
  | { channel: typeof STUDIO_PREVIEW_CHANNEL; type: "settings"; settings: Settings }
  | { channel: typeof STUDIO_PREVIEW_CHANNEL; type: "navigate"; path: string }
  | { channel: typeof STUDIO_PREVIEW_CHANNEL; type: "route"; path: string }
  /** 画布里点到了某个内置组件 */
  | { channel: typeof STUDIO_PREVIEW_CHANNEL; type: "selectBlock"; blockId: string }
  /** 右键内置组件，携带 iframe 内坐标 */
  | {
      channel: typeof STUDIO_PREVIEW_CHANNEL;
      type: "contextMenuBlock";
      blockId: string;
      x: number;
      y: number;
    }
  /** 工坊里选中的内置组件，用于在画布上描边 */
  | { channel: typeof STUDIO_PREVIEW_CHANNEL; type: "highlight"; blockId: string | null }
  | { channel: typeof STUDIO_PREVIEW_CHANNEL; type: "ready" };

export function isStudioPreview(): boolean {
  try {
    return new URLSearchParams(window.location.search).get(STUDIO_PREVIEW_PARAM) === "1";
  } catch {
    return false;
  }
}

export function writePreviewSnapshot(snapshot: StudioPreviewSnapshot): void {
  try {
    localStorage.setItem(STUDIO_PREVIEW_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // localStorage 不可用时只是退化成默认界面，不应影响工坊本身
  }
}

export function readPreviewSnapshot(): StudioPreviewSnapshot | null {
  try {
    const raw = localStorage.getItem(STUDIO_PREVIEW_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as StudioPreviewSnapshot;
  } catch {
    return null;
  }
}

export function postStudioMessage(
  target: Window | null | undefined,
  message: StudioPreviewMessage,
): void {
  try {
    target?.postMessage(message, "*");
  } catch {
    // 预览窗口还没准备好时忽略
  }
}
