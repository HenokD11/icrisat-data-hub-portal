import { useEffect, useState } from "react";
import { redirect } from "react-router";
import { AuthShell } from "../components/auth-shell";
import { PasswordField } from "../components/fields";
import { BrowserForm, Field, attempt, failed, text } from "../components/form";
import { apiPost } from "../lib/browser-api";
import { ACTIVATED } from "../account/continue-to";
import type { Route } from "./+types/activate";

export const meta: Route.MetaFunction = () => [{ title: "Activate your account · ICRISAT Data Hub" }];

// The link is /activate#token=hub_inv_…: the part after # never reaches a server or its logs.
function tokenFromHash(): string | null {
  return new URLSearchParams(window.location.hash.slice(1)).get("token");
}

export async function clientAction({ request }: Route.ClientActionArgs) {
  const form = await request.formData();
  const name = text(form, "name").trim();
  const password = text(form, "password");
  const length = Array.from(password).length; // code points, as the API counts them; emoji are two UTF-16 units
  const fields = failed([
    ["name", "Enter your name.", !name],
    ["name", "Your name must be 100 characters or fewer.", name.length > 100],
    ["password", "Your password must be 15 to 256 characters long.", length < 15 || length > 256],
    ["confirm", MISMATCH, text(form, "confirm") !== password],
  ]);
  if (Object.keys(fields).length) return { fields };
  const token = text(form, "token"); // read from the link once: a failed submit drops the # from the address
  const problem = await attempt(async () => {
    const out = (await apiPost("/auth/activate", { token, name, password })) as { email: string };
    sessionStorage.setItem(ACTIVATED, out.email); // sign-in fills it in; kept out of the URL
  });
  if (problem) return { fields, message: problem };
  return redirect("/sign-in?activated=1"); // activation does not sign in (FRONTEND_REQUIREMENTS FR-S3)
}

const MISMATCH = "Passwords don't match";

function passwordOf(form: HTMLFormElement | null): string {
  const field = form?.elements.namedItem("password");
  return field instanceof HTMLInputElement ? field.value : "";
}

/** Is the pointer or focus on the submit button? Then a message here would push it out from under the click. */
function submitting(form: HTMLFormElement | null, next: EventTarget | null): boolean {
  return Boolean(form?.querySelector("button[type=submit]:active")) || (next instanceof HTMLButtonElement && next.type === "submit");
}

/** Checked as you leave "Confirm password", so a typo shows before the form is sent; submitting checks it anyway. */
function differs(confirm: HTMLInputElement, next: EventTarget | null): string | undefined {
  if (submitting(confirm.form, next)) return undefined;
  return confirm.value && confirm.value !== passwordOf(confirm.form) ? MISMATCH : undefined;
}

export default function Activate({ actionData }: Route.ComponentProps) {
  const [mismatch, setMismatch] = useState<string>();
  // The server cannot see the hash, so it is read in the browser, once: undefined until then.
  const [token, setToken] = useState<string | null>();
  useEffect(() => {
    setToken(tokenFromHash());
  }, []);
  if (token === null || token === "") {
    return (
      <AuthShell>
        <h1>This activation link is incomplete</h1>
        <p>Copy the whole link from your invitation, or ask your hub administrator for a new one.</p>
      </AuthShell>
    );
  }
  return (
    <AuthShell>
      <h1>Activate your account</h1>
      <p>Choose the name others will see and a password. You sign in on the next page.</p>
      <BrowserForm result={actionData} legend="Your new account" submit={["Activate account", "Activating…"]} needs="Activating your account">
        {(fields) => (
          <>
            <input type="hidden" name="token" value={token ?? ""} />
            <Field name="name" label="Your name" autoComplete="name" maxLength={100} error={fields.name} />
            <PasswordField
              name="password"
              label="Password"
              autoComplete="new-password"
              hint="15 to 256 characters. A few unrelated words make a strong one."
              error={fields.password}
            />
            <PasswordField
              name="confirm"
              label="Confirm password"
              autoComplete="new-password"
              error={fields.confirm ?? mismatch}
              onBlur={(event) => { setMismatch(differs(event.currentTarget, event.relatedTarget)); }}
            />
          </>
        )}
      </BrowserForm>
    </AuthShell>
  );
}
