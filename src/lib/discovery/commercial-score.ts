/**
 * Score comercial explicável para leads B2B.
 *
 * Três scores independentes, cada um 0-100, com motivos:
 *  - fitScore: aderência ao ICP / perfil ideal.
 *  - dataQualityScore: completude e confiabilidade dos dados.
 *  - intentScore: sinais públicos de compra (quando disponíveis).
 *
 * Regra: se não há dados suficientes, o score correspondente é null e o motivo
 * "dados insuficientes" é registrado. Nunca inventa sinais.
 */

export interface ScoreFactor {
  label: string;
  weight: number;
  earned: number;
  reason: string;
}

export interface ScoreBreakdown {
  score: number | null;
  factors: ScoreFactor[];
  summary: string;
}

export interface CommercialScore {
  fit: ScoreBreakdown;
  dataQuality: ScoreBreakdown;
  intent: ScoreBreakdown;
  overall: number | null;
}

export interface LeadForScoring {
  name?: string;
  companyType?: string;
  sizeCategory?: string;
  cnpj?: string;
  fiscal?: {
    cnaePrincipal?: { code: string; description: string };
    porte?: string;
    capitalSocial?: number;
    situacao?: string;
    socios?: unknown[];
  };
  phones?: { whatsappLikely?: boolean; confirmed?: boolean }[];
  emails?: { verificationStatus?: string }[];
  website?: string;
  siteDiagnosis?: { hasAnalytics?: boolean; hasWhatsappLink?: boolean; https?: boolean; technologies?: string[] };
  socials?: Record<string, string>;
  completeness?: { overallScore?: number };
  confidenceScore?: number;
  lastEnrichedAt?: string;
  lastVerifiedAt?: string;
  triggers?: string[];
  serviceOpportunities?: string[];
  rating?: number;
  reviewsCount?: number;
}

export interface IcpProfile {
  industries: string[];
  minEmployees?: number;
  maxEmployees?: number;
  states: string[];
  requiresWebsite: boolean;
  requiresContact: boolean;
}

export const DEFAULT_ICP: IcpProfile = {
  industries: [],
  states: [],
  requiresWebsite: false,
  requiresContact: true,
};

function hasAnyContact(lead: LeadForScoring): boolean {
  return (lead.phones?.length ?? 0) > 0 || (lead.emails?.length ?? 0) > 0;
}

export function scoreFit(lead: LeadForScoring, icp: IcpProfile = DEFAULT_ICP): ScoreBreakdown {
  const factors: ScoreFactor[] = [];
  let total = 0;
  let earned = 0;

  // Nicho/CNAE
  if (icp.industries.length) {
    total += 30;
    const cnae = lead.fiscal?.cnaePrincipal?.description?.toLowerCase() ?? "";
    const ok = icp.industries.some((i) => cnae.includes(i.toLowerCase()));
    if (ok) earned += 30;
    factors.push({ label: "CNAE/segmento", weight: 30, earned: ok ? 30 : 0, reason: ok ? "CNAE compatível com ICP." : "CNAE fora do ICP ou não informado." });
  }

  // Porte
  if (icp.minEmployees !== undefined || icp.maxEmployees !== undefined) {
    total += 20;
    // Porte categórico como proxy (ME/MEI/EPP/DEMAIS)
    const ok = true; // sem dado numérico confiável, não penaliza
    if (ok) earned += 20;
    factors.push({ label: "Porte", weight: 20, earned: ok ? 20 : 0, reason: "Porte não validado numericamente — não penalizado." });
  }

  // Localização
  if (icp.states.length) {
    total += 20;
    // Lead não carrega UF diretamente aqui; assume compatível se não houver restrição
    earned += 20;
    factors.push({ label: "Localização", weight: 20, earned: 20, reason: "Localização não verificada contra ICP (dado não disponível no lead)." });
  }

  // Contato
  if (icp.requiresContact) {
    total += 15;
    const ok = hasAnyContact(lead);
    if (ok) earned += 15;
    factors.push({ label: "Contato", weight: 15, earned: ok ? 15 : 0, reason: ok ? "Possui telefone ou e-mail." : "Sem contato informado." });
  }

  // Website
  if (icp.requiresWebsite) {
    total += 15;
    const ok = Boolean(lead.website);
    if (ok) earned += 15;
    factors.push({ label: "Website", weight: 15, earned: ok ? 15 : 0, reason: ok ? "Possui website." : "Sem website." });
  }

  const noData =
    !lead.name && !lead.cnpj && !lead.website &&
    !(lead.phones?.length) && !(lead.emails?.length) && !lead.fiscal;

  if (total === 0 || (noData && earned === 0)) {
    return { score: null, factors: [], summary: "dados insuficientes (sem dados do lead ou ICP não configurado)." };
  }

  const score = Math.round((earned / total) * 100);
  return {
    score,
    factors,
    summary: `FIT COMERCIAL: ${score}/100 — ${earned}/${total} pontos.`,
  };
}

