import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { House, Download, Network, UserRound, Settings2 } from "lucide-react";
import { useTranslation } from "@/i18n";
import { useAccountStore } from "@/stores/accountStore";
import { SkinAvatar } from "@/components/account/SkinAvatar";
import type { UITheme } from "@/types/uiTheme";

interface NavBarProps {
  theme: UITheme;
}

/**
 * 全局导航：支持底部 / 顶部 / 左侧 / 右侧四种位置。
 * 底部沿用原来的“压在壁纸上”的透明样式，其余三向使用可读性更稳的浅色底板。
 */
export function NavBar({ theme }: NavBarProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { activeAccount } = useAccountStore();

  const position = theme.nav.position;
  const vertical = position === "left" || position === "right";
  const overWallpaper = position === "bottom";
  const navStyle = theme.nav.style;
  const showLabels = theme.nav.show_labels;
  const showAccount = theme.nav.show_account;

  const allItems: Record<
    string,
    { to: string; label: string; icon: React.ReactNode; isActive: (path: string) => boolean }
  > = {
    home: {
      to: "/",
      label: t("nav.home"),
      icon: <House size={14} />,
      isActive: (path) => path === "/",
    },
    download: {
      to: "/versions",
      label: t("nav.download"),
      icon: <Download size={14} />,
      isActive: (path) => path.startsWith("/versions") || path.startsWith("/mods"),
    },
    multiplayer: {
      to: "/multiplayer",
      label: t("nav.multiplayer"),
      icon: <Network size={14} />,
      isActive: (path) => path.startsWith("/multiplayer"),
    },
    accounts: {
      to: "/accounts",
      label: t("nav.accounts"),
      icon: <UserRound size={14} />,
      isActive: (path) => path.startsWith("/accounts"),
    },
    settings: {
      to: "/settings",
      label: t("nav.settings"),
      icon: <Settings2 size={14} />,
      isActive: (path) => path.startsWith("/settings"),
    },
  };

  const items = theme.nav.items
    .map((key) => allItems[key])
    .filter((item): item is NonNullable<typeof item> => Boolean(item));

  const accountType = activeAccount
    ? activeAccount.account_type === "Microsoft"
      ? t("account.microsoft")
      : activeAccount.account_type === "ThirdParty"
        ? t("account.thirdParty")
        : t("account.offline")
    : t("account.addAccountToStart");

  const itemClass = (active: boolean) => {
    const base = `flex items-center gap-1.5 font-medium whitespace-nowrap transition-colors duration-150 select-none
      ${vertical ? "w-full px-3 rounded-btn text-[12.5px]" : "h-[30px] px-3 rounded-[4px] text-[12.5px]"}`;
    const shape =
      navStyle === "underline"
        ? vertical
          ? "border-l-2"
          : "border-b-2"
        : "";
    const borderBase = navStyle === "underline" ? "border-transparent" : "";

    let tone = "";
    if (active) {
      if (navStyle === "underline") {
        tone = "text-primary border-primary";
      } else if (overWallpaper && navStyle === "text") {
        tone = "nav-tab-active";
      } else {
        tone = "bg-primary text-white";
      }
    } else if (overWallpaper && navStyle === "text") {
      tone = "nav-tab";
    } else if (navStyle === "pill") {
      tone = "bg-surface/70 text-on-surface-variant hover:bg-surface-hover hover:text-on-surface";
    } else {
      tone = "text-on-surface-variant hover:bg-surface-hover hover:text-on-surface";
    }

    return `${base} ${shape} ${borderBase} ${tone}`;
  };

  const accountBlock = showAccount ? (
    <button
      type="button"
      onClick={() => navigate("/accounts")}
      className={`nav-account flex items-center gap-2 rounded-[6px] shrink-0
        ${vertical ? "w-full p-2 mt-auto bg-surface/60 hover:bg-surface-hover" : "h-[38px] pl-1 pr-2.5"}`}
    >
      <SkinAvatar account={activeAccount} size={vertical ? 26 : 24} rounded="none" />
      <div className={`text-left leading-tight min-w-0 ${vertical ? "flex-1" : ""}`}>
        <p
          className={`text-[12px] font-medium truncate ${overWallpaper ? "nav-tab" : "text-on-surface"} ${vertical ? "max-w-full" : "max-w-[130px]"}`}
        >
          {activeAccount?.username ?? t("home.noAccount")}
        </p>
        <p
          className={`text-[10px] opacity-80 truncate ${overWallpaper ? "nav-tab" : "text-on-surface-variant"} ${vertical ? "max-w-full" : "max-w-[130px]"}`}
        >
          {accountType}
        </p>
      </div>
    </button>
  ) : null;

  const navInner = (
    <>
      {items.map((item) => {
        const active = item.isActive(pathname);
        return (
          <NavLink
            key={item.to}
            to={item.to}
            title={item.label}
            className={itemClass(active)}
            style={
              vertical
                ? { height: "calc(36px * var(--ui-density, 1))" }
                : { height: "calc(30px * var(--ui-density, 1))", paddingLeft: "calc(12px * var(--ui-density, 1))", paddingRight: "calc(12px * var(--ui-density, 1))" }
            }
          >
            {showLabels ? (
              <span>{item.label}</span>
            ) : (
              <>
                {item.icon}
                <span className="sr-only">{item.label}</span>
              </>
            )}
          </NavLink>
        );
      })}
    </>
  );

  if (vertical) {
    return (
      <nav
        data-ui-block="chrome.nav"
        className="relative z-[1] shrink-0 flex flex-col gap-1 select-none
          py-3 px-2 bg-surface-high/70 backdrop-blur-md"
        style={{
          width: "calc(152px * var(--ui-density, 1))",
          paddingTop: "calc(12px * var(--ui-density, 1))",
          paddingBottom: "calc(12px * var(--ui-density, 1))",
        }}
      >
        <div className="flex flex-col gap-1 min-h-0 overflow-y-auto">{navInner}</div>
        {accountBlock}
      </nav>
    );
  }

  if (position === "top") {
    return (
      <nav
        data-ui-block="chrome.nav"
        className="relative z-[1] shrink-0 flex items-center justify-between gap-3 select-none
          px-4 bg-surface-high/70 backdrop-blur-md"
        style={{ height: "calc(48px * var(--ui-density, 1))" }}
      >
        <div className="flex items-center gap-1 min-w-0 overflow-x-auto">{navInner}</div>
        {accountBlock}
      </nav>
    );
  }

  return (
    <nav
      data-ui-block="chrome.nav"
      className="relative z-[1] shrink-0 flex items-center justify-between gap-3 select-none pl-4 pr-3"
      style={{ height: "calc(56px * var(--ui-density, 1))" }}
    >
      <div className="flex items-center gap-1 min-w-0 overflow-x-auto">{navInner}</div>
      {accountBlock}
    </nav>
  );
}
