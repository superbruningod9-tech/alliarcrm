import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { runAi } from "./ai.server";
import { getCompanyData } from "./b2b.server";
import { enrichSingleLead } from "./discovery/enrichment";
import { computeCommercialScore, type CommercialScore, type LeadForScoring } from "./discovery/commercial-score";
import type { MasterLead } from "./discovery/types";

const companyInput = z.object({
  name: z.string().max(200).optional(),
  cnpj: z.string().max(20).optional(),
  domain: z.string().max(300).optional(),
  city: z.string().max(100).optional(),
});

const RESEARCH_SYSTEM = [
  "Você é o Assistente de Pesquisa B2B da Alliar CRM.",
  "Você receberá um bloco de contexto contendo dados REAIS coletados publicamente pela Alliar (crawler de site com sitemap/links internos, Receita Federal via BrasilAPI, OpenStreetMap/Nominatim e Google Places quando disponíveis).",
  "Nunca invente informações. Se um dado não estiver no contexto, retorne null.",
  "Diferencie claramente o que foi encontrado de o que foi validado (2+ fontes) ou não verificado.",
  "Não afirme que e-mail, telefone ou WhatsApp está confirmado sem evidência.",
  "Responda em português do Brasil, de forma objetiva e comercialmente útil.",
  "Responda em JSON válido com exatamente estes campos: nomeEmpresa, nomeFantasia, cnpj, site, emails, whatsapp, phones, socials, atividades, fonteDosDados.",
].join(" ");

const TERMS_SYSTEM = [
  "Você é o assistente de prospecção B2B da Alliar CRM.",
  "Sua tarefa é expandir um segmento de mercado em um conjunto AMPLO e REALISTA de termos de busca para encontrar o máximo de empresas do mesmo segmento.",
  "Retorne APENAS um array JSON de strings com ATÉ 30 termos, sem repetições, cobrindo: sinônimos diretos, variações regionais e comerciais, especialidades do segmento, categorias relacionadas, termos que as próprias empresas usam em seus sites e formas alternativas de descrever os mesmos serviços.",
  "Exemplo para 'clínica odontológica': consultório odontológico, centro odontológico, odontologia especializada, clínica de saúde bucal, implantodontia, ortodontia, odontopediatria, prótese dentária, endodontia, radiologia odontológica.",
  "Nunca invente empresas, contatos ou dados. Não inclua termos de outros segmentos. Resposta sem texto adicional.",
].join(" ");

const INTENT_SYSTEM = [
  "Você é o assistente de configuração de pesquisas B2B da Alliar CRM.",
  "Interprete a descrição livre do usuário e preencha os filtros da pesquisa B2B.",
  "Retorne APENAS um objeto JSON válido com as chaves: niches (array de strings), terms (array de strings), city (string ou null), state (sigla ou null), radiusKm (número ou null), contactPriority (array entre 'telefone','email','whatsapp','site'), qualityMin (número 0-100 ou null), notes (string).",
  "Use null quando não houver informação suficiente. Não invente cidade, estado ou raio.",
  "Resposta sem texto adicional.",
].join(" ");

interface B2BQualitativeInsights {
  doresProvaveis: string[];
  tecnologiasSugeridas: string[];
  maturidade: string | null;
  resumo: string;
  fonteDosDados: string;
}

function parseJsonObject(text: string): Record<string, unknown> | null {
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    const parsed: unknown = JSON.parse(match[0]);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function parseJsonStringArray(text: string): string[] {
  const match = text.match(/\[[\s\S]*\]/);
  if (!match) return [];
  try {
    const parsed: unknown = JSON.parse(match[0]);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x): x is string => typeof x === "string" && x.trim().length > 1)
      .slice(0, 32);
  } catch {
    return [];
  }
}

