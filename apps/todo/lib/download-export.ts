export async function downloadTodoExport(path: string, fallbackName: string) {
  const response = await fetch(path, { cache: "no-store" });
  if (!response.ok || !response.headers.get("content-disposition")) {
    const result = await response.json().catch(() => null);
    throw new Error(typeof result?.error === "string" ? result.error : "The download could not finish. Try again.");
  }
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = response.headers.get("content-disposition")?.match(/filename="([^"]+)"/)?.[1] ?? fallbackName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Give the browser time to start reading the URL.
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
