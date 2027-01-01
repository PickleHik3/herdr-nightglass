// Tests for the question before an agent's pane closes (mods/nightglass/closeask.js), no Herdr needed: node scripts/check-close.mjs
//  - what closing a pane, a tab or a terminal without a pane takes, and which agents it ends
//  - a pane without an agent, or with an idle or finished one, closes at once; a busy one opens the dialog and closes nothing;
//    so does a busy helper without a pane, which ends with the terminal that started it
//  - the pane menu has Herdr's items; nothing in the desktop mod closes a pane or tab past the question
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), ".."), MOD = join(ROOT, "mods/nightglass");
const src = (f) => readFileSync(join(MOD, f), "utf8");
let fails = 0;
const eq = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) console.log("ok  ", name);
  else { fails++; console.log("FAIL", name, "\n  got ", g, "\n  want", w); }
};

const claude = { name: "Claude Code", shell: false }, bash = { name: "bash", shell: true };
const pane = (n, tab, o) => ({ pane: `p${n}`, terminal: `server/t${n}`, tab, title: "", name: null, status: null, program: bash, ...o });
const PANES = [
  pane(1, "tb1"), pane(2, "tb1", { status: "working", program: claude, title: "Fix login" }),
  pane(3, "tb2", { status: "idle", program: claude }), pane(4, "tb2", { status: "blocked", program: claude }),
  pane(5, "tb3", { status: "done", program: claude }),
  { pane: "p6", terminal: null, mod: "files", tab: "tb4", name: null, title: "Files" },
  pane(7, "tb5", { program: { name: "node", shell: false } }), pane(8, "tb5", { status: "idle", program: bash }),
];
const SPACES = [{ id: "s1", name: "one", tabs: ["tb1", "tb2", "tb4", "tb5"].map(id => ({ id })) }, { id: "s2", name: "two", tabs: [{ id: "tb3" }] }];
const TERMS = [{ address: "server/t9", status: "working", program: claude, title: "Helper", parent: "server/t2" }, { address: "server/t2", name: "lead", labels: { "herdr.right-click": "program" } }];
const did = [], store = {};
globalThis.__herdr = { PANES, SPACES, TERMS, did, store };

const dir = mkdtempSync(join(tmpdir(), "ng-close-"));
let m;
try {
  writeFileSync(join(dir, "herdr.mjs"), `const { PANES, SPACES, TERMS, did, store } = globalThis.__herdr;
export const panes = () => PANES, spaces = () => SPACES, terminals = () => TERMS, props = () => null, theme = () => ({});
export const run = (...a) => { did.push(["run", ...a]); }, closeOverlay = (id) => { did.push(["close", id]); };
let n = 0; export const openOverlay = (o) => { did.push(["open", o.mod, o.kind, o.props]); return "o" + ++n; };
export const shared = (k) => store[k] ?? null, setShared = (k, v) => { store[k] = v; };
`);
  writeFileSync(join(dir, "ui.mjs"), "export const div = 0, svg = 0, h_flex = 0, v_flex = 0, C = {}, MONO = '', alpha = 0, mix = 0, mark = 0, prog = 0, bindingOf = () => '', short = 0, paneTitle = 0;\n");
  writeFileSync(join(dir, "closeask.mjs"), src("closeask.js").replace(/from "herdr";/, 'from "./herdr.mjs";').replace(/from "(gpui-kit|gpui-base|\.\/lib\.js|\.\/data\.js)"/g, 'from "./ui.mjs"'));
  m = await import(pathToFileURL(join(dir, "closeask.mjs")));
} finally { rmSync(dir, { recursive: true, force: true }); }

