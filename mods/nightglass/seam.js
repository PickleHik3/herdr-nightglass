// nightglass: the seamless look. In a tab with only an agent and its emulator dock the two read as one pane: the main stack holds a second
// terminals block, "joined", whose panes have no corners and no visible border of their own; the block draws one card
// round them all. Its gap and lines are as wide as those of "main", so a pane has the same size in both (RECIPE.md). Herdr frames every pane of a block alike, so the look goes by tab: the sidebar picks the block (syncSeam).
import { run, focused } from "herdr";
import { layout, panes } from "./live.js";
import { findNode } from "./lib.js";
import { seamless, blockFor } from "./leases.js";

const stack = () => findNode(layout(), "main-stack");
const hasJoined = () => !!findNode(layout(), "joined");
export const termChild = () => blockFor(hasJoined(), panes(), focused()?.tab, stack()?.active);
export const showTerminals = () => run("layout.select", { stack: "main-stack", child: termChild() });
// Whether pane headers draw the seamless look: as soon as the tab wants it, not only after the switch. Not in a tab with
// one pane, which keeps its header as a card has it.
export const isJoined = () => hasJoined() && seamless(panes(), focused()?.tab);
// Whether a switch between the two blocks is due (not over the Board or the empty view): the block, else null.
export function seamDue() {
  const s = stack(), shown = s?.active ?? "main";
  if (!s || (shown !== "main" && shown !== "joined")) return null;
  const want = termChild();
  return want === shown ? null : want;
}
// Called from the render of the sidebar and of the title row (either can be hidden) and once a second from both: the
// shown tab changed, a dock came or went, or a layout.set (syncPaneTint) wrote back an older pick.
export function syncSeam(view) {
  const want = seamDue(), now = Date.now();
  if (!want || (view.seam?.want === want && now - view.seam.at < 900)) return;
  view.seam = { want, at: now };
  run("layout.select", { stack: "main-stack", child: want });
}
