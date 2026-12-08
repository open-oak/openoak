import type { CallToolResult, ServerContext } from "@modelcontextprotocol/server";
import { KANBAN_RESULT_BYTES } from "@openoak/kanban/mcp-v2";

export type OpenOakScope = "openoak:read" | "openoak:write";

const TOOL_RESULT_BYTES = 512 * 1024;

function safeJson(value: unknown): Record<string, unknown> {
  const serialized = JSON.stringify(value);
  if (serialized === undefined) return {};
  const parsed = JSON.parse(serialized) as unknown;
  return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : { result: parsed };
}

function jsonResult(structuredContent: Record<string, unknown>, isError?: true): CallToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify(structuredContent) }],
    structuredContent,
    ...(isError ? { isError } : {}),
  };
}

function errorResult(error: unknown, byteLimit: number): CallToolResult {
  const candidate = error as { code?: unknown; message?: unknown; details?: unknown } | null | undefined;
  const code = typeof candidate?.code === "string" ? candidate.code : "internal_error";
  const message = typeof candidate?.message === "string" && code !== "internal_error"
    ? candidate.message
    : "The OpenOak operation could not be completed.";
  const result = jsonResult(safeJson({
    error: {
      code,
      message,
      ...(candidate?.details && typeof candidate.details === "object" ? { details: candidate.details } : {}),
    },
  }), true);
  if (Buffer.byteLength(JSON.stringify(result)) <= byteLimit) return result;
  return jsonResult({ error: { code: "too_large", message: "The error details exceed the response size limit." } }, true);
}

export async function runTool(
  toolName: string,
  requiredScope: OpenOakScope,
  context: ServerContext,
  operation: (userId: string) => Promise<unknown>,
): Promise<CallToolResult> {
  const startedAt = performance.now();
  const auth = context.http?.authInfo;
  const userId = typeof auth?.extra?.userId === "string" ? auth.extra.userId : "";
  const requestId = typeof auth?.extra?.requestId === "string" ? auth.extra.requestId : crypto.randomUUID();
  let outcome = "success";
  let errorClass: string | undefined;
  const isKanbanV2 = toolName.startsWith("kanban_v2_");
  const byteLimit = isKanbanV2 ? KANBAN_RESULT_BYTES : TOOL_RESULT_BYTES;

  try {
    if (!userId) {
      const error = Object.assign(new Error("Authentication is required."), { code: "unauthorized" });
      throw error;
    }
    if (!auth?.scopes.includes(requiredScope)) {
      const error = Object.assign(new Error(`This tool requires ${requiredScope}.`), {
        code: "insufficient_scope",
        details: { requiredScope },
      });
      throw error;
    }
    const result = jsonResult(safeJson(await operation(userId)));
    if (Buffer.byteLength(JSON.stringify(result)) <= byteLimit) return result;
    const guidance = isKanbanV2
      ? "Use detail pages or detail chunks where available."
      : "Use a smaller page or filter where available, or open the item in OpenOak.";
    throw Object.assign(new Error(`The tool result exceeds the ${byteLimit}-byte response limit. ${guidance}`), {
      code: "too_large",
    });
  } catch (error) {
    outcome = "error";
    const candidate = error as { code?: unknown; name?: unknown } | null | undefined;
    errorClass = typeof candidate?.code === "string"
      ? candidate.code
      : typeof candidate?.name === "string"
        ? candidate.name
        : "Error";
    return errorResult(error, byteLimit);
  } finally {
    console.info(JSON.stringify({
      requestId,
      toolName,
      durationMs: Math.round((performance.now() - startedAt) * 100) / 100,
      outcome,
      ...(errorClass ? { errorClass } : {}),
    }));
  }
}
