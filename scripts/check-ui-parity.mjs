import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import postcss from "postcss";
import ts from "typescript";

const root = fileURLToPath(new URL("../", import.meta.url));
const filePath = (file) => path.join(root, file);
const colorExceptions = JSON.parse(readFileSync(filePath("scripts/ui-color-allowlist.json"), "utf8"));
const iconExceptions = new Map([
  ["apps/todo/components/ui/combobox.tsx:ComboboxPrimitive.Trigger:ChevronDownIcon", "Opens the combobox options."],
  ["apps/todo/components/completed-section.tsx:CollapsibleTrigger:ChevronDown", "Shows whether completed tasks are expanded."],
  ["apps/todo/components/multi-select-actions-menu.tsx:Button:ChevronDown", "Opens the selected tasks action menu."],
  ["apps/todo/components/ui/sidebar.tsx:Button:ChevronLeftIcon", "The mobile sidebar control uses a directional icon in place of text."],
  ["apps/todo/components/header-actions-menu.tsx:menu option:ArrowUp", "Shows the current ascending sort direction."],
  ["apps/todo/components/header-actions-menu.tsx:menu option:ArrowDown", "Shows the current descending sort direction."],
  ["apps/todo/components/header-actions-menu.tsx:menu option:ArrowUpDown", "Identifies the sort submenu."],
  ["apps/kanban/components/kanban/task-detail-dialog.tsx:Button:ChevronUp", "Icon-only control moves a checklist step up."],
  ["apps/kanban/components/kanban/task-detail-dialog.tsx:Button:ChevronDown", "Icon-only control moves a checklist step down."],
  ["apps/outline/components/notes/notes-sidebar.tsx:button:ChevronRight", "Rotates to show whether the folder is expanded."],
  ["apps/outline/components/notes/notes-sidebar.tsx:Button:ChevronUp", "Icon-only control moves a note up."],
  ["apps/outline/components/notes/notes-sidebar.tsx:Button:ChevronDown", "Icon-only control moves a note down."],
  ["apps/outline/components/notes/notes-sidebar.tsx:Button:ChevronLeft", "Icon-only control opens the previous notes page."],
  ["apps/outline/components/notes/notes-sidebar.tsx:Button:ChevronRight", "Icon-only control opens the next notes page."],
]);

const ignoredDirectories = new Set(["generated", "node_modules", "dist", "coverage", "public"]);
const labelProps = new Set(["aria-label", "title", "label", "tooltip", "children", "icon", "trailing"]);
const controlTags = /(?:Button|Link|Trigger|MenuItem|ActionRow|SettingsRow)$/;
const arrows = /[\u2190-\u21ff\u27f0-\u27ff\u2900-\u297f\u2b00-\u2b11\u2b30-\u2b4c\u2b60-\u2b83]|&(?:[lrud]arr|[lr]Arr|harr|[lrud]arrow|nearr|nwarr|swarr|searr);/u;
const rawColor = /#(?:[\da-f]{8}|[\da-f]{6}|[\da-f]{4}|[\da-f]{3})(?![\w-])|\b(?:rgba?|oklch)\(/i;
const errors = [];

function filesIn(directory) {
  return readdirSync(filePath(directory), { withFileTypes: true })
    .filter(({ name }) => !name.startsWith(".") && !ignoredDirectories.has(name))
    .flatMap((entry) => {
      const file = path.posix.join(directory, entry.name);
      return entry.isDirectory() ? filesIn(file) : [file];
    });
}

const tsxSource = (file) =>
  ts.createSourceFile(file, readFileSync(filePath(file), "utf8"), ts.ScriptTarget.Latest, true);
const componentName = (name) => name.replace(/[-_]/g, "").toLowerCase();
function componentNames(file) {
  const names = [path.basename(file, path.extname(file))];
  for (const statement of tsxSource(file).statements) {
    if (ts.isExportDeclaration(statement) && !statement.isTypeOnly
      && statement.exportClause && ts.isNamedExports(statement.exportClause)) {
      for (const { name, isTypeOnly } of statement.exportClause.elements) {
        if (!isTypeOnly && /^[A-Z]/.test(name.text)) names.push(name.text);
      }
    }
    if (!statement.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword)) continue;
    if (ts.isFunctionDeclaration(statement) && /^[A-Z]/.test(statement.name?.text ?? "")) {
      names.push(statement.name.text);
    }
    if (ts.isVariableStatement(statement)) {
      for (const { name } of statement.declarationList.declarations) {
        if (ts.isIdentifier(name) && /^[A-Z]/.test(name.text)) names.push(name.text);
      }
    }
  }
  return names.map(componentName);
}

const sharedNames = new Set([...filesIn("shared/ui"), ...filesIn("shared/chrome")]
  .filter((file) => file.endsWith(".tsx"))
  .flatMap(componentNames));

