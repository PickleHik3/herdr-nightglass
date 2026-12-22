// nightglass: the seamless look. An agent's pane and its emulator dock read as one pane: the main stack holds a second
// terminals block, "joined", whose panes have no gap, corners or border of their own; the block draws one card round
// them all. Herdr frames every pane of a block alike, so the look goes by tab: the sidebar picks the block (syncSeam).
import { run, layout, panes, focused } from "herdr";
import { findNode } from "./lib.js";
import { seamless } from "./leases.js";

const stack = () => findNode(layout(), "main-stack");
// The terminals block the shown tab wants. A layout without "joined" (an older copy) keeps "main".
// A tab with one pane looks the same in either block: it takes "joined" too, so going between it and a tab with an
// emulator switches nothing (a switch shows the old look for a moment, about 0.1 s).
export const termChild = () => {
  if (!findNode(layout(), "joined")) return "main";
  const all = panes(), tab = focused()?.tab;
  return seamless(all, tab) || all.filter(p => p.tab === tab).length === 1 ? "joined" : "main";
};
export const showTerminals = () => run("layout.select", { stack: "main-stack", child: termChild() });
// Whether pane headers draw the seamless look: at once when the tab wants it, not only after the switch.
export const isJoined = () => stack()?.active === "joined" || termChild() === "joined";
// Called from the sidebar's render: the shown tab changed, or a dock came or went. Not over the Board or the empty view.
export function syncSeam(view) {
  const s = stack(), shown = s?.active ?? "main";
  if (!s || (shown !== "main" && shown !== "joined")) return;
  const want = termChild(), now = Date.now();
  if (want === shown || (view.seam?.want === want && now - view.seam.at < 1000)) return;
  view.seam = { want, at: now };
  run("layout.select", { stack: "main-stack", child: want });
}