/** Sugere termos de busca relacionados ao segmento (IA existente do CRM, sem custo extra). */
export const suggestB2BSearchTerms = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        niche: z.string().min(2).max(120),
        city: z.string().max(100).optional(),
        terms: z.array(z.string().max(120)).max(80).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    try {
      const text = await runAi(TERMS_SYSTEM, [
        {
          role: "user",
          content: `Segmento: ${data.niche}\nCidade: ${data.city ?? "não informada"}\nTermos já considerados: ${(data.terms ?? []).join(", ") || "nenhum"}`,
        },
      ]);
      const terms = [...new Set([...parseJsonStringArray(text), ...(data.terms ?? [])])].slice(
        0,
        40,
      );
      return { terms, error: null as string | null };
    } catch (e) {
      return {
        terms: [] as string[],
        error: e instanceof Error ? e.message : "Falha ao sugerir termos",
      };
    }
  });

/** Interpreta uma descrição livre e devolve uma prévia dos filtros B2B para confirmação do usuário. */
export const interpretB2BSearchIntent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({ text: z.string().min(5).max(1000), city: z.string().max(100).optional() })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const empty = {
      niches: [] as string[],
      terms: [] as string[],
      city: null as string | null,
      state: null as string | null,
      radiusKm: null as number | null,
      contactPriority: [] as string[],
      qualityMin: null as number | null,
      notes: "",
    };
    try {
      const text = await runAi(INTENT_SYSTEM, [
        {
          role: "user",
          content: `Solicitação: ${data.text}\nCidade atual: ${data.city ?? "não informada"}`,
        },
      ]);
      const obj = parseJsonObject(text);
      if (!obj) return { ...empty, error: "Não foi possível interpretar a solicitação." };
      const list = (key: string) =>
        Array.isArray(obj[key])
          ? (obj[key] as unknown[])
              .filter((x): x is string => typeof x === "string")
              .map((s) => s.trim())
              .filter(Boolean)
              .slice(0, 8)
          : [];
      return {
        niches: list("niches"),
        terms: list("terms"),
        city: typeof obj["city"] === "string" && obj["city"].trim() ? obj["city"].trim() : null,
        state:
          typeof obj["state"] === "string" && obj["state"].trim().length === 2
            ? obj["state"].trim().toUpperCase()
            : null,
        radiusKm:
          typeof obj["radiusKm"] === "number" && obj["radiusKm"] >= 1 && obj["radiusKm"] <= 50
            ? obj["radiusKm"]
            : null,
        contactPriority: list("contactPriority").filter((s) =>
          ["telefone", "email", "whatsapp", "site"].includes(s),
        ),
        qualityMin:
          typeof obj["qualityMin"] === "number" &&
          obj["qualityMin"] >= 0 &&
          obj["qualityMin"] <= 100
            ? obj["qualityMin"]
            : null,
        notes: typeof obj["notes"] === "string" ? obj["notes"].slice(0, 300) : "",
        error: null as string | null,
      };
    } catch (e) {
      return {
        ...empty,
        error: e instanceof Error ? e.message : "Falha ao interpretar a solicitação",
      };
    }
  });

const REGIONS_SYSTEM = [
  "Você é o assistente de expansão geográfica B2B da Alliar CRM.",
  "Retorne APENAS um array JSON de strings com ATÉ 10 nomes de bairros ou regiões administrativas REAIS e conhecidos da cidade informada, próximos ao centro quando fizer sentido.",
  "Não invente nomes: se não conhecer a cidade, retorne []. Sem texto adicional.",
].join(" ");

const DIAGNOSIS_SYSTEM = [
  "Você é o analista de prospecção B2B da Alliar CRM.",
  "Você recebe estatísticas REAIS de uma pesquisa (número de empresas, fontes, duplicatas, raio, termos).",
  "Em até 5 frases curtas em português do Brasil, explique por que o resultado foi pequeno ou grande e recomende próximos passos concretos: termos adicionais, bairros, raio, uso do enriquecimento.",
  "Nunca invente números, empresas ou dados que não estejam no contexto. Sem formatação Markdown.",
].join(" ");

const B2B_QA_SYSTEM = [
  "Você é o Copiloto B2B da Alliar CRM, especialista em prospecção de empresas no Brasil.",
  "Responda em português do Brasil, de forma prática e objetiva, sobre: termos de busca para um segmento, bairros próximos ainda não pesquisados, como encontrar empresas semelhantes, como melhorar a qualidade dos leads e por que uma pesquisa encontrou poucas empresas.",
  "Use somente o contexto informado. Não invente empresas, contatos ou números. Se não souber, diga que não há informação suficiente.",
].join(" ");

