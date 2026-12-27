// nightglass: the outline that ties an agent's card to its emulator's, in the emulator's Board colour (emuboard.js
// slotColor): a 2 px ring on each card and a short line with two stations across the gap, like the Board's lines.
// Only as separate cards (seam.js): an agent and its emulator alone in a tab are one card already.
//
// A pane clips what it draws, and a header can't reach its terminal's edges. A Popup is not clipped: its content here
// has no size and no listeners, so it covers no press, and the ring hangs out of it. But a Popup also paints over
// menus and dialogs, and Herdr tells a mod nothing about those: overlayTick asks the app's own status socket (what
// `herdr-app status` prints) and the outline goes while something is open. Without perl it can't ask: it stays then.
import { div } from "gpui-kit";
import { Popup } from "gpui-base";
import { exec, appHome, shared, setShared, focused } from "herdr";
import { panes, layout } from "./live.js";
import { C, findNode, alpha, windowHidden } from "./lib.js";
import { DOCK_MOD, DOCK_SIZES_KEY, dockOf, joinedTo, bareId } from "./leases.js";
import { EMU_DEVS_KEY } from "./emu.js";
import { sortDevs } from "./emuroute.js";
import { slotColor } from "./emuboard.js";
import { isJoined } from "./seam.js";

const OPEN_KEY = "nightglass.overlayOpen";
const T = 2, R = 16, HEADER = 36, DOT = 8;

// The agent and dock panes `p` belongs to, when the two are drawn as outlined cards: { agent, dock }, else null.
export function pairOf(all, p) {
  const dock = p?.mod === DOCK_MOD ? p : p?.terminal ? dockOf(all, p.tab, p.terminal) : null;
  const agent = dock && (p.terminal ? p : all.find(x => x.tab === p.tab && x.terminal && dockOf(all, x.tab, x.terminal)?.pane === dock.pane));
  return agent && joinedTo(all, dock, agent.terminal) ? { agent, dock } : null;
}
// The first of the agent's emulators, in the Board's order: its slot, or null.
export const slotOf = (devs, terminal) => sortDevs((Array.isArray(devs) ? devs : []).filter(d => bareId(d.address) === bareId(terminal)))[0]?.slot ?? null;

// The outline of pane `p`'s card, a child for its header; `w`: the header's measured width. null when there is none.
export function outline(p, w) {
  if (!w || isJoined() || shared(OPEN_KEY) === true) return null;
  const pair = pairOf(panes(), p);
  if (!pair) return null;
  const slot = slotOf(shared(EMU_DEVS_KEY), pair.agent.terminal), h = shared(DOCK_SIZES_KEY)?.[bareId(pair.agent.terminal)];
  if (!slot || !(h > 0)) return null;
  const frame = findNode(layout(), "main")?.content?.pane ?? {}, b = frame.border?.width ?? 1, gap = frame.gap ?? 0;
  const full = slotColor(slot), col = pair.agent.focused || pair.dock.focused ? full : alpha(full, 0.6);
  const dot = (x) => div().absolute().left(x - DOT / 2).top(HEADER / 2 - DOT / 2).size(DOT).rounded(DOT).bg(C.glassSolid).border(T).border_color(full);
  return Popup.new(`tn-outline-${p.pane}`, div().size(0)).absolute().top(0).left(0)
    .content(div().size(0).relative()
      .child(div().absolute().left(-b).top(-b).w(w + 2 * b).h(HEADER + h + 2 * b).rounded(R).border(T).border_color(col))
      .when(p === pair.dock && gap > 0, el => el
        .child(div().absolute().left(-b - gap).top(HEADER / 2 - T / 2).w(gap).h(T).bg(full))
        .child(dot(-b - gap - T / 2)).child(dot(-b + T / 2))));
}

// ---- is a menu or dialog open ----
// Asks the socket every 150 ms and answers when that differs from what it was told (`was`: 0 or 1), or after 25 s.
// Toasts don't count: they sit in a corner and come by themselves.
const ASK = `use IO::Socket::UNIX; my ($p, $was) = @ARGV; my $end = time + 25;
while (1) {
  my $s = IO::Socket::UNIX->new(Peer => $p) or exit 3;
  print $s "{\\"status\\":true}\\n"; $s->flush; my $l = <$s>; close $s;
  if (defined $l && $l =~ /"overlays":\\[([^\\]]*)\\]/) {
    my $on = (grep { !/toast/ } split /,/, $1) ? 1 : 0;
    if ($on != $was || time >= $end) { print $on; exit 0; }
  } elsif (time >= $end) { exit 4; }
  select undef, undef, undef, 0.15;
}`;
let failedAt = -Infinity;
// `view.asking`: on the view, not in this module, which outlives it: a closed view's exec never answers (a layout switch),
// and the next view must ask for itself. Once a second, from one role of the window (main.js), and again as soon as an answer is in. Runs only while an outline can be on screen.
export function overlayTick(view, now = Date.now()) {
  if (view.asking || now - failedAt < 30000 || windowHidden() || isJoined()) return;
  const tab = focused()?.tab, all = panes();
  if (!tab || !all.some(p => p.tab === tab && p.mod === DOCK_MOD && pairOf(all, p))) return;
  view.asking = true;
  const set = (on) => { if ((shared(OPEN_KEY) === true) !== on) setShared(OPEN_KEY, on); };
  exec("perl", ["-e", ASK, `${appHome()}/herdr-app.sock`, shared(OPEN_KEY) === true ? "1" : "0"], { timeout: 30000 })
    .then((r) => { if (r.code !== 0) throw new Error(r.stderr); set(r.stdout.trim() === "1"); })
    .catch(() => { failedAt = Date.now(); set(false); })
    .finally(() => { view.asking = false; overlayTick(view); }); // at once, so the next menu is not missed for a second
}
