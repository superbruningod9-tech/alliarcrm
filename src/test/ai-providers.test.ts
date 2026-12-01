import { describe, it, expect } from "vitest";
import { AI_MODELS, getAiModel } from "@/lib/ai/providers";
import { DEFAULT_AI_SETTINGS, resolveAiModel } from "@/lib/ai-settings";

describe("núcleo multi-provedor Alliar AI", () => {
  it("registra Groq Llama e Anthropic Claude com capacidades declaradas", () => {
    const groqLlama = AI_MODELS.find((m) => m.id === "groq/llama-3.3-70b-versatile");
    const groqFree = AI_MODELS.find((m) => m.provider === "groq" && m.id !== "groq/llama-3.3-70b-versatile");
    const claude = AI_MODELS.find((m) => m.provider === "anthropic");
    expect(groqLlama?.capabilities).toContain("chat");
    expect(groqFree?.notes).toContain("sem custo");
    expect(claude?.id).toContain("claude");
    expect(claude?.capabilities).toContain("tool-calling");
  });

  it("resolve modelo padrão por provedor", () => {
    expect(getAiModel("groq").id).toBe("groq/openai/gpt-oss-20b");
    expect(getAiModel("anthropic").id).toContain("claude");
  });

  it("resolve modelo por especialidade com fallback para o principal", () => {
    const settings = {
      ...DEFAULT_AI_SETTINGS,
      specialty: { ...DEFAULT_AI_SETTINGS.specialty, auditor: "groq/llama-3.3-70b-versatile" },
    };
    expect(resolveAiModel(settings, "auditor").provider).toBe("groq");
    expect(resolveAiModel(settings, "competitive").provider).toBe("lovable-gateway");
  });
});
