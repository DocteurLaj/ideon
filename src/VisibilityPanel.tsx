import { useEffect, useRef, useState } from "react";
import { Globe, Lock, X } from "lucide-react";
import type { Project } from "./domain";
import type { Repository } from "./repository";

export function VisibilityPanel({
  project,
  repository,
  canPublish,
  spaceName,
  onChange,
}: {
  project: Project;
  repository: Repository;
  canPublish: boolean;
  spaceName?: string;
  onChange: (message: string, warning?: boolean) => Promise<void>;
}) {
  const [confirm, setConfirm] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (confirm) dialog.current?.showModal();
    else dialog.current?.close();
  }, [confirm]);
  async function update() {
    setBusy(true);
    setError("");
    try {
      await repository.publish(project.id, !project.is_public);
      setConfirm(false);
      await onChange(
        project.is_public
          ? "Projet retiré de l’océan. Il reste dans votre bibliothèque."
          : "Projet publié dans l’océan, avec ses ressources.",
      );
    } catch (e) {
      setError(
        e instanceof Error && /droit/.test(e.message)
          ? e.message
          : "Impossible de vérifier la publication. Actualisez la fiche avant de réessayer.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      className={`panel visibility-panel ${project.is_public ? "published" : ""}`}
    >
      {project.is_public ? <Globe size={24} /> : <Lock size={24} />}
      <h2>{project.is_public ? "Dans l’océan" : "Une idée encore privée"}</h2>
      <p>
        {project.is_public
          ? "Tout le monde peut consulter cette fiche et ses ressources, même sans compte. Vos modifications et nouvelles ressources seront également publiques."
          : spaceName
            ? `Seuls les membres de « ${spaceName} » voient ce projet.`
            : "Vous seul voyez ce projet. Faites-le découvrir aux autres en le mettant dans l’océan."}
      </p>
      {!canPublish && (
        <small className="muted">
          Votre rôle dans l’espace ne permet pas de publier ou de retirer ce
          projet de l’océan.
        </small>
      )}
      {canPublish && (
        <button
          className={`button ${project.is_public ? "secondary" : "primary"}`}
          disabled={busy}
          onClick={() => (project.is_public ? void update() : setConfirm(true))}
        >
          {busy
            ? "Mise à jour…"
            : project.is_public
              ? "Retirer de l’océan"
              : "Mettre dans l’océan"}
        </button>
      )}
      {project.is_public && (
        <>
          <a className="text-button" href={`#ocean/${project.id}`}>
            Voir la fiche publique <Globe size={14} />
          </a>
          <small>
            Le retrait bloque les nouveaux accès. Les liens de fichiers déjà
            générés restent valides jusqu’à leur expiration, et les copies
            téléchargées restent chez leurs destinataires.
          </small>
        </>
      )}
      {error && !confirm && (
        <p className="error-box" role="alert">
          {error}
        </p>
      )}
      <dialog
        ref={dialog}
        onCancel={(e) => {
          e.preventDefault();
          if (!busy) setConfirm(false);
        }}
        aria-labelledby="publish-title"
      >
        <div className="dialog-heading">
          <h2 id="publish-title">Mettre ce projet dans l’océan ?</h2>
          <button
            className="icon-button"
            aria-label="Fermer la confirmation"
            disabled={busy}
            onClick={() => setConfirm(false)}
          >
            <X size={20} />
          </button>
        </div>
        <p>
          <strong>{project.name}</strong> sera visible et recherchable par tout
          le monde.
        </p>
        <p>
          Le nom, la description, l’image, les documents et les liens seront
          publics.{" "}
          {spaceName
            ? "Seuls les membres autorisés de l’espace pourront les modifier ou retirer le projet de l’océan."
            : "Vous seul pourrez les modifier. Vous pourrez retirer le projet de l’océan à tout moment."}
        </p>
        {error && (
          <p className="error-box" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button
            className="button secondary"
            disabled={busy}
            onClick={() => setConfirm(false)}
          >
            Garder privé
          </button>
          <button
            className="button primary"
            disabled={busy}
            onClick={() => void update()}
          >
            {busy ? "Publication…" : "Publier le projet et ses ressources"}
          </button>
        </div>
      </dialog>
    </section>
  );
}
