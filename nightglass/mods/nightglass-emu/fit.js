// nightglass-emu: the dock's geometry (design/redesign/EmuPane.dc.html, Phone.dc.html). Logical px throughout.
// Imports only leases.js, so node can test it (scripts/check-emu.mjs).
import { DOCK_MOD, bareId, dockTag, dockOf } from "./leases.js";

export const HEAD = 36, FOOT = 48, PAD = 16, RAIL = 52, CAP = 0.4;
export const LEFT = 20;     // the row with the lease's time under each phone
const UNDER = LEFT + 8;     // that row and its gap
const LABELS = 52 + UNDER;  // two devices: also the label row above each phone and the meta row below (18 + 8 each)

// A phone frame `w` wide around a screen of `aspect` (height / width): its bezel and height.
export const bezel = (w) => Math.max(2, Math.round(Math.min(w, 320) * 0.025));
export const frameH = (w, aspect) => Math.round((w - 2 * bezel(w)) * aspect) + 2 * bezel(w);
// The widest frame, at most `cap`, whose height fits `h`.
export function widthFor(h, aspect, cap) {
  let w = Math.min(cap, Math.floor(h / aspect * 1.1) + 8);
  while (w > 40 && frameH(w, aspect) > h) w--;
  return Math.max(40, w);
}

// The layout for `n` devices (1-3) in a dock `W` x `H`: { phone, thumb, want } where `want` is the dock width the
// phones ask for (the design's rule) and the frames are cut to fit the width the dock has.
//   1: the phone fills the height, up to 320 wide; the dock is the phone + 96.
//   2: side by side at one size, up to 260 each; the dock is both + 88.
//   3: one in focus, up to 300, and two thumbnails stacked beside it; the dock is focus + thumb + 80.
// `wide`: a landscape view that is no phone (a web page, a desktop): up to three times as wide.
export function layoutFor(n, W, H, aspect, wide = false) {
  const x = wide ? 3 : 1;
  const stage = Math.max(80, H - HEAD - FOOT - 2 * PAD);
  if (n <= 1) {
    const want = widthFor(stage - UNDER, aspect, 320 * x);
    const phone = Math.max(40, Math.min(want, W - 96));
    return { phone, thumb: 0, want: want + 96 };
  }
  if (n === 2) {
    const want = widthFor(stage - LABELS, aspect, 260 * x);
    const phone = Math.max(40, Math.min(want, Math.floor((W - 88) / 2)));
    return { phone, thumb: 0, want: 2 * want + 88 };
  }
  const thumbOf = (pw) => widthFor(Math.floor((frameH(pw, aspect) - 16 - 2 * (22 + LEFT + 6)) / 2), aspect, 160);
  const want = widthFor(stage - LABELS, aspect, 300 * x);
  let phone = want;
  while (phone > 40 && phone + thumbOf(phone) + 80 > W) phone--;
  return { phone, thumb: thumbOf(phone), want: want + thumbOf(want) + 80 };
}

// The width to ask for: the phones' want, never more than 40% of the dock and the agent's pane together (`total`).
export const targetWidth = (want, total) => Math.round(total > 0 ? Math.min(want, total * CAP) : want);

// Folded or not, after something other than the dock moved the split to `w` (another window folds the same pane, or the
// person drags the border): under 100 px is folded (no phone fits), from 180 px is not. In between it stays as it was,
// since Herdr keeps split ratios: a strip grows with its window (52 px to 128 when the panes get 2.5 times as wide).
export const foldedAt = (w, was) => w < 100 ? true : w >= 180 ? false : was;

// The step for the dock to go from `w` to `target`: "left" wider, "right" narrower (dockResize turns it into the
// pane.resize call). `ratio`: measured width change per px asked (1 when unknown). null when close enough.
export function resizeStep(w, target, ratio = 1) {
  const d = target - w;
  if (Math.abs(d) <= 2) return null;
  const px = Math.round(Math.abs(d) / (ratio > 0.2 && ratio < 5 ? ratio : 1));
  return px ? { direction: d > 0 ? "left" : "right", px } : null;
}

// A press on the screen to device pixels: `fx`, `fy` are 0..1 of the shown frame, `dev` the device's {w, h} as shown.
export const toDevice = (fx, fy, dev) => ({
  x: Math.round(Math.min(1, Math.max(0, fx)) * (dev.w - 1)),
  y: Math.round(Math.min(1, Math.max(0, fy)) * (dev.h - 1)),
});

// The dock closes its pane when its leases ended: no lease of its terminals on two reads in a row, and not in the
// first 10 s after it opened (the leases may not be listed yet). `empty`: reads in a row with none.
export const CLOSE_READS = 2, CLOSE_GRACE_MS = 10000;
export const closeDue = (empty, openedAt, now) => empty >= CLOSE_READS && now - openedAt > CLOSE_GRACE_MS;

