import { isWindows } from "./lib/platform.ts";

export type WorkspaceFile = { path: string; relativePath: string };
export type QuickOpenFile = WorkspaceFile & { name: string };

export function quickOpenMatches(files: readonly WorkspaceFile[], query: string): QuickOpenFile[] {
  return quickOpenResults(files, query, Infinity).results;
}

export function quickOpenResults(files: readonly WorkspaceFile[], query: string, limit: number) {
  const windows = isWindows();
  const needle = (windows ? query.replace(/\\/g, "/") : query).trim().toLowerCase();
  const exact: QuickOpenFile[] = [];
  const prefix: QuickOpenFile[] = [];
  const filename: QuickOpenFile[] = [];
  const paths: QuickOpenFile[] = [];
  let total = 0;

  for (const file of files) {
    if (!needle && total === limit) return { results: prefix, total: files.length };
    const relativePath = windows ? file.relativePath.replace(/\\/g, "/") : file.relativePath;
    const name = relativePath.slice(relativePath.lastIndexOf("/") + 1);
    const lowerName = name.toLowerCase();
    const group = lowerName === needle ? exact
      : lowerName.startsWith(needle) ? prefix
      : lowerName.includes(needle) ? filename
      : relativePath.toLowerCase().includes(needle) ? paths : null;
    if (!group) continue;
    total++;
    // A later exact match can outrank an earlier prefix or path match.
    if (group.length < limit) group.push({ path: file.path, relativePath, name });
  }

  return { results: exact.concat(prefix, filename, paths).slice(0, limit), total };
}
