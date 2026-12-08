import { cookies } from "next/headers";
import { normalizeTodoTimeZone } from "./todo-day";

export async function getRequestTimeZone(fallback?: string) {
  const zone = (await cookies()).get("todo-time-zone")?.value;
  if (!zone) return normalizeTodoTimeZone(fallback);
  try {
    return normalizeTodoTimeZone(decodeURIComponent(zone));
  } catch {
    return normalizeTodoTimeZone(fallback);
  }
}
