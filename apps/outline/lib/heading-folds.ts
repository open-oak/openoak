import { Extension, type Editor } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { Plugin, PluginKey, Selection, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { headingSections, type HeadingSection } from "./heading-sections";

interface FoldState {
  sections: HeadingSection[];
  folded: Set<number>;
  query: string;
  decorations: DecorationSet;
}

type FoldAction =
  | { type: "set"; folded: Set<number> }
  | { type: "reveal" }
  | { type: "search"; query: string };

const foldKey = new PluginKey<FoldState>("noteHeadingFolds");
const contains = ({ from, to }: HeadingSection, position: number) => from <= position && position < to;
const identity = ({ start, level, text }: HeadingSection) => JSON.stringify([start, level, text]);

function readFolds(key: string, sections: HeadingSection[]) {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (Array.isArray(saved)) {
      const identities = new Set(saved);
      return new Set(sections.filter((section) => identities.has(identity(section))).map(({ start }) => start));
    }
  } catch {
    // Storage can be blocked or contain data from an older version.
  }
  return new Set<number>();
}

function writeFolds(key: string, { sections, folded }: FoldState) {
  try {
    if (folded.size) {
      localStorage.setItem(key, JSON.stringify(sections.filter(({ start }) => folded.has(start)).map(identity)));
    } else {
      localStorage.removeItem(key);
    }
  } catch {
    // Folding still works for the open editor when storage is unavailable.
  }
}

function searchMatches(doc: Node, query: string) {
  const matches: { from: number; to: number }[] = [];
  if (!query) return matches;
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu");
  doc.descendants((node, position) => {
    if (!node.isTextblock) return;
    const text = node.textBetween(0, node.content.size, "", "\ufffc");
    for (const match of text.matchAll(pattern)) {
      const from = position + 1 + match.index;
      matches.push({ from, to: from + match[0].length });
    }
    return false;
  });
  return matches;
}

function setFolds(view: EditorView, folded: Set<number>) {
  const current = foldKey.getState(view.state);
  if (!current) return;
  const { selection, tr } = view.state;
  const enclosing = current.sections.find((section) => folded.has(section.start) &&
    (contains(section, selection.head) || contains(section, selection.anchor)));
  if (enclosing) tr.setSelection(TextSelection.create(tr.doc, enclosing.from - 1));
  view.dispatch(tr.setMeta(foldKey, { type: "set", folded } satisfies FoldAction).setMeta("addToHistory", false));
}

function toggleFold(view: EditorView, position: number) {
  const current = foldKey.getState(view.state);
  if (!current) return;
  const folded = new Set(current.folded);
  if (!folded.delete(position)) folded.add(position);
  setFolds(view, folded);
}

function foldDecorations(doc: Node, sections: HeadingSection[], folded: Set<number>, matches: ReturnType<typeof searchMatches>) {
  const decorations = matches.map(({ from, to }) => Decoration.inline(from, to, { class: "note-search-match" }));

  // Sections are in document order. An outer fold already hides all its descendants.
  let hiddenUntil = -1;
  for (const section of sections) {
    if (section.start < hiddenUntil) continue;
    const collapsed = folded.has(section.start);
    if (collapsed) {
      hiddenUntil = section.to;
      doc.nodesBetween(section.from, section.to, (node, pos) => {
        if (pos < section.from) return;
        decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: "note-fold-hidden" }));
        return false;
      });
    }
    if (section.from === section.to) continue;
    decorations.push(Decoration.node(section.start, section.from, { class: "note-fold-heading" }));
    decorations.push(Decoration.widget(section.start + 1, (view, getPos) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "note-fold-toggle";
      button.dataset.foldHeading = String(section.start);
      button.setAttribute("aria-expanded", String(!collapsed));
      button.setAttribute("aria-label", collapsed ? "Expand section" : "Collapse section");
      button.addEventListener("mousedown", (event) => event.preventDefault());
      button.addEventListener("click", () => {
        const position = getPos();
        if (position === undefined) return;
        const restoreFocus = document.activeElement === button;
        toggleFold(view, position - 1);
        if (restoreFocus) {
          view.dom.querySelector<HTMLButtonElement>(`[data-fold-heading="${position - 1}"]`)?.focus({ preventScroll: true });
        }
      });
      return button;
    }, {
      key: `fold-${section.start}-${collapsed}`,
      side: -1,
      ignoreSelection: true,
      stopEvent: () => true,
    }));
  }
  return DecorationSet.create(doc, decorations);
}

export function setAllHeadingFolds(editor: Editor, collapse: boolean) {
  const sections = foldKey.getState(editor.state)?.sections ?? [];
  setFolds(editor.view, new Set(collapse ? sections.filter(({ from, to }) => from < to).map(({ start }) => start) : []));
}

