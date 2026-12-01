import type { Lead, Stage } from "./store";

export type RadarPriority = "alta" | "media" | "baixa";

export type RadarReasonCode =
  | "proposta_sem_retorno"
  | "negociacao_estagnada"
  | "sem_contato_inicial"
  | "esquecido_em_contato"
  | "risco_perda"
  | "recuperacao_antiga";

export interface RadarOpportunity {
  lead: Lead;
  priority: RadarPriority;
  reasonCode: RadarReasonCode;
  reasonLabel: string;
  explanation: string;
  recommendedAction: string;
  daysStagnant: number;
  lastActivityText: string;
  lastActivityDate: string;
  urgencyScore: number;
}

export interface LeadContextAnalysis {
  summary: string;
  lastInteraction: string;
  identifiedNeeds: string[];
  recordedObjections: string[];
  attentionPoints: string[];
  recommendedNextAction: string;
  suggestedWhatsappMessage: string;
}

const STAGE_LABEL: Record<Stage, string> = {
  novo: "Novo",
  contato: "Em contato",
  proposta: "Proposta enviada",
  negociacao: "Negociação",
  ganho: "Ganho",
};

/**
 * Calcula quantos dias se passaram desde uma data ISO ou string BR.
 */
export function daysSince(dateStr?: string): number {
  if (!dateStr) return 0;
  const parsed = Date.parse(dateStr);
  if (Number.isNaN(parsed)) return 0;
  const diffMs = Date.now() - parsed;
  return Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
}

/**
 * Motor determinístico (Camada 2 - Custo Zero de IA) do Radar de Oportunidades Esquecidas.
 * Analisa leads abertos com base no estágio, temperatura, valor e histórico real.
 */
