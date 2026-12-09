import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Globe,
  LayoutGrid,
  Search,
  Users,
  FileText,
  Link2,
  Download,
  ExternalLink,
} from "lucide-react";
import { BrandMark, Waves } from "./Auth";
import { categories, normalizeLink, readableSize } from "./domain";
import { listOcean, oceanResources, oceanAsset } from "./ocean-api";
import { RichView } from "./RichText";
import { PickToSpaces } from "./Spaces";
import type { SpacesApi } from "./spaces-api";
import type { Space } from "./domain";
import type { OceanProject, OceanResource } from "./ocean-api";

function usePublicAsset(demo: boolean, path: string | null) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    let active = true;
    let previous = "";
    setUrl("");
    async function refresh() {
      try {
        const next = await oceanAsset(demo, path!);
        if (!active) {
          if (next.startsWith("blob:")) URL.revokeObjectURL(next);
          return;
        }
        if (previous.startsWith("blob:")) URL.revokeObjectURL(previous);
        previous = next;
        setUrl(next);
      } catch {
        if (active) setUrl("");
      }
    }
    if (path) void refresh();
    const timer = path ? setInterval(() => void refresh(), 45000) : undefined;
    return () => {
      active = false;
      clearInterval(timer);
      if (previous.startsWith("blob:")) URL.revokeObjectURL(previous);
    };
  }, [demo, path]);
  return url;
}
export function OceanVisual({
  project,
  demo,
}: {
  project: OceanProject;
  demo: boolean;
}) {
  const url = usePublicAsset(demo, project.logo_path);
  return (
    <div className={`project-visual palette-${project.palette}`}>
      {url ? (
        <img src={url} alt={`Logo de ${project.name}`} />
      ) : (
        <>
          <span className="wordmark">{project.name}</span>
          <span className="tagline">{project.tagline}</span>
        </>
      )}
    </div>
  );
}
function SharedResource({
  resource,
  demo,
}: {
  resource: OceanResource;
  demo: boolean;
}) {
  const asset = usePublicAsset(demo, resource.storage_path);
  let url = asset;
  if (resource.kind === "link") {
    try {
      url = normalizeLink(resource.url ?? "");
    } catch {
      url = "";
    }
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
          href={url || undefined}
          aria-disabled={!url}
          target="_blank"
          rel="noopener noreferrer"
          download={resource.kind === "document" ? resource.title : undefined}
        >
          {resource.title}
          {resource.kind === "link" ? (
            <ExternalLink size={14} />
          ) : (
            <Download size={14} />
          )}
        </a>
        <span>
          {resource.kind === "link"
            ? "Lien partagé"
            : url
              ? readableSize(resource.size_bytes ?? 0)
              : "Fichier indisponible ou en cours de chargement"}
        </span>
      </div>
    </li>
  );
}
export function Ocean({
  demo,
  signedIn,
  id,
  spaces,
  spacesApi,
}: {
  demo: boolean;
  signedIn: boolean;
  id?: string;
  spaces: Space[];
  spacesApi: SpacesApi | null;
}) {
  const [query, setQuery] = useState(""),
    [category, setCategory] = useState(""),
    [offset, setOffset] = useState(0);
  const [projects, setProjects] = useState<OceanProject[]>([]),
    [resources, setResources] = useState<OceanResource[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [retry, setRetry] = useState(0);
  const member = signedIn || demo;
  const resolveAsset = useCallback(
    (path: string) => oceanAsset(demo, path),
    [demo],
  );
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const rows = await listOcean(demo, query, category, offset, id);
          const attachments =
            id && rows.length ? await oceanResources(demo, id) : [];
          if (active) {
            setProjects(rows);
            setResources(attachments);
          }
        } catch (e) {
          if (active) {
            setProjects([]);
            setResources([]);
            setError(
              e instanceof Error
                ? e.message
                : "Les projets sont indisponibles.",
            );
          }
        } finally {
          if (active) setLoading(false);
        }
      })();
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [demo, query, category, offset, id, retry]);
  const current = id ? projects[0] : undefined;
  const pick = (p: OceanProject) => (
    <PickToSpaces
      projectId={p.id}
      projectName={p.name}
      spaces={spaces}
      api={spacesApi}
      signedIn={member}
    />
  );
  return (
    <div className="app-shell ocean-shell">
      <aside className="sidebar">
        <a className="brand" href="#ocean">
          <BrandMark />
          ideon
        </a>
        <div className="sidebar-content">
          <p className="nav-label">Un espace d’inspiration</p>
          <nav aria-label="Navigation principale">
            <a
              className={!id ? "active" : ""}
              href="#ocean"
              aria-current={!id ? "page" : undefined}
            >
              <Globe size={18} />
              L’océan
            </a>
            <a href="#projects">
              <LayoutGrid size={18} />
              {member ? "Ma bibliothèque" : "Me connecter"}
            </a>
            {member && (
              <a href="#spaces">
                <Users size={18} />
                Mes espaces privés
              </a>
            )}
          </nav>
        </div>
        <div className="sidebar-footer">
          <div className="side-note">
            <strong>Les idées prennent le large.</strong>
            <p>
              Des projets partagés par leurs auteurs, à découvrir librement.
            </p>
            <Waves />
          </div>
        </div>
      </aside>
      <main className="main">
        <header className="topbar">
          <span>
            {id ? "L’océan / Fiche publique" : "L’océan / Projets publics"}
          </span>
          <a className="button primary" href={member ? "#new" : "#projects"}>
            {member ? "Ajouter mon idée" : "Partager une idée"}
          </a>
        </header>
        {demo && (
          <div className="demo-banner">
            <strong>Océan de démonstration</strong>
            <span>
              Les publications de cet aperçu restent sur cet appareil.
            </span>
          </div>
        )}
        {id && (
          <a className="text-button ocean-back" href="#ocean">
            <ArrowLeft size={16} />
            Retour à l’océan
          </a>
        )}
        {!id && (
          <>
            <section className="hero">
              <div>
                <span className="ocean-eyebrow">
                  <Globe size={16} />
                  Ouvert à tous
                </span>
                <h1>
                  Les idées se rencontrent
                  <br />
                  dans l’océan.
                </h1>
                <p>
                  Explorez les projets partagés, leurs inspirations et leurs
                  ressources. Repêchez les plus prometteurs dans vos espaces
                  privés.
                </p>
              </div>
              <div className="hero-wave">
                <Waves />
              </div>
            </section>
            <div className="toolbar">
              <label className="search-box">
                <Search size={20} />
                <span className="sr-only">Rechercher dans l’océan</span>
                <input
                  type="search"
                  maxLength={200}
                  placeholder="Rechercher une idée dans l’océan…"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setOffset(0);
                  }}
                />
              </label>
            </div>
            <div
              className="filters"
              role="group"
              aria-label="Catégories de l’océan"
            >
              {["", ...categories].map((c) => (
                <button
                  key={c}
                  className={category === c ? "selected" : ""}
                  aria-pressed={category === c}
                  onClick={() => {
                    setCategory(c);
                    setOffset(0);
                  }}
                >
                  {c || "Toutes les idées"}
                </button>
              ))}
            </div>
          </>
        )}
        {error ? (
          <div className="error-box" role="alert">
            <p>{error}</p>
            <button
              className="button secondary"
              onClick={() => setRetry((n) => n + 1)}
            >
              Réessayer
            </button>
          </div>
        ) : loading ? (
          <div
            className="skeleton-grid"
            aria-label="Chargement de l’océan"
            aria-busy="true"
          >
            {[0, 1, 2].map((n) => (
              <div key={n} className="skeleton" />
            ))}
          </div>
        ) : id ? (
          current ? (
            <>
              <section className="ocean-detail-heading">
                <OceanVisual demo={demo} project={current} />
                <div>
                  <span className="ocean-eyebrow">
                    <Globe size={16} />
                    {`Projet public · ${current.category}`}
                  </span>
                  <h1>{current.name}</h1>
                  <p>{current.tagline}</p>
                  {pick(current)}
                </div>
              </section>
              <div className="detail-layout">
                <section className="panel project-description">
                  <h2>L’idée</h2>
                  <RichView
                    doc={current.description_doc}
                    fallbackText={current.description}
                    resolveAsset={resolveAsset}
                  />
                </section>
                <aside className="panel resources-panel">
                  <h2>Ressources partagées</h2>
                  {resources.length ? (
                    <ul className="resources-list">
                      {resources.map((r) => (
                        <SharedResource key={r.id} resource={r} demo={demo} />
                      ))}
                    </ul>
                  ) : (
                    <p className="muted">
                      L’auteur n’a pas encore ajouté de ressources.
                    </p>
                  )}
                </aside>
              </div>
            </>
          ) : (
            <section className="empty">
              <Globe size={32} />
              <h2>Cette idée n’est pas dans l’océan.</h2>
              <p>Elle est privée, a été retirée ou n’existe plus.</p>
              <a className="button primary" href="#ocean">
                Explorer les projets publics
              </a>
            </section>
          )
        ) : projects.length ? (
          <>
            <div className="project-grid">
              {projects.slice(0, 24).map((p) => (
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
                        <Globe size={13} /> Public
                      </span>
                    </div>
                    {pick(p)}
                  </div>
                </article>
              ))}
            </div>
            <nav className="ocean-pagination" aria-label="Pages de l’océan">
              <button
                className="button secondary"
                disabled={offset === 0}
                onClick={() => {
                  setOffset((n) => Math.max(0, n - 24));
                  window.scrollTo(0, 0);
                }}
              >
                <ArrowLeft size={16} />
                Précédent
              </button>
              <span>Page {Math.floor(offset / 24) + 1}</span>
              <button
                className="button secondary"
                disabled={projects.length <= 24}
                onClick={() => {
                  setOffset((n) => n + 24);
                  window.scrollTo(0, 0);
                }}
              >
                Suivant
                <ArrowRight size={16} />
              </button>
            </nav>
          </>
        ) : (
          <section className="empty">
            <Globe size={32} />
            <h2>
              {query || category
                ? "Aucune idée ne correspond."
                : "L’océan attend ses premières idées."}
            </h2>
            <p>
              {query || category
                ? "Essayez un autre mot ou une autre catégorie."
                : "Publiez un projet depuis votre bibliothèque pour lui donner de la visibilité."}
            </p>
            <a className="button primary" href="#projects">
              {member ? "Ma bibliothèque" : "Me connecter pour contribuer"}
            </a>
          </section>
        )}
      </main>
    </div>
  );
}
