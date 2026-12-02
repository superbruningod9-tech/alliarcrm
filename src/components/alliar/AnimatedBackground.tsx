import { motion } from "framer-motion";
import { useMemo } from "react";

/**
 * Fundo vivo e animado para todas as telas: formas geométricas flutuantes,
 * gradientes radiais e blobs coloridos com movimento suave (Framer Motion).
 * Respeita prefers-reduced-motion e não bloqueia interação.
 */
export function AnimatedBackground() {
  const reduceMotion = useMemo(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    [],
  );

  const blobs = [
    { color: "rgba(77, 124, 85, 0.22)", size: 420, x: "12%", y: "18%", delay: 0 },
    { color: "rgba(59, 130, 246, 0.16)", size: 360, x: "78%", y: "12%", delay: 1.2 },
    { color: "rgba(245, 158, 11, 0.14)", size: 300, x: "68%", y: "72%", delay: 2.4 },
    { color: "rgba(168, 85, 247, 0.12)", size: 340, x: "18%", y: "78%", delay: 3.6 },
  ];

  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      {/* Gradiente base vivo */}
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_20%_20%,rgba(77,124,85,0.12),transparent_45%),radial-gradient(circle_at_80%_10%,rgba(59,130,246,0.10),transparent_40%),radial-gradient(circle_at_70%_80%,rgba(245,158,11,0.08),transparent_45%),radial-gradient(circle_at_20%_85%,rgba(168,85,247,0.08),transparent_45%)]" />

      {/* Blobs coloridos animados */}
      {blobs.map((b, i) => (
        <motion.div
          key={i}
          className="absolute rounded-full blur-3xl"
          style={{ width: b.size, height: b.size, left: b.x, top: b.y, background: b.color }}
          animate={
            reduceMotion
              ? undefined
              : {
                  x: [0, 30, -20, 0],
                  y: [0, -25, 15, 0],
                  scale: [1, 1.08, 0.96, 1],
                }
          }
          transition={
            reduceMotion
              ? undefined
              : { duration: 12 + i * 2, repeat: Infinity, ease: "easeInOut", delay: b.delay }
          }
        />
      ))}

      {/* Formas geométricas flutuantes */}
      {!reduceMotion && (
        <>
          <motion.div
            className="absolute left-[8%] top-[30%] h-16 w-16 rounded-2xl border-2 border-[#4D7C55]/20 bg-white/10 backdrop-blur-sm"
            animate={{ rotate: [0, 180, 360], y: [0, -18, 0] }}
            transition={{ duration: 18, repeat: Infinity, ease: "linear" }}
          />
          <motion.div
            className="absolute right-[12%] top-[45%] h-12 w-12 rotate-45 rounded-lg border-2 border-amber-400/25 bg-amber-200/10 backdrop-blur-sm"
            animate={{ rotate: [45, 225, 45], y: [0, 22, 0] }}
            transition={{ duration: 15, repeat: Infinity, ease: "easeInOut" }}
          />
          <motion.div
            className="absolute left-[72%] top-[78%] h-20 w-20 rounded-full border-2 border-indigo-400/20 bg-indigo-200/10 backdrop-blur-sm"
            animate={{ scale: [1, 1.15, 1], y: [0, -12, 0] }}
            transition={{ duration: 10, repeat: Infinity, ease: "easeInOut" }}
          />
        </>
      )}
    </div>
  );
}
