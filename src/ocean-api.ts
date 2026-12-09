import { supabase } from "./supabase";
import { demoRepository } from "./repository";
import { filterProjects } from "./domain";
import type { Project, Resource } from "./domain";

export type OceanProject = Pick<
  Project,
  | "id"
  | "name"
  | "description"
  | "description_doc"
  | "category"
  | "palette"
  | "tagline"
  | "logo_path"
  | "created_at"
  | "updated_at"
>;
export type OceanResource = Pick<
  Resource,
  "id" | "title" | "kind" | "url" | "storage_path" | "mime_type" | "size_bytes"
>;

export function toOcean(project: Project): OceanProject {
  return {
    id: project.id,
    name: project.name,
    description: project.description,
    description_doc: project.description_doc ?? null,
    category: project.category,
    palette: project.palette,
    tagline: project.tagline,
    logo_path: project.logo_path,
    created_at: project.created_at,
    updated_at: project.updated_at,
  };
}

export async function listOcean(
  demo: boolean,
  query: string,
  category: string,
  offset: number,
  id?: string,
): Promise<OceanProject[]> {
  if (demo) {
    const items = (await demoRepository.list()).filter(
      (p) => p.is_public && (!id || p.id === id),
    );
    return filterProjects(items, query, category || "Toutes", false, "newest")
      .slice(offset, offset + 25)
      .map(toOcean);
  }
  if (!supabase) throw new Error("La connexion à l’océan est indisponible.");
  const { data, error } = await supabase.rpc("ocean_projects", {
    p_query: query,
    p_category: category,
    p_offset: offset,
    p_id: id ?? null,
  });
  if (error)
    throw new Error(
      "Impossible de charger l’océan. Réessayez dans quelques instants.",
    );
  return (data ?? []) as OceanProject[];
}

export async function oceanResources(
  demo: boolean,
  id: string,
): Promise<OceanResource[]> {
  if (demo)
    return (
      (await demoRepository.list()).find((p) => p.id === id && p.is_public)
        ?.project_resources ?? []
    );
  const { data, error } = await supabase!.rpc("ocean_resources", {
    p_project_id: id,
  });
  if (error) throw new Error("Impossible de charger les ressources.");
  return data as OceanResource[];
}
export async function oceanAsset(demo: boolean, path: string) {
  if (demo) return demoRepository.assetUrl(path);
  const { data, error } = await supabase!.storage
    .from("project-assets")
    .createSignedUrl(path, 60);
  if (error) throw error;
  return data.signedUrl;
}
