// nightglass: which project an agent works on, for the Board's Projects view (projectui.js draws it). A project is a git
// repository: its worktrees and subfolders count as it, and so do its clones on other machines, by the address of
// `origin`. A folder outside git is a project of its own. Pure but for pollProjects; tests: scripts/check-projects.mjs.
import { exec, machines, shared, setShared } from "herdr";
import { windowHidden } from "./lib.js";
import { onArg, mkey } from "./data.js";

// { ["machine|folder"]: { at, common, top, remote } }, null parts outside git. Kept, so the view opens grouped.
export const PROJECTS_KEY = "nightglass.projects";
const FRESH = 10 * 60000, RETRY = 30000, KEEP = 200;
const SEP = "\u001e";
// One record per folder, in the order asked: git's shared folder, the checkout's top folder, origin's address.
const SCRIPT = `for d; do printf '\\036'; [ -d "$d" ] || continue; git -C "$d" rev-parse --path-format=absolute --git-common-dir --show-toplevel 2>/dev/null && git -C "$d" config --get remote.origin.url; done; true`;

const trim = (p) => p.replace(/(.)[\\/]+$/, "$1");
const base = (p) => trim(p).split(/[\\/]/).pop() || p;
const keyOf = (machine, dir) => `${machine}|${dir}`;
// "github.com/owner/name" for every way to write it. A login in the address is dropped: this is stored.
export function remoteKey(url) {
  const m = /^(?:[a-z][a-z+]*:\/\/)?(?:[^@/]*@)?([^:/]+)(?::\d+(?=\/))?[:/]+(.+?)(?:\.git)?\/*$/i.exec(url.trim());
  return m && !/^(?:[/.~]|file:)/i.test(url.trim()) ? `${m[1]}/${m[2]}`.toLowerCase() : null;
}
export function parseProjects(stdout, dirs) {
  const recs = stdout.split(SEP).slice(1);
  return dirs.map((_, i) => {
    const [common, top, remote] = (recs[i] ?? "").split("\n").map(s => s.trim());
    return common && top ? { common, top, remote: remote ? remoteKey(remote) : null } : { common: null, top: null, remote: null };
  });
}

// -> { key, name, root, where }: `root` the project's main folder on this machine, `where` the place inside it (another
// worktree's folder, a subfolder), "" at the root. `info` is not read yet or outside git: the folder itself.
export function projectOf(machine, dir, info) {
  if (!dir) return { key: "?", name: "No folder", root: null, where: "" };
  const d = trim(dir);
  if (!info?.common) return { key: keyOf(machine, d), name: /^\/(?:home|Users)\/[^/]+$|^\/root$/.test(d) ? "~" : base(d), root: d, where: "" };
  const main = /[\\/]\.git$/.test(info.common) ? info.common.slice(0, -5) : info.common.replace(/\.git$/, "");
  const inside = d.startsWith(info.top) ? d.slice(info.top.length).replace(/^[\\/]+/, "") : "";
  return { key: info.remote ?? keyOf(machine, info.common), git: true, name: info.remote ? base(info.remote) : base(main), root: main,
    where: [info.top !== main ? base(info.top) : "", inside].filter(Boolean).join("/") };
}

const ORDER = ["waiting", "working", "done", "idle"];
// The agents by project, the one with most agents first, then by name. In a project: who needs you first, the others in the
// order of their terminals (`rows`), so that a tile moves only when its agent starts or stops waiting. `cols`: data.js
// boardColumns.
export function projectGroups(cols, known, rows = []) {
  const by = new Map(), place = new Map(rows.map((r, i) => [r.address, i]));
  for (const k of ORDER) for (const r of cols[k]) {
    const p = projectOf(r.machine, r.dir, known?.[keyOf(r.machine, r.dir)]);
    if (!by.has(p.key)) by.set(p.key, { key: p.key, name: p.name, roots: [], rows: [], count: { waiting: 0, working: 0, done: 0, idle: 0 } });
    const g = by.get(p.key);
    if (p.root && !g.roots.some(x => x.machine === r.machine && x.root === p.root)) g.roots.push({ machine: r.machine, root: p.root, git: !!p.git });
    g.rows.push({ r, k, where: p.where, root: p.root });
    g.count[k]++;
  }
  const late = (x) => x.k === "waiting" ? 0 : 1, last = (g) => g.key === "?" ? 1 : 0;
  for (const g of by.values()) g.rows.sort((a, b) => late(a) - late(b) || (place.get(a.r.address) ?? 0) - (place.get(b.r.address) ?? 0));
  return [...by.values()].sort((a, b) => last(a) - last(b) || b.rows.length - a.rows.length
    || a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || a.key.localeCompare(b.key));
}

// Where everything stands, in px: a panel per project with its agents' tiles, filling `w` x `h`; small projects share a
// row. It tries each number of tiles beside each other and takes the one whose tiles come nearest a screen's shape. A page
// too full for tiles of TILE.minH gets taller than `h` and scrolls.
export const TILE = { minW: 340, maxW: 1000, minH: 196, maxH: 460, gap: 8, pad: 8, head: 46 };
export function tileLayout(sizes, w, h) {
  const { minW, maxW, minH, maxH, gap, pad, head } = TILE;
  const plan = (cols) => {
    const shelves = []; // [{ rows, items: [{ i, per: tiles in each row }] }]
    sizes.forEach((n, i) => {
      const rows = Math.ceil(n / cols), per = Array.from({ length: rows }, (_, r) => Math.floor(n / rows) + (r < n % rows ? 1 : 0));
      const used = (s) => s.items.reduce((a, x) => a + x.per[0], 0);
      const room = rows === 1 ? shelves.find(s => s.rows === 1 && used(s) + n <= cols) : null;
      if (room) room.items.push({ i, per }); else shelves.push({ rows, items: [{ i, per }] });
    });
    for (const s of shelves) {
      const units = s.items.reduce((a, x) => a + x.per[0], 0);
      const fixed = (s.items.length - 1) * gap + s.items.reduce((a, x) => a + (x.per[0] - 1) * gap + 2 * pad, 0);
      s.unit = Math.min(maxW, (w - fixed) / units);
    }
    const rows = shelves.reduce((a, s) => a + s.rows, 0);
    const chrome = shelves.reduce((a, s) => a + head + pad + (s.rows - 1) * gap, 0) + (shelves.length - 1) * gap;
    const fit = (h - chrome) / Math.max(1, rows);
    return { shelves, fit, score: Math.min(Math.min(...shelves.map(s => s.unit)) / 600, fit / 300) };
  };
  if (!sizes.length) return { height: 0, panels: [] };
  const most = Math.max(1, Math.min(6, Math.floor((w - 2 * pad + gap) / (minW + gap))));
  let best = null;
  for (let c = 1; c <= most; c++) { const p = plan(c); if (!best || p.score > best.score + 1e-9) best = p; }
  const th = Math.floor(Math.max(minH, Math.min(maxH, best.fit)));
  const panels = [];
  let y = 0;
  for (const s of best.shelves) {
    let x = 0;
    const height = head + pad + s.rows * th + (s.rows - 1) * gap;
    for (const it of s.items) {
      const width = it.per[0] * s.unit + (it.per[0] - 1) * gap + 2 * pad;
      const tiles = [];
      it.per.forEach((n, r) => { // a shorter row's tiles are wider, so no row ends in a hole
        const tw = (width - 2 * pad - (n - 1) * gap) / n;
        for (let c = 0; c < n; c++) tiles.push({ x: x + pad + c * (tw + gap), y: y + head + r * (th + gap), w: tw, h: th });
      });
      panels[it.i] = { x, y, w: width, h: height, tiles };
      x += width + gap;
    }
    y += height + gap;
  }
  return { height: y - gap, panels };
}

// ---- what git says about a project's folders: branch, worktrees, changed files, today's commits ----
const FACTS = `since=$1; shift; for d; do printf '\\036'; cd "$d" 2>/dev/null || continue; git branch --show-current 2>/dev/null; printf '\\037'; git worktree list --porcelain 2>/dev/null | grep -c '^worktree '; printf '\\037'; git --no-optional-locks status --porcelain 2>/dev/null | wc -l; printf '\\037'; git log --all --since="@$since" --format='%h %ct' 2>/dev/null | head -n 1000; done; true`;
export function parseFacts(stdout, roots) {
  const recs = stdout.split(SEP).slice(1);
  return roots.map((_, i) => {
    const [branch, trees, changed, log] = (recs[i] ?? "").split("\u001f");
    if (log === undefined) return null;
    return { branch: branch.trim(), trees: Math.max(0, (Number(trees) || 0) - 1), changed: Number(changed) || 0,
      commits: log.trim().split("\n").filter(Boolean).map(l => l.split(" ")).map(([h, t]) => [h, Number(t) * 1000]) };
  });
}
export const midnight = (now) => new Date(now).setHours(0, 0, 0, 0);
// A project's folders added up; a commit that several clones have counts once. `hours`: today's commits by hour, to now.
export function factsOf(roots, facts, now) {
  const got = roots.map(x => facts?.[keyOf(x.machine, x.root)]).filter(Boolean);
  if (!got.length) return null;
  const start = midnight(now), hours = Array(new Date(now).getHours() + 1).fill(0);
  const seen = new Map(got.flatMap(f => f.commits).filter(([, t]) => t >= start));
  for (const t of seen.values()) hours[Math.min(hours.length - 1, new Date(t).getHours())]++;
  const sum = (f) => got.reduce((a, x) => a + f(x), 0);
  return { branch: got.length === 1 ? got[0].branch : "", trees: sum(x => x.trees), changed: sum(x => x.changed), commits: seen.size, hours };
}

// Reads them into view.facts, each folder at most once a minute; one call per machine.
export function pollFacts(view, cx, groups) {
  if (windowHidden()) return;
  const now = Date.now(), asked = view.factsAsked ??= {}, want = new Map();
  for (const { machine, root } of groups.flatMap(g => g.roots.filter(x => x.git))) {
    if (now - (asked[keyOf(machine, root)] ?? 0) < 60000) continue;
    asked[keyOf(machine, root)] = now;
    want.set(machine, [...(want.get(machine) ?? []), root]);
  }
  for (const [machine, roots] of want) cx.spawn(async (cx) => {
    try {
      const res = await exec("sh", ["-c", FACTS, "sh", String(Math.floor(midnight(now) / 1000)), ...roots], { on: onArg(machine), timeout: 20000 });
      if (res.code !== 0) return;
      const facts = { ...view.facts };
      parseFacts(res.stdout, roots).forEach((f, i) => { if (f) facts[keyOf(machine, roots[i])] = f; });
      view.facts = facts;
      cx.notify();
    } catch { /* no answer: the numbers stay as they were, the next try is in a minute */ }
  });
}

