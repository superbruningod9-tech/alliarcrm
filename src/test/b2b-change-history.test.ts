import { describe, expect, it, beforeEach } from "vitest";
import { recordChange, getHistory, diffAndRecord, resetHistoryForTests } from "../lib/discovery/change-history";

describe("Change history", () => {
  beforeEach(() => resetHistoryForTests());

  it("registra e recupera mudanças", () => {
    recordChange({
      leadKey: "k1",
      field: "telefone",
      previousValue: "111",
      newValue: "222",
      detectedAt: new Date().toISOString(),
      source: "receita",
    });
    const h = getHistory("k1");
    expect(h).toHaveLength(1);
    expect(h[0]?.field).toBe("telefone");
  });

  it("evita duplicatas consecutivas idênticas", () => {
    const entry = {
      leadKey: "k1",
      field: "email" as const,
      previousValue: "a",
      newValue: "b",
      detectedAt: new Date().toISOString(),
      source: "site",
    };
    recordChange(entry);
    recordChange({ ...entry, detectedAt: new Date().toISOString() });
    expect(getHistory("k1")).toHaveLength(1);
  });

  it("diffAndRecord detecta mudanças", () => {
    const prev = { website: "old.com", score: 50 };
    const curr = { website: "new.com", score: 80 };
    const changes = diffAndRecord(prev, curr, "k2", "receita");
    expect(changes.length).toBeGreaterThan(0);
    expect(changes.some((c) => c.field === "website")).toBe(true);
  });

  it("diffAndRecord não registra quando não há mudança", () => {
    const obj = { website: "x.com" };
    const changes = diffAndRecord(obj, obj, "k3", "receita");
    expect(changes).toHaveLength(0);
  });
});