const QUALITATIVE_SYSTEM = [
  "Você é o analista de profundidade B2B da Alliar CRM.",
  "Você recebe um bloco de contexto com dados REAIS coletados sobre uma empresa (site, CNPJ, redes, WhatsApp, telefonia, diagnosticos, sinais de mercado).",
  "Nunca invente fatos. Com base APENAS nos dados reais fornecidos, identifique sinais qualitativos comuns no setor e na fase de crescimento da empresa.",
  "Retorne APENAS um objeto JSON válido com exatamente estes campos: doresProvaveis (array de strings), tecnologiasSugeridas (array de strings), maturidade (string: 'iniciante' | 'crescimento' | 'maduro'), resumo (string curta com a leitura qualitativa), fonteDosDados (string).",
  "Responda em português do Brasil. Resposta sem texto adicional.",
].join(" ");

/** Sugere bairros reais da cidade para expandir a varredura (confirmação do usuário antes do uso). */
export const suggestB2BRegions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({ city: z.string().min(2).max(100), niche: z.string().max(120).optional() })
      .parse(input),
  )
  .handler(async ({ data }) => {
    try {
      const text = await runAi(REGIONS_SYSTEM, [
        {
          role: "user",
          content: `Cidade: ${data.city}\nSegmento: ${data.niche ?? "não informado"}`,
        },
      ]);
      const regions = [
        ...new Set([...parseJsonStringArray(text), ...(data.niche ? [data.niche] : [])]),
      ].slice(0, 10);
      return { regions, error: null as string | null };
    } catch (e) {
      return {
        regions: [] as string[],
        error: e instanceof Error ? e.message : "Falha ao sugerir regiões",
      };
    }
  });

/** Diagnóstico explicável de uma pesquisa, baseado apenas nas estatísticas reais. */
export const diagnoseB2BSearch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        city: z.string().max(100),
        niche: z.string().max(200),
        leadCount: z.number().int().min(0),
        radiusKm: z.number().min(0).max(200),
        terms: z.array(z.string().max(120)).max(40).default([]),
        stats: z
          .object({
            raw: z.number().int().min(0).optional(),
            duplicates: z.number().int().min(0).optional(),
            cells: z.number().int().min(0).optional(),
            pending: z.number().int().min(0).optional(),
            osm: z.number().int().min(0).optional(),
            google: z.number().int().min(0).optional(),
            receita: z.number().int().min(0).optional(),
          })
          .default({}),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    try {
      const text = await runAi(DIAGNOSIS_SYSTEM, [
        {
          role: "user",
          content: `Cidade: ${data.city}\nSegmento: ${data.niche}\nRaio atual: ${data.radiusKm} km\nEmpresas consolidadas: ${data.leadCount}\nRegistros brutos: ${data.stats.raw ?? "não informado"}\nDuplicatas ignoradas: ${data.stats.duplicates ?? "não informado"}\nCélulas pesquisadas: ${data.stats.cells ?? "não informado"}\nCélulas pendentes: ${data.stats.pending ?? "não informado"}\nOSM: ${data.stats.osm ?? 0} · Google: ${data.stats.google ?? 0} · Receita: ${data.stats.receita ?? 0}\nTermos usados: ${data.terms.slice(0, 12).join(", ") || "nenhum"}`,
        },
      ]);
      return { text, error: null as string | null };
    } catch (e) {
      return { text: "", error: e instanceof Error ? e.message : "Falha ao analisar a pesquisa" };
    }
  });

/** Respostas B2B do Copiloto usando a IA do CRM (sem BYOK e sem API paga adicional). */
export const answerB2BQuestion = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({ question: z.string().min(3).max(1000), context: z.string().max(2000).default("") })
      .parse(input),
  )
  .handler(async ({ data }) => {
    try {
      const text = await runAi(B2B_QA_SYSTEM, [
        {
          role: "user",
          content: `${data.context ? `Contexto: ${data.context}\n` : ""}Pergunta: ${data.question}`,
        },
      ]);
      return { text, error: null as string | null };
    } catch (e) {
      return { text: "", error: e instanceof Error ? e.message : "Falha ao responder" };
    }
  });

