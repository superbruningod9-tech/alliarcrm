# Central de Integrações — operação e configuração

Documento da frente de Integrações. Nenhuma migration deste diretório foi aplicada
automaticamente; revise e execute no Supabase SQL Editor com autorização.

## Variáveis de ambiente (somente servidor)

| Variável                               | Uso                                          | Observação                                                        |
| -------------------------------------- | -------------------------------------------- | ----------------------------------------------------------------- |
| `INTEGRATION_ENCRYPTION_SECRET`        | Cifra AES-256-GCM dos tokens de checkout     | Base64 de exatamente 32 bytes. Sem ela, salvar token é bloqueado. |
| `META_APP_SECRET`                      | Valida `X-Hub-Signature-256` do webhook Meta | Obrigatório para receber leads.                                   |
| `META_VERIFY_TOKEN`                    | Responde ao desafio `hub.verify_token`       | Obrigatório para assinar o webhook na Meta.                       |
| `META_PAGE_ACCESS_TOKEN`               | Lê os campos do lead na Graph API            | Sem ele, o evento é registrado como erro de configuração.         |
| `WHATSAPP_API_KEY` + `LOVABLE_API_KEY` | Envio/recebimento WhatsApp Cloud via gateway | Sem ambos, envio de teste fica desabilitado.                      |
| `MERCADOPAGO_ACCESS_TOKEN`             | Consulta pagamento na API do Mercado Pago    | Opcional. Sem ele, webhook MP com só `data.id` não pode ser confirmado sem inventar valor. |

Gere a chave de criptografia com:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Nunca versione valores reais. Segredos antigos que estavam no bundle devem ser
rotacionados nos respectivos provedores (Kiwify, Hotmart, Asaas, Stripe, Mercado Pago,
Meta) — a rotação é externa e não foi executada por esta frente.

## Migration

`supabase/migrations/20261201_integrations_central.sql` cria, de forma aditiva:

- `integration_settings` — configuração por `(tenant_id, provider)` e segredo cifrado.
- `integration_webhook_events` — histórico real com unicidade
  `(tenant_id, provider, external_event_id)` para idempotência.

RLS habilitado sem policies: apenas `service_role` acessa. A UI lê por server functions
autenticadas que validam `is_member` / `is_tenant_admin`.

## Endpoints

- `POST /api/public/webhooks/payment?t=<tenant>&gateway=<kiwify|hotmart|asaas|stripe|mercadopago>`
  - Exige integração configurada para o tenant; caso contrário, `503`.
  - Valida assinatura por provedor antes de qualquer escrita.
  - Rejeita payload sem valor; não inventa montante nem moeda.
  - Idempotente por evento externo; eventos não aprovados são registrados como `ignored`.
- `GET/POST /api/public/webhooks/meta-ads`
  - GET usa `META_VERIFY_TOKEN` do ambiente.
  - POST valida HMAC, resolve o tenant pelo `page_id` cadastrado e deduplica por `leadgen_id`.
  - Campos do lead vêm da Graph API; sem token, evento fica como erro de configuração.
- `POST /api/public/whatsapp/webhook` — inalterado (HMAC do gateway Lovable).

## Limitações conhecidas (honestas)

- Mercado Pago envia apenas o id no webhook; a leitura do pagamento exige access token
  da API (`MERCADOPAGO_ACCESS_TOKEN`). Com token, o backend consulta `/v1/payments/{id}`
  e só aprova se o status retornado for `approved`. Sem token, o evento é registrado
  como erro `valor_ausente` (sem inventar aprovação/valor).
- Google Ads não possui rota nem implementação; a UI informa os requisitos.
- Evolution API e Z-API não estão conectadas.
- Não há reprocessamento automático de eventos com erro; o histórico permite inspeção.

## Testes

`src/test/integrations-security.test.ts` cobre assinatura Stripe/Kiwify/Mercado Pago/Meta,
normalização de eventos (sem valores inventados), moeda e redaction de payload.
