/** Dataset ids are UUIDs. Route params arrive decoded, so anything else ("..%2Fadmin") must never reach an API path. */
export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

/** A version number as the API writes it, e.g. 1.0 (hub.authz.LABEL). */
export function isVersion(value: string): boolean {
  return /^\d{1,4}\.\d{1,4}$/.test(value);
}
