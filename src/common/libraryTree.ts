import type { LibraryEntry } from './types';

export interface TreeNode {
  name: string;
  lowerName: string;
  /** Path relative to the library root, using "/" separators; empty for the root */
  path: string;
  isDir: boolean;
  children: TreeNode[];
  entry: LibraryEntry | null;
}

export interface TreeRow {
  node: TreeNode;
  depth: number;
  expanded: boolean;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function compareNodes(a: TreeNode, b: TreeNode): number {
  if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
  return collator.compare(a.name, b.name);
}

function sortTree(node: TreeNode): void {
  node.children.sort(compareNodes);
  for (const child of node.children) {
    if (child.isDir) sortTree(child);
  }
}

/** Builds a sorted folder tree containing only the folders that lead to a listed file. */
export function buildTree(entries: readonly LibraryEntry[]): TreeNode {
  const root: TreeNode = {
    name: '',
    lowerName: '',
    path: '',
    isDir: true,
    children: [],
    entry: null,
  };
  const dirs = new Map<string, TreeNode>([['', root]]);

  for (const entry of entries) {
    const parts = entry.path.split('/');
    let parent = root;
    let prefix = '';
    for (let i = 0; i < parts.length - 1; i++) {
      prefix = prefix ? `${prefix}/${parts[i]}` : parts[i];
      let dir = dirs.get(prefix);
      if (!dir) {
        dir = {
          name: parts[i],
          lowerName: parts[i].toLowerCase(),
          path: prefix,
          isDir: true,
          children: [],
          entry: null,
        };
        dirs.set(prefix, dir);
        parent.children.push(dir);
      }
      parent = dir;
    }
    const name = parts[parts.length - 1];
    parent.children.push({
      name,
      lowerName: name.toLowerCase(),
      path: entry.path,
      isDir: false,
      children: [],
      entry,
    });
  }

  sortTree(root);
  return root;
}

/**
 * Returns the paths of every file whose name contains all whitespace-separated terms of
 * `query`, together with the folders leading to them. Returns null for an empty query.
 */
export function filterTree(root: TreeNode, query: string): Set<string> | null {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return null;

  const visible = new Set<string>();
  const visit = (node: TreeNode): boolean => {
    if (!node.isDir) {
      const hit = terms.every((t) => node.lowerName.includes(t));
      if (hit) visible.add(node.path);
      return hit;
    }
    let any = false;
    for (const child of node.children) {
      if (visit(child)) any = true;
    }
    if (any) visible.add(node.path);
    return any;
  };
  visit(root);
  return visible;
}

/**
 * Flattens the tree into the rows currently on screen. While a filter is active every
 * folder on the way to a match is shown open regardless of `expanded`.
 */
export function flattenTree(
  root: TreeNode,
  expanded: ReadonlySet<string>,
  visible: ReadonlySet<string> | null,
): TreeRow[] {
  const rows: TreeRow[] = [];
  const walk = (node: TreeNode, depth: number) => {
    for (const child of node.children) {
      if (visible && !visible.has(child.path)) continue;
      if (!child.isDir) {
        rows.push({ node: child, depth, expanded: false });
        continue;
      }
      const open = visible !== null || expanded.has(child.path);
      rows.push({ node: child, depth, expanded: open });
      if (open) walk(child, depth + 1);
    }
  };
  walk(root, 0);
  return rows;
}

/** Folder paths that lead to `path`, outermost first. */
export function ancestorDirs(path: string): string[] {
  const parts = path.split('/').slice(0, -1);
  const out: string[] = [];
  let prefix = '';
  for (const part of parts) {
    prefix = prefix ? `${prefix}/${part}` : part;
    out.push(prefix);
  }
  return out;
}
