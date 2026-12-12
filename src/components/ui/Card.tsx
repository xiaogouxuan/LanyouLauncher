import type { ReactNode, CSSProperties } from "react";

interface CardProps {
  children: ReactNode;
  className?: string;
  hover?: boolean;
  elevated?: boolean;
  onClick?: () => void;
  style?: CSSProperties;
}

/**
 * 基础面板容器：白底、细边、轻投影；悬停时轻微上浮并加深边框。
 */
export function Card({ children, className = "", hover = false, onClick, style }: CardProps) {
  // 调用方显式设置了内边距时不再套用密度，避免破坏列表类卡片
  const hasPaddingOverride = /(^|\s)(p-|px-|py-|pl-|pr-|pt-|pb-)/.test(className);
  return (
    <div
      onClick={onClick}
      style={
        hasPaddingOverride
          ? style
          : { padding: "calc(12px * var(--ui-density, 1))", ...style }
      }
      className={`bg-surface-high rounded-card border border-outline-variant transition-colors duration-150
        ${hover ? "cursor-pointer card-lift" : ""}
        ${className}`}
    >
      {children}
    </div>
  );
}
