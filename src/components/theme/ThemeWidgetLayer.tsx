import { useLocation } from "react-router-dom";
import { useSettingsStore } from "@/stores/settingsStore";
import { ThemeWidgetView } from "@/components/theme/ThemeWidgetView";
import type { UIThemeWidgetScope } from "@/types/uiTheme";

/** 把路由映射成主题模块的生效范围 */
function scopeForPath(pathname: string): UIThemeWidgetScope | null {
  if (pathname === "/") return "home";
  if (pathname.startsWith("/versions")) return "versions";
  if (pathname.startsWith("/multiplayer")) return "multiplayer";
  if (pathname.startsWith("/accounts")) return "accounts";
  if (pathname.startsWith("/settings")) return "settings";
  return null;
}

/**
 * 用户在界面工坊里摆放的模块，真实地悬浮在启动器界面上，
 * 每一页只显示通用模块和该页专属模块。
 */
export function ThemeWidgetLayer() {
  const { pathname } = useLocation();
  const widgets = useSettingsStore((s) => s.settings.ui_theme.layout.widgets);
  const currentScope = scopeForPath(pathname);

  const visible = widgets.filter(
    (widget) => widget.scope === "all" || widget.scope === currentScope,
  );
  if (visible.length === 0) return null;

  return (
    <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden">
      {visible.map((widget) => (
        <div
          key={widget.id}
          className="absolute"
          style={{ left: `${widget.x}%`, top: `${widget.y}%` }}
        >
          <ThemeWidgetView widget={widget} />
        </div>
      ))}
    </div>
  );
}
