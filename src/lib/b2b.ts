import Papa from 'papaparse';
import { z } from 'zod';
import { normalizeBrPhone } from './discovery/phone';

export const b2bRow = z.object({ name: z.string().trim().min(1).max(200), company: z.string().max(200).default(''), domain: z.string().max(253).default(''), email: z.string().max(254).default(''), phone: z.string().max(80).default('') });
export type B2BRow = z.infer<typeof b2bRow>;

/** Payload corporativo rico (superset do CSV). Campos extras são opcionais. */
export const b2bCompany = b2bRow.extend({
  industry: z.string().max(120).default(''),
  employees: z.number().int().nonnegative().optional(),
  revenue: z.number().nonnegative().optional(),
  linkedin: z.string().max(300).default(''),
  website: z.string().max(300).default(''),
  city: z.string().max(120).default(''),
  state: z.string().max(80).default(''),
  country: z.string().max(80).default(''),
  foundedYear: z.number().int().min(1800).max(2200).optional(),
  description: z.string().max(2000).default(''),
  technologies: z.array(z.string().max(80)).max(100).default([]),
});
export type B2BCompany = z.infer<typeof b2bCompany>;

export function normalizeDomain(value: string) {
  const domain = value.trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0]?.replace(/^www\./, '') ?? '';
  if (!/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain) || domain.length > 253) throw Error(`Domínio inválido: ${value}`);
  return domain;
}
export const canManageB2B = (role: string | null | undefined) => role === 'admin';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;

export interface B2BCsvIssue {
  line: number;
  field?: string;
  message: string;
  severity: 'error' | 'warning';
}

export interface B2BCsvReport {
  rows: B2BCompany[];
  issues: B2BCsvIssue[];
  totalRows: number;
  validRows: number;
  invalidRows: number;
  duplicateRows: number;
}

export interface ParseB2BCsvOptions {
  /** Normaliza telefone (E.164) e e-mail; inválidos geram aviso. */
  normalizeContacts?: boolean;
  /** Ignora linhas repetidas (mesmo domínio ou nome+telefone). */
  dedupe?: boolean;
}

function rowKey(row: B2BRow): string {
  if (row.domain) return `d:${row.domain}`;
  return `n:${row.name.trim().toLowerCase()}|${row.phone.replace(/\D/g, '')}`;
}

/** Importação tolerante: devolve linhas válidas + relatório por linha, sem abortar o lote. */
export function parseB2BCsvReport(csv: string, options: ParseB2BCsvOptions = {}): B2BCsvReport {
  const normalizeContacts = options.normalizeContacts ?? true;
  const dedupe = options.dedupe ?? true;

  const parsed = Papa.parse<Record<string, string>>(csv, { header: true, skipEmptyLines: 'greedy', transformHeader: h => h.replace(/^\uFEFF/, '').trim().toLowerCase() });
  const fatal = parsed.errors.filter(error => error.code !== 'UndetectableDelimiter');
  if (fatal.length) throw Error(`CSV inválido: ${fatal[0]?.message}`);
  if (!parsed.data.length || parsed.data.length > 100) throw Error('Selecione um CSV com 1 a 100 linhas.');

  const rows: B2BCompany[] = [];
  const issues: B2BCsvIssue[] = [];
  const seen = new Set<string>();
  let invalidRows = 0;
  let duplicateRows = 0;

  parsed.data.forEach((r, i) => {
    const line = i + 2;
    const candidate = b2bRow.safeParse({
      name: r['name'] || r['nome'] || r['contact_name'] || r['company'] || r['empresa'] || r['company_name'],
      company: r['company'] || r['empresa'] || r['company_name'] || '',
      domain: r['domain'] || r['dominio'] || r['domínio'] || '',
      email: r['email'] || r['e-mail'] || '',
      phone: r['phone'] || r['telefone'] || '',
    });

    if (!candidate.success) {
      invalidRows++;
      issues.push({ line, field: 'name', message: 'nome obrigatório ou campo muito longo.', severity: 'error' });
      return;
    }

    const row = candidate.data;
    if (row.domain) {
      try {
        row.domain = normalizeDomain(row.domain);
      } catch (e) {
        invalidRows++;
        issues.push({ line, field: 'domain', message: e instanceof Error ? e.message : 'Domínio inválido.', severity: 'error' });
        return;
      }
    }

    if (normalizeContacts) {
      const rawPhone = row.phone.trim();
      if (rawPhone) {
        const phone = normalizeBrPhone(rawPhone);
        if (phone) row.phone = phone.e164;
        else issues.push({ line, field: 'phone', message: `Telefone "${rawPhone}" não reconhecido como número brasileiro — mantido como enviado.`, severity: 'warning' });
      }

      const rawEmail = row.email.trim().toLowerCase();
      if (rawEmail) {
        if (EMAIL_RE.test(rawEmail) && rawEmail.length <= 254) row.email = rawEmail;
        else {
          row.email = '';
          issues.push({ line, field: 'email', message: `E-mail "${rawEmail}" inválido — removido.`, severity: 'warning' });
        }
      }
    }

    if (dedupe) {
      const key = rowKey(row);
      if (seen.has(key)) {
        duplicateRows++;
        issues.push({ line, message: 'Linha duplicada no arquivo (mesmo domínio ou nome+telefone) — ignorada.', severity: 'warning' });
        return;
      }
      seen.add(key);
    }

    rows.push(b2bCompany.parse(row));
  });

  return {
    rows,
    issues,
    totalRows: parsed.data.length,
    validRows: rows.length,
    invalidRows,
    duplicateRows,
  };
}

/** Parser estrito legado (mantido para importações programáticas e testes). */
export function parseB2BCsv(csv: string): B2BRow[] {
  const report = parseB2BCsvReport(csv, { normalizeContacts: false, dedupe: false });
  const firstError = report.issues.find(issue => issue.severity === 'error');
  if (firstError) throw Error(firstError.line > 1 ? `Linha ${firstError.line}: ${firstError.message}` : firstError.message);
  // Mantém o contrato antigo: apenas as cinco colunas do CSV.
  return report.rows.map(row => b2bRow.parse(row));
}

export function exportB2BCsv(rows: B2BRow[]) { return Papa.unparse(rows, { escapeFormulae: true }); }
export function requireIndividualKey(key: string | null | undefined): string {
  if (!key) throw Error('Conecte sua própria conta Apollo nas configurações.');
  return key;
}
