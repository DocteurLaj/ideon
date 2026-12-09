import { get, set, del } from "idb-keyval";
import { supabase } from "./supabase";
import {
  dbError,
  demoRepository,
  projectFiles,
  safeFileName,
} from "./repository";
import {
  filterProjects,
  normalizeEmail,
  normalizeSpaceName,
  pickRights,
  roleRights,
  validateFile,
} from "./domain";
import type {
  Project,
  ReceivedInvitation,
  Space,
  SpaceInvitation,
  SpaceMember,
  SpaceRights,
  SpaceRole,
} from "./domain";
import { toOcean } from "./ocean-api";
import type { OceanProject } from "./ocean-api";

const BUCKET = "project-assets";
const DEMO_KEY = "ideon-demo-spaces-v1";

export interface SpacesApi {
  list(): Promise<Space[]>;
  create(name: string): Promise<Space>;
  rename(space: Space, name: string): Promise<void>;
  setLogo(space: Space, file: File): Promise<void>;
  remove(space: Space, projects: Project[]): Promise<string | void>;
  leave(space: Space): Promise<void>;
  members(spaceId: string): Promise<SpaceMember[]>;
  updateMember(
    spaceId: string,
    userId: string,
    role: Exclude<SpaceRole, "owner">,
    rights: SpaceRights,
  ): Promise<void>;
  removeMember(spaceId: string, userId: string): Promise<void>;
  invitations(spaceId: string): Promise<SpaceInvitation[]>;
  invite(
    spaceId: string,
    email: string,
    role: Exclude<SpaceRole, "owner">,
    rights: SpaceRights,
  ): Promise<SpaceInvitation>;
  revokeInvitation(id: string): Promise<void>;
  /** Envoie l’e-mail d’invitation ; `false` si l’envoi n’existe pas (démo). */
  sendInvitationEmail(id: string): Promise<boolean>;
  received(): Promise<ReceivedInvitation[]>;
  accept(id: string): Promise<string>;
  decline(id: string): Promise<void>;
  picked(
    spaceId: string,
    query: string,
    category: string,
  ): Promise<OceanProject[]>;
  pickedIn(projectId: string): Promise<string[]>;
  setPick(spaceId: string, projectId: string, value: boolean): Promise<void>;
  assetUrl(path: string): Promise<string>;
}

function inviteRole(role: string): Exclude<SpaceRole, "owner"> {
  if (!["admin", "editor", "contributor", "viewer"].includes(role))
    throw new Error("Choisissez un rôle valide.");
  return role as Exclude<SpaceRole, "owner">;
}

// ---------------------------------------------------------------------------
// Démo : un seul utilisateur, tout reste dans le navigateur.
// ---------------------------------------------------------------------------
interface DemoState {
  spaces: Omit<Space, "role" | "rights">[];
  invitations: SpaceInvitation[];
  picks: { space_id: string; project_id: string; picked_at: string }[];
}
async function readState(): Promise<DemoState> {
  return (
    (await get<DemoState>(DEMO_KEY)) ?? {
      spaces: [],
      invitations: [],
      picks: [],
    }
  );
}
async function writeState(change: (s: DemoState) => DemoState) {
  await set(DEMO_KEY, change(await readState()));
}
function demoSpace(space: Omit<Space, "role" | "rights">): Space {
  return { ...space, role: "owner", rights: roleRights.owner };
}

