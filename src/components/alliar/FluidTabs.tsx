import { useId } from "react";
import { motion } from "framer-motion";

interface FluidTabsProps {
  tabs: string[];
  activeTab: string;
  onChange: (tab: string) => void;
}

/** Pílulas de navegação com transição elástica (layoutId + mola). */
export function FluidTabs({ tabs, activeTab, onChange }: FluidTabsProps) {
  const pillId = useId();
  return (
    <div className="inline-flex rounded-full border border-white/80 bg-white/60 p-1.5 backdrop-blur-md dark:border-border dark:bg-muted/60">
      {tabs.map((tab) => {
        const isActive = activeTab === tab;
        return (
          <button
            key={tab}
            type="button"
            onClick={() => onChange(tab)}
            className={`relative isolate z-0 rounded-full px-4 py-1.5 text-sm font-medium transition-colors ${
              isActive
                ? "text-white"
                : "text-[#5c665e] hover:text-[#1c211d] dark:text-muted-foreground dark:hover:text-foreground"
            }`}
          >
            {isActive && (
              <motion.span
                layoutId={`activePill-${pillId}`}
                transition={{ type: "spring", stiffness: 380, damping: 32 }}
                className="absolute inset-0 -z-10 rounded-full bg-[#242624] dark:bg-primary"
              />
            )}
            {tab}
          </button>
        );
      })}
    </div>
  );
}
