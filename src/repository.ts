import { get, set, del } from "idb-keyval";
import { supabase } from "./supabase";
import { demoProjects } from "./demo";
import { normalizeProject, normalizeLink, validateFile } from "./domain";
import type { Project, ProjectInput, Resource } from "./domain";
const DEMO_KEY = "ideon-demo-projects-v1";
const BUCKET = "project-assets";
export interface Repository {
  list(): Promise<Project[]>;
  save(input: ProjectInput, id?: string): Promise<Project>;
  retain(id: string, value: boolean): Promise<void>;
  publish(id: string, value: boolean): Promise<void>;
  deleteProject(project: Project): Promise<string | void>;
  addLink(project: Project, title: string, url: string): Promise<void>;
  uploadDocument(project: Project, file: File): Promise<void>;
  setLogo(project: Project, file: File): Promise<void>;
  removeResource(resource: Resource): Promise<string | void>;
  assetUrl(path: string): Promise<string>;
}
function titleOf(title: string) {
  const text = title.trim();
  if (!text || text.length > 200)
    throw new Error("Le titre doit contenir entre 1 et 200 caractères.");
  return text;
}
function safeFileName(name: string) {
  return (
    name
      .normalize("NFKD")
      .replace(/[^a-zA-Z0-9._-]/g, "-")
      .slice(-100) || "fichier"
  );
}
async function readDemo() {
  const items =
    (await get<Project[]>(DEMO_KEY)) ?? structuredClone(demoProjects);
  return items.map((p) => ({ ...p, is_public: p.is_public ?? false }));
}
async function mutateDemo(action: (items: Project[]) => Project[]) {
  const items = await readDemo();
  await set(DEMO_KEY, action(items));
}
function demoFind(items: Project[], id: string) {
  const p = items.find((p) => p.id === id);
  if (!p) throw new Error("Ce projet n’existe plus.");
  return p;
}
export const demoRepository: Repository = {
  list: readDemo,
  async publish(id, value) {
    await mutateDemo((items) =>
      items.map((p) =>
        p.id === demoFind(items, id).id
          ? { ...p, is_public: value, updated_at: new Date().toISOString() }
          : p,
      ),
    );
  },
  async save(input, id) {
    const data = normalizeProject(input);
    const items = await readDemo();
    const now = new Date().toISOString();
    const project: Project = id
      ? { ...demoFind(items, id), ...data, updated_at: now }
      : {
          ...data,
          id: crypto.randomUUID(),
          owner_id: "demo",
          retained: false,
          is_public: false,
          logo_path: null,
          created_at: now,
          updated_at: now,
          project_resources: [],
        };
    await set(
      DEMO_KEY,
      id ? items.map((p) => (p.id === id ? project : p)) : [project, ...items],
    );
    return project;
  },
  async retain(id, value) {
    await mutateDemo((items) => {
      demoFind(items, id);
      return items.map((p) =>
        p.id === id
          ? { ...p, retained: value, updated_at: new Date().toISOString() }
          : p,
      );
    });
  },
  async deleteProject(project) {
    await mutateDemo((items) => items.filter((p) => p.id !== project.id));
    for (const path of [
      project.logo_path,
      ...project.project_resources.map((r) => r.storage_path),
    ].filter(Boolean))
      await del(`asset:${path}`);
  },
  async addLink(project, title, url) {
    const resource: Resource = {
      id: crypto.randomUUID(),
      project_id: project.id,
      owner_id: "demo",
      title: titleOf(title),
      kind: "link",
      url: normalizeLink(url),
      storage_path: null,
      mime_type: null,
      size_bytes: null,
      created_at: new Date().toISOString(),
    };
    await mutateDemo((items) => {
      demoFind(items, project.id);
      return items.map((p) =>
        p.id === project.id
          ? { ...p, project_resources: [...p.project_resources, resource] }
          : p,
      );
    });
  },
  async uploadDocument(project, file) {
    validateFile(file, "document");
    const path = `demo/${project.id}/${crypto.randomUUID()}-${safeFileName(file.name)}`;
    await set(`asset:${path}`, file);
    try {
      const resource: Resource = {
        id: crypto.randomUUID(),
        project_id: project.id,
        owner_id: "demo",
        title: titleOf(file.name.slice(0, 200)),
        kind: "document",
        url: null,
        storage_path: path,
        mime_type: file.type,
        size_bytes: file.size,
        created_at: new Date().toISOString(),
      };
      await mutateDemo((items) => {
        demoFind(items, project.id);
        return items.map((p) =>
          p.id === project.id
            ? { ...p, project_resources: [...p.project_resources, resource] }
            : p,
        );
      });
    } catch (e) {
      await del(`asset:${path}`);
      throw e;
    }
  },
  async setLogo(project, file) {
    validateFile(file, "image");
    const path = `demo/${project.id}/${crypto.randomUUID()}`;
    await set(`asset:${path}`, file);
    try {
      await mutateDemo((items) => {
        demoFind(items, project.id);
        return items.map((p) =>
          p.id === project.id ? { ...p, logo_path: path } : p,
        );
      });
    } catch (e) {
      await del(`asset:${path}`);
      throw e;
    }
    if (project.logo_path) await del(`asset:${project.logo_path}`);
  },
  async removeResource(resource) {
    await mutateDemo((items) =>
      items.map((p) => ({
        ...p,
        project_resources: p.project_resources.filter(
          (r) => r.id !== resource.id,
        ),
      })),
    );
    if (resource.storage_path) await del(`asset:${resource.storage_path}`);
  },
  async assetUrl(path) {
    const blob = await get<Blob>(`asset:${path}`);
    if (!blob) throw new Error("Ce fichier local n’est plus disponible.");
    return URL.createObjectURL(blob);
  },
};
export function createCloudRepository(ownerId: string): Repository {
  const db = supabase;
  if (!db) throw new Error("Supabase n’est pas configuré.");
  async function upload(
    project: Project,
    file: File,
    kind: "image" | "document",
  ) {
    validateFile(file, kind);
    const path = `${ownerId}/${project.id}/${crypto.randomUUID()}-${safeFileName(file.name)}`;
    const { error } = await db!.storage
      .from(BUCKET)
      .upload(path, file, { contentType: file.type, upsert: false });
    if (error) throw error;
    return path;
  }
  async function cleanup(paths: string[]) {
    if (!paths.length) return;
    const { error } = await db!.storage.from(BUCKET).remove(paths);
    if (error)
      return "La suppression est enregistrée, mais le nettoyage de certains fichiers a échoué.";
  }
  return {
    async publish(id, value) {
      const { error } = await db
        .from("projects")
        .update({ is_public: value })
        .eq("id", id)
        .eq("owner_id", ownerId)
        .select("id")
        .single();
      if (error) throw error;
    },
    async list() {
      const { data, error } = await db
        .from("projects")
        .select("*, project_resources(*)")
        .eq("owner_id", ownerId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data as Project[];
    },
    async save(input, id) {
      const data = normalizeProject(input);
      const query = id
        ? db.from("projects").update(data).eq("id", id).eq("owner_id", ownerId)
        : db.from("projects").insert({ ...data, owner_id: ownerId });
      const { data: project, error } = await query
        .select("*, project_resources(*)")
        .single();
      if (error) throw error;
      return project as Project;
    },
    async retain(id, value) {
      const { data, error } = await db
        .from("projects")
        .update({ retained: value })
        .eq("id", id)
        .eq("owner_id", ownerId)
        .select("id")
        .single();
      if (error) throw error;
      if (!data) throw new Error("Ce projet n’existe plus.");
    },
    async deleteProject(project) {
      const { error } = await db
        .from("projects")
        .delete()
        .eq("id", project.id)
        .eq("owner_id", ownerId);
      if (error) throw error;
      return cleanup(
        [
          project.logo_path,
          ...project.project_resources.map((r) => r.storage_path),
        ].filter((p): p is string => !!p),
      );
    },
    async addLink(project, title, url) {
      const { error } = await db.from("project_resources").insert({
        project_id: project.id,
        owner_id: ownerId,
        title: titleOf(title),
        kind: "link",
        url: normalizeLink(url),
      });
      if (error) throw error;
    },
    async uploadDocument(project, file) {
      const path = await upload(project, file, "document");
      const { error } = await db.from("project_resources").insert({
        project_id: project.id,
        owner_id: ownerId,
        title: file.name.slice(0, 200),
        kind: "document",
        storage_path: path,
        mime_type: file.type,
        size_bytes: file.size,
      });
      if (error) {
        await cleanup([path]);
        throw error;
      }
    },
    async setLogo(project, file) {
      const path = await upload(project, file, "image");
      const { error } = await db
        .from("projects")
        .update({ logo_path: path })
        .eq("id", project.id)
        .eq("owner_id", ownerId)
        .select("id")
        .single();
      if (error) {
        await cleanup([path]);
        throw error;
      }
      if (project.logo_path) await cleanup([project.logo_path]);
    },
    async removeResource(resource) {
      const { error } = await db
        .from("project_resources")
        .delete()
        .eq("id", resource.id)
        .eq("owner_id", ownerId);
      if (error) throw error;
      return resource.storage_path
        ? cleanup([resource.storage_path])
        : undefined;
    },
    async assetUrl(path) {
      const { data, error } = await db.storage
        .from(BUCKET)
        .createSignedUrl(path, 600);
      if (error) throw error;
      return data.signedUrl;
    },
  };
}
