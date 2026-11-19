import type { MessageIntent } from "../src/lib/intent";
import type { QuickRoute } from "../src/lib/router";

type IntentType = MessageIntent["type"];

/**
 * Frasi vere di Daro (quasi tutte da chat reali in cui il bot ha sbagliato) con l'intent atteso.
 * - `quick`: la frase deve essere risolta dalle scorciatoie nel codice (router.ts), senza modello.
 * - altrimenti `quick` è assente e la frase NON deve essere rubata da nessuna scorciatoia.
 * - `expect.type` può essere un elenco quando più risposte sono ugualmente valide.
 * - `history`/`topic`: il contesto in cui la frase è stata detta (i seguiti brevi si capiscono solo così).
 * Si esegue contro il modello vero con `npm run eval` (serve OPENAI_API_KEY); offline, i test controllano che le
 * scorciatoie non rubino frasi e che questo file sia coerente.
 */
export interface RouterCase {
  id: string;
  text: string;
  history?: { role: "user" | "assistant"; content: string }[];
  topic?: { intent: string; text: string; minutesAgo: number };
  expect: { type: IntentType | IntentType[]; [field: string]: unknown };
  quick?: QuickRoute;
}

const gymChat = [
  { role: "user" as const, content: "Ah no scusa devo fare schiena e petto" },
  { role: "assistant" as const, content: "🏋️ petto e schiena (ultimi pesi prima di oggi)\n• chest press — 30kg x6" },
];

