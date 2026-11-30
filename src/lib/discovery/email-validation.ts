/**
 * Validação e classificação de e-mails B2B.
 *
 * - Validação sintática (RFC 5322 simplificada, suficiente para triagem).
 * - Validação de domínio/MX via DNS (Node dns), com fallback seguro.
 * - Classificação: público, genérico, pessoal, inválido, verificado, inconclusivo.
 * - Sugestões de e-mails institucionais (contato@, comercial@, ...) sem afirmar existência.
 *
 * NÃO usa SMTP probing nem serviços pagos. DNS/MX é a verificação mais profunda
 * feita sem custo e sem risco de bloqueio por provedores.
 */

export type EmailStatus =
  | "invalido"
  | "sintaxe_invalida"
  | "dominio_invalido"
  | "sem_mx"
  | "mx_encontrado"
  | "generico"
  | "pessoal"
  | "verificado"
  | "inconclusivo";

export interface EmailValidation {
  email: string;
  status: EmailStatus;
  syntaxValid: boolean;
  domain: string;
  mx: string[];
  isGeneric: boolean;
  isPersonal: boolean;
  confidence: number; // 0-100
  notes: string[];
}

const GENERIC_LOCALS = new Set([
  "contato", "contact", "comercial", "vendas", "sales", "atendimento", "suporte",
  "support", "info", "informacoes", "informacao", "oi", "ola", "hello", "hi",
  "admin", "administracao", "financeiro", "rh", "hr", "marketing", "sac",
  "ouvidoria", "noreply", "no-reply", "naoresponda", "help", "ajuda",
  "secretaria", "recepcao", "diretoria", "gerencia",
]);

const PERSONAL_DOMAINS = new Set([
  "gmail.com", "hotmail.com", "outlook.com", "yahoo.com", "yahoo.com.br",
  "live.com", "icloud.com", "me.com", "aol.com", "uol.com.br", "bol.com.br",
  "terra.com.br", "ig.com.br", "globo.com", "r7.com", "msn.com",
]);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase().replace(/^mailto:/, "");
}

export function validateSyntax(email: string): boolean {
  if (!email || email.length > 254) return false;
  if (!EMAIL_RE.test(email)) return false;
  const [local, domain] = email.split("@");
  if (!local || !domain) return false;
  if (local.length > 64) return false;
  if (local.startsWith(".") || local.endsWith(".") || local.includes("..")) return false;
  if (domain.startsWith(".") || domain.endsWith(".") || domain.includes("..")) return false;
  return true;
}

export function classifyLocal(local: string): { generic: boolean; personal: false } {
  const base = local.split("+")[0]?.split(".")[0] ?? local;
  return { generic: GENERIC_LOCALS.has(base.toLowerCase()), personal: false };
}

export function isPersonalDomain(domain: string): boolean {
  return PERSONAL_DOMAINS.has(domain.toLowerCase());
}

export async function resolveMx(domain: string): Promise<string[]> {
  // Node-only. Em ambiente browser retorna [].
  if (typeof window !== "undefined") return [];
  try {
    const dns = await import("node:dns/promises");
    const records = await dns.resolveMx(domain);
    return records
      .sort((a, b) => a.priority - b.priority)
      .map((r) => r.exchange.replace(/\.$/, ""))
      .filter(Boolean);
  } catch {
    return [];
  }
}

export async function validateEmail(email: string): Promise<EmailValidation> {
  const normalized = normalizeEmail(email);
  const notes: string[] = [];

  if (!normalized) {
    return {
      email: normalized,
      status: "invalido",
      syntaxValid: false,
      domain: "",
      mx: [],
      isGeneric: false,
      isPersonal: false,
      confidence: 0,
      notes: ["E-mail vazio."],
    };
  }

  const syntaxValid = validateSyntax(normalized);
  if (!syntaxValid) {
    return {
      email: normalized,
      status: "sintaxe_invalida",
      syntaxValid: false,
      domain: "",
      mx: [],
      isGeneric: false,
      isPersonal: false,
      confidence: 0,
      notes: ["Formato de e-mail inválido."],
    };
  }

  const parts = normalized.split("@");
  const local = parts[0] ?? "";
  const domain = parts[1] ?? "";
  const generic = classifyLocal(local).generic;
  const personal = isPersonalDomain(domain);

  let mx: string[] = [];
  try {
    mx = await resolveMx(domain);
  } catch {
    mx = [];
  }

  let status: EmailStatus;
  let confidence = 0;

  if (personal) {
    status = "pessoal";
    confidence = 40;
    notes.push("Domínio de e-mail pessoal (gmail, hotmail, etc.).");
  } else if (generic) {
    status = "generico";
    confidence = 55;
    notes.push("E-mail genérico (contato/comercial/etc.).");
    if (mx.length > 0) notes.push(`MX encontrado: ${mx[0]}.`);
    else notes.push("MX não confirmado (DNS indisponível ou sem registro) — classificação por padrão do local.");
  } else if (mx.length === 0) {
    status = "inconclusivo";
    confidence = 30;
    notes.push("Não foi possível confirmar MX do domínio (DNS indisponível ou sem registro).");
  } else {
    status = "mx_encontrado";
    confidence = 75;
    notes.push(`MX encontrado: ${mx[0]}.`);
  }

  return {
    email: normalized,
    status,
    syntaxValid: true,
    domain,
    mx,
    isGeneric: generic,
    isPersonal: personal,
    confidence,
    notes,
  };
}

export interface EmailSuggestion {
  email: string;
  label: string;
  confidence: "sugestao";
}

/**
 * Sugere e-mails institucionais comuns a partir do domínio.
 * NÃO afirma que existem — apenas sugestões para o vendedor tentar.
 */
export function suggestInstitutionalEmails(domain: string): EmailSuggestion[] {
  const d = domain.trim().toLowerCase();
  if (!d || !validateSyntax(`x@${d}`)) return [];
  const labels: Record<string, string> = {
    contato: "Contato geral",
    comercial: "Comercial",
    vendas: "Vendas",
    atendimento: "Atendimento",
    suporte: "Suporte",
    info: "Informações",
    financeiro: "Financeiro",
    rh: "Recursos Humanos",
  };
  return Object.entries(labels).map(([local, label]) => ({
    email: `${local}@${d}`,
    label,
    confidence: "sugestao",
  }));
}

export async function validateEmailsBatch(emails: string[]): Promise<EmailValidation[]> {
  // Limita concorrência para não sobrecarregar DNS.
  const results: EmailValidation[] = [];
  const concurrency = 5;
  let i = 0;
  async function worker() {
    while (i < emails.length) {
      const idx = i++;
      results[idx] = await validateEmail(emails[idx] ?? "");
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, emails.length) }, () => worker()));
  return results;
}
