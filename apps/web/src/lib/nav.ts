export type NavBadge = {
  text: string;
  tone: "error" | "tertiary" | "primary";
};

export type NavItem = {
  label: string;
  href: string;
  icon: string;
  badge?: NavBadge;
  /** Matches the reference screens' data-path attribute. */
  path: string;
  /** The page reads `?workspace=<slug>`; the shell appends the active one. */
  workspaceScoped?: true;
};

/**
 * The six surfaces a reviewer needs. Everything else (alerts, ingestion,
 * artifact graph, evaluation, workspaces) is reachable from the surface that
 * owns it or from settings, rather than competing for a rail row.
 */
export const primaryNav: NavItem[] = [
  { label: "Overview", href: "/", icon: "space_dashboard", path: "dashboard" },
  { label: "Conflicts", href: "/conflicts", icon: "inbox", path: "conflict-inbox" },
  { label: "Evidence", href: "/graph", icon: "account_tree", path: "graph-explorer" },
  { label: "Rules", href: "/policies", icon: "rule", path: "policy-configuration" },
  { label: "Activity", href: "/activity", icon: "history", path: "activity-feed" },
  { label: "Audit", href: "/audit", icon: "fact_check", path: "audit-trail" },
];

/**
 * Secondary surfaces stay reachable, but behind a collapsed "More" group so
 * they never compete with the six decision surfaces. Nothing is removed.
 */
export const secondaryNav: NavItem[] = [
  { label: "Conflict Alerts", href: "/alerts", icon: "notifications_active", path: "conflict-alerts" },
  { label: "Inkling Chat", href: "/chat", icon: "chat", path: "inkling-chat" },
  { label: "Link Management", href: "/links", icon: "link", path: "link-management" },
  { label: "Artifact Graph", href: "/graph/artifacts", icon: "hub", path: "artifact-graph" },
  { label: "Search", href: "/search", icon: "search", path: "search" },
  { label: "Ingestion", href: "/ingest", icon: "input", path: "ingestion" },
  { label: "Evaluation", href: "/evaluation", icon: "monitoring", path: "evaluation" },
  { label: "Workspaces", href: "/workspaces", icon: "groups", path: "workspaces" },
];

export const settingsNav: NavItem[] = [
  { label: "Settings", href: "/settings/workspace", icon: "settings", path: "settings", workspaceScoped: true },
  { label: "Provider Apps", href: "/settings/integrations", icon: "key", path: "provider-app-registrations", workspaceScoped: true },
  { label: "Slack Delivery", href: "/settings/slack", icon: "chat", path: "slack-configuration" },
];

export const navGroups: Array<{ label?: string; items: NavItem[]; collapsible?: boolean }> = [
  { label: "Workspace", items: primaryNav },
  { label: "More", items: secondaryNav, collapsible: true },
];

/** The link target for `item` while `slug` is the active workspace. */
export function navHref(item: NavItem, slug: string | null): string {
  return item.workspaceScoped && slug ? `${item.href}?workspace=${encodeURIComponent(slug)}` : item.href;
}

/**
 * Longest-prefix match so `/graph/artifacts` activates Evidence rather than
 * nothing, and `/conflicts/<id>` activates Conflicts rather than nothing.
 */
export function activeHref(pathname: string, items: NavItem[]): string | null {
  let best: { href: string; len: number } | null = null;
  for (const item of items) {
    const match =
      item.href === "/"
        ? pathname === "/"
        : pathname === item.href || pathname.startsWith(`${item.href}/`);
    if (match && (!best || item.href.length > best.len)) {
      best = { href: item.href, len: item.href.length };
    }
  }
  return best?.href ?? null;
}
