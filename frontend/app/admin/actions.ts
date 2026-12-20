/** Admin writes, from the browser: users' access, invitations, organisations and categories. */
import { type FieldErrors, attempt, failed, text } from "../components/form";
import type { InvitationOut } from "../lib/api-types";
import { apiPost, apiWrite } from "../lib/browser-api";
import { ApiError, message } from "../lib/errors";
import { isUuid } from "../lib/ids";

/** `key` names the user, organisation or category a result belongs to, so only its form shows it. */
export type AdminResult =
  | { intent: string; key?: string; fields: FieldErrors; message?: string; invited?: InvitationOut & { email: string } }
  | undefined;

type Act = (form: FormData) => Promise<AdminResult>;

async function call(intent: string, key: string | undefined, write: () => Promise<unknown>): Promise<AdminResult> {
  const problem = await attempt(write);
  return problem ? { intent, key, fields: {}, message: problem } : undefined;
}

function wrongId(intent: string): Promise<AdminResult> {
  return Promise.resolve({ intent, fields: {}, message: "Something went wrong. Reload the page." });
}

/** "cgiar.org, icrisat.org" or one per line, without any @. */
function domains(form: FormData, key: string): string[] {
  return text(form, `domains-${key}`).split(/[\s,]+/).map((d) => d.replace(/^@/, "").trim()).filter(Boolean);
}

const user: Act = (form) => {
  const id = text(form, "user");
  if (!isUuid(id)) return wrongId("user");
  const role = text(form, `role-${id}`);
  const access = role === "curator" ? { role, category_ids: form.getAll(`categories-${id}`) } : { role };
  const organisation_ids = form.getAll(`organisations-${id}`);
  return call("user", id, () => apiWrite("PATCH", `/admin/users/${id}`, { access, organisation_ids }));
};

const invite: Act = async (form) => {
  const email = text(form, "email").trim();
  const fields = failed([["email", "Write their email address.", !email]]);
  if (!email) return { intent: "invite", fields };
  try {
    const made = (await apiPost("/admin/invitations", { email })) as InvitationOut;
    return { intent: "invite", fields, invited: { ...made, email } };
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    return { intent: "invite", fields, message: message(error) };
  }
};

// Success still returns a result, so the page can say the link no longer works.
const uninvite: Act = async (form) => {
  const id = text(form, "invitation");
  if (!isUuid(id)) return wrongId("uninvite");
  return (await call("uninvite", undefined, () => apiWrite("DELETE", `/admin/invitations/${id}`))) ?? { intent: "uninvite", fields: {} };
};

function organisation(form: FormData, key: string) {
  return { name: text(form, `name-${key}`).trim(), ror_id: text(form, `ror-${key}`).trim() || null, is_cgiar: form.has(`cgiar-${key}`), domains: domains(form, key) };
}

const addOrganisation: Act = (form) => {
  const body = organisation(form, "new");
  const fields = failed([["name-new", "Give the organisation a name.", !body.name]]);
  return body.name ? call("organisation", "new", () => apiPost("/admin/organisations", body)) : Promise.resolve({ intent: "organisation", key: "new", fields });
};

const changeOrganisation: Act = (form) => {
  const id = text(form, "organisation");
  if (!isUuid(id)) return wrongId("organisation");
  // Turning on or off has its own form, so its result is keyed apart from the change form's.
  if (form.has("active")) return call("organisation-switch", id, () => apiWrite("PATCH", `/admin/organisations/${id}`, { active: text(form, "active") === "true" }));
  return call("organisation", id, () => apiWrite("PATCH", `/admin/organisations/${id}`, organisation(form, id)));
};

const addCategory: Act = (form) => {
  const name = text(form, "name-new").trim();
  if (!name) return Promise.resolve({ intent: "category", key: "new", fields: { "name-new": "Give the category a name." } });
  return call("category", "new", () => apiPost("/admin/categories", { name }));
};

const changeCategory: Act = (form) => {
  const id = text(form, "category");
  if (!isUuid(id)) return wrongId("category");
  if (form.has("active")) return call("category-switch", id, () => apiWrite("PATCH", `/admin/categories/${id}`, { active: text(form, "active") === "true" }));
  const name = text(form, `name-${id}`).trim();
  if (!name) return Promise.resolve({ intent: "category", key: id, fields: { [`name-${id}`]: "Give the category a name." } });
  return call("category", id, () => apiWrite("PATCH", `/admin/categories/${id}`, { name }));
};

const ACTS: Record<string, Act> = {
  user,
  invite,
  uninvite,
  "add-organisation": addOrganisation,
  "change-organisation": changeOrganisation,
  "add-category": addCategory,
  "change-category": changeCategory,
};

export function adminAction(form: FormData): Promise<AdminResult> {
  return ACTS[text(form, "intent")]?.(form) ?? wrongId("");
}

/** The result for one form: its intent, and its user, organisation or category when it has one. */
export function resultFor(result: AdminResult, intent: string, key?: string): AdminResult {
  return result?.intent === intent && result.key === key ? result : undefined;
}
