/**
 * ETAPA 18: Search Debounce Indicator - Stage 18
 * 
 * Indicador animado que aparece enquanto a busca está debouncing
 * (aguardando o usuário parar de digitar). Mostra que o sistema está
 * processando a busca, evitando que o usuário ache que nada está acontecendo.
 */

import { cn } from "@/lib/utils";

/**
 * Search Debounce Indicator - aparece/desaparece baseado no estado de loading
 * Usado em inputs de busca do CRM (leads, empresas, pipelines)
 */
export const SearchDebounceIndicator: React.FC<{
  isSearching: boolean;
  className?: string;
  delay?: number;
}> = ({ isSearching, className, delay = 500 }) => {
  // Animação de ondulação/olas enquanto busca debounce
  const pulseVariants = {
    hidden: { opacity: 0, y: -10 },
    visible: { 
      opacity: 1, 
      y: 0,
      transition: { 
        duration: 1.2,
        repeat: Infinity,
        repeatType: "mirror" 
      } 
    },
  };

  if (!isSearching) return null;

  return (
    <div className={cn("mt-2 flex items-center gap-2", className)} style={{ animationDelay: `${delay}ms` }}>
      <svg className="h-4 w-4 text-muted-foreground animate-bounce" viewBox="0 0 24 24">
        <circle 
          cx="12" 
          cy="12" 
          r="10" 
          stroke="currentColor" 
          strokeWidth="1" 
          fill="none" 
          style="transform: rotate(-90deg); transform-origin: 12px 12px;"
        />
        <path 
          fill="currentColor" 
          d="M12 2a1 1 0 011 1v2a1 1 0 01-2 0V3a1 1 0 011-1zm0 3.66a1 1 0 100 1.73l5 2.5a1 1 0 001.73-1l-5-2.5a1 1 0 00-1.73 1z" 
        />
      </svg>
      <span className="text-xs text-muted-foreground">Buscando...</span>
    </div>
  );
};

/**
 * Result List com animação staggered - entradas cascata
 * Usado em lists de leads, empresas, contacts após busca
 */
export const AnimatedResultList: React.FC<{
  items: any[];
  onItemSelect?: (item: any) => void;
  emptyState?: React.ReactNode;
  className?: string;
  reversed?: boolean;
}> = ({ items, onItemSelect, emptyState, className, reversed = false }) => {
  if (items.length === 0) {
    return emptyState || (
      <div className="p-8 text-center">
        <SearchDebounceIndicator isSearching={false} />
        <h3 className="text-lg font-medium text-muted-foreground mt-4">
          Nenhum resultado encontrado
        </h3>
        <p className="text-sm text-muted-foreground mt-2">
          Tente termos diferentes ou limpe os filtros
        </p>
      </div>
    );
  }

  return (
    <div className={cn("divide-y divide-divide-glass", className)} style={{ 
      // animationStagger baseado no número de items
      animationDelay: `${reversed ? items.length : 0}s` 
    }}>
      {items.map((item, index) => (
        <div
          key={item.id || item.name || index}
          className={cn(
            "p-3 hover:bg-glass-hover transition-colors rounded-glass alliar-card-hover cursor-pointer",
            "group"
          )}
          style={{
            animation: `alliar-fade-up 0.3s cubic-bezier(0.22, 1, 0.36, 1) both ${
              index * 0.05
            }`,
            transitionProperty: "all",
            transitionTimingFunction: "cubic-bezier(0.4, 0, 0.2, 1)",
          }}
          onClick={() => onItemSelect && onItemSelect(item)}
        >
          <div className="flex items-start gap-3">
            {/* Ícone/avatar do item */}
            <div className="flex-shrink-0 h-8 w-8 rounded-glass flex items-center justify-center flex-none">
              {item.icon ? (
                <svg 
                  className="h-4 w-4" 
                  fill="none" 
                  stroke="currentColor" 
                  viewBox="0 0 24 24"
                >
                  <path 
                    strokeLinecap="round" 
                    strokeLinejoin="round" 
                    strokeWidth={2} 
                    d={item.icon} 
                  />
                </svg>
              ) : (
                <span className="text-xs font-medium bg-primary/10 text-primary rounded">
                  {((item.name || "L") + "").charAt(0)}
                </span>
              )}
            </div>
            
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-foreground line-clamp-2">
                {item.name || item.title || "Sem título"}
              </p>
              <p className="text-xs text-muted-foreground line-clamp-1">
                {item.subtitle || item.email || item.phone || "Informações adicionais"}
              </p>
            </div>
          </div>
          
          {/* Setinha de indicador group */}
          <svg 
            className="h-4 w-4 group-hover:text-primary transition-colors ml-3 opacity-0 group-hover:opacity-100" 
            fill="none" 
            stroke="currentColor" 
            viewBox="0 0 24 24" 
          >
            <path 
              strokeLinecap="round" 
              strokeLinejoin="round" 
              strokeWidth={2} 
              d="M5 13l4 4L19 7" 
            />
          </svg>
        </div>
      ))}
    </div>
  );
};

