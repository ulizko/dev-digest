/* diff-viewer — unified-diff viewer with optional inline GitHub comments and review findings.
   Public surface: DiffViewer, the DiffCommentApi / DiffFindingApi contracts, and the
   diff styles (diffStyles, chevronFor) that surrounding diff chrome reuses. */
export { DiffViewer } from "./DiffViewer";
export type { DiffTarget } from "./helpers";
export type { DiffCommentApi } from "./comments";
export { s as diffStyles, chevronFor } from "./styles";
export type { DiffFindingApi } from "./findings";
