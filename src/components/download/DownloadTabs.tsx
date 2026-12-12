import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "@/i18n";

/** 下载页分类切换：游戏版本 / Mod 共用一个入口 */
export function DownloadTabs() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const isMods = pathname.startsWith("/mods");

  const itemClass = (active: boolean) =>
    `segmented-item ${active ? "segmented-item-active" : "segmented-item-idle"}`;

  return (
    <div className="segmented shrink-0">
      <button type="button" className={itemClass(!isMods)} onClick={() => navigate("/versions")}>
        {t("download.gameVersions")}
      </button>
      <button type="button" className={itemClass(isMods)} onClick={() => navigate("/mods")}>
        {t("download.mods")}
      </button>
    </div>
  );
}
