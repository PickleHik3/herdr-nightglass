// Tests for the agent's terminal beside the Board's columns (mods/nightglass/boardterm.js), no Herdr needed:
// node scripts/check-boardterm.mjs
//  - a card shows its agent there; a layout without the node opens the agent's tab
//  - the Board stays when the focus moves to the shown agent's space, and only then
//  - the terminal stays when its agent exits, though Herdr moves on then; it goes with the terminal, and follows another
//    agent picked by key
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = (f) => readFileSync(join(ROOT, "mods", f), "utf8");
let fails = 0;
const eq = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) console.log("ok  ", name);
  else { fails++; console.log("FAIL", name, "\n  got ", g, "\n  want", w); }
};

const H = globalThis.__herdr = { did: [], store: {}, rows: [], terms: [], side: { id: "board-side", hidden: true }, at: null };
const dir = mkdtempSync(join(tmpdir(), "ng-boardterm-"));
let m;
try {
  writeFileSync(join(dir, "herdr.mjs"), `const H = globalThis.__herdr;
export const run = (c, a) => { H.did.push([c, ...Object.values(a ?? {})]); if (c === "layout.show") H.side.hidden = false; if (c === "layout.hide") H.side.hidden = true; };
export const focused = () => H.at, shared = (k) => H.store[k] ?? null, setShared = (k, v) => { H.store[k] = v; };
`);
  writeFileSync(join(dir, "ui.mjs"), `const H = globalThis.__herdr;
export const div = () => 0, h_flex = 0, C = {}, MONO = "", ico = 0, mark = 0, stop = 0, machineColor = 0, machineGlyph = 0, snapshot = () => ({ rows: H.rows }), terminals = () => H.terms;
export const layout = () => H.side, findNode = (n, id) => n?.id === id ? n : null, showTerminals = () => { H.did.push(["terminals"]); };
`);
  writeFileSync(join(dir, "boardterm.mjs"), src("nightglass/boardterm.js").replace(/from "herdr";/, 'from "./herdr.mjs";').replace(/from "(gpui-kit|gpui-base|\.\/(lib|data|live|seam)\.js)"/g, 'from "./ui.mjs"'));
  m = await import(pathToFileURL(join(dir, "boardterm.mjs")));
} finally { rmSync(dir, { recursive: true, force: true }); }

const { showInBoard, closeSide, openTab, staysOnBoard, syncSide, sideAgent } = m;
const row = (address, space, agent = true) => ({ address, space, agent });
const ROWS = [row("t1", "s1"), row("t2", "s2"), row("far/t1", "s3"), row("t9", "s1", false)];
H.rows = ROWS;
H.terms = [{ address: "h1", parent: "t2" }, { address: "h2", parent: "h1" }, { address: "h3", parent: null }, { address: "h4", parent: "h4" }];
const did = () => H.did.splice(0);
const pick = () => H.store["nightglass.boardAgent"] ?? null;

eq("nothing shown: no agent, the Board stays for no space", [sideAgent(), staysOnBoard(ROWS, "s1")], [null, false]);
showInBoard("t2");
eq("a card: picks the agent and shows the block", [did(), pick()], [[["agent.focus", "t2"], ["layout.show", "board-side"]], "t2"]);
eq("the Board stays for its space, not for another", ["s2", "s1", "s3"].map(s => staysOnBoard(ROWS, s)), [true, false, false]);
eq("an agent that is gone keeps the Board for no space", staysOnBoard([ROWS[0]], undefined), false);

H.at = { agent: "t2", terminal: "t2" };
syncSide(ROWS); eq("the agent runs: nothing happens", [did(), pick()], [[], "t2"]);
H.at = { agent: "far/t1", terminal: "far/t1" };
syncSide(ROWS); eq("agent.next: follows it", [did(), pick(), staysOnBoard(ROWS, "s3")], [[], "far/t1", true]);
H.at = { agent: "t1", terminal: "t1" };
syncSide(ROWS.filter(r => r.address !== "far/t1")); eq("its terminal is gone: the block goes, and shows no other agent", [did(), pick(), H.side.hidden], [[["layout.hide", "board-side"]], null, true]);

// The agent exits and leaves a shell: Herdr's block goes on to another agent, or to none.
const shell = (a) => ROWS.map(r => r.address === a ? { ...r, agent: false } : r);
const shows = (a) => { H.at = { agent: a }; };
let T = 1e6;
for (const [next, name] of [["t2", "another agent"], [null, "no agent"]]) {
  H.at = { agent: "t1" }; showInBoard("t1"); did();
  syncSide(ROWS, T += 9000); syncSide(shell("t1"), T += 200);
  eq(`its agent exited (${name} next): nothing yet, it still shows`, [did(), pick()], [[], "t1"]);
  shows(next); syncSide(shell("t1"), T += 100);
  eq("Herdr moved on: asked for the terminal again", [did(), pick()], [[["agent.focus", "t1"]], "t1"]);
  syncSide(shell("t1"), T += 2500); eq("once, and it waits for the answer, also in an app that is slow", [did(), pick()], [[], "t1"]);
  shows("t1"); syncSide(shell("t1"), T += 1000); syncSide(shell("t1"), T += 60000); eq("it stays, for as long as the person likes", [did(), pick(), H.side.hidden], [[], "t1", false]);
  shows("far/t1"); syncSide(shell("t1"), T += 1000); eq("another agent picked later: follows it", [did(), pick()], [[], "far/t1"]);
  closeSide(); did();
}
H.at = { agent: "t1" }; showInBoard("t1"); syncSide(ROWS, T += 9000); did(); shows("t2");
syncSide(shell("t1"), T += 1000); eq("exit and move seen at once: asked for again", [did(), pick()], [[["agent.focus", "t1"]], "t1"]);
shows("t1"); syncSide(shell("t1"), T += 500); syncSide(ROWS, T += 5000); syncSide(shell("t1"), T += 5000); shows("t2"); syncSide(shell("t1"), T += 300);
eq("a new agent in it exits too: the same again", [did(), pick()], [[["agent.focus", "t1"]], "t1"]);
closeSide(); did(); syncSide(shell("t1"), T += 2000); eq("closed: nothing", [did(), pick()], [[], null]);

H.at = { agent: "t1", terminal: "t1" };
showInBoard("t1"); did();
openTab("t1"); eq("Open tab: the agent's tab, the block put away", [did(), pick()], [[["agent.focus", "t1"], ["layout.hide", "board-side"], ["terminals"]], null]);
closeSide(); eq("closing it twice: nothing", did(), []);

for (const h of ["h1", "h2"]) { showInBoard(h); eq(`${h}, a helper without a pane: the agent that started it`, [did(), pick()], [[["agent.focus", "t2"], ["layout.show", "board-side"]], "t2"]); }
showInBoard("h3"); eq("a helper on its own: leaves the Board for it", [did(), pick()], [[["agent.focus", "h3"], ["layout.hide", "board-side"], ["terminals"]], null]);
showInBoard("h4"); eq("a parent going in circles ends", did(), [["agent.focus", "h4"], ["terminals"]]);
const side = H.side; H.side = null;
showInBoard("t2"); eq("a layout without the block: the agent's tab", did(), [["agent.focus", "t2"], ["terminals"]]);
H.side = side;
if (fails) { console.log(`${fails} failed`); process.exit(1); }
console.log("all ok");
