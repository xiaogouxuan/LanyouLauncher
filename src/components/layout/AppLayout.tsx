import { Outlet, useNavigate } from "react-router-dom";
import { useState, useEffect } from "react";
import { Titlebar } from "./Titlebar";
import { NavBar } from "./BottomNav";
import { ContentArea } from "./ContentArea";
import { CommandPalette } from "./CommandPalette";
import { TaskPanel } from "@/components/task/TaskPanel";
import { CrashDialog } from "@/components/game/CrashDialog";
import { ThemeWidgetLayer } from "@/components/theme/ThemeWidgetLayer";
import { useSettingsStore } from "@/stores/settingsStore";
import { useHiddenBlocks } from "@/lib/uiBlocks";

export function AppLayout() {
  const [taskPanelOpen, setTaskPanelOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const navigate = useNavigate();
  const uiTheme = useSettingsStore((s) => s.settings.ui_theme);
  const navPosition = uiTheme.nav.position;
  const hiddenBlocks = useHiddenBlocks();
  const navVisible = !hiddenBlocks.has("chrome.nav");

  // 全局快捷键：Ctrl+K 打开命令面板；Ctrl+Shift+U 永远能回到设置页（避免用户删掉导航后进不去工坊）
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((open) => !open);
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "u") {
        event.preventDefault();
        navigate("/settings");
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [navigate]);

  return (
    <div className="relative isolate h-full flex flex-col rounded-window overflow-hidden bg-surface ring-1 ring-inset ring-outline-variant">
      {/* 壁纸背景层：位于所有内容之下，避免影响 fixed 弹窗定位 */}
      <div className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
        <div
          className="absolute inset-0 bg-cover bg-center bg-no-repeat transition-all duration-300"
          style={{
            backgroundImage: "var(--background-image)",
            backgroundColor: "var(--background-solid)",
            opacity: "var(--background-opacity)",
            filter: "blur(var(--background-blur))",
          }}
        />
      </div>

      <Titlebar
        onOpenTasks={() => setTaskPanelOpen(true)}
        onOpenSearch={() => setPaletteOpen(true)}
      />
      <div className="flex-1 flex overflow-hidden relative">
        {navPosition === "top" ? (
          <div className="flex-1 flex flex-col overflow-hidden">
            {navVisible && <NavBar theme={uiTheme} />}
            <div className="flex-1 flex overflow-hidden relative">
              <ContentArea>
                <Outlet />
              </ContentArea>
              <TaskPanel open={taskPanelOpen} onClose={() => setTaskPanelOpen(false)} />
            </div>
          </div>
        ) : (
          <>
            {navPosition === "left" && navVisible && <NavBar theme={uiTheme} />}
            <div className="flex-1 flex overflow-hidden relative">
              <ContentArea>
                <Outlet />
              </ContentArea>
              <TaskPanel open={taskPanelOpen} onClose={() => setTaskPanelOpen(false)} />
            </div>
            {navPosition === "right" && navVisible && <NavBar theme={uiTheme} />}
          </>
        )}
      </div>
      {navPosition === "bottom" && navVisible && <NavBar theme={uiTheme} />}

      {/* 工坊摆放的自定义模块 */}
      <ThemeWidgetLayer />

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />

      {/* 游戏崩溃弹窗：挂在布局层，任何页面都能第一时间看到原因 */}
      <CrashDialog />
    </div>
  );
}