export function revealHeadingSelection(editor: Editor) {
  editor.view.dispatch(editor.state.tr.setMeta(foldKey, { type: "reveal" } satisfies FoldAction));
}

export function searchHeadingFolds(editor: Editor, query: string) {
  editor.view.dispatch(editor.state.tr.setMeta(foldKey, { type: "search", query: query.trim() } satisfies FoldAction));
}

export const HeadingFolds = Extension.create<{ noteId: string | null }>({
  name: "headingFolds",
  addOptions: () => ({ noteId: null }),
  addProseMirrorPlugins() {
    const storageKey = this.options.noteId ? `openoutline:heading-folds:v1:${this.options.noteId}` : null;
    return [new Plugin<FoldState>({
      key: foldKey,
      state: {
        init: (_, { doc }) => {
          const sections = headingSections(doc);
          const folded = storageKey ? readFolds(storageKey, sections) : new Set<number>();
          return { sections, folded, query: "", decorations: foldDecorations(doc, sections, folded, []) };
        },
        apply(tr, previous, oldState) {
          const action = tr.getMeta(foldKey) as FoldAction | undefined;
          const previousSelection = oldState.selection;
          const { anchor, head } = tr.selection;
          const selectionMoved = anchor !== previousSelection.anchor || head !== previousSelection.head;
          if (!tr.docChanged && !selectionMoved && !action) return previous;

          const sections = tr.docChanged ? headingSections(tr.doc) : previous.sections;
          const folded = new Set(action?.type === "set" ? action.folded : previous.folded);
          if (tr.docChanged) {
            folded.clear();
            const byPosition = new Map(sections.map((section) => [section.start, section]));
            for (const before of previous.sections) {
              if (!previous.folded.has(before.start)) continue;
              const mapped = tr.mapping.mapResult(before.start, 1);
              const after = byPosition.get(mapped.pos);
              if (!mapped.deleted && after && after.from < after.to && after.level === before.level && after.text === before.text) {
                folded.add(after.start);
              }
            }
          }

          const query = action?.type === "search" ? action.query : previous.query;
          if (!tr.docChanged && !action &&
              !sections.some((section) => folded.has(section.start) &&
                (contains(section, anchor) || contains(section, head)))) return previous;
          if (!tr.docChanged && action?.type === "search" && query === previous.query) return previous;

          const matches = searchMatches(tr.doc, query);
          for (const section of sections) {
            if (action?.type === "set" || !folded.has(section.start)) continue;
            const revealCaret = selectionMoved || tr.docChanged || action?.type === "reveal";
            if ((revealCaret && (contains(section, anchor) || contains(section, head))) ||
                (action?.type === "search" && matches.some(({ from }) => contains(section, from)))) {
              folded.delete(section.start);
            }
          }

          return { sections, folded, query, decorations: foldDecorations(tr.doc, sections, folded, matches) };
        },
      },
      props: {
        decorations: (state) => foldKey.getState(state)?.decorations,
        handleKeyDown(view, event) {
          if (event.isComposing || event.altKey || event.shiftKey) return false;
          const current = foldKey.getState(view.state);
          if (!current) return false;
          const { selection } = view.state;
          if ((event.ctrlKey || event.metaKey) && event.key === ".") {
            if (event.repeat) return true;
            const section = current.sections.findLast(({ start, to }) => start < selection.head && selection.head < to);
            if (!section || section.from === section.to) return false;
            toggleFold(view, section.start);
            return true;
          }
          if (event.ctrlKey || event.metaKey || !selection.empty) return false;
          const direction = event.key === "ArrowRight" ? "right" : event.key === "ArrowDown" ? "down" : null;
          if (!direction) return false;
          const section = current.sections.find(({ start, from }) =>
            current.folded.has(start) && start < selection.head && selection.head < from);
          if (!section || !view.endOfTextblock(direction)) return false;
          const next = Selection.findFrom(view.state.doc.resolve(section.from), 1, true);
          if (!next || next.head >= section.to) return false;
          view.dispatch(view.state.tr.setSelection(next).scrollIntoView());
          return true;
        },
      },
      view(view) {
        const handleFind = (event: KeyboardEvent) => {
          if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "f") {
            const folded = foldKey.getState(view.state)?.folded;
            if (folded?.size) setFolds(view, new Set());
          }
        };
        window.addEventListener("keydown", handleFind, true);
        return {
          update(view, previousState) {
            const current = foldKey.getState(view.state);
            const previous = foldKey.getState(previousState);
            if (!storageKey || !current || current === previous) return;
            if (current.folded.size !== previous?.folded.size ||
                (current.folded.size > 0 && current.sections !== previous.sections) ||
                [...current.folded].some((position) => !previous?.folded.has(position))) {
              writeFolds(storageKey, current);
            }
          },
          destroy() {
            window.removeEventListener("keydown", handleFind, true);
          },
        };
      },
    })];
  },
});
