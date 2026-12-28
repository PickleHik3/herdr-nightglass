// nightglass: what an agent's screen says, for the Board's project tiles (projectui.js): its last lines, the sentence that
// says what it is doing, and how full its context is. Read with `hc read` while the tiles show, and kept in the view only:
// a screen can hold anything, so it is never stored. Pure but for pollScreens; tests: scripts/check-projects.mjs.
import { hc } from "herdr";
import { windowHidden } from "./lib.js";
import { pickQuestion } from "./data.js";

const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007]*\u0007/g;
const RULE = /^\s*[─━═]{8,}/;
const PICTURE = /\u{10EEEE}\p{M}*/gu; // the cells of a picture (kitty's placeholder), which no font draws
const SAY = /^[●⏺•]\s+/;
const BUSY = /^[✻✽✶✳✢·*∗⠁-⣿]\s+\S.*(?:…|\bfor \d)/;
// Claude Code sums a quiet session up under its last answer.
const RECAP = /^※\s*recap:\s*(?:Goal:\s*)?/i;
// "Running 2 shell commands…" says less than the sentence before it.
const COUNTS = /^(?:Running|Ran|Reading|Read|Searching|Searched|Editing|Edited|Writing|Wrote|Listing|Listed|Calling|Called)\s+(?:for\s+)?\d+\s/;

// How full the context is, 0 to 100, from the agent's own status line (the last lines of its screen); null when it says nothing.
export function contextOf(lines) {
  for (const l of lines.slice(-10).reverse()) {
    const used = /\bctx\s+(\d{1,3}(?:\.\d+)?)%/i.exec(l) ?? /(\d{1,3}(?:\.\d+)?)%\/\d+(?:\.\d+)?[kM]\b/.exec(l);
    if (used) return Math.min(100, Math.round(Number(used[1])));
    const left = /(\d{1,3})%\s+context left/i.exec(l) ?? /context left[^%\d]*(\d{1,3})%/i.exec(l);
    if (left) return Math.max(0, 100 - Number(left[1]));
  }
  return null;
}

// The screen without the prompt box and what is under it: the last two rules close together near the end hold the prompt.
function withoutPrompt(lines) {
  let end = lines.length;
  while (end && !lines[end - 1].trim()) end--;
  let b = end - 1;
  while (b >= 0 && b > end - 14 && !RULE.test(lines[b])) b--;
  if (b < 0 || !RULE.test(lines[b])) return lines.slice(0, end);
  let a = b - 1;
  while (a >= 0 && a > b - 14 && !RULE.test(lines[a])) a--;
  return a >= 0 && RULE.test(lines[a]) ? lines.slice(0, a) : lines.slice(0, end);
}

const kindOf = (l) => SAY.test(l) ? "say" : BUSY.test(l) ? "busy" : /^\s*❯\s*\d/.test(l) ? "pick" : /^\s*(?:└\s+)?\$\s/.test(l) ? "cmd" : "";

// -> { lines: [{ t, k }], now, ctx, q }: `now` the agent's last sentence about its work, `q` its question.
export function readScreen(text) {
  const all = String(text ?? "").replace(ANSI, "").split("\n").map(l => l.replace(/\u00a0/g, " ").replace(/⎿/g, "└").trimEnd());
  const body = withoutPrompt(all);
  const tip = body.findLastIndex(l => /^\s*└\s+Tip:/.test(l)); // the tip under the progress line, last on the screen
  const lines = [];
  for (const l of tip >= body.length - 5 && tip >= 0 ? body.slice(0, tip) : body) {
    if (l && !l.replace(PICTURE, "").replace(/[\s─-╿]/g, "")) continue; // a rule, a picture, an empty box
    if (/^\s*\(ctrl\+b to run in background\)/.test(l)) continue;
    if (!l && (!lines.length || !lines.at(-1).t)) continue;
    lines.push({ t: l, k: kindOf(l) });
  }
  while (lines.length && !lines.at(-1).t) lines.pop();
  let now = null;
  // The sentence that starts at line i, with the lines it runs on.
  const whole = (i, head) => {
    let s = lines[i].t.replace(head, "");
    for (let j = i + 1; j < lines.length && /^ {2,3}[^\s└$]/.test(lines[j].t) && !lines[j].k; j++) s += ` ${lines[j].t.trim()}`;
    return s;
  };
  for (let i = lines.length - 1; i >= 0; i--) {
    if (RECAP.test(lines[i].t) && !now) { now = whole(i, RECAP).replace(/\s*\((?:turn off|disable)[^)]*\)?$/, "").replace(/^\p{Ll}/u, c => c.toUpperCase()); break; }
    if (lines[i].k !== "say") continue;
    const s = whole(i, SAY).replace(/\s+·\s+(?:summary|(?:\d+[hms]\s*)+…?)$/, "");
    now ??= s;
    if (!COUNTS.test(s)) { now = s; break; }
  }
  if (!now) { // an agent that doesn't mark its sentences (Pi): its last paragraph
    let i = lines.length - 1;
    while (i >= 0 && !/^ {0,2}\p{L}/u.test(lines[i].t)) i--;
    while (i > 0 && /^ {0,2}\p{L}/u.test(lines[i - 1].t)) i--;
    const s = [];
    for (; i >= 0 && lines[i]?.t; i++) s.push(lines[i].t.trim());
    now = s.join(" ") || null;
  }
  return { lines, now: now && now.length > 240 ? `${now.slice(0, 239)}…` : now, ctx: contextOf(all.filter(l => l)), q: pickQuestion(body.join("\n")) };
}

// Reads the agents' screens into view.screens ({ [address]: { at, kind, lines, now, ctx, q } }): a working or waiting one at
// every call, a quiet one when its status changed and every 30 s. Redraws only when something new came.
const QUIET = 30000, MOST = 40, TOGETHER = 10;
export function pollScreens(view, cx, rows) {
  if (view.screensBusy || windowHidden()) return;
  const known = view.screens ??= {}, now = Date.now();
  const want = rows.filter(r => r.agent && r.kind !== "offline").filter(r => {
    const s = known[r.address];
    return !s || s.kind !== r.kind || r.kind === "working" || r.kind === "waiting" || now - s.at > QUIET;
  }).slice(0, MOST);
  if (!want.length) return;
  view.screensBusy = true;
  cx.spawn(async (cx) => {
    let fresh = false;
    const read = async (r) => {
      let s = null;
      try { const res = await hc(["read", r.address]); if (res.code === 0) s = res.stdout; } catch { /* gone or unreachable: the last one stays */ }
      const was = known[r.address];
      if (s == null || (was && was.text === s)) { known[r.address] = { lines: [], now: null, ctx: null, q: null, text: null, ...was, at: now, kind: r.kind }; return; }
      known[r.address] = { ...readScreen(s), text: s, at: now, kind: r.kind };
      fresh = true;
    };
    for (let i = 0; i < want.length; i += TOGETHER) await Promise.all(want.slice(i, i + TOGETHER).map(read));
    const live = new Set(rows.map(r => r.address));
    for (const a of Object.keys(known)) if (!live.has(a)) delete known[a];
    view.screensBusy = false;
    if (fresh) cx.notify();
  });
}
