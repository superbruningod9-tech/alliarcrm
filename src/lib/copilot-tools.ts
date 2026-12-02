import type { Lead, Stage } from "./store";

export type CopilotRole = "user" | "assistant";

export interface CopilotHistoryItem {
  role: CopilotRole;
  content: string;
}

export interface CopilotToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface CopilotToolResult {
  toolCallId: string;
  name: string;
  ok: boolean;
  summary: string;
  data?: unknown;
}

export interface CopilotDebugEntry {
  id: string;
  at: string;
  provider: string;
  historyCount: number;
  toolCalls?: CopilotToolCall[] | undefined;
  toolResults?: CopilotToolResult[] | undefined;
  error?: string | undefined;
}

export interface CopilotPendingAction {
  id: string;
  toolName: "create_lead" | "batch_create_leads" | "update_lead" | "add_lead_note";
  title: string;
  description: string;
  arguments: Record<string, unknown>;
  status: "pending" | "confirmed" | "cancelled";
}

export interface CopilotScreenContext {
  activePath: string;
  routeLabel: string;
  tenantId: string;
  tenantName: string;
  structure: "solo" | "equipe";
  userName: string;
  selectedLead: {
    id: string;
    name: string;
    company: string;
    phone: string;
    cnpj?: string | undefined;
    value: number;
    stage: Stage;
    temp: Lead["temp"];
    priority: Lead["priority"];
    owner: string;
    lastContact: string;
    recentEvents: { at: string; kind: string; text: string }[];
  } | null;
  pipelineSummary: {
    totalLeads: number;
    totalValue: number;
    byStage: Record<string, number>;
  };
  recentLeads: {
    id: string;
    name: string;
    company: string;
    stage: Stage;
    value: number;
    phone: string;
  }[];
  activeFilters?: Record<string, string> | undefined;
}

export const ROUTE_LABELS: Record<string, string> = {
  "/dashboard": "Início (Dashboard)",
  "/metrics": "Métricas & Painéis",
  "/inbox": "Conversas",
  "/whatsapp": "WhatsApp",
  "/dialer": "Discador Comercial",
  "/pipeline": "Funil de Vendas",
  "/contatos": "Contatos",
  "/propostas": "Propostas & PIX",
  "/portal": "Pós-venda",
  "/equipe": "Equipe & Metas",
  "/prospeccao": "Prospecção B2B",
  "/descoberta": "Descoberta B2B",
  "/forms": "Questionários & Forms",
  "/workflows": "Automações & Nós",
  "/treino": "Treino com IA",
  "/integracoes": "Integrações & Chaves de API",
  "/indicacoes": "Indicações",
  "/perfil": "Meu Perfil",
  "/configuracoes": "Configurações",
};

export const VALID_ROUTES = Object.keys(ROUTE_LABELS);

export const MUTATING_TOOLS = new Set([
  "create_lead",
  "batch_create_leads",
  "update_lead",
  "add_lead_note",
]);

export function getStorageKey(tenantId?: string | null, userId?: string | null): string {
  return `alliar:copilot:v2:${tenantId || "default"}:${userId || "anon"}`;
}

export function loadPersistedMessages<T>(storageKey: string): T[] | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? (parsed as T[]) : null;
  } catch {
    return null;
  }
}

export function savePersistedMessages<T>(storageKey: string, messages: T[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(messages.slice(-50)));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearPersistedMessages(storageKey: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(storageKey);
  } catch {
    // Ignore
  }
}

/**
 * Builds the live structured screen context from the current router & store state.
 */
