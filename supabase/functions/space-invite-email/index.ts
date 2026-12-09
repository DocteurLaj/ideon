// Envoie l’e-mail d’une invitation à un espace privé, avec l’envoi d’e-mails
// configuré dans Supabase Auth.
// - adresse inconnue : e-mail « Invite user » (le compte est créé à l’ouverture du lien) ;
// - compte existant : e-mail « Magic Link » qui connecte la personne et ouvre l’invitation.
// Seul un gestionnaire de l’espace peut déclencher l’envoi.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SITE_URL = (
  Deno.env.get("IDEON_SITE_URL") ?? "https://ideon-amber.vercel.app"
).replace(/\/+$/, "");
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST")
    return json({ error: "Méthode non autorisée." }, 405);

  const authorization = req.headers.get("Authorization") ?? "";
  if (!authorization.startsWith("Bearer "))
    return json({ error: "Connexion requise." }, 401);

  let invitationId = "";
  try {
    invitationId = String((await req.json())?.invitation_id ?? "");
  } catch {
    // corps invalide : traité ci-dessous
  }
  if (!uuid.test(invitationId))
    return json({ error: "Invitation invalide." }, 400);

  // Toutes les lectures passent par les règles d’accès de l’appelant.
  const asCaller = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: me, error: meError } = await asCaller.auth.getUser();
  if (meError || !me.user) return json({ error: "Connexion requise." }, 401);

  const { data: inv, error: invError } = await asCaller
    .from("space_invitations")
    .select("id, email, space_id, expires_at, spaces(name)")
    .eq("id", invitationId)
    .maybeSingle();
  if (invError || !inv)
    return json({ error: "Cette invitation n’existe plus." }, 404);
  const { data: canManage } = await asCaller.rpc("ideon_space_can", {
    p_space_id: inv.space_id,
    p_right: "manage",
  });
  if (canManage !== true)
    return json(
      { error: "Seuls les gestionnaires de l’espace peuvent envoyer une invitation." },
      403,
    );
  if (new Date(inv.expires_at).getTime() <= Date.now())
    return json({ error: "Cette invitation a expiré." }, 410);

  const space = (inv as { spaces?: { name?: string } | null }).spaces;
  const redirectTo = `${SITE_URL}/?invitation=${inv.id}`;
  const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const invited = await admin.auth.admin.inviteUserByEmail(inv.email, {
    redirectTo,
    data: {
      ideon_space: space?.name ?? "",
      ideon_invited_by: me.user.email ?? "",
    },
  });
  if (!invited.error) return json({ sent: true, mode: "invite" });

  const exists =
    invited.error.code === "email_exists" ||
    invited.error.status === 422 ||
    /already/i.test(invited.error.message);
  if (!exists) {
    console.error("invite", invited.error);
    return json({ error: "L’e-mail n’a pas pu être envoyé." }, 502);
  }

  // Compte existant : lien de connexion qui ouvre directement l’invitation.
  const anon = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const otp = await anon.auth.signInWithOtp({
    email: inv.email,
    options: { shouldCreateUser: false, emailRedirectTo: redirectTo },
  });
  if (otp.error) {
    console.error("magic link", otp.error);
    return json(
      {
        error:
          otp.error.status === 429
            ? "Un e-mail vient déjà d’être envoyé à cette adresse. Réessayez dans une minute."
            : "L’e-mail n’a pas pu être envoyé.",
      },
      otp.error.status === 429 ? 429 : 502,
    );
  }
  return json({ sent: true, mode: "magic_link" });
});
