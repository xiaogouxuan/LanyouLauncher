import { useEffect, useMemo, useRef, useState } from "react";
import type { Settings } from "@/types/settings";
import type { UITheme, UIThemeWidget } from "@/types/uiTheme";
import { ThemeWidgetView } from "@/components/theme/ThemeWidgetView";
import { useAccountStore } from "@/stores/accountStore";
import { useVersionStore } from "@/stores/versionStore";
import {
  STUDIO_PREVIEW_CHANNEL,
  STUDIO_PREVIEW_PARAM,
  postStudioMessage,
  writePreviewSnapshot,
  type StudioPreviewMessage,
} from "@/lib/studioPreview";

interface LivePreviewProps {
  settings: Settings;
  theme: UITheme;
  path: string;
  onRouteChange?: (path: string) => void;
  /** 工坊画布上的模块，仅在当前页面可见的由父级筛好再传进来 */
  widgets?: UIThemeWidget[];
  selectedWidgetId?: string | null;
  onSelectWidget?: (id: string | null) => void;
  onMoveWidget?: (id: string, x: number, y: number) => void;
  /** 当前选中的内置组件，用于在画布上描边 */
  selectedBlockId?: string | null;
  /** 画布上点到了某个内置组件 */
  onSelectBlock?: (id: string | null) => void;
  /** 右键内置组件，弹出删除菜单（坐标是父窗口坐标） */
  onContextMenuBlock?: (id: string, x: number, y: number) => void;
  /** 右键画布模块 */
  onContextMenuWidget?: (id: string, x: number, y: number) => void;
  /** 正在从组件库拖拽，用于高亮画布 */
  dropActive?: boolean;
}

/** 模块坐标限制在画布内，避免被拖出可视区域 */
function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(96, Math.max(0, value));
}

/**
 * 工坊画布：直接嵌入启动器本体的 iframe，而不是另画一套界面。
 * 按真实窗口尺寸渲染后等比缩放，所以文字大小、间距、壁纸取色都和实际界面一致。
 */