export function buildCopilotContext(params: {
  activePath?: string | undefined;
  tenantId?: string | null | undefined;
  tenantName?: string | undefined;
  structure: "solo" | "equipe";
  userName: string;
  leads: Lead[];
  selectedLeadId: string | null;
  activeFilters?: Record<string, string> | undefined;
}): CopilotScreenContext {
  const path = params.activePath || "/dashboard";
  const selected = params.selectedLeadId
    ? params.leads.find((l) => l.id === params.selectedLeadId) ?? null
    : null;

  const byStage: Record<string, number> = {};
  let totalValue = 0;
  for (const lead of params.leads) {
    byStage[lead.stage] = (byStage[lead.stage] ?? 0) + 1;
    totalValue += Number(lead.value) || 0;
  }

  return {
    activePath: path,
    routeLabel: ROUTE_LABELS[path] ?? path,
    tenantId: params.tenantId ?? "",
    tenantName: params.tenantName || "Alliar",
    structure: params.structure,
    userName: params.userName || "Vendedor",
    selectedLead: selected
      ? {
          id: selected.id,
          name: selected.name,
          company: selected.company,
          phone: selected.phone,
          cnpj: selected.cnpj,
          value: selected.value,
          stage: selected.stage,
          temp: selected.temp,
          priority: selected.priority,
          owner: selected.owner,
          lastContact: selected.lastContact,
          recentEvents: (selected.timeline ?? []).slice(-5),
        }
      : null,
    pipelineSummary: {
      totalLeads: params.leads.length,
      totalValue,
      byStage,
    },
    recentLeads: params.leads.slice(0, 15).map((l) => ({
      id: l.id,
      name: l.name,
      company: l.company,
      stage: l.stage,
      value: l.value,
      phone: l.phone,
    })),
    activeFilters: params.activeFilters,
  };
}

/**
 * Compacts long conversation histories (> 18 messages) into a summary of older turns
 * plus the most recent 14 messages intact, preserving memory without blowing token budgets.
 */
export function prepareHistoryForModel(
  history: CopilotHistoryItem[],
  maxRecent = 14,
): { summary: string | null; recentMessages: CopilotHistoryItem[] } {
  const clean = history.filter((m) => m.content.trim().length > 0);
  if (clean.length <= maxRecent + 2) {
    return { summary: null, recentMessages: clean };
  }
  const older = clean.slice(0, clean.length - maxRecent);
  const recentMessages = clean.slice(clean.length - maxRecent);
  const summaryLines = older.map((m) => {
    const label = m.role === "user" ? "Usuário" : "Copiloto";
    const snippet = m.content.replace(/\s+/g, " ").trim().slice(0, 160);
    return `- ${label}: ${snippet}${m.content.length > 160 ? "…" : ""}`;
  });
  return {
    summary: `Resumo das mensagens anteriores da conversa:\n${summaryLines.join("\n")}`,
    recentMessages,
  };
}

/**
 * Dynamic system prompt instructing the AI to avoid canned templates, use real memory,
 * inspect live context, and emit structured tool calls when actions/data are needed.
 */
