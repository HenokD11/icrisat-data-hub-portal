/** What a user reviews, as the API decides it (hub.authz.reviewer): admins everything, a curator their categories. */
import type { Me } from "./api-types";

export type Reviews = "all" | string[];

export function reviewsOf(access: Me["access"]): Reviews {
  if (access.role === "admin") return "all";
  return access.role === "curator" ? access.category_ids : [];
}

/** Whether to show review links at all. */
export function reviewsAny(reviews: Reviews): boolean {
  return reviews === "all" || reviews.length > 0;
}

/** Whether this user reviews a dataset in this category; the API still checks on every action. */
export function reviewsCategory(reviews: Reviews, category: string | null | undefined): boolean {
  return reviews === "all" || (!!category && reviews.includes(category));
}
