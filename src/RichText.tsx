import { useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import type { Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import { Color, TextStyle } from "@tiptap/extension-text-style";
import {
  Bold,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Palette,
  Quote,
  Redo2,
  Strikethrough,
  Underline,
  Undo2,
  Unlink,
} from "lucide-react";
import { normalizeLink, validateFile } from "./domain";
import type { RichDoc } from "./domain";
import {
  docText,
  mapImages,
  sanitizeDoc,
  textColors,
  textToDoc,
} from "./rich-text";

export type AssetResolver = (path: string) => Promise<string>;

const IdeonImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      path: { default: null, rendered: false },
      pending: { default: null, rendered: false },
    };
  },
}).configure({ allowBase64: false });

function extensions(editable: boolean) {
  return [
    StarterKit.configure({
      heading: { levels: [2, 3] },
      code: false,
      codeBlock: false,
      link: {
        openOnClick: !editable,
        autolink: true,
        defaultProtocol: "https",
        protocols: ["http", "https"],
        HTMLAttributes: {
          target: "_blank",
          rel: "noopener noreferrer nofollow",
        },
      },
    }),
    TextStyle,
    Color,
    IdeonImage,
  ];
}

/** Charge le document et remplace chaque chemin d’image privé par une adresse temporaire. */
function useResolvedDoc(
  doc: RichDoc | null | undefined,
  fallbackText: string,
  resolve: AssetResolver,
) {
  const [resolved, setResolved] = useState<RichDoc | null>(null);
  const source = JSON.stringify(doc ?? null) + fallbackText;
  useEffect(() => {
    let active = true;
    const clean = sanitizeDoc(doc ?? textToDoc(fallbackText));
    const paths: string[] = [];
    mapImages(clean, (attrs) => {
      if (typeof attrs.path === "string") paths.push(attrs.path);
      return attrs;
    });
    void Promise.all(
      [...new Set(paths)].map(async (path) => {
        try {
          return [path, await resolve(path)] as const;
        } catch {
          return [path, ""] as const;
        }
      }),
    ).then((entries) => {
      if (!active) return;
      const urls = new Map(entries);
      setResolved(
        mapImages(clean, (attrs) => {
          const src = urls.get(String(attrs.path));
          return src ? { ...attrs, src } : null;
        }),
      );
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, resolve]);
  return resolved;
}

export function RichView({
  doc,
  fallbackText,
  resolveAsset,
}: {
  doc: RichDoc | null | undefined;
  fallbackText: string;
  resolveAsset: AssetResolver;
}) {
  const resolved = useResolvedDoc(doc, fallbackText, resolveAsset);
  if (!resolved)
    return <p className="rich-loading">{fallbackText.slice(0, 400)}</p>;
  return <ReadOnly key={JSON.stringify(resolved)} doc={resolved} />;
}

function ReadOnly({ doc }: { doc: RichDoc }) {
  const editor = useEditor({
    editable: false,
    extensions: extensions(false),
    content: doc,
  });
  return <EditorContent editor={editor} className="rich-content" />;
}

export function RichEditor({
  doc,
  fallbackText,
  resolveAsset,
  onChange,
  onPendingImage,
  onError,
  disabled,
}: {
  doc: RichDoc | null | undefined;
  fallbackText: string;
  resolveAsset: AssetResolver;
  onChange: (doc: RichDoc, text: string) => void;
  onPendingImage: (file: File) => string;
  onError: (message: string) => void;
  disabled?: boolean;
}) {
  // Le contenu initial est figé : les saisies vivent ensuite dans l’éditeur.
  const [initial] = useState(() => ({ doc, fallbackText }));
  const resolved = useResolvedDoc(
    initial.doc,
    initial.fallbackText,
    resolveAsset,
  );
  if (!resolved)
    return (
      <div className="rich-editor is-loading" aria-busy="true">
        Chargement de la description…
      </div>
    );
  return (
    <LoadedEditor
      doc={resolved}
      onChange={onChange}
      onPendingImage={onPendingImage}
      onError={onError}
      disabled={disabled}
    />
  );
}

function LoadedEditor({
  doc,
  onChange,
  onPendingImage,
  onError,
  disabled,
}: {
  doc: RichDoc;
  onChange: (doc: RichDoc, text: string) => void;
  onPendingImage: (file: File) => string;
  onError: (message: string) => void;
  disabled?: boolean;
}) {
  const blobs = useRef<string[]>([]);
  const editor = useEditor({
    extensions: extensions(true),
    content: doc,
    editorProps: {
      attributes: {
        class: "rich-content",
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": "Description du projet",
      },
    },
    onCreate: ({ editor }) => {
      const json = editor.getJSON() as RichDoc;
      onChange(json, docText(json));
    },
    onUpdate: ({ editor }) => {
      const json = editor.getJSON() as RichDoc;
      onChange(json, docText(json));
    },
  });
  useEffect(() => {
    editor?.setEditable(!disabled);
  }, [editor, disabled]);
  useEffect(
    () => () => blobs.current.forEach((url) => URL.revokeObjectURL(url)),
    [],
  );
  function insertImage(file?: File) {
    if (!file || !editor) return;
    try {
      validateFile(file, "image");
    } catch (e) {
      onError(e instanceof Error ? e.message : "Image refusée.");
      return;
    }
    const pending = onPendingImage(file);
    const src = URL.createObjectURL(file);
    blobs.current.push(src);
    editor
      .chain()
      .focus()
      .insertContent({
        type: "image",
        attrs: { src, pending, path: null, alt: file.name.slice(0, 200) },
      })
      .run();
  }
  return (
    <div className={`rich-editor ${disabled ? "is-disabled" : ""}`}>
      {editor && <Toolbar editor={editor} onImage={insertImage} />}
      <EditorContent editor={editor} />
    </div>
  );
}

function Toolbar({
  editor,
  onImage,
}: {
  editor: Editor;
  onImage: (file?: File) => void;
}) {
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      block: e.isActive("heading", { level: 2 })
        ? "h2"
        : e.isActive("heading", { level: 3 })
          ? "h3"
          : "p",
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      underline: e.isActive("underline"),
      strike: e.isActive("strike"),
      bullet: e.isActive("bulletList"),
      ordered: e.isActive("orderedList"),
      quote: e.isActive("blockquote"),
      link: e.isActive("link"),
      color: (e.getAttributes("textStyle").color as string | undefined) ?? "",
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
    }),
  });
  const [panel, setPanel] = useState<"" | "link" | "color">(""),
    [href, setHref] = useState(""),
    [linkError, setLinkError] = useState("");
  const chain = () => editor.chain().focus();
  function applyLink(e: FormEvent) {
    e.preventDefault();
    try {
      const url = normalizeLink(
        href.includes("://") ? href : `https://${href}`,
      );
      chain().extendMarkRange("link").setLink({ href: url }).run();
      setPanel("");
      setHref("");
      setLinkError("");
    } catch (err) {
      setLinkError(err instanceof Error ? err.message : "Lien invalide.");
    }
  }
  const tool = (
    label: string,
    icon: ReactNode,
    active: boolean,
    run: () => void,
    disabled = false,
  ) => (
    <button
      type="button"
      className={`rich-tool ${active ? "active" : ""}`}
      aria-label={label}
      title={label}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={run}
    >
      {icon}
    </button>
  );
  return (
    <div className="rich-toolbar" role="toolbar" aria-label="Mise en forme">
      <label className="rich-block-select">
        <span className="sr-only">Style du paragraphe</span>
        <select
          aria-label="Style du paragraphe"
          value={state.block}
          onChange={(e) => {
            const v = e.target.value;
            if (v === "p") chain().setParagraph().run();
            else
              chain()
                .setHeading({ level: v === "h2" ? 2 : 3 })
                .run();
          }}
        >
          <option value="p">Paragraphe</option>
          <option value="h2">Titre</option>
          <option value="h3">Sous-titre</option>
        </select>
      </label>
      <span className="rich-sep" />
      {tool("Gras", <Bold size={16} />, state.bold, () =>
        chain().toggleBold().run(),
      )}
      {tool("Italique", <Italic size={16} />, state.italic, () =>
        chain().toggleItalic().run(),
      )}
      {tool("Souligné", <Underline size={16} />, state.underline, () =>
        chain().toggleUnderline().run(),
      )}
      {tool("Barré", <Strikethrough size={16} />, state.strike, () =>
        chain().toggleStrike().run(),
      )}
      <div className="rich-popover-anchor">
        {tool(
          "Couleur du texte",
          <Palette size={16} style={{ color: state.color || undefined }} />,
          panel === "color",
          () => setPanel(panel === "color" ? "" : "color"),
        )}
        {panel === "color" && (
          <div
            className="rich-popover swatches"
            role="group"
            aria-label="Couleurs"
          >
            <button
              type="button"
              className="swatch default"
              aria-label="Couleur par défaut"
              title="Par défaut"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                chain().unsetColor().run();
                setPanel("");
              }}
            />
            {textColors.map((c) => (
              <button
                type="button"
                key={c.value}
                className={`swatch ${state.color === c.value ? "chosen" : ""}`}
                style={{ background: c.value }}
                aria-label={c.name}
                title={c.name}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  chain().setColor(c.value).run();
                  setPanel("");
                }}
              />
            ))}
          </div>
        )}
      </div>
      <span className="rich-sep" />
      {tool("Liste à puces", <List size={16} />, state.bullet, () =>
        chain().toggleBulletList().run(),
      )}
      {tool("Liste numérotée", <ListOrdered size={16} />, state.ordered, () =>
        chain().toggleOrderedList().run(),
      )}
      {tool("Citation", <Quote size={16} />, state.quote, () =>
        chain().toggleBlockquote().run(),
      )}
      {tool("Séparateur", <Minus size={16} />, false, () =>
        chain().setHorizontalRule().run(),
      )}
      <span className="rich-sep" />
      <div className="rich-popover-anchor">
        {tool(
          "Ajouter un lien",
          <Link2 size={16} />,
          state.link || panel === "link",
          () => {
            setHref(String(editor.getAttributes("link").href ?? ""));
            setLinkError("");
            setPanel(panel === "link" ? "" : "link");
          },
        )}
        {panel === "link" && (
          <div className="rich-popover link-form">
            <input
              type="url"
              value={href}
              placeholder="https://…"
              aria-label="Adresse du lien"
              autoFocus
              onChange={(e) => setHref(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") applyLink(e);
                if (e.key === "Escape") setPanel("");
              }}
            />
            <button
              type="button"
              className="button primary small"
              onClick={applyLink}
            >
              Appliquer
            </button>
            {linkError && <small className="danger-text">{linkError}</small>}
          </div>
        )}
      </div>
      {state.link &&
        tool("Retirer le lien", <Unlink size={16} />, false, () =>
          chain().extendMarkRange("link").unsetLink().run(),
        )}
      <label
        className="rich-tool"
        title="Insérer une image"
        onMouseDown={(e) => e.preventDefault()}
      >
        <ImagePlus size={16} />
        <span className="sr-only">Insérer une image</span>
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={(e) => {
            onImage(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </label>
      <span className="rich-sep push" />
      {tool(
        "Annuler",
        <Undo2 size={16} />,
        false,
        () => chain().undo().run(),
        !state.canUndo,
      )}
      {tool(
        "Rétablir",
        <Redo2 size={16} />,
        false,
        () => chain().redo().run(),
        !state.canRedo,
      )}
    </div>
  );
}
