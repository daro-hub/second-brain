import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENAI_API_KEY ||= "sk-test";
});
vi.mock("../src/lib/supabase", () => ({ supabase: {} }));

import { callRegistryTool, registryToolDefs } from "../src/mcp/registryTools";

describe("strumenti del registro sul server MCP stdio", () => {
  it("espone la creazione di eventi con schema e campi obbligatori", () => {
    const add = registryToolDefs.find((t) => t.name === "calendar_add");
    expect(add?.inputSchema).toMatchObject({ type: "object", required: ["summary", "date", "startTime"] });
  });

  it("argomenti non validi → isError; nome sconosciuto → undefined", async () => {
    expect((await callRegistryTool("calendar_add", {}))?.isError).toBe(true);
    expect(await callRegistryTool("boh", {})).toBeUndefined();
  });
});
