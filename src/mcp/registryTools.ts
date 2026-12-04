import { z } from "zod";
import { reportError } from "../lib/report";
import { runTool, TOOLS } from "../lib/tools/registry";

/** Istruzioni inviate al client MCP: Claude deve capire da subito cosa si può fare con second-brain. */
export const INSTRUCTIONS =
  "Second brain personale di Francesco. Usalo di tua iniziativa, senza che lo nomini, per: calendario (leggere, creare, spostare, cancellare eventi: calendar_*), " +
  "promemoria, lista della spesa, mail (ricerca e bozze), palestra, salute e Strava, ore di lavoro, università, umore, note e fatti personali (kb_*).";

/** Gli strumenti del registro (gli stessi del bot e dell'MCP remoto) anche sul server stdio locale. */
export const registryToolDefs = TOOLS.map((t) => ({
  name: t.name,
  description: t.description,
  inputSchema: z.toJSONSchema(t.schema, { io: "input" }) as { type: "object" },
  annotations: { readOnlyHint: !t.write, destructiveHint: false, openWorldHint: true },
}));

export async function callRegistryTool(name: string, args: unknown) {
  if (!TOOLS.some((t) => t.name === name)) return undefined;
  const out = await runTool(name, args);
  if (out.isError) reportError(`mcp-stdio/${name}`, new Error(out.text), { expected: true });
  return { content: [{ type: "text" as const, text: out.text }], isError: out.isError };
}
