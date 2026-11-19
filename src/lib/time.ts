// Tutta la dashboard ragiona in ora italiana: il server Vercel gira in UTC, quindi senza
// questi helper "oggi" e i confini di giornata sarebbero sfasati di 1-2 ore.
export const TZ = "Europe/Rome";

const dateKeyFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const partsFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: TZ,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** "YYYY-MM-DD" di un istante, in ora italiana. */
export function dateKey(d: Date | string | number): string {
  return dateKeyFmt.format(new Date(d));
}

export function todayKey(): string {
  return dateKey(new Date());
}

/** Ora decimale locale (es. 13.5 = 13:30) di un istante. */
export function localHourDecimal(d: Date | string | number): number {
  const [h, m] = partsFmt.format(new Date(d)).split(":").map(Number);
  return h + m / 60;
}

export function localHHMM(d: Date | string | number): string {
  return partsFmt.format(new Date(d));
}

/** Somma giorni a una chiave "YYYY-MM-DD" (aritmetica di calendario pura, niente fuso). */
export function addDays(key: string, days: number): string {
  const [y, m, d] = key.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

/** Giorno della settimana (0=domenica) di una chiave data. */
export function weekdayOf(key: string): number {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Offset (minuti) di Europe/Rome rispetto a UTC in un dato istante, gestisce l'ora legale. */
function offsetMinutes(at: Date): number {
  const local = new Date(at.toLocaleString("en-US", { timeZone: TZ }));
  const utc = new Date(at.toLocaleString("en-US", { timeZone: "UTC" }));
  return Math.round((local.getTime() - utc.getTime()) / 60000);
}

/** Istante UTC di mezzanotte locale (Europe/Rome) all'inizio di quella data. */
export function startOfDayUtc(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  const guess = new Date(Date.UTC(y, m - 1, d, 0, 0, 0));
  const off = offsetMinutes(guess);
  return new Date(guess.getTime() - off * 60000);
}

/** Intervallo [inizio, fine) in UTC che copre l'intera giornata locale. */
export function dayRangeUtc(key: string): { from: Date; to: Date } {
  return { from: startOfDayUtc(key), to: startOfDayUtc(addDays(key, 1)) };
}

export function formatDayLong(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString("it-IT", {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "long",
  });
}

export function formatDayShort(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString("it-IT", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
  });
}

export function weekdayShort(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString("it-IT", { timeZone: "UTC", weekday: "short" });
}

/**
 * Il "giorno percepito" da chi scrive al bot: di notte (prima delle 5) "oggi/domani" si riferiscono
 * ancora alla giornata che sta finendo, non a quella appena scattata a mezzanotte. Se alle 00:30 di
 * lunedì scrive "domani", intende lunedì. Va usato solo per interpretare le richieste, non per i dati.
 */
export function perceivedTodayKey(now: Date = new Date()): string {
  return localHourDecimal(now) < 5 ? addDays(dateKey(now), -1) : dateKey(now);
}

/**
 * Di notte «ieri» detto alle 00:40 è il giorno appena finito (= il giorno percepito), non quello prima: un modello che
 * ragiona col giorno percepito lo sposta indietro di uno (11/11/2026: un'ora del 10 è finita sul 9). Da mettere nei prompt.
 */
export function nightDaysHint(now: Date = new Date()): string {
  if (localHourDecimal(now) >= 5) return "";
  const p = perceivedTodayKey(now);
  return ` È notte, dopo mezzanotte: «oggi» e anche «ieri» indicano ${p} (il giorno appena finito); «l'altro ieri» è ${addDays(p, -1)}.`;
}

/** Stessa regola in codice, per i dati che contano (ore): se il testo dice «ieri» di notte e il modello ha messo il giorno prima, vale il giorno percepito. */
export function fixNightYesterday(text: string, date: string | null, now: Date = new Date()): string | null {
  if (!date || localHourDecimal(now) >= 5) return date;
  const p = perceivedTodayKey(now);
  const t = text.toLowerCase();
  const saysYesterday = /\bieri\b/.test(t) && !/altr[oa]\s*ieri|l['’]altroieri/.test(t);
  return saysYesterday && date === addDays(p, -1) ? p : date;
}

const WEEKDAY_RE: [RegExp, number][] = [
  [/\bdomenica\b/, 0],
  [/\bluned[iì](?![\wà-ù])/, 1],
  [/\bmarted[iì](?![\wà-ù])/, 2],
  [/\bmercoled[iì](?![\wà-ù])/, 3],
  [/\bgioved[iì](?![\wà-ù])/, 4],
  [/\bvenerd[iì](?![\wà-ù])/, 5],
  [/\bsabato\b/, 6],
];
const ALTRO_IERI_RE = /\b(?:l['’]\s*)?altr[oa]\s*ieri\b|\baltroieri\b|\bavantieri\b/g;
const EXPLICIT_DATE_RE = /\b\d{1,2}\s*[/.-]\s*\d{1,2}\b|\b\d{1,2}\s+(?:gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre)\b/;

/**
 * Il giorno PASSATO (o oggi) che il messaggio indica a parole, risolto in codice: il modello sbagliava i conti
 * (15/11/2026, domenica: «l'altro ieri» è finito su giovedì 12 invece che su venerdì 13). Di notte vale il giorno percepito.
 * null se non nomina un giorno, ne nomina più d'uno, ha una data esplicita («13/11», «13 novembre») o parla di futuro.
 */
export function spokenPastDay(text: string, now: Date = new Date()): string | null {
  let t = text.toLowerCase();
  if (EXPLICIT_DATE_RE.test(t) || /\b(prossim[oa]|domani|dopodomani)\b/.test(t)) return null;
  const p = perceivedTodayKey(now);
  const yesterday = localHourDecimal(now) < 5 ? p : addDays(p, -1);
  const days = new Set<string>();
  const withoutAltro = t.replace(ALTRO_IERI_RE, " ");
  if (withoutAltro !== t) days.add(addDays(yesterday, -1));
  t = withoutAltro;
  if (/\bieri\b/.test(t)) days.add(yesterday);
  if (/\b(oggi|stamattina|stamani|stasera|stamane)\b/.test(t)) days.add(p);
  const last = /\b(scors[oa]|passat[oa])\b/.test(t);
  for (const [re, wd] of WEEKDAY_RE) {
    if (!re.test(t)) continue;
    let back = (weekdayOf(p) - wd + 7) % 7;
    if (back === 0 && last) back = 7;
    days.add(addDays(p, -back));
  }
  return days.size === 1 ? [...days][0] : null;
}

/** Oggi, ieri e l'altro ieri già calcolati (col giorno della settimana) per i prompt: il modello non deve rifare i conti. */
export function relativeDaysHint(now: Date = new Date()): string {
  const p = perceivedTodayKey(now);
  const yesterday = localHourDecimal(now) < 5 ? p : addDays(p, -1);
  const f = (k: string) => `${formatDayLong(k)} (${k})`;
  return `Oggi è ${f(p)}; «ieri» = ${f(yesterday)}; «l'altro ieri» = ${f(addDays(yesterday, -1))}. Usa queste date, non ricalcolarle.${nightDaysHint(now)}`;
}
