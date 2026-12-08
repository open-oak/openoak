import assert from "node:assert/strict";
import { createOutlineTestDatabase } from "../../../outline/tests/helpers/database.mjs";

const db = await createOutlineTestDatabase("impl_2a");
try {
  process.env.OUTLINE_DATABASE_URL = db.url;
  process.env.OUTLINE_DATABASE_SCHEMA = db.schema;
  process.env.DATABASE_URL = db.url;
  const { outlineCreateNote } = await import("@openoak/outline/mcp");
  const { prisma } = await import("../../../outline/lib/prisma.ts");
  try {
    const { OPENOAK_OUTPUT_SCHEMAS, registerOpenOakTools } = await import("../../lib/register-tools.ts");
    const callbacks = new Map();
    registerOpenOakTools({
      registerTool(name, config, handler) {
        callbacks.set(name, { config, handler });
      },
    });
    const owner = "excerpt-test-owner";
    const context = { http: { authInfo: { scopes: ["openoak:read"], extra: { userId: owner } } } };
    const body = "Opening paragraph. ".repeat(50) + "Decide on the **launch date** next week.";
    await outlineCreateNote(owner, { title: "Plan", body });

    const { config, handler } = callbacks.get("outline_list_notes");
    assert.match(config.description, /around the match/);
    const list = async (input) => {
      const result = await handler(config.inputSchema.parse(input), context);
      assert.equal(result.isError, undefined, JSON.stringify(result.structuredContent));
      return OPENOAK_OUTPUT_SCHEMAS.outline_list_notes.parse(result.structuredContent).items;
    };
    const [match] = await list({ query: "launch date" });
    assert.match(match.excerpt, /Decide on the launch date next week\.$/);
    assert.ok(match.excerpt.length <= 240);
    const [unfiltered] = await list({});
    assert.match(unfiltered.excerpt, /^Opening paragraph/);
    assert.doesNotMatch(unfiltered.excerpt, /launch date/);
    console.log("Outline MCP excerpts passed.");
  } finally {
    await prisma.$disconnect();
  }
} finally {
  await db.close();
}
