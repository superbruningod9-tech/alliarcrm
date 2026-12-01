import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { runAi } from "./ai.server";
import { getCompanyData } from "./b2b.server";
import { enrichSingleLead } from "./discovery/enrichment";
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

    return { findings, answer, error };
  });
