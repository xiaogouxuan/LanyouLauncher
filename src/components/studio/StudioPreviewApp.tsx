import { useEffect } from "react";
import { RouterProvider, createMemoryRouter } from "react-router-dom";
import { ErrorBoundary } from "@/components/common/ErrorBoundary";
import { ToastProvider } from "@/components/ui/Toast";
import { ThemeProvider } from "@/App";
import { previewRoutes } from "@/router";
import { useAccountStore } from "@/stores/accountStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useUIStore } from "@/stores/uiStore";
import { useVersionStore } from "@/stores/versionStore";
import {
  STUDIO_PREVIEW_CHANNEL,
  readPreviewSnapshot,
  type StudioPreviewMessage,
} from "@/lib/studioPreview";

/**
 * 工坊预览窗口：加载的就是启动器本体，不是另画的一套界面。
 * 数据来自父窗口写入的快照，主题通过 postMessage 实时同步，
 * 因此预览和真实界面使用同一份组件与布局代码。
 */

const snapshot = readPreviewSnapshot();

// 模块加载时先把快照灌进 store，保证第一帧就是真实数据，不会闪一下默认界面
if (snapshot) {
  useSettingsStore.getState().setSettings(snapshot.settings);
  useUIStore.getState().setLanguage(snapshot.settings.language);
  useUIStore.getState().setTheme(snapshot.settings.theme);
  useAccountStore.getState().setAccounts(snapshot.accounts);
  useAccountStore.getState().setActiveAccount(snapshot.activeAccount);
  useVersionStore.getState().setInstalledVersions(snapshot.installedVersions);
}

const previewRouter = createMemoryRouter(previewRoutes, {
  initialEntries: [snapshot?.initialPath || "/"],
});

export default function StudioPreviewApp() {
  useEffect(() => {
    const parent = window.parent !== window ? window.parent : null;
    let highlighted: HTMLElement | null = null;

    // 工坊里点击真实界面上的内置组件：阻止它执行真实操作，只把组件 id 回报给工坊
    const handleClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      const block = target?.closest<HTMLElement>("[data-ui-block]");
      if (!block) return;
      event.preventDefault();
      event.stopPropagation();
      const blockId = block.dataset.uiBlock;
      if (!blockId) return;
      parent?.postMessage(
        {
          channel: STUDIO_PREVIEW_CHANNEL,
          type: "selectBlock",
          blockId,
        } satisfies StudioPreviewMessage,
        "*",
      );
    };

    // 右键真实组件：不在预览里执行浏览器菜单，改为通知工坊弹出删除菜单
    const handleContextMenu = (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const target = event.target as HTMLElement | null;
      const block = target?.closest<HTMLElement>("[data-ui-block]");
      if (!block) return;
      const blockId = block.dataset.uiBlock;
      if (!blockId) return;
      parent?.postMessage(
        {
          channel: STUDIO_PREVIEW_CHANNEL,
          type: "contextMenuBlock",
          blockId,
          x: event.clientX,
          y: event.clientY,
        } satisfies StudioPreviewMessage,
        "*",
      );
    };

    const handler = (event: MessageEvent) => {
      const message = event.data as StudioPreviewMessage | undefined;
      if (!message || message.channel !== STUDIO_PREVIEW_CHANNEL) return;

      if (message.type === "settings") {
        const settings = message.settings;
        useSettingsStore.getState().setSettings(settings);
        useUIStore.getState().setLanguage(settings.language);
        useUIStore.getState().setTheme(settings.theme);
      } else if (message.type === "navigate") {
        previewRouter.navigate(message.path);
      } else if (message.type === "highlight") {
        highlighted?.classList.remove("studio-block-highlight");
        highlighted = null;
        if (message.blockId) {
          const block = document.querySelector<HTMLElement>(
            `[data-ui-block="${message.blockId}"]`,
          );
          if (block) {
            block.classList.add("studio-block-highlight");
            highlighted = block;
          }
        }
      }
    };

    window.addEventListener("message", handler);
    document.addEventListener("click", handleClick, true);
    document.addEventListener("contextmenu", handleContextMenu, true);

    // 通知工坊：预览已经挂载完成，可以开始接收主题草稿了
    parent?.postMessage(
      { channel: STUDIO_PREVIEW_CHANNEL, type: "ready" } satisfies StudioPreviewMessage,
      "*",
    );

    // 预览内部自己导航时，把当前路径回报给工坊，页面标签才能同步
    const unsubscribe = previewRouter.subscribe(() => {
      parent?.postMessage(
        {
          channel: STUDIO_PREVIEW_CHANNEL,
          type: "route",
          path: previewRouter.state.location.pathname,
        } satisfies StudioPreviewMessage,
        "*",
      );
    });

    return () => {
      window.removeEventListener("message", handler);
      document.removeEventListener("click", handleClick, true);
      document.removeEventListener("contextmenu", handleContextMenu, true);
      unsubscribe();
    };
  }, []);

  return (
    <ErrorBoundary>
      <ThemeProvider>
        <ToastProvider>
          {/* 工坊专用的组件描边：悬停看到边界，选中时高亮 */}
          <style>{`
            [data-ui-block]:hover {
              outline: 1px dashed color-mix(in srgb, var(--accent-color, #2F6BFF) 60%, transparent);
              outline-offset: 2px;
            }
            [data-ui-block].studio-block-highlight {
              outline: 2px solid var(--accent-color, #2F6BFF) !important;
              outline-offset: 2px;
            }
          `}</style>
          <RouterProvider router={previewRouter} />
        </ToastProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
