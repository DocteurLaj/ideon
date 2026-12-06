export const categories = [
  "Voyage",
  "Alimentation",
  "Éducation",
  "Culture",
  "Productivité",
  "Communauté",
  "Technologie",
  "Autre",
] as const;
export const palettes = [
  "sea",
  "leaf",
  "lavender",
  "sky",
  "sand",
  "blue",
] as const;
export type Category = (typeof categories)[number];
export type Palette = (typeof palettes)[number];
export interface Resource {
  id: string;
  project_id: string;
  owner_id: string;
  title: string;
  kind: "link" | "document";
  url: string | null;
  storage_path: string | null;
  mime_type: string | null;
  size_bytes: number | null;
  created_at: string;
}
export interface Project {
  id: string;
  owner_id: string;
  name: string;
  description: string;
  category: Category;
  palette: Palette;
  tagline: string;
  retained: boolean;
  is_public: boolean;
  logo_path: string | null;
  created_at: string;
  updated_at: string;
  project_resources: Resource[];
}
export interface ProjectInput {
  name: string;
  description: string;
  category: Category;
  palette: Palette;
  tagline: string;
}
export const MAX_IMAGE_SIZE = 5 * 1024 * 1024;
export const MAX_DOCUMENT_SIZE = 10 * 1024 * 1024;
export function normalizeProject(input: ProjectInput): ProjectInput {
  const data = {
    ...input,
    name: input.name.trim(),
    description: input.description.trim(),
    tagline: input.tagline.trim(),
  };
  if (!data.name || data.name.length > 100)
    throw new Error("Le nom doit contenir entre 1 et 100 caractères.");
  if (!data.description || data.description.length > 10000)
    throw new Error(
      "La description doit contenir entre 1 et 10 000 caractères.",
    );
  if (data.tagline.length > 140)
    throw new Error("La signature doit contenir au maximum 140 caractères.");
  if (!categories.includes(data.category) || !palettes.includes(data.palette))
    throw new Error("Choisissez une catégorie et une couleur valides.");
  return data;
}
export function normalizeLink(value: string): string {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error(
      "Saisissez une adresse complète, par exemple https://exemple.com.",
    );
  }
  if (
    !["https:", "http:"].includes(url.protocol) ||
    !url.hostname ||
    url.username ||
    url.password
  )
    throw new Error(
      "Seuls les liens HTTP ou HTTPS sans identifiants sont acceptés.",
    );
  if (url.href.length > 2048) throw new Error("Le lien est trop long.");
  return url.href;
}
export function validateFile(file: File, kind: "image" | "document") {
  const imageTypes = ["image/png", "image/jpeg", "image/webp"];
  const documentTypes = [
    "application/pdf",
    "text/plain",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ];
  if (file.size === 0) throw new Error("Ce fichier est vide.");
  if (file.size > (kind === "image" ? MAX_IMAGE_SIZE : MAX_DOCUMENT_SIZE))
    throw new Error(`Le fichier dépasse ${kind === "image" ? "5" : "10"} Mo.`);
  if (!(kind === "image" ? imageTypes : documentTypes).includes(file.type))
    throw new Error(
      kind === "image"
        ? "Choisissez une image PNG, JPG ou WebP."
        : "Choisissez un document PDF, TXT ou DOCX.",
    );
}
export function filterProjects(
  projects: Project[],
  query: string,
  category: string,
  retainedOnly: boolean,
  sort: string,
): Project[] {
  const fold = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase("fr");
  const term = fold(query.trim());
  return projects
    .filter(
      (p) =>
        (!retainedOnly || p.retained) &&
        (category === "Toutes" || p.category === category) &&
        fold(`${p.name} ${p.description} ${p.tagline}`).includes(term),
    )
    .sort((a, b) =>
      sort === "name"
        ? a.name.localeCompare(b.name, "fr")
        : sort === "oldest"
          ? a.created_at.localeCompare(b.created_at)
          : b.created_at.localeCompare(a.created_at),
    );
}
export function readableSize(bytes: number) {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} Ko`
    : `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} Mo`;
}
