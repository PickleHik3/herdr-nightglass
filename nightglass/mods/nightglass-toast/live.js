// nightglass: Herdr's live data, read once per render. Every call copies the data out of the app (theme() 35 µs, panes()
// 0.2 ms, terminals() 0.5 ms), and the app stops a render after 50 ms ("This view could not be re-rendered: interrupted").
// The sidebar alone asked for the theme 260 times. Inside oneRead() each of these is read the first time it is
// asked for and then reused; outside it (timers, clicks) every call reads the app.
import * as H from "herdr";

const LIFE_MS = 60; // a render the app stopped never gets to `finally`: what it read is not used after this
let kept = null, until = 0;
const once = (name) => () => {
  if (!kept || Date.now() > until) return H[name]();
  if (!kept.has(name)) kept.set(name, H[name]());
  return kept.get(name);
};
export const theme = once("theme");
export const keys = once("keys");
export const layout = once("layout");
export const settings = once("settings");
export const spaces = once("spaces");
export const panes = once("panes");
export const terminals = once("terminals");
export const agents = once("agents");
export const machines = once("machines");
export function oneRead(render) {
  kept = new Map(); until = Date.now() + LIFE_MS;
  try { return render(); } finally { kept = null; }
}