export const demoSpaces: SpacesApi = {
  async list() {
    return (await readState()).spaces.map(demoSpace);
  },
  async create(name) {
    const now = new Date().toISOString();
    const space = {
      id: crypto.randomUUID(),
      owner_id: "demo",
      name: normalizeSpaceName(name),
      logo_path: null,
      created_at: now,
      updated_at: now,
    };
    await writeState((s) => ({ ...s, spaces: [...s.spaces, space] }));
    return demoSpace(space);
  },
  async rename(space, name) {
    const value = normalizeSpaceName(name);
    await writeState((s) => ({
      ...s,
      spaces: s.spaces.map((x) =>
        x.id === space.id
          ? { ...x, name: value, updated_at: new Date().toISOString() }
          : x,
      ),
    }));
  },
  async setLogo(space, file) {
    validateFile(file, "image");
    const path = `spaces/${space.id}/${crypto.randomUUID()}`;
    await set(`asset:${path}`, file);
    await writeState((s) => ({
      ...s,
      spaces: s.spaces.map((x) =>
        x.id === space.id ? { ...x, logo_path: path } : x,
      ),
    }));
    if (space.logo_path) await del(`asset:${space.logo_path}`);
  },
  async remove(space, projects) {
    for (const p of projects.filter((p) => p.space_id === space.id))
      await demoRepository.deleteProject(p);
    if (space.logo_path) await del(`asset:${space.logo_path}`);
    await writeState((s) => ({
      spaces: s.spaces.filter((x) => x.id !== space.id),
      invitations: s.invitations.filter((i) => i.space_id !== space.id),
      picks: s.picks.filter((p) => p.space_id !== space.id),
    }));
  },
  async leave() {
    throw new Error("Le créateur ne peut pas quitter son espace.");
  },
  async members() {
    return [
      {
        user_id: "demo",
        email: "Vous (compte de démonstration)",
        role: "owner",
        joined_at: new Date().toISOString(),
        ...roleRights.owner,
      },
    ];
  },
  async updateMember() {
    throw new Error("La démo ne contient pas d’autre membre.");
  },
  async removeMember() {
    throw new Error("La démo ne contient pas d’autre membre.");
  },
  async invitations(spaceId) {
    return (await readState()).invitations.filter(
      (i) => i.space_id === spaceId,
    );
  },
  async invite(spaceId, email, role, rights) {
    const now = new Date();
    const invitation: SpaceInvitation = {
      id: crypto.randomUUID(),
      space_id: spaceId,
      email: normalizeEmail(email),
      role: inviteRole(role),
      created_at: now.toISOString(),
      expires_at: new Date(now.getTime() + 14 * 864e5).toISOString(),
      ...pickRights(rights),
    };
    const state = await readState();
    if (
      state.invitations.some(
        (i) => i.space_id === spaceId && i.email === invitation.email,
      )
    )
      throw new Error("Cette adresse a déjà une invitation en attente.");
    await writeState((s) => ({
      ...s,
      invitations: [...s.invitations, invitation],
    }));
    return invitation;
  },
  async sendInvitationEmail() {
    return false;
  },
  async revokeInvitation(id) {
    await writeState((s) => ({
      ...s,
      invitations: s.invitations.filter((i) => i.id !== id),
    }));
  },
  async received() {
    return [];
  },
  async accept() {
    throw new Error("Les invitations s’acceptent depuis un vrai compte Ideon.");
  },
  async decline() {},
  async picked(spaceId, query, category) {
    const state = await readState();
    const ids = state.picks.filter((p) => p.space_id === spaceId);
    const projects = (await demoRepository.list()).filter(
      (p) => p.is_public && ids.some((i) => i.project_id === p.id),
    );
    return filterProjects(
      projects,
      query,
      category || "Toutes",
      false,
      "newest",
    ).map(toOcean);
  },
  async pickedIn(projectId) {
    return (await readState()).picks
      .filter((p) => p.project_id === projectId)
      .map((p) => p.space_id);
  },
  async setPick(spaceId, projectId, value) {
    const project = (await demoRepository.list()).find(
      (p) => p.id === projectId && p.is_public,
    );
    if (value && !project)
      throw new Error("Seuls les projets de l’océan peuvent être repêchés.");
    await writeState((s) => ({
      ...s,
      picks: value
        ? [
            ...s.picks.filter(
              (p) => !(p.space_id === spaceId && p.project_id === projectId),
            ),
            {
              space_id: spaceId,
              project_id: projectId,
              picked_at: new Date().toISOString(),
            },
          ]
        : s.picks.filter(
            (p) => !(p.space_id === spaceId && p.project_id === projectId),
          ),
    }));
  },
  assetUrl: (path) => demoRepository.assetUrl(path),
};

