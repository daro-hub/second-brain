/**
 * Carica nel database le idee di startup che Francesco teneva su Notion (stato "da_analizzare").
 * Idempotente: salta i titoli già presenti. Serve la tabella (migrazione 0029) e le chiavi Supabase nell'ambiente.
 * `set -a; . ./.env.local; set +a; npx tsx scripts/seed-ideas.ts`
 */
export {};
const { addIdea } = await import("../src/lib/ideas");

const IDEAS: [string, string][] = [
  ["GPS tracker per mezzi di trasporto pubblici", ""],
  ["App freelancer", ""],
  ["App protezione civile", ""],
  ["App microlearning", ""],
  ["Match tra chi ha idee di business e chi lavora in quel settore", "Mettere a contatto gente che ha idee per business con coloro che lavorano in quel settore e possono metterla in pratica."],
  ["Circondarsi di giovani stimolanti senza andare in America", "Modi per essere circondati da altri giovani stimolanti senza dover andare in America."],
  ["Parcheggiare la macchina col telefono", ""],
  ["Tracking del traffico per decidere i prezzi della pubblicità", ""],
  ["Tutto a domicilio con 1€ in più", "Puoi mettere un annuncio di qualcosa che vuoi comprare e dove, e con 1€ in più qualcuno a caso te lo porta a casa."],
  ["Telecamera Google Maps sulle macchine", "Telecamera collegata a Google Maps sopra a macchine semplici: Google ti paga se la usi perché gli dai le immagini."],
  ["Sgombero rifiuti e rivendita", "Il cliente ti chiama per sgomberare dalla monnezza e tutto quello che vuole buttare lo puoi rivendere."],
  ["Spray per rendere impermeabili i capelli al mare", ""],
  ["Vaso smart per piante", ""],
  ["AI desktop buddy", ""],
  ["App per dog sitter e altri lavoretti", "App per fare da dog sitter o altri lavoretti così (babysitter esiste già) o anche idraulici."],
  ["Commercialista AI (e altri mestieri di regolamenti)", "Commercialista AI e tutti gli altri mestieri nei quali si tratta solo di memorizzare tutti i regolamenti: avvocato, notaio ecc."],
  ["Sito per trovare il miglior match per un viaggio", "Imposti se vuoi dare priorità a velocità o prezzo, mezzi preferibili ecc."],
  ["App dieta con AI", ""],
  ["Restaurare case e rivenderle", ""],
  ["Domotica centralizzata della casa", "Domotica automatizzata centralizzata: tagliaerba, aspirapolvere, cestino, piante ecc."],
  ["Agricoltura smart", ""],
  ["App prezzi più bassi dei supermercati vicini", "Vedere i prezzi più bassi dei supermercati vicini e fare la spesa."],
  ["Videogioco con soldi in palio (kill = prendi i loro soldi)", "Metti soldi per entrare in partita: se fai una kill ti prendi i loro soldi, altrimenti perdi tutto."],
  ["Regalare fiori a distanza", ""],
  ["App per DB con AI", ""],
  ["App per monitorare i competitor della tua startup", ""],
  ["Marketplace di scarti e sottoprodotti aziendali", "Molte aziende generano scarti o sottoprodotti (es. trucioli di legno, residui di plastica, sottoprodotti alimentari) che finiscono in discarica o costano per essere smaltiti, mentre altre aziende pagano per acquistare le stesse materie prime."],
  ["Sito Dolomiti", ""],
  ["Fiverr B2B", ""],
  ["App per prenotare idraulici, elettricisti ecc. con confronto prezzi", ""],
  ["Palestre prefabbricate consegnate in container", "Consegna di palestre pre fatte dentro a containers."],
  ["Sito per agevolazioni fiscali, bonus e sconti", ""],
  ["Drive-by supermercato", "Prenoti prima e passi a prendere senza scendere dall'auto."],
  ["Furgoncino di pasta fresca con sughi preparati", ""],
  ["Tinder per cercare case da comprare", ""],
  ["Software per programma di studio giornaliero", "Crea un programma di studio che ti dice ogni giorno cosa devi fare."],
  ["Marketplace di «Starter Pack» per business (micro-SaaS e MVP)", "Una piattaforma dove sviluppatori e creativi possono vendere non l'idea astratta, ma il pacchetto iniziale di progetti embrionali o abbandonati (dominio, mockup Figma, database impostato, landing page con i primi lead). Chi compra risparmia le prime 40 ore di lavoro sul codice e sulla validazione, mentre chi crea monetizza la fase iniziale «da 0 a 1» senza dover gestire il business a lungo termine."],
  ["Ecosistema per le università", "Posto dove si possono vedere le dispense di tutte le materie di tutti i corsi di tutti gli anni di tutte le università, dove si possono caricare documenti, appunti, chattare."],
  ["App per tornei di calcio di paese", ""],
  ["App tracker life (database della tua vita)", "Tutti i dati di diete, passi, ecc.: un database della tua vita."],
  ["Integrare migranti facendoli lavorare in una piantagione", "Sistema per integrare migranti e farli lavorare magari in una piantagione."],
  ["App per trovare travel buddies", ""],
  ["App per risparmiare", "Tutti i consigli su come risparmiare su ogni fronte: spese, bonus, incentivi, per non perdersi nulla."],
];

let added = 0;
let skipped = 0;
for (const [title, description] of IDEAS) {
  try {
    await addIdea({ title, description });
    added++;
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("Esiste già")) skipped++;
    else throw err;
  }
}
console.log(`Idee: ${added} aggiunte, ${skipped} già presenti (su ${IDEAS.length}).`);