export const ROUTER_CASES: RouterCase[] = [
  // ── allenamento ──
  { id: "gym-gruppi-misti", text: "Schiena e bicipiti", quick: "group_announcement", expect: { type: "session_query" } },
  { id: "gym-correzione", text: "Ah no scusa devo fare schiena e petto", quick: "group_announcement", expect: { type: "session_query" } },
  { id: "gym-cosa-allenare", text: "Cosa devo allenare oggi", quick: "gym_plan", expect: { type: "gym_plan" } },
  { id: "gym-pesi", text: "Dammi i pesi", quick: "gym_plan", expect: { type: "gym_plan" } },
  { id: "gym-scheda", text: "Dammi la scheda", quick: "gym_plan", expect: { type: "gym_plan" } },
  { id: "gym-tutti-seguito", text: "Tutti", history: [...gymChat, { role: "user", content: "Dammi i pesi" }, { role: "assistant", content: "🏋️ Per quali esercizi di schiena e petto?" }], topic: { intent: "gym_plan", text: "Dammi i pesi", minutesAgo: 1 }, expect: { type: ["gym_plan", "session_query"] } },
  { id: "gym-es-gruppo", text: "Dimmi gli es della schiena", quick: "gym_groups", expect: { type: "gym_plan" } },
  { id: "gym-pesi-gruppo", text: "Dimmi i pesi della schiena", quick: "gym_groups", expect: { type: "gym_plan" } },
  { id: "gym-quanto-faccio", text: "Quanto faccio di trazioni", expect: { type: "exercise_query" } },
  { id: "gym-log-chest", text: "Chest press inclinata 30 kg 7 reps", expect: { type: "workout" } },
  { id: "gym-log-trazioni", text: "Trazioni 20 kg 6 reps", expect: { type: "workout" } },
  { id: "gym-chest-nudo", text: "Chest press", expect: { type: ["clarify", "exercise_query", "ask"] } },
  { id: "gym-ultima-volta", text: "Dimmi quanti ne facevo l'ultima volta", history: [{ role: "user", content: "Chest press" }, { role: "assistant", content: "🏋️ Quanti kg e reps di chest press?" }], topic: { intent: "clarify", text: "Chest press", minutesAgo: 1 }, expect: { type: "exercise_query" } },
  { id: "gym-oggi-uguale", text: "Oggi uguale", history: [{ role: "user", content: "Dimmi quanti ne facevo l'ultima volta" }, { role: "assistant", content: "🏋️ L'ultima volta hai fatto 6 ripetizioni con 30 kg." }], topic: { intent: "exercise_query", text: "Dimmi quanti ne facevo l'ultima volta", minutesAgo: 1 }, expect: { type: "workout" } },
  { id: "gym-passato", text: "che allenamento ho fatto ieri?", expect: { type: ["session_query", "site_query", "strava_query"] } },

  // ── agenda ──
  { id: "cal-sera", text: "Che impegni ho questa sera?", expect: { type: "calendar_query" } },
  { id: "cal-link-meet", text: "Dammi il link del meet di lavoro in cui devo entrare", expect: { type: "calendar_query" } },
  { id: "cal-correzione-e-nuovo", text: "L'assemblea è alle 20, ma devo passare da Nicole alle 19:45", expect: { type: "calendar_change" } },
  { id: "cal-senza-durata", text: "No passare a prendere Nicole non ha una durata, va fatto a quell'ora", history: [{ role: "assistant", content: "📅 Questa sera: Passare da Nicole — 19:45–20:45; si sovrappone all'assemblea per 45 minuti." }], topic: { intent: "calendar_query", text: "Che impegni ho questa sera?", minutesAgo: 1 }, expect: { type: "calendar_change" } },
  { id: "cal-riorganizza", text: "Toglimi gli impegni del pomeriggio, mettimi ogni giorno dalle 8 alle 13 università col nome della prima lezione, e dalle 14:30 alle 16:30 palestra. Cancella anche tutti i promemoria", expect: { type: "unsupported" } },
  { id: "cal-cancella-lezioni", text: "Ho un viaggio dal 3 al 5 novembre, toglimi le lezioni di quei giorni", expect: { type: "unsupported" } },
  { id: "cal-aggiungi", text: "domani alle 18 ho il dentista", expect: { type: ["calendar_change", "calendar_add"] } },

  // ── spesa ──
  { id: "spesa-parola", text: "spesa", quick: "shopping_query", expect: { type: "shopping_query" } },
  { id: "spesa-latte", text: "Latte", expect: { type: "shopping_add" } },
  { id: "spesa-pane-uova", text: "pane e uova", expect: { type: "shopping_add" } },
  { id: "spesa-cosa-comprare", text: "cosa devo comprare?", expect: { type: "shopping_query" } },
  { id: "spesa-preso", text: "ho preso il latte", expect: { type: "shopping_done" } },

  // ── promemoria ──
  { id: "rem-aperto", text: "Ricordami di comprare il regalo per Nicole", expect: { type: "reminder_add", date: null, time: null, inMinutes: null } },
  { id: "rem-relativo", text: "Tra due ore ricordami di uscire il cane", expect: { type: "reminder_add", inMinutes: 120 } },
  { id: "rem-orario", text: "Ricordami di chiamare il dentista domani mattina", expect: { type: "reminder_add" } },
  { id: "rem-calendario", text: "Ricordami venerdì alle 10 di mandare la mail a Marco e mettilo in calendario", expect: { type: "reminder_add", calendar: true } },
  { id: "rem-lista", text: "Che promemoria ho?", expect: { type: "reminder_query" } },
  { id: "rem-fatto-toglilo", text: "Ho richiesto a marco il token, toglilo dai promemoria e ho anche pubblicato l'app mobile", expect: { type: "reminder_done" } },
  { id: "rem-fatto-completato", text: "E ho anche completato il piano da cto", expect: { type: "reminder_done" } },
  { id: "rem-non-spesa", text: "manca il detersivo", expect: { type: "shopping_add" } },

  // ── corsa ──
  { id: "corsa-piano-gara", text: "Guarda i miei dati sulla corsa e dimmi come dovrei strutturare i miei allenamenti per una gara che ho a inizio dicembre in cui devo correre per un ora piu distanza possibile", expect: { type: "strava_query" } },

  // ── costi, progetti ──
  { id: "costi-crediti", text: "Quanti crediti ho consumato?", expect: { type: "usage_query" } },
  { id: "costi-seguito", text: "Per il mio second brain", history: [{ role: "user", content: "Quanti crediti ho consumato?" }, { role: "assistant", content: "💡 Non trovo il dato: di quale servizio intendi i crediti, per esempio Vercel o OpenAI?" }], expect: { type: "usage_query" } },
  { id: "prog-link", text: "mi dai il link del second brain?", expect: { type: "github_query" } },
  { id: "prog-vercel-seguito", text: "vercel", history: [{ role: "user", content: "mi dai il link del second brain?" }, { role: "assistant", content: "🐙 second-brain: https://github.com/daro-hub/second-brain" }], topic: { intent: "github_query", text: "mi dai il link del second brain?", minutesAgo: 1 }, expect: { type: "github_query" } },
  { id: "prog-pubblici", text: "dammi i link dei miei progetti pubblici", expect: { type: "github_query", repoName: "*" } },

  // ── dati del sito ──
  { id: "sito-come-sto", text: "come sto andando?", expect: { type: "site_query" } },
  { id: "sito-cfu", text: "quanti CFU mi mancano?", expect: { type: "site_query" } },
  { id: "sito-ieri", text: "com'è andata ieri?", expect: { type: "site_query" } },
  { id: "sito-forza", text: "come sta andando la forza?", expect: { type: ["site_query", "exercise_query"] } },
  { id: "sito-aira", text: "come sta Aira? le integrazioni funzionano?", expect: { type: "site_query" } },
  { id: "log-conoscenza", text: "ho letto 30 minuti di filosofia", expect: { type: "life_log", kind: "knowledge" } },
  { id: "log-lavoro", text: "oggi ho lavorato 3 ore sul totem", expect: { type: "life_log", kind: "work" } },
  { id: "log-lavoro-ieri", text: "segna ieri 90 minuti di call", expect: { type: "life_log", kind: "work" } },
  { id: "log-lavoro-correzione", text: "Anzi 10", history: [{ role: "assistant", content: "Riassunto del 2026-11-01: Beacon, audio e percorsi. Quante ore hai lavorato il 2026-11-01?" }, { role: "user", content: "9 ore" }, { role: "assistant", content: "⏱ Segnate 9 h per il 2026-11-01." }], expect: { type: "life_log", kind: "work" } },
  { id: "log-lavoro-data-esplicita", text: "10 ore l'1/11/2026", expect: { type: "life_log", kind: "work", date: "2026-11-01" } },
  { id: "log-lavoro-aggiungi", text: "aggiungine un'altra ora a oggi", history: [{ role: "user", content: "oggi ho lavorato 5 ore" }, { role: "assistant", content: "⏱ Segnate 5 h su oggi. Totale del giorno: 5 h." }], expect: { type: "life_log", kind: "work", mode: "add", minutes: 60 } },
  { id: "log-lavoro-totale", text: "per ieri segnami in totale 5 ore", expect: { type: "life_log", kind: "work", mode: "set", minutes: 300 } },
  { id: "log-lavoro-rimetti", text: "rimetti 5 ore per il 10/11", expect: { type: "life_log", kind: "work", mode: "set", minutes: 300 } },
  { id: "log-lavoro-togli", text: "togli un'ora a oggi", expect: { type: "life_log", kind: "work", mode: "remove", minutes: 60 } },
  { id: "log-lavoro-protesta", text: "Ma come totale 5 ore? Erano 5 prima e ti ho chiesto di aggiungerne una", history: [{ role: "user", content: "Aggiungi un ora lavorata a ieri" }, { role: "assistant", content: "⏱ Segnate 1 h — lavoro (2026-11-09). Totale del giorno: 5 h." }], expect: { type: "unsupported" } },
  // 15/11/2026 (domenica): la protesta sul giorno sbagliato e «hai corretto?» erano finite nella chat senza dati
  { id: "log-lavoro-altroieri", text: "L'altro ieri ho fatto 2 ore di lavoro", expect: { type: "life_log", kind: "work" } },
  { id: "protesta-giorno-sbagliato", text: "Ma scusa, oggi é domenica quindi ieri era sabato e quindi l'altro ieri era venerdi", history: [{ role: "user", content: "L'altro ieri ho fatto 2 ore di lavoro" }, { role: "assistant", content: "⏱ Corretto: giovedì 12 novembre ora ha in totale 2 h (prima 6 h)." }], expect: { type: "unsupported" } },
  { id: "verifica-correzione", text: "Hai corretto?", history: [{ role: "user", content: "Ma scusa, oggi é domenica quindi l'altro ieri era venerdi" }, { role: "assistant", content: "📅 Hai ragione: le correggo sul 13." }], expect: { type: "unsupported" } },
  { id: "extra-trasferta", text: "segnami 200 euro di trasferta per ieri", expect: { type: "unsupported" } },
  { id: "sito-ore-lavoro", text: "quante ore ho lavorato questa settimana?", expect: { type: "site_query" } },
  { id: "sito-ore-intervallo", text: "quante ore ho lavorato dal 20 al 26 ottobre?", expect: { type: "unsupported" } },
  { id: "sito-guadagno-mese", text: "quanto ho guadagnato a ottobre?", expect: { type: "unsupported" } },
  { id: "unsup-quando-viaggio", text: "quando sono stato a Barcellona?", expect: { type: "unsupported" } },
  { id: "unsup-compleanno", text: "quando è il compleanno della mamma?", expect: { type: "unsupported" } },
  { id: "unsup-incrocio-palestra", text: "quante ore ho lavorato nei giorni in cui avevo la palestra in calendario a fine ottobre?", expect: { type: "unsupported" } },
  { id: "cal-giorno-dopo", text: "e il giorno dopo?", history: [{ role: "user", content: "cosa avevo il 3 novembre?" }, { role: "assistant", content: "📅 3 novembre 2026: Riunione con Marco — 10:00–11:00; Palestra — 18:30–19:30" }], topic: { intent: "calendar_query", text: "cosa avevo il 3 novembre?", minutesAgo: 1 }, expect: { type: "calendar_query", startDate: "2026-11-04", endDate: "2026-11-04" } },
  { id: "sito-ore-ultima-settimana", text: "quante ore ho lavorato l'ultima settimana?", expect: { type: "site_query" } },
  { id: "sito-quanto-mi-devono", text: "quanto mi devono ancora?", expect: { type: "site_query" } },
  { id: "cal-prossima-settimana", text: "cosa ho in agenda la prossima settimana?", expect: { type: "calendar_query" } },
  { id: "sito-umore", text: "come è andato il mio umore ultimamente?", expect: { type: "site_query" } },
  { id: "log-sociale", text: "sono uscito con gli amici", expect: { type: "life_log", kind: "social" } },

  // ── salute, altri servizi ──
  { id: "salute-calorie", text: "quante calorie ho mangiato oggi?", expect: { type: "health_query" } },
  { id: "salute-passi", text: "quanti passi ho fatto ieri?", expect: { type: "steps_query" } },
  { id: "salute-deficit", text: "sono in deficit oggi?", expect: { type: "energy_query" } },
  { id: "servizi-password", text: "password di Supabase", expect: { type: "password_request" } },
  { id: "servizi-email", text: "cerca nelle mie email il link che mi ha mandato Martina", expect: { type: "email_query" } },
  { id: "servizi-linear", text: "a che punto è l'issue sull'audio?", expect: { type: "linear_query" } },
  { id: "servizi-slack-detto", text: "cosa ha scritto Marco sul prezzo dei musei?", expect: { type: "slack_query" } },
  { id: "servizi-slack-topic", text: "su cosa eravamo rimasti con Sofia per l'audio?", expect: { type: "slack_query" } },
  { id: "servizi-corse", text: "come stanno andando le mie corse?", expect: { type: "strava_query" } },

  // ── conversazione, memoria, cose che il bot non può fare ──
  { id: "conv-ciao", text: "ciao", expect: { type: "none" } },
  { id: "conv-grazie", text: "grazie mille", expect: { type: "none" } },
  { id: "conv-cultura", text: "chi ha scritto I promessi sposi?", expect: { type: "none" } },
  { id: "conv-ricorda", text: "Oggi ho conosciuto una ragazza che si chiama Nicole, studia design", expect: { type: "none", save: true } },
  { id: "nope-banca", text: "quanti soldi ho in banca?", expect: { type: "unsupported" } },
  { id: "nope-domotica", text: "accendi le luci del salotto", expect: { type: "unsupported" } },
  { id: "nope-volo", text: "prenotami un volo per Londra", expect: { type: "unsupported" } },
  { id: "ambiguo-quello", text: "mi serve quello di prima", expect: { type: ["ask", "none"] } },
];

/** Confronto tollerante: il tipo deve combaciare (o essere uno di quelli ammessi), gli altri campi indicati devono essere uguali. */
export function matchesExpectation(intent: { type: string; [k: string]: unknown }, expected: RouterCase["expect"]): boolean {
  const types = Array.isArray(expected.type) ? expected.type : [expected.type];
  if (!types.includes(intent.type as IntentType)) return false;
  return Object.entries(expected).every(([k, v]) => k === "type" || intent[k] === v);
}
