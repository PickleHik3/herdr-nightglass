// Tests for the agent's terminal beside the Board's columns (mods/nightglass/boardterm.js), no Herdr needed:
// node scripts/check-boardterm.mjs
//  - a card shows its agent there; a layout without the node opens the agent's tab
//  - the Board stays when the focus moves to the shown agent's space, and only then
//  - the terminal goes when its agent ends, and follows another agent picked by key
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
syncSide(ROWS.filter(r => r.address !== "far/t1")); eq("the agent ended: the block goes, and shows no other agent", [did(), pick(), H.side.hidden], [[["layout.hide", "board-side"]], null, true]);
showInBoard("t1"); did();
syncSide(ROWS.map(r => r.address === "t1" ? { ...r, agent: false } : r)); eq("only its shell is left: the same", [did(), pick()], [[["layout.hide", "board-side"]], null]);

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
