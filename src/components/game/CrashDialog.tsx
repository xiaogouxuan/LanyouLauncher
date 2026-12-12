import { useState } from "react";
import { AlertTriangle, ChevronDown, ChevronUp, Copy, Check, FolderOpen, FileText } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { useTranslation } from "@/i18n";
import { useLaunchStore } from "@/stores/launchStore";
import { analyzeCrash } from "@/utils/crashAnalyzer";
import { settingsService } from "@/services/settingsService";

/**
 * 游戏崩溃弹窗。
 *
 * 参考 HMCL 的崩溃分析思路：把日志里能识别的原因翻译成
 * “中文标题 + 原因说明 + 可执行建议”，并支持打开崩溃报告目录、复制日志，
 * 让不懂英文的小白也能按步骤自己处理。
 */
export function CrashDialog() {
  const { t } = useTranslation();
  const crash = useLaunchStore((s) => s.crash);
  const clearCrash = useLaunchStore((s) => s.clearCrash);
  const [showDetails, setShowDetails] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!crash) return null;

  const analysis = analyzeCrash(
    [crash.summary, crash.details, crash.log_tail.join("\n")].join("\n"),
  ) ?? { categories: ["generic" as const], keywords: [] };

  const fullLog = () => {
    const parts: string[] = [];
    parts.push(t("crash.export.version", { version: crash.version_id || "-" }));
    if (crash.exit_code !== null) {
      parts.push(t("crash.export.exitCode", { code: String(crash.exit_code) }));
    }
    if (crash.summary) {
      parts.push(t("crash.export.reason", { reason: crash.summary }));
    }
    if (crash.report_path) {
      parts.push(t("crash.export.reportPath", { path: crash.report_path }));
    }
    if (crash.details) {
      parts.push("", "===== " + t("crash.detailsTitle") + " =====", crash.details);
    }
    if (crash.log_tail.length > 0) {
      parts.push("", "===== " + t("crash.logTitle") + " =====", crash.log_tail.join("\n"));
    }
    return parts.join("\n");
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(fullLog());
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // 剪贴板不可用时保持静默，用户仍可手动选中文本
    }
  };

  const handleOpenGameDir = () => {
    settingsService.openGameDir(crash.game_dir || undefined).catch(() => {});
  };

  const handleOpenReportDir = () => {
    if (!crash.report_path) return;
    const separator = crash.report_path.includes("\\") ? "\\" : "/";
    const dir = crash.report_path.slice(0, crash.report_path.lastIndexOf(separator));
    settingsService.openPath(dir || crash.game_dir).catch(() => {});
  };

  const handleClose = () => {
    setShowDetails(false);
    setCopied(false);
    clearCrash();
  };

  const hasDetails = Boolean(crash.details) || crash.log_tail.length > 0;

  const adviceFor = (category: string): string[] => {
    const value = t(`crash.${category}.advice`, {
      returnObjects: true,
    } as { returnObjects: true });
    return Array.isArray(value) ? (value as string[]) : [String(value)];
  };

  return (
    <Modal open onClose={handleClose} title={String(t("crash.dialogTitle"))}>
      <div className="space-y-2.5">
        {analysis.categories.map((category, index) => (
          <div
            key={category}
            className="rounded-[8px] border border-outline-variant bg-surface-container/60 px-3 py-2.5"
          >
            <div className="flex items-start gap-2.5">
              <span
                className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
                  index === 0
                    ? "bg-danger-container text-danger"
                    : "bg-warning/15 text-warning"
                }`}
              >
                <AlertTriangle size={13} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold text-on-surface">
                  {String(t(`crash.${category}.title`))}
                </p>
                <p className="mt-1 text-[11.5px] leading-relaxed text-on-surface-variant">
                  {String(t(`crash.${category}.cause`))}
                </p>
                <ol className="mt-1.5 space-y-1">
                  {adviceFor(category).map((advice, adviceIndex) => (
                    <li
                      key={adviceIndex}
                      className="flex gap-1.5 text-[11px] leading-relaxed text-on-surface-variant"
                    >
                      <span className="mt-[1px] flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[9px] font-semibold text-primary">
                        {adviceIndex + 1}
                      </span>
                      <span>{advice}</span>
                    </li>
                  ))}
                </ol>
              </div>
            </div>
          </div>
        ))}

        {analysis.keywords.length > 0 && (
          <p className="px-1 text-[10.5px] text-on-surface-subtle">
            {t("crash.relatedComponents", { list: analysis.keywords.join("、") })}
          </p>
        )}

        <div className="rounded-[8px] border border-outline-variant bg-surface-container/60 px-3 py-2.5 space-y-1">
          <div className="flex items-center justify-between gap-3 text-[10.5px] text-on-surface-subtle">
            <span className="truncate">
              {t("crash.export.version", { version: crash.version_id || "-" })}
            </span>
            {crash.exit_code !== null && (
              <span className="shrink-0 tabular-nums">
                {t("crash.exitCodeShort", { code: String(crash.exit_code) })}
              </span>
            )}
          </div>
          <p className="text-[10px] text-on-surface-subtle">{t("crash.rawReason")}</p>
          <p className="break-words font-mono text-[11.5px] leading-relaxed text-on-surface">
            {crash.summary || String(t("crash.unknownReason"))}
          </p>
          {crash.report_path && (
            <p className="truncate text-[10.5px] text-on-surface-subtle" title={crash.report_path}>
              {t("crash.reportPath", { path: crash.report_path })}
            </p>
          )}
        </div>

        {hasDetails && (
          <div>
            <button
              type="button"
              onClick={() => setShowDetails((value) => !value)}
              className="flex items-center gap-1 rounded-btn px-1 py-1 text-[11px] text-on-surface-variant hover:text-on-surface transition-colors"
            >
              {showDetails ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
              {showDetails ? t("crash.hideDetails") : t("crash.showDetails")}
            </button>
            {showDetails && (
              <pre className="mt-1 max-h-[220px] overflow-auto rounded-[6px] bg-surface-low px-2.5 py-2 text-[10.5px] leading-[1.5] text-on-surface-variant whitespace-pre-wrap break-all">
                {crash.details || crash.log_tail.join("\n")}
              </pre>
            )}
          </div>
        )}

        <p className="text-[10.5px] leading-relaxed text-on-surface-subtle">
          {t("crash.footerHint")}
        </p>

        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button variant="text" size="sm" onClick={handleOpenGameDir}>
            <FolderOpen size={13} />
            {t("crash.openGameDir")}
          </Button>
          {crash.report_path && (
            <Button variant="text" size="sm" onClick={handleOpenReportDir}>
              <FileText size={13} />
              {t("crash.openReportDir")}
            </Button>
          )}
          <Button variant="text" size="sm" onClick={handleCopy}>
            {copied ? <Check size={13} className="text-success" /> : <Copy size={13} />}
            {copied ? t("crash.copied") : t("crash.copyLog")}
          </Button>
          <Button size="sm" onClick={handleClose}>
            {t("common.close")}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
