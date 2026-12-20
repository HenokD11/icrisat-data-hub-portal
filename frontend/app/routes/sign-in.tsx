import { useEffect, useState } from "react";
import { redirect, useSearchParams } from "react-router";
import { ACTIVATED, continueTo } from "../account/continue-to";
import { AuthShell } from "../components/auth-shell";
import { PasswordField } from "../components/fields";
import { BrowserForm, Field, FormStatus, attempt, failed, text } from "../components/form";
import { apiPost, rememberCsrf } from "../lib/browser-api";
import { safeNext } from "../lib/safe";
import type { Route } from "./+types/sign-in";

export const meta: Route.MetaFunction = () => [{ title: "Sign in · ICRISAT Data Hub" }];

// Runs in the browser: the API sets the session cookie on this origin (docs/PORTAL.md, "The API").
export async function clientAction({ request }: Route.ClientActionArgs) {
  const form = await request.formData();
  const email = text(form, "email").trim();
  const password = text(form, "password");
  const fields = failed([
    ["email", "Enter your email address.", !email],
    ["password", "Enter your password.", !password],
  ]);
  if (Object.keys(fields).length) return { fields };
  const problem = await attempt(async () => {
    const out = (await apiPost("/auth/login", { email, password })) as { csrf_token: string };
    rememberCsrf(out.csrf_token);
  });
  if (problem) return { fields, message: problem };
  return redirect(safeNext(new URL(request.url).searchParams.get("next")));
}

function useActivatedEmail(): string {
  const [email, setEmail] = useState("");
  useEffect(() => {
    setEmail(sessionStorage.getItem(ACTIVATED) ?? "");
    sessionStorage.removeItem(ACTIVATED);
  }, []);
  useEffect(() => {
    if (email) document.getElementById("password")?.focus(); // the address is filled in; the password is next
  }, [email]);
  return email;
}

function Ready({ email }: { email: string }) {
  return <FormStatus>{email ? `Your account for ${email} is ready. Sign in with the password you just chose.` : "Account ready. Sign in."}</FormStatus>;
}

export default function SignIn({ actionData }: Route.ComponentProps) {
  const [params] = useSearchParams();
  const email = useActivatedEmail();
  const reason = continueTo(params.get("next"));
  return (
    <AuthShell>
      <h1>Sign in</h1>
      {reason ? <p className="muted">{reason}</p> : null}
      {params.has("activated") ? <Ready email={email} /> : null}
      <BrowserForm result={actionData} legend="Your account" submit={["Sign in", "Signing in…"]} needs="Signing in">
        {(fields) => (
          <>
            <Field key={email} name="email" label="Email address" type="email" autoComplete="username" spellCheck={false} defaultValue={email} error={fields.email} />
            <PasswordField name="password" label="Password" autoComplete="current-password" error={fields.password} />
          </>
        )}
      </BrowserForm>
      <p className="muted auth-help">
        Forgot your password? Ask your hub administrator.
        <br />
        No account? Accounts come by invitation from your hub administrator.
      </p>
    </AuthShell>
  );
}
