import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import type { User } from "@supabase/supabase-js";
import {
  ArrowLeft,
  ArrowRightLeft,
  Bookmark,
  Check,
  ChevronDown,
  Download,
  ExternalLink,
  FileText,
  FolderOpen,
  Globe,
  ImagePlus,
  LayoutGrid,
  Link2,
  LoaderCircle,
  LogOut,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  Users,
  X,
} from "lucide-react";
import { Auth, BrandMark, Waves } from "./Auth";
import { Ocean } from "./Ocean";
import { VisibilityPanel } from "./VisibilityPanel";
import {
  supabase,
  isConfigured,
  authLinkType,
  linkedInvitation,
  leaveAuthLink,
} from "./supabase";
import { createCloudRepository, demoRepository } from "./repository";
import type { Repository } from "./repository";
import { createCloudSpaces, demoSpaces } from "./spaces-api";
import type { SpacesApi } from "./spaces-api";
import {
  SpaceHeader,
  SpaceLogo,
  SpacePicked,
  SpaceSettings,
  SpacesPage,
} from "./Spaces";
import { RichEditor, RichView } from "./RichText";
import { docImagePaths, mapImages, storableDoc } from "./rich-text";
import { Modal, errorMessage, useAsset } from "./ui";
import {
  categories,
  palettes,
  filterProjects,
  normalizeLink,
  normalizeProject,
  readableSize,
  validateFile,
} from "./domain";
import type {
  Category,
  Palette,
  Project,
  ProjectInput,
  Resource,
  RichDoc,
  Space,
} from "./domain";
const go = (path: string) => {
  window.location.hash = path;
  window.scrollTo({ top: 0, behavior: "instant" });
};
function useRoute() {
  const [route, setRoute] = useState(
    window.location.hash.slice(1) || "projects",
  );
  useEffect(() => {
    const change = () => setRoute(window.location.hash.slice(1) || "projects");
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  return route;
}
export interface ProjectRights {
  author: boolean;
  edit: boolean;
  remove: boolean;
  retain: boolean;
  publish: boolean;
}
const allRights: ProjectRights = {
  author: true,
  edit: true,
  remove: true,
  retain: true,
  publish: true,
};
export function App() {
  const route = useRoute();
  const [user, setUser] = useState<User | null>(null),
    [authReady, setAuthReady] = useState(!isConfigured),
    [demo, setDemo] = useState(!isConfigured),
    // Un nouvel invité arrive connecté mais sans mot de passe : il en choisit un.
    [recovery, setRecovery] = useState(authLinkType === "invite"),
    [spaces, setSpaces] = useState<Space[]>([]),
    [spacesReady, setSpacesReady] = useState(false);
  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    void supabase.auth.getSession().then(({ data, error }) => {
      if (alive) {
        setUser(error ? null : (data.session?.user ?? null));
        setAuthReady(true);
      }
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      setUser(session?.user ?? null);
      setAuthReady(true);
      if (event === "PASSWORD_RECOVERY") setRecovery(true);
    });
    return () => {
      alive = false;
      subscription.unsubscribe();
    };
  }, []);
  const spacesApi = useMemo<SpacesApi | null>(
    () => (demo ? demoSpaces : user ? createCloudSpaces(user.id) : null),
    [demo, user?.id],
  );
  const reloadSpaces = useCallback(async () => {
    if (!spacesApi) {
      setSpaces([]);
      setSpacesReady(true);
      return;
    }
    try {
      setSpaces(await spacesApi.list());
    } finally {
      setSpacesReady(true);
    }
  }, [spacesApi]);
  useEffect(() => {
    setSpacesReady(false);
    void reloadSpaces().catch(() => {});
  }, [reloadSpaces]);
  useEffect(() => {
    // Arrivée depuis un e-mail d’invitation d’un compte existant.
    if (user && !recovery && linkedInvitation) leaveAuthLink();
  }, [user, recovery]);
  useEffect(() => {
    // L’ancienne sélection commune est remplacée par les espaces privés.
    if (route === "picked") window.location.replace("#spaces");
  }, [route]);
  if (!authReady)
    return (
      <div className="page-loading">
        <LoaderCircle className="spin" />
        Ouverture de votre espace…
      </div>
    );
  if (!recovery && (route === "ocean" || route.startsWith("ocean/")))
    return (
      <Ocean
        key={route}
        demo={demo}
        signedIn={!!user}
        id={route.startsWith("ocean/") ? route.slice(6) : undefined}
        spaces={spaces}
        spacesApi={spacesApi}
      />
    );
  if (isConfigured && ((!user && !demo) || recovery))
    return (
      <Auth
        recovery={recovery}
        invited={authLinkType === "invite"}
        onDemo={() => {
          setDemo(true);
          go("projects");
        }}
      />
    );
  return (
    <Workspace
      key={demo ? "demo" : user?.id}
      user={user}
      demo={demo}
      spaces={spaces}
      spacesReady={spacesReady}
      spacesApi={spacesApi!}
      reloadSpaces={reloadSpaces}
      onLeaveDemo={() => {
        setDemo(false);
        go("projects");
      }}
    />
  );
}
function Workspace({
  user,
  demo,
  spaces,
  spacesReady,
  spacesApi,
  reloadSpaces,
  onLeaveDemo,
}: {
  user: User | null;
  demo: boolean;
  spaces: Space[];
  spacesReady: boolean;
  spacesApi: SpacesApi;
  reloadSpaces: () => Promise<void>;
  onLeaveDemo: () => void;
}) {
  const repository = useMemo(
    () => (demo ? demoRepository : createCloudRepository(user!.id)),
    [demo, user?.id],
  );
  const myId = demo ? "demo" : user!.id;
  const route = useRoute();
  const [projects, setProjects] = useState<Project[]>([]),
    [loading, setLoading] = useState(true),
    [loadError, setLoadError] = useState("");
  const [query, setQuery] = useState(""),
    [category, setCategory] = useState("Toutes"),
    [sort, setSort] = useState("newest"),
    [busy, setBusy] = useState(false),
    [toast, setToast] = useState<{ text: string; error: boolean } | null>(null),
    [invitationCount, setInvitationCount] = useState(0);
  const [deleteTarget, setDeleteTarget] = useState<Project | null>(null),
    [resourceProject, setResourceProject] = useState<Project | null>(null);
  const requestVersion = useRef(0);
  const notify = useCallback(
    (text: string, error = false) => setToast({ text, error }),
    [],
  );
  const reload = useCallback(async () => {
    const version = ++requestVersion.current;
    try {
      const result = await repository.list();
      if (version === requestVersion.current) {
        setProjects(result);
        setLoadError("");
      }
    } catch (e) {
      if (version === requestVersion.current) setLoadError(errorMessage(e));
      throw e;
    } finally {
      if (version === requestVersion.current) setLoading(false);
    }
  }, [repository]);
  useEffect(() => {
    void reload().catch(() => {});
    return () => {
      requestVersion.current++;
    };
  }, [reload]);
  useEffect(() => {
    let active = true;
    spacesApi
      .received()
      .then((list) => active && setInvitationCount(list.length))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [spacesApi, route]);
  useEffect(() => {
    if (!toast || toast.error) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  const parts = route.split("/");
  const spaceRoute =
    parts[0] === "space" ? { id: parts[1] ?? "", tab: parts[2] ?? "" } : null;
  const currentId =
    route.startsWith("project/") || route.startsWith("edit/") ? parts[1] : null;
  const current = projects.find((p) => p.id === currentId);
  const scopeId = spaceRoute?.id ?? current?.space_id ?? null;
  const space = scopeId ? spaces.find((s) => s.id === scopeId) : undefined;
  const isNew = route === "new" || spaceRoute?.tab === "new";
  const isForm = isNew || route.startsWith("edit/");
  const retained = route === "retained" || spaceRoute?.tab === "retained";
  const scoped = useMemo(
    () =>
      projects.filter(
        (p) => (p.space_id ?? null) === (spaceRoute ? spaceRoute.id : null),
      ),
    [projects, spaceRoute?.id],
  );
  const filtered = useMemo(
    () => filterProjects(scoped, query, category, retained, sort),
    [scoped, query, category, retained, sort],
  );
  const personal = projects.filter((p) => !p.space_id);
  const count = scoped.filter((p) => p.retained).length;
  const personalRetained = personal.filter((p) => p.retained).length;
  const rightsFor = (p: Project): ProjectRights => {
    if (!p.space_id) return allRights;
    const r = spaces.find((s) => s.id === p.space_id)?.rights;
    const author = p.owner_id === myId;
    return {
      author,
      edit: !!r?.can_edit || author,
      remove: !!r?.can_edit || author,
      retain: !!r?.can_retain,
      publish: !!r?.can_publish,
    };
  };
  const canAddHere = space ? space.rights.can_add : !scopeId;
  const addPath = space ? `space/${space.id}/new` : "new";

  async function toggle(project: Project) {
    if (busy) return;
    setBusy(true);
    try {
      await repository.retain(project.id, !project.retained);
      await reload();
      notify(
        project.retained
          ? "Projet retiré de la sélection."
          : project.space_id
            ? "Projet retenu pour l’espace. Tous les membres le voient dans « Retenus »."
            : "Projet retenu. Vous le retrouvez aussi dans votre bibliothèque.",
      );
    } catch (e) {
      notify(errorMessage(e), true);
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      const warning = await repository.deleteProject(deleteTarget);
      const back = deleteTarget.space_id
        ? `space/${deleteTarget.space_id}`
        : "projects";
      setDeleteTarget(null);
      go(back);
      await reload();
      notify(warning || "Projet supprimé.", !!warning);
    } catch (e) {
      notify(errorMessage(e), true);
    } finally {
      setBusy(false);
    }
  }
  const navigate = (path: string) => {
    setQuery("");
    setCategory("Toutes");
    go(path);
  };
  const topbar = isForm
    ? `${space ? space.name : "Votre bibliothèque"} / ${current ? "Modifier le projet" : "Nouveau projet"}`
    : current
      ? `${space ? space.name : "Tous les projets"} / ${current.name}`
      : route === "spaces" || route.startsWith("invitation/")
        ? "Espaces privés"
        : space
          ? `Espace privé / ${space.name}`
          : retained
            ? "Votre sélection"
            : "Votre bibliothèque";
  const listing = !spaceRoute || ["", "retained"].includes(spaceRoute.tab);

  let content: ReactNode;
  if (loading || (scopeId && !spacesReady)) {
    content = (
      <div
        className="skeleton-grid"
        aria-label="Chargement des projets"
        aria-busy="true"
      >
        {Array.from({ length: 6 }, (_, i) => (
          <div className="skeleton" key={i} />
        ))}
      </div>
    );
  } else if (route === "spaces" || route.startsWith("invitation/")) {
    content = (
      <SpacesPage
        spaces={spaces}
        api={spacesApi}
        projects={projects}
        demo={demo}
        highlight={
          route.startsWith("invitation/") ? route.slice(11) : undefined
        }
        notify={notify}
        onChanged={async (openId) => {
          await reloadSpaces();
          await reload();
          if (openId) go(`space/${openId}`);
        }}
      />
    );
  } else if (currentId && !current) {
    content = (
      <Empty
        title="Ce projet n’est plus disponible."
        text="Il a peut-être été supprimé, ou vous n’avez plus accès à son espace."
        action="Revenir aux projets"
        onAction={() => go("projects")}
      />
    );
  } else if (spaceRoute && !space) {
    content = (
      <Empty
        title="Cet espace n’est pas accessible."
        text="Il a été supprimé ou vous n’en faites plus partie. Un membre peut vous inviter à nouveau."
        action="Voir mes espaces"
        onAction={() => go("spaces")}
      />
    );
  } else if (isForm && (current ? !rightsFor(current).edit : !canAddHere)) {
    content = (
      <Empty
        title="Vous n’avez pas le droit de faire cela ici."
        text="Demandez à un gestionnaire de l’espace de vous donner ce droit."
        action="Revenir"
        onAction={() => history.back()}
      />
    );
  } else if (isForm) {
    content = (
      <ProjectForm
        key={current?.id ?? `new-${scopeId}`}
        project={current}
        space={space}
        repository={repository}
        onSaved={async (id, warning) => {
          go(`project/${id}`);
          try {
            await reload();
            notify(warning || "Projet enregistré.", !!warning);
          } catch {
            notify(
              "Projet enregistré. Actualisez la liste pour le retrouver.",
              true,
            );
          }
        }}
        onCancel={() =>
          go(
            current
              ? `project/${current.id}`
              : space
                ? `space/${space.id}`
                : "projects",
          )
        }
      />
    );
  } else if (current) {
    content = (
      <ProjectDetail
        project={current}
        space={space}
        spaces={spaces}
        spacesApi={spacesApi}
        rights={rightsFor(current)}
        repository={repository}
        busy={busy}
        onToggle={() => void toggle(current)}
        onDelete={() => setDeleteTarget(current)}
        onResource={() => setResourceProject(current)}
        onChange={async (message, warning) => {
          await reload();
          notify(message, warning);
        }}
      />
    );
  } else if (space && spaceRoute?.tab === "settings") {
    content = (
      <>
        <SpaceHeader
          space={space}
          api={spacesApi}
          tab="settings"
          counts={{ projects: scoped.length, retained: count }}
        />
        <SpaceSettings
          space={space}
          api={spacesApi}
          projects={projects}
          myId={myId}
          demo={demo}
          notify={notify}
          onChanged={reloadSpaces}
          onGone={async (message, warning) => {
            go("spaces");
            await reloadSpaces();
            await reload();
            notify(message, warning);
          }}
        />
      </>
    );
  } else if (space && spaceRoute?.tab === "picked") {
    content = (
      <>
        <SpaceHeader
          space={space}
          api={spacesApi}
          tab="picked"
          counts={{ projects: scoped.length, retained: count }}
        />
        <SpacePicked
          space={space}
          api={spacesApi}
          demo={demo}
          notify={notify}
        />
      </>
    );
  } else if (listing) {
    content = (
      <>
        {space ? (
          <SpaceHeader
            space={space}
            api={spacesApi}
            tab={retained ? "retained" : ""}
            counts={{ projects: scoped.length, retained: count }}
          />
        ) : (
          <section className="hero">
            <div>
              <h1>
                {retained ? (
                  "Des idées qui prennent le large."
                ) : (
                  <>
                    Un océan d’idées.
                    <br />
                    Et quelques belles prises.
                  </>
                )}
              </h1>
              <p>
                {retained
                  ? "Votre sélection pour la suite. Ces projets restent aussi dans votre bibliothèque."
                  : "Rassemblez vos inspirations. Gardez celles que vous voulez faire grandir."}
              </p>
              {retained && (
                <div className="selection-summary">
                  <Bookmark size={18} />
                  {count} projet{count > 1 ? "s" : ""} retenu
                  {count > 1 ? "s" : ""}
                </div>
              )}
            </div>
            {!retained && (
              <div className="hero-wave">
                <Waves />
              </div>
            )}
          </section>
        )}
        <div className="toolbar">
          <label className="search-box">
            <Search size={20} />
            <span className="sr-only">Rechercher un projet</span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Rechercher un projet, une idée…"
            />
          </label>
          <label className="sort-select">
            <span className="sr-only">Trier les projets</span>
            <select value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="newest">Les plus récents d’abord</option>
              <option value="oldest">Les plus anciens d’abord</option>
              <option value="name">Par ordre alphabétique</option>
            </select>
            <ChevronDown size={16} />
          </label>
        </div>
        <div
          className="filters"
          role="group"
          aria-label="Filtrer par catégorie"
        >
          {[
            "Toutes",
            ...categories.filter((c) => scoped.some((p) => p.category === c)),
          ].map((c) => (
            <button
              key={c}
              className={category === c ? "selected" : ""}
              aria-pressed={category === c}
              onClick={() => setCategory(c)}
            >
              {c === "Toutes"
                ? `Tous les projets  ${retained ? count : scoped.length}`
                : c}
            </button>
          ))}
        </div>
        {filtered.length ? (
          <div className="project-grid">
            {filtered.map((p) => (
              <ProjectCard
                key={p.id}
                project={p}
                repository={repository}
                busy={busy}
                canRetain={rightsFor(p).retain}
                onToggle={() => void toggle(p)}
              />
            ))}
          </div>
        ) : (
          <Empty
            title={
              query || category !== "Toutes"
                ? "Aucune idée ne correspond."
                : retained
                  ? "Votre prochaine belle prise est quelque part."
                  : space
                    ? "Cet espace attend ses premières idées."
                    : "Tout commence par une idée."
            }
            text={
              query || category !== "Toutes"
                ? "Essayez un autre mot ou retirez le filtre de catégorie."
                : retained
                  ? "Retenez un projet pour le retrouver ici."
                  : space
                    ? space.rights.can_add
                      ? "Ajoutez un projet, ou repêchez une idée dans l’océan."
                      : "Les membres de l’espace n’ont pas encore ajouté de projet."
                    : "Ajoutez votre premier projet, même s’il tient encore en quelques lignes."
            }
            action={
              query || category !== "Toutes"
                ? "Effacer les filtres"
                : retained
                  ? "Voir tous les projets"
                  : canAddHere
                    ? "Ajouter un projet"
                    : "Explorer l’océan"
            }
            onAction={() => {
              if (query || category !== "Toutes") {
                setQuery("");
                setCategory("Toutes");
              } else if (retained)
                navigate(space ? `space/${space.id}` : "projects");
              else navigate(canAddHere ? addPath : "ocean");
            }}
          />
        )}
        {retained && !space && filtered.length > 0 && (
          <section className="selection-note">
            <div>
              <h2>Une sélection, pas encore un engagement.</h2>
              <p>
                Prenez le temps de préciser chaque projet : le besoin, les
                premières pistes et les ressources utiles. Vous pouvez changer
                d’avis à tout moment.
              </p>
            </div>
            <button
              className="button secondary"
              onClick={() => navigate("projects")}
            >
              Explorer la bibliothèque
            </button>
          </section>
        )}
        <footer className="collection-footer">
          <span>
            {filtered.length} projet{filtered.length > 1 ? "s" : ""} affiché
            {filtered.length > 1 ? "s" : ""}
          </span>
          <span>
            {count} projet{count > 1 ? "s" : ""} retenu{count > 1 ? "s" : ""}
          </span>
        </footer>
      </>
    );
  } else {
    content = (
      <Empty
        title="Cette page n’existe pas."
        text="Revenez à votre bibliothèque."
        action="Ma bibliothèque"
        onAction={() => go("projects")}
      />
    );
  }

  const personalActive = !scopeId && (route === "projects" || route === "new");
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a
          className="brand"
          href="#projects"
          aria-label="Ideon, tous les projets"
        >
          <BrandMark />
          ideon
        </a>
        <div className="sidebar-content">
          <p className="nav-label">Votre espace</p>
          <nav aria-label="Navigation principale">
            <a href="#ocean">
              <Globe size={18} />
              <span>L’océan</span>
            </a>
            <a
              href="#projects"
              onClick={() => navigate("projects")}
              className={personalActive ? "active" : ""}
              aria-current={personalActive ? "page" : undefined}
            >
              <LayoutGrid size={18} />
              <span>Ma bibliothèque</span>
              <span className="nav-count">{personal.length}</span>
            </a>
            <a
              href="#retained"
              onClick={() => navigate("retained")}
              className={route === "retained" ? "active" : ""}
              aria-current={route === "retained" ? "page" : undefined}
            >
              <Bookmark size={18} />
              <span>Projets retenus</span>
              <span className="nav-count">{personalRetained}</span>
            </a>
          </nav>
          <p className="nav-label spaces-label">Espaces privés</p>
          <nav aria-label="Espaces privés" className="space-nav">
            {spaces.map((s) => (
              <a
                key={s.id}
                href={`#space/${s.id}`}
                onClick={() => navigate(`space/${s.id}`)}
                className={scopeId === s.id ? "active" : ""}
                aria-current={scopeId === s.id ? "page" : undefined}
              >
                <SpaceLogo space={s} api={spacesApi} size="sm" />
                <span className="space-nav-name">{s.name}</span>
                <span className="nav-count">
                  {projects.filter((p) => p.space_id === s.id).length}
                </span>
              </a>
            ))}
            <a
              href="#spaces"
              className={route === "spaces" ? "active" : ""}
              aria-current={route === "spaces" ? "page" : undefined}
            >
              <Users size={18} />
              <span>
                {spaces.length ? "Gérer les espaces" : "Créer un espace"}
              </span>
              {invitationCount > 0 && (
                <span
                  className="nav-count invite-count"
                  aria-label={`${invitationCount} invitation${invitationCount > 1 ? "s" : ""}`}
                >
                  {invitationCount}
                </span>
              )}
            </a>
          </nav>
        </div>
        <div className="sidebar-footer">
          <div className="side-note">
            <strong>De l’idée au projet.</strong>
            <p>
              Gardez vos inspirations, puis choisissez celles qui méritent la
              suite.
            </p>
            <Waves />
          </div>
          <div className="profile">
            <div className="avatar">
              {demo ? "I" : (user?.email?.[0] ?? "I").toUpperCase()}
            </div>
            <div>
              <strong>{demo ? "Espace découverte" : "Mon espace"}</strong>
              <span>{demo ? "Démo sur cet appareil" : user?.email}</span>
            </div>
            {isConfigured && (
              <button
                className="icon-button"
                aria-label={demo ? "Quitter la démo" : "Se déconnecter"}
                onClick={async () => {
                  if (demo) {
                    onLeaveDemo();
                    return;
                  }
                  const result = await supabase!.auth.signOut();
                  if (result.error)
                    notify("Impossible de vous déconnecter. Réessayez.", true);
                }}
              >
                <LogOut size={18} />
              </button>
            )}
          </div>
        </div>
      </aside>
      <main className="main">
        <header className="topbar">
          <span>{topbar}</span>
          {isForm ? (
            <button
              className="button secondary"
              onClick={() =>
                go(
                  current
                    ? `project/${current.id}`
                    : space
                      ? `space/${space.id}`
                      : "projects",
                )
              }
            >
              <ArrowLeft size={16} />
              Retour
            </button>
          ) : (route !== "spaces" && canAddHere) || (current && !space) ? (
            <button className="button primary" onClick={() => go(addPath)}>
              <Plus size={18} />
              {space ? "Ajouter un projet à l’espace" : "Ajouter un projet"}
            </button>
          ) : null}
        </header>
        {demo && (
          <div className="demo-banner">
            <span>
              <strong>Démo locale</strong> — vos essais restent sur cet
              appareil.
            </span>
            {isConfigured && (
              <button onClick={onLeaveDemo}>Me connecter</button>
            )}
          </div>
        )}
        {loadError && (
          <div className="error-box load-error" role="alert">
            <span>{loadError}</span>
            <button
              className="button secondary"
              onClick={() => {
                setLoading(true);
                void reload().catch(() => {});
              }}
            >
              Réessayer
            </button>
          </div>
        )}
        {content}
      </main>
      {toast && (
        <div
          role={toast.error ? "alert" : "status"}
          className={`toast ${toast.error ? "danger" : ""}`}
        >
          <span>{toast.text}</span>
          <button
            className="icon-button"
            aria-label="Fermer le message"
            onClick={() => setToast(null)}
          >
            <X size={18} />
          </button>
        </div>
      )}
      {deleteTarget && (
        <Modal
          title="Supprimer ce projet ?"
          onClose={() => !busy && setDeleteTarget(null)}
        >
          <p>
            « {deleteTarget.name} » et ses ressources seront supprimés
            {deleteTarget.space_id ? " pour tous les membres de l’espace" : ""}.
            Cette action est définitive.
          </p>
          <div className="dialog-actions">
            <button
              className="button secondary"
              disabled={busy}
              onClick={() => setDeleteTarget(null)}
            >
              Annuler
            </button>
            <button
              className="button destructive"
              disabled={busy}
              onClick={() => void remove()}
            >
              {busy ? "Suppression…" : "Supprimer le projet"}
            </button>
          </div>
        </Modal>
      )}
      {resourceProject && (
        <ResourceModal
          project={resourceProject}
          repository={repository}
          onClose={() => setResourceProject(null)}
          onSaved={async () => {
            setResourceProject(null);
            try {
              await reload();
              notify("Ressource ajoutée.");
            } catch {
              notify(
                "Ressource enregistrée. Actualisez la fiche pour la retrouver.",
                true,
              );
            }
          }}
        />
      )}
    </div>
  );
}
function ProjectCard({
  project,
  repository,
  busy,
  canRetain,
  onToggle,
}: {
  project: Project;
  repository: Repository;
  busy: boolean;
  canRetain: boolean;
  onToggle: () => void;
}) {
  return (
    <article className="project-card">
      <a
        className="card-image-link"
        href={`#project/${project.id}`}
        aria-label={`Ouvrir ${project.name}`}
      >
        <ProjectVisual project={project} repository={repository} />
      </a>
      <div className="card-body">
        <div className="card-heading">
          <h2>
            <a href={`#project/${project.id}`}>{project.name}</a>
          </h2>
          {canRetain ? (
            <button
              className={`retain-button ${project.retained ? "is-retained" : ""}`}
              aria-label={`${project.retained ? "Retirer" : "Retenir"} ${project.name}${project.retained ? " de la sélection" : ""}`}
              aria-pressed={project.retained}
              disabled={busy}
              onClick={onToggle}
            >
              <Bookmark
                size={15}
                fill={project.retained ? "currentColor" : "none"}
              />
              <span>{project.retained ? "Retenu" : "Retenir"}</span>
            </button>
          ) : (
            project.retained && (
              <span className="retain-button is-retained static">
                <Bookmark size={15} fill="currentColor" />
                <span>Retenu</span>
              </span>
            )
          )}
        </div>
        <p className="card-description">{project.description}</p>
        <div className="card-meta">
          <span>{project.category}</span>
          <span>{project.is_public ? "Public" : "Privé"}</span>
          <span>
            {project.project_resources.length} ressource
            {project.project_resources.length > 1 ? "s" : ""}
          </span>
        </div>
      </div>
    </article>
  );
}
function ProjectForm({
  project,
  space,
  repository,
  onSaved,
  onCancel,
}: {
  project?: Project;
  space?: Space;
  repository: Repository;
  onSaved: (id: string, warning?: string) => Promise<void>;
  onCancel: () => void;
}) {
  const [name, setName] = useState(project?.name ?? ""),
    [doc, setDoc] = useState<RichDoc | null>(project?.description_doc ?? null),
    [description, setDescription] = useState(project?.description ?? ""),
    [category, setCategory] = useState<Category>(project?.category ?? "Autre"),
    [palette, setPalette] = useState<Palette>(project?.palette ?? "sea"),
    [tagline, setTagline] = useState(project?.tagline ?? "");
  const [image, setImage] = useState<File | null>(null),
    [documents, setDocuments] = useState<File[]>([]),
    [url, setUrl] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const pendingImages = useRef(new Map<string, File>());
  const resolveAsset = useCallback(
    (path: string) => repository.assetUrl(path),
    [repository],
  );
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    let input: ProjectInput;
    try {
      input = normalizeProject({
        name,
        description,
        description_doc: doc ? storableDoc(doc) : null,
        category,
        palette,
        tagline,
      });
      if (url) normalizeLink(url);
      if (image) validateFile(image, "image");
      documents.forEach((f) => validateFile(f, "document"));
    } catch (e) {
      setError(errorMessage(e));
      return;
    }
    setBusy(true);
    try {
      const failures: string[] = [];
      const waiting: string[] = [];
      if (doc)
        mapImages(doc, (attrs) => {
          if (typeof attrs.pending === "string" && !attrs.path)
            waiting.push(attrs.pending);
          return attrs;
        });
      // Un nouveau projet doit exister avant de recevoir ses images.
      let saved =
        project && !waiting.length
          ? await repository.save(input, project.id)
          : (project ?? (await repository.save(input, undefined, space?.id)));
      if (waiting.length && doc) {
        const uploaded = new Map<string, string>();
        for (const id of waiting) {
          const file = pendingImages.current.get(id);
          if (!file) continue;
          try {
            uploaded.set(id, await repository.uploadInlineImage(saved, file));
          } catch {
            failures.push(file.name);
          }
        }
        const finalDoc = storableDoc(
          mapImages(doc, (attrs) =>
            typeof attrs.pending === "string" && uploaded.has(attrs.pending)
              ? { ...attrs, path: uploaded.get(attrs.pending), pending: null }
              : attrs,
          ),
        );
        saved = await repository.save(
          { ...input, description_doc: finalDoc },
          saved.id,
        );
      }
      if (project) {
        const kept = new Set(docImagePaths(saved.description_doc));
        const removed = docImagePaths(project.description_doc).filter(
          (p) => !kept.has(p),
        );
        if (removed.length) await repository.removeFiles(removed);
      }
      if (image)
        try {
          await repository.setLogo(saved, image);
        } catch {
          failures.push("l’image");
        }
      for (const f of documents)
        try {
          await repository.uploadDocument(saved, f);
        } catch {
          failures.push(f.name);
        }
      if (url)
        try {
          await repository.addLink(saved, new URL(url).hostname, url);
        } catch {
          failures.push("le lien");
        }
      await onSaved(
        saved.id,
        failures.length
          ? `Le projet est enregistré. À ajouter à nouveau : ${failures.join(", ")}.`
          : undefined,
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  function acceptImage(file?: File) {
    if (!file) return;
    try {
      validateFile(file, "image");
      setImage(file);
      setError("");
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  const visibility = project?.is_public
    ? "Ce projet est public : vos modifications, les images de la description et les ressources ajoutées seront visibles dans l’océan."
    : space
      ? `Ce projet sera visible par les membres de « ${space.name} » uniquement.`
      : "Ce projet reste privé. Vous pourrez le publier dans l’océan depuis sa fiche, une fois prêt.";
  return (
    <>
      <section className="hero form-hero">
        <div>
          <h1>
            {project
              ? "Votre idée prend forme."
              : "Une nouvelle idée à l’horizon."}
          </h1>
          <p>
            {project
              ? "Précisez votre projet et gardez vos ressources à portée de main."
              : "Une phrase suffit pour commencer. Vous pourrez enrichir votre projet plus tard."}
          </p>
        </div>
      </section>
      <div className="form-layout">
        <form className="project-form panel" onSubmit={submit}>
          <p className="visibility-hint">{visibility}</p>
          <fieldset disabled={busy}>
            <label>
              Nom du projet <span aria-hidden="true">*</span>
              <input
                name="name"
                required
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex. : Noma"
                autoFocus
              />
            </label>
            <div>
              <span className="form-label" id="description-label">
                Description <span aria-hidden="true">*</span>
              </span>
              <RichEditor
                doc={project?.description_doc}
                fallbackText={project?.description ?? ""}
                resolveAsset={resolveAsset}
                disabled={busy}
                onError={setError}
                onPendingImage={(file) => {
                  const id = crypto.randomUUID();
                  pendingImages.current.set(id, file);
                  return id;
                }}
                onChange={(next, text) => {
                  setDoc(next);
                  setDescription(text);
                }}
              />
              <span className="field-hint">
                Titres, couleurs, listes, liens et images : mettez votre idée en
                forme. {description.trim().length.toLocaleString("fr-FR")} / 10
                000 caractères.
              </span>
            </div>
            <div className="form-columns">
              <label>
                Catégorie
                <div className="select-wrap">
                  <select
                    name="category"
                    value={category}
                    onChange={(e) => setCategory(e.target.value as Category)}
                  >
                    {categories.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                  <ChevronDown size={16} />
                </div>
              </label>
              <label>
                Signature <span className="optional">facultatif</span>
                <input
                  maxLength={140}
                  value={tagline}
                  onChange={(e) => setTagline(e.target.value)}
                  placeholder="Quelques mots pour votre idée"
                />
              </label>
            </div>
            <div>
              <span className="form-label">Couleur du projet</span>
              <div
                className="palette-picker"
                role="group"
                aria-label="Couleur du projet"
              >
                {palettes.map((p, i) => (
                  <button
                    type="button"
                    key={p}
                    aria-label={
                      ["Océan", "Feuille", "Lavande", "Ciel", "Sable", "Bleu"][
                        i
                      ]
                    }
                    aria-pressed={palette === p}
                    className={`palette-${p} ${palette === p ? "chosen" : ""}`}
                    onClick={() => setPalette(p)}
                  >
                    {palette === p && <Check size={19} />}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <span className="form-label">
                Image ou logo <span className="optional">facultatif</span>
              </span>
              <label
                className="upload-zone"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (!busy) acceptImage(e.dataTransfer.files[0]);
                }}
              >
                <ImagePlus size={27} />
                <strong>
                  {image
                    ? image.name
                    : project?.logo_path
                      ? "Remplacer l’image"
                      : "Choisir une image"}
                </strong>
                <span>ou glisser un fichier ici</span>
                <small>PNG, JPG ou WebP · 5 Mo maximum</small>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => acceptImage(e.target.files?.[0])}
                />
              </label>
              {image && (
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setImage(null)}
                >
                  Retirer le fichier choisi
                </button>
              )}
            </div>
            <div>
              <span className="form-label">
                Ressources <span className="optional">facultatif</span>
              </span>
              <label className="button secondary file-button">
                <Upload size={16} />
                Joindre des documents
                <input
                  type="file"
                  multiple
                  accept=".pdf,.txt,.docx"
                  onChange={(e) => {
                    const files = Array.from(e.target.files ?? []);
                    try {
                      if (files.length > 5)
                        throw new Error(
                          "Ajoutez au maximum 5 documents à la fois.",
                        );
                      files.forEach((f) => validateFile(f, "document"));
                      setDocuments(files);
                      setError("");
                    } catch (e) {
                      setError(errorMessage(e));
                    }
                    e.target.value = "";
                  }}
                />
              </label>
              {documents.length > 0 && (
                <ul className="selected-files">
                  {documents.map((f, i) => (
                    <li key={`${f.name}-${i}`}>
                      <FileText size={16} />
                      {f.name}
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={`Retirer ${f.name}`}
                        onClick={() =>
                          setDocuments(documents.filter((_, j) => j !== i))
                        }
                      >
                        <X size={16} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <label className="link-field">
                Ajouter un lien
                <input
                  type="url"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://…"
                />
              </label>
              <span className="field-hint">
                Documents PDF, TXT ou DOCX · 10 Mo maximum par fichier.
              </span>
            </div>
            {error && (
              <p className="error-box" role="alert">
                {error}
              </p>
            )}
            <div className="form-actions">
              <button
                type="button"
                className="button secondary"
                onClick={onCancel}
              >
                Annuler
              </button>
              <button className="button primary" disabled={busy}>
                {busy ? (
                  <>
                    <LoaderCircle size={17} className="spin" />
                    Enregistrement…
                  </>
                ) : project ? (
                  "Enregistrer les modifications"
                ) : (
                  "Ajouter le projet"
                )}
              </button>
            </div>
          </fieldset>
        </form>
        <aside className="form-advice">
          <h2>
            Laissez de la place
            <br />
            aux idées imparfaites.
          </h2>
          <p>
            Pas besoin d’un dossier complet. Ideon est aussi là pour conserver
            les idées encore en cours de route.
          </p>
          <hr />
          <p>
            Un nom pour la retrouver.
            <br />
            Une description pour s’en souvenir.
            <br />
            Des ressources pour aller plus loin.
          </p>
          <small>Les champs marqués * sont obligatoires.</small>
          <Waves />
        </aside>
      </div>
    </>
  );
}
function MovePanel({
  project,
  spaces,
  repository,
  onChange,
}: {
  project: Project;
  spaces: Space[];
  repository: Repository;
  onChange: (message: string, warning?: boolean) => Promise<void>;
}) {
  const targets = spaces.filter(
    (s) => s.rights.can_add && s.id !== project.space_id,
  );
  const [target, setTarget] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const options = [
    ...(project.space_id ? [{ id: "personal", name: "Ma bibliothèque" }] : []),
    ...targets.map((s) => ({ id: s.id, name: s.name })),
  ];
  if (!options.length) return null;
  async function move() {
    if (!target) return;
    setBusy(true);
    setError("");
    try {
      const dest = target === "personal" ? null : target;
      await repository.move(project, dest);
      const name = options.find((o) => o.id === target)?.name;
      setTarget("");
      await onChange(`Projet déplacé vers « ${name} ».`);
      go(`project/${project.id}`);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel move-panel">
      <h2>
        <ArrowRightLeft size={18} />
        Emplacement
      </h2>
      <p className="muted">
        {target === "personal"
          ? "Le projet redeviendra visible par vous seul."
          : target
            ? "Tous les membres de cet espace verront ce projet. Sa sélection « Retenu » sera remise à zéro."
            : "Vous êtes l’auteur : vous pouvez déplacer ce projet."}
      </p>
      <div className="move-row">
        <div className="select-wrap">
          <select
            value={target}
            aria-label="Nouvel emplacement"
            onChange={(e) => setTarget(e.target.value)}
          >
            <option value="">Choisir…</option>
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
          <ChevronDown size={16} />
        </div>
        <button
          className="button secondary"
          disabled={!target || busy}
          onClick={() => void move()}
        >
          {busy ? "Déplacement…" : "Déplacer"}
        </button>
      </div>
      {error && (
        <p className="error-box" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
function ProjectDetail({
  project,
  space,
  spaces,
  spacesApi,
  rights,
  repository,
  busy,
  onToggle,
  onDelete,
  onResource,
  onChange,
}: {
  project: Project;
  space?: Space;
  spaces: Space[];
  spacesApi: SpacesApi;
  rights: ProjectRights;
  repository: Repository;
  busy: boolean;
  onToggle: () => void;
  onDelete: () => void;
  onResource: () => void;
  onChange: (message: string, warning?: boolean) => Promise<void>;
}) {
  const [removing, setRemoving] = useState<Resource | null>(null),
    [working, setWorking] = useState(false),
    [error, setError] = useState("");
  const resolveAsset = useCallback(
    (path: string) => repository.assetUrl(path),
    [repository],
  );
  async function removeResource() {
    if (!removing) return;
    setWorking(true);
    try {
      const warning = await repository.removeResource(removing);
      setRemoving(null);
      await onChange(warning || "Ressource supprimée.", !!warning);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setWorking(false);
    }
  }
  return (
    <>
      <section className="detail-hero">
        <ProjectVisual project={project} repository={repository} large />
        <div>
          {space && (
            <a className="space-badge" href={`#space/${space.id}`}>
              <SpaceLogo space={space} api={spacesApi} size="sm" />
              {space.name}
            </a>
          )}
          <h1>{project.name}</h1>
          <p className="detail-tagline">
            {project.tagline || "Une idée à faire grandir."}
          </p>
          <p className="small muted">
            {project.category} <span className="separator">/</span> Ajouté le{" "}
            {new Date(project.created_at).toLocaleDateString("fr-FR", {
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
          </p>
          {project.retained && (
            <span className="status-badge">
              <Bookmark size={14} fill="currentColor" />
              {space ? "Retenu par l’espace" : "Projet retenu"}
            </span>
          )}
        </div>
        {rights.edit && (
          <button
            className="button secondary edit-project"
            onClick={() => go(`edit/${project.id}`)}
          >
            <Pencil size={16} />
            Modifier
          </button>
        )}
      </section>
      <div className="detail-layout">
        <section className="panel project-description">
          <h2>L’idée</h2>
          <RichView
            doc={project.description_doc}
            fallbackText={project.description}
            resolveAsset={resolveAsset}
          />
          <div className="description-footer">
            <span className="small muted">
              Modifié le{" "}
              {new Date(project.updated_at).toLocaleDateString("fr-FR")}
            </span>
            {rights.remove && (
              <button className="text-button danger-text" onClick={onDelete}>
                <Trash2 size={15} />
                Supprimer ce projet
              </button>
            )}
          </div>
        </section>
        <aside className="detail-aside">
          <VisibilityPanel
            project={project}
            repository={repository}
            canPublish={rights.publish}
            spaceName={space?.name}
            onChange={onChange}
          />
          <section
            className={`selection-panel ${project.retained ? "selected" : ""}`}
          >
            <Bookmark
              size={23}
              fill={project.retained ? "currentColor" : "none"}
            />
            <h2>
              {project.retained
                ? "Cette idée est retenue"
                : "Une idée pour la suite ?"}
            </h2>
            <p>
              {space
                ? project.retained
                  ? "Elle fait partie de la sélection de l’espace, visible par tous ses membres."
                  : "Retenez ce projet pour l’ajouter à la sélection de l’espace."
                : project.retained
                  ? "Elle reste dans votre bibliothèque et fait aussi partie de votre sélection."
                  : "Retenez ce projet pour le retrouver parmi les idées que vous voulez développer."}
            </p>
            {rights.retain ? (
              <button
                className={`button ${project.retained ? "secondary" : "primary"}`}
                disabled={busy}
                onClick={onToggle}
              >
                {project.retained
                  ? "Retirer de la sélection"
                  : "Retenir ce projet"}
              </button>
            ) : (
              <small className="muted">
                Votre rôle ne permet pas de modifier la sélection.
              </small>
            )}
          </section>
          {rights.author && (
            <MovePanel
              project={project}
              spaces={spaces}
              repository={repository}
              onChange={onChange}
            />
          )}
          <section className="panel resources-panel">
            <div className="section-heading">
              <h2>Ressources</h2>
              <span className="count-badge">
                {project.project_resources.length}
              </span>
            </div>
            {project.project_resources.length ? (
              <ul className="resources-list">
                {project.project_resources.map((r) => (
                  <ResourceItem
                    key={r.id}
                    resource={r}
                    repository={repository}
                    onDelete={
                      rights.edit
                        ? () => {
                            setError("");
                            setRemoving(r);
                          }
                        : undefined
                    }
                  />
                ))}
              </ul>
            ) : (
              <div className="resources-empty">
                <FileText size={26} />
                <p>
                  Gardez ici les documents et les liens qui nourrissent cette
                  idée.
                </p>
              </div>
            )}
            {rights.edit && (
              <button className="button secondary full" onClick={onResource}>
                <Plus size={16} />
                Ajouter une ressource
              </button>
            )}
          </section>
        </aside>
      </div>
      {removing && (
        <Modal
          title="Supprimer cette ressource ?"
          onClose={() => !working && setRemoving(null)}
        >
          <p>« {removing.title} » sera retiré du projet.</p>
          {error && (
            <p className="error-box" role="alert">
              {error}
            </p>
          )}
          <div className="dialog-actions">
            <button
              className="button secondary"
              disabled={working}
              onClick={() => setRemoving(null)}
            >
              Annuler
            </button>
            <button
              className="button destructive"
              disabled={working}
              onClick={() => void removeResource()}
            >
              {working ? "Suppression…" : "Supprimer"}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
function ProjectVisual({
  project,
  repository,
  large = false,
}: {
  project: Project;
  repository: Repository;
  large?: boolean;
}) {
  const { url } = useAsset(project.logo_path, repository.assetUrl);
  return (
    <div
      className={`project-visual palette-${project.palette} ${large ? "large" : ""}`}
    >
      {url ? (
        <img src={url} alt={`Logo de ${project.name}`} />
      ) : (
        <>
          <span className="wordmark">
            {project.name === "Noma"
              ? "nóma"
              : project.name.toLocaleLowerCase("fr")}
          </span>
          {project.tagline && (
            <span className="tagline">{project.tagline}</span>
          )}
        </>
      )}
    </div>
  );
}
function Empty({
  title,
  text,
  action,
  onAction,
}: {
  title: string;
  text: string;
  action: string;
  onAction: () => void;
}) {
  return (
    <section className="empty">
      <div className="empty-icon">
        <FolderOpen size={32} />
      </div>
      <h2>{title}</h2>
      <p>{text}</p>
      <button className="button primary" onClick={onAction}>
        {action}
      </button>
    </section>
  );
}
function ResourceItem({
  resource,
  repository,
  onDelete,
}: {
  resource: Resource;
  repository: Repository;
  onDelete?: () => void;
}) {
  const { url, failed } = useAsset(resource.storage_path, repository.assetUrl);
  let href = resource.kind === "link" ? (resource.url ?? "") : url;
  try {
    if (resource.kind === "link") href = normalizeLink(href);
  } catch {
    href = "";
  }
  return (
    <li>
      <div className="resource-icon">
        {resource.kind === "link" ? (
          <Link2 size={19} />
        ) : (
          <FileText size={19} />
        )}
      </div>
      <div className="resource-copy">
        <a
          href={href || undefined}
          aria-disabled={!href}
          target="_blank"
          rel="noopener noreferrer"
          download={resource.kind === "document" ? resource.title : undefined}
        >
          {resource.title}
          {resource.kind === "link" ? (
            <ExternalLink size={12} />
          ) : (
            <Download size={13} />
          )}
        </a>
        <span>
          {resource.kind === "link"
            ? "Lien externe"
            : failed
              ? "Fichier indisponible"
              : !url
                ? "Préparation du fichier…"
                : `${resource.mime_type === "application/pdf" ? "PDF" : resource.mime_type === "text/plain" ? "Texte" : "DOCX"} / ${readableSize(resource.size_bytes ?? 0)}`}
        </span>
      </div>
      {onDelete && (
        <button
          className="icon-button"
          onClick={onDelete}
          aria-label={`Supprimer ${resource.title}`}
        >
          <X size={16} />
        </button>
      )}
    </li>
  );
}
function ResourceModal({
  project,
  repository,
  onClose,
  onSaved,
}: {
  project: Project;
  repository: Repository;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [mode, setMode] = useState<"link" | "document">("link"),
    [title, setTitle] = useState(""),
    [url, setUrl] = useState(""),
    [file, setFile] = useState<File | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (mode === "link") await repository.addLink(project, title, url);
      else {
        if (!file) throw new Error("Choisissez un document.");
        await repository.uploadDocument(project, file);
      }
      await onSaved();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="Ajouter une ressource" onClose={() => !busy && onClose()}>
      {project.is_public && (
        <p className="visibility-hint">
          Ce projet est dans l’océan. Le document ou le lien ajouté ici sera
          public.
        </p>
      )}
      <div className="resource-tabs">
        <button
          className={mode === "link" ? "active" : ""}
          onClick={() => setMode("link")}
          disabled={busy}
        >
          <Link2 size={17} />
          Un lien
        </button>
        <button
          className={mode === "document" ? "active" : ""}
          onClick={() => setMode("document")}
          disabled={busy}
        >
          <FileText size={17} />
          Un document
        </button>
      </div>
      <form onSubmit={submit}>
        <fieldset disabled={busy}>
          {mode === "link" ? (
            <>
              <label>
                Titre
                <input
                  required
                  maxLength={200}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ex. : Mes inspirations"
                  autoFocus
                />
              </label>
              <label>
                Adresse du lien
                <input
                  type="url"
                  required
                  maxLength={2048}
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://…"
                />
              </label>
            </>
          ) : (
            <label className="upload-zone">
              <Upload size={26} />
              <strong>{file?.name ?? "Choisir un document"}</strong>
              <small>PDF, TXT ou DOCX · 10 Mo maximum</small>
              <input
                type="file"
                accept=".pdf,.txt,.docx"
                required
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f)
                    try {
                      validateFile(f, "document");
                      setFile(f);
                      setError("");
                    } catch (e) {
                      setFile(null);
                      setError(errorMessage(e));
                    }
                }}
              />
            </label>
          )}
          {error && (
            <p className="error-box" role="alert">
              {error}
            </p>
          )}
          <div className="dialog-actions">
            <button
              className="button secondary"
              type="button"
              onClick={onClose}
            >
              Annuler
            </button>
            <button className="button primary" disabled={busy}>
              {busy ? "Ajout…" : "Ajouter la ressource"}
            </button>
          </div>
        </fieldset>
      </form>
    </Modal>
  );
}
