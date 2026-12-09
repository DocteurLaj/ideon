import { useState } from "react";
import type { FormEvent } from "react";
import { supabase, leaveAuthLink } from "./supabase";

const authRedirectUrl =
  import.meta.env.VITE_AUTH_REDIRECT_URL || "https://ideon-amber.vercel.app";

export function Auth({
  onDemo,
  recovery = false,
  invited = false,
}: {
  onDemo: () => void;
  recovery?: boolean;
  invited?: boolean;
}) {
  const [mode, setMode] = useState<"login" | "signup" | "reset">(
    recovery ? "reset" : "login",
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (recovery) {
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
        leaveAuthLink();
        return;
      }
      if (mode === "reset") {
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: authRedirectUrl,
        });
        if (error) throw error;
        setMessage(
          "Si ce compte existe, un lien de réinitialisation vient d’être envoyé.",
        );
      } else if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: authRedirectUrl },
        });
        if (error) throw error;
        if (!data.session)
          setMessage(
            "Consultez votre boîte mail pour confirmer votre inscription, puis connectez-vous.",
          );
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (error) throw error;
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      setError(
        msg.includes("Invalid login")
          ? "Adresse e-mail ou mot de passe incorrect."
          : msg.includes("Email not confirmed")
            ? "Confirmez votre adresse e-mail avant de vous connecter."
            : msg.includes("rate limit")
              ? "Trop de tentatives. Patientez quelques minutes avant de réessayer."
              : "Impossible de terminer cette opération. Vérifiez votre connexion et réessayez.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="auth-page">
      <section className="auth-story">
        <div className="brand">
          <BrandMark />
          ideon
        </div>
        <h1>
          Vos idées méritent
          <br />
          un endroit à elles.
        </h1>
        <p>
          Rassemblez les inspirations, conservez les ressources et choisissez
          les projets que vous voulez faire grandir.
        </p>
        <div className="auth-wave" aria-hidden="true">
          <Waves />
        </div>
        <p className="small">Un océan d’idées. Quelques belles prises.</p>
      </section>
      <section className="auth-panel">
        <div className="auth-box">
          <h2>
            {invited
              ? "Bienvenue à bord."
              : recovery
                ? "Un nouveau départ."
                : mode === "signup"
                  ? "Bienvenue dans votre espace."
                  : mode === "reset"
                    ? "Retrouver votre accès."
                    : "Heureux de vous retrouver."}
          </h2>
          <p className="muted">
            {invited
              ? "Vous avez été invité dans un espace Ideon. Choisissez un mot de passe pour votre compte."
              : recovery
                ? "Choisissez votre nouveau mot de passe."
                : mode === "signup"
                  ? "Créez un compte pour retrouver vos projets sur tous vos appareils."
                  : mode === "reset"
                    ? "Nous vous enverrons un lien par e-mail."
                    : "Connectez-vous pour retrouver votre collection."}
          </p>
          <form onSubmit={submit}>
            {!recovery && (
              <label>
                Adresse e-mail
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
            )}
            {(recovery || mode !== "reset") && (
              <label>
                Mot de passe
                <input
                  type="password"
                  required
                  minLength={mode === "signup" || recovery ? 8 : 1}
                  autoComplete={
                    mode === "signup" || recovery
                      ? "new-password"
                      : "current-password"
                  }
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                {(mode === "signup" || recovery) && (
                  <span className="field-hint">8 caractères minimum.</span>
                )}
              </label>
            )}
            {error && (
              <p role="alert" className="error-box">
                {error}
              </p>
            )}
            {message && (
              <p role="status" className="success-box">
                {message}
              </p>
            )}
            <button className="button primary full" disabled={busy}>
              {busy
                ? "Un instant…"
                : recovery
                  ? "Enregistrer le mot de passe"
                  : mode === "signup"
                    ? "Créer mon compte"
                    : mode === "reset"
                      ? "Recevoir le lien"
                      : "Se connecter"}
            </button>
          </form>
          {!recovery && (
            <>
              <button
                className="text-button"
                onClick={() => {
                  setMode(mode === "signup" ? "login" : "signup");
                  setError("");
                  setMessage("");
                }}
              >
                {mode === "signup" ? "J’ai déjà un compte" : "Créer un compte"}
              </button>
              {mode === "login" && (
                <button
                  className="text-button subtle"
                  onClick={() => setMode("reset")}
                >
                  Mot de passe oublié ?
                </button>
              )}
              {mode === "reset" && (
                <button
                  className="text-button"
                  onClick={() => setMode("login")}
                >
                  Revenir à la connexion
                </button>
              )}
              <div className="auth-demo">
                <a className="button primary full" href="#ocean">
                  Explorer l’océan public
                </a>
                <p className="small muted">
                  Les idées partagées par la communauté, sans compte.
                </p>
                <button className="button secondary full" onClick={onDemo}>
                  Explorer la démo
                </button>
                <p className="small muted">
                  Des exemples enregistrés uniquement sur cet appareil.
                </p>
              </div>
            </>
          )}
        </div>
      </section>
    </main>
  );
}
export function BrandMark() {
  return (
    <svg
      width="30"
      height="32"
      viewBox="0 0 30 32"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M3 12C8 3 15 3 19 9C23 15 27 14 28 9M2 21C7 12 14 12 18 18C22 24 26 23 28 18"
        stroke="currentColor"
        strokeWidth="3.5"
        strokeLinecap="round"
      />
    </svg>
  );
}
export function Waves() {
  return (
    <svg viewBox="0 0 360 128" fill="none" aria-hidden="true">
      {Array.from({ length: 10 }, (_, i) => (
        <path
          key={i}
          d={`M 5 ${24 + i * 8} C 65 ${4 + i * 8}, 130 ${4 + i * 5}, 178 ${30 + i * 6} S 285 ${110 - i * 3}, 355 ${15 + i * 9}`}
          stroke="currentColor"
          strokeOpacity={i % 3 === 0 ? ".85" : ".4"}
          strokeWidth="1.3"
        />
      ))}
    </svg>
  );
}
