// Tests for the Board's Projects view (mods/nightglass/projects.js, screens.js, history.js), no Herdr needed:
// node scripts/check-projects.mjs
// The git part runs the mod's own script on real repositories in a temporary folder.
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const MOD = join(dirname(fileURLToPath(import.meta.url)), "../mods/nightglass");
let fails = 0;
const eq = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) console.log("ok  ", name);
  else { fails++; console.log("FAIL", name, "\n  got ", g, "\n  want", w); }
};

const dir = realpathSync(mkdtempSync(join(tmpdir(), "ng-projects-")));
try {
  const state = {}, calls = [];
  globalThis.__t = { state, calls, reads: [] };
  writeFileSync(join(dir, "herdr.mjs"), `import { execFileSync } from "node:child_process";
const { state, calls } = globalThis.__t;
export const exec = async (cmd, args, o) => { calls.push({ on: o.on, dirs: args.slice(3) }); if (o.on === "down") throw new Error("unreachable"); return { code: 0, stdout: execFileSync(cmd, args, { encoding: "utf8" }) }; };
export const machines = () => [{ name: null, layout: "ready" }, { name: "desk", layout: "ready" }, { name: "down", layout: "ready" }];
export const hc = async ([, a]) => { globalThis.__t.reads.push(a); return { code: 0, stdout: "● Says " + a }; };
export const shared = (k) => state[k], setShared = (k, v) => { state[k] = v; };
`);
  writeFileSync(join(dir, "lib.mjs"), "export const windowHidden = () => false;\n");
  const src = (f) => readFileSync(join(MOD, f), "utf8");
  writeFileSync(join(dir, "data.mjs"), `export const mkey = (n) => n ?? "@local", onArg = (k) => k === "@local" ? null : k;
${/^const ANSI_RE.*$/m.exec(src("data.js"))[0]}
${/^export function pickQuestion[^]*?^}/m.exec(src("data.js"))[0]}
`);
  for (const f of ["projects", "screens", "history"]) writeFileSync(join(dir, `${f}.mjs`), src(`${f}.js`).replace(/from "(?:\.\/)?(herdr|lib|data)(?:\.js)?"/g, 'from "./$1.mjs"'));
  const load = (f) => import(pathToFileURL(join(dir, `${f}.mjs`)));
  const { remoteKey, projectOf, projectGroups, tileLayout, TILE, pollProjects, PROJECTS_KEY, pollFacts, parseFacts, factsOf } = await load("projects");
  const { readScreen, pollScreens } = await load("screens");
  const { noteStatuses, stripOf, SPAN } = await load("history");

  eq("one address, however it is written, without its login", ["https://github.com/Ann/App.git", "git@github.com:Ann/App.git", "ssh://git@github.com:22/ann/app", "https://ann:secret@github.com/ann/app/", "/srv/git/app.git", "../app"].map(remoteKey),
    ["github.com/ann/app", "github.com/ann/app", "github.com/ann/app", "github.com/ann/app", null, null]);

  const git = (cwd, ...a) => execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@t", ...a], { stdio: "pipe" });
  const app = join(dir, "my app"), wt = join(dir, "app-wt-login"), notes = join(dir, "notes"), solo = join(dir, "solo");
  for (const d of [join(app, "src/ui"), notes, solo]) mkdirSync(d, { recursive: true });
  git(app, "init", "-q"); git(app, "commit", "-q", "--allow-empty", "-m", "x"); git(app, "remote", "add", "origin", "https://u:pw@github.com/Ann/App.git");
  git(app, "worktree", "add", "-q", "-b", "login", wt); git(solo, "init", "-q");

  const row = (n, dir, o) => ({ address: `t${n}`, agent: true, machine: "@local", kind: "working", dir, ...o });
  const rows = [row(1, app), row(2, wt), row(3, join(app, "src/ui")), row(4, notes), row(5, solo), row(6, join(dir, "gone")), row(7, null), row(8, "/x/app", { machine: "down" }), row(9, app, { agent: false }), row(10, "/y", { kind: "offline", machine: "desk" })];
  const waits = [], cx = { spawn: (f) => waits.push(f({ notify() {} })), notify() {} };
  pollProjects(cx, rows); pollProjects(cx, rows);
  await Promise.all(waits);
  pollProjects(cx, rows); await Promise.all(waits);
  eq("each machine asked once about its agents' folders, an unreachable one not again at once", calls.map(c => [c.on, c.dirs.length]), [[null, 6], ["down", 1]]);
  const known = state[PROJECTS_KEY];
  eq("no login is stored", JSON.stringify(known).includes("pw"), false);
  const at = (r) => { const p = projectOf(r.machine, r.dir, known[`${r.machine}|${r.dir}`]); return [p.name, p.where]; };
  eq("the repository, its worktree, a subfolder, a plain folder, a repository without origin, a folder that is gone, none", rows.slice(0, 7).map(at),
    [["app", ""], ["app", "app-wt-login"], ["app", "src/ui"], ["notes", ""], ["solo", ""], ["gone", ""], ["No folder", ""]]);
  eq("not read yet: the folder itself, ~ for a home folder", [["/home/u/x/", null], ["/home/u", null], ["/root", null]].map(([d, i]) => projectOf("desk", d, i).name), ["x", "~", "~"]);

  const other = row(11, "/home/v/code/app", { machine: "desk" });
  known["desk|/home/v/code/app"] = { common: "/home/v/code/app/.git", top: "/home/v/code/app", remote: "github.com/ann/app" };
  const cols = { waiting: [rows[1]], working: [rows[3], other, rows[0]], done: [], idle: [rows[4], rows[6]] };
  const groups = projectGroups(cols, known, [...rows, other]);
  eq("most agents first, then by name, no folder last; clones on two machines are one; who needs you first, the rest as their terminals stand",
    groups.map(g => [g.name, g.rows.map(x => x.r.address), g.roots.length]),
    [["app", ["t2", "t1", "t11"], 2], ["notes", ["t4"], 1], ["solo", ["t5"], 1], ["No folder", ["t7"], 0]]);
  eq("counts by status", groups[0].count, { waiting: 1, working: 2, done: 0, idle: 0 });
  const order = (c) => projectGroups(c, known, [...rows, other]).map(g => g.rows.map(x => x.r.address).join());
  eq("working, done or idle: no tile moves", order({ waiting: [rows[1]], working: [], done: [other, rows[4]], idle: [rows[6], rows[0], rows[3]] }), order(cols));

  // ---- the layout ----
  const inside = (p, w) => p.tiles.every(t => t.x >= p.x && t.y >= p.y + TILE.head && t.x + t.w <= p.x + p.w + 0.01 && t.y + t.h <= p.y + p.h + 0.01) && p.x >= 0 && p.x + p.w <= w + 0.01;
  const apart = (list) => list.every((a, i) => list.every((b, j) => i === j || a.x + a.w <= b.x + 0.01 || b.x + b.w <= a.x + 0.01 || a.y + a.h <= b.y + 0.01 || b.y + b.h <= a.y + 0.01));
  const bad = [];
  for (const sizes of [[1], [2, 1], [6, 2, 1], [7, 5, 3, 3, 1, 1, 1], [1, 1, 1, 1, 1, 1, 1, 1], [23, 4]]) for (const w of [390, 700, 976, 1500, 2272, 3500]) for (const h of [300, 700, 1290]) {
    const l = tileLayout(sizes, w, h);
    if (l.panels.length !== sizes.length || !l.panels.every((p, i) => p.tiles.length === sizes[i] && inside(p, w)) || !apart(l.panels) || !apart(l.panels.flatMap(p => p.tiles))
      || l.panels.some(p => p.tiles.some(t => t.h < TILE.minH || (w > 700 && t.w < TILE.minW - 1)))) bad.push([sizes, w, h]);
  }
  eq("every tile inside its panel, none over another, none too small, at any size", bad, []);
  const full = tileLayout([6, 2, 1], 2272, 1290);
  eq("6, 2 and 1 agents on a big window: 3 + 3, then the small projects side by side, filling it", [full.panels.map(p => new Set(p.tiles.map(t => t.y)).size), full.panels[1].y === full.panels[2].y, full.height > 1280 && full.height <= 1290], [[2, 1, 1], true, true]);
  eq("too many for the window: taller than it", tileLayout([20], 976, 700).height > 700, true);

  // ---- git facts ----
  writeFileSync(join(app, "new.txt"), "x");
  const view = {}, midnight = new Date().setHours(0, 0, 0, 0);
  waits.length = 0; pollFacts(view, cx, groups); pollFacts(view, cx, groups); await Promise.all(waits);
  const f = factsOf(groups.find(g => g.name === "app").roots, view.facts, Date.now());
  eq("changed files, other worktrees and today's commits of the project's own folder", [f.changed, f.trees, f.commits, f.hours.reduce((a, b) => a + b, 0)], [1, 1, 1, 1]);
  const one = parseFacts(`\u001emain\n\u001f1\n\u001f0\n\u001fabc ${midnight / 1000 + 5}\nold ${midnight / 1000 - 5}\n`, ["/a"])[0];
  eq("a commit two clones have counts once, yesterday's not at all", factsOf([{ machine: "a", root: "/a" }, { machine: "b", root: "/a" }], { "a|/a": one, "b|/a": one }, midnight + 3700000), { branch: "", trees: 0, changed: 0, commits: 1, hours: [1, 0] });

  // ---- screens ----
  const rule = "─".repeat(60);
  const claude = readScreen(`  Ran 2 shell commands\n\n● Checking the tests and taking a second emulator for\n  the separators · 1m 45s\n  ⎿  $ gradle-slot --status\n     (ctrl+b to run in background)\n\n✻ Thinking… (37m 25s · still thinking)\n  ⎿  Tip: @Claude in Slack\n     and more of it\n${rule}\n❯\u00a0\n${rule}\n  Opus 5.6 xhigh  ctx 79% 316k/400k · $20.38 · cache ● 96%\n  ⏵⏵ auto mode on`);
  eq("Claude Code: the sentence, the context, no prompt box, tip or status line", [claude.now, claude.ctx, claude.lines.map(l => l.k), claude.lines.at(-1).t],
    ["Checking the tests and taking a second emulator for the separators", 79, ["", "", "say", "", "cmd", "", "busy"], "✻ Thinking… (37m 25s · still thinking)"]);
  eq("a bare count of commands gives way to the sentence before it", readScreen("● Boot works. Now the\n  blur test.\n\n● Running 1 shell command…").now, "Boot works. Now the blur test.");
  const asks = readScreen(`● Two are old.\n${rule}\n Bash command\n   rm old.png\n Do you want to proceed?\n ❯ 1. Yes\n   2. No\n\n Esc to cancel`);
  eq("a quiet session's own summary, over several lines", readScreen("● Yes, that works.\n\n✻ Crunched for 1m 41s\n\n※ recap: Goal: stream agent chats to the phone; nothing is\n  built yet. (turn off in\n  /config)").now, "Stream agent chats to the phone; nothing is built yet.");
  eq("pictures and boxes leave no line", readScreen(`● Look\n╭────╮\n│\u{10EEEE}\u0305\u{10EEEE}│\n╰────╯\n│ kept │`).lines.map(l => l.t), ["● Look", "│ kept │"]);
  eq("Pi marks nothing: its last paragraph", readScreen("Done.\n\n You may not need a model at all:\n these searches work.\n").now, "You may not need a model at all: these searches work.");
  eq("a permission prompt stays whole", [asks.q, asks.lines.map(l => l.t.trim()).slice(-4)], ["Do you want to proceed?", ["❯ 1. Yes", "2. No", "", "Esc to cancel"]]);
  eq("pi's and Codex's context, and none said", [`${rule}\n\n${rule}\n↑180 ↓39k $7.586 19.7%/1.0M (auto)`, "gpt · 62% context left", "I cut 40% of it"].map(s => readScreen(s).ctx), [20, 38, null]);
  eq("an empty screen", readScreen("\n\n"), { lines: [], now: null, ctx: null, q: null });

  const v = {}, who = [row(1, app), row(2, app, { kind: "idle" }), row(3, app, { kind: "offline" }), row(4, app, { agent: false })];
  const poll = async (rows) => { globalThis.__t.reads.length = 0; pollScreens(v, cx, rows); await Promise.all(waits); return [...globalThis.__t.reads]; };
  eq("a working screen is read each time, a quiet one once and when its status changes", [await poll(who), await poll(who), await poll([who[0], { ...who[1], kind: "done" }])], [["t1", "t2"], ["t1"], ["t1", "t2"]]);

  // ---- history ----
  const T = 1.8e12, m = 60000, at2 = (kind, min) => [{ address: "a", agent: true, kind, ms: min * m }];
  let h = noteStatuses({}, at2("working", 30), T);
  eq("the first look knows since when; the same status again changes nothing", [h, noteStatuses(h, at2("working", 31), T + m) === h], [{ a: [["working", T - 30 * m]] }, true]);
  h = noteStatuses(h, at2("waiting", 1), T + 10 * m);
  eq("the strip: shares of 4 hours, up to now", stripOf(h.a, T + 10 * m).map(s => [s.k, Math.round((s.to - s.from) * 240)]), [["working", 39], ["waiting", 1]]);
  eq("the app was closed and the status changed meanwhile: that time is unknown", noteStatuses(h, at2("idle", 5), T + 100 * m, T + 20 * m).a.slice(-2), [["?", T + 20 * m], ["idle", T + 95 * m]]);
  eq("closed, but nothing changed", noteStatuses(h, at2("waiting", 91), T + 100 * m, T + 20 * m) === h, true);
  eq("older than the strip goes, but for the status it starts with", noteStatuses(h, at2("idle", 0), T + 5 * SPAN).a, [["waiting", T + 9 * m], ["idle", T + 5 * SPAN]]);
  eq("a gone agent is dropped once it left the strip", [Object.keys(noteStatuses(h, [], T + m)), Object.keys(noteStatuses(h, [], T + 2 * SPAN))], [["a"], []]);
} finally { rmSync(dir, { recursive: true, force: true }); }

console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