export function analyzeForgottenOpportunities(
  leads: Lead[],
  resolvedIds: Set<string> = new Set()
): RadarOpportunity[] {
  const openLeads = leads.filter((l) => l.stage !== "ganho" && !resolvedIds.has(l.id));
  const results: RadarOpportunity[] = [];

  for (const lead of openLeads) {
    const days = daysSince(lead.updatedAt || lead.createdAt);
    const timeline = lead.timeline || [];
    const lastEvent = timeline[timeline.length - 1];
    const lastActivityText = lastEvent ? lastEvent.text : "Nenhuma interação registrada";
    const lastActivityDate = lastEvent
      ? lastEvent.at
      : lead.lastContact || new Date(lead.createdAt).toLocaleDateString("pt-BR");

    let reasonCode: RadarReasonCode | null = null;
    let reasonLabel = "";
    let explanation = "";
    let recommendedAction = "";
    let priority: RadarPriority = "baixa";

    // 1. Proposta enviada sem retorno
    if (lead.stage === "proposta" && (days >= 2 || lead.proposalOpen)) {
      reasonCode = "proposta_sem_retorno";
      reasonLabel = lead.proposalOpen
        ? "Proposta visualizada agora"
        : `Proposta sem retorno há ${days}d`;
      explanation = lead.proposalOpen
        ? `O cliente abriu a proposta comercial. Momento ideal para fechar.`
        : `Proposta de ${lead.company || lead.name} foi enviada há ${days} dias sem registro de acompanhamento.`;
      recommendedAction = "Enviar mensagem perguntando se restou alguma dúvida sobre a proposta";
      priority = "alta";
    }
    // 2. Negociação estagnada
    else if (lead.stage === "negociacao" && days >= 3) {
      reasonCode = "negociacao_estagnada";
      reasonLabel = `Negociação parada há ${days}d`;
      explanation = `Oportunidade em fase final de fechamento sem atualização há ${days} dias.`;
      recommendedAction = "Ligar ou enviar condição especial para destravar o fechamento";
      priority = "alta";
    }
    // 3. Lead novo sem primeiro contato
    else if (lead.stage === "novo" && (timeline.length === 0 || days >= 1)) {
      reasonCode = "sem_contato_inicial";
      reasonLabel = timeline.length === 0 ? "Sem contato inicial" : `Novo lead aguardando há ${days}d`;
      explanation =
        timeline.length === 0
          ? `Lead entrou no funil e ainda não possui nenhuma interação registrada.`
          : `Lead em estágio inicial sem avanço há ${days} dia(s).`;
      recommendedAction = "Fazer primeira abordagem consultiva via WhatsApp ou telefone";
      priority = lead.temp === "quente" || lead.priority === "alta" || (lead.value || 0) >= 5000 ? "alta" : "media";
    }
    // 4. Risco de perda (muito tempo sem movimentação)
    else if (days >= 14) {
      reasonCode = "recuperacao_antiga";
      reasonLabel = `Sem movimentação há ${days}d`;
      explanation = `Oportunidade antiga na etapa "${STAGE_LABEL[lead.stage]}" sem interação recente.`;
      recommendedAction = "Enviar mensagem de reativação para verificar interesse atual";
      priority = (lead.value || 0) >= 10000 || lead.temp === "quente" ? "alta" : "media";
    }
    // 5. Em contato sem acompanhamento
    else if (lead.stage === "contato" && days >= 4) {
      reasonCode = "esquecido_em_contato";
      reasonLabel = `Follow-up atrasado (${days}d)`;
      explanation = `Cliente em contato sem registro de retorno há ${days} dias.`;
      recommendedAction = "Agendar ou enviar follow-up para avançar para Proposta";
      priority = (lead.value || 0) >= 10000 || lead.temp === "quente" ? "alta" : "media";
    }
    // 6. Qualquer lead quente parado >= 2 dias
    else if (lead.temp === "quente" && days >= 2) {
      reasonCode = "risco_perda";
      reasonLabel = `Lead quente parado (${days}d)`;
      explanation = `Lead marcado como quente sem movimentação recente há ${days} dias.`;
      recommendedAction = "Priorizar contato hoje para não esfriar o interesse";
      priority = "alta";
    }

    if (!reasonCode) continue;

    // Score de urgência combinando prioridade, valor financeiro e dias parados
    const prioWeight = priority === "alta" ? 1000 : priority === "media" ? 400 : 100;
    const tempWeight = lead.temp === "quente" ? 250 : lead.temp === "morno" ? 100 : 0;
    const valueWeight = Math.min(500, Math.round((lead.value || 0) / 100));
    const urgencyScore = prioWeight + tempWeight + valueWeight + days * 15;

    results.push({
      lead,
      priority,
      reasonCode,
      reasonLabel,
      explanation,
      recommendedAction,
      daysStagnant: days,
      lastActivityText,
      lastActivityDate,
      urgencyScore,
    });
  }

  return results.sort((a, b) => b.urgencyScore - a.urgencyScore);
}

/**
 * Seleciona a principal recomendação ("Seu Próximo Melhor Movimento") para o Dashboard.
 */
export function getNextBestMove(leads: Lead[]): RadarOpportunity | null {
  const ops = analyzeForgottenOpportunities(leads);
  return ops[0] ?? null;
}

/**
 * Análise contextual determinística para a ficha de um lead específico (Camada 2).
 * Extrai fatos reais do histórico sem inventar informações.
 */
