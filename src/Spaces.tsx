import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import {
  Check,
  ChevronDown,
  Copy,
  Fish,
  ImagePlus,
  LoaderCircle,
  LogOut,
  Mail,
  Plus,
  Search,
  Settings,
  Trash2,
  Users,
  X,
} from "lucide-react";
import {
  categories,
  matchesRole,
  pickRights,
  rightLabels,
  roleLabels,
  roleRights,
  spaceRights,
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
import type { SpacesApi } from "./spaces-api";
import type { OceanProject } from "./ocean-api";
import { OceanVisual } from "./Ocean";
import { Modal, errorMessage, useAsset } from "./ui";

type Notify = (text: string, error?: boolean) => void;
type InviteRole = Exclude<SpaceRole, "owner">;
const inviteRoles: InviteRole[] = ["viewer", "contributor", "editor", "admin"];
const roleHints: Record<InviteRole, string> = {
  viewer: "Consulte les projets de l’espace.",
  contributor: "Ajoute ses projets, retient et repêche des idées.",
  editor: "Modifie tous les projets et peut les publier dans l’océan.",
  admin: "Tous les droits, y compris inviter et gérer les membres.",
};

export function SpaceLogo({
  space,
  api,
  size = "md",
}: {
  space: Pick<Space, "name" | "logo_path">;
  api: SpacesApi;
  size?: "sm" | "md" | "lg";
}) {
  const { url } = useAsset(space.logo_path, api.assetUrl);
  return (
    <span className={`space-logo ${size}`} aria-hidden={size === "sm"}>
      {url ? (
        <img src={url} alt={`Logo de ${space.name}`} />
      ) : (
        <span>{space.name.trim().slice(0, 1).toLocaleUpperCase("fr")}</span>
      )}
    </span>
  );
}

function plural(n: number, word: string) {
  return `${n} ${word}${n > 1 ? "s" : ""}`;
}

// ---------------------------------------------------------------------------
// Liste des espaces et invitations reçues
// ---------------------------------------------------------------------------
export function SpacesPage({
  spaces,
  api,
  projects,
  highlight,
  demo,
  onChanged,
  notify,
}: {
  spaces: Space[];
  api: SpacesApi;
  projects: Project[];
  highlight?: string;
  demo: boolean;
  onChanged: (openSpaceId?: string) => Promise<void>;
  notify: Notify;
}) {
  const [name, setName] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [received, setReceived] = useState<ReceivedInvitation[] | null>(null);
  const loadReceived = useCallback(async () => {
    try {
      setReceived(await api.received());
    } catch {
      setReceived([]);
    }
  }, [api]);
  useEffect(() => {
    void loadReceived();
  }, [loadReceived]);
  async function create(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const space = await api.create(name);
      setName("");
      await onChanged(space.id);
      notify(`Espace « ${space.name} » créé. Invitez vos collaborateurs.`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  async function answer(invitation: ReceivedInvitation, accept: boolean) {
    setBusy(true);
    try {
      if (accept) {
        const id = await api.accept(invitation.id);
        await onChanged(id);
        notify(`Bienvenue dans « ${invitation.space_name} ».`);
      } else {
        await api.decline(invitation.id);
        notify("Invitation refusée.");
      }
      await loadReceived();
    } catch (err) {
      notify(errorMessage(err), true);
    } finally {
      setBusy(false);
    }
  }
  const missing =
    highlight && received && !received.some((i) => i.id === highlight);
  return (
    <>
      <section className="hero spaces-hero">
        <div>
          <span className="ocean-eyebrow">
            <Users size={16} />
            Espaces privés
          </span>
          <h1>
            Des petits océans
            <br />
            pour travailler ensemble.
          </h1>
          <p>
            Créez un espace, invitez vos collaborateurs et choisissez ce que
            chacun peut faire. Seuls les membres invités y ont accès.
          </p>
        </div>
      </section>
      {received && received.length > 0 && (
        <section className="panel invitations-received">
          <h2>
            <Mail size={18} />
            Invitations reçues
          </h2>
          <ul>
            {received.map((inv) => (
              <li
                key={inv.id}
                className={inv.id === highlight ? "highlight" : ""}
              >
                <div>
                  <strong>{inv.space_name}</strong>
                  <span>
                    {roleLabels[inv.role]}
                    {inv.invited_by_email
                      ? ` · invité par ${inv.invited_by_email}`
                      : ""}
                  </span>
                </div>
                <div className="row-actions">
                  <button
                    className="button secondary"
                    disabled={busy}
                    onClick={() => void answer(inv, false)}
                  >
                    Refuser
                  </button>
                  <button
                    className="button primary"
                    disabled={busy}
                    onClick={() => void answer(inv, true)}
                  >
                    Rejoindre l’espace
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {missing && (
        <p className="error-box" role="alert">
          {demo
            ? "Les invitations s’acceptent depuis un vrai compte Ideon."
            : "Cette invitation n’est plus valable ou concerne une autre adresse e-mail. Connectez-vous avec l’adresse invitée."}
        </p>
      )}
      <form className="panel create-space" onSubmit={create}>
        <label>
          Nom du nouvel espace
          <input
            value={name}
            maxLength={80}
            required
            placeholder="Ex. : Atelier produit"
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <button className="button primary" disabled={busy}>
          {busy ? (
            <LoaderCircle size={16} className="spin" />
          ) : (
            <Plus size={16} />
          )}
          Créer l’espace
        </button>
        {error && (
          <p className="error-box" role="alert">
            {error}
          </p>
        )}
      </form>
      {spaces.length ? (
        <div className="space-grid">
          {spaces.map((space) => {
            const count = projects.filter(
              (p) => p.space_id === space.id,
            ).length;
            return (
              <a
                key={space.id}
                className="space-card"
                href={`#space/${space.id}`}
              >
                <SpaceLogo space={space} api={api} size="lg" />
                <div>
                  <h2>{space.name}</h2>
                  <span>
                    {roleLabels[space.role]} · {plural(count, "projet")}
                  </span>
                </div>
              </a>
            );
          })}
        </div>
      ) : (
        <p className="muted spaces-empty">
          Vous ne faites encore partie d’aucun espace.
        </p>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// En-tête d’un espace
// ---------------------------------------------------------------------------
export function SpaceHeader({
  space,
  api,
  tab,
  counts,
}: {
  space: Space;
  api: SpacesApi;
  tab: string;
  counts: { projects: number; retained: number };
}) {
  const tabs = [
    ["", "Projets", counts.projects],
    ["retained", "Retenus", counts.retained],
    ["picked", "Repêchés", null],
    ["settings", "Membres et réglages", null],
  ] as const;
  return (
    <section className="space-header">
      <div className="space-identity">
        <SpaceLogo space={space} api={api} size="lg" />
        <div>
          <span className="ocean-eyebrow">
            <Users size={15} />
            Espace privé · {roleLabels[space.role]}
          </span>
          <h1>{space.name}</h1>
        </div>
      </div>
      <nav className="space-tabs" aria-label={`Sections de ${space.name}`}>
        {tabs.map(([key, label, count]) => (
          <a
            key={key}
            href={`#space/${space.id}${key ? `/${key}` : ""}`}
            className={tab === key ? "active" : ""}
            aria-current={tab === key ? "page" : undefined}
          >
            {key === "settings" && <Settings size={15} />}
            {key === "picked" && <Fish size={15} />}
            {label}
            {count !== null && <span className="nav-count">{count}</span>}
          </a>
        ))}
      </nav>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Projets repêchés dans un espace
// ---------------------------------------------------------------------------
export function SpacePicked({
  space,
  api,
  demo,
  notify,
}: {
  space: Space;
  api: SpacesApi;
  demo: boolean;
  notify: Notify;
}) {
  const [items, setItems] = useState<OceanProject[] | null>(null),
    [query, setQuery] = useState(""),
    [category, setCategory] = useState(""),
    [error, setError] = useState(""),
    [version, setVersion] = useState(0),
    [busy, setBusy] = useState("");
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      api
        .picked(space.id, query, category)
        .then((rows) => {
          if (active) {
            setItems(rows);
            setError("");
          }
        })
        .catch((e) => active && setError(errorMessage(e)));
    }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [api, space.id, query, category, version]);
  async function unpick(p: OceanProject) {
    setBusy(p.id);
    try {
      await api.setPick(space.id, p.id, false);
      notify(`« ${p.name} » retiré des projets repêchés.`);
      setVersion((n) => n + 1);
    } catch (e) {
      notify(errorMessage(e), true);
    } finally {
      setBusy("");
    }
  }
  return (
    <>
      <p className="space-intro">
        Les idées de l’océan que l’équipe a décidé de garder à l’œil. Elles
        restent la propriété de leurs auteurs : si un projet quitte l’océan, il
        disparaît aussi d’ici.
      </p>
      <div className="toolbar">
        <label className="search-box">
          <Search size={20} />
          <span className="sr-only">Rechercher parmi les projets repêchés</span>
          <input
            type="search"
            value={query}
            maxLength={200}
            placeholder="Rechercher dans les projets repêchés…"
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </div>
      <div className="filters" role="group" aria-label="Catégories">
        {["", ...categories].map((c) => (
          <button
            key={c}
            className={category === c ? "selected" : ""}
            aria-pressed={category === c}
            onClick={() => setCategory(c)}
          >
            {c || "Toutes les idées repêchées"}
          </button>
        ))}
      </div>
      {error ? (
        <div className="error-box" role="alert">
          {error}
        </div>
      ) : !items ? (
        <div className="skeleton-grid" aria-busy="true">
          {[0, 1, 2].map((n) => (
            <div key={n} className="skeleton" />
          ))}
        </div>
      ) : items.length ? (
        <div className="project-grid">
          {items.map((p) => (
            <article key={p.id} className="project-card">
              <a
                className="card-image-link"
                href={`#ocean/${p.id}`}
                aria-label={`Découvrir ${p.name}`}
              >
                <OceanVisual demo={demo} project={p} />
              </a>
              <div className="card-body">
                <h2>
                  <a href={`#ocean/${p.id}`}>{p.name}</a>
                </h2>
                <p className="card-description">{p.description}</p>
                <div className="card-meta">
                  <span>{p.category}</span>
                  <span>
                    <Fish size={13} /> Repêché
                  </span>
                </div>
                {space.rights.can_pick && (
                  <button
                    className="text-button danger-text"
                    disabled={busy === p.id}
                    onClick={() => void unpick(p)}
                  >
                    <X size={14} />
                    Retirer de l’espace
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      ) : (
        <section className="empty">
          <div className="empty-icon">
            <Fish size={32} />
          </div>
          <h2>
            {query || category
              ? "Aucune idée ne correspond."
              : "Aucun projet repêché pour l’instant."}
          </h2>
          <p>
            Parcourez l’océan et repêchez les idées qui méritent d’être
            développées dans cet espace.
          </p>
          <a className="button primary" href="#ocean">
            Explorer l’océan
          </a>
        </section>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Droits
// ---------------------------------------------------------------------------
function RightsEditor({
  role,
  rights,
  onChange,
  disabled,
  idPrefix,
}: {
  role: InviteRole;
  rights: SpaceRights;
  onChange: (role: InviteRole, rights: SpaceRights) => void;
  disabled?: boolean;
  idPrefix: string;
}) {
  const custom = !matchesRole(role, rights);
  return (
    <div className="rights-editor">
      <label className="role-select">
        <span className="sr-only">Rôle</span>
        <div className="select-wrap">
          <select
            value={role}
            disabled={disabled}
            onChange={(e) => {
              const next = e.target.value as InviteRole;
              onChange(next, roleRights[next]);
            }}
          >
            {inviteRoles.map((r) => (
              <option key={r} value={r}>
                {roleLabels[r]}
              </option>
            ))}
          </select>
          <ChevronDown size={16} />
        </div>
      </label>
      <details className="rights-details">
        <summary>
          {custom ? "Droits personnalisés" : roleHints[role]}
          <ChevronDown size={14} />
        </summary>
        <fieldset disabled={disabled}>
          <legend className="sr-only">Droits détaillés</legend>
          {spaceRights.map((r) => (
            <label key={r} className="check-row" htmlFor={`${idPrefix}-${r}`}>
              <input
                id={`${idPrefix}-${r}`}
                type="checkbox"
                checked={rights[r]}
                onChange={(e) =>
                  onChange(role, { ...rights, [r]: e.target.checked })
                }
              />
              {rightLabels[r]}
            </label>
          ))}
        </fieldset>
      </details>
    </div>
  );
}

function RightsSummary({ rights }: { rights: SpaceRights }) {
  const list = spaceRights.filter((r) => rights[r]);
  return (
    <span className="rights-summary">
      {list.length
        ? list.map((r) => rightLabels[r]).join(" · ")
        : "Lecture seule"}
    </span>
  );
}

function MemberRow({
  member,
  space,
  api,
  isMe,
  demo,
  onChanged,
  notify,
}: {
  member: SpaceMember;
  space: Space;
  api: SpacesApi;
  isMe: boolean;
  demo?: boolean;
  onChanged: () => Promise<void>;
  notify: Notify;
}) {
  const editable = space.rights.can_manage && member.role !== "owner" && !isMe;
  const [role, setRole] = useState<InviteRole>(
    member.role === "owner" ? "admin" : member.role,
  );
  const [rights, setRights] = useState<SpaceRights>(pickRights(member));
  const [busy, setBusy] = useState(false);
  const dirty =
    member.role !== "owner" &&
    (role !== member.role || spaceRights.some((r) => rights[r] !== member[r]));
  async function save() {
    setBusy(true);
    try {
      await api.updateMember(space.id, member.user_id, role, rights);
      await onChanged();
      notify(`Droits de ${member.email} mis à jour.`);
    } catch (e) {
      notify(errorMessage(e), true);
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    setBusy(true);
    try {
      await api.removeMember(space.id, member.user_id);
      await onChanged();
      notify(`${member.email} ne fait plus partie de l’espace.`);
    } catch (e) {
      notify(errorMessage(e), true);
      setBusy(false);
    }
  }
  return (
    <li className="member-row">
      <span className="avatar">{member.email.slice(0, 1).toUpperCase()}</span>
      <div className="member-copy">
        <strong>
          {member.email}
          {isMe && !demo && <span className="muted"> (vous)</span>}
        </strong>
        {!editable && (
          <span>
            {roleLabels[member.role]}
            {member.role !== "owner" &&
              !matchesRole(member.role, pickRights(member)) &&
              " (personnalisé)"}{" "}
            — <RightsSummary rights={pickRights(member)} />
          </span>
        )}
      </div>
      {editable && (
        <div className="member-controls">
          <RightsEditor
            role={role}
            rights={rights}
            disabled={busy}
            idPrefix={`m-${member.user_id}`}
            onChange={(nextRole, nextRights) => {
              setRole(nextRole);
              setRights(nextRights);
            }}
          />
          <div className="row-actions">
            {dirty && (
              <button
                className="button primary small"
                disabled={busy}
                onClick={() => void save()}
              >
                <Check size={14} />
                Enregistrer
              </button>
            )}
            <button
              className="icon-button"
              aria-label={`Retirer ${member.email}`}
              title="Retirer de l’espace"
              disabled={busy}
              onClick={() => void remove()}
            >
              <Trash2 size={16} />
            </button>
          </div>
        </div>
      )}
    </li>
  );
}

// ---------------------------------------------------------------------------
// Réglages et membres
// ---------------------------------------------------------------------------
export function SpaceSettings({
  space,
  api,
  projects,
  myId,
  demo,
  onChanged,
  onGone,
  notify,
}: {
  space: Space;
  api: SpacesApi;
  projects: Project[];
  myId: string;
  demo: boolean;
  onChanged: () => Promise<void>;
  onGone: (message: string, warning?: boolean) => Promise<void>;
  notify: Notify;
}) {
  const manage = space.rights.can_manage;
  const isOwner = space.role === "owner";
  const [name, setName] = useState(space.name),
    [members, setMembers] = useState<SpaceMember[] | null>(null),
    [invitations, setInvitations] = useState<SpaceInvitation[]>([]),
    [email, setEmail] = useState(""),
    [role, setRole] = useState<InviteRole>("contributor"),
    [rights, setRights] = useState<SpaceRights>(roleRights.contributor),
    [busy, setBusy] = useState(""),
    [error, setError] = useState(""),
    [confirm, setConfirm] = useState<"" | "delete" | "leave">("");
  const load = useCallback(async () => {
    try {
      const [m, i] = await Promise.all([
        api.members(space.id),
        manage ? api.invitations(space.id) : Promise.resolve([]),
      ]);
      setMembers(m);
      setInvitations(i);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [api, space.id, manage]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => setName(space.name), [space.name]);

  async function run(key: string, action: () => Promise<void>) {
    setBusy(key);
    try {
      await action();
    } catch (e) {
      notify(errorMessage(e), true);
    } finally {
      setBusy("");
    }
  }
  const inviteLink = (id: string) =>
    `${window.location.origin}${window.location.pathname}#invitation/${id}`;
  async function copy(id: string) {
    try {
      await navigator.clipboard.writeText(inviteLink(id));
      notify("Lien d’invitation copié. Envoyez-le à la personne invitée.");
    } catch {
      notify(`Copiez ce lien : ${inviteLink(id)}`);
    }
  }
  async function invite(e: FormEvent) {
    e.preventDefault();
    await run("invite", async () => {
      const inv = await api.invite(space.id, email, role, rights);
      setEmail("");
      setRole("contributor");
      setRights(roleRights.contributor);
      await load();
      await sendEmail(inv.id, inv.email, true);
    });
  }
  async function sendEmail(id: string, to: string, fallback = false) {
    try {
      if (await api.sendInvitationEmail(id)) {
        notify(`Invitation envoyée par e-mail à ${to}.`);
        return;
      }
      await copy(id);
    } catch (e) {
      if (!fallback) throw e;
      notify(
        `${errorMessage(e)} L’invitation est enregistrée : copiez son lien pour l’envoyer vous-même.`,
        true,
      );
    }
  }
  const spaceProjects = projects.filter((p) => p.space_id === space.id);
  return (
    <div className="settings-layout">
      <section className="panel settings-identity">
        <h2>Identité de l’espace</h2>
        <div className="identity-row">
          <SpaceLogo space={space} api={api} size="lg" />
          {manage ? (
            <label className="button secondary file-button">
              <ImagePlus size={16} />
              {space.logo_path ? "Changer le logo" : "Ajouter un logo"}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                disabled={!!busy}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  void run("logo", async () => {
                    validateFile(file, "image");
                    await api.setLogo(space, file);
                    await onChanged();
                    notify("Logo de l’espace mis à jour.");
                  });
                }}
              />
            </label>
          ) : (
            <p className="muted">
              Seuls les gestionnaires de l’espace peuvent changer son nom et son
              logo.
            </p>
          )}
        </div>
        {manage && (
          <form
            className="rename-form"
            onSubmit={(e) => {
              e.preventDefault();
              void run("rename", async () => {
                await api.rename(space, name);
                await onChanged();
                notify("Nom de l’espace mis à jour.");
              });
            }}
          >
            <label>
              Nom de l’espace
              <input
                value={name}
                maxLength={80}
                required
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <button
              className="button primary"
              disabled={!!busy || name.trim() === space.name}
            >
              Renommer
            </button>
          </form>
        )}
        <small className="muted">PNG, JPG ou WebP · 5 Mo maximum.</small>
      </section>

      <section className="panel settings-members">
        <div className="section-heading">
          <h2>Membres</h2>
          <span className="count-badge">{members?.length ?? "…"}</span>
        </div>
        {error && (
          <p className="error-box" role="alert">
            {error}
          </p>
        )}
        {members ? (
          <ul className="member-list">
            {members.map((m) => (
              <MemberRow
                key={`${m.user_id}-${m.role}-${spaceRights.map((r) => +m[r]).join("")}`}
                member={m}
                space={space}
                api={api}
                isMe={m.user_id === myId || (demo && m.user_id === "demo")}
                demo={demo}
                onChanged={load}
                notify={notify}
              />
            ))}
          </ul>
        ) : (
          <p className="muted">Chargement des membres…</p>
        )}
      </section>

      {manage && (
        <section className="panel settings-invite">
          <h2>Inviter un collaborateur</h2>
          <p className="muted">
            {demo
              ? "En démo, aucun e-mail n’est envoyé : un lien est copié pour que vous puissiez le transmettre."
              : "La personne reçoit un e-mail avec un lien pour rejoindre l’espace. Si elle n’a pas encore de compte, elle choisit son mot de passe en arrivant."}
          </p>
          <form onSubmit={invite}>
            <label>
              Adresse e-mail
              <input
                type="email"
                required
                maxLength={320}
                value={email}
                placeholder="prenom@exemple.com"
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            <span className="form-label">Rôle et droits</span>
            <RightsEditor
              role={role}
              rights={rights}
              idPrefix="invite"
              disabled={busy === "invite"}
              onChange={(r, next) => {
                setRole(r);
                setRights(next);
              }}
            />
            <button className="button primary" disabled={!!busy}>
              <Mail size={16} />
              {busy === "invite" ? "Invitation…" : "Inviter"}
            </button>
          </form>
          {invitations.length > 0 && (
            <>
              <h3>Invitations en attente</h3>
              <ul className="invitation-list">
                {invitations.map((inv) => (
                  <li key={inv.id}>
                    <div>
                      <strong>{inv.email}</strong>
                      <span>
                        {roleLabels[inv.role]}
                        {!matchesRole(inv.role, pickRights(inv)) &&
                          " (personnalisé)"}{" "}
                        · expire le{" "}
                        {new Date(inv.expires_at).toLocaleDateString("fr-FR")}
                      </span>
                    </div>
                    <div className="row-actions">
                      {!demo && (
                        <button
                          className="icon-button"
                          title="Renvoyer l’e-mail d’invitation"
                          aria-label={`Renvoyer l’e-mail à ${inv.email}`}
                          disabled={!!busy}
                          onClick={() =>
                            void run(`mail-${inv.id}`, () =>
                              sendEmail(inv.id, inv.email),
                            )
                          }
                        >
                          <Mail size={16} />
                        </button>
                      )}
                      <button
                        className="icon-button"
                        title="Copier le lien d’invitation"
                        aria-label={`Copier le lien pour ${inv.email}`}
                        onClick={() => void copy(inv.id)}
                      >
                        <Copy size={16} />
                      </button>
                      <button
                        className="icon-button"
                        title="Annuler l’invitation"
                        aria-label={`Annuler l’invitation de ${inv.email}`}
                        disabled={!!busy}
                        onClick={() =>
                          void run(inv.id, async () => {
                            await api.revokeInvitation(inv.id);
                            await load();
                            notify("Invitation annulée.");
                          })
                        }
                      >
                        <X size={16} />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}

      <section className="panel settings-danger">
        <h2>{isOwner ? "Supprimer l’espace" : "Quitter l’espace"}</h2>
        <p className="muted">
          {isOwner
            ? `L’espace, ses projets (${plural(spaceProjects.length, "projet")}) et leurs ressources seront supprimés pour tous les membres. Cette action est définitive.`
            : "Vous n’aurez plus accès à cet espace ni à ses projets. Les projets que vous y avez ajoutés restent dans l’espace."}
        </p>
        <button
          className="button destructive"
          onClick={() => setConfirm(isOwner ? "delete" : "leave")}
        >
          {isOwner ? <Trash2 size={16} /> : <LogOut size={16} />}
          {isOwner ? "Supprimer l’espace" : "Quitter l’espace"}
        </button>
      </section>
      {confirm && (
        <Modal
          title={
            confirm === "delete"
              ? `Supprimer « ${space.name} » ?`
              : `Quitter « ${space.name} » ?`
          }
          onClose={() => !busy && setConfirm("")}
        >
          <p>
            {confirm === "delete"
              ? `${plural(spaceProjects.length, "projet")} et leurs fichiers seront supprimés définitivement, pour tous les membres.`
              : "Il faudra une nouvelle invitation pour revenir."}
          </p>
          <div className="dialog-actions">
            <button
              className="button secondary"
              disabled={!!busy}
              onClick={() => setConfirm("")}
            >
              Annuler
            </button>
            <button
              className="button destructive"
              disabled={!!busy}
              onClick={() =>
                void run("danger", async () => {
                  if (confirm === "delete") {
                    const warning = await api.remove(space, projects);
                    setConfirm("");
                    await onGone(warning || "Espace supprimé.", !!warning);
                  } else {
                    await api.leave(space);
                    setConfirm("");
                    await onGone("Vous avez quitté l’espace.");
                  }
                })
              }
            >
              {busy === "danger"
                ? "Un instant…"
                : confirm === "delete"
                  ? "Supprimer définitivement"
                  : "Quitter l’espace"}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Repêcher un projet de l’océan dans un ou plusieurs espaces
// ---------------------------------------------------------------------------
export function PickToSpaces({
  projectId,
  projectName,
  spaces,
  api,
  signedIn,
}: {
  projectId: string;
  projectName: string;
  spaces: Space[];
  api: SpacesApi | null;
  signedIn: boolean;
}) {
  const [open, setOpen] = useState(false),
    [picked, setPicked] = useState<string[] | null>(null),
    [busy, setBusy] = useState(""),
    [message, setMessage] = useState("");
  const allowed = spaces.filter((s) => s.rights.can_pick);
  useEffect(() => {
    if (!open || !api) return;
    let active = true;
    setPicked(null);
    api
      .pickedIn(projectId)
      .then((ids) => active && setPicked(ids))
      .catch((e) => active && setMessage(errorMessage(e)));
    return () => {
      active = false;
    };
  }, [open, api, projectId]);
  if (!signedIn || !api)
    return (
      <div className="pick-action">
        <a className="pick-button" href="#projects">
          <Fish size={16} />
          Se connecter pour repêcher
        </a>
      </div>
    );
  async function toggle(space: Space) {
    if (!picked || !api) return;
    const value = !picked.includes(space.id);
    setBusy(space.id);
    setMessage("");
    try {
      await api.setPick(space.id, projectId, value);
      setPicked(
        value ? [...picked, space.id] : picked.filter((id) => id !== space.id),
      );
      setMessage(
        value
          ? `Repêché dans « ${space.name} ».`
          : `Retiré de « ${space.name} ».`,
      );
    } catch (e) {
      setMessage(errorMessage(e));
    } finally {
      setBusy("");
    }
  }
  const count = picked?.filter((id) => allowed.some((s) => s.id === id)).length;
  return (
    <div className="pick-action">
      <button
        className={`pick-button ${count ? "is-picked" : ""}`}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Fish size={16} fill={count ? "currentColor" : "none"} />
        Repêcher dans un espace
        <ChevronDown size={14} />
      </button>
      {open && (
        <div
          className="pick-menu"
          role="group"
          aria-label={`Repêcher ${projectName}`}
        >
          {allowed.length === 0 ? (
            <p>
              Aucun de vos espaces ne vous permet de repêcher.{" "}
              <a href="#spaces">Créer un espace</a>
            </p>
          ) : !picked ? (
            <p className="muted">Chargement…</p>
          ) : (
            <ul>
              {allowed.map((space) => (
                <li key={space.id}>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={picked.includes(space.id)}
                      disabled={!!busy}
                      onChange={() => void toggle(space)}
                    />
                    <SpaceLogo space={space} api={api} size="sm" />
                    {space.name}
                  </label>
                </li>
              ))}
            </ul>
          )}
          {message && (
            <p className="pick-message" role="status">
              {message}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
