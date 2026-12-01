import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Building2, Contact, FileText, ListChecks, Target, ShieldAlert } from "lucide-react";
import { resolveReference, type CrmReference, type CrmReferenceKind } from "@/lib/internal-chat";

const ICONS: Record<CrmReferenceKind, typeof Building2> = {
  lead: Target,
  company: Building2,
  contact: Contact,
  opportunity: Target,
  proposal: FileText,
  task: ListChecks,
};

function money(v: number | null | undefined): string | null {
  if (v == null || Number.isNaN(v)) return null;
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function CrmReferenceCard({
  kind,
  id,
  tenantId,
}: {
  kind: CrmReferenceKind;
  id: string;
  tenantId: string;
}) {
  const [ref, setRef] = useState<CrmReference | null>(null);
  const [loading, setLoading] = useState(true);
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setBlocked(false);
    void resolveReference(kind, id, tenantId).then((r) => {
      if (!alive) return;
      if (!r) setBlocked(true);
      else setRef(r);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [kind, id, tenantId]);
  const Icon = ICONS[kind] ?? Building2;
  if (loading)
    return (
      <div className="mt-1 rounded-xl border border-[#E0D5C3] bg-white p-2.5 text-[11px] text-muted-foreground">
        Carregando referência…
      </div>
    );
  if (blocked || !ref)
    return (
      <div className="mt-1 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900">
        <ShieldAlert className="size-3.5" /> Sem permissão para abrir este registro ou registro
        inexistente.
      </div>
    );
  const amount = money(ref.value);
  const status = ref.status ?? ref.stage ?? ref.subtitle;
  return (
    <Link
      to={ref.href as any}
      className="mt-1 block rounded-xl border border-[#E0D5C3] bg-white p-2.5 hover:bg-[#F7F3EB] transition-colors"
      data-integration="crm"
      data-reference-kind={kind}
      data-reference-id={id}
    >
      <div className="flex items-center gap-2">
        <div className="size-7 rounded-lg bg-[#C25E38]/10 text-[#C25E38] grid place-items-center shrink-0">
          <Icon className="size-3.5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs font-bold">{ref.label}</div>
          {ref.subtitle && (
            <div className="truncate text-[10px] text-muted-foreground">{ref.subtitle}</div>
          )}
        </div>
        <span className="text-[10px] text-muted-foreground capitalize shrink-0">{kind}</span>
      </div>
      {(amount || status || ref.updatedAt) && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
          {amount && (
            <span className="rounded-full border border-[#E0D5C3] bg-[#FFFDF9] px-1.5 py-0.5 font-semibold text-[#2B2520]">
              {amount}
            </span>
          )}
          {status && (
            <span className="rounded-full border border-[#E0D5C3] bg-[#FFFDF9] px-1.5 py-0.5">
              {status}
            </span>
          )}
          {ref.updatedAt && <span>{new Date(ref.updatedAt).toLocaleString("pt-BR")}</span>}
        </div>
      )}
    </Link>
  );
}
