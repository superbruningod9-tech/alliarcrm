import { motion } from "framer-motion";

interface SellerCardProps {
  name: string;
  role: string;
  avatarUrl: string;
  coverUrl?: string | undefined;
  statusLabel?: string;
}

/**
 * Card do vendedor no tema Mint Glass: capa horizontal, avatar sobreposto e
 * apenas dados reais do CRM (nome, cargo/função e um status informado pelo chamador).
 * Sem gráficos de horas, cronômetro ou métricas externas de RH.
 */
export function SellerCard({
  name,
  role,
  avatarUrl,
  coverUrl,
  statusLabel = "Ativo",
}: SellerCardProps) {
  const initials =
    name
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0])
      .join("")
      .toUpperCase() || "U";
  return (
    <motion.article
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", stiffness: 320, damping: 28 }}
      whileHover={{ y: -3 }}
      className="glass-card group w-full max-w-sm overflow-hidden bg-card border border-border rounded-[24px]"
    >
      <div className="relative h-28 w-full overflow-hidden bg-[#dcecdf]">
        {coverUrl ? (
          <img
            src={coverUrl}
            alt={`Capa de ${name}`}
            className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
          />
        ) : (
          <div className="h-full w-full bg-gradient-to-br from-[#EBF3EC] via-[#C8E6C9] to-[#4D7C55]/30" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/30 to-transparent" />
      </div>

      <div className="px-5 pb-5">
        <div className="mb-3 flex items-end justify-between -mt-10">
          {avatarUrl ? (
            <img
              src={avatarUrl}
              alt={name}
              className="h-20 w-20 rounded-2xl object-cover ring-4 ring-white/85 shadow-md transition-transform duration-300 group-hover:scale-105"
            />
          ) : (
            <div className="grid h-20 w-20 place-items-center rounded-2xl bg-[#4d7c55]/15 text-xl font-bold text-[#2d4f33] ring-4 ring-white/85 shadow-md">
              {initials}
            </div>
          )}
          <span className="rounded-full border border-[#4d7c55]/25 bg-[#4d7c55]/15 px-3 py-1 text-xs font-medium text-[#2d4f33]">
            {statusLabel}
          </span>
        </div>
        <h3 className="text-lg font-semibold tracking-tight text-[#1c211d] dark:text-foreground">
          {name}
        </h3>
        <p className="text-sm text-[#5c665e] dark:text-muted-foreground">{role}</p>
      </div>
    </motion.article>
  );
}
