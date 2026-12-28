export interface ToolDef {
  name: "search_docs" | "create_ticket" | "handoff_to_human";
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, unknown>;
    required: string[];
    additionalProperties: false;
  };
}

/** The agent gets three tools and nothing else: it can read the docs and hand off, but never change data. */
export const TOOLS: ToolDef[] = [
  {
    name: "search_docs",
    description:
      "Search Cumbre Cycles' help documents. Returns up to 4 passages, each with a source id to cite. Search before answering any question about the shop.",
    inputSchema: {
      type: "object",
      properties: { query: { type: "string", description: "What to look for, in a few words." } },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "create_ticket",
    description: "Create a ticket for the human support team. Call it together with handoff_to_human.",
    inputSchema: {
      type: "object",
      properties: {
        summary: { type: "string", description: "One or two sentences: what the customer needs." },
        priority: { type: "string", enum: ["low", "normal", "high"] },
      },
      required: ["summary", "priority"],
      additionalProperties: false,
    },
  },
  {
    name: "handoff_to_human",
    description: "Pass the conversation to a person on the support team.",
    inputSchema: {
      type: "object",
      properties: { reason: { type: "string", description: "Why a person is needed." } },
      required: ["reason"],
      additionalProperties: false,
    },
  },
];
