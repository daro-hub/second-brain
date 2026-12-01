import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Replay della chat reale di Daro del 05/10/2026 su un database in memoria con i suoi dati veri
 * (routine, storico, il riposo di oggi). L'unico pezzo simulato è il modello: il classificatore risponde con
 * l'intent che ha dato nella chat vera, e le risposte "a partire dai dati" restituiscono il contesto ricevuto,
 * così si verifica cosa il bot GLI PASSA, non come lo riformula.
 */
type Row = Record<string, unknown>;
let tick = 0;
vi.mock("../src/lib/supabase", async () => ({ supabase: (await import("./helpers/memdb")).fakeSupabase }));

// classificatore: l'intent che il modello ha restituito nella chat vera
const INTENTS: Record<string, Row> = {
  "Quanto faccio di trazioni": { intent: "exercise_query", exercise: "trazioni" },
  "Chest press inclinata 30 kg 7 reps": { intent: "workout", entries: [{ exercise: "chest press inclinata", weightKg: 30, reps: 7, sets: 1, muscleGroup: "petto", sameAsLast: false }] },
  "Trazioni 20 kg 6 reps": { intent: "workout", entries: [{ exercise: "trazioni", weightKg: 20, reps: 6, sets: 1, muscleGroup: "schiena", sameAsLast: false }] },
  "Dimmi quanti ne facevo l'ultima volta": { intent: "exercise_query", exercise: "chest press" },
  "28 kg 10 reps panca inclinata": { intent: "workout", entries: [{ exercise: "panca inclinata", weightKg: 28, reps: 10, sets: 1, muscleGroup: "petto", sameAsLast: false }] },
  Rowing: { intent: "exercise_query", exercise: "rowing" },
  "Chest press 30 kg 7 reps": { intent: "workout", entries: [{ exercise: "chest press", weightKg: 30, reps: 7, sets: 1, muscleGroup: "petto", sameAsLast: false }] },
  "Pectoral machine 40 kg 10 reps": { intent: "workout", entries: [{ exercise: "pectoral machine", weightKg: 40, reps: 10, sets: 1, muscleGroup: "petto", sameAsLast: false }] },
  "pectoral machine": { matches: ["peck fly"] }, // il modello che abbina il nome detto a quello salvato
  "Distensioni su panca piana 50 kg 8 reps": { intent: "workout", entries: [{ exercise: "distensioni su panca piana", weightKg: 50, reps: 8, sets: 1, muscleGroup: "petto", sameAsLast: false }] },
  "distensioni su panca piana": { matches: ["invented press"] }, // fuori elenco: scartato
  "Pullup 25 kg 6 reps": { intent: "workout", entries: [{ exercise: "pullup", weightKg: 25, reps: 6, sets: 1, muscleGroup: "schiena", sameAsLast: false }] },
  "Incline stesso peso": { intent: "workout", entries: [{ exercise: "incline", weightKg: null, reps: null, sets: 1, sameAsLast: true, fromPreviousSession: true }] },
  "66 kg 6 reps": { intent: "workout", entries: [{ exercise: "high row", weightKg: 66, reps: 6, sets: 1, muscleGroup: "schiena", sameAsLast: false }] },
  "No ho sbagliato intendevo row normale": { intent: "workout", entries: [{ exercise: "row", weightKg: 66, reps: 6, sets: 1, muscleGroup: "schiena", sameAsLast: false, correction: true }] },
  "No intendevo row": { intent: "workout", entries: [{ exercise: "row", weightKg: null, reps: null, sets: 1, muscleGroup: "schiena", sameAsLast: false, correction: true }] },
  "Oggi uguale": { intent: "workout", entries: [{ exercise: "chest press", weightKg: null, reps: null, sets: 1, sameAsLast: true, fromPreviousSession: true }] },
};
vi.mock("openai", () => ({
  default: class {
    chat = {
      completions: {
        create: async (req: { response_format?: unknown; messages: { role: string; content: string }[] }) => {
          if (req.response_format) {
            const user = req.messages.filter((m) => m.role === "user").at(-1)!.content;
            return { choices: [{ message: { content: JSON.stringify(INTENTS[user] ?? { intent: "none", save: false }) } }] };
          }
          return { choices: [{ message: { content: req.messages[0].content } }] }; // risposta = i dati ricevuti
        },
      },
    };
  },
}));

import { handleMessageTraced } from "../src/lib/respond";
import { db } from "./helpers/memdb";

