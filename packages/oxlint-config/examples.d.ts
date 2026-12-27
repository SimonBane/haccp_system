/** Lints each source as if it were at that path in the workspace; returns one "path: message help" per finding of our own rules. */
export function lintExamples(
  workspaceDir: string,
  examples: [path: string, source: string, ...rest: unknown[]][],
): string[];
