// nightglass: each agent's status over the last 4 hours, for the strip on the Board's project tiles. Herdr keeps only the
// current status, so the mod notes every change it sees while the app is open. Tests: scripts/check-projects.mjs.
import { shared, setShared } from "herdr";

export const HISTORY_KEY = "nightglass.history"; // { [terminal address]: [[status, since], …] }, "?" while the app was closed
export const SPAN = 4 * 3600000;
const KEEP = 100, AWAY = 3 * 60000;

// The history with today's statuses added; the same object when nothing changed. `seen`: when the app last looked, given
// on its first look only: a change after that happened at an unknown time.
export function noteStatuses(map, rows, now, seen = null) {
  let next = map;
  const put = (a, list) => { if (next === map) next = { ...map }; next[a] = list; };
  const here = new Set();
  for (const r of rows) {
    if (!r.agent || r.kind === "offline") continue;
    here.add(r.address);
    const list = map[r.address], since = Math.min(now, now - r.ms), last = list?.at(-1);
    if (!last) { put(r.address, [[r.kind, since]]); continue; }
    const away = seen != null && now - seen > AWAY && since > seen && last[1] < seen;
    if (last[0] === r.kind && !away) continue;
    const add = [...list, ...(away ? [["?", seen]] : []), [r.kind, Math.max(since, away ? seen : last[1])]];
    const first = add.findLastIndex(s => s[1] <= now - SPAN); // the one that covers the start of the strip
    put(r.address, first > 0 ? add.slice(first) : add);
  }
  const old = Object.keys(map).filter(a => !here.has(a));
  const drop = old.filter(a => map[a].at(-1)[1] < now - SPAN);
  if (Object.keys(next).length - drop.length > KEEP) drop.push(...old.filter(a => !drop.includes(a)));
  if (drop.length) { if (next === map) next = { ...map }; for (const a of drop) delete next[a]; }
  return next;
}

// The strip, oldest first: [{ k, from, to }] as shares of the 4 hours. Before the first note there is nothing.
export function stripOf(list, now) {
  const start = now - SPAN, at = (t) => Math.max(0, Math.min(1, (t - start) / SPAN));
  return (list ?? []).map(([k, t], i) => ({ k, from: at(t), to: at(list[i + 1]?.[1] ?? now) })).filter(s => s.to > s.from);
}

let first = true;
export function noteHistory(rows) {
  const now = Date.now();
  let seen = null;
  try {
    const at = Number(localStorage.getItem("historySeen")) || null;
    if (first) seen = at;
    if (first || !at || now - at > 60000) localStorage.setItem("historySeen", String(now));
  } catch { /* storage unavailable: a pause of the app is then drawn as the status before it */ }
  if (!rows.length) return; // nothing loaded yet: the first look is still to come
  first = false;
  const map = shared(HISTORY_KEY) ?? {}, next = noteStatuses(map, rows, now, seen);
  if (next !== map) setShared(HISTORY_KEY, next);
}
