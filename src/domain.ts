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
export type RichDoc = { type: "doc"; content?: RichNode[] };
export interface RichNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: RichNode[];
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  text?: string;
}
export interface Resource {
  id: string;
  project_id: string;
  owner_id: string;
  created_by?: string | null;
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
  description_doc: RichDoc | null;
  category: Category;
  palette: Palette;
  tagline: string;
  retained: boolean;
  space_id: string | null;
  is_public: boolean;
  logo_path: string | null;
  created_at: string;
  updated_at: string;
  project_resources: Resource[];
}
export interface ProjectInput {
  name: string;
  description: string;
  description_doc?: RichDoc | null;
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
  if (!data.description)
    throw new Error("Écrivez au moins quelques mots dans la description.");
  if (data.description.length > 10000)
    throw new Error("La description dépasse 10 000 caractères.");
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

export const spaceRights = [
  "can_add",
  "can_edit",
  "can_retain",
  "can_pick",
  "can_publish",
  "can_manage",
] as const;
export type SpaceRight = (typeof spaceRights)[number];
export type SpaceRights = Record<SpaceRight, boolean>;
export type SpaceRole = "owner" | "admin" | "editor" | "contributor" | "viewer";
export const rightLabels: Record<SpaceRight, string> = {
  can_add: "Ajouter des projets",
  can_edit: "Modifier tous les projets",
  can_retain: "Retenir des projets",
  can_pick: "Repêcher depuis l’océan",
  can_publish: "Publier dans l’océan",
  can_manage: "Gérer l’espace et les membres",
};
export const roleLabels: Record<SpaceRole, string> = {
  owner: "Créateur",
  admin: "Administrateur",
  editor: "Éditeur",
  contributor: "Contributeur",
  viewer: "Lecteur",
};
const none: SpaceRights = {
  can_add: false,
  can_edit: false,
  can_retain: false,
  can_pick: false,
  can_publish: false,
  can_manage: false,
};
export const roleRights: Record<SpaceRole, SpaceRights> = {
  owner: {
    can_add: true,
    can_edit: true,
    can_retain: true,
    can_pick: true,
    can_publish: true,
    can_manage: true,
  },
  admin: {
    can_add: true,
    can_edit: true,
    can_retain: true,
    can_pick: true,
    can_publish: true,
    can_manage: true,
  },
  editor: {
    ...none,
    can_add: true,
    can_edit: true,
    can_retain: true,
    can_pick: true,
    can_publish: true,
  },
  contributor: { ...none, can_add: true, can_retain: true, can_pick: true },
  viewer: none,
};
export function pickRights(value: Partial<SpaceRights>): SpaceRights {
  return Object.fromEntries(
    spaceRights.map((r) => [r, !!value[r]]),
  ) as SpaceRights;
}
export function matchesRole(role: SpaceRole, rights: SpaceRights) {
  return spaceRights.every((r) => roleRights[role][r] === rights[r]);
}
export interface Space {
  id: string;
  owner_id: string;
  name: string;
  logo_path: string | null;
  created_at: string;
  updated_at: string;
  role: SpaceRole;
  rights: SpaceRights;
}
export interface SpaceMember extends SpaceRights {
  user_id: string;
  email: string;
  role: SpaceRole;
  joined_at: string;
}
export interface SpaceInvitation extends SpaceRights {
  id: string;
  space_id: string;
  email: string;
  role: Exclude<SpaceRole, "owner">;
  created_at: string;
  expires_at: string;
}
export interface ReceivedInvitation {
  id: string;
  space_id: string;
  space_name: string;
  role: Exclude<SpaceRole, "owner">;
  invited_by_email: string | null;
  created_at: string;
  expires_at: string;
}
export function normalizeSpaceName(value: string) {
  const name = value.trim();
  if (!name || name.length > 80)
    throw new Error(
      "Le nom de l’espace doit contenir entre 1 et 80 caractères.",
    );
  return name;
}
export function normalizeEmail(value: string) {
  const email = value.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 320)
    throw new Error("Saisissez une adresse e-mail valide.");
  return email;
}