// Asks git, on each agent's own machine, about the folders not known yet (or known for 10 minutes); one call per machine.
const busy = new Set(), tried = new Map();
export function pollProjects(cx, rows) {
  if (windowHidden()) return;
  const now = Date.now(), known = shared(PROJECTS_KEY) ?? {}, want = new Map();
  for (const r of rows) {
    if (!r.agent || !r.dir || r.kind === "offline" || busy.has(r.machine)) continue;
    const key = keyOf(r.machine, r.dir);
    if (now - (known[key]?.at ?? 0) < FRESH || now - (tried.get(key) ?? 0) < RETRY) continue;
    if (!want.has(r.machine)) want.set(r.machine, new Set());
    want.get(r.machine).add(r.dir);
  }
  for (const [machine, set] of want) {
    if (machines().find(m => mkey(m.name) === machine)?.layout !== "ready") continue;
    const dirs = [...set].slice(0, 40);
    for (const d of dirs) tried.set(keyOf(machine, d), now);
    busy.add(machine);
    cx.spawn(async (cx) => {
      let got = null;
      try {
        const res = await exec("sh", ["-c", SCRIPT, "sh", ...dirs], { on: onArg(machine), timeout: 15000 });
        if (res.code === 0) got = parseProjects(res.stdout, dirs);
      } catch { got = null; } // no answer: the folder itself stands in, and the next try is in 30 s
      busy.delete(machine);
      if (!got) return;
      const next = { ...(shared(PROJECTS_KEY) ?? {}) }, at = Date.now();
      dirs.forEach((d, i) => { next[keyOf(machine, d)] = { at, ...got[i] }; });
      const keys = Object.keys(next);
      if (keys.length > KEEP) for (const k of keys.sort((a, b) => next[a].at - next[b].at).slice(0, keys.length - KEEP)) delete next[k];
      setShared(PROJECTS_KEY, next);
      cx.notify();
    });
  }
}
