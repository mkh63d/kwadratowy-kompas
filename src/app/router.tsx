import type { ReactElement } from "react";
import { createBrowserRouter, type RouteObject } from "react-router";
import { z } from "zod";
import { HomePage } from "../routes/HomePage";
import { NotFoundPage } from "../routes/NotFoundPage";
import { Layout, type NavItem, type RouteLink } from "./Layout";
import { RouteError } from "./RouteError";

const linkSchema = z.object({
  place: z.enum(["menu", "account", "footer", "panel"]),
  label: z.string().min(1),
  minRole: z.enum(["moderator", "admin"]).optional(),
});

const featureSchema = z.object({
  path: z.string().regex(/^\/[^*]+$/, "path must start with / and be concrete"),
  navLabel: z.string().min(1).optional(),
  links: z.array(linkSchema).optional(),
  order: z.number(),
  element: z.custom<ReactElement>(
    (value) => typeof value === "object" && value !== null,
    "element must be a React element",
  ),
});

export type FeatureLink = z.infer<typeof linkSchema>;
export type Feature = z.infer<typeof featureSchema>;
export type FeatureModules = Record<string, { default: unknown }>;

function parseFeature(source: string, value: unknown): Feature {
  const parsed = featureSchema.safeParse(value);
  if (!parsed.success) {
    throw new Error(
      `Invalid feature module ${source}: ${parsed.error.issues
        .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
        .join("; ")}`,
    );
  }
  return parsed.data;
}

// The router ignores case, a trailing slash and parameter names when it matches.
function routeKey(path: string) {
  return path
    .toLowerCase()
    .replace(/\/$/, "")
    .replace(/:[^/?]+/g, ":");
}

export function collectFeatures(modules: FeatureModules): Feature[] {
  const owners = new Map<string, string>();
  return Object.entries(modules)
    .flatMap(([file, mod]) => {
      const exported = mod.default;
      const items: [string, unknown][] = Array.isArray(exported)
        ? exported.map((value, index) => [`${file}[${index}]`, value])
        : [[file, exported]];
      return items.map(([source, value]) => {
        const feature = parseFeature(source, value);
        const key = routeKey(feature.path);
        const owner = owners.get(key);
        if (owner !== undefined) {
          throw new Error(
            `Duplicate feature path ${feature.path}: ${owner} and ${source}`,
          );
        }
        owners.set(key, source);
        return feature;
      });
    })
    .sort((a, b) => a.order - b.order);
}

export function buildRoutes(
  features: Feature[],
  offline: boolean,
): RouteObject[] {
  const nav: NavItem[] = features.flatMap((f) =>
    f.navLabel ? [{ path: f.path, label: f.navLabel }] : [],
  );
  const links: RouteLink[] = features.flatMap((f) =>
    (f.links ?? []).map((link) => ({ ...link, path: f.path })),
  );
  return [
    {
      element: <Layout nav={nav} links={links} offline={offline} />,
      children: [
        {
          // Below the layout route, so a failing page keeps the banner, menu and source link.
          errorElement: <RouteError />,
          children: [
            { path: "/", element: <HomePage /> },
            ...features.map((f) => ({ path: f.path, element: f.element })),
            { path: "*", element: <NotFoundPage /> },
          ],
        },
      ],
    },
  ];
}

export function createAppRouter(offline: boolean) {
  const modules = import.meta.glob("../features/*/feature.tsx", {
    eager: true,
  }) as FeatureModules;
  return createBrowserRouter(buildRoutes(collectFeatures(modules), offline));
}