export function analyzeLeadContext(lead: Lead): LeadContextAnalysis {
  const timeline = lead.timeline || [];
  const lastEvent = timeline[timeline.length - 1];
  const days = daysSince(lead.updatedAt || lead.createdAt);

  const stageName = STAGE_LABEL[lead.stage] || lead.stage;
  const companyLabel = lead.company ? ` (${lead.company})` : "";

  const summary = `Cliente ${lead.name}${companyLabel} está na etapa "${stageName}", com temperatura "${lead.temp}" e valor estimado de ${
    lead.value ? `R$ ${lead.value.toLocaleString("pt-BR")}` : "valor ainda não definido"
  }. Possui ${timeline.length} interação(ões) registrada(s) no histórico.`;

  const lastInteraction = lastEvent
    ? `${lastEvent.at} — ${lastEvent.text}`
    : "Nenhuma interação registrada até o momento.";

  // Extrai necessidades e objeções reais a partir das notas/mensagens da timeline
  const objectionKeywords = ["caro", "preço", "valor", "orçamento", "desconto", "concorrente", "prazo", "pensar", "depois", "não tenho"];
  const needKeywords = ["precisa", "busca", "quer", "interesse", "objetivo", "urgência", "implantar", "automação", "sistema", "equipe"];

  const recordedObjections: string[] = [];
  const identifiedNeeds: string[] = [];

  for (const ev of timeline) {
    const lower = ev.text.toLowerCase();
    if (objectionKeywords.some((k) => lower.includes(k))) {
      recordedObjections.push(ev.text);
    }
    if (needKeywords.some((k) => lower.includes(k))) {
      identifiedNeeds.push(ev.text);
    }
  }

  const attentionPoints: string[] = [];
  if (timeline.length === 0) {
    attentionPoints.push("Nenhuma interação registrada ainda.");
  }
  if (days >= 3) {
    attentionPoints.push(`Sem movimentação registrada há ${days} dia(s).`);
  }
  if (lead.stage === "proposta") {
    attentionPoints.push("Proposta em aberto aguardando retorno ou confirmação.");
  }
  if (!lead.phone) {
    attentionPoints.push("Telefone não cadastrado — dificulta contato direto.");
  }
  if (!lead.value || lead.value <= 0) {
    attentionPoints.push("Valor da oportunidade ainda não foi preenchido.");
  }

  let recommendedNextAction = "Registrar próxima atividade de acompanhamento.";
  let suggestedWhatsappMessage = `Olá ${lead.name}, tudo bem? Aqui é da equipe Alliar. Gostaria de dar continuidade ao nosso atendimento. Qual o melhor horário para conversarmos hoje?`;

  if (lead.stage === "novo" && timeline.length === 0) {
    recommendedNextAction = "Realizar primeiro contato de qualificação para entender necessidades e orçamento.";
    suggestedWhatsappMessage = `Olá ${lead.name}! Tudo bem? Vi seu contato${companyLabel ? ` pela ${lead.company}` : ""} e gostaria de entender rapidamente como podemos ajudar sua operação hoje. Podemos conversar por 5 minutinhos?`;
  } else if (lead.stage === "proposta") {
    recommendedNextAction = "Fazer follow-up da proposta enviada, verificando dúvidas sobre escopo ou condições.";
    suggestedWhatsappMessage = `Olá ${lead.name}, tudo bem? Passando para confirmar se conseguiu analisar a proposta comercial que enviamos e se ficou alguma dúvida sobre os valores ou condições.`;
  } else if (lead.stage === "negociacao") {
    recommendedNextAction = "Confirmar pendências finais e alinhar data de fechamento ou assinatura.";
    suggestedWhatsappMessage = `Olá ${lead.name}! Como estamos com os últimos alinhamentos para fecharmos nossa parceria${companyLabel ? ` com a ${lead.company}` : ""}? Se precisar de algum ajuste nas condições, me avise!`;
  } else if (days >= 7) {
    recommendedNextAction = "Enviar mensagem leve de reativação para retomar o diálogo comercial.";
    suggestedWhatsappMessage = `Olá ${lead.name}, tudo bem por aí? Faz alguns dias que conversamos e queria saber se o projeto${companyLabel ? ` na ${lead.company}` : ""} ainda está nos seus planos para este mês.`;
  }

  return {
    summary,
    lastInteraction,
    identifiedNeeds,
    recordedObjections,
    attentionPoints,
    recommendedNextAction,
    suggestedWhatsappMessage,
  };
}
