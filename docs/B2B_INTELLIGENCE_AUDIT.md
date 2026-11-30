# Auditoria — B2B Intelligence (IA 2)

Branch: feat/b2b-intelligence
Base: 9acd518

## Recursos existentes (preservados)
- Enriquecimento CNPJ unificado: `src/lib/discovery/open-cnpj.ts` (`lookupCnpjUnified`) — BrasilAPI + OpenCNPJ + ReceitaWS com fallback, cache, rate limit, divergências.
- Crawler: `src/lib/discovery/crawler.ts` — site diagnosis, tecnologias, WhatsApp link, formulários.
- Scoring base: `src/lib/discovery/scoring.ts` (`calculateLeadScores`).
- Merge/smart-update: `src/lib/discovery/merge.ts`, `smart-update.ts` — proveniência, conflicts, manual overrides.
- Deduplicação: `src/lib/discovery/deduplication.ts`.
- Completeness: `calculateCompleteness` em `enrichment.ts`.
- Proveniência: `FieldMeta`, `provenance`, `qualityStatus` em types.
- Geocodificação: `lookup.ts` (Google Places, Nominatim, IBGE).
- Telefones: `phone.ts` (`normalizeBrPhone`, whatsappLikely).
- CNPJ discovery: `cnpj-discovery.ts`.

## Implementado nesta branch (novos módulos)
1. `src/lib/discovery/email-validation.ts` — validação sintática, DNS/MX, classificação (genérico/pessoal/inválido/inconclusivo), sugestões institucionais (sem afirmar existência), batch.
2. `src/lib/discovery/whatsapp-classification.ts` — status honesto (nao_verificado, formato_valido, wa_me_geravel, confirmado_fonte, inconclusivo, invalido), verificação real via provider configurado (env), sem custo por padrão.
3. `src/lib/discovery/commercial-score.ts` — scores explicáveis (FIT, QUALIDADE, INTENÇÃO) + overall, com fatores e motivos. Retorna null quando dados insuficientes.
4. `src/lib/discovery/freshness.ts` — indicadores de frescor (recente/verificar/desatualizado/nunca_verificado), shouldReEnrich, selectFieldsToRefresh.
5. `src/lib/discovery/change-history.ts` — histórico de mudanças (valor anterior/novo, data, fonte, motivo), diffAndRecord, sem sobrescrever.
6. `supabase/migrations/20261130_b2b_lead_history.sql` — migration documentada (NÃO executada).

## Testes adicionados
- b2b-email-validation.test.ts (8)
- b2b-whatsapp-classification.test.ts (8)
- b2b-commercial-score.test.ts (6)
- b2b-freshness.test.ts (7)
- b2b-change-history.test.ts (4)

## Fontes reais utilizadas
- DNS/MX (Node dns) — gratuito, sem API key.
- Heurísticas de classificação (genérico/pessoal) — sem custo.
- Providers opcionais de WhatsApp — desativados por padrão (env).

## Dados: real vs inferido vs não verificado
- Real: CNPJ, razão social, CNAE, sócios, endereço (fontes oficiais).
- Inferido: whatsappLikely (heurística de formato), score (cálculo), sugestões de e-mail.
- Não verificado: existência de caixa postal, WhatsApp real (sem provider configurado).

## Pendente
- Integração dos novos módulos na UI (depende da IA de descoberta).
- Persistência do histórico (migration não executada).
- Sinais de compra (vagas, anúncios) — requer fontes com API estável.
- Exportação completa com todas as colunas (extend CSV existente).
- Tags/anotações (pode usar pipeline existente).

## Limitações conhecidas
- DNS/MX pode ser bloqueado em alguns ambientes (retorna inconclusivo, não inválido).
- WhatsApp real não é verificado sem provider configurado (env).
- Score de intenção depende de sinais públicos coletados pelo crawler.
