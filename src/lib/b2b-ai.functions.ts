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