/**
 * Pesquisa real de dados de uma empresa com IA (Copilot B2B):
 * - Reúne dados via getCompanyData (BrasilAPI + crawler profundo SSRF-safe).
 * - Executa deep enrichment via enrichSingleLead (crawler multi-rota + CNPJ).
 * - Gera síntese com IA baseada apenas nos dados reais coletados.
 * - Nunca fabrica informações: campos ausentes viram null.
 */
export const researchCompany = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        tenantId: z.string().uuid(),
        company: companyInput,
        question: z.string().max(1000).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const company = data.company ?? {};
    const domain = company.domain
      ? /^https?:\/\//i.test(company.domain)
        ? company.domain
        : `https://${company.domain}`
      : undefined;

    const companyData = await getCompanyData(
      company.cnpj,
      domain ?? undefined,
      company.name,
      company.city,
    );

    let enriched: MasterLead | null = null;
    if (company.cnpj || company.domain) {
      try {
        const lead = {
          key: `research:${domain ?? company.cnpj ?? company.name ?? "empresa"}`,
          name: company.name ?? "Empresa",
          categories: company.cnpj ? ["empresa"] : [],
          phones: [],
          emails: [],
          socials: {},
          reviews: [],
          sources: [],
          fieldSources: {},
          triggers: [],
          score: 0,
          ...(company.cnpj ? { cnpj: company.cnpj } : {}),
          ...(company.domain ? { website: domain ?? company.domain } : {}),
          ...(company.city ? { city: company.city } : {}),
        } as MasterLead;
        enriched = await enrichSingleLead(lead, { forceRefresh: true }, fetch);
      } catch (e) {
        console.warn("[researchCompany] Deep enrichment falhou; usando dados coletados:", e);
      }
    }

    const findings = {
      companyName:
        enriched?.fiscal?.nomeFantasia ||
        enriched?.fiscal?.razaoSocial ||
        companyData?.fiscal?.nomeFantasia ||
        companyData?.fiscal?.razaoSocial ||
        company.name ||
        "Não identificada",
      cnpj: enriched?.cnpj || companyData?.fiscal?.cnpj || company.cnpj || null,
      website: enriched?.website || companyData?.website || domain || null,
      phones: enriched?.phones?.length
        ? enriched.phones.map((p) => p.e164)
        : companyData?.phones || [],
      whatsapp: enriched?.contactChannels?.whatsapp || companyData?.whatsapp || null,
      email: enriched?.emails?.[0]?.value || enriched?.fiscal?.email || companyData?.email || null,
      socials: enriched?.socials || companyData?.socials || {},
      qsa: enriched?.fiscal?.socios || companyData?.qsa || null,
      site: enriched?.siteDiagnosis || companyData?.siteDiagnosis || null,
      cnae:
        enriched?.fiscal?.cnaePrincipal?.description ||
        companyData?.fiscal?.cnaePrincipal?.description ||
        null,
      porte: enriched?.fiscal?.porte || companyData?.fiscal?.porte || null,
    };

    let answer: string | null = null;
    let error: string | null = null;
    let insights: B2BQualitativeInsights | null = null;
    let insightsError: string | null = null;
    try {
      const contextJson = JSON.stringify(findings);
      const aiResponse = await runAi(RESEARCH_SYSTEM, [
        {
          role: "user",
          content: `${contextJson}${
            data.question
              ? `\n\nPergunta do usuário: ${data.question}`
              : "\n\nResuma as informações encontradas para o usuário final."
          }`,
        },
      ]);
      answer = aiResponse;
    } catch (e) {
      error = e instanceof Error ? e.message : "Falha ao pesquisar dados com IA";
      console.warn("[researchCompany] IA indisponível:", error);
    }

    // Deep enrichment (qualitativo): síntese IA sobre os dados REAIS coletados.
    try {
      const qualResponse = await runAi(QUALITATIVE_SYSTEM, [
        { role: "user", content: JSON.stringify(findings) },
      ]);
      const qual = parseJsonObject(qualResponse);
      if (qual) {
        insights = {
          doresProvaveis: Array.isArray(qual["doresProvaveis"])
            ? ((qual["doresProvaveis"] as unknown[]) ?? []).filter((x): x is string => typeof x === "string")
            : [],
          tecnologiasSugeridas: Array.isArray(qual["tecnologiasSugeridas"])
            ? ((qual["tecnologiasSugeridas"] as unknown[]) ?? []).filter((x): x is string => typeof x === "string")
            : [],
          maturidade: typeof qual["maturidade"] === "string" ? (qual["maturidade"] as string) : null,
          resumo: typeof qual["resumo"] === "string" ? (qual["resumo"] as string).slice(0, 600) : "",
          fonteDosDados: typeof qual["fonteDosDados"] === "string" ? (qual["fonteDosDados"] as string) : "coletado",
        } as B2BQualitativeInsights;
      }
    } catch (e) {
      insightsError = e instanceof Error ? e.message : "Falha ao gerar insights qualitativos";
      console.warn("[researchCompany] Insights qualitativos indisponíveis:", insightsError);
    }

    return { findings, insights, answer, error, insightsError };
  });

