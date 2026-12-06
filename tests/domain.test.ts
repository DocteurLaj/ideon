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
