import { describe, expect, it, vi } from "vitest";
import { appendNote, formatIdeaLine, matchIdeas, validateStatusChange } from "../src/lib/ideas";

vi.mock("../src/lib/supabase", () => ({ supabase: {} }));

const ideas = [
  { id: "1", title: "App microlearning" },
  { id: "2", title: "App protezione civile" },
  { id: "3", title: "Vaso smart per piante" },
];

describe("matchIdeas", () => {
  it("trova per id, titolo esatto o parziale (maiuscole e accenti non contano)", () => {
    expect(matchIdeas(ideas, "2")[0].title).toBe("App protezione civile");
    expect(matchIdeas(ideas, "vaso smart")[0].id).toBe("3");
    expect(matchIdeas(ideas, "Microlearning")[0].id).toBe("1");
    expect(matchIdeas(ideas, "piante vaso")[0].id).toBe("3");
  });
  it("più candidati = più risultati, nessuno = vuoto", () => {
    expect(matchIdeas(ideas, "app")).toHaveLength(2);
    expect(matchIdeas(ideas, "razzo")).toEqual([]);
    expect(matchIdeas(ideas, "  ")).toEqual([]);
  });
});

describe("validateStatusChange", () => {
  it("chiudere senza motivo è un errore, un motivo senza chiusura anche", () => {
    expect(validateStatusChange("chiusa", null)).toMatch(/motivo/);
    expect(validateStatusChange("in_corso", "legale")).toMatch(/solo per le idee chiuse/);
    expect(validateStatusChange("chiusa", "competitor")).toBeNull();
    expect(validateStatusChange("idea", null)).toBeNull();
  });
});

describe("appendNote / formatIdeaLine", () => {
  it("accoda le note con la data senza perdere le vecchie", () => {
    const a = appendNote("", "prima", "2026-12-08");
    expect(a).toBe("[2026-12-08] prima");
    expect(appendNote(a, " seconda ", "2026-12-09")).toBe("[2026-12-08] prima\n[2026-12-09] seconda");
  });
  it("mostra il motivo per le chiuse e lo stato per le altre", () => {
    expect(formatIdeaLine({ title: "X", status: "chiusa", closed_reason: "competitor" })).toBe("• X (chiusa: competitor già presenti)");
    expect(formatIdeaLine({ title: "Y", status: "da_analizzare", closed_reason: null })).toBe("• Y (da analizzare)");
  });
});