export function LivePreview({
  settings,
  theme,
  path,
  onRouteChange,
  widgets = [],
  selectedWidgetId = null,
  onSelectWidget,
  onMoveWidget,
  selectedBlockId = null,
  onSelectBlock,
  onContextMenuBlock,
  onContextMenuWidget,
  dropActive = false,
}: LivePreviewProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [frameReady, setFrameReady] = useState(false);
  const [box, setBox] = useState({ width: 0, height: 0 });
  /**
   * 画布永远按固定逻辑尺寸渲染，再等比缩放到编辑区。
   * 编辑器放大时画布跟着放大，和真实窗口尺寸解耦。
   */
  const viewport = { width: 1280, height: 760 };
  const [moving, setMoving] = useState<{
    id: string;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  const accounts = useAccountStore((s) => s.accounts);
  const activeAccount = useAccountStore((s) => s.activeAccount);
  const installedVersions = useVersionStore((s) => s.installedVersions);

  /** 预览使用的设置：主题换成草稿，且不碰用户真实的背景图路径 */
  const previewSettings = useMemo<Settings>(
    () => ({
      ...settings,
      // 模块由画布上的覆盖层绘制，iframe 里不再重复渲染
      ui_theme: { ...theme, layout: { widgets: [] } },
      theme_color: theme.tokens.primary,
      theme_color_auto: false,
      wallpaper: theme.background.image ? "" : theme.background.wallpaper,
      background_image: theme.background.image,
      background_opacity: theme.background.opacity,
      background_blur: theme.background.blur,
    }),
    [settings, theme],
  );

  const previewUrl = useMemo(() => {
    const url = new URL("/", window.location.origin);
    url.searchParams.set(STUDIO_PREVIEW_PARAM, "1");
    return url.toString();
  }, []);

  // 首帧前先把真实数据快照写进 localStorage，iframe 一加载就是真实界面
  useEffect(() => {
    writePreviewSnapshot({
      settings: previewSettings,
      accounts,
      activeAccount,
      installedVersions,
      initialPath: path,
    });
    setReady(true);
    // 只在首次挂载时写入，后续通过 postMessage 实时同步
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 监听预览窗口的消息
  useEffect(() => {
    const handler = (event: MessageEvent) => {
      const message = event.data as StudioPreviewMessage | undefined;
      if (!message || message.channel !== STUDIO_PREVIEW_CHANNEL) return;

      if (message.type === "ready") {
        setFrameReady(true);
        postStudioMessage(iframeRef.current?.contentWindow, {
          channel: STUDIO_PREVIEW_CHANNEL,
          type: "settings",
          settings: previewSettings,
        });
        postStudioMessage(iframeRef.current?.contentWindow, {
          channel: STUDIO_PREVIEW_CHANNEL,
          type: "navigate",
          path,
        });
      } else if (message.type === "route") {
        onRouteChange?.(message.path);
      } else if (message.type === "selectBlock") {
        onSelectBlock?.(message.blockId);
      } else if (message.type === "contextMenuBlock") {
        // iframe 内坐标换算成父窗口坐标，右键菜单才能贴着组件出现
        const rect = canvasRef.current?.getBoundingClientRect();
        if (rect) {
          onContextMenuBlock?.(
            message.blockId,
            rect.left + message.x * scaleRef.current,
            rect.top + message.y * scaleRef.current,
          );
        }
      }
    };

    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
    // previewSettings / path 变化时不要重绑，使用 ref 中的最新值在发送处读取
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 草稿变化时实时推送给预览窗口
  useEffect(() => {
    if (!frameReady) return;
    postStudioMessage(iframeRef.current?.contentWindow, {
      channel: STUDIO_PREVIEW_CHANNEL,
      type: "settings",
      settings: previewSettings,
    });
    writePreviewSnapshot({
      settings: previewSettings,
      accounts,
      activeAccount,
      installedVersions,
      initialPath: path,
    });
  }, [previewSettings, frameReady, accounts, activeAccount, installedVersions, path]);

  // 页面切换
  useEffect(() => {
    if (!frameReady) return;
    postStudioMessage(iframeRef.current?.contentWindow, {
      channel: STUDIO_PREVIEW_CHANNEL,
      type: "navigate",
      path,
    });
  }, [path, frameReady]);

  // 选中的内置组件在预览里描边，方便确认删的是哪一块
  useEffect(() => {
    if (!frameReady) return;
    postStudioMessage(iframeRef.current?.contentWindow, {
      channel: STUDIO_PREVIEW_CHANNEL,
      type: "highlight",
      blockId: selectedBlockId,
    });
  }, [selectedBlockId, frameReady, path]);

  // 按容器大小等比缩放真实窗口
  useEffect(() => {
    const element = boxRef.current;
    if (!element) return;
    const update = () => {
      const rect = element.getBoundingClientRect();
      setBox({ width: rect.width, height: rect.height });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    window.addEventListener("resize", update);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", update);
    };
  }, []);

  const scale =
    box.width > 0 && viewport.width > 0
      ? Math.min(box.width / viewport.width, box.height / viewport.height)
      : 1;
  const scaleRef = useRef(scale);
  scaleRef.current = scale;

  // 拖动模块时把鼠标位移换算成画布百分比，保证不同窗口尺寸下位置一致
  useEffect(() => {
    if (!moving) return;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;

    const handleMove = (event: PointerEvent) => {
      const dx = ((event.clientX - moving.startX) / rect.width) * 100;
      const dy = ((event.clientY - moving.startY) / rect.height) * 100;
      onMoveWidget?.(
        moving.id,
        clampPercent(moving.originX + dx),
        clampPercent(moving.originY + dy),
      );
    };
    const handleUp = () => setMoving(null);

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    return () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
    };
  }, [moving, onMoveWidget]);

  return (
    <div
      ref={boxRef}
      className="relative flex h-full w-full items-center justify-center overflow-hidden"
    >
      {ready && (
        <div
          ref={canvasRef}
          data-studio-canvas
          className={`relative overflow-hidden rounded-card border bg-surface shadow-card transition-all ${
            dropActive
              ? "border-primary ring-2 ring-primary ring-offset-2 ring-offset-surface"
              : "border-outline-variant"
          }`}
          style={{
            width: viewport.width * scale,
            height: viewport.height * scale,
          }}
        >
          <iframe
            ref={iframeRef}
            src={previewUrl}
            title="Lanyou Launcher Preview"
            className="absolute left-0 top-0 border-0"
            style={{
              width: viewport.width,
              height: viewport.height,
              transform: `scale(${scale})`,
              transformOrigin: "top left",
              // 预览里可点选内置组件；点击已被预览层拦截，不会触发真实启动或跳转
              pointerEvents: "auto",
            }}
          />
          {!frameReady && (
            <div className="absolute inset-0 flex items-center justify-center bg-surface-high text-[12px] text-on-surface-variant">
              …
            </div>
          )}

          {/* 模块覆盖层：模块在这里被选中、拖动，和真实界面使用同一套渲染 */}
          <div className="pointer-events-none absolute inset-0">
            {widgets.map((widget) => (
              <div
                key={widget.id}
                className="pointer-events-auto absolute"
                style={{ left: `${widget.x}%`, top: `${widget.y}%` }}
              >
                <div
                  className="relative cursor-move"
                  style={{ transform: `scale(${scale})`, transformOrigin: "top left" }}
                  onPointerDown={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    // 捕获指针，避免拖动时鼠标进入 iframe 导致事件中断
                    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
                    onSelectWidget?.(widget.id);
                    setMoving({
                      id: widget.id,
                      startX: event.clientX,
                      startY: event.clientY,
                      originX: widget.x,
                      originY: widget.y,
                    });
                  }}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    onSelectWidget?.(widget.id);
                    onContextMenuWidget?.(widget.id, event.clientX, event.clientY);
                  }}
                >
                  <ThemeWidgetView widget={widget} designMode />
                  {selectedWidgetId === widget.id && (
                    <span className="pointer-events-none absolute -inset-1 rounded-[6px] ring-1 ring-primary" />
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