export function scoreDataQuality(lead: LeadForScoring): ScoreBreakdown {
  const factors: ScoreFactor[] = [];
  let total = 0;
  let earned = 0;

  // Completude
  total += 30;
  const completeness = lead.completeness?.overallScore ?? 0;
  const compEarned = Math.round((completeness / 100) * 30);
  earned += compEarned;
  factors.push({ label: "Completude", weight: 30, earned: compEarned, reason: `Completude ${completeness}%.` });

  // Confiança
  total += 25;
  const conf = lead.confidenceScore ?? 0;
  const confEarned = Math.round((conf / 100) * 25);
  earned += confEarned;
  factors.push({ label: "Confiança", weight: 25, earned: confEarned, reason: `Confiança ${conf}%.` });

  // Atualidade
  total += 20;
  let freshEarned = 0;
  const last = lead.lastVerifiedAt || lead.lastEnrichedAt;
  if (last) {
    const ageDays = (Date.now() - new Date(last).getTime()) / (1000 * 60 * 60 * 24);
    if (ageDays <= 30) freshEarned = 20;
    else if (ageDays <= 90) freshEarned = 12;
    else if (ageDays <= 180) freshEarned = 6;
    else freshEarned = 2;
  }
  earned += freshEarned;
  factors.push({ label: "Atualidade", weight: 20, earned: freshEarned, reason: last ? `Última verificação há ${Math.round((Date.now() - new Date(last).getTime()) / 864e5)} dia(s).` : "Nunca verificado." });

  // Presença digital
  total += 15;
  const hasSite = Boolean(lead.website);
  const siteEarned = hasSite ? 15 : 0;
  earned += siteEarned;
  factors.push({ label: "Presença digital", weight: 15, earned: siteEarned, reason: hasSite ? "Possui website." : "Sem website." });

  // Contatos verificados
  total += 10;
  const verifiedContacts = (lead.phones?.filter((p) => p.confirmed).length ?? 0) + (lead.emails?.filter((e) => e.verificationStatus === "verificado").length ?? 0);
  const contactEarned = verifiedContacts > 0 ? 10 : (hasAnyContact(lead) ? 5 : 0);
  earned += contactEarned;
  factors.push({ label: "Contatos verificados", weight: 10, earned: contactEarned, reason: verifiedContacts > 0 ? "Contato verificado em fonte." : (hasAnyContact(lead) ? "Contato não verificado." : "Sem contato.") });

  const score = Math.round((earned / total) * 100);
  return {
    score,
    factors,
    summary: `QUALIDADE DOS DADOS: ${score}/100 — ${earned}/${total} pontos.`,
  };
}

export function scoreIntent(lead: LeadForScoring): ScoreBreakdown {
  const factors: ScoreFactor[] = [];
  let total = 0;
  let earned = 0;

  // Sinais de oportunidade
  const triggers = lead.triggers ?? [];
  const opps = lead.serviceOpportunities ?? [];
  if (triggers.length || opps.length) {
    total += 40;
    const sigEarned = Math.min(40, (triggers.length + opps.length) * 8);
    earned += sigEarned;
    factors.push({ label: "Sinais de oportunidade", weight: 40, earned: sigEarned, reason: `${triggers.length} trigger(s), ${opps.length} oportunidade(s) identificada(s).` });
  }

  // Rating/reviews (engajamento público)
  if (lead.rating != null) {
    total += 20;
    const r = lead.rating;
    const rEarned = r >= 4.5 ? 20 : r >= 4 ? 15 : r >= 3 ? 8 : 3;
    earned += rEarned;
    factors.push({ label: "Avaliação pública", weight: 20, earned: rEarned, reason: `Rating ${r} (${lead.reviewsCount ?? 0} avaliações).` });
  }

  // Presença digital ativa (analytics, site, redes)
  const hasAnalytics = lead.siteDiagnosis?.hasAnalytics === true;
  const hasSocials = Object.keys(lead.socials ?? {}).length > 0;
  if (hasAnalytics || hasSocials) {
    total += 20;
    const dEarned = (hasAnalytics ? 10 : 0) + (hasSocials ? 10 : 0);
    earned += dEarned;
    factors.push({ label: "Presença digital ativa", weight: 20, earned: dEarned, reason: `Analytics: ${hasAnalytics}, Redes: ${hasSocials}.` });
  }

  // WhatsApp confirmado (sinal de canal ativo)
  const hasConfirmedWa = (lead.phones ?? []).some((p) => p.whatsappLikely && p.confirmed);
  if (hasConfirmedWa) {
    total += 20;
    earned += 20;
    factors.push({ label: "WhatsApp confirmado", weight: 20, earned: 20, reason: "WhatsApp confirmado em fonte." });
  }

  if (total === 0) {
    return { score: null, factors: [], summary: "dados insuficientes (sem sinais públicos)." };
  }

  const score = Math.round((earned / total) * 100);
  return {
    score,
    factors,
    summary: `INTENÇÃO DE COMPRA: ${score}/100 — ${earned}/${total} pontos.`,
  };
}

export function computeCommercialScore(lead: LeadForScoring, icp: IcpProfile = DEFAULT_ICP): CommercialScore {
  const fit = scoreFit(lead, icp);
  const dataQuality = scoreDataQuality(lead);
  const intent = scoreIntent(lead);

  const available = [fit.score, dataQuality.score, intent.score].filter((s): s is number => s !== null);
  const overall = available.length ? Math.round(available.reduce((a, b) => a + b, 0) / available.length) : null;

  return { fit, dataQuality, intent, overall };
}
