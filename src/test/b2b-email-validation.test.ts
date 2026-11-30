import { describe, expect, it } from "vitest";
import {
  validateEmail,
  validateSyntax,
  normalizeEmail,
  suggestInstitutionalEmails,
  validateEmailsBatch,
} from "../lib/discovery/email-validation";

describe("Email validation", () => {
  it("valida sintaxe corretamente", () => {
    expect(validateSyntax("contato@empresa.com.br")).toBe(true);
    expect(validateSyntax("invalido")).toBe(false);
    expect(validateSyntax("a@b")).toBe(false);
    expect(validateSyntax("a@@b.com")).toBe(false);
    expect(validateSyntax("")).toBe(false);
  });

  it("normaliza e-mail", () => {
    expect(normalizeEmail("  Contato@Empresa.COM  ")).toBe("contato@empresa.com");
    expect(normalizeEmail("mailto:x@y.com")).toBe("x@y.com");
  });

  it("classifica genérico e pessoal", async () => {
    const generic = await validateEmail("contato@empresa.com.br");
    expect(generic.isGeneric).toBe(true);
    expect(generic.status).toBe("generico");

    const personal = await validateEmail("joao@gmail.com");
    expect(personal.isPersonal).toBe(true);
    expect(personal.status).toBe("pessoal");
  });

  it("rejeita sintaxe inválida com status sintaxe_invalida", async () => {
    const r = await validateEmail("nao-e-email");
    expect(r.status).toBe("sintaxe_invalida");
    expect(r.syntaxValid).toBe(false);
  });

  it("sugere e-mails institucionais sem afirmar existência", () => {
    const sug = suggestInstitutionalEmails("empresa.com.br");
    expect(sug.length).toBeGreaterThan(0);
    expect(sug.some((s) => s.email === "contato@empresa.com.br")).toBe(true);
    expect(sug.every((s) => s.confidence === "sugestao")).toBe(true);
  });

  it("não sugere para domínio inválido", () => {
    expect(suggestInstitutionalEmails("invalido")).toEqual([]);
  });

  it("valida em lote", async () => {
    const res = await validateEmailsBatch(["a@b.com", "invalido", "c@d.com.br"]);
    expect(res).toHaveLength(3);
    expect(res[1]?.status).toBe("sintaxe_invalida");
  });

  it("status inconclusivo quando MX não confirmado (ambiente browser)", async () => {
    // Em jsdom, resolveMx retorna [] → inconclusivo, não inválido
    const r = await validateEmail("x@empresa-inexistente-xyz.com.br");
    expect(["inconclusivo", "mx_encontrado", "generico"]).toContain(r.status);
  });
});
