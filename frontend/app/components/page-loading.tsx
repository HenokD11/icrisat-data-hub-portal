import { useLocation, useNavigation } from "react-router";

/** True while another page loads; a search on the same page shows its own skeleton (routes/home.tsx). */
export function usePageLoading(): boolean {
  const navigation = useNavigation();
  const here = useLocation().pathname;
  return navigation.state === "loading" && navigation.location.pathname !== here;
}

/** True while any page or search loads, or a form is sent. */
function useBusy(): boolean {
  return useNavigation().state !== "idle";
}

/** A run of green grain along the header's orange line while anything loads; it waits a moment before showing,
 * so quick pages don't flicker. Decoration: the skeleton and the busy states tell screen readers. */
export function NavProgress() {
  return <div className={`nav-progress${useBusy() ? " is-on" : ""}`} aria-hidden="true" />;
}

/** Grey bars where the next page will be (docs/PORTAL.md: loading is a skeleton); they appear only if loading is slow. */
export function PageSkeleton() {
  return (
    <div className="page-loading">
      <p role="status" className="visually-hidden">
        Loading…
      </p>
      <div className="skeleton page-skeleton" aria-hidden="true">
        <span className="skeleton-heading" />
        {[1, 2, 3].map((n) => (
          <span key={n} />
        ))}
      </div>
    </div>
  );
}