/**
 * Filtro Ativo com animação de close - usado em chips de filtro
 */
export const ActiveFilter: React.FC<{
  label: string;
  onRemove: () => void;
  active: boolean;
  className?: string;
}> = ({ label, onRemove, active, className }) => {
  const scaleVariant = {
    open: { scale: 1 },
    closed: { 
      scale: 0,
      opacity: 0,
      transition: { duration: 0.2 } 
    },
  };

  return (
    <div 
      className={cn(
        "inline-flex items-center rounded-full border border-border-glass bg-surface-glass px-3 py-1.5 text-xs font-medium text-foreground transition-all",
        className
      )}
    >
      <span className="truncate line-clamp-1">{label}</span>
      <button
        onClick={onRemove}
        className={cn(
          "ml-2 p-1 rounded-full hover:bg-primary/20 focus:outline-none focus:ring-2 focus:ring-primary/30 transition-colors",
          "hover:scale-110"
        )}
        aria-label="Remover filtro"
      >
        <svg 
          className="h-4 w-4" 
          fill="none" 
          stroke="currentColor" 
          viewBox="0 0 24 24"
        >
          <path 
            strokeLinecap="round" 
            strokeLinejoin="round" 
            strokeWidth={2} 
            d="M6 18L18 6M6 6l12 12" 
          />
        </button>
      </button>
    </div>
  );
};

/**
 * Search Chip - input de busca com animação integrada
 */
export const SearchChip: React.FC<{
  value: string;
  onChange: (value: string) => void;
  onRemove?: () => void;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
}> = ({ value, onChange, onRemove, disabled = false, placeholder = "Buscar...", className }) => {
  const [focused, setFocused] = React.useState(false);

  return (
    <div 
      className={cn(
        "relative w-full rounded-lg border border-border-glass bg-surface-glass px-4 py-2.5 transition-all duration-200",
        focused ? "ring-2 ring-primary/20 ring-offset-background" : "",
        disabled ? "opacity-50 cursor-not-allowed" : "",
        className
      )}
    >
      <svg 
        className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground transition-colors focus:focus-visible:outline-none focus:focus-visible:text-primary"
        focus-visible
        aria-label="Buscar"
        viewBox="0 0 24 24"
      >
        <circle cx="11" cy="11" r="8" />
        <path 
          fill="none" 
          stroke="currentColor" 
          strokeWidth={2} 
          d="M21 21l-4.3-4.3" 
        />
      </svg>
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        placeholder={placeholder}
        disabled={disabled}
        className={cn(
          "w-full outline-none bg-transparent px-1 py-1 leading-none text-sm outline-none",
          focused ? "text-foreground" : "text-muted-foreground"
        )}
      />
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          className="absolute right-2 top-1/2 -translate-y-1/2 h-4 w-4 rounded-full bg-primary/10 hover:bg-primary/20 text-primary/50 hover:text-primary flex items-center justify-center"
          aria-label="Limpar busca"
        >
          <svg 
            className="h-3 w-3" 
            fill="none" 
            stroke="currentColor" 
            viewBox="0 0 24 24"
          >
            <path 
              strokeLinecap="round" 
              strokeLinejoin="round" 
              strokeWidth={2} 
              d="M6 18L18 6M6 6l12 12" 
            />
          </svg>
        </button>
      )}
    </div>
  };
};

/**
 * Export all search components for barrel
 */
export type {
  SearchDebounceIndicatorProps,
  AnimatedResultListProps,
  ActiveFilterProps,
  SearchChipProps,
} from "./search-debounce-indicator";