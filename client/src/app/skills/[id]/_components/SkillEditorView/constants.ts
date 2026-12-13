import type { IconName } from "@devdigest/ui";

export const TABS: readonly { key: string; icon: IconName }[] = [
  { key: "config", icon: "Settings" },
  { key: "preview", icon: "Eye" },
  { key: "versioning", icon: "History" },
];