const { closing, requestClose, sentences, menuItems, ASK_KEY } = m;
const c = (t) => { const r = closing(t, PANES, SPACES, TERMS); return r && [r.what, r.agents.map(a => a.terminal), r.space, r.command]; };
const cAsked = (t) => { const r = closing(t, PANES, SPACES, TERMS, true); return [r.what, r.agents.map(a => a.terminal), r.space, r.command]; };
eq("a shell", c({ pane: "p1" }), ["pane", [], null, ["pane.close", { pane: "p1" }]]);
eq("an agent, and its helper without a pane", c({ pane: "p2" }), ["pane", ["server/t2", "server/t9"], null, ["pane.close", { pane: "p2" }]]);
eq("the last pane of a space, finished: closes, Herdr asks about the space", c({ pane: "p5" }), ["pane", ["server/t5"], null, ["pane.close", { pane: "p5" }]]);
eq("the same once asked: one question, for both", cAsked({ pane: "p5" }), ["pane", ["server/t5"], "two", ["tab.close", { id: "tb3", confirmed: true }]]);
eq("a mod pane", c({ pane: "p6" }), ["pane", [], null, ["pane.close", { pane: "p6" }]]);
eq("a program that reports nothing", c({ pane: "p7" })[1], []);
eq("a report left behind in a shell", c({ pane: "p8" })[1], []);
eq("a tab: every agent in it, the busy one first", c({ tab: "tb2" }), ["tab", ["server/t4", "server/t3"], null, ["tab.close", { id: "tb2", confirmed: true }]]);
eq("a tab without agents: Herdr's own question stays", c({ tab: "tb4" }), ["tab", [], null, ["tab.close", { id: "tb4" }]]);
eq("the last tab names its space", cAsked({ tab: "tb3" }), ["tab", ["server/t5"], "two", ["tab.close", { id: "tb3", confirmed: true }]]);
eq("a helper without a pane", c({ terminal: "server/t9" }), ["terminal", ["server/t9"], null, ["terminal.kill", { terminal: "server/t9" }]]);
{
  // A lead that is idle or finished, or a plain shell, with a helper of its own still at work (core ends it too).
  const help = (n, parent, o) => ({ address: `server/t${n}`, parent, state: "live", status: "working", program: claude, title: "", ...o });
  const by = (t, terms) => { const r = closing(t, PANES, SPACES, terms); return [r.ask, r.agents.map(a => a.terminal)]; };
  eq("helpers: a busy one asks, for a pane, a tab and a shell", [by({ pane: "p3" }, [help(20, "server/t3")]), by({ tab: "tb3" }, [help(20, "server/t5")]), by({ pane: "p1" }, [help(20, "server/t1")])],
    [[true, ["server/t20", "server/t3"]], [true, ["server/t20", "server/t5"]], [true, ["server/t20"]]]);
  eq("helpers: a helper's own helper, whatever the order", by({ pane: "p3" }, [help(21, "server/t20"), help(20, "server/t3", { status: "idle" })]), [true, ["server/t21", "server/t3", "server/t20"]]);
  eq("helpers: idle, finished, another pane's, another machine's, a plain program: closes at once",
    [help(20, "server/t3", { status: "idle" }), help(20, "server/t3", { state: "finished" }), help(20, "server/t4"), help(20, "t3"), help(20, "server/t3", { status: null })].map(h => by({ pane: "p3" }, [h])[0]), [false, false, false, false, false]);
  eq("helpers: one with a pane in the closing tab is listed once", by({ tab: "tb2" }, [help(4, "server/t3")])[1], ["server/t4", "server/t3"]);
}
eq("gone already", [c({ pane: "x" }), c({ tab: "x" }), c({ terminal: "x" })], [null, null, null]);

requestClose({ pane: "p1" });
eq("no agent: closes at once", did.splice(0), [["run", "pane.close", { pane: "p1" }]]);
requestClose({ pane: "p3" }); requestClose({ pane: "p5" }); requestClose({ tab: "tb3" });
eq("idle and finished agents: close at once", did.splice(0), [["run", "pane.close", { pane: "p3" }], ["run", "pane.close", { pane: "p5" }], ["run", "tab.close", { id: "tb3" }]]);
eq("asks for", ["working", "blocked", "done", "idle"].filter(status => closing({ pane: "p2" }, [pane(2, "tb1", { status, program: claude })], SPACES, []).ask), ["working", "blocked"]);
requestClose({ pane: "p2" });
eq("an agent: asks, closes nothing", did.splice(0), [["open", "nightglass", "dialog", { role: "closeask", target: { pane: "p2" } }]]);
requestClose({ pane: "p2" });
eq("asked again: the first dialog goes", [did.splice(0).map(d => d.slice(0, 2)), store[ASK_KEY]], [[["close", "o1"], ["open", "nightglass"]], "o2"]);
requestClose({ pane: "x" });
eq("nothing there: nothing", did.splice(0), []);

const say = (t) => sentences(closing(t, PANES, SPACES, TERMS, true));
eq("sentences", [say({ pane: "p2" }), say({ tab: "tb2" }), say({ tab: "tb3" })], [
  ["2 agents are open in this pane.", "Closing it ends them all."],
  ["2 agents are open in this tab.", "Closing it ends them all."],
  ["Claude Code has finished in this tab.", "Closing it ends the agent and closes the space “two”."]]);

const labels = (t, card) => menuItems(t, PANES, TERMS, card).map(i => i[0]);
eq("menu", labels({ pane: "p2", terminal: "server/t2" }), ["Rename", "Split right", "Split down", "Zoom", "Use Herdr right-click menu", "Close pane"]);
eq("menu of a mod pane", labels({ pane: "p6", terminal: null }), ["Rename", "Split right", "Split down", "Zoom", "Close pane"]);
eq("menu of a terminal outside a tab", labels({ pane: "block", terminal: "server/t9" }), ["Send right-clicks to pane", "Send back to lead"]);

eq("menu of a card on the Board: nothing that changes a tab out of sight", [labels({ pane: "p2", terminal: "server/t2" }, true), labels({ pane: "gone", terminal: "server/t2" }, true)], [["Rename", "Close"], []]);
eq("its Close asks as the others do", menuItems({ pane: "p2" }, PANES, TERMS, true)[1].slice(2), ["pane.close", { pane: "p2" }]);

const past = ["sidebar.js", "strip.js", "board.js", "main.js", "deviceui.js"].flatMap(f => src(f).split("\n").filter(l => /run\("(pane\.close|tab\.close|terminal\.kill)"/.test(l) || /mod: "menu".*tab: "pane"/.test(l)).map(l => `${f}: ${l.trim()}`));
eq("nothing closes past the question", past, []);
eq("the layout's right-click menu", JSON.parse(readFileSync(join(ROOT, "layouts/nightglass.json"), "utf8")).terminal_menu, "nightglass");
if (fails) { console.log(`${fails} failed`); process.exit(1); }
console.log("all ok");
