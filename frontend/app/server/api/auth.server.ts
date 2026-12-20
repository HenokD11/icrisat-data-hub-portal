import type { Me } from "../../lib/api-types";
import { ApiError } from "../../lib/errors";
import { apiGet } from "./client.server";

/**
 * The signed-in user, or null when there is no account (an expired cookie is a 401).
 * An API that is down throws, so a signed-in page says "not available" instead of asking to sign in again.
 */
export async function sessionUser(request: Request): Promise<Me | null> {
  try {
    return await apiGet<Me>(request, "/auth/me");
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}

/** The header's user: any failure reads as signed out, so public pages still render; it is logged. */
export function currentUser(request: Request): Promise<Me | null> {
  return sessionUser(request).catch((error: unknown) => {
    console.error("GET /auth/me failed", error);
    return null;
  });
}
