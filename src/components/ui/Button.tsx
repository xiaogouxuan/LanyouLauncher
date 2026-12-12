import { type ButtonHTMLAttributes, type ReactNode } from "react";

/*
 * 兼容旧调用方的变体别名：primary 等价 filled，secondary 等价 tonal，
 * ghost 等价 text。新代码应直接使用标准变体名。
 */
type ButtonVariant =
  | "filled"
  | "primary"
  | "tonal"
  | "secondary"
  | "elevated"
  | "outlined"
  | "text"
  | "quiet"
  | "ghost"
  | "danger";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: "sm" | "md" | "lg";
  loading?: boolean;
  fab?: boolean;
  extendedFab?: boolean;
  children: ReactNode;
}

function normalizeVariant(variant: ButtonVariant): ButtonVariant {
  if (variant === "primary") return "filled";
  if (variant === "secondary") return "tonal";
  if (variant === "ghost") return "text";
  return variant;
}

const baseStyles =
  "inline-flex items-center justify-center gap-1.5 font-medium whitespace-nowrap shrink-0 select-none rounded-btn transition-colors duration-150 disabled:opacity-60 disabled:pointer-events-none active:brightness-95";

const variantStyles: Record<string, string> = {
  // 取消“淡底 + 深色描边”的组合，改用更接近系统原生的实底/纯色样式
  filled:
    "bg-primary text-white hover:brightness-110",
  tonal:
    "bg-primary/10 text-primary hover:bg-primary/16",
  elevated:
    "bg-surface-high text-on-surface hover:bg-surface-hover",
  outlined:
    "bg-transparent text-on-surface border border-outline hover:bg-surface-hover",
  text:
    "bg-surface-container text-on-surface hover:bg-surface-hover",
  quiet:
    "bg-transparent text-on-surface-variant hover:bg-surface-hover hover:text-on-surface",
  danger:
    "bg-danger text-white hover:brightness-110",
};

const sizeStyles: Record<string, string> = {
  sm: "h-7 px-2.5 text-xs",
  md: "h-8 px-3 text-[12.5px]",
  lg: "h-9 px-3.5 text-[13px]",
};

const fabStyles = "w-9 h-9 p-0";
const extendedFabStyles = "h-9 px-3.5 text-[13px]";

export function Button({
  variant = "filled",
  size = "md",
  loading = false,
  fab = false,
  extendedFab = false,
  disabled,
  className = "",
  children,
  style,
  ...props
}: ButtonProps) {
  const normalized = normalizeVariant(variant);

  const classes = [
    baseStyles,
    fab ? fabStyles : extendedFab ? extendedFabStyles : sizeStyles[size],
    variantStyles[normalized],
    className,
  ].join(" ");

  /** 密度由界面主题控制，只影响高度与横向内边距，不缩放文字；
   *  调用方自己指定了尺寸时以调用方为准，避免破坏特殊按钮 */
  const hasHeightOverride = /(^|\s)h-/.test(className);
  const hasPaddingOverride = /(^|\s)(p-|px-|pl-|pr-)/.test(className);
  const densityStyle: React.CSSProperties = fab
    ? {
        ...(hasHeightOverride ? {} : { width: "calc(36px * var(--ui-density, 1))", height: "calc(36px * var(--ui-density, 1))" }),
      }
    : {
        ...(hasHeightOverride
          ? {}
          : {
              height:
                size === "sm"
                  ? "calc(28px * var(--ui-density, 1))"
                  : size === "lg"
                    ? "calc(36px * var(--ui-density, 1))"
                    : "calc(32px * var(--ui-density, 1))",
            }),
        ...(hasPaddingOverride
          ? {}
          : {
              paddingLeft:
                size === "sm"
                  ? "calc(10px * var(--ui-density, 1))"
                  : "calc(12px * var(--ui-density, 1))",
              paddingRight:
                size === "sm"
                  ? "calc(10px * var(--ui-density, 1))"
                  : "calc(12px * var(--ui-density, 1))",
            }),
      };

  return (
    <button
      className={classes}
      disabled={disabled || loading}
      style={{ ...densityStyle, ...style }}
      {...props}
    >
      {loading && (
        <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none">
          <circle
            className="opacity-25"
            cx="12"
            cy="12"
            r="10"
            stroke="currentColor"
            strokeWidth="4"
          />
          <path
            className="opacity-75"
            fill="currentColor"
            d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
          />
        </svg>
      )}
      <span className="inline-flex items-center justify-center gap-1.5">
        {children}
      </span>
    </button>
  );
}
