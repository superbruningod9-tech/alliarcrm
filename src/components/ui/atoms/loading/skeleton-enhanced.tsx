/**
 * ETAPA 17: Skeleton Animado Aprimorado - Stage 17
 * 
 * Skeletons animados with variados shapes e sizes para melhor UX
 * durante loading de IA, substituindo telas brancas.
 */

import { Shimmer } from "framer-motion";
import { cn } from "@/lib/utils";

/**
 * Variants for skeleton animation
 */
const skeletonVariants = {
  fadeIn: {
    from: { opacity: 0, scaleX: 0, scaleY: 0 },
    to: { opacity: 1, scaleX: 1, scaleY: 1 },
  },
  shimmer: {
    from: { backgroundPosition: "200% 50%" },
    to: { backgroundPosition: "-200% 50%" },
  },
};

/**
 * Skeletom de Card - usado em grids de cards durante loading
 */
export const CardSkeleton: React.FC<{
  className?: string;
  rows?: number;
  cols?: number;
}> = ({ className, rows = 3, cols = 2 }) => {
  const cardWidth = `calc(100% / ${cols} - 1rem)`;
  const height = rows > 3 ? "120px" : rows > 1 ? "60px" : "30px";

  return (
    <div className={cn("space-y-2", className)} style={{ gridTemplateRows: `repeat(${rows}, ${height})` }}>
      {Array.from({ length: cols }).map((_, i) => (
        <div
          key={i}
          className={cn(
            "alliar-card-hover glass-card relative overflow-hidden border border-border-glass",
            "animate-in",
            "flex h-full flex-col items-start rounded-lg border"
          )}
          style={{ width: cardWidth }}
        >
          <div className="p-4 space-y-1.5">
            <div className="h-6 w-3/4 rounded animate-bounce" />
            <div className="h-4 w-full rounded-glow" />
            <div className="h-4 w-1/2 rounded-glow" />
          </div>
        </div>
      ))}
    </div>
  );
};

/**
 * Skeletom de Linha de Tabela - usado em tables durante loading
 */
export const TableRowSkeleton: React.FC<{
  className?: string;
  cells?: number;
}> = ({ className, cells = 5 }) => {
  return (
    <div className={cn("border-b last:mb-0 last:border-0", className)} style={{
      borderBottom: "1px solid var(--color-border)",
    }}>
      {Array.from({ length: cells }).map((_, i) => (
        <div
          key={i}
          className={cn(
            "p-3 flex items-center gap-3 rounded-glow last:mb-0 last:bg-transparent",
            "h-10",
            "animate-bounce"
          )}
          style={{ width: `calc(100% / ${cells})` }}
        >
          <div className="h-6 w-24 rounded" />
          <div className="h-6 w-16 rounded" />
          <div className="h-6 w-20 rounded" />
          <div className="h-6 w-32 rounded" />
          <div className="h-6 w-40 rounded" />
        </div>
      ))}
    </div>
  );
};

/**
 * Skeletom de Avatar - usado em lists, chats, profiles
 */
export const AvatarSkeleton: React.FC = () => (
  <div className="h-10 w-10 rounded-full animate-bounce glass-card" />
);

/**
 * Skeletom de Texto - usado em paragraphs, headings
 */
export const TextSkeleton: React.FC<{
  className?: string;
  lines?: number;
  size?: "sm" | "md" | "lg";
}> = ({ className, lines = 3, size = "md" }) => {
  const fontSizes = {
    sm: "0.875rem",
    md: "1rem",
    lg: "1.25rem",
  };

  const lineHeight = {
    sm: "1.25rem",
    md: "1.5rem",
    lg: "1.75rem",
  };

  return (
    <div className={cn("space-y-1.5", className)} style={{
      fontSize: fontSizes[size],
      lineHeight: lineHeight[size],
    }}>
      {Array.from({ length: lines }).map((_, i) => (
        <div key={i} className="h-[1.2em] rounded-glow animate-bounce" />
      ))}
    </div>
  );
};

/**
 * Skeletom de Progress Bar - para loading de percentages
 */
export const ProgressSkeleton: React.FC = () => (
  <div className="h-2 rounded-full animate-pulse glass-card" style={{ height: "2px", background: "var(--color-muted)" }} />
);

/**
 * Container de Skeletons Grid - para layouts complexos
 */
export const SkeletonGrid: React.FC<{
  columns?: number;
  className?: string;
  gap?: string;
}> = ({ columns = 2, className, gap = "4px" }) => {
  return (
    <div
      className={cn(
        "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-${gap} animate-in",
        className
      )}
    >
      {Array.from({ length: 8 }).map((_, i) => (
        <div key={i} className="rounded-glass animate-bounce/75" style={{ animationDelay: `${i * 0.1}s` }} />
      ))}
    </div>
  );
};

/**
 * Reduced motion variant - para accessibility
 */
const reducedMotionVariants = {
  fadeIn: {
    from: { opacity: 0 },
    to: { opacity: 1 },
    transition: { duration: 0.2 },
  },
  static: {
    opacity: 1,
    transition: { duration: 0 },
  },
};

