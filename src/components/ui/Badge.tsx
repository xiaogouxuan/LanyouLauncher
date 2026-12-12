import type { ReactNode } from "react";

type BadgeVariant = "default" | "success" | "warning" | "danger" | "info" | "violet" | "pink" | "amber" | "cyan";

interface BadgeProps {
  variant?: BadgeVariant;
  children: ReactNode;
  className?: string;
}

/**
 * 状态徽章：单一浅色底 + 同色文字，不使用描边，
 * 避免出现“浅底 + 深边框”的模板化观感。
 */
const variantStyles: Record<BadgeVariant, string> = {
  default: "bg-surface-hover text-on-surface-variant",
  success: "bg-success-container text-success",
  warning: "bg-warning-container text-warning",
  danger: "bg-danger-container text-danger",
  info: "bg-primary/12 text-primary",
  violet: "bg-violet-container text-violet",
  pink: "bg-pink-container text-pink",
  amber: "bg-amber-container text-amber",
  cyan: "bg-cyan-container text-cyan",
};

export function Badge({ variant = "default", children, className = "" }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1 h-[18px] px-1.5 text-[11px] leading-none font-medium rounded-[3px] ${variantStyles[variant]} ${className}`}
    >
      {children}
    </span>
  );
}
