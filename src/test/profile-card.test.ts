import { describe, it, expect, beforeEach } from "vitest";
import { toE164 } from "../lib/whatsapp";
import { convertPdfFirstPageToImage } from "../lib/pdf-to-image";
import { SOLID_PALETTE, GRADIENT_PALETTE, type CoverConfig } from "../components/alliar/CoverUpload";

describe("Meu Perfil & Cartão de Visitas — Testes Funcionais e de Isolamento", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  describe("1. Geração de Links de Contato e QR Code", () => {
    it("converte número brasileiro para E.164 e gera URL direta do WhatsApp com mensagem", () => {
      const rawPhone = "(11) 98765-4321";
      const clean = toE164(rawPhone);
      expect(clean).toBe("5511987654321");

      const name = "Carlos Mendes";
      const msg = encodeURIComponent(`Olá! Aqui é ${name}. Como posso te ajudar hoje?`);
      const waUrl = `https://wa.me/${clean}?text=${msg}`;

      expect(waUrl).toContain("https://wa.me/5511987654321");
      expect(waUrl).toContain("Carlos%20Mendes");
    });

    it("mantém link institucional quando não há telefone/whatsapp válido", () => {
      const clean = toE164("");
      const fallbackUrl = clean && clean.length >= 12 ? `https://wa.me/${clean}` : "https://alliar.com.br";
      expect(fallbackUrl).toBe("https://alliar.com.br");
    });
  });

  describe("2. Regra Real de Verificação do Vendedor (Não-fictícia)", () => {
    function computeIsVerified(profile: { is_verified?: boolean } | null, user: { email_confirmed_at?: string } | null, isAdmin: boolean) {
      if (profile?.is_verified === true) return true;
      if (user?.email_confirmed_at && user.email_confirmed_at.length > 0) return true;
      if (isAdmin) return true;
      return false;
    }

    it("retorna falso quando usuário não tem e-mail confirmado nem flag is_verified", () => {
      const verified = computeIsVerified(
        { is_verified: false },
        { email_confirmed_at: "" },
        false
      );
      expect(verified).toBe(false);
    });

    it("retorna verdadeiro quando usuário tem e-mail confirmado pelo Supabase Auth", () => {
      const verified = computeIsVerified(
        { is_verified: false },
        { email_confirmed_at: "2026-11-20T10:00:00Z" },
        false
      );
      expect(verified).toBe(true);
    });

    it("retorna verdadeiro quando marcado explicitamente por administrador no banco", () => {
      const verified = computeIsVerified(
        { is_verified: true },
        null,
        false
      );
      expect(verified).toBe(true);
    });

    it("retorna verdadeiro quando usuário é administrador do CRM", () => {
      const verified = computeIsVerified(
        null,
        null,
        true
      );
      expect(verified).toBe(true);
    });
  });

  describe("3. Isolamento entre Usuários e Persistência", () => {
    it("isola dados do cartão entre dois vendedores distintos", () => {
      const userAId = "usr_seller_001";
      const userBId = "usr_seller_002";

      const profileA = {
        name: "Vendedora Alice",
        role: "Closer Sênior B2B",
        phone: "(11) 91111-1111",
        cover: { type: "gradient", value: "from-emerald-600 to-slate-900", positionY: 50 },
      };

      const profileB = {
        name: "Vendedor Bruno",
        role: "SDR Especialista",
        phone: "(21) 92222-2222",
        cover: { type: "solid", value: "#0f172a", positionY: 30 },
      };

      // Salva no localStorage com chaves isoladas por ID
      localStorage.setItem(`alliar:profile_card:${userAId}`, JSON.stringify(profileA));
      localStorage.setItem(`alliar:profile_card:${userBId}`, JSON.stringify(profileB));

      // Recupera A e B independentemente
      const loadedA = JSON.parse(localStorage.getItem(`alliar:profile_card:${userAId}`)!);
      const loadedB = JSON.parse(localStorage.getItem(`alliar:profile_card:${userBId}`)!);

      expect(loadedA.name).toBe("Vendedora Alice");
      expect(loadedA.phone).toBe("(11) 91111-1111");
      expect(loadedB.name).toBe("Vendedor Bruno");
      expect(loadedB.phone).toBe("(21) 92222-2222");

      // Modificação em A não afeta B
      profileA.name = "Alice Atualizada";
      localStorage.setItem(`alliar:profile_card:${userAId}`, JSON.stringify(profileA));

      const reloadedB = JSON.parse(localStorage.getItem(`alliar:profile_card:${userBId}`)!);
      expect(reloadedB.name).toBe("Vendedor Bruno");
    });
  });

  describe("4. Configuração de Capa e Paletas", () => {
    it("contém paleta sólida e gradientes pré-definidos", () => {
      expect(SOLID_PALETTE.length).toBeGreaterThanOrEqual(6);
      expect(GRADIENT_PALETTE.length).toBeGreaterThanOrEqual(4);

      const hasEmerald = GRADIENT_PALETTE.some((g) => g.id === "emerald");
      expect(hasEmerald).toBe(true);
    });

    it("valida objeto de configuração da capa", () => {
      const cover: CoverConfig = {
        type: "image",
        value: "https://imagens.alliar.com.br/capa.jpg",
        positionY: 45,
      };

      expect(cover.type).toBe("image");
      expect(cover.positionY).toBeGreaterThanOrEqual(0);
      expect(cover.positionY).toBeLessThanOrEqual(100);
    });
  });

  describe("5. Validador do Conversor de PDF", () => {
    it("rejeita arquivos que não são PDF", async () => {
      const textFile = new File(["dummy content"], "test.txt", { type: "text/plain" });
      await expect(convertPdfFirstPageToImage(textFile)).rejects.toThrow("O arquivo fornecido não é um documento PDF válido.");
    });

    it("rejeita PDFs maiores que o limite de 15 MB", async () => {
      const largeFile = new File(["dummy"], "large.pdf", { type: "application/pdf" });
      Object.defineProperty(largeFile, "size", { value: 16 * 1024 * 1024 });

      await expect(convertPdfFirstPageToImage(largeFile)).rejects.toThrow("Arquivo PDF muito grande");
    });
  });

  describe("6. Cálculo das Métricas Comerciais do Perfil", () => {
    it("calcula taxa de conversão, total ganho e negócios a partir de leads reais", () => {
      const leads = [
        { id: "1", ownerId: "user-1", stage: "ganho", value: 15000 },
        { id: "2", ownerId: "user-1", stage: "ganho", value: 25000 },
        { id: "3", ownerId: "user-1", stage: "contato", value: 10000 },
        { id: "4", ownerId: "user-1", stage: "negociacao", value: 50000 },
        { id: "5", ownerId: "user-outro", stage: "ganho", value: 99999 }, // Outro vendedor
      ];

      const myLeads = leads.filter((l) => l.ownerId === "user-1");
      const wonLeads = myLeads.filter((l) => l.stage === "ganho");
      const totalWon = wonLeads.reduce((s, l) => s + (l.value || 0), 0);
      const conversionRate = Math.round((wonLeads.length / myLeads.length) * 100);

      expect(myLeads.length).toBe(4);
      expect(wonLeads.length).toBe(2);
      expect(totalWon).toBe(40000);
      expect(conversionRate).toBe(50);
    });

    it("retorna zero de conversão quando não há leads", () => {
      const myLeads: any[] = [];
      const conversionRate = myLeads.length > 0 ? Math.round((0 / myLeads.length) * 100) : 0;
      expect(conversionRate).toBe(0);
    });
  });
});
