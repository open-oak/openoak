import type { Node } from "@tiptap/pm/model";

export interface HeadingSection {
  start: number;
  from: number;
  to: number;
  level: number;
  text: string;
}

export function headingSections(doc: Node): HeadingSection[] {
  const sections: HeadingSection[] = [];

  function scan(parent: Node, start: number) {
    const open: HeadingSection[] = [];
    parent.forEach((node, offset) => {
      const position = start + offset;
      if (node.type.name === "heading") {
        const level = Number(node.attrs.level);
        while (open.length && open[open.length - 1].level >= level) {
          open.pop()!.to = position;
        }
        const section = {
          start: position,
          from: position + node.nodeSize,
          to: start + parent.content.size,
          level,
          text: node.textContent,
        };
        sections.push(section);
        open.push(section);
      } else if (!node.isTextblock && !node.isLeaf) {
        scan(node, position + 1);
      }
    });
  }

  scan(doc, 0);
  return sections;
}
