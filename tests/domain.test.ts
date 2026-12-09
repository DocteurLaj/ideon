import { describe, expect, it } from "vitest";
import {
  filterProjects,
  normalizeLink,
  normalizeProject,
  validateFile,
} from "../src/domain";
import { demoProjects } from "../src/demo";
describe("project flows", () => {
  it("keeps retained ideas in the complete collection and removes only their selection", () => {
    const changed = demoProjects.map((p) =>
      p.name === "Noma" ? { ...p, retained: false } : p,
    );
    expect(filterProjects(changed, "", "Toutes", false, "newest")).toHaveLength(
      6,
    );
    expect(
      filterProjects(changed, "", "Toutes", true, "newest").map((p) => p.name),
    ).toEqual(["Racines", "Luma"]);
  });
  it("combines accent-insensitive search and category filters", () => {
    expect(
      filterProjects(
        demoProjects,
        "energie",
        "Productivité",
        false,
        "name",
      ).map((p) => p.name),
    ).toEqual(["Tempo"]);
    expect(
      filterProjects(demoProjects, "energie", "Culture", false, "name"),
    ).toHaveLength(0);
  });
  it("normalizes names but rejects empty descriptions", () => {
    expect(
      normalizeProject({
        name: "  Idée  ",
        description: " utile ",
        category: "Autre",
        palette: "sea",
        tagline: "",
      }).name,
    ).toBe("Idée");
    expect(() =>
      normalizeProject({
        name: "Idée",
        description: "   ",
        category: "Autre",
        palette: "sea",
        tagline: "",
      }),
    ).toThrow();
  });
  it.each([
    "javascript:alert(1)",
    "data:text/html,hello",
    "file:///etc/passwd",
    "https://user:secret@example.com",
  ])("rejects unsafe resource URL %s", (url) =>
    expect(() => normalizeLink(url)).toThrow(),
  );
  it("accepts and normalizes ordinary HTTPS links", () =>
    expect(normalizeLink(" https://example.com ")).toBe(
      "https://example.com/",
    ));
  it("rejects active SVG uploads and oversized documents", () => {
    expect(() =>
      validateFile(
        new File(["<svg/>"], "logo.svg", { type: "image/svg+xml" }),
        "image",
      ),
    ).toThrow();
    expect(() =>
      validateFile(
        new File([new Uint8Array(10 * 1024 * 1024 + 1)], "file.pdf", {
          type: "application/pdf",
        }),
        "document",
      ),
    ).toThrow();
  });
});
import {
  docImagePaths,
  docText,
  sanitizeDoc,
  storableDoc,
  textToDoc,
} from "../src/rich-text";
import { matchesRole, roleRights } from "../src/domain";

describe("rich description", () => {
  it("removes unsafe links, colors, unknown nodes and image addresses", () => {
    const doc = sanitizeDoc({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "clic",
              marks: [
                { type: "link", attrs: { href: "javascript:alert(1)" } },
                {
                  type: "textStyle",
                  attrs: { color: "red;background:url(x)" },
                },
                { type: "bold" },
              ],
            },
          ],
        },
        { type: "script", content: [{ type: "text", text: "x" }] },
        {
          type: "image",
          attrs: { src: "https://tracker.example/x.png", path: "../../etc" },
        },
        {
          type: "image",
          attrs: {
            src: "https://tracker.example/y.png",
            path: "u1/p1/inline/photo.png",
          },
        },
        {
          type: "heading",
          attrs: { level: 1 },
          content: [{ type: "text", text: "T" }],
        },
      ],
    });
    expect(doc.content).toHaveLength(3);
    expect(doc.content![0].content![0].marks).toEqual([{ type: "bold" }]);
    expect(doc.content![1].attrs).toMatchObject({
      path: "u1/p1/inline/photo.png",
      src: null,
    });
    expect(doc.content![2].attrs).toEqual({ level: 2 });
  });
  it("keeps allowed links and palette colors", () => {
    const doc = sanitizeDoc({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "site",
              marks: [
                { type: "link", attrs: { href: "https://exemple.com" } },
                { type: "textStyle", attrs: { color: "#0E8F8A" } },
              ],
            },
          ],
        },
      ],
    });
    expect(doc.content![0].content![0].marks).toEqual([
      {
        type: "link",
        attrs: {
          href: "https://exemple.com/",
          target: "_blank",
          rel: "noopener noreferrer nofollow",
        },
      },
      { type: "textStyle", attrs: { color: "#0e8f8a" } },
    ]);
  });
  it("stores only uploaded images and extracts plain text", () => {
    const doc = storableDoc({
      type: "doc",
      content: [
        {
          type: "heading",
          attrs: { level: 2 },
          content: [{ type: "text", text: "Titre" }],
        },
        { type: "image", attrs: { pending: "abc", src: "blob:x" } },
        {
          type: "image",
          attrs: { path: "u/p/inline/a.png", src: "https://signed" },
        },
        { type: "paragraph", content: [{ type: "text", text: "Corps" }] },
      ],
    });
    expect(doc.content!.map((n) => n.type)).toEqual([
      "heading",
      "image",
      "paragraph",
    ]);
    expect(doc.content![1].attrs).toEqual({
      path: "u/p/inline/a.png",
      alt: "",
    });
    expect(docImagePaths(doc)).toEqual(["u/p/inline/a.png"]);
    expect(docText(doc)).toBe("Titre\nCorps");
    expect(docText(textToDoc("Une ligne\nune autre\n\nParagraphe"))).toBe(
      "Une ligne\nune autre\nParagraphe",
    );
  });
});
describe("space roles", () => {
  it("recognises presets", () => {
    expect(matchesRole("contributor", roleRights.contributor)).toBe(true);
    expect(
      matchesRole("contributor", {
        ...roleRights.contributor,
        can_publish: true,
      }),
    ).toBe(false);
  });
});