/**
 * Qualificação B2B de empresa/lead (fit × qualidade de dados × intenção) com
 * recomendação de prospecção. Base determinística (computeCommercialScore) — os
 * scores ausentes viram null e a recomendação nunca inventa sinais.
 */
export const qualifyB2BLead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ context: z.string().min(2).max(8000) }).parse(input),
  )
  .handler(async ({ data }) => {
    try {
      const parsed = JSON.parse(data.context) as Record<string, unknown>;
      const lead: LeadForScoring = {
        ...(typeof parsed["name"] === "string" ? { name: parsed["name"] } : {}),
        ...(typeof parsed["cnpj"] === "string" ? { cnpj: parsed["cnpj"] } : {}),
        ...(typeof parsed["website"] === "string" ? { website: parsed["website"] } : {}),
        ...(Array.isArray(parsed["phones"]) ? { phones: parsed["phones"] as LeadForScoring["phones"] } : {}),
        ...(Array.isArray(parsed["emails"]) ? { emails: parsed["emails"] as LeadForScoring["emails"] } : {}),
        ...(parsed["socials"] && typeof parsed["socials"] === "object"
          ? { socials: parsed["socials"] as Record<string, string> }
          : {}),
        ...(parsed["completeness"] && typeof parsed["completeness"] === "object"
          ? { completeness: parsed["completeness"] as LeadForScoring["completeness"] }
          : {}),
        ...(Array.isArray(parsed["triggers"]) ? { triggers: parsed["triggers"] as string[] } : {}),
        ...(Array.isArray(parsed["serviceOpportunities"])
          ? { serviceOpportunities: parsed["serviceOpportunities"] as string[] }
          : {}),
        ...(parsed["siteDiagnosis"] && typeof parsed["siteDiagnosis"] === "object"
          ? { siteDiagnosis: parsed["siteDiagnosis"] as LeadForScoring["siteDiagnosis"] }
          : {}),
        ...(parsed["fiscal"] && typeof parsed["fiscal"] === "object"
          ? { fiscal: parsed["fiscal"] as LeadForScoring["fiscal"] }
          : {}),
        ...(typeof parsed["lastEnrichedAt"] === "string" ? { lastEnrichedAt: parsed["lastEnrichedAt"] } : {}),
      } as LeadForScoring;

      const qualification: CommercialScore = computeCommercialScore(lead);
      const fitScore = qualification.fit.score;
      const intentScore = qualification.intent.score;

      let recommendation = "";
      if (fitScore === null) {
        recommendation =
          "Qualificação comercial indisponível: contexto de segmento/ICP insuficiente para avaliar fit.";
      } else if ((fitScore ?? 0) >= 70 && (intentScore ?? 0) >= 40) {
        recommendation = `Lead qualificado para prospecção prioritária (fit ${fitScore}/100, intenção ${intentScore}/100).`;
      } else {
        recommendation = `Lead com fit ${fitScore}/100 — registrar em prospecção conforme ICP (intenção ${intentScore ?? "n/a"}/100).`;
      }

      return { qualification, recommendation, error: null as string | null };
    } catch (e) {
      return {
        qualification: null,
        recommendation: "",
        error: e instanceof Error ? e.message : "Falha ao qualificar lead B2B",
      };
    }
  });
