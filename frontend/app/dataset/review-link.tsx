import { Link, useRouteLoaderData } from "react-router";
import { reviewsCategory } from "../lib/reviews";
import type { loader as rootLoader } from "../root";
import type { Dataset } from "./words";

/** For this dataset's reviewers only: the way to its review page, where it can be withdrawn. */
export function ReviewLink({ dataset }: { dataset: Dataset }) {
  const reviews = useRouteLoaderData<typeof rootLoader>("root")?.user?.reviews ?? [];
  if (!reviewsCategory(reviews, dataset.metadata.category_id)) return null;
  return (
    <section className="about-panel side-tools" aria-labelledby="review-h">
      <h2 id="review-h">For reviewers</h2>
      <p>
        <Link to={`/review/${dataset.id}`}>Review this dataset</Link>
      </p>
    </section>
  );
}
