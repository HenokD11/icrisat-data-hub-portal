/** The API's error envelope {"error": {"code", "details"}} and the sentence shown for each code. */

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;

  constructor(status: number, code: string, details: unknown) {
    super(code);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

type Envelope = { error?: { code?: unknown; details?: unknown } } | null;

function envelope(body: unknown): { code: string; details: unknown } | null {
  const error = (body as Envelope)?.error; // the shape is checked below; JSON can be anything
  if (typeof error?.code !== "string") return null;
  return { code: error.code, details: error.details ?? null };
}

/**
 * Any failed response as an ApiError.
 * A body that is not the envelope (a plain-text 500) becomes server_error.
 */
export async function toApiError(response: Response): Promise<ApiError> {
  const body: unknown = await response.json().catch(() => null);
  const error = envelope(body) ?? { code: "server_error", details: null };
  return new ApiError(response.status, error.code, error.details);
}

// Only the codes a built screen can meet; each new screen adds its own.
// Never show `details`: a 422 can echo a password or an invitation token.
const MESSAGES: Record<string, string> = {
  invalid_credentials: "That email and password don't match an account. Check both, or ask your hub administrator if you forgot your password.",
  foreign_origin: "This page only works on the hub's own address. Open the hub home page and try again.",
  too_many_attempts: "Too many tries. Wait 15 minutes and try again.",
  invalid_invitation: "This invitation link has expired or was already used. Ask your administrator for a new one.",
  csrf_failed: "Your session changed. Reload the page and try again.",
  validation_error: "Some details aren't valid. Check them and try again.",
  network_error: "We couldn't reach the hub. Check your connection and try again.",
  not_authenticated: "Your session ended. Sign in again; your typed changes are still on this page.",
  not_published: "A new version can only start from a published one. This dataset already has a version in progress.",
  owner_only: "Only the dataset's owner can change it.",
  user_not_found: "No one on the hub uses this email yet. They need an account first.",
  request_not_found: "That request was already decided. Reload the page to see it.",
  grant_not_found: "That access was already removed.",
  domain_not_registered: "Only the email domain of an organisation on the hub can be given access. Ask an admin to add it to the organisation, or give access to people one by one.",
  token_limit: "You already have 20 tokens, the most allowed. Revoke one first.",
  token_not_found: "That token was already revoked.",
  reviewer_only: "Only a curator of this dataset's category can review it.",
  invalid_transition: "Someone already reviewed this version. Reload the page to see where it stands.",
  not_editable: "This version can't be changed any more. It has been submitted or published.",
  not_a_member: "You can only start a dataset for an organisation you belong to.",
  category_unavailable: "That category is no longer available. Choose another.",
  admin_only: "Only administrators can do this.",
  last_admin: "The hub needs at least one administrator. Make someone else an administrator first.",
  user_exists: "Someone already has an account with this email.",
  conflict: "That name, email domain or ROR ID is already used by another organisation or category.",
  organisation_unavailable: "One of those organisations is inactive. Untick it or reactivate it first.",
  organisation_not_found: "That organisation no longer exists. Reload the page.",
  category_not_found: "That category no longer exists. Reload the page.",
  invitation_not_found: "That invitation was already used or cancelled.",
  incomplete: "Some required details are still missing. See the list in step 4.",
  file_too_large: "This file is over 200 MB. Split it or contact the hub team.",
  file_type_mismatch: "This file's contents don't match its extension.",
  empty_file: "This file is empty.",
  too_many_files: "A version can hold at most 50 files.",
  duplicate_file: "This file is already in this draft under another name.",
  unreadable_file: "We couldn't read this file. Check it opens in Excel or Word, then try again.",
  malware_found: "This file was refused because it may contain malware. It was not kept; your draft and other files are safe.",
  scanner_unavailable: "Files can't be checked for malware right now. Try again in a few minutes.",
  busy: "The hub is busy checking other data. Try again in a moment.",
  too_big: "A table in this file is too large to check here. Contact the hub team.",
  already_has_access: "You already have access. Reload the page to download the files.",
  request_pending: "You already asked for access. The owner hasn't decided yet.",
  fields_must_match_columns: "The columns of a file changed. Reload the page to see its new data dictionary.",
  unknown_standard_name: "A standard name isn't in the hub's terminag list. Correct it, or leave it empty.",
  vocabulary_unavailable: "The AGROVOC search isn't available right now. Subjects are optional: you can submit without them and add them later.",
  link_not_found: "That link was already removed. Reload the page.",
  table_not_found: "The columns of a file changed. Reload the page to see its new data dictionary.",
};

const FALLBACK = "Something went wrong on our side. Try again in a minute.";

/** The plain sentence for an error; unknown codes get the generic one. */
export function message(error: ApiError): string {
  return MESSAGES[error.code] ?? FALLBACK;
}