// The dock's own pane among `panes` (Herdr's panes()), for the props' `tab` and `terminal`, with those two as this
// window names them: { pane, tab, terminal }, or null. An address is "<machine>/<id>" (no machine part: this
// computer), and every window names the machines itself, while the ids are the core's. The props carry the names of
// the window that split the dock (two computers can have two names for one machine), so the
// pane is found by the tab's id, and the agent terminal, in the same core as its tab, takes the tab's machine part.
// Among a tab's docks it is the one of this agent (leases.js dockOf); else the only one no agent has: this copy runs
// in some dock of the tab, and the others are taken. null when that is not clear (it closes that pane, so no guess).
export function ownPane(panes, tab, terminal) {
  if (typeof tab !== "string" || !tab) return null;
  const docks = (panes ?? []).filter(x => x.mod === DOCK_MOD && typeof x.tab === "string" && bareId(x.tab) === bareId(tab));
  if (!docks.length) return null;
  const free = docks.filter(x => !dockTag(x));
  const p = (terminal ? dockOf(panes, docks[0].tab, terminal) : null) ?? (free.length === 1 ? free[0] : null);
  if (!p) return null;
  const machine = p.tab.slice(0, p.tab.lastIndexOf("/") + 1);
  return { pane: p, tab: p.tab, terminal: typeof terminal === "string" && terminal ? machine + bareId(terminal) : null };
}

// How the dock closes itself. Alone in its tab (its agent's pane is closed), the tab goes, and with the last tab its
// space, as they would have gone with the agent. `confirmed`: pane.close on a space's last pane opens Herdr's "Close
// space?", and the dock tries again every few seconds: one more such question on top each time.
export const closeCommand = (me, panes) => (panes ?? []).some(p => p.tab === me.tab && p.pane !== me.pane)
  ? ["pane.close", { pane: me.pane }] : ["tab.close", { id: me.tab, confirmed: true }];

// The pane or window was resized by something other than the dock's own steps: the dock went from `base` to `w`, so
// the dock and agent pane together (`total`) changed by the same ratio (Herdr keeps split ratios on a window resize).
export const rescaleTotal = (total, base, w) => base > 0 && w > 0 && total > 0 ? Math.round(total * w / base) : total;

// ---- the sizer: when the dock moves the shared split ----
// The split's ratio is shared by every window showing the tab, so a dock must not chase what others do. It resizes
// only (1) for its own reasons: when it opens, when its devices, rotation or rail state change (`sig`), and the
// steps it takes to get there; and (2) when its width is over 40% of its own measured total. Anything else (the
// person dragging the border, another window, the window being resized) is accepted: the total is scaled with it
// and nothing is asked back. `tries` (at most 3 per reason of its own) is reset only by (1). The copy on the phone
// layout never calls these. All times are ms.
export const ASK_MS = 1500, SETTLE_MS = 600, MAX_TRIES = 3;
export const newSizer = () => ({ total: null, ratio: 1, asked: 0, askedAt: 0, before: 0, tries: 0, sig: null, base: null,
  dirtyAt: 0, moved: false, converging: false, goal: 0, stuck: false });

// A new measured width `w` (`was`: the one before, null at first). `shown`: this window shows the dock's tab (else
// the size is not the dock's own).
export function sizerSize(sz, w, was, now, shown) {
  if (sz.asked) { // the result of our own step
    const moved = w - sz.before;
    if (Math.sign(moved) === Math.sign(sz.asked) && Math.abs(moved) > 1) sz.ratio = Math.abs(moved) / Math.abs(sz.asked);
    // Keep correcting (the app's px are not ours: zoom) only while the result is near the goal. Far off means something
    // else moved the split too (another copy, the person): accept it.
    sz.converging = sz.converging && Math.abs(sz.goal - w) <= 0.3 * Math.abs(sz.asked) + 8;
    sz.asked = 0;
    sz.base = w;
    return;
  }
  if (shown && was != null && sz.total != null && Math.abs(w - was) > 2) { sz.dirtyAt = now; sz.base ??= was; }
}

// Once an outside change has been still for SETTLE_MS: scale the total with it. True when that happened.
// `sig`: given when that change folded or unfolded the dock: the total stays (only the dock's share of it changed), and
// the new state asks for no step of its own. Opened past 40% it is accepted as on an open dock: the total grows to fit.
export function sizerSettle(sz, w, now, sig = null) {
  if (!sz.dirtyAt || sz.asked || now - sz.dirtyAt <= SETTLE_MS) return false;
  sz.dirtyAt = 0;
  if (sig != null) { sz.sig = sig; sz.converging = false; if (w > sz.total * CAP && sz.total > 0) sz.total = Math.round(w / CAP); }
  else if (sz.total != null && sz.base) sz.total = rescaleTotal(sz.total, sz.base, w);
  sz.base = w;
  return true;
}

