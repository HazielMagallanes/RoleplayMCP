import type { Context, Env, Input } from "hono";
import { matchedRoutes, routePath } from "hono/route";

export function requestRoutePath<E extends Env, P extends string, I extends Input>(
  c: Context<E, P, I>,
): string {
  const handler = matchedRoutes(c).find((route) => route.method !== "ALL");
  return handler?.path ?? routePath(c);
}
