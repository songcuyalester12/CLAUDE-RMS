import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { keepForOffline, restoreSaved } from "./lib/offline-cache";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  // One client per request: a module-level QueryClient leaks cached data between SSR requests.
  // Saving must fail at once without internet, not wait silently and be lost.
  const queryClient = new QueryClient({
    defaultOptions: { mutations: { networkMode: "always" } },
  });
  if (typeof window !== "undefined") {
    restoreSaved(queryClient);
    keepForOffline(queryClient);
  }

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    // Lets Query own freshness; set caching defaults on the QueryClient, not the router.
    defaultPreloadStaleTime: 0,
  });

  return router;
};
