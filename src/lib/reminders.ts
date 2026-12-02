import { getEventsInRange, isStudySyncEvent, type CalendarEventDetailed } from "./calendar";
import { bold, escapeHtml } from "./format";
import { isEnabled } from "./modules";
import { supabase } from "./supabase";
import { localHHMM, localHourDecimal } from "./time";

/** Quanti minuti prima dell'inizio arriva l'avviso. */
export const LEAD_MINUTES = 30;
/** Il blocco fisso "💼 Lavoro" delle 11 non dà avviso (è ogni giorno alla stessa ora). */
const DAILY_WORK_HOUR = 11;

export interface Reminder {
  key: string;
  summary: string;
  startsAt: string;
  minutesLeft: number;
  text: string;
}

type MutableEvent = Pick<CalendarEventDetailed, "summary" | "start" | "allDay" | "calendar" | "description">;

/**
 * Attività di studio: orario sincronizzato (📚/🎓), blocchi del calendario "Studio esami" ("✏️ Studio: ...")
 * e blocchi giornalieri del piano di studio (descrizione con "Materiale: year-N/...").
 */
export function isStudyEvent(e: MutableEvent): boolean {
  return (
    isStudySyncEvent(e.summary) ||
    /studio/i.test(e.calendar ?? "") ||
    /^✏️\s*Studio/u.test(e.summary) ||
    /Materiale:\s*year-\d/i.test(e.description ?? "")
  );
}

/** Blocco fisso "💼 Lavoro" che inizia alle 11 (gli altri eventi di lavoro, es. riunioni, restano). */
export function isDailyWorkBlock(e: MutableEvent): boolean {
  return /^💼\s*Lavoro\s*$/u.test(e.summary.trim()) && Math.floor(localHourDecimal(e.start)) === DAILY_WORK_HOUR;
}

/** Pausa pranzo ("🍝 Pausa pranzo" o simili). */
export function isLunchBreak(e: MutableEvent): boolean {
  return /pausa\s+pranzo/i.test(e.summary);
}

/** True se l'evento non deve dare avviso: attività di studio, blocco di lavoro delle 11, pausa pranzo. */
export function isMutedEvent(e: MutableEvent): boolean {
  return isStudyEvent(e) || isDailyWorkBlock(e) || isLunchBreak(e);
}

/**
 * Eventi che iniziano entro LEAD_MINUTES e non sono ancora stati segnalati. Il controllo gira ogni pochi
 * minuti (e può ritardare): invece di cercare "esattamente 30 minuti prima" si avvisa al primo giro utile
 * dopo che l'evento è entrato nella finestra, e una tabella impedisce i doppioni.
 */
export async function collectReminders(now: Date = new Date()): Promise<Reminder[]> {
  // Senza il modulo calendario non c'è un account Google da interrogare: il cron ogni 5 minuti andrebbe in errore.
  if (!isEnabled("calendar")) return [];
  const to = new Date(now.getTime() + LEAD_MINUTES * 60_000);
  const events = await getEventsInRange(now, to);

  const candidates = events.filter((e) => {
    if (e.allDay) return false;
    if (isMutedEvent(e)) return false;
    const start = new Date(e.start).getTime();
    return start > now.getTime() && start <= to.getTime();
  });
  if (!candidates.length) return [];

  const keys = candidates.map((e) => `${e.uid ?? e.summary}|${e.start}`);
  const { data } = await supabase.from("reminders_sent").select("event_key").in("event_key", keys);
  const already = new Set((data ?? []).map((r) => r.event_key as string));

  return candidates
    .map((e, i) => ({ e, key: keys[i] }))
    .filter(({ key }) => !already.has(key))
    .map(({ e, key }) => {
      const minutesLeft = Math.max(1, Math.round((new Date(e.start).getTime() - now.getTime()) / 60_000));
      const where = e.location ? `\n📍 ${escapeHtml(e.location)}` : "";
      const cal = e.calendar ? ` (${escapeHtml(e.calendar)})` : "";
      return {
        key,
        summary: e.summary,
        startsAt: e.start,
        minutesLeft,
        text: `⏰ ${bold(`Tra ${minutesLeft} minuti`)} — ${localHHMM(e.start)}\n${bold(escapeHtml(e.summary))}${cal}${where}`,
      };
    });
}

export async function markReminderSent(r: Reminder): Promise<void> {
  const { error } = await supabase.from("reminders_sent").upsert({ event_key: r.key, summary: r.summary, starts_at: r.startsAt });
  if (error) throw error;
}
