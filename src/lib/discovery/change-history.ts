/**
 * Histórico de mudanças relevantes de um lead.
 *
 * Registra valor anterior → valor novo, data, fonte e motivo.
 * Não apaga informações anteriores. Persistência opcional (tabela b2b_lead_history).
 */

export type ChangeField =
  | "telefone" | "email" | "website" | "endereco" | "cnae" | "situacao"
  | "porte" | "redes_sociais" | "tecnologias" | "score" | "contato";

export interface ChangeEntry {
  leadKey: string;
  field: ChangeField;
  previousValue: unknown;
  newValue: unknown;
  detectedAt: string;
  source: string;
  reason?: string;
}

export interface ChangeHistory {
  leadKey: string;
  entries: ChangeEntry[];
}

const historyStore = new Map<string, ChangeEntry[]>();

export function recordChange(entry: ChangeEntry): void {
  const list = historyStore.get(entry.leadKey) ?? [];
  // Evita duplicatas idênticas consecutivas
  const last = list[list.length - 1];
  if (
    last &&
    last.field === entry.field &&
    JSON.stringify(last.newValue) === JSON.stringify(entry.newValue)
  ) {
    return;
  }
  list.push(entry);
  historyStore.set(entry.leadKey, list);
}

export function getHistory(leadKey: string): ChangeEntry[] {
  return [...(historyStore.get(leadKey) ?? [])].sort((a, b) =>
    a.detectedAt < b.detectedAt ? 1 : -1
  );
}

export function clearHistory(leadKey: string): void {
  historyStore.delete(leadKey);
}

/**
 * Compara dois objetos de lead e registra mudanças nos campos monitorados.
 * Retorna a lista de mudanças detectadas (sem efeitos colaterais além do registro).
 */
export function diffAndRecord(
  previous: Record<string, unknown>,
  current: Record<string, unknown>,
  leadKey: string,
  source: string
): ChangeEntry[] {
  const monitored: { field: ChangeField; path: string }[] = [
    { field: "telefone", path: "phones" },
    { field: "email", path: "emails" },
    { field: "website", path: "website" },
    { field: "endereco", path: "address" },
    { field: "cnae", path: "fiscal.cnaePrincipal.code" },
    { field: "situacao", path: "fiscal.situacao" },
    { field: "porte", path: "fiscal.porte" },
    { field: "redes_sociais", path: "socials" },
    { field: "score", path: "score" },
  ];

  const get = (obj: Record<string, unknown>, path: string): unknown => {
    return path.split(".").reduce<unknown>((acc, key) => {
      if (acc && typeof acc === "object") return (acc as Record<string, unknown>)[key];
      return undefined;
    }, obj);
  };

  const changes: ChangeEntry[] = [];
  const now = new Date().toISOString();
  for (const { field, path } of monitored) {
    const prev = get(previous, path);
    const curr = get(current, path);
    if (JSON.stringify(prev) !== JSON.stringify(curr) && (prev !== undefined || curr !== undefined)) {
      const entry: ChangeEntry = {
        leadKey,
        field,
        previousValue: prev ?? null,
        newValue: curr ?? null,
        detectedAt: now,
        source,
        reason: "mudança detectada na re-verificação",
      };
      recordChange(entry);
      changes.push(entry);
    }
  }
  return changes;
}

export function resetHistoryForTests(): void {
  historyStore.clear();
}