const L = (exercise: string, w: number, reps: number, at: string, g: string | null) => ({ id: `s${++tick}`, exercise, weight_kg: w, reps, sets: 1, muscle_group: g, performed_at: at });
const R = (routine_name: string, exercise: string, muscle_group: string, order_index: number) => ({ routine_name, exercise, muscle_group, order_index });

function seed() {
  for (const k of Object.keys(db)) db[k] = [];
  db.workout_routines = [
    R("braccia", "db military press", "spalle", 1), R("braccia", "machine curl", "bicipiti", 2), R("braccia", "incline-back db curl", "bicipiti", 4), R("braccia", "hammer curl", "bicipiti", 7),
    R("braccia", "overhead triceps", "tricipiti", 6), R("braccia", "pushdown", "tricipiti", 8), R("braccia", "abs machine", "addome", 10),
    R("leg day", "hack squat", "gambe", 1), R("leg day", "leg curl", "gambe", 2), R("leg day", "leg extension", "gambe", 3),
    R("petto e schiena", "weighted pull-up", "schiena", 1), R("petto e schiena", "incline db press", "petto", 2), R("petto e schiena", "high row", "schiena", 3),
    R("petto e schiena", "chest press", "petto", 4), R("petto e schiena", "row", "schiena", 5), R("petto e schiena", "peck fly", "petto", 6), R("petto e schiena", "abs machine", "addome", 8),
  ];
  db.workout_logs = [
    L("chest press", 25, 6, "2026-08-01T09:37:48Z", "petto"), L("chest press", 30, 7, "2026-08-02T09:37:48Z", "petto"), L("chest press", 30, 6, "2026-08-03T09:37:48Z", "petto"),
    L("incline db press", 24, 8, "2026-08-07T09:37:48Z", "petto"), L("peck fly", 40, 10, "2026-08-09T09:37:48Z", "petto"),
    L("high row", 37.5, 7, "2026-08-14T09:37:48Z", "schiena"), L("high row", 52.5, 5, "2026-08-18T09:37:48Z", "schiena"), L("row", 60, 8, "2026-08-13T09:37:48Z", "schiena"),
    L("weighted pull-up", 10, 6, "2026-08-21T09:37:48Z", "schiena"), L("weighted pull-up", 10, 8, "2026-08-22T09:37:48Z", "schiena"), L("weighted pull-up", 12.5, 9, "2026-08-23T09:37:48Z", "schiena"),
    L("explosive pull-up", 0, 5, "2026-08-24T09:37:48Z", "schiena"),
    L("machine curl", 30, 8, "2026-09-08T09:37:48Z", "bicipiti"), L("hammer curl", 14, 10, "2026-09-14T09:37:48Z", "bicipiti"), L("incline-back db curl", 12, 9, "2026-09-12T09:37:48Z", "bicipiti"),
    L("hack squat", 70, 8, "2026-10-04T20:28:33Z", "gambe"), L("leg curl", 41, 7, "2026-10-04T20:42:19Z", "gambe"), L("leg extension", 84, 8, "2026-10-04T20:50:27Z", "gambe"),
    { id: "rest", exercise: "riposo", weight_kg: 0, reps: 0, sets: 0, muscle_group: "riposo", performed_at: "2026-10-05T14:33:40Z" },
  ];
}

beforeAll(() => {
  process.env.TELEGRAM_BOT_TOKEN = "x";
  process.env.OPENAI_API_KEY = "sk-test";
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-05T15:25:00Z")); // 17:25 a Roma
  seed();
});
afterEach(() => vi.useRealTimers());

const say = async (text: string) => {
  vi.setSystemTime(Date.now() + 20_000);
  return handleMessageTraced(text);
};

