import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Download, Loader2 } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { useTranslation } from "@/i18n";
import { useSettingsStore } from "@/stores/settingsStore";
import { useToast } from "@/components/ui/Toast";
import { settingsService } from "@/services/settingsService";

const WEBVIEW2_DOWNLOAD_URL = "https://go.microsoft.com/fwlink/p/?LinkId=2124703";

async function openExternal(url: string) {
  try {
    const { open } = await import("@tauri-apps/plugin-shell");
    await open(url);
  } catch {
    window.open(url, "_blank");
  }
}

/**
 * 运行环境自检：首次启动自动补全 Java，WebView2 缺失时给出安装入口。
 * 所有结果都通过语言文件展示，避免把原始英文报错甩给用户。
 */
export function RuntimeGate() {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const hydrated = useSettingsStore((s) => s.hydrated);
  const updateSetting = useSettingsStore((s) => s.updateSetting);

  const started = useRef(false);
  const [open, setOpen] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [javaReady, setJavaReady] = useState(false);
  const [webviewMissing, setWebviewMissing] = useState(false);

  useEffect(() => {
    if (!hydrated || started.current) return;
    started.current = true;

    (async () => {
      const settings = useSettingsStore.getState().settings;
      const persist = () =>
        settingsService.queueSave(useSettingsStore.getState().settings);

      const webview = await settingsService.checkWebview2().catch(() => null);
      if (webview && !webview.installed) {
        setWebviewMissing(true);
        setOpen(true);
      }

      if (settings.first_launch_done) return;

      try {
        const detected = await settingsService.detectJava();
        if (detected.length > 0) {
          updateSetting(
            "java_paths",
            detected.map(([path]) => path),
          );
          updateSetting("first_launch_done", true);
          persist();
          return;
        }

        // 没有 Java：首次启动自动下载官方最新 LTS
        setOpen(true);
        setPreparing(true);
        const path = await settingsService.ensureJavaRuntime();
        updateSetting("java_paths", [path]);
        updateSetting("first_launch_done", true);
        persist();
        setJavaReady(true);
        showToast("success", t("runtime.javaReady"));
      } catch (error) {
        // 下载失败时保持 first_launch_done=false，下次启动继续尝试
        showToast("error", String(error));
      } finally {
        setPreparing(false);
      }
    })();
  }, [hydrated, t, updateSetting, showToast]);

  const handleClose = () => {
    setOpen(false);
  };

  if (!open) return null;

  return (
    <Modal open onClose={handleClose} title={String(t("runtime.title"))}>
      <div className="space-y-3">
        <div className="flex items-start gap-3">
          <span
            className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
              preparing
                ? "bg-primary/10 text-primary"
                : webviewMissing
                  ? "bg-warning/15 text-warning"
                  : "bg-success/15 text-success"
            }`}
          >
            {preparing ? (
              <Loader2 size={16} className="animate-spin" />
            ) : webviewMissing ? (
              <AlertTriangle size={16} />
            ) : (
              <CheckCircle2 size={16} />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-semibold text-on-surface">
              {preparing
                ? String(t("runtime.javaPreparing"))
                : webviewMissing
                  ? String(t("runtime.webviewMissing"))
                  : String(t("runtime.javaReady"))}
            </p>
            <p className="mt-1 text-[11.5px] leading-relaxed text-on-surface-variant">
              {preparing
                ? String(t("runtime.javaPreparingHint"))
                : webviewMissing
                  ? String(t("runtime.webviewHint"))
                  : String(t("runtime.javaReadyHint"))}
            </p>
          </div>
        </div>

        {javaReady && !webviewMissing && !preparing && (
          <div className="flex justify-end">
            <Button size="sm" onClick={handleClose}>
              {t("common.close")}
            </Button>
          </div>
        )}

        {webviewMissing && (
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              size="sm"
              variant="outlined"
              onClick={() => openExternal(WEBVIEW2_DOWNLOAD_URL)}
            >
              <Download size={13} />
              {t("runtime.downloadWebview2")}
            </Button>
            <Button size="sm" onClick={handleClose}>
              {t("runtime.ignore")}
            </Button>
          </div>
        )}
      </div>
    </Modal>
  );
}
