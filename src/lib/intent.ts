import OpenAI from "openai";
import { formatHistory, type Turn } from "./chatHistory";
import { parseCalendarOps, type CalendarOp } from "./agenda";
import { SITE_TOPICS, type SiteTopic } from "./siteData";
import { describeTopic, type ActiveTopic } from "./topicFormat";
import { MUSCLE_GROUPS } from "./gym";
import { isEnabled, type Module } from "./modules";
import { activeSiteTopics } from "./siteData";
import { OWNER } from "./owner";
import { relativeDaysHint } from "./time";

/** Ore di lavoro: add = ore in più (anche la prima registrazione), set = il totale del giorno, remove = ore da togliere. */
export type WorkMode = "add" | "set" | "remove";
import { BOT_MODEL, NO_REASONING } from "./llm";

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

/**
 * Una serie da registrare. weightKg/reps null = "come l'ultima volta" (sameAsLast) oppure da chiedere.
 * weightKg 0 = esercizio a corpo libero.
 */
export interface WorkoutRequest {
  exercise: string;
  weightKg: number | null;
  reps: number | null;
  sets: number;
  muscleGroup?: string;
  sameAsLast: boolean;
  /** "come l'ultima volta / oggi uguale": il valore della sessione PRECEDENTE, non la serie appena fatta oggi */
  fromPreviousSession?: boolean;
  /** "no intendevo row", "ho sbagliato": sostituisce l'ULTIMA serie registrata oggi invece di aggiungerne una */
  correction?: boolean;
}

export type MessageIntent =
  | { type: "workout"; entries: WorkoutRequest[] }
  | { type: "clarify"; question: string }
  | { type: "gym_plan"; muscleGroups?: string[] }
  | { type: "ask"; question: string }
  | { type: "unsupported"; what: string }
  | { type: "exercise_query"; exercise: string }
  | { type: "session_query"; muscleGroup: string }
  | { type: "password_request"; itemName: string }
  | { type: "github_query"; repoName: string }
  | { type: "linear_query"; term: string }
  | { type: "slack_query"; term: string }
  | { type: "calendar_query"; startDate: string | null; endDate: string | null }
  | {
      type: "calendar_add";
      summary: string;
      date: string;
      startTime: string;
      endTime: string | null;
      location: string | null;
    }
  | { type: "calendar_change"; ops: CalendarOp[] }
  | { type: "strava_query" }
  | { type: "study_schedule_query"; date: string }
  | { type: "shopping_add"; items: string[] }
  | { type: "shopping_done"; items: string[] }
  | { type: "shopping_query" }
  | { type: "steps_query"; startDate: string; endDate: string }
  | { type: "health_query"; metricNames: string[]; startDate: string; endDate: string }
  | { type: "email_query"; query: string }
  | { type: "energy_query" }
  | { type: "usage_query"; service: string | null }
  | { type: "site_query"; topics: SiteTopic[]; date: string | null }
  | { type: "life_log"; kind: "knowledge" | "social" | "reflection" | "work"; area: string | null; minutes: number | null; note: string; date: string | null; mode?: WorkMode }
  | { type: "reminder_add"; text: string; date: string | null; time: string | null; inMinutes: number | null; calendar: boolean }
  | { type: "reminder_query" }
  | { type: "reminder_done"; texts: string[] }
  | { type: "none"; save: boolean };

/** Sotto questa sicurezza il bot non indovina: chiede. */
export const MIN_CONFIDENCE = 0.55;

/** Modulo da cui dipende ogni intento (null = sempre disponibile). */
const INTENT_MODULE: Partial<Record<MessageIntent["type"], Module>> = {
  password_request: "bitwarden",
  github_query: "github",
  linear_query: "linear",
  slack_query: "slack",
  calendar_query: "calendar",
  calendar_add: "calendar",
  calendar_change: "calendar",
  study_schedule_query: "uni",
  email_query: "email",
};

/**
 * Un intento di un modulo spento diventa «unsupported»: il modello li propone comunque perché il prompt li elenca,
 * ma in questa installazione l'integrazione non c'è e il codice sotto non deve nemmeno tentare di chiamarla.
 */
export function gateIntent(intent: MessageIntent): MessageIntent {
  const mod = INTENT_MODULE[intent.type] ?? (intent.type === "life_log" && intent.kind === "work" ? "work" : undefined);
  if (mod && !isEnabled(mod)) return { type: "unsupported", what: "questa funzione" };
  if (intent.type === "site_query") {
    const topics = activeSiteTopics(intent.topics);
    return topics.length ? { ...intent, topics } : { type: "unsupported", what: "questo dato" };
  }
  if (intent.type === "reminder_add" && intent.calendar && !isEnabled("calendar")) return { ...intent, calendar: false };
  return intent;
}

export async function classifyMessage(text: string, history: Turn[] = [], topic: ActiveTopic | null = null): Promise<MessageIntent> {
  return gateIntent(await classifyMessageRaw(text, history, topic));
}

