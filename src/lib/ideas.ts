import { supabase } from "./supabase";

/** Idee di startup: stato, motivo di chiusura e note datate. Logica pura in alto, accesso al database in basso. */

export const IDEA_STATUSES = ["da_analizzare", "idea", "in_validazione", "in_corso", "in_pausa", "chiusa"] as const;
export type IdeaStatus = (typeof IDEA_STATUSES)[number];

export const CLOSED_REASONS = ["competitor", "legale", "mercato_piccolo", "non_fattibile", "testata_fallita", "poco_interesse", "altro"] as const;
export type ClosedReason = (typeof CLOSED_REASONS)[number];

export const STATUS_LABEL: Record<IdeaStatus, string> = {
  da_analizzare: "Da analizzare",
  idea: "In fase di idea",
  in_validazione: "In validazione",
  in_corso: "In corso",
  in_pausa: "In pausa",
  chiusa: "Chiusa",
};

export const REASON_LABEL: Record<ClosedReason, string> = {
  competitor: "Competitor già presenti",
  legale: "Problemi legali",
  mercato_piccolo: "Mercato troppo piccolo",
  non_fattibile: "Non fattibile",
  testata_fallita: "Testata ma fallita",
  poco_interesse: "Poco interesse",
  altro: "Altro motivo",
};

export interface Idea {
  id: string;
  title: string;
  description: string;
  status: IdeaStatus;
  closed_reason: ClosedReason | null;
  closed_notes: string;
  notes: string;
  created_at: string;
  updated_at: string;
}

const norm = (s: string): string => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Trova le idee che corrispondono a un riferimento: id esatto, titolo esatto, poi titolo che lo contiene (o contenuto). */
export function matchIdeas<T extends { id: string; title: string }>(ideas: T[], ref: string): T[] {
  const r = ref.trim();
  if (!r) return [];
  const byId = ideas.filter((i) => i.id === r);
  if (byId.length) return byId;
  const q = norm(r);
  if (!q) return [];
  const exact = ideas.filter((i) => norm(i.title) === q);
  if (exact.length) return exact;
  const words = q.split(" ");
  return ideas.filter((i) => {
    const t = norm(i.title);
    return t.includes(q) || words.every((w) => t.includes(w));
  });
}

/** Aggiunge una nota datata in coda a quelle esistenti. */
export function appendNote(existing: string, text: string, day: string): string {
  const line = `[${day}] ${text.trim()}`;
  return existing.trim() ? `${existing.trim()}\n${line}` : line;
}

/** Controlla la coerenza stato/motivo: il motivo ha senso solo per le idee chiuse. */
export function validateStatusChange(status: IdeaStatus, reason: ClosedReason | null | undefined): string | null {
  if (status === "chiusa" && !reason) return "Per chiudere un'idea serve il motivo (closed_reason).";
  if (status !== "chiusa" && reason) return "Il motivo di chiusura vale solo per le idee chiuse.";
  return null;
}

export function formatIdeaLine(i: Pick<Idea, "title" | "status" | "closed_reason">): string {
  const tail = i.status === "chiusa" && i.closed_reason ? `chiusa: ${REASON_LABEL[i.closed_reason].toLowerCase()}` : STATUS_LABEL[i.status].toLowerCase();
  return `• ${i.title} (${tail})`;
}

const COLUMNS = "id, title, description, status, closed_reason, closed_notes, notes, created_at, updated_at";

export async function listIdeas(status?: IdeaStatus): Promise<Idea[]> {
  let q = supabase.from("startup_ideas").select(COLUMNS).order("created_at", { ascending: true });
  if (status) q = q.eq("status", status);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as Idea[];
}

/** Una sola idea da id o titolo (anche parziale). Se i candidati sono più di uno lancia un errore che li elenca. */
export async function resolveIdea(ref: string): Promise<Idea> {
  const found = matchIdeas(await listIdeas(), ref);
  if (!found.length) throw new Error(`Nessuna idea corrisponde a «${ref}».`);
  if (found.length > 1) throw new Error(`«${ref}» è ambiguo, quale intendi? ${found.slice(0, 8).map((i) => i.title).join(" | ")}`);
  return found[0];
}

export async function addIdea(input: { title: string; description?: string; status?: IdeaStatus }): Promise<Idea> {
  const title = input.title.trim();
  if (!title) throw new Error("Titolo mancante.");
  const existing = matchIdeas(await listIdeas(), title).filter((i) => norm(i.title) === norm(title));
  if (existing.length) throw new Error(`Esiste già un'idea con questo titolo: «${existing[0].title}».`);
  const { data, error } = await supabase
    .from("startup_ideas")
    .insert({ title, description: input.description?.trim() ?? "", status: input.status ?? "da_analizzare" })
    .select(COLUMNS)
    .single();
  if (error) throw error;
  return data as Idea;
}

export interface IdeaPatch {
  title?: string;
  description?: string;
  status?: IdeaStatus;
  closed_reason?: ClosedReason | null;
  closed_notes?: string;
  note?: string;
}

export async function updateIdea(ref: string, patch: IdeaPatch, day: string): Promise<Idea> {
  const idea = await resolveIdea(ref);
  const status = patch.status ?? idea.status;
  if (patch.closed_reason && status !== "chiusa") throw new Error(validateStatusChange(status, patch.closed_reason)!);
  // Fuori dallo stato "chiusa" il motivo si azzera da solo; chiudendo senza dirne uno resta quello già salvato.
  const reason = status === "chiusa" ? patch.closed_reason ?? idea.closed_reason : null;
  const problem = validateStatusChange(status, reason);
  if (problem) throw new Error(problem);
  const row: Record<string, unknown> = { updated_at: new Date().toISOString(), status, closed_reason: reason };
  if (patch.title !== undefined) row.title = patch.title.trim();
  if (patch.description !== undefined) row.description = patch.description.trim();
  if (patch.closed_notes !== undefined) row.closed_notes = patch.closed_notes.trim();
  if (patch.note) row.notes = appendNote(idea.notes, patch.note, day);
  const { data, error } = await supabase.from("startup_ideas").update(row).eq("id", idea.id).select(COLUMNS).single();
  if (error) throw error;
  return data as Idea;
}
