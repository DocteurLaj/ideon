import { normalizeLink } from "./domain";
import type { RichDoc, RichNode } from "./domain";

/** Couleurs proposées dans l’éditeur : la base n’accepte que celles-ci. */
export const textColors = [
  { name: "Encre", value: "#12305c" },
  { name: "Océan", value: "#0b6e99" },
  { name: "Turquoise", value: "#0e8f8a" },
  { name: "Algue", value: "#2f7d4a" },
  { name: "Soleil", value: "#b7791f" },
  { name: "Corail", value: "#d4553f" },
  { name: "Lavande", value: "#6b5bd2" },
] as const;
const allowedColors = new Set<string>(textColors.map((c) => c.value));

const blockTypes = new Set([
  "paragraph",
  "heading",
  "bulletList",
  "orderedList",
  "listItem",
  "blockquote",
  "horizontalRule",
  "hardBreak",
  "image",
  "text",
]);
const blockSeparators = new Set([
  "paragraph",
  "heading",
  "listItem",
  "blockquote",
  "horizontalRule",
]);
const inlinePath = /^[\w-]+\/[\w-]+\/inline\/[\w.-]+$/;

export function isInlineImagePath(path: unknown): path is string {
  return (
    typeof path === "string" && path.length <= 400 && inlinePath.test(path)
  );
}

function cleanMarks(marks: RichNode["marks"]) {
  const out: NonNullable<RichNode["marks"]> = [];
  for (const mark of marks ?? []) {
    if (["bold", "italic", "underline", "strike"].includes(mark.type))
      out.push({ type: mark.type });
    else if (mark.type === "link") {
      try {
        const href = normalizeLink(String(mark.attrs?.href ?? ""));
        out.push({
          type: "link",
          attrs: {
            href,
            target: "_blank",
            rel: "noopener noreferrer nofollow",
          },
        });
      } catch {
        /* lien invalide : retiré */
      }
    } else if (mark.type === "textStyle") {
      const color = String(mark.attrs?.color ?? "").toLowerCase();
      if (allowedColors.has(color))
        out.push({ type: "textStyle", attrs: { color } });
    }
  }
  return out.length ? out : undefined;
}

function cleanNode(node: RichNode): RichNode | null {
  if (!node || typeof node !== "object" || !blockTypes.has(node.type))
    return null;
  if (node.type === "text") {
    if (typeof node.text !== "string" || !node.text) return null;
    const marks = cleanMarks(node.marks);
    return {
      type: "text",
      text: node.text.slice(0, 20000),
      ...(marks && { marks }),
    };
  }
  if (node.type === "image") {
    const path = node.attrs?.path;
    const pending = node.attrs?.pending;
    if (!isInlineImagePath(path) && typeof pending !== "string") return null;
    return {
      type: "image",
      attrs: {
        path: isInlineImagePath(path) ? path : null,
        pending: typeof pending === "string" ? pending : null,
        // L’adresse affichée est toujours recalculée à partir du chemin privé.
        src: null,
        alt: String(node.attrs?.alt ?? "").slice(0, 200),
      },
    };
  }
  const result: RichNode = { type: node.type };
  if (node.type === "heading")
    result.attrs = { level: node.attrs?.level === 3 ? 3 : 2 };
  if (node.type === "orderedList") {
    const start = Number(node.attrs?.start ?? 1);
    result.attrs = { start: Number.isInteger(start) && start > 0 ? start : 1 };
  }
  if (Array.isArray(node.content)) {
    const content = node.content
      .map(cleanNode)
      .filter((n): n is RichNode => !!n);
    if (content.length) result.content = content;
  }
  return result;
}

/** Ne conserve que les éléments et styles autorisés. */
export function sanitizeDoc(doc: unknown): RichDoc {
  const input = doc as RichDoc | null;
  if (!input || input.type !== "doc" || !Array.isArray(input.content))
    return { type: "doc", content: [{ type: "paragraph" }] };
  const content = input.content
    .map(cleanNode)
    .filter((n): n is RichNode => !!n && n.type !== "text");
  return {
    type: "doc",
    content: content.length ? content : [{ type: "paragraph" }],
  };
}

/** Document à enregistrer : sans adresses temporaires ni images en attente. */
export function storableDoc(doc: RichDoc): RichDoc {
  const strip = (node: RichNode): RichNode | null => {
    if (node.type === "image") {
      if (!isInlineImagePath(node.attrs?.path)) return null;
      return {
        type: "image",
        attrs: { path: node.attrs!.path, alt: node.attrs?.alt ?? "" },
      };
    }
    if (!node.content) return node;
    return {
      ...node,
      content: node.content.map(strip).filter((n): n is RichNode => !!n),
    };
  };
  return strip(sanitizeDoc(doc)) as RichDoc;
}

export function textToDoc(text: string): RichDoc {
  const paragraphs = text.split(/\n{2,}|\r\n\r\n/);
  return {
    type: "doc",
    content: paragraphs.map((p) => {
      const lines = p.split(/\r?\n/);
      const content: RichNode[] = [];
      lines.forEach((line, i) => {
        if (i) content.push({ type: "hardBreak" });
        if (line) content.push({ type: "text", text: line });
      });
      return content.length
        ? { type: "paragraph", content }
        : { type: "paragraph" };
    }),
  };
}

/** Texte brut utilisé pour la recherche et l’aperçu des cartes. */
export function docText(doc: RichDoc): string {
  const parts: string[] = [];
  const walk = (node: RichNode) => {
    if (node.type === "text") parts.push(node.text ?? "");
    else if (node.type === "hardBreak") parts.push("\n");
    node.content?.forEach(walk);
    if (blockSeparators.has(node.type)) parts.push("\n");
  };
  walk(doc as RichNode);
  return parts
    .join("")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function mapImages(
  doc: RichDoc,
  change: (attrs: Record<string, unknown>) => Record<string, unknown> | null,
): RichDoc {
  const visit = (node: RichNode): RichNode | null => {
    if (node.type === "image") {
      const attrs = change({ ...(node.attrs ?? {}) });
      return attrs ? { ...node, attrs } : null;
    }
    if (!node.content) return node;
    return {
      ...node,
      content: node.content.map(visit).filter((n): n is RichNode => !!n),
    };
  };
  return visit(doc as RichNode) as RichDoc;
}

export function docImagePaths(doc: RichDoc | null | undefined): string[] {
  if (!doc) return [];
  const paths: string[] = [];
  mapImages(doc, (attrs) => {
    if (isInlineImagePath(attrs.path)) paths.push(attrs.path);
    return attrs;
  });
  return [...new Set(paths)];
}