describe("replay della chat del 05/10/2026", () => {
  it("'Schiena e bicipiti' → le ultime sessioni dei DUE gruppi (prima: 'Nessun allenamento registrato per schiena e bicipiti')", async () => {
    const r = await say("Schiena e bicipiti");
    expect(r).not.toContain("Nessun allenamento registrato");
    expect(r).toContain("schiena");
    expect(r).toContain("bicipiti");
    expect(r).toContain("hammer curl: 14kg x10"); // l'ultima sessione dei bicipiti
    expect(r).toContain("explosive pull-up");
  });

  it("la correzione 'schiena e petto' è la routine 'petto e schiena' con i pesi di ogni esercizio", async () => {
    await say("Schiena e bicipiti");
    const r = await say("Ah no scusa devo fare schiena e petto");
    expect(r).not.toContain("Nessun allenamento registrato");
    expect(r).toContain("petto e schiena");
    expect(r).toContain("chest press — <b>30kg x6</b>");
    expect(r).toContain("high row — <b>52.5kg x5</b>");
  });

  it("'Cosa devo allenare oggi' dopo l'annuncio usa i gruppi annunciati; senza annuncio, il ciclo (oggi = petto e schiena)", async () => {
    await say("Schiena e bicipiti");
    const mixed = await say("Cosa devo allenare oggi");
    expect(mixed).toContain("bicipiti");
    expect(mixed).not.toContain("Non trovo qui la scheda");
    seed();
    const cycle = await say("Cosa devo allenare oggi");
    expect(cycle).toContain("Allenamento di oggi: petto e schiena"); // dopo gambe e il riposo di oggi
    expect(cycle).toContain("weighted pull-up");
  });

  it("'palestra' (appena arrivato) dà la routine di oggi con i pesi dell'ultima volta", async () => {
    for (const t of ["palestra", "Palestra", "/palestra", "Sono in palestra!"]) {
      seed();
      const r = await say(t);
      expect(r).toContain("Allenamento di oggi: petto e schiena");
      expect(r).toContain("chest press — <b>30kg x6</b>"); // l'ultima serie registrata
      expect(r).toContain("high row — <b>52.5kg x5</b>");
    }
  });

  it("'Dammi i pesi' e 'Dammi la scheda' danno la scheda (prima: 'Per quali esercizi?' e 'Nessun allenamento registrato')", async () => {
    await say("Ah no scusa devo fare schiena e petto");
    for (const t of ["Dammi i pesi", "Dammi la scheda"]) {
      const r = await say(t);
      expect(r).toContain("petto e schiena");
      expect(r).toContain("chest press");
      expect(r).not.toContain("Per quali esercizi");
    }
  });

  it("'Quanto faccio di trazioni' trova le weighted pull-up (prima: 'Non trovo trazioni nel tuo storico')", async () => {
    const r = await say("Quanto faccio di trazioni");
    expect(r).not.toContain("Non trovo");
    expect(r).toContain("weighted pull-up");
    expect(r).toContain("12.5kg x9");
  });

  it("'Trazioni 20 kg 6 reps' si salva come weighted pull-up, non come un esercizio nuovo", async () => {
    const r = await say("Trazioni 20 kg 6 reps");
    expect(r).toContain("weighted pull-up");
    expect(db.workout_logs.some((l) => l.exercise === "trazioni")).toBe(false);
    expect(r).toContain("Nuovo PR"); // 20 kg batte il 12,5 kg: questo sì è un record vero
  });

  it("il primo log di un esercizio mai fatto non è un 'Nuovo PR'", async () => {
    INTENTS["Face pull 15 kg 10 reps"] = { intent: "workout", entries: [{ exercise: "face pull", weightKg: 15, reps: 10, sets: 1, muscleGroup: "spalle", sameAsLast: false }] };
    expect(await say("Face pull 15 kg 10 reps")).not.toContain("Nuovo PR");
  });

  it("'l'ultima volta' NON è la serie appena fatta, e 'Oggi uguale' registra il valore della sessione precedente", async () => {
    await say("Chest press inclinata 30 kg 7 reps"); // serie di oggi
    const last = await say("Dimmi quanti ne facevo l'ultima volta");
    expect(last).toContain("Serie di OGGI (già registrate): 30kg x7");
    expect(last).toContain("Sessioni PRECEDENTI a oggi (dalla più recente): 30kg x6"); // la più recente prima di oggi, non 30kg x7 di oggi
    expect(last).toContain("sessione PRECEDENTE");
    const same = await say("Oggi uguale");
    expect(same).toContain("<b>chest press</b> 30kg x6");
    expect(db.workout_logs.filter((l) => l.exercise === "chest press").at(-1)).toMatchObject({ weight_kg: 30, reps: 6 });
  });

  it("'Cosa devo fare stasera' a metà allenamento non salta a 'braccia': la routine di oggi è quella in corso", async () => {
    await say("Chest press inclinata 30 kg 7 reps");
    const plan = await say("Cosa devo allenare oggi");
    expect(plan).toContain("Allenamento di oggi: petto e schiena");
    expect(plan).toContain("oggi ✓ 30kg x7"); // il pannello mostra anche quanto già fatto oggi
  });
  it("chat del 12/10: 'panca inclinata' si salva come incline db press; 'Rowing' trova row; 'gli es della schiena' = solo la schiena", async () => {
    const saved = await say("28 kg 10 reps panca inclinata");
    expect(saved).toContain("incline db press"); // prima: un esercizio nuovo 'panca inclinata' che spezzava lo storico
    expect(db.workout_logs.some((l) => l.exercise === "panca inclinata")).toBe(false);
    expect(db.workout_logs.filter((l) => l.exercise === "incline db press").at(-1)).toMatchObject({ weight_kg: 28, reps: 10 });

    const rowing = await say("Rowing");
    expect(rowing).not.toContain("Non trovo");
    expect(rowing).toContain("Esercizio: row"); // non 'high row'

    const back = await say("Dimmi gli es della schiena");
    for (const e of ["weighted pull-up", "high row", "row"]) expect(back).toContain(e);
    for (const e of ["chest press", "incline db press", "peck fly", "abs machine"]) expect(back).not.toContain(e);
  });
});

