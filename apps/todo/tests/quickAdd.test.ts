import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";
import { boundQuickAddRedirect, parseQuickAdd } from "@/lib/quick-add";
import { MAX_TASK_TITLE_LENGTH } from "@/lib/todo-validation";

function parse(query: string) {
  return parseQuickAdd(new URLSearchParams(query));
}

describe("quick add", () => {
  it("opens only for a quick-add or share request", () => {
    expect(parse("import=microsoft-to-do&list=some-list")).toBeNull();
    expect(parse("title=&text=&url=")).toBeNull();
    expect(parse("add=")).toEqual({ title: "", listId: undefined });
  });

  it("decodes plain text and keeps links in the title", () => {
    expect(parse("add=%20%3Cb%3EA%26B%3C%2Fb%3E%0Ahttps%3A%2F%2Fexample.test&list=list-1")).toEqual({
      title: "<b>A&B</b> https://example.test",
      listId: "list-1",
    });
    expect(parse("add=First&add=Second&text=Share")?.title).toBe("First");
  });

  it("uses shared text, title or URL without adding the URL twice", () => {
    expect(parse("title=Page&text=Read&url=https://example.test")?.title).toBe("Read https://example.test");
    expect(parse("title=Page&text=&url=https://example.test")?.title).toBe("Page https://example.test");
    expect(parse("url=https://example.test")?.title).toBe("https://example.test");
    expect(parse("text=Read+https://example.test&url=https://example.test")?.title).toBe("Read https://example.test");
  });

  it("bounds titles and rejects invalid list identifiers", () => {
    const title = "x".repeat(MAX_TASK_TITLE_LENGTH);
    expect(parse(`text=${title}overflow&list=${"x".repeat(129)}`)).toEqual({ title, listId: "" });
    expect(parse("add=Task&list=%2Ftasks")?.listId).toBe("");
    expect(parse(`add=${title.slice(1)}😀`)?.title).toBe(title.slice(1));
  });

  it("preserves the bounded draft in relative and absolute login continuations", () => {
    const url = new URL("https://todo.example.test/?text=Read&url=https://example.test&list=%2Fprivate&sort=title");
    const draft = parseQuickAdd(url.searchParams);
    boundQuickAddRedirect(url);
    expect(url.searchParams.has("text")).toBe(false);
    expect(url.searchParams.get("sort")).toBe("title");
    for (const target of [url.href, url.pathname + url.search]) {
      const login = new URL("https://account.example.test/login");
      login.searchParams.set("redirect", target);
      expect(parseQuickAdd(new URL(login.searchParams.get("redirect")!, url).searchParams)).toEqual(draft);
    }
  });

  it("declares the GET share target and both launcher shortcuts", () => {
    const data = manifest();
    expect(data.share_target).toEqual({
      action: "/",
      method: "GET",
      enctype: "application/x-www-form-urlencoded",
      params: { title: "title", text: "text", url: "url" },
    });
    expect(data.shortcuts).toEqual([
      { name: "New task", url: "/?add=" },
      { name: "My Day", url: "/" },
    ]);
  });
});
