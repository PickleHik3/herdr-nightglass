// nightglass: an agent's terminal inside the Board. A click on a card shows that agent's live terminal at the right of the
// columns, the full height, and the Board stays. The layout holds it: node "board" is a row of the Board's mod
// ("board-grid") and "board-side", hidden until a card is clicked: this header (role "boardterm") over a block with
// `content: { agent: "focused" }`, which shows the agent `agent.focus` picked last. A layout without "board-side" (saved
// before it came) opens the agent's tab, as the Board did then.
import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { run, focused, shared, setShared } from "herdr";
import { layout, terminals } from "./live.js";
import { C, MONO, findNode, ico, mark, stop, machineColor, machineGlyph } from "./lib.js";
import { snapshot } from "./data.js";
import { showTerminals } from "./seam.js";

const SIDE = "board-side";
const PICK_KEY = "nightglass.boardAgent"; // the agent whose terminal the Board was asked to show, or null
const side = () => findNode(layout(), SIDE);
export const sideOpen = () => { const n = side(); return !!n && !n.hidden; };
// The agent the block shows now: agent.next and the palette change it too.
export const sideAgent = () => sideOpen() ? focused()?.agent ?? shared(PICK_KEY) ?? null : null;

// The agent with a card for a terminal: itself, or for a helper without a pane (`hc run`; it can hold an emulator) the
// one that started it. null: none of them has a card.
function carded(address) {
  const { rows } = snapshot(), terms = terminals();
  for (let a = address, n = 0; a && n < 9; n++, a = terms.find(t => t.address === a)?.parent)
    if (rows.some(r => r.agent && r.address === a)) return a;
  return null;
}
export function showInBoard(address) {
  const agent = carded(address);
  if (!side() || !agent) { openTab(address); return; }
  setShared(PICK_KEY, agent);
  run("agent.focus", { terminal: agent });
  run("layout.show", { id: SIDE });
}
export function closeSide() {
  setShared(PICK_KEY, null);
  if (sideOpen()) run("layout.hide", { id: SIDE });
}
// The agent's own tab, in place of the Board.
export function openTab(address) {
  run("agent.focus", { terminal: address });
  closeSide();
  showTerminals();
}
// The focus moved to space `id` while the Board shows: does the Board stay? Yes for the space of the agent it shows.
export function staysOnBoard(rows, id) {
  const of = (a) => !!a && rows.some(r => r.address === a && r.space === id);
  return of(shared(PICK_KEY)) || of(sideAgent());
}
// As this header draws, and once a second. The terminal stays until the person closes it or picks another agent, also when
// its agent exits and leaves a shell in it. Herdr's block moves on to another agent then (to none without one), at once:
// asked for the terminal again, it keeps it. It goes only with the terminal itself.
const MOVE_MS = 3000, BACK_MS = 1000; // Herdr moves on within this long of the exit; an asked-for terminal shows within this
let left = null; // the pick, once its agent has exited: { address, at, back: when it was asked for again }
export function syncSide(rows, t = Date.now()) {
  const pick = shared(PICK_KEY);
  if (!pick || !sideOpen()) { left = null; return; }
  const row = (a) => rows.find(r => r.address === a);
  if (!row(pick)) { left = null; closeSide(); return; }
  if (row(pick).agent) left = null;
  else if (left?.address !== pick) left = { address: pick, at: t, back: 0 };
  const now = focused()?.agent ?? null;
  if (now === pick || (left && t - left.back < BACK_MS)) return;
  if (left && !left.back && t - left.at < MOVE_MS) { left.back = t; run("agent.focus", { terminal: pick }); return; }
  if (now && row(now)?.agent) setShared(PICK_KEY, now); // agent.next, the palette
}

const iconBtn = (id, tip, icon, onPress) => h_flex().id(id).size(26).flex_none().justify_center().items_center().rounded(8).cursor_pointer()
  .hover(s => s.bg(C.raised)).tooltip(tip).on_mouse_down("left", stop).on_click(onPress).child(ico(icon, 14, C.muted));

export function renderBoardTerm() {
  syncSide(snapshot().rows);
  const r = snapshot().rows.find(x => x.address === sideAgent());
  const base = h_flex().id("tn-bt").size_full().pl(14).pr(6).gap(10).items_center().rounded_t(16).overflow_hidden().border_b(1).border_color(C.rim);
  if (!r) return base.child(div().flex_1()).child(iconBtn("tn-bt-x", "Close", "win-close", closeSide));
  return base
    .child(div().h(20).flex_none().px(6).line_height("20px").rounded(5).bg(machineColor(r.machine)).font_family(MONO).text_size(10.5).font_medium().text_color(C.ink).child(r.short))
    .child(mark(r.kind))
    .child(div().id("tn-bt-title").flex_1().min_w(0).truncate().text_size(12).font_semibold().text_color(C.fg).when(!!r.cwd, el => el.tooltip(r.cwd)).child(r.title))
    .child(div().id("tn-bt-m").flex_none().tooltip(r.machineName).child(machineGlyph(r.machine, 18)))
    .child(h_flex().id("tn-bt-tab").h(24).flex_none().px(9).items_center().rounded(7).bg(C.raised).text_size(11.5).font_medium().text_color(C.fg).cursor_pointer()
      .hover(s => s.bg(C.raisedHi)).tooltip("Leave the Board for this agent's tab")
      .on_mouse_down("left", stop).on_click(() => openTab(r.address)).child("Open tab"))
    .child(iconBtn("tn-bt-x", "Close", "win-close", closeSide));
}