/**
 * Componente principal de Loading State - usado em páginas enquanto IA processa
 */
export const LoadingState: React.FC<{
  type?: "card-grid" | "table" | "text" | "avatar" | "progress" | "custom";
  title?: string;
  subtitle?: string;
  className?: string;
  reducedMotion?: boolean;
}> = ({ type = "card-grid", title, subtitle, className, reducedMotion = false }) => {
  const motionClass = reducedMotion ? "transition-none" : "";

  switch (type) {
    case "table":
      return (
        <div className={cn("p-6", motionClass, className)}>
          <TableRowSkeleton rows={3} cells={5} />
          <TableRowSkeleton rows={2} cells={5} />
          <TableRowSkeleton rows={2} cells={5} />
        </div>
      );

    case "text":
      return (
        <div className={cn("p-8 text-center", motionClass, className)}>
          <h3 className="text-xl font-medium text-muted-foreground animate-in">
            {title || "Carregando..."}
          </h3>
          <TextSkeleton lines={3} size="sm" />
          <TextSkeleton lines={2} size="sm" />
        </div>
      );

    case "avatar":
      return (
        <div className={cn("p-8 text-center", motionClass, className)}>
          <AvatarSkeleton width={64} height={64} />
          <h3 className="text-xl font-medium text-muted-foreground mt-4 animate-in">
            {title || "Carregando dados..."}
          </h3>
        </div>
      );

    case "progress":
      return (
        <div className={cn("p-8 text-center", motionClass, className)}>
          <p className="text-muted-foreground mb-4">{title || "Processando..."}</p>
          <ProgressSkeleton />
          <p className="text-xs text-muted-foreground mt-4">{subtitle || "Isso pode levar alguns instantes"}</p>
        </div>
      );

    case "custom":
      return (
        <div className={cn("p-8 text-center", motionClass, className)}>
          {title && <h3 className="text-xl font-medium text-muted-foreground mb-4 animate-in">{title}</h3>}
          {subtitle && <p className="text-muted-foreground mb-6">{subtitle}</p>}
          <SkeletonGrid columns={2} reducedMotion={reducedMotion} />
        </div>
      );

    case "card-grid":
    default:
      return (
        <div className={cn("p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4", motionClass, className)}>
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className={cn(
                "alliar-card-hover glass-card h-48 rounded-lg border border-border-glass animate-in",
                "flex items-center justify-center"
              )}
              style={{ animationDelay: `${i * 0.05}s` }}
            >
              <SkeletonGrid columns={1} reducedMotion={reducedMotion} />
            </div>
          ))}
        </div>
      );
  }
};

/**
 * Tiping Indicator para Chat - Stage 17 + Stage 9 integration
 */
export const ChatTypingIndicator: React.FC<{
  active?: boolean;
  className?: string;
}> = ({ active = true, className }) => {
  if (!active) return null;

  return (
    <div className={cn(
      "flex items-start gap-2 .6s",
      className
    )}>
      <div className="flex-1 rounded-md h-8 bg-secondary/10 px-3 py-1.5 text-xs text-secondary animate-bounce" />
      <div className="flex-1 rounded-md h-8 bg-secondary/10 px-3 py-1.5 text-xs text-secondary animate-bounce" style={{ animationDelay: "0.1s" }} />
      <div className="flex-1 rounded-md h-8 bg-secondary/10 px-3 py-1.5 text-xs text-secondary animate-bounce" style={{ animationDelay: "0.2s" }} />
    </div>
  );
};

/**
 * Indicador de Loading IA - Stage 17 integration
 * Mostra quando a IA está "pensando"
 */
export const AIIndicator: React.FC<{
  isLoading: boolean;
  message?: string;
  className?: string;
  reducedMotion?: boolean;
}> = ({ isLoading, message, className, reducedMotion = false }) => {
  if (!isLoading) return null;

  const motionClass = reducedMotion ? "transition-none" : "transition-all";

  return (
    <div className={cn(
      "flex items-center gap-3 pt-2",
      motionClass,
      className
    )}>
      <div className="h-8 w-8 rounded-full bg-primary/20 flex items-center justify-center">
        <svg className="h-4 w-4 text-primary" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M13 10V3L4 14h7m6 4l-7 7l-7-7m0 0l-7 7l7 7m0 0L21 21l-5-5m0 0l-5 5m5-5v7.586a3 3 0 01-1.659 2.357L12 21l7.24-3.622a3 3 0 01-1.659-2.357H5.586z"
          />
        </svg>
      </div>
      <span className="text-sm font-medium text-foreground">{message || "IA pensando..."}</span>
    </div>
  );
};

/**
 * Export all skeleton components for barrel
 */
export type {
  CardSkeletonProps,
  TableRowSkeletonProps,
  AvatarSkeletonProps,
  TextSkeletonProps,
  ProgressSkeletonProps,
  SkeletonGridProps,
  LoadingStateProps,
  ChatTypingIndicatorProps,
  AIIndicatorProps,
} from "./skeleton-enhanced";