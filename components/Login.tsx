"use client";
import { signIn } from "next-auth/react";
import { useState } from "react";
import { Brand, Icon } from "./ui";
import { loginMessage } from "@/lib/login-message";
export function Login({ error }: { error?: string }) {
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(error);
  return (
    <>
      <header className="erp-header">
        <Brand />
      </header>
      <main className="login-main">
        <section className="login-card">
          <div className="login-emblem" aria-hidden="true">
            B<span>&amp;</span>S
          </div>
          <h2>Acesso ao board</h2>
          <p>
            Entre com o e-mail autorizado pela Barros e Sá.
          </p>
          {feedback && (
            <div className="notice error" role="alert">
              {feedback}
            </div>
          )}
          <form method="post" className="login-form" onSubmit={async (event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            setBusy(true);
            setFeedback(undefined);
            try {
              const result = await signIn("credentials", {
                email: String(form.get("email")).trim(),
                password: String(form.get("password")),
                callbackUrl: "/",
                redirect: false,
              });
              if (result?.ok && !result.error && result.url) window.location.assign(result.url);
              else setFeedback(loginMessage(result?.error || "CredentialsSignin"));
            } catch {
              setFeedback(loginMessage("BoardUnavailable"));
            } finally {
              setBusy(false);
            }
          }}>
            <label htmlFor="login-email">E-mail</label>
            <input id="login-email" name="email" type="email" autoComplete="username" className="form-control" maxLength={254} required />
            <label htmlFor="login-password">Senha</label>
            <input id="login-password" name="password" type="password" autoComplete="current-password" className="form-control" maxLength={128} required />
            <button className="btn-action-primary" disabled={busy}>Entrar com e-mail e senha</button>
          </form>
          <button
            className="google-button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await signIn("google", { callbackUrl: "/" });
              } finally {
                setBusy(false);
              }
            }}
          >
            <GoogleMark />
            {busy ? "Conectando…" : "Entrar com o Google"}
          </button>
          <div className="login-foot">
            <Icon name="lock" size={14} /> Acesso restrito à equipe autorizada
          </div>
        </section>
      </main>
    </>
  );
}
function GoogleMark() {
  return (
    <svg aria-hidden="true" width="19" height="19" viewBox="0 0 48 48">
      <path
        fill="#4285F4"
        d="M44.5 24.5c0-1.5-.1-2.9-.4-4.3H24v8.1h11.5a9.9 9.9 0 0 1-4.3 6.5v5.4h7c4.1-3.8 6.3-9.3 6.3-15.7Z"
      />
      <path
        fill="#34A853"
        d="M24 45c5.7 0 10.6-1.9 14.2-5.2l-7-5.4c-1.9 1.3-4.3 2-7.2 2-5.5 0-10.1-3.7-11.8-8.6H5v5.6A21.4 21.4 0 0 0 24 45Z"
      />
      <path
        fill="#FBBC05"
        d="M12.2 27.8a12.6 12.6 0 0 1 0-7.6v-5.6H5a21 21 0 0 0 0 18.8Z"
      />
      <path
        fill="#EA4335"
        d="M24 11.6c3.1 0 5.8 1 8 3.1l6-5.9A20.2 20.2 0 0 0 24 3 21.4 21.4 0 0 0 5 14.6l7.2 5.6c1.7-5 6.3-8.6 11.8-8.6Z"
      />
    </svg>
  );
}
