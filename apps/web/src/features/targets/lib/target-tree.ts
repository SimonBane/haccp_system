import { TARGET_KIND, type TargetResponse } from "@haccp/shared";

type AreaNode = {
  area: TargetResponse;
  equipment: TargetResponse[];
  /** Parts of the room itself (walls, floor); they never exist outside an area. */
  components: TargetResponse[];
  areas: AreaNode[];
};

export type TargetTree = {
  areas: AreaNode[];
  /** Equipment placed in no area. */
  loose: TargetResponse[];
};

export type TargetListRow = {
  target: TargetResponse;
  depth: number;
  /** Set in the flat Equipment view, where nesting no longer shows the room. */
  roomName?: string;
};

export type TargetFilter = "all" | "equipment" | "area";

type TreeEntry = { target: TargetResponse; node?: AreaNode };

function byName(a: TargetResponse, b: TargetResponse): number {
  return a.name.localeCompare(b.name);
}

/** Areas own their equipment, components and sub-areas; a parent that is missing or not an area leaves the item at the top. */
export function buildTargetTree(items: readonly TargetResponse[]): TargetTree {
  const areas = new Map(
    items
      .filter((item) => item.kind === TARGET_KIND.AREA)
      .map((area): [string, AreaNode] => [
        area.id,
        { area, equipment: [], components: [], areas: [] },
      ]),
  );
  const roots: AreaNode[] = [];
  const loose: TargetResponse[] = [];

  for (const item of [...items].sort(byName)) {
    const parent = item.parentId ? areas.get(item.parentId) : undefined;
    if (item.kind === TARGET_KIND.AREA) {
      const node = areas.get(item.id)!;
      if (parent) parent.areas.push(node);
      else roots.push(node);
    } else if (parent && item.kind === TARGET_KIND.COMPONENT) {
      parent.components.push(item);
    } else if (parent) {
      parent.equipment.push(item);
    } else {
      loose.push(item);
    }
  }

  return { areas: roots, loose };
}

function matches(item: TargetResponse, needle: string) {
  return needle === "" || item.name.toLocaleLowerCase().includes(needle);
}

/** Keeps an area when it, or anything inside it, matches; a matching area keeps all its contents. */
export function filterTargetTree(tree: TargetTree, query: string): TargetTree {
  const needle = query.trim().toLocaleLowerCase();
  if (needle === "") return tree;

  function filterNode(node: AreaNode): AreaNode | null {
    if (matches(node.area, needle)) return node;
    const areas = node.areas.flatMap((child) => filterNode(child) ?? []);
    const equipment = node.equipment.filter((item) => matches(item, needle));
    const components = node.components.filter((item) => matches(item, needle));
    return areas.length > 0 || equipment.length > 0 || components.length > 0
      ? { area: node.area, equipment, components, areas }
      : null;
  }

  return {
    areas: tree.areas.flatMap((node) => filterNode(node) ?? []),
    loose: tree.loose.filter((item) => matches(item, needle)),
  };
}

function sortEntries(entries: TreeEntry[]): TreeEntry[] {
  return entries.sort((a, b) => byName(a.target, b.target));
}

// A room's parts are summarized on its own row, so only what stands in it opens below.
function childEntries(node: AreaNode, filter: TargetFilter): TreeEntry[] {
  return sortEntries([
    ...node.areas.map((child) => ({ target: child.area, node: child })),
    ...(filter === "area" ? [] : node.equipment.map((target) => ({ target }))),
  ]);
}

function equipmentRows(
  items: readonly TargetResponse[],
  needle: string,
): TargetListRow[] {
  const areaNames = new Map(
    items
      .filter((item) => item.kind === TARGET_KIND.AREA)
      .map((area) => [area.id, area.name]),
  );
  return items
    .filter(
      (item) => item.kind === TARGET_KIND.EQUIPMENT && matches(item, needle),
    )
    .sort(byName)
    .map((target) => ({
      target,
      depth: 0,
      roomName: target.parentId ? areaNames.get(target.parentId) : undefined,
    }));
}

/** All: rooms with their contents, then equipment in no room. Equipment: every piece, flat. Areas: rooms only. */
export function buildTargetRows(
  items: readonly TargetResponse[],
  options: {
    query: string;
    isOpen: (areaId: string) => boolean;
    filter?: TargetFilter;
  },
): TargetListRow[] {
  const filter = options.filter ?? "all";
  const needle = options.query.trim().toLocaleLowerCase();
  if (filter === "equipment") return equipmentRows(items, needle);

  // Searching opens every area so a match is never hidden in a collapsed one.
  const searching = needle !== "";
  const scope =
    filter === "area"
      ? items.filter((item) => item.kind !== TARGET_KIND.EQUIPMENT)
      : items;
  const tree = filterTargetTree(buildTargetTree(scope), needle);
  const rows: TargetListRow[] = [];

  const walk = (entries: TreeEntry[], depth: number) => {
    for (const { target, node } of entries) {
      rows.push({ target, depth });
      if (node && (searching || options.isOpen(target.id))) {
        walk(childEntries(node, filter), depth + 1);
      }
    }
  };

  walk(sortEntries(tree.areas.map((node) => ({ target: node.area, node }))), 0);

  for (const target of [...tree.loose].sort(byName)) {
    rows.push({ target, depth: 0 });
  }
  return rows;
}

