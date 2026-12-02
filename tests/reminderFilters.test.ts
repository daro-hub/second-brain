import { beforeAll, describe, expect, it, vi } from "vitest";

vi.setConfig({ testTimeout: 30_000 });
vi.stubEnv("SUPABASE_URL", "http://localhost");
vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "x");

let isMutedEvent: typeof import("../src/lib/reminders").isMutedEvent;
beforeAll(async () => {
  ({ isMutedEvent } = await import("../src/lib/reminders"));
});

const ev = (summary: string, start: string, extra: { calendar?: string; description?: string } = {}) => ({
  summary,
  start,
  allDay: false,
  ...extra,
});

describe("promemoria eventi: quali tacciono", () => {
  it("tace sui blocchi del piano di studio, a qualunque ora", () => {
    expect(isMutedEvent(ev("📐 Algebra — 20 pagine + esercizi", "2026-12-02T08:00:00+01:00", { description: "20 pagine... Materiale: year-1/mathematics/raw." }))).toBe(true);
    expect(isMutedEvent(ev("🌳 Algoritmi — 8 pagine", "2026-12-02T13:00:00+01:00", { description: "Materiale: year-2/algorithms/raw." }))).toBe(true);
    expect(isMutedEvent(ev("✏️ Studio: Statistica", "2026-12-05T11:00:00+01:00", { calendar: "Studio esami" }))).toBe(true);
    expect(isMutedEvent(ev("📚 Analisi", "2026-12-05T16:00:00+01:00"))).toBe(true);
  });

  it("tace sul blocco 💼 Lavoro delle 11", () => {
    expect(isMutedEvent(ev("💼 Lavoro", "2026-12-02T11:00:00+01:00"))).toBe(true);
  });

  it("tace sulla pausa pranzo", () => {
    expect(isMutedEvent(ev("🍝 Pausa pranzo", "2026-12-02T12:00:00+01:00"))).toBe(true);
  });

  it("avvisa per tutto il resto", () => {
    expect(isMutedEvent(ev("💼 Lavoro", "2026-12-02T15:00:00+01:00"))).toBe(false);
    expect(isMutedEvent(ev("amuseapp: SAL dev", "2026-12-07T14:30:00+01:00", { calendar: "Lavoro" }))).toBe(false);
    expect(isMutedEvent(ev("Dentista", "2026-12-02T11:00:00+01:00"))).toBe(false);
  });
});
