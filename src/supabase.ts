import { createClient } from "@supabase/supabase-js";
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
export const isConfigured =
  !!url &&
  !!key &&
  !url.includes("YOUR_PROJECT") &&
  !key.includes("YOUR_PUBLISHABLE");
// Lu avant la création du client, qui efface les jetons de l’URL.
const hashParams = new URLSearchParams(window.location.hash.slice(1));
/** « invite » quand la personne arrive par un e-mail d’invitation sans compte. */
export const authLinkType = hashParams.get("type");
/** Invitation à un espace ouverte depuis un e-mail (`?invitation=<id>`). */
export const linkedInvitation = (() => {
  const id = new URLSearchParams(window.location.search).get("invitation");
  return id && /^[0-9a-f-]{36}$/i.test(id) ? id : null;
})();
/** Quitte l’URL de l’e-mail pour la page de l’invitation (ou la page donnée). */
export function leaveAuthLink(fallback = "projects") {
  window.location.replace(
    `${window.location.origin}${window.location.pathname}#${
      linkedInvitation ? `invitation/${linkedInvitation}` : fallback
    }`,
  );
}
export const supabase = isConfigured
  ? createClient(url!, key!, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;