function checkColors(file) {
  const allowed = new Set((colorExceptions[file] ?? []).flatMap(({ declarations }) => declarations));
  const css = postcss.parse(readFileSync(filePath(file), "utf8"), { from: file });
  css.walkDecls((declaration) => {
    const { parent, prop, value } = declaration;
    if (!rawColor.test(value)) return;
    const signature = [parent.selector ?? parent.name, prop, value.replace(/\s+/g, " ")].join(" | ");
    if (allowed.delete(signature)) return;
    errors.push(`${file}:${declaration.source.start.line}: use a shared color token for ${prop}`);
  });
}

function hasArrow(text) {
  return arrows.test(text.replace(/&#(x[\da-f]+|\d+);/gi, (entity, number) => {
    const code = /^x/i.test(number) ? Number.parseInt(number.slice(1), 16) : Number(number);
    return code <= 0x10ffff ? String.fromCodePoint(code) : entity;
  }));
}

function checkLabels(file) {
  const source = tsxSource(file);
  const allowedIcons = new Set(iconExceptions.keys());
  const iconImports = new Map();
  const lucideNamespaces = new Set();

  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || statement.moduleSpecifier.text !== "lucide-react") continue;
    const bindings = statement.importClause?.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) lucideNamespaces.add(bindings.name.text);
    if (bindings && ts.isNamedImports(bindings)) {
      for (const specifier of bindings.elements) {
        iconImports.set(specifier.name.text, specifier.propertyName?.text ?? specifier.name.text);
      }
    }
  }

  function report(node, message) {
    const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
    errors.push(`${file}:${line + 1}: ${message}`);
  }

  function labelContent(node, control) {
    if (!node) return;
    if (ts.isJsxText(node) || ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) {
      if (hasArrow(node.text)) report(node, `remove the arrow glyph from the ${control} label`);
    }
    visit(node, control);
  }

  function visit(node, control) {
    if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
      const opening = ts.isJsxElement(node) ? node.openingElement : node;
      const tag = opening.tagName.getText(source);
      const [namespace, member] = tag.split(".");
      const icon = iconImports.get(tag) ?? (lucideNamespaces.has(namespace) ? member : undefined);
      if (control && /^(?:Lucide)?(?:Arrow|Chevron)/.test(icon ?? "")) {
        if (!allowedIcons.delete(`${file}:${control}:${icon}`)) {
          report(node, `remove the decorative ${icon} icon from ${control}`);
        }
      }

      const attributes = opening.attributes.properties.filter(ts.isJsxAttribute);
      const role = attributes.find(({ name }) => name.getText(source) === "role")?.initializer;
      const labelControl = ["a", "button"].includes(tag) || controlTags.test(tag)
        || (role && ts.isStringLiteral(role) && ["button", "link"].includes(role.text));
      const enclosingControl = labelControl ? tag : control;
      if (enclosingControl) {
        for (const attribute of attributes) {
          if (labelProps.has(attribute.name.getText(source))) labelContent(attribute.initializer, enclosingControl);
        }
      }
      if (ts.isJsxElement(node)) {
        for (const child of node.children) {
          if (enclosingControl) labelContent(child, enclosingControl);
          else visit(child);
        }
      }
      return;
    }

    if (!control && ts.isObjectLiteralExpression(node)) {
      const properties = node.properties.filter(ts.isPropertyAssignment);
      const label = properties.find(({ name }) => name.getText(source) === "label");
      const icon = properties.find(({ name }) => name.getText(source) === "icon");
      if (label && (icon || properties.some(({ name }) => name.getText(source) === "onSelect"))) {
        labelContent(label.initializer, "menu option");
        labelContent(icon?.initializer, "menu option");
        for (const property of node.properties) {
          if (property !== label && property !== icon) visit(property);
        }
        return;
      }
    }

    ts.forEachChild(node, (child) => {
      if (control) labelContent(child, control);
      else visit(child);
    });
  }

  visit(source);
}

for (const file of filesIn("apps")) {
  if (/^apps\/[^/]+\/components\/ui\/.+\.[jt]sx?$/.test(file)) {
    if (componentNames(file).some((name) => sharedNames.has(name))) {
      errors.push(`${file}: import this shared component from @openoak/shared`);
    }
  }
  if (/^apps\/[^/]+\/app\/.+\.css$/.test(file)) checkColors(file);
  if (file.endsWith(".tsx")) checkLabels(file);
}
for (const file of filesIn("shared/chrome").filter((file) => file.endsWith(".tsx"))) checkLabels(file);

if (errors.length) {
  console.error(errors.join("\n"));
  process.exitCode = 1;
} else {
  console.log("UI parity checks passed.");
}