// The pane.resize to ask for now, or null. `want`: the phones' width (layoutFor), `sig`: what the dock shows.
// `narrow`: the agent's pane is in the dock's tab (dockResize narrows through it); false: no narrowing step.
// A narrowing that gets no size back (the agent's pane is not beside the dock, so its border is another pane's, or the
// app clamped it) is not asked again until the dock has a new reason of its own (`sig`): one push of a stranger's
// border per reason at most.
export function sizerStep(sz, { w, want, hidden, sig, shown, now, narrow = true }) {
  if (!shown || !(w > 0)) return null;
  if (sz.asked && now - sz.askedAt > ASK_MS) { if (sz.asked < 0) sz.stuck = true; sz.asked = 0; } // no size came back
  if (sz.asked) return null;
  if (sz.total == null && !hidden) return null;
  let own = sz.converging;
  if (sig !== sz.sig) { sz.sig = sig; sz.tries = 0; sz.stuck = false; own = true; }
  const over = !sz.dirtyAt && !hidden && sz.total > 0 && w > sz.total * CAP + 2;
  if (!own && !over) return null;
  if (sz.tries >= MAX_TRIES) { sz.converging = false; return null; }
  const goal = hidden ? RAIL : targetWidth(want, sz.total ?? 0);
  const step = resizeStep(w, goal, sz.ratio);
  if (!step || (step.direction === "right" && (!narrow || sz.stuck))) { sz.converging = false; return null; }
  sz.tries++;
  sz.moved = true;
  sz.converging = own;
  sz.goal = goal;
  sz.before = w;
  sz.asked = step.direction === "left" ? step.px : -step.px;
  sz.askedAt = now;
  return step;
}

// The pane.resize call for a sizer step: `dock` is the dock's pane, `agent` the pane on its left (the launcher splits
// the dock to the right of the agent). Herdr moves the border on the side it is told, else (no pane there) the other
// one. So only the border between agent and dock moves, whatever is right of the dock (a second column): the dock
// widens by moving its own left border left, and narrows by the agent's right border moving right. Without the
// agent's pane in its tab: no narrowing (the dock's own "right" would widen it into its right neighbour).
export function dockResize(step, dock, agent) {
  if (!step || !dock) return null;
  if (step.direction === "left") return { pane: dock, direction: "left", px: step.px };
  return agent ? { pane: agent, direction: "right", px: step.px } : null;
}

// ---- the stream's life: `d` = { streaming, stopping, booted, startedAt, progressAt, err, errAt } ----
// Progress is a new frame or a new `hb` (stream.sh's heartbeat: a still screen sends no frames). "stop": streaming
// but 10 s without progress (it died, the machine slept): kill what is left; the next tick starts a new one.
// "start": not streaming, booted, and not within 60 s of an error stream.sh reported (no ffmpeg).
export const STREAM_DEAD_MS = 10000, ERR_RETRY_MS = 60000;
// A cold start takes 2 to 5 s, so the streams go on for a while after the dock's tab left the screen: coming back shows
// the live screen at once. Longer away: they stop, and the last picture stays up until the new stream's first one.
// `off`: the window hidden, the phone layout, the dock folded. `leftAt`: when the tab left the screen, 0: never shown.
export const WARM_MS = 600000;
export const streamsOn = ({ off, shown, leftAt }, now) => !off && (shown || (leftAt > 0 && now - leftAt < WARM_MS));
export function streamDue(d, now) {
  if (d.streaming) return now - Math.max(d.startedAt, d.progressAt) > STREAM_DEAD_MS ? "stop" : null;
  if (d.stopping || !d.booted) return null;
  return !d.err || now - d.errAt > ERR_RETRY_MS ? "start" : null;
}

// A stream is started only here (pollInfo, rotation, the 1 s watch), so an error's 60 s back-off always holds.
export const startDue = (d, now, idle) => !idle && streamDue(d, now) === "start";

// The frames on screen, oldest first, drawn stacked in one box with the newest on top. A new path's image loads
// asynchronously and draws nothing until it has, so the frames before it stay underneath: no dark flash between
// frames. gpui-kit's image() has no load or readiness signal (gpui-kit.d.ts: `image(path): NativeElement`, nothing
// else), so the stack can't keep "the last loaded one": it evicts by arrival. 6 deep covers a burst of 5 frames still
// loading; a longer burst of slow loads can still show the dark box. Known limit, kept until gpui-kit has a signal.
// In place, no allocation.
export const STACK = 6;
export function pushFrame(stack, path, max = STACK) {
  if (stack[stack.length - 1] !== path) {
    stack.push(path);
    while (stack.length > max) stack.shift();
  }
  return stack;
}
