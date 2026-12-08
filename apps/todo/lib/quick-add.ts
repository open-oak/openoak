import { cleanTaskTitle } from "./todo-validation";

export const quickAddParams = ["add", "list", "title", "text", "url"] as const;

export interface QuickAddDraft {
  title: string;
  // undefined means no list was requested. An empty string marks an invalid ID.
  listId: string | undefined;
}

function titleText(value: string) {
  return cleanTaskTitle(value.replace(/[\u0000-\u001f\u007f]/g, " ")).replace(/[\uD800-\uDBFF]$/, "");
}

export function parseQuickAdd(params: Pick<URLSearchParams, "get">): QuickAddDraft | null {
  const add = params.get("add");
  const sharedText = titleText(params.get("text") ?? "");
  const sharedTitle = titleText(params.get("title") ?? "");
  const sharedUrl = titleText(params.get("url") ?? "");
  const sharedContent = sharedText || sharedTitle;
  const shared = sharedUrl && !sharedContent.includes(sharedUrl)
    ? [sharedContent, sharedUrl].filter(Boolean).join(" ")
    : sharedContent;

  if (add === null && !shared) return null;

  const list = params.get("list");
  return {
    title: titleText(add ?? shared),
    listId: list === null ? undefined : /^[a-zA-Z0-9_-]{1,128}$/.test(list) ? list : "",
  };
}

// Keep the existing login return URL, with capture fields reduced to a bounded draft.
export function boundQuickAddRedirect(url: URL) {
  if (url.pathname !== "/") return;
  const draft = parseQuickAdd(url.searchParams);
  if (!draft) return;
  for (const param of quickAddParams) url.searchParams.delete(param);
  url.searchParams.set("add", draft.title);
  if (draft.listId !== undefined) url.searchParams.set("list", draft.listId);
}
