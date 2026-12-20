import { data } from "react-router";
import { NotFound } from "../components/not-found";
import type { Route } from "./+types/not-found";

export function loader() {
  return data(null, { status: 404 });
}

export const meta: Route.MetaFunction = () => [{ title: "Page not found · ICRISAT Data Hub" }];

export default NotFound;
