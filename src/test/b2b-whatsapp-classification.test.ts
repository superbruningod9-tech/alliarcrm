import { describe, expect, it } from "vitest";
import { classifyPhone, classifyPhones, verifyWhatsAppReal } from "../lib/discovery/whatsapp-classification";

describe("WhatsApp classification", () => {
  it("classifica celular válido como formato_valido + wa_me_geravel", () => {
    const r = classifyPhone("(11) 99999-8888");
    expect(r.whatsappStatus).toBe("wa_me_geravel");
    expect(r.whatsappLikely).toBe(true);
    expect(r.waMeUrl).toContain("wa.me");
    expect(r.e164).toBe("+5511999998888");
  });

  it("não confirma WhatsApp apenas por DDD (heurística, não verificação)", () => {
    const r = classifyPhone("(11) 99999-8888");
    expect(r.confirmed).toBe(false);
    expect(r.whatsappStatus).not.toBe("confirmado_fonte");
  });

  it("marca 0800 como inválido", () => {
    const r = classifyPhone("0800 123 4567");
    expect(r.whatsappStatus).toBe("invalido");
    expect(r.waMeUrl).toBeNull();
  });

  it("linha fixa não é tratada como WhatsApp provável", () => {
    const r = classifyPhone("(11) 3333-4444");
    expect(r.type).toBe("landline");
    expect(r.whatsappLikely).toBe(false);
  });

  it("fonte confiável marca confirmado_fonte", () => {
    const r = classifyPhone("(11) 99999-8888", ["site"]);
    expect(r.confirmed).toBe(true);
    expect(r.whatsappStatus).toBe("confirmado_fonte");
  });

  it("telefone inválido retorna status invalido", () => {
    const r = classifyPhone("abc");
    expect(r.whatsappStatus).toBe("invalido");
    expect(r.e164).toBeNull();
  });

  it("classifyPhones mapeia lista", () => {
    const res = classifyPhones(["(11) 99999-8888", "(21) 8888-7777"]);
    expect(res).toHaveLength(2);
  });

  it("verifyWhatsAppReal retorna nao_verificado sem provider configurado", async () => {
    delete process.env["WHATSAPP_VERIFY_PROVIDER"];
    delete process.env["WHATSAPP_VERIFY_URL"];
    delete process.env["WHATSAPP_VERIFY_TOKEN"];
    const r = await verifyWhatsAppReal("(11) 99999-8888");
    expect(r.verified).toBe(false);
    expect(r.status).toBe("nao_verificado");
  });
});