export function buildCopilotSystemPrompt(
  ctx: CopilotScreenContext,
  historySummary: string | null,
): string {
  return [
    "Você é o Copiloto Estratégico de Vendas e Operações do Alliar CRM (Brasil).",
    "OBJETIVO: Agir como um assistente sênior de vendas B2B e CRM que raciocina sobre dados reais, encadeia ferramentas quando necessário e entrega respostas precisas, acionáveis e personalizadas.",
    "",
    "REGRAS DE INTELIGÊNCIA E COMPORTAMENTO:",
    "- Responda de forma direta, natural e específica ao que o usuário pediu agora. NUNCA use respostas prontas, templates genéricos ou listas mecânicas.",
    "- Considere todo o histórico da conversa enviado nas mensagens anteriores e mantenha coerência com decisões já tomadas.",
    "- Encadeie ferramentas automaticamente quando precisar de mais contexto antes de responder (ex.: buscar leads no radar -> analisar contexto do lead principal -> redigir mensagem personalizada com dados reais).",
    "- Nunca invente nomes, telefones, CNPJs, valores, reuniões ou métricas. Use apenas o contexto vivo e os retornos reais das ferramentas.",
    "- Se o usuário enviar foto, vídeo, PDF ou planilha com contatos/empresas, extraia os dados reais visíveis (nome, empresa, telefone, CNPJ, valor, observações) e proponha imediatamente `create_lead` ou `batch_create_leads` para que ele aprove a importação com 1 clique.",
    "- Se faltar alguma informação essencial para responder ou executar uma ação, pergunte de forma objetiva.",
    "- Quando uma ação for executada por ferramenta, confirme exatamente o que aconteceu com base no resultado real retornado.",
    "",
    "CONTEXTO VIVO DA TELA ATUAL:",
    JSON.stringify(ctx),
    historySummary ? `\n${historySummary}` : "",
    "",
    "FERRAMENTAS DISPONÍVEIS (TOOLS):",
    "Se precisar consultar dados detalhados do CRM ou executar uma ação na interface/banco, responda APENAS com um bloco JSON válido neste formato exato:",
    '{"tool_calls":[{"id":"call_1","name":"NOME_DA_FERRAMENTA","arguments":{...}}]}',
    "",
    "Lista de ferramentas:",
    '1. search_leads: {"query"?: string, "stage"?: "novo"|"contato"|"proposta"|"negociacao"|"ganho", "temp"?: "quente"|"morno"|"frio", "limit"?: number} — Busca leads reais no funil.',
    '2. get_lead_details: {"leadId"?: string, "query"?: string} — Lê ficha completa e histórico de eventos de um lead.',
    "3. get_pipeline_summary: {} — Retorna contagem e valor total por etapa do funil.",
    '4. get_radar_opportunities: {"limit"?: number} — Analisa leads esquecidos, propostas paradas e prioridades urgentes do Radar de Inteligência.',
    '5. analyze_lead_context: {"leadId"?: string, "query"?: string} — Faz diagnóstico comercial completo de um lead (resumo, pontos de atenção, próxima ação e rascunho de WhatsApp).',
    "6. get_tickets_and_referrals: {} — Consulta chamados de pós-venda e indicações do tenant.",
    "7. get_team_and_metrics: {} — Consulta membros da equipe, etapas do funil e taxa de comissão.",
    '8. navigate_to: {"path": string} — Navega para uma página do CRM. Rotas válidas: ' + VALID_ROUTES.join(", "),
    '9. select_lead: {"leadId": string} — Seleciona e abre a ficha de um lead específico na tela.',
    '10. open_pix_dialog: {"leadId"?: string} — Abre o modal de proposta/PIX do lead selecionado.',
    '11. toggle_theme: {"theme"?: "dark"|"light"} — Alterna o tema visual do CRM.',
    '12. research_company: {"name"?: string, "cnpj"?: string, "domain"?: string, "city"?: string} — Pesquisa dados públicos reais (Receita Federal/site) de uma empresa.',
    '13. create_lead: {"name": string, "company"?: string, "phone"?: string, "cnpj"?: string, "value"?: number, "stage"?: "novo"|"contato"|"proposta"|"negociacao"|"ganho", "temp"?: "quente"|"morno"|"frio"} — (Requer confirmação) Cria novo lead no funil.',
    '14. batch_create_leads: {"leads": [{"name": string, "company"?: string, "phone"?: string, "cnpj"?: string, "value"?: number, "stage"?: "novo"|"contato"|"proposta"|"negociacao"|"ganho", "temp"?: "quente"|"morno"|"frio"}]} — (Requer confirmação) Importa vários contatos extraídos de foto/PDF/planilha de uma só vez.',
    '15. update_lead: {"leadId": string, "patch": {"name"?: string, "company"?: string, "phone"?: string, "value"?: number, "stage"?: "novo"|"contato"|"proposta"|"negociacao"|"ganho", "temp"?: "quente"|"morno"|"frio", "priority"?: "alta"|"média"|"baixa"}} — (Requer confirmação) Atualiza dados ou etapa de um lead.',
    '17. suggest_b2b_terms: {"niche": string, "city"?: string, "terms"?: string[]} — (Leitura) Sugere até 30 termos similares do mesmo segmento para ampliar a prospecção B2B.',
    '18. suggest_b2b_regions: {"city": string, "niche"?: string} — (Leitura) Sugere bairros/regiões reais da cidade para expandir a varredura B2B.',
    '19. diagnose_b2b_search: {"city": string, "niche": string, "leadCount": number, "radiusKm": number, "terms"?: string[], "stats"?: object} — (Leitura) Analisa estatísticas reais da pesquisa B2B e recomenda próximos passos.',
    '20. answer_b2b_question: {"question": string, "context"?: string} — (Leitura) Responde perguntas de prospecção B2B (termos, bairros, filtros, qualidade, por que poucas empresas).',
    "",
    "Quando NÃO precisar chamar ferramentas (ou após receber os resultados das ferramentas), responda normalmente em português do Brasil.",
    "Se quiser sugerir próximos passos clicáveis ao final da resposta, inclua opcionalmente na última linha: QUICK_REPLIES: [\"Sugestão 1\", \"Sugestão 2\"]",
  ]
    .filter(Boolean)
    .join("\n");
}

export interface ParsedModelOutput {
  toolCalls: CopilotToolCall[];
  text: string;
  quickReplies: string[];
}

/**
 * Parses model output for structured tool_calls or plain text + optional QUICK_REPLIES.
 */