async function classifyMessageRaw(text: string, history: Turn[] = [], topic: ActiveTopic | null = null): Promise<MessageIntent> {
  const res = await openai.chat.completions.create({
    model: BOT_MODEL,
    ...NO_REASONING, // senza ragionamento: stessa precisione sull'eval, latenza -22%
    response_format: { type: "json_object" },
    messages: [
      {
        role: "system",
        content: `${relativeDaysHint()} Classifica un messaggio in italiano in una di queste categorie, rispondendo SOLO con JSON.

REGOLE GENERALI (valgono per ogni categoria):
- Scegli per SIGNIFICATO, non per parole singole: capisci cosa ${OWNER} vuole ottenere, anche se è scritto male, in breve o con parole di un altro ambito.
- Il messaggio è spesso il SEGUITO di quello prima ("tutti", "dammi i pesi", "e ieri?", "quello di lavoro", "sì"): usa l'argomento attivo e la conversazione recente per capire a cosa si riferisce, e resta su quell'argomento finché non cambia chiaramente.
- La conversazione recente serve a capire i riferimenti, NON è una fonte di dati: non dedurne piani, orari o numeri.
- Se PROTESTA, CORREGGE o CHIEDE CONTO di una cosa che Aira ha appena fatto o detto, in qualunque ambito («hai sbagliato giorno», «ma oggi è domenica, quindi era venerdì», «hai corretto?», «l'hai salvato?», «controlla che sia giusto»), è "unsupported": l'agente a strumenti legge i dati veri e corregge. Mai "none": la chat non vede né modifica i dati. Fa eccezione la correzione che dà solo il nuovo valore («anzi 6», «no, 8 ore», «70 non 60»), che resta nella sua categoria.
- Mai "none" per una richiesta sui SUOI dati o azioni a suo nome: o rientra in una categoria sotto, oppure è "unsupported" (vedi 12). "none" è solo conversazione, informazioni generali, pensieri da ricordare.
- ECCEZIONE: le domande su PERSONE e fatti personali che ${OWNER} ha raccontato ad Aira ("chi è Checco?", "che persone conosco?", "chi sono i miei amici?", "cosa sai di Nicole?", "dove vivo?") non sono "unsupported": la risposta sta nella knowledge base dei suoi appunti, quindi sono "none" con "save": false. Non vale per le DATE (compleanni, quando è successo qualcosa): quelle seguono la regola sotto.
- Sono "unsupported" (le risolve l'agente a strumenti, che legge calendario e tracker ore su qualunque intervallo): le domande su QUANDO è successa o quando cade una cosa senza una data nel messaggio (viaggi, eventi passati, compleanni: "quando sono stato a Barcellona?", "quando è il compleanno della mamma?"); le domande su ore o compensi di lavoro di un mese o di un intervallo di date preciso diverso dagli ultimi 7 giorni ("a ottobre", "dal 20 al 26 ottobre"); le domande che incrociano due fonti (es. le ore di lavoro nei giorni in cui aveva la palestra in calendario). Anche tutto ciò che riguarda le sue IDEE DI STARTUP (salvarne una nuova, "ho un'idea:", aggiungere o cambiare qualcosa a un'idea, cambiarne lo stato o chiuderla, elencarle, "a che punto è l'idea X?", ragionarci sopra): sono sue idee di business salvate nel database, non note per la knowledge base e non "none".
- Nei seguiti relativi ("e il giorno dopo?", "e quello prima?", "e la settimana dopo?") la data si calcola dal giorno di cui si stava parlando nella conversazione recente o nell'argomento attivo, NON da oggi.
- Aggiungi SEMPRE al JSON il campo "confidence" (0-1). Se è sotto 0.6 (frase ambigua, più categorie plausibili) aggiungi anche "ask": UNA domanda brevissima in italiano che offre le opzioni ("Intendi X o Y?") — meglio chiedere che sbagliare.

Categorie:
1. Una o PIÙ serie di allenamento da registrare (es. "hack 70 kg 8 reps", "leg curl 41 7", "oggi abs machine stesso peso e dragon flag anche"): {"intent": "workout", "entries": [{"exercise": string, "weightKg": number oppure null, "reps": number oppure null, "sets": number, "muscleGroup": string, "sameAsLast": boolean}]}. Regole: una voce per esercizio. Se dice "stesso peso", "come l'ultima volta", "uguale", "anche" (riferito a un esercizio già fatto) metti "sameAsLast": true e lascia a null il peso (e le reps se non le specifica). Aggiungi "fromPreviousSession": true SOLO se intende il valore dell'ALTRA volta (es. "come l'ultima volta", "oggi uguale", "come la scorsa volta", "come sempre"); false se intende la serie che ha appena fatto oggi (es. "ancora stesso peso", "un'altra serie uguale"). Per esercizi a corpo libero senza zavorra (dragon flag, trazioni, plank) il peso è 0. Se i numeri sono dati senza nome dell'esercizio (es. "41 7"), cerca l'esercizio nella conversazione recente: se è chiaro usalo, altrimenti usa il caso 1c. I plurali e i nomi parziali (es. "extension" per "leg extension") vanno comunque restituiti come li ha detti: li normalizza il codice.
1a. CORREZIONE: se ${OWNER} dice esplicitamente che la serie appena registrata era sbagliata ("no intendevo row normale", "ho sbagliato, era il chest press", "no, erano 8 reps", "INTENDEVO incline db press") restituisci il caso 1 con "correction": true sull'esercizio giusto: il codice toglie l'ultima serie e salva questa. Riporta i numeri che ${OWNER} aveva detto per quella serie nella conversazione recente (es. "66 kg 6 reps" detti prima di "no intendevo row" → row 66, 6); se quei numeri erano invece ricavati da "stesso peso"/"uguale", lascia null e metti sameAsLast true e fromPreviousSession true. "correction" è false per ogni altra serie, anche per un secondo invio dello stesso esercizio.
1b. Durante l'allenamento (il tuo ultimo messaggio contiene "Prossimo: <esercizio>" o una serie appena registrata): (a) solo le ripetizioni ("oggi 8 reps", "8") per quell'esercizio = stesso peso dell'ultima volta: workout con weightKg null, sameAsLast true, fromPreviousSession true e reps indicate, NON chiedere il peso; (b) solo il nome di un esercizio, anche con "?" ("Overhead?", "e l'hammer?") = vuole sapere cosa ha fatto l'ultima volta, anche se non è il "Prossimo" proposto (sta saltando l'ordine): exercise_query su quell'esercizio, NON chiedere "intendi il peso o il prossimo esercizio?"; (c) "dimmi il peso" dopo un esercizio nominato = exercise_query su quell'esercizio.
1c. Dati di un allenamento incompleti o ambigui che non si risolvono dalla conversazione recente (es. "41 7" senza esercizio, "ho fatto 50 kg" senza reps né esercizio): {"intent": "clarify", "question": string} dove "question" è UNA domanda brevissima in italiano che chiede solo ciò che manca (es. "Per quale esercizio? 41 kg × 7 reps"). Se invece ${OWNER} sta rispondendo a una domanda che gli hai appena fatto nella conversazione recente (es. scrive solo "Leg curl" dopo "per quale esercizio?"), combina con i numeri già detti e restituisci il caso 1.
1d. Se il messaggio è SOLO il nome di un esercizio, senza numeri né altro (es. "cable lateral", "leg curl", "panca"), ${OWNER} vuole sapere quanto faceva: è exercise_query con confidenza alta, MAI "ask" — salvo che Aira gli abbia appena chiesto per quale esercizio (allora è il caso 1 con i numeri già detti). Domanda sullo storico/record di un esercizio (es. "quanto facevo di leg extension?", "qual è il mio massimo di panca?", "che peso uso al leg curl?"): {"intent": "exercise_query", "exercise": string}
2. Annuncio di un tipo di allenamento senza numeri specifici, per sapere cosa fatto l'ultima volta (es. "oggi faccio petto", "allenamento schiena", "schiena e bicipiti"): {"intent": "session_query", "muscleGroup": string} — se cita più gruppi, riporta la frase dei gruppi così com'è (es. "schiena e bicipiti").
2b. Domanda su COSA allenare oggi / la scheda / i pesi da usare (es. "cosa devo allenare oggi?", "che allenamento faccio oggi?", "dammi la scheda", "dammi i pesi", "cosa faccio in palestra?", "tutti" come risposta a "per quali esercizi?"): {"intent": "gym_plan"} — se chiede gli esercizi o i pesi di UN gruppo (es. "dimmi gli esercizi della schiena", "i pesi del petto") aggiungi "muscleGroups": [i gruppi chiesti, tra quelli elencati in fondo], altrimenti niente muscleGroups — NON è session_query (quello è solo quando dice i gruppi che farà) e NON è exercise_query (quello è un esercizio preciso).
3. Richiesta di recuperare una password salvata (es. "password di Supabase", "mi serve la password del progetto Longevity", "password wifi"): {"intent": "password_request", "itemName": string}
4. Domanda su un repository GitHub/progetto di codice, compreso il LINK del progetto (repository o sito online su Vercel) (es. "il link di Orbis", "cosa fa Scolastica", "parlami del progetto Longevity", "dammi il link del second brain"): {"intent": "github_query", "repoName": string}. Se il messaggio è un seguito riferito a un progetto della conversazione recente (es. "vercel", "il sito", "quello online", "il link del deploy"), "repoName" è QUEL progetto, mai la parola "vercel" o "sito". Se chiede i link o l'elenco di TUTTI i progetti pubblici/online (es. "i miei progetti pubblici", "dammi i link dei miei progetti", "cosa ho online?"), "repoName" è "*"
5. Domanda su issue/task di lavoro Linear (es. "a che punto è l'issue sull'audio?", "ci sono task aperti su AMU-803?"): {"intent": "linear_query", "term": string}
5b. Domanda su cosa hanno detto, scritto o deciso i colleghi nelle conversazioni di lavoro, anche senza nominare Slack (es. "cosa ha detto Luca sul rilascio?", "cosa avevamo deciso sul nuovo logo?", "se n'è parlato in canale del beacon?"): {"intent": "slack_query", "term": string} — "term" sono le parole chiave dell'argomento (es. "rilascio", "nuovo logo"). NON è email_query se non parla di mail, NON è linear_query se non parla di issue o task.
6. Domanda sul calendario/agenda/impegni generici, NON di studio (es. "cosa ho in agenda?", "quali sono i prossimi impegni?", "domani cosa devo fare?", "che riunioni ho giovedì?", "dammi il link del meet di lavoro", "qual è il link della call delle 15?" [per queste il giorno è oggi se non detto]): {"intent": "calendar_query", "startDate": "YYYY-MM-DD oppure null", "endDate": "YYYY-MM-DD oppure null"} — se la domanda riguarda un giorno o un periodo preciso (domani, lunedì, questa settimana, nel weekend) risolvi tu le date assolute usando la data di oggi sopra (stesso giorno in startDate ed endDate per un giorno solo); se è generica (prossimi impegni) metti null in entrambi.
6b. Richiesta di AGGIUNGERE e/o SPOSTARE eventi del calendario (es. "domani alle 18 ho il dentista", "venerdì alle 10 riunione con Marco", "l'assemblea è alle 20", "sposta la riunione alle 15", "l'assemblea è alle 20 ma devo passare da Nicole alle 19:45"): {"intent": "calendar_change", "operations": [...]}. Un messaggio può contenere PIÙ operazioni: restituiscine una per ciascuna, mai ignorarne nessuna. Ogni operazione è una tra: {"op": "add", "summary": string, "date": "YYYY-MM-DD", "startTime": "HH:MM", "endTime": "HH:MM oppure null se non specificato — in quel caso l'impegno è PUNTUALE, senza durata: NON inventarne una", "location": string oppure null} per un evento NUOVO; {"op": "update", "match": "parole chiave del titolo dell'evento già esistente (es. \"assemblea\")", "date": "YYYY-MM-DD" del giorno in cui l'evento si trova, "startTime": "HH:MM" nuovo orario di inizio (se l'orario non cambia, è quello attuale), "endTime": "HH:MM oppure null se la durata resta invariata", "noDuration": true SOLO se ${OWNER} dice che l'evento non ha una durata / è solo un orario in cui fare una cosa (es. "passare da Nicole non ha una durata, va fatto a quell'ora"), altrimenti false} quando l'utente CORREGGE l'orario di un evento che esiste già (di solito perché nella conversazione recente il bot gli ha mostrato un orario sbagliato: "l'assemblea è alle 20", "non è alle 19:30 ma alle 20"). Risolvi tu le date assolute da riferimenti relativi ("domani", "venerdì", "stasera" = oggi) usando la data di oggi sopra; se la data non è detta, usa quella della conversazione recente, altrimenti oggi. ATTENZIONE: calendar_change sa solo aggiungere un evento o correggere l'orario di uno esistente. Se la richiesta chiede anche di CANCELLARE/TOGLIERE/RINOMINARE eventi, di riorganizzare più giorni o la settimana, o di cambiare il calendario insieme ad altre azioni (promemoria da cancellare...), NON è calendar_change: è "unsupported" (la gestisce l'agente a strumenti, che sa fare tutto).
7. Domanda sulle attività sportive/corse/allenamenti tracciati su Strava (es. "quanto ho corso questa settimana?", "le mie ultime attività Strava"), anche quando chiede di ANALIZZARE i dati di corsa o di costruire un piano/consigli di allenamento di corsa per una gara (es. "guarda i miei dati sulla corsa e dimmi come strutturare gli allenamenti per una gara di un'ora"): {"intent": "strava_query"}
7b. Domanda sull'orario di studio/lezioni universitarie per un giorno specifico (es. "domani cosa devo studiare?", "che lezioni ho lunedì?", "cosa ho di studio oggi?") — DIVERSA da una domanda sul calendario/agenda generica, è specifica sull'orario di studio/università: {"intent": "study_schedule_query", "date": "YYYY-MM-DD" (risolvi tu la data assoluta da riferimenti relativi come "domani"/"oggi"/"lunedì" usando la data di oggi sopra)}
8. Aggiunta di uno o più articoli alla lista della spesa (es. "compra latte", oppure un messaggio che è SOLO il nome di uno o più prodotti alimentari o per la casa, senza verbo né altro contesto: "latte", "pane e uova", "carta igienica", "kefir" — in quel caso è sempre shopping_add, mai conversazione, "aggiungi pane e uova alla lista", "manca il detersivo", "finito il caffè" = è terminato, va comprato): {"intent": "shopping_add", "items": string[]}
9. Articoli comprati/da togliere dalla lista della spesa (es. "ho preso il latte", "ho comprato pane e uova", "togli il detersivo dalla lista"): {"intent": "shopping_done", "items": string[]}
10. Domanda sulla lista della spesa attuale (es. "cosa devo comprare?", "lista della spesa", "cosa manca?"): {"intent": "shopping_query"}
10b. Domanda sui passi fatti/camminata/attività quotidiana (es. "quanti passi ho fatto ieri?", "come sto andando a passi questo mese?", "fammi un recap dei passi dell'ultima settimana"): {"intent": "steps_query", "startDate": "YYYY-MM-DD", "endDate": "YYYY-MM-DD"} — risolvi tu l'intervallo assoluto da riferimenti relativi usando la data di oggi sopra (es. "ieri" = un solo giorno, "questo mese" = dal 1° del mese corrente a oggi, "ultima settimana"/"ultimi 7 giorni" = ultimi 7 giorni inclusi oggi, nessun riferimento esplicito = ultimi 7 giorni).
10c. Domanda su dati di salute/alimentazione/battito/corpo tracciati via Apple Health (es. "quante calorie ho mangiato oggi?", "quante proteine ho preso?", "come sta andando il battito?", "quanto peso ora?" [solo se non già coperto da una nota profilo], "come sto dormendo?") — DIVERSA da steps_query (quella è solo passi/camminata): {"intent": "health_query", "metricNames": string[], "startDate": "YYYY-MM-DD", "endDate": "YYYY-MM-DD"}. "metricNames" è un array con una o più di queste chiavi esatte, solo quelle pertinenti alla domanda: dietary_energy (calorie mangiate), protein (proteine), carbohydrates (carboidrati), total_fat (grassi), saturated_fat (grassi saturi), dietary_sugar (zuccheri), fiber (fibre), heart_rate (battito cardiaco), resting_heart_rate (battito a riposo), active_energy (calorie attive bruciate), basal_energy_burned (metabolismo basale), walking_running_distance (distanza percorsa), weight_body_mass (peso corporeo), sleep_analysis (sonno), blood_pressure (pressione). Risolvi l'intervallo di date come per steps_query (nessun riferimento esplicito = ultimi 7 giorni).
10d. Domanda su qualcosa che bisogna cercare nelle email/Gmail (es. "cerca nelle mie email...", "c'è una mail di Martina su...", "trovami il link che mi ha mandato..."): {"intent": "email_query", "query": string} — "query" è una query di ricerca Gmail valida (puoi usare operatori come "from:", "subject:", parole chiave), costruita dal contenuto della richiesta (es. "mail di Martina con un cliente sui totem" -> "from:martina totem").
10e. Domanda sul bilancio calorico / deficit / surplus / fabbisogno / dimagrimento / quanto peso perderò (es. "sono in deficit oggi?", "quanto deficit ho fatto questa settimana?", "quanti chili perdo se continuo così?", "quante calorie posso ancora mangiare?"): {"intent": "energy_query"}
10f. Domanda su crediti, costi, spesa, consumi o token dell'intelligenza artificiale del second brain / di Aira / del bot / di OpenAI (es. "quanti crediti ho consumato?", "quanto sto spendendo di OpenAI?", "quanti crediti mi restano?", "quanto costa Aira?", "quanti token ho usato?"): {"intent": "usage_query", "service": null oppure il nome di un ALTRO servizio se lo cita esplicitamente (es. "vercel", "supabase", "anthropic")}. Per il second brain i crediti sono quelli OpenAI: NON serve chiedere di quale servizio si parla. Se il messaggio è la risposta a una tua domanda su quale servizio intendesse (es. "per il mio second brain" dopo "quanti crediti ho consumato?"), restituisci usage_query.
10g. Domanda su un dato che il SITO mostra e che non è coperto dai casi sopra: {"intent": "site_query", "topics": [...], "date": "YYYY-MM-DD oppure null"}. "topics" (da 1 a 4) sceglie tra: "pilastri" (punteggi/radar dei 5 pilastri studio-salute-allenamento-umore-lavoro, indice di equilibrio, trend, "come sto andando?", "qual è il mio punto debole?"); "oggi" (riepilogo di una giornata: pasti, calorie, macro, passi, battito, notte, allenamenti, lezioni, eventi — "com'è andata oggi/ieri?"; metti in "date" il giorno se non è oggi); "studio" (piano di studi, laurea, CFU, media, esami pianificati, materie superate/mancanti/in corso); "settimana" (ultimi 7 giorni e ore di studio/lezione/allenamento della settimana); "allenamento" (forza per gruppo muscolare, livelli, massimali stimati, cuore e sessioni, carico settimanale — NON il singolo esercizio, quello è exercise_query); "equilibrio" (bilancio/equilibrio della vita della settimana); "incroci" (correlazioni tra sonno/battito/allenamento/cibo/passi/orari); "aira" (stato di Aira: integrazioni, rete neurale/base di conoscenza, bot Telegram); "conoscenza" (cultura generale: registro delle aree, pillole inviate e punteggio di cultura, relazioni, riflessione mensile); "umore" (diario serale: umore, energia, stress… e andamento, correlazioni con allenamento/lavoro/passi); "lavoro" (ore di lavoro degli ultimi 7/28/90 giorni, dettaglio dell'ultima settimana, giorni lavorati, incrocio coi commit GitHub dell'organizzazione, pagamenti ricevuti e quanto resta da incassare, «quanto mi devono»; per un mese o un intervallo di date preciso vale la regola sulle domande "unsupported"); "profilo" (dati formali su ${OWNER}: data di nascita, residenza, altezza, email, studi — «quando sono nato?», «che età ho?»); "universita" (appunti e file delle lezioni). Usa più argomenti se la domanda ne tocca più d'uno. In generale: se ${OWNER} chiede un dato che vede sul sito, è site_query (o uno dei casi dedicati sopra).
10h. ${OWNER} REGISTRA qualcosa della sua vita: {"intent": "life_log", "kind": "knowledge" | "social" | "reflection" | "work", "area": una tra filosofia, psicologia, letteratura, scienze, fisica, geografia, storia, lingue, politica (solo per knowledge), "minutes": numero (per knowledge e work), "note": testo, "date": "YYYY-MM-DD" (solo per work: SEMPRE la data del giorno a cui si riferiscono le ore, anche se è oggi; risolvi tu «ieri», «1/11», «lunedì»), "mode": "add" | "set" | "remove" (solo per work: add = ore lavorate o da aggiungere, «ho lavorato 3 ore», «segna 5 ore», «aggiungi un'ora», «aggiungine 2»; set = il TOTALE del giorno o una correzione del totale, «in totale 5 ore», «rimetti 5 ore», «sono 6, non 5», «correggi a 4 ore», «cancella le ore di ieri» = set con minutes 0; remove = ore da togliere, «togli un'ora», «levane 2»)}. knowledge = una sessione di lettura/studio/ascolto su un'area di conoscenza (es. "ho letto 30 minuti di filosofia", "20 min di inglese" = lingue); social = ha visto o sentito amici/famiglia (es. "sono uscito con gli amici", "cena con i miei"), note = con chi/cosa; work = ore di LAVORO da segnare nel tracker (es. "oggi ho lavorato 3 ore al totem", "segna 90 minuti di call", "ieri 4 ore sul gestionale"): minutes = durata in minuti, note = cosa ha fatto, date se non è oggi; Se l'ultimo messaggio di Aira chiedeva quante ore ha lavorato in un giorno e il messaggio è un numero o una correzione («anzi 10», «no, 8 ore», «10 ore l'1/11»), è life_log work su QUELLA data: NON chiedere se sono ore o euro, «euro» solo se parla esplicitamente di soldi; se PROTESTA o chiede conto di una registrazione appena fatta («ma come 5 ore?», «ti avevo chiesto di aggiungerne una», «perché sono 5?») NON è una nuova registrazione: è "unsupported" (l'agente legge il tracker e corregge); importi in euro (extra, rimborsi, trattenute) sono "unsupported", mai life_log; reflection = una riflessione sulla direzione del suo lavoro (es. "la mia direzione di lavoro: voglio diventare CTO...").
10i. ${OWNER} chiede di RICORDARGLI di fare qualcosa, o di tenere a mente un'attività da fare (es. "ricordami di chiamare Nicole", "ricordami di comprare il regalo", "tra due ore ricordami di uscire il cane", "stasera ricordami le medicine", "domani mattina devo ricordarmi di mandare la mail", "dammi un promemoria per il bonifico venerdì", "ricordamelo più tardi" riferito a una cosa appena detta): {"intent": "reminder_add", "text": string, "date": "YYYY-MM-DD oppure null", "time": "HH:MM oppure null", "inMinutes": numero oppure null, "calendar": boolean}. "text" è SOLO l'attività, breve, all'infinito e senza "ricordami" (es. "chiamare Nicole", "uscire il cane"). Quando: se dice un intervallo relativo ("tra due ore", "fra mezz'ora", "tra 10 minuti") metti "inMinutes" e lascia date/time null; se dice un giorno e/o un'ora risolvi tu la data assoluta con quella di oggi sopra ("domani", "venerdì", "stasera" = oggi) in "date" e l'ora in "time" (24h; "domani mattina" = 09:00, "stasera" = 20:00, "nel pomeriggio" = 15:00, "a pranzo" = 13:00); se dice solo il giorno ("venerdì") date sì e time null; se NON dice nessun momento ("ricordami di comprare X") metti tutto a null: è un promemoria aperto, il bot lo mostra nel riepilogo della sera. NON inventare mai un orario. "calendar": true SOLO se dice esplicitamente di metterlo in calendario/agenda. NON è reminder_add se è un evento con un luogo o persone ("domani alle 18 ho il dentista", "venerdì riunione con Marco" = calendar_change) né un articolo da comprare per la spesa ("manca il latte" = shopping_add).
10m. ${OWNER} dice che ha FATTO una cosa che era tra i promemoria aperti, o chiede di toglierla/cancellarla/segnarla come fatta (es. "ho richiesto a Marco il token, toglilo dai promemoria", "ho pubblicato l'app mobile", "ho completato il piano CTO", "il promemoria del dentista è fatto", "cancella il promemoria sul regalo"): {"intent": "reminder_done", "texts": string[]}. "texts" ha una voce breve per ogni cosa fatta/da togliere, con le sue parole (es. ["token monitoraggio musei", "app mobile"]). Un messaggio può contenerne più di una. Se è solo un fatto raccontato senza legame con cose da fare ("ho pubblicato un post") resta "none".
10l. Domanda sui promemoria aperti (es. "che promemoria ho?", "cosa devo ricordarmi?", "cosa mi avevi segnato da fare?", "lista dei promemoria"): {"intent": "reminder_query"}
12. Richiesta su un dato SUO o un'azione a suo nome che nessuna categoria sopra copre (es. conto in banca, bollette, voli, musica, domotica, previsioni di cose personali, inviare messaggi a qualcuno): {"intent": "unsupported", "what": "cosa chiede, in poche parole, come nome o azione NEUTRA senza pronomi né terza persona (es. \"conto in banca\", \"inviare un messaggio a Marco\")"}. NON usarla per domande su persone, amici, conoscenti o fatti che ${OWNER} ha raccontato: quelle sono "none" con "save": false — NON è "none" e NON va forzata nella categoria più vicina.
11. Nessuno dei precedenti. Qui devi anche decidere se il messaggio contiene un'informazione/fatto che vale la pena ricordare per il futuro (es. una nota, un pensiero, un dato su di sé) oppure se è solo una domanda, una richiesta, un commento di passaggio o un testo senza vero valore informativo da conservare (es. trascrizione vocale rumorosa, "ciao", "ok", una domanda retorica): {"intent": "none", "save": boolean}
"muscleGroup" è una tra: petto, schiena, spalle, bicipiti, tricipiti, gambe, addome. Normalizza "exercise" in minuscolo. Se "sets" non è specificato, usa 1. "itemName" è il nome breve della voce da cercare nel vault (es. "Supabase", "Longevity"). "repoName" è il nome breve del repository (es. "Orbis", "Scolastica", "second-brain"). "term" è il testo/termine chiave da cercare su Linear. Per "shopping_add"/"shopping_done", "items" è l'elenco dei nomi degli articoli in minuscolo, al singolare dove ha senso (es. "uova" resta "uova").`,
      },
      ...(describeTopic(topic) ? [{ role: "system" as const, content: describeTopic(topic) }] : []),
      ...(history.length
        ? [
            {
              role: "system" as const,
              content: `Conversazione recente (serve a capire riferimenti come "quello", "stesso peso", risposte brevi a una tua domanda, numeri senza nome). Classifica SOLO l'ultimo messaggio dell'utente, usando questo contesto:\n${formatHistory(history)}`,
            },
          ]
        : []),
      { role: "user", content: text },
    ],
  });
  const parsed = JSON.parse(res.choices[0].message.content!);

  // poco sicuro: si chiede invece di indovinare (il default 1 lascia invariato il comportamento se il campo manca)
  const confidence = Number.isFinite(Number(parsed.confidence)) ? Number(parsed.confidence) : 1;
  if (confidence < MIN_CONFIDENCE && typeof parsed.ask === "string" && parsed.ask.trim()) {
    return { type: "ask", question: parsed.ask.trim() };
  }
  if (parsed.intent === "unsupported") {
    return { type: "unsupported", what: String(parsed.what ?? "").trim() || "questa richiesta" };
  }

  if (parsed.intent === "workout" && Array.isArray(parsed.entries) && parsed.entries.length) {
    const num = (v: unknown): number | null => (v === null || v === undefined || v === "" || Number.isNaN(Number(v)) ? null : Number(v));
    return {
      type: "workout",
      entries: parsed.entries
        .filter((e: { exercise?: unknown }) => e && e.exercise)
        .map((e: Record<string, unknown>) => ({
          exercise: String(e.exercise).toLowerCase().trim(),
          weightKg: num(e.weightKg),
          reps: num(e.reps),
          sets: num(e.sets) ?? 1,
          muscleGroup: e.muscleGroup ? String(e.muscleGroup).toLowerCase().trim() : undefined,
          sameAsLast: Boolean(e.sameAsLast),
          fromPreviousSession: Boolean(e.fromPreviousSession),
          correction: Boolean(e.correction),
        })),
    };
  }
  if (parsed.intent === "gym_plan") {
    const muscleGroups = Array.isArray(parsed.muscleGroups) ? parsed.muscleGroups.map((g: unknown) => String(g).toLowerCase().trim()).filter((g: string) => (MUSCLE_GROUPS as readonly string[]).includes(g)) : [];
    return muscleGroups.length ? { type: "gym_plan", muscleGroups } : { type: "gym_plan" };
  }
  if (parsed.intent === "clarify" && parsed.question) {
    return { type: "clarify", question: String(parsed.question).trim() };
  }
  if (parsed.intent === "exercise_query" && parsed.exercise) {
    return { type: "exercise_query", exercise: String(parsed.exercise).toLowerCase().trim() };
  }
  if (parsed.intent === "session_query" && parsed.muscleGroup) {
    return { type: "session_query", muscleGroup: String(parsed.muscleGroup).toLowerCase().trim() };
  }
  if (parsed.intent === "password_request" && parsed.itemName) {
    return { type: "password_request", itemName: String(parsed.itemName).trim() };
  }
  if (parsed.intent === "github_query" && parsed.repoName) {
    return { type: "github_query", repoName: String(parsed.repoName).trim() };
  }
  if (parsed.intent === "linear_query" && parsed.term) {
    return { type: "linear_query", term: String(parsed.term).trim() };
  }
  if (parsed.intent === "slack_query" && parsed.term) {
    return { type: "slack_query", term: String(parsed.term).trim() };
  }
  if (parsed.intent === "calendar_query") {
    const ok = (v: unknown) => typeof v === "string" && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(v);
    return {
      type: "calendar_query",
      startDate: ok(parsed.startDate) && ok(parsed.endDate) ? parsed.startDate : null,
      endDate: ok(parsed.startDate) && ok(parsed.endDate) ? parsed.endDate : null,
    };
  }
  if (parsed.intent === "calendar_change") {
    const ops = parseCalendarOps(parsed.operations);
    if (ops.length) return { type: "calendar_change", ops };
  }
  if (parsed.intent === "calendar_add" && parsed.summary && parsed.date && parsed.startTime) {
    return {
      type: "calendar_add",
      summary: String(parsed.summary).trim(),
      date: String(parsed.date).trim(),
      startTime: String(parsed.startTime).trim(),
      endTime: parsed.endTime ? String(parsed.endTime).trim() : null,
      location: parsed.location ? String(parsed.location).trim() : null,
    };
  }
  if (parsed.intent === "strava_query") {
    return { type: "strava_query" };
  }
  if (parsed.intent === "study_schedule_query" && parsed.date) {
    return { type: "study_schedule_query", date: String(parsed.date).trim() };
  }
  if (parsed.intent === "shopping_add" && Array.isArray(parsed.items) && parsed.items.length) {
    return { type: "shopping_add", items: parsed.items.map((i: string) => String(i).trim()) };
  }
  if (parsed.intent === "shopping_done" && Array.isArray(parsed.items) && parsed.items.length) {
    return { type: "shopping_done", items: parsed.items.map((i: string) => String(i).trim()) };
  }
  if (parsed.intent === "shopping_query") {
    return { type: "shopping_query" };
  }
  if (parsed.intent === "steps_query" && parsed.startDate && parsed.endDate) {
    return { type: "steps_query", startDate: String(parsed.startDate).trim(), endDate: String(parsed.endDate).trim() };
  }
  if (parsed.intent === "health_query" && Array.isArray(parsed.metricNames) && parsed.metricNames.length && parsed.startDate && parsed.endDate) {
    return {
      type: "health_query",
      metricNames: parsed.metricNames.map((m: string) => String(m).trim()),
      startDate: String(parsed.startDate).trim(),
      endDate: String(parsed.endDate).trim(),
    };
  }
  if (parsed.intent === "site_query" && Array.isArray(parsed.topics)) {
    const topics = parsed.topics.map((t: unknown) => String(t)).filter((t: string): t is SiteTopic => (SITE_TOPICS as readonly string[]).includes(t));
    if (topics.length) {
      const date = typeof parsed.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date) ? parsed.date : null;
      return { type: "site_query", topics: topics.slice(0, 4), date };
    }
  }
  if (parsed.intent === "life_log" && ["knowledge", "social", "reflection", "work"].includes(parsed.kind)) {
    return {
      type: "life_log",
      kind: parsed.kind,
      area: parsed.area ? String(parsed.area).toLowerCase().trim() : null,
      // 0 ha senso solo come totale («cancella le ore di ieri» = set 0)
      minutes: Number.isFinite(Number(parsed.minutes)) && (Number(parsed.minutes) > 0 || (parsed.mode === "set" && Number(parsed.minutes) === 0 && parsed.minutes !== null)) ? Number(parsed.minutes) : null,
      note: String(parsed.note ?? "").trim(),
      date: typeof parsed.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date) ? parsed.date : null,
      mode: parsed.mode === "set" || parsed.mode === "remove" ? parsed.mode : "add",
    };
  }
  if (parsed.intent === "reminder_add" && typeof parsed.text === "string" && parsed.text.trim()) {
    const inMin = Number(parsed.inMinutes);
    return {
      type: "reminder_add",
      text: parsed.text.trim(),
      date: typeof parsed.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date) ? parsed.date : null,
      time: typeof parsed.time === "string" && /^\d{1,2}:\d{2}$/.test(parsed.time) ? parsed.time : null,
      inMinutes: Number.isFinite(inMin) && inMin > 0 ? inMin : null,
      calendar: parsed.calendar === true,
    };
  }
  if (parsed.intent === "reminder_query") {
    return { type: "reminder_query" };
  }
  if (parsed.intent === "reminder_done" && Array.isArray(parsed.texts)) {
    const texts = parsed.texts.map((t: unknown) => String(t).trim()).filter(Boolean);
    if (texts.length) return { type: "reminder_done", texts };
  }
  if (parsed.intent === "usage_query") {
    return { type: "usage_query", service: parsed.service ? String(parsed.service).trim() : null };
  }
  if (parsed.intent === "energy_query") {
    return { type: "energy_query" };
  }
  if (parsed.intent === "email_query" && parsed.query) {
    return { type: "email_query", query: String(parsed.query).trim() };
  }
  return { type: "none", save: Boolean(parsed.save) };
}
