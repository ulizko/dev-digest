export const ROLE_ORDER = ["core", "tests", "wiring", "docs", "boilerplate"] as const;
export type Role = (typeof ROLE_ORDER)[number];

export const ROLE_META = {
  core: { color: "var(--accent)", labelKey: "coreLabel", descKey: "coreDesc", defaultOpen: true },
  tests: { color: "var(--ok)", labelKey: "testsLabel", descKey: "testsDesc", defaultOpen: true },
  wiring: { color: "var(--warn)", labelKey: "wiringLabel", descKey: "wiringDesc", defaultOpen: true },
  docs: { color: "var(--text-secondary)", labelKey: "docsLabel", descKey: "docsDesc", defaultOpen: false },
  boilerplate: { color: "var(--stale)", labelKey: "boilerplateLabel", descKey: "boilerplateDesc", defaultOpen: false },
} as const;
