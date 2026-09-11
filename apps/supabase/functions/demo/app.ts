import { Hono } from "hono";
import { cors } from "hono/cors";
import { errorBody } from "./errors.ts";
import { registerCollectionsRoutes } from "./collections-routes.ts";
import { registerLoginRoutes } from "./login-routes.ts";
import { registerObjectsRoutes } from "./objects-routes.ts";

/**
 * The whole demo API lives behind a single `demo` function, so every route is
 * namespaced under `/demo` (Supabase routes by function name, so the first
 * path segment *is* the function).
 *
 * Kept separate from `index.ts` so the app can be constructed without starting
 * a server.
 */
export function createApp(): Hono {
  const app = new Hono().basePath("/demo");

  // The delivered spec calls for this to be usable as a public testing tool.
  app.use("*", cors({ origin: "*" }));

  registerCollectionsRoutes(app);
  registerLoginRoutes(app);
  registerObjectsRoutes(app);

  app.notFound((c) => c.json(errorBody(404, "No such route."), 404));
  app.onError((err, c) => {
    console.error(err);
    return c.json(errorBody(500), 500);
  });

  return app;
}