export function parseCopilotOutput(raw: string): ParsedModelOutput {
  const trimmed = raw.trim();

  // Check for JSON tool_calls block (raw JSON or ```json ... ```)
  const jsonFence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = jsonFence ? jsonFence[1]!.trim() : trimmed;
  if (candidate.startsWith("{")) {
    try {
      const parsed = JSON.parse(candidate) as { tool_calls?: unknown };
      if (Array.isArray(parsed.tool_calls) && parsed.tool_calls.length > 0) {
        const toolCalls: CopilotToolCall[] = parsed.tool_calls
          .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === "object"))
          .map((c, idx) => ({
            id: typeof c["id"] === "string" && c["id"] ? c["id"] : `call_${Date.now()}_${idx}`,
            name: String(c["name"] ?? ""),
            arguments:
              c["arguments"] && typeof c["arguments"] === "object"
                ? (c["arguments"] as Record<string, unknown>)
                : {},
          }))
          .filter((c) => c.name.length > 0);
        if (toolCalls.length > 0) {
          return { toolCalls, text: "", quickReplies: [] };
        }
      }
    } catch {
      // Not pure tool JSON; treat as normal text
    }
  }

  let text = trimmed;
  let quickReplies: string[] = [];
  const qrMatch = text.match(/\n?QUICK_REPLIES:\s*(\[[\s\S]*?\])\s*$/i);
  if (qrMatch) {
    try {
      const arr: unknown = JSON.parse(qrMatch[1]!);
      if (Array.isArray(arr)) {
        quickReplies = arr
          .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
          .slice(0, 4);
        text = text.slice(0, qrMatch.index).trim();
      }
    } catch {
      // Ignore malformed quick replies
    }
  }

  return { toolCalls: [], text, quickReplies };
}

/**
 * Builds a human-readable confirmation descriptor for mutating CRM actions.
 */
export function describePendingAction(
  call: CopilotToolCall,
  leads: Lead[],
): CopilotPendingAction | null {
  if (!MUTATING_TOOLS.has(call.name)) return null;
  const args = call.arguments;

  if (call.name === "create_lead") {
    const name = String(args["name"] ?? "Novo Contato");
    const company = String(args["company"] ?? name);
    const phone = args["phone"] ? String(args["phone"]) : "não informado";
    const value = typeof args["value"] === "number" ? `R$ ${args["value"].toLocaleString("pt-BR")}` : "R$ 1.500";
    return {
      id: call.id,
      toolName: "create_lead",
      title: `Criar lead: ${name}`,
      description: `Empresa: ${company} · Tel: ${phone} · Valor: ${value}`,
      arguments: args,
      status: "pending",
    };
  }

  if (call.name === "batch_create_leads") {
    const rawLeads = Array.isArray(args["leads"]) ? args["leads"] : [];
    const preview = rawLeads
      .slice(0, 4)
      .map((item) => {
        const obj = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
        return `${String(obj["name"] ?? "Contato")} (${String(obj["company"] ?? obj["phone"] ?? "sem detalhe")})`;
      })
      .join(" · ");
    const suffix = rawLeads.length > 4 ? ` +${rawLeads.length - 4} outro(s)` : "";
    return {
      id: call.id,
      toolName: "batch_create_leads",
      title: `Importar ${rawLeads.length} lead(s) para o funil`,
      description: preview ? `${preview}${suffix}` : "Nenhum lead válido informado",
      arguments: args,
      status: "pending",
    };
  }

  if (call.name === "update_lead") {
    const leadId = String(args["leadId"] ?? "");
    const lead = leads.find((l) => l.id === leadId);
    const patch = (args["patch"] && typeof args["patch"] === "object" ? args["patch"] : {}) as Record<string, unknown>;
    const changes = Object.entries(patch)
      .map(([k, v]) => `${k}: ${String(v)}`)
      .join(", ");
    return {
      id: call.id,
      toolName: "update_lead",
      title: `Atualizar lead: ${lead?.name ?? leadId}`,
      description: changes || "Atualização cadastral",
      arguments: args,
      status: "pending",
    };
  }

  if (call.name === "add_lead_note") {
    const leadId = String(args["leadId"] ?? "");
    const lead = leads.find((l) => l.id === leadId);
    const text = String(args["text"] ?? "");
    return {
      id: call.id,
      toolName: "add_lead_note",
      title: `Registrar nota em ${lead?.name ?? leadId}`,
      description: text.slice(0, 140),
      arguments: args,
      status: "pending",
    };
  }

  return null;
}