/** Areas with something to open under the filter — the only ones with a chevron. */
export function expandableAreaIds(
  items: readonly TargetResponse[],
  filter: TargetFilter = "all",
): Set<string> {
  if (filter === "equipment") return new Set();
  const areaIds = new Set(
    items
      .filter((item) => item.kind === TARGET_KIND.AREA)
      .map((item) => item.id),
  );
  const opens = (item: TargetResponse) =>
    filter === "area"
      ? item.kind === TARGET_KIND.AREA
      : item.kind !== TARGET_KIND.COMPONENT;
  return new Set(
    items.flatMap((item) =>
      item.parentId && areaIds.has(item.parentId) && opens(item)
        ? [item.parentId]
        : [],
    ),
  );
}

/** The selection actions act on: an item search or a closed area hides is never touched unseen. */
export function visibleSelection(
  selected: ReadonlySet<string>,
  rows: readonly TargetListRow[],
): Set<string> {
  return new Set(
    rows.flatMap((row) => (selected.has(row.target.id) ? [row.target.id] : [])),
  );
}

// Only rows on screen count: an open area inside a closed one looks closed.
export function anyAreaOpen(
  rows: readonly TargetListRow[],
  expandable: ReadonlySet<string>,
  isOpen: (areaId: string) => boolean,
): boolean {
  return rows.some(
    (row) => expandable.has(row.target.id) && isOpen(row.target.id),
  );
}

/** Ids of `areaId` and every area nested inside it — an area cannot move into any of them. */
export function areaWithDescendants(
  items: readonly TargetResponse[],
  areaId: string,
): Set<string> {
  const ids = new Set([areaId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const item of items) {
      if (item.parentId && ids.has(item.parentId) && !ids.has(item.id)) {
        ids.add(item.id);
        grew = true;
      }
    }
  }
  return ids;
}

/** Areas in tree order with their nesting depth, for the area pickers. */
export function flattenAreas(
  tree: TargetTree,
): { area: TargetResponse; depth: number }[] {
  const result: { area: TargetResponse; depth: number }[] = [];
  const walk = (nodes: AreaNode[], depth: number) => {
    for (const node of nodes) {
      result.push({ area: node.area, depth });
      walk(node.areas, depth + 1);
    }
  };
  walk(tree.areas, 0);
  return result;
}

/** Areas the selection can move into: never a selected area or anything nested inside one. */
export function moveDestinations(
  items: readonly TargetResponse[],
  selected: ReadonlySet<string>,
): { area: TargetResponse; depth: number }[] {
  const blocked = new Set<string>();
  for (const item of items) {
    if (item.kind === TARGET_KIND.AREA && selected.has(item.id)) {
      for (const id of areaWithDescendants(items, item.id)) blocked.add(id);
    }
  }
  return flattenAreas(buildTargetTree(items)).filter(
    ({ area }) => !blocked.has(area.id),
  );
}

/** The API refuses to delete an area that still holds items: children go first, and an area keeping anything unselected stays. */
export function planDeletion(
  items: readonly TargetResponse[],
  selected: ReadonlySet<string>,
): { waves: TargetResponse[][]; kept: TargetResponse[] } {
  const byId = new Map(items.map((item) => [item.id, item]));
  const children = new Map<string, TargetResponse[]>();
  for (const item of items) {
    if (!item.parentId) continue;
    children.set(item.parentId, [...(children.get(item.parentId) ?? []), item]);
  }

  const keeps = new Map<string, boolean>();
  const keepsSomething = (id: string): boolean => {
    const known = keeps.get(id);
    if (known !== undefined) return known;
    const result = (children.get(id) ?? []).some(
      (child) => !selected.has(child.id) || keepsSomething(child.id),
    );
    keeps.set(id, result);
    return result;
  };

  const depthOf = (item: TargetResponse) => {
    let depth = 0;
    let parent = item.parentId ? byId.get(item.parentId) : undefined;
    while (parent) {
      depth += 1;
      parent = parent.parentId ? byId.get(parent.parentId) : undefined;
    }
    return depth;
  };

  const chosen = items.filter((item) => selected.has(item.id));
  const kept = chosen.filter((item) => keepsSomething(item.id));
  const deletable = chosen.filter((item) => !keepsSomething(item.id));

  const byDepth = new Map<number, TargetResponse[]>();
  for (const item of deletable) {
    const depth = depthOf(item);
    byDepth.set(depth, [...(byDepth.get(depth) ?? []), item]);
  }
  const waves = [...byDepth.entries()]
    .sort(([a], [b]) => b - a)
    .map(([, wave]) => wave);

  return { waves, kept };
}

export type AreaSummary = {
  /** The room's own parts (walls, floor), by name. */
  parts: TargetResponse[];
  /** Equipment and rooms standing in it. */
  inside: number;
};

/** Built from every item, so a filtered view still names all of a room's parts. */
export function summarizeAreas(
  items: readonly TargetResponse[],
): Map<string, AreaSummary> {
  const summaries = new Map<string, AreaSummary>(
    items
      .filter((item) => item.kind === TARGET_KIND.AREA)
      .map((area) => [area.id, { parts: [], inside: 0 }]),
  );
  for (const item of [...items].sort(byName)) {
    const summary = item.parentId ? summaries.get(item.parentId) : undefined;
    if (!summary) continue;
    if (item.kind === TARGET_KIND.COMPONENT) summary.parts.push(item);
    else summary.inside += 1;
  }
  return summaries;
}

/** Parts belong to their room, so deleting a room takes its parts too. */
export function withParts(
  items: readonly TargetResponse[],
  ids: ReadonlySet<string>,
): Set<string> {
  const result = new Set(ids);
  for (const item of items) {
    if (
      item.kind === TARGET_KIND.COMPONENT &&
      item.parentId &&
      ids.has(item.parentId)
    ) {
      result.add(item.id);
    }
  }
  return result;
}