describe("serie salvata → «aggiornato» + prossimo esercizio della scheda", () => {
  it("dice che ha aggiornato e propone il prossimo con il peso dell'ultima volta", async () => {
    const r = await say("Chest press 30 kg 7 reps");
    expect(r).toContain("Aggiornato");
    expect(r).toContain("chest press");
    expect(r).toContain("Prossimo: <b>row</b>"); // dopo chest press (4) viene row (5)
    expect(r).toContain("60kg x8"); // quello che faceva l'ultima volta
  });

  it("salta gli esercizi già fatti oggi", async () => {
    db.workout_logs.push(L("row", 62, 8, "2026-10-05T15:20:00Z", "schiena"));
    const r = await say("Chest press 30 kg 7 reps");
    expect(r).toContain("Prossimo: <b>peck fly</b>");
    expect(r).toContain("40kg x10");
  });

  it("nome alternativo: il modello lo abbina a quello salvato, e lo storico non si spezza", async () => {
    const r = await say("Pectoral machine 40 kg 10 reps");
    expect(r).toContain("peck fly");
    expect(r).not.toContain("pectoral machine");
    expect(db.workout_logs.filter((x) => x.exercise === "peck fly")).toHaveLength(2);
    expect(db.workout_logs.some((x) => x.exercise === "pectoral machine")).toBe(false);
  });

  it("un abbinamento inventato dal modello (fuori elenco) viene scartato: resta il nome detto", async () => {
    const r = await say("Distensioni su panca piana 50 kg 8 reps");
    expect(r).toContain("distensioni su panca piana");
    expect(db.workout_logs.some((x) => x.exercise === "invented press")).toBe(false);
  });
});

describe("replay della chat del 26/10/2026", () => {
  const today = () => db.workout_logs.filter((l) => String(l.performed_at) >= "2026-10-04T22:00:00Z" && l.exercise !== "riposo");

  it("'Pullup' è il weighted pull-up, non un esercizio nuovo 'pullup'", async () => {
    const r = await say("Pullup 25 kg 6 reps");
    expect(r).toContain("weighted pull-up");
    expect(db.workout_logs.some((l) => l.exercise === "pullup")).toBe(false);
  });

  it("'Incline stesso peso' a metà petto e schiena è l'incline db press, non l'incline-back db curl delle braccia", async () => {
    for (let i = 0; i < 4; i++) db.workout_logs.push(L("incline-back db curl", 16, 8, `2026-09-${20 + i}T09:37:48Z`, "bicipiti")); // il curl ha più storico: prima vinceva lui
    await say("Pullup 25 kg 6 reps"); // la scheda di oggi è petto e schiena
    const r = await say("Incline stesso peso");
    expect(r).toContain("<b>incline db press</b> 24kg x8");
    expect(today().some((l) => l.exercise === "incline-back db curl")).toBe(false);
  });

  it("'No intendevo row' toglie la serie sbagliata (high row) e salva row con gli stessi numeri", async () => {
    await say("66 kg 6 reps");
    const r = await say("No intendevo row");
    expect(r).toContain("↩️ Tolto high row 66kg x6");
    expect(r).toContain("row 66kg x6");
    expect(today().map((l) => l.exercise)).toEqual(["row"]);
  });

  it("una correzione senza serie da correggere salva e basta", async () => {
    const r = await say("No ho sbagliato intendevo row normale");
    expect(r).not.toContain("Tolto");
    expect(today().map((l) => l.exercise)).toEqual(["row"]);
  });
});
