import { lazy, Suspense } from "react";
import { createBrowserRouter, type RouteObject } from "react-router-dom";
import { AppLayout } from "@/components/layout/AppLayout";
import { LoadingSpinner } from "@/components/common/LoadingSpinner";

const Home = lazy(() => import("@/pages/Home"));
const Versions = lazy(() => import("@/pages/Versions"));
const VersionDetail = lazy(() => import("@/pages/VersionDetail"));
const Mods = lazy(() => import("@/pages/Mods"));
const ModDetail = lazy(() => import("@/pages/ModDetail"));
const Multiplayer = lazy(() => import("@/pages/Multiplayer"));
const Accounts = lazy(() => import("@/pages/Accounts"));
const Settings = lazy(() => import("@/pages/Settings"));
const SkinPreviewPage = lazy(() => import("@/pages/SkinPreviewPage"));
const UIStudio = lazy(() => import("@/pages/UIStudio"));

function LazyPage({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<LoadingSpinner />}>{children}</Suspense>;
}

function appRoutes(): RouteObject[] {
  return [
    {
      path: "/",
      element: <AppLayout />,
      children: [
        {
          index: true,
          element: <LazyPage><Home /></LazyPage>,
        },
        {
          path: "versions",
          element: <LazyPage><Versions /></LazyPage>,
        },
        {
          path: "versions/:id",
          element: <LazyPage><VersionDetail /></LazyPage>,
        },
        {
          path: "mods",
          element: <LazyPage><Mods /></LazyPage>,
        },
        {
          path: "mods/:id",
          element: <LazyPage><ModDetail /></LazyPage>,
        },
        {
          path: "multiplayer",
          element: <LazyPage><Multiplayer /></LazyPage>,
        },
        {
          path: "accounts",
          element: <LazyPage><Accounts /></LazyPage>,
        },
        {
          path: "settings",
          element: <LazyPage><Settings /></LazyPage>,
        },
      ],
    },
  ];
}

/** 工坊预览专用路由：只包含真实主界面，不含工坊自身，避免无限嵌套 */
export const previewRoutes: RouteObject[] = appRoutes();

export const router = createBrowserRouter([
  ...appRoutes(),
  // 独立全屏页面（无侧边栏）
  {
    path: "/skin-preview",
    element: <LazyPage><SkinPreviewPage /></LazyPage>,
  },
  // 界面工坊：全屏工作面板
  {
    path: "/studio",
    element: <LazyPage><UIStudio /></LazyPage>,
  },
]);
