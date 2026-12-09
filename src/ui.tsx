import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { X } from "lucide-react";

export function errorMessage(error: unknown) {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && "code" in error) {
    const code = (error as { code: string }).code;
    if (code === "42501")
      return "Vous n’avez pas les droits nécessaires pour cette opération.";
    if (code === "23514")
      return "Vérifiez les informations du projet et réessayez.";
    if (code === "PGRST205" || code === "42P01")
      return "Votre espace est en cours de configuration. Réessayez dans quelques instants.";
  }
  return "L’opération n’a pas abouti. Vérifiez votre connexion et réessayez.";
}

/** Adresse temporaire d’un fichier privé, renouvelée avant expiration. */
export function useAsset(
  path: string | null,
  resolve: (path: string) => Promise<string>,
) {
  const [url, setUrl] = useState(""),
    [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    let previous = "";
    setUrl("");
    setFailed(false);
    async function refresh() {
      try {
        const next = await resolve(path!);
        if (!active) {
          if (next.startsWith("blob:")) URL.revokeObjectURL(next);
          return;
        }
        if (previous.startsWith("blob:")) URL.revokeObjectURL(previous);
        previous = next;
        setUrl(next);
        setFailed(false);
      } catch {
        if (active) setFailed(true);
      }
    }
    if (path) void refresh();
    const timer = path
      ? setInterval(() => void refresh(), 8 * 60 * 1000)
      : undefined;
    return () => {
      active = false;
      clearInterval(timer);
      if (previous.startsWith("blob:")) URL.revokeObjectURL(previous);
    };
  }, [path, resolve]);
  return { url, failed };
}

export function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    d?.showModal();
    return () => d?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      aria-labelledby="dialog-title"
    >
      <div className="dialog-heading">
        <h2 id="dialog-title">{title}</h2>
        <button className="icon-button" aria-label="Fermer" onClick={onClose}>
          <X size={20} />
        </button>
      </div>
      {children}
    </dialog>
  );
}
