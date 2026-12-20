/** Published datasets for the dataset page tests, made through the API as the e2e admin. */
import { randomUUID } from "node:crypto";
import { expect, type APIRequestContext } from "@playwright/test";
import { API, account, uploadSetup } from "./helpers";

type Access = "open" | "restricted";
type Send = (method: "post" | "put" | "patch", path: string, data: unknown) => Promise<Record<string, unknown>>;

/** Sign in on `request`; the returned function writes to the API with the CSRF token. */
async function signIn(request: APIRequestContext, email: string, password: string): Promise<Send> {
  const login = await request.post(`${API}/api/v1/auth/login`, { data: { email, password } });
  expect(login.ok()).toBe(true);
  const { csrf_token: csrf } = (await login.json()) as { csrf_token: string };
  return async (method, path, data) => {
    const response = await request[method](`${API}/api/v1${path}`, { data, headers: { "X-CSRF-Token": csrf } });
    expect(response.ok(), `${method} ${path}: ${await response.text()}`).toBe(true);
    return (await response.json()) as Record<string, unknown>;
  };
}

function metadata(access: Access, category: string) {
  const { name, email } = account();
  return {
    title: `Plot yields ${randomUUID().slice(0, 8)}`,
    authors: [{ name: "A. Tester" }],
    issue_date: "2025-03-14",
    type: "Dataset",
    licence: "CC-BY-4.0",
    access_level: access,
    access_conditions: access === "open" ? null : "Name the project the data is for.",
    category_id: category,
    description: "Grain yield per plot at two ICRISAT stations, rainy season 2024, weighed at harvest.",
    contact: { name, email },
    personal_data: { answer: "no" },
    countries: ["IN"],
    languages: [],
    subjects: [{ uri: "http://aims.fao.org/aos/agrovoc/c_12332", label: "maize" }],
  };
}

type Schema = { fields: { name: string; title?: string; unit?: string }[] };

/** The owner fills in the dictionary for one column, as the upload form would. */
async function describeYield(request: APIRequestContext, send: Send, id: string) {
  const file = (await (await request.get(`${API}/api/v1/datasets/${id}/files/plots.csv`)).json()) as { tables: { table_schema: Schema }[] };
  const schema = file.tables[0]?.table_schema ?? { fields: [] };
  const fields = schema.fields.map((field) => (field.name === "yield_kg" ? { ...field, title: "Grain yield", unit: "kg" } : field));
  await send("put", `/datasets/${id}/draft/files/plots.csv/tables/0/schema`, { fields });
}

type Link = { name: string; kind: string; url: string; secret_env?: string };

/**
 * A published dataset with one CSV, and a link if given, owned by the e2e admin, who stays signed in on `request`.
 */
export async function publishedDataset(request: APIRequestContext, access: Access = "open", link?: Link, title?: string) {
  const { organisation, category } = await uploadSetup(request); // before signIn: each sign-in makes a new CSRF token
  const { email, password } = account();
  const send = await signIn(request, email, password);
  const me = (await (await request.get(`${API}/api/v1/auth/me`)).json()) as { csrf_token: string };
  const { id } = (await send("post", "/datasets", { organisation_id: organisation })) as { id: string };
  const upload = await request.put(`${API}/api/v1/datasets/${id}/draft/files/plots.csv`, {
    data: Buffer.from(`plot,yield_kg,run\n1,320,${randomUUID()}\n2,410,b\n`), // unique bytes: no duplicate refusal
    headers: { "X-CSRF-Token": me.csrf_token, "Content-Type": "text/csv" },
  });
  expect(upload.ok(), await upload.text()).toBe(true);
  await describeYield(request, send, id);
  if (link) await send("put", `/datasets/${id}/draft/links/${encodeURIComponent(link.name)}`, link);
  const fields = { ...metadata(access, category), ...(title ? { title } : {}) };
  await send("put", `/datasets/${id}/draft`, fields);
  await send("post", `/datasets/${id}/status`, { action: "submit" });
  await send("post", `/datasets/${id}/status`, { action: "publish" });
  return { id, title: fields.title, send };
}

/** A new contributor, signed in on `request`: invited by the admin, then activated.
 * With an organisation, the admin first makes them a member, so they can start datasets there. */
export async function contributor(request: APIRequestContext, organisation?: string): Promise<Send> {
  const admin = account();
  const send = await signIn(request, admin.email, admin.password);
  const email = `reader-${randomUUID().slice(0, 8)}@example.org`;
  const { token } = (await send("post", "/admin/invitations", { email })) as { token: string };
  const password = "reader-password-for-e2e";
  const activated = await request.post(`${API}/api/v1/auth/activate`, { data: { token, name: "E2E Reader", password } });
  expect(activated.ok()).toBe(true);
  const { id } = (await activated.json()) as { id: string };
  if (organisation) await send("patch", `/admin/users/${id}`, { organisation_ids: [organisation] });
  return signIn(request, email, password);
}
