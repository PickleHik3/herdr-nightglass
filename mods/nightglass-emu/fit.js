// nightglass-emu: the dock's geometry (design/redesign/EmuPane.dc.html, Phone.dc.html). Logical px throughout.
// No imports, so node can test it (scripts/check-emu.mjs).

export const HEAD = 36, FOOT = 48, PAD = 16, RAIL = 52, CAP = 0.4;
const LABELS = 52;  // two devices: the label row above each phone and the meta row below (18 + 8 each)

// A phone frame `w` wide around a screen of `aspect` (height / width): its bezel and height.
export const bezel = (w) => Math.max(2, Math.round(w * 0.025));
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
export function layoutFor(n, W, H, aspect) {
  const stage = Math.max(80, H - HEAD - FOOT - 2 * PAD);
  if (n <= 1) {
    const want = widthFor(stage, aspect, 320);
    const phone = Math.max(40, Math.min(want, W - 96));
    return { phone, thumb: 0, want: want + 96 };
  }
  if (n === 2) {
    const want = widthFor(stage - LABELS, aspect, 260);
    const phone = Math.max(40, Math.min(want, Math.floor((W - 88) / 2)));
    return { phone, thumb: 0, want: 2 * want + 88 };
  }
  const thumbOf = (pw) => widthFor(Math.floor((frameH(pw, aspect) - 16 - 2 * 22) / 2), aspect, 160);
  const want = widthFor(stage - LABELS, aspect, 300);
  let phone = want;
  while (phone > 40 && phone + thumbOf(phone) + 80 > W) phone--;
  return { phone, thumb: thumbOf(phone), want: want + thumbOf(want) + 80 };
}

// The width to ask for: the phones' want, never more than 40% of the dock and the agent's pane together (`total`).
export const targetWidth = (want, total) => Math.round(total > 0 ? Math.min(want, total * CAP) : want);

// pane.resize for the dock (the right pane) to go from `w` to `target`: "left" moves the border left (wider),
// "right" narrower. `ratio`: measured width change per px asked (1 when unknown). null when close enough.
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

// The pane or window was resized by something other than the dock's own steps: the dock went from `base` to `w`, so
// the dock and agent pane together (`total`) changed by the same ratio (Herdr keeps split ratios on a window resize).
export const rescaleTotal = (total, base, w) => base > 0 && w > 0 && total > 0 ? Math.round(total * w / base) : total;
