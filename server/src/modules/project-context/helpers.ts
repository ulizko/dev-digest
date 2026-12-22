/** The innermost search folder of a `.md` path, or null when it is not a document. */
export function documentType(path: string, folders: readonly string[]): string | null {
  if (!path.endsWith('.md')) return null;
  const parents = path.split('/').slice(0, -1).reverse();
  return parents.find((segment) => folders.includes(segment)) ?? null;
}

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}
