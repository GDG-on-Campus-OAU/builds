import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router";
import { Shell } from "./components/Shell";
import { Landing } from "./pages/Landing";
import { NotFound } from "./pages/NotFound";
import { PageLoadError } from "./components/PageLoadError";
import "./styles.css";

/** Pages other than the home page load on first visit, so the home page ships less JavaScript. */
const page = (load: () => Promise<{ Component: () => React.ReactNode }>) => ({ lazy: load });

const router = createBrowserRouter([
  {
    element: <Shell />,
    // Plain words instead of the router's developer screen if a page still can't load.
    errorElement: <PageLoadError />,
    children: [
      { path: "/", element: <Landing /> },
      { path: "/leaderboard", ...page(() => import("./pages/Leaderboard").then((m) => ({ Component: m.Leaderboard }))) },
      { path: "/register", ...page(() => import("./pages/Register").then((m) => ({ Component: m.Register }))) },
      { path: "/submit", ...page(() => import("./pages/Submit").then((m) => ({ Component: m.Submit }))) },
      { path: "/join/:code", ...page(() => import("./pages/Join").then((m) => ({ Component: m.Join }))) },
      { path: "/judge", ...page(() => import("./pages/Judge").then((m) => ({ Component: m.Judge }))) },
      { path: "/admin", ...page(() => import("./pages/Review").then((m) => ({ Component: m.Review }))) },
      { path: "/auth/done", ...page(() => import("./pages/AuthDone").then((m) => ({ Component: m.AuthDone }))) },
      { path: "/privacy", ...page(() => import("./pages/Privacy").then((m) => ({ Component: m.Privacy }))) },
      // Already in the main bundle (other pages use it), so it loads eagerly.
      { path: "*", Component: NotFound },
    ],
  },
]);

// After a deploy, a page opened earlier asks for page files that no longer exist. Reload once to get the new
// ones instead of showing an error; the flag stops a loop if the reload doesn't help.
window.addEventListener("vite:preloadError", (e) => {
  try {
    const last = Number(sessionStorage.getItem("builds:reloaded-for-deploy") ?? 0);
    if (Date.now() - last < 60_000) return;
    sessionStorage.setItem("builds:reloaded-for-deploy", String(Date.now()));
  } catch {
    return;
  }
  e.preventDefault();
  window.location.reload();
});

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      staleTime: 30_000,
    },
  },
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
