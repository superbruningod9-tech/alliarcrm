import { describe, expect, it, beforeEach } from "vitest";
import {
  buildCopilotContext,
  buildCopilotSystemPrompt,
  clearPersistedMessages,
  describePendingAction,
  getStorageKey,
  loadPersistedMessages,
  parseCopilotOutput,
  prepareHistoryForModel,
  savePersistedMessages,
} from "../lib/copilot-tools";
import { buildAttachmentPromptBlock, parseDataUrl } from "../lib/copilot-attachments";
import type { Lead } from "../lib/store";

const SAMPLE_LEADS: Lead[] = [
  {
    id: "lead-1",
    name: "Dr. Carlos",
    company: "Clínica Sorriso",
    phone: "11999998888",
    cnpj: "12345678000199",
    value: 4000,
    stage: "proposta",
    temp: "quente",
    priority: "alta",
    owner: "Maria",
    lastContact: "2026-11-30T10:00:00Z",
    createdAt: "2026-11-28T10:00:00Z",
    updatedAt: "2026-11-30T10:00:00Z",
    timeline: [{ at: "2026-11-30T10:00:00Z", kind: "nota", text: "Pediu proposta PIX" }],
  },
  {
    id: "lead-2",
    name: "Ana Paula",
    company: "Odonto Center",
    phone: "11988887777",
    value: 2500,
    stage: "novo",
    temp: "morno",
    priority: "média",
    owner: "Maria",
    lastContact: "2026-11-29T10:00:00Z",
    createdAt: "2026-11-29T10:00:00Z",
    updatedAt: "2026-11-29T10:00:00Z",
    timeline: [],
  },
];

describe("copilot-tools", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("builds live screen context with selected lead and pipeline summary", () => {
    const ctx = buildCopilotContext({
      activePath: "/pipeline",
      tenantId: "tenant-1",
      tenantName: "Alliar Prime",
      structure: "equipe",
      userName: "Bruno",
      leads: SAMPLE_LEADS,
      selectedLeadId: "lead-1",
      activeFilters: { temp: "quente" },
    });

    expect(ctx.routeLabel).toBe("Funil de Vendas");
    expect(ctx.selectedLead?.id).toBe("lead-1");
    expect(ctx.selectedLead?.recentEvents).toHaveLength(1);
    expect(ctx.pipelineSummary.totalLeads).toBe(2);
    expect(ctx.pipelineSummary.totalValue).toBe(6500);
    expect(ctx.pipelineSummary.byStage).toEqual({ proposta: 1, novo: 1 });
    expect(ctx.activeFilters).toEqual({ temp: "quente" });
  });

  it("compacts long histories while preserving recent messages verbatim", () => {
    const longHistory = Array.from({ length: 22 }, (_, i) => ({
      role: (i % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
      content: `Mensagem ${i + 1}`,
    }));

    const { summary, recentMessages } = prepareHistoryForModel(longHistory, 14);
    expect(summary).toContain("Mensagem 1");
    expect(summary).toContain("Mensagem 8");
    expect(recentMessages).toHaveLength(14);
    expect(recentMessages[0]?.content).toBe("Mensagem 9");
    expect(recentMessages[13]?.content).toBe("Mensagem 22");
  });

  it("parses fenced JSON tool_calls and plain text with QUICK_REPLIES", () => {
    const toolOut = parseCopilotOutput(
      '```json\n{"tool_calls":[{"id":"c1","name":"search_leads","arguments":{"temp":"quente"}}]}\n```',
    );
    expect(toolOut.toolCalls).toHaveLength(1);
    expect(toolOut.toolCalls[0]?.name).toBe("search_leads");
    expect(toolOut.toolCalls[0]?.arguments).toEqual({ temp: "quente" });

    const textOut = parseCopilotOutput(
      'Você tem 1 lead quente em proposta.\nQUICK_REPLIES: ["Abrir ficha", "Enviar PIX"]',
    );
    expect(textOut.toolCalls).toHaveLength(0);
    expect(textOut.text).toBe("Você tem 1 lead quente em proposta.");
    expect(textOut.quickReplies).toEqual(["Abrir ficha", "Enviar PIX"]);
  });

  it("creates confirmation descriptors for mutating CRM tools", () => {
    const pending = describePendingAction(
      {
        id: "act-1",
        name: "update_lead",
        arguments: { leadId: "lead-1", patch: { stage: "ganho", value: 4500 } },
      },
      SAMPLE_LEADS,
    );
    expect(pending).not.toBeNull();
    expect(pending?.title).toContain("Dr. Carlos");
    expect(pending?.description).toContain("stage: ganho");
    expect(pending?.status).toBe("pending");
  });

  it("persists, loads, and clears conversation history per tenant and user", () => {
    const key = getStorageKey("t-1", "u-1");
    savePersistedMessages(key, [{ id: "1", sender: "user", text: "oi", timestamp: "10:00" }]);
    const loaded = loadPersistedMessages<{ id: string; text: string }>(key);
    expect(loaded).toHaveLength(1);
    expect(loaded?.[0]?.text).toBe("oi");

    clearPersistedMessages(key);
    expect(loadPersistedMessages(key)).toBeNull();
  });

  it("injects live context and tool instructions into system prompt", () => {
    const ctx = buildCopilotContext({
      activePath: "/prospeccao",
      tenantId: "t-1",
      tenantName: "Alliar",
      structure: "solo",
      userName: "Ana",
      leads: SAMPLE_LEADS,
      selectedLeadId: null,
    });
    const prompt = buildCopilotSystemPrompt(ctx, null);
    expect(prompt).toContain("Prospecção B2B");
    expect(prompt).toContain("search_leads");
    expect(prompt).toContain("batch_create_leads");
    expect(prompt).toContain("get_radar_opportunities");
    expect(prompt).toContain("NUNCA use respostas prontas");
  });

  it("creates confirmation descriptor for batch_create_leads", () => {
    const batch = describePendingAction(
      {
        id: "batch-1",
        name: "batch_create_leads",
        arguments: {
          leads: [
            { name: "Maria", company: "Clínica Alpha", phone: "11999990001" },
            { name: "João", company: "Clínica Beta", phone: "11999990002" },
          ],
        },
      },
      SAMPLE_LEADS,
    );
    expect(batch).not.toBeNull();
    expect(batch?.toolName).toBe("batch_create_leads");
    expect(batch?.title).toContain("2 lead(s)");
    expect(batch?.description).toContain("Maria");
    expect(batch?.description).toContain("João");
  });

  it("parses data URLs and builds attachment prompt blocks for text and media", () => {
    const parsed = parseDataUrl("data:image/jpeg;base64,abc123==");
    expect(parsed).toEqual({ mimeType: "image/jpeg", base64: "abc123==" });
    expect(parseDataUrl("not-a-data-url")).toBeNull();

    const block = buildAttachmentPromptBlock([
      {
        id: "1",
        name: "cartao.png",
        mimeType: "image/png",
        size: 1024,
        kind: "image",
        imageDataUrls: ["data:image/png;base64,AAA="],
      },
      {
        id: "2",
        name: "contatos.csv",
        mimeType: "text/csv",
        size: 100,
        kind: "text",
        extractedText: "nome,telefone\nCarlos,11999998888",
      },
    ]);
    expect(block).toContain("cartao.png");
    expect(block).toContain("create_lead/update_lead");
    expect(block).toContain("contatos.csv");
    expect(block).toContain("Carlos,11999998888");
  });
});
