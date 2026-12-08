export type OutlineMcpErrorCode = "invalid" | "not_found" | "conflict" | "operation_id_reused";

export class OutlineMcpError extends Error {
  constructor(
    public readonly code: OutlineMcpErrorCode,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "OutlineMcpError";
  }
}

export function noteUrl(id: string) {
  const base = (process.env.OUTLINE_PUBLIC_URL || "https://outline.openoak.org").replace(/\/$/, "");
  return `${base}/?note=${encodeURIComponent(id)}`;
}