// ---------------------------------------------------------------------------
// Supabase
// ---------------------------------------------------------------------------
type SpaceRow = Omit<Space, "role" | "rights"> & {
  space_members: (SpaceRights & { role: SpaceRole; user_id: string })[];
};

export function createCloudSpaces(userId: string): SpacesApi {
  const db = supabase;
  if (!db) throw new Error("Supabase n’est pas configuré.");
  async function cleanup(paths: string[]) {
    if (!paths.length) return;
    const { error } = await db!.storage.from(BUCKET).remove(paths);
    if (error)
      return "La suppression est enregistrée, mais le nettoyage de certains fichiers a échoué.";
  }
  return {
    async list() {
      const { data, error } = await db
        .from("spaces")
        .select(
          "*, space_members!inner(user_id, role, can_add, can_edit, can_retain, can_pick, can_publish, can_manage)",
        )
        .eq("space_members.user_id", userId)
        .order("created_at");
      if (error) throw dbError(error);
      return ((data ?? []) as SpaceRow[]).map(
        ({ space_members, ...space }) => ({
          ...space,
          role: space_members[0]?.role ?? "viewer",
          rights: pickRights(space_members[0] ?? {}),
        }),
      );
    },
    async create(name) {
      const { data, error } = await db
        .from("spaces")
        .insert({ name: normalizeSpaceName(name), owner_id: userId })
        .select("*")
        .single();
      if (error) throw dbError(error);
      return { ...(data as Space), role: "owner", rights: roleRights.owner };
    },
    async rename(space, name) {
      const { data, error } = await db
        .from("spaces")
        .update({ name: normalizeSpaceName(name) })
        .eq("id", space.id)
        .select("id");
      if (error) throw dbError(error);
      if (!data?.length)
        throw new Error("Vous n’avez pas le droit de modifier cet espace.");
    },
    async setLogo(space, file) {
      validateFile(file, "image");
      const path = `spaces/${space.id}/${crypto.randomUUID()}-${safeFileName(file.name)}`;
      const { error: uploadError } = await db.storage
        .from(BUCKET)
        .upload(path, file, { contentType: file.type, upsert: false });
      if (uploadError) throw dbError(uploadError);
      const { data, error } = await db
        .from("spaces")
        .update({ logo_path: path })
        .eq("id", space.id)
        .select("id");
      if (error || !data?.length) {
        await cleanup([path]);
        throw error
          ? dbError(error)
          : new Error("Vous n’avez pas le droit de modifier cet espace.");
      }
      if (space.logo_path) await cleanup([space.logo_path]);
    },
    async remove(space, projects) {
      const files = [
        ...(space.logo_path ? [space.logo_path] : []),
        ...projects
          .filter((p) => p.space_id === space.id)
          .flatMap(projectFiles),
      ];
      const { data, error } = await db
        .from("spaces")
        .delete()
        .eq("id", space.id)
        .select("id");
      if (error) throw dbError(error);
      if (!data?.length)
        throw new Error("Seul le créateur peut supprimer cet espace.");
      return cleanup(files);
    },
    async leave(space) {
      const { error } = await db
        .from("space_members")
        .delete()
        .eq("space_id", space.id)
        .eq("user_id", userId);
      if (error) throw dbError(error);
    },
    async members(spaceId) {
      const { data, error } = await db.rpc("space_member_list", {
        p_space_id: spaceId,
      });
      if (error) throw dbError(error);
      return (data ?? []) as SpaceMember[];
    },
    async updateMember(spaceId, memberId, role, rights) {
      const { data, error } = await db
        .from("space_members")
        .update({ role: inviteRole(role), ...pickRights(rights) })
        .eq("space_id", spaceId)
        .eq("user_id", memberId)
        .select("user_id");
      if (error) throw dbError(error);
      if (!data?.length)
        throw new Error("Vous n’avez pas le droit de modifier ce membre.");
    },
    async removeMember(spaceId, memberId) {
      const { data, error } = await db
        .from("space_members")
        .delete()
        .eq("space_id", spaceId)
        .eq("user_id", memberId)
        .select("user_id");
      if (error) throw dbError(error);
      if (!data?.length)
        throw new Error("Vous n’avez pas le droit de retirer ce membre.");
    },
    async invitations(spaceId) {
      const { data, error } = await db
        .from("space_invitations")
        .select("*")
        .eq("space_id", spaceId)
        .order("created_at", { ascending: false });
      if (error) throw dbError(error);
      return (data ?? []) as SpaceInvitation[];
    },
    async invite(spaceId, email, role, rights) {
      const { data, error } = await db
        .from("space_invitations")
        .insert({
          space_id: spaceId,
          email: normalizeEmail(email),
          role: inviteRole(role),
          invited_by: userId,
          ...pickRights(rights),
        })
        .select("*")
        .single();
      if (error)
        throw error.code === "23505"
          ? new Error("Cette adresse a déjà une invitation en attente.")
          : dbError(error);
      return data as SpaceInvitation;
    },
    async sendInvitationEmail(id) {
      const { data, error } = await db.functions.invoke<{
        sent?: boolean;
        error?: string;
      }>("space-invite-email", { body: { invitation_id: id } });
      if (error) {
        let message = "L’e-mail d’invitation n’a pas pu être envoyé.";
        const ctx = (error as { context?: Response }).context;
        if (ctx && typeof ctx.json === "function") {
          const body = await ctx.json().catch(() => null);
          if (body?.error) message = body.error;
        }
        throw new Error(message);
      }
      return data?.sent === true;
    },
    async revokeInvitation(id) {
      const { error } = await db
        .from("space_invitations")
        .delete()
        .eq("id", id);
      if (error) throw dbError(error);
    },
    async received() {
      const { data, error } = await db.rpc("my_space_invitations");
      if (error) throw dbError(error);
      return (data ?? []) as ReceivedInvitation[];
    },
    async accept(id) {
      const { data, error } = await db.rpc("accept_space_invitation", {
        p_invitation_id: id,
      });
      if (error) throw dbError(error);
      return data as string;
    },
    async decline(id) {
      const { error } = await db
        .from("space_invitations")
        .delete()
        .eq("id", id);
      if (error) throw dbError(error);
    },
    async picked(spaceId, query, category) {
      const { data, error } = await db.rpc("space_picked_projects", {
        p_space_id: spaceId,
        p_query: query,
        p_category: category,
        p_offset: 0,
      });
      if (error) throw dbError(error);
      return (data ?? []) as OceanProject[];
    },
    async pickedIn(projectId) {
      const { data, error } = await db
        .from("space_picks")
        .select("space_id")
        .eq("project_id", projectId);
      if (error) throw dbError(error);
      return ((data ?? []) as { space_id: string }[]).map((r) => r.space_id);
    },
    async setPick(spaceId, projectId, value) {
      const { error } = value
        ? await db
            .from("space_picks")
            .insert({ space_id: spaceId, project_id: projectId })
        : await db
            .from("space_picks")
            .delete()
            .eq("space_id", spaceId)
            .eq("project_id", projectId);
      if (error?.code === "23505") return; // déjà repêché
      if (error)
        throw error.code === "42501"
          ? new Error(
              "Vous ne pouvez pas repêcher dans cet espace, ou ce projet n’est plus dans l’océan.",
            )
          : dbError(error);
    },
    async assetUrl(path) {
      const { data, error } = await db.storage
        .from(BUCKET)
        .createSignedUrl(path, 600);
      if (error) throw dbError(error);
      return data.signedUrl;
    },
  };
}
