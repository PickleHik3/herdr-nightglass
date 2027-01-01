// nightglass: the screens an agent works on, shown beside it and on the Board: Android devices, or anything a command can
// take a picture of (a web page, another computer, a camera). Which ones exist is the person's own, in VIEWS_FILE in the
// Herdr home (FOR-AGENTS.md, Screens): none are named here, and without the file nothing is read or run.
// Who shows what is a lease, one file per view, on the machine the agents run on: in ~/.local/state/ad/leases/<view>
// (the android-control `ad` tool) or ~/.local/state/nightglass/views/<view> (tools/view/nightglass-view), with lines
// owner=, purpose=, expires= (epoch s), started_emu=, since=, target= (what to show, for a command), terminal=
// <HC_TERMINAL_ID of the agent that took it> and terminal_core=<name of the core that terminal lives in>.
// The same file is in mods/nightglass/ (the launcher), mods/nightglass-emu/ (the dock) and mods/nightglass-phone/ (the
// phone's glyph); keep them byte-identical (scripts/check-emu.mjs fails otherwise). No imports, so node can test it.

export const VIEWS_FILE = "nightglass-views.json";
// The views by id, as the file gives them (useViews). A view is a slot: the lease files go by it.
//   Android: `serial`, and how its adb is reached. `on`: where it runs, as exec's `on` (null: the app's own machine).
//     `ssh`: how the stream reaches that adb from the app's machine (null: it is local). `adb`: the program there; a
//     leading "~/" is that machine's home. `phone`: a real device, listed only while connected or leased. `local`: the
//     machine (`uname -n`) the device is on, which needs no ssh. `direct`: { <uname -n>: settings } for a machine with a
//     way of its own; `connect` there: nothing else keeps the device connected to adb, so adbLine does.
//   A command: `picture` prints one JPEG or PNG each time it runs (picture-stream.sh), every `every` seconds; `w`, `h`:
//     the shape it is drawn in.
export const SLOTS = {};
let machines = [], machine = null, known = null, names = {}, hues = {};
// The Herdr machine the leases are read on, as exec's `on`: null is the app's own computer ("local" in the file).
export const leaseMachine = () => machine;
// Whether the file has been read (or found missing): until then nobody knows if there is anything to do.
export const viewsKnown = () => known !== null;

const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const text = (v) => typeof v === "string" && v ? v : null;
// Takes the file's text (null: no such file). True when something changed. Text that isn't JSON (half saved) is skipped.
//   { "machines": ["<Herdr machine>" | "local", ...], "ssh": "<ssh host of that machine>", "views": { "<id>": view } }
export function useViews(raw) {
  const t = raw ?? "";
  if (t === known) return false;
  let f = {};
  if (t) try { f = JSON.parse(t); } catch { return false; }
  known = t;
  if (!isObj(f)) f = {};
  for (const k of Object.keys(SLOTS)) delete SLOTS[k];
  names = {}; hues = {};
  const list = Object.entries(isObj(f.views) ? f.views : {}).filter(([id, v]) => /^[\w.-]+$/.test(id) && isObj(v) && (text(v.picture) || text(v.serial)));
  machines = list.length ? (Array.isArray(f.machines) ? f.machines : ["local"]).filter(text) : [];
  const at = (n) => n === "local" ? null : n;
  machine = machines.length ? at(machines[0]) : null;
  for (const [id, v] of list) {
    if (text(v.name)) names[id] = v.name;
    if (Number.isInteger(v.color) && v.color >= 0 && v.color <= 8) hues[id] = v.color;
    if (text(v.picture)) {
      const m = /^(\d+)x(\d+)$/.exec(v.size ?? "");
      SLOTS[id] = { picture: v.picture, every: v.every > 0 ? Math.max(0.1, Number(v.every)) : 1, w: m && Number(m[1]) || 1280, h: m && Number(m[2]) || 800, on: null, ssh: null };
    } else {
      const own = text(v.ssh);
      SLOTS[id] = { serial: v.serial, on: own ? null : machine, ssh: own ?? text(f.ssh), adb: text(v.adb) ?? "adb", ...(own ? {} : { keeper: true }),
        ...(v.phone ? { phone: true } : {}), ...(text(v.host) ? { local: v.host } : {}), ...(isObj(v.direct) ? { direct: v.direct } : {}) };
    }
  }
  return true;
}
// Reads the file with `read` (-> Promise of its text), at most every VIEWS_MS. Resolves to whether the views changed.
const VIEWS_MS = 5000;
let askedAt = -Infinity, asking = null;
export function loadViews(read, now = Date.now()) {
  if (asking) return asking;
  if (now - askedAt < VIEWS_MS) return Promise.resolve(false);
  askedAt = now;
  const take = (t) => { asking = null; return useViews(t); };
  return asking = Promise.resolve().then(read).then(take, () => take(null));
}
// Each app names its machines itself, so the leases are on the first of the file's names that this app has (from its
// `machines()`; its own computer has the name null). False when it has none of them: then nothing reads leases.
// A list that is not an array (not known yet) keeps the current one.
export function useLeaseMachine(ms) {
  if (!machines.length) return false;
  if (!Array.isArray(ms)) return true;
  const name = machines.find(n => n === "local" || ms.some(m => m?.name === n));
  if (!name) return false;
  machine = name === "local" ? null : name;
  for (const s of Object.values(SLOTS)) if (s.keeper) s.on = machine;
  return true;
}
// What the views are called together: only Android devices are emulators.
export const androidOnly = () => { const all = Object.values(SLOTS); return all.length > 0 && all.every(s => !s.picture); };
export const hasAndroid = () => Object.values(SLOTS).some(s => s.serial);
export const viewsWord = () => androidOnly() ? "Emulators" : "Screens";

// A slot's settings as seen from the app's machine (`host`: its `uname -n`): a slot whose emulator is on that very
// machine runs its adb there directly, not over ssh to itself. A device with a `direct` way from that machine takes it.
export function slotFor(slot, host) {
  const s = SLOTS[slot];
  if (host && s?.direct?.[host]) return { ...s, on: null, ssh: null, ...s.direct[host] };
  return s && s.local && host && s.local === host ? { ...s, on: null, ssh: null } : s;
}

// One word for a POSIX shell, single-quoted.
export const q = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
// One word for the login shell that ssh hands a remote command to, which may be fish. Inside single quotes fish reads \' and \\ as escapes and sh does not, so q's '\'' breaks there. Here ' and \
// go in double quotes instead, which both shells read the same.
const qLogin = (s) => `'${String(s).replace(/[\\']/g, (c) => (c === "'" ? `'"'"'` : `'"\\\\"'`))}'`;
// The adb program for a shell on its machine: a leading ~/ is that machine's home.
const adbSh = (adb) => adb.startsWith("~/") ? `"$HOME"/${q(adb.slice(2))}` : q(adb);
// One adb command for a slot, as a shell line to run with exec's `on: cfg.on`. A slot with `ssh` but no Herdr machine
// (`on` null) is reached over ssh from the app's machine; `sh -c` there, whatever the login shell.
export const adbLine = (cfg, serial, args) => {
  const adb = adbSh(cfg.adb), at = `${adb} -s ${q(serial)}`;
  const up = cfg.connect ? `${at} get-state >/dev/null 2>&1 || timeout 5 ${adb} connect ${q(serial)} >/dev/null 2>&1; ` : "";
  const cmd = `${up}${at} ${args}`;
  return cfg.on == null && cfg.ssh ? `ssh -o BatchMode=yes -o ConnectTimeout=5 ${q(cfg.ssh)} ${q(`sh -c ${qLogin(cmd)}`)}` : cmd;
};

// Prints the machine's clock (so expiry is judged on its own clock) and every lease file. Hidden files are skipped.
export const LEASE_SCRIPT = 'echo "now=$(date +%s)"; for f in "$HOME/.local/state/ad/leases"/* "$HOME/.local/state/nightglass/views"/*; do [ -f "$f" ] || continue; echo "@lease ${f##*/}"; cat "$f"; echo; done';

// { now, leases: [{ slot, owner, purpose, expires, since, started, serial, target, terminal, core }] } from LEASE_SCRIPT's output.
export function parseLeases(text) {
  const out = { now: null, leases: [] };
  let cur = null;
  for (const raw of String(text ?? "").split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("@lease ")) {
      cur = { slot: line.slice(7).trim(), owner: null, purpose: "", expires: 0, since: 0, started: false, serial: null, target: null, terminal: null, core: null };
      out.leases.push(cur);
      continue;
    }
    const i = line.indexOf("=");
    if (i < 0) continue;
    const k = line.slice(0, i), v = line.slice(i + 1);
    if (!cur) { if (k === "now") out.now = Number(v) || null; continue; }
    if (k === "owner") cur.owner = v;
    else if (k === "purpose") cur.purpose = v;
    else if (k === "expires") cur.expires = Number(v) || 0;
    else if (k === "since") cur.since = Number(v) || 0;
    else if (k === "started_emu") cur.started = v === "1";
    else if (k === "serial") cur.serial = v || null;
    else if (k === "target") cur.target = v || null;
    else if (k === "terminal") cur.terminal = v || null;
    else if (k === "terminal_core") cur.core = v || null;
  }
  return out;
}

// A bare terminal id is an address on the lease machine's own core, called "default" (the basename of
// $HC_TERMINAL_SOCKET). A lease from another core (a sandbox) names a terminal that is not "server/<id>": ignored.
// terminal_core absent means a lease written before `ad` recorded it: treated as default for now (drop this once no
// such lease can be live; leases expire within hours).
export const ownCore = (l) => l.core == null || l.core === "default";

// The unexpired leases of slots the dock can show that name a terminal of the default core, judged on the lease
// machine's clock (else `nowS`, epoch seconds).
export function liveLeases(parsed, nowS) {
  const now = parsed?.now ?? nowS;
  return (parsed?.leases ?? []).filter(l => SLOTS[l.slot] && l.terminal && ownCore(l) && l.expires > now);
}

// The app address of the terminal that holds a lease: "server/t142", or "t142" on the app's own computer.
export const leaseAddress = (l) => l.terminal.includes("/") || machine === null ? l.terminal : `${machine}/${l.terminal}`;

// Whether the terminal at `address` still shows something, also a view this app has no settings for: its pane is the core's,
// so another device may be showing it. Yes too for a terminal that is not on the lease machine: nothing is known of it here.
export function stillLeased(parsed, nowS, address) {
  const now = parsed?.now ?? nowS, on = address?.includes("/") ? address.slice(0, address.indexOf("/")) : null;
  return on !== machine || (parsed?.leases ?? []).some(l => l.terminal && ownCore(l) && l.expires > now && leaseAddress(l) === address);
}

// What people call the views. A slot is a view's id: the lease files, `ad`'s log, its targets file and everything here
// go by it, and only what is drawn takes the name.
export const nameOf = (slot) => names[slot] ?? slot;
// The slots in the file's order, each with its colour: an index into the palette's machine colours (lib.js PALETTES mach:
// 0 fg, 1 blue, 2 sky, 3 teal, 4 green, 5 amber, 6 orange, 7 rose, 8 violet). Without a `color` of its own: one of those
// away from the status colours, by its place.
const SPARE_HUES = [2, 8, 6, 3, 1, 0];
export const slotOrder = () => Object.keys(SLOTS);
export const slotHue = (slot) => hues[slot] ?? SPARE_HUES[Math.max(0, slotOrder().indexOf(slot)) % SPARE_HUES.length];

// Shared value: every Android device and its lease, kept by the sidebar (mods/nightglass/devices.js deviceList).
export const DEVICES_KEY = "nightglass.devices";
// A length of time in minutes: "<1m", "27m", "1h 05m".
export function spanText(ms) {
  const m = Math.floor(ms / 60000);
  return !(m >= 1) ? "<1m" : m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
}

// ---- whose dock ----
// Each agent has its own dock, beside it. Herdr's panes() gives a mod pane no props, so the dock's pane carries its
// agent in its name, "Emulators · t142" (pane.rename, kept with the tab and seen by every window). A dock not named
// yet (just split, or from before this) is known by its place: panes() lists a tab in layout order, and the launcher
// splits the dock to the right of its agent, so it follows that agent's pane.
export const DOCK_MOD = "nightglass-emu";
const DOCK_NAMES = ["Emulators", "Screens"];
// Shared value: the height of each agent's dock below its header, { <bare terminal id>: px }. The dock writes it, the
// outline round the two cards reads it (mods/nightglass/outline.js): side by side, they are equally high.
export const DOCK_SIZES_KEY = "nightglass-emu.heights";
// An address without its machine part: windows name the machines differently, the ids are the core's.
export const bareId = (a) => a.slice(a.lastIndexOf("/") + 1);
export const dockName = (terminal) => `${viewsWord()} · ${bareId(terminal)}`;
// The agent's bare terminal id in a dock pane's name, or null. Either word: it was named with the views of that moment.
export const dockTag = (p) => {
  const w = typeof p?.name === "string" ? DOCK_NAMES.find(n => p.name.startsWith(`${n} · `)) : null;
  return w ? p.name.slice(w.length + 3).trim() || null : null;
};
// A name the dock may replace: none, or one of its own without an agent.
export const dockUnnamed = (p) => !p?.name || DOCK_NAMES.includes(p.name);
// The bare terminal id of the pane just before `p` in its tab, or null (none, or a mod pane).
function before(panes, p) {
  const mine = panes.filter(x => x.tab === p.tab), t = mine[mine.findIndex(x => x.pane === p.pane) - 1]?.terminal;
  return t ? bareId(t) : null;
}
// The dock of agent `terminal` in `tab` (this window's names), or null.
export function dockOf(panes, tab, terminal) {
  const docks = (panes ?? []).filter(p => p.mod === DOCK_MOD && p.tab === tab), id = bareId(terminal);
  return docks.find(p => dockTag(p) === id) ?? docks.find(p => !dockTag(p) && before(panes, p) === id) ?? null;
}
// The agent's pane when the dock `p` sits right after it, nothing zoomed. Else null.
export function joinedTo(panes, p, terminal) {
  if (!p || !terminal || p.zoomed) return null;
  const mine = (panes ?? []).filter(x => x.tab === p.tab);
  const a = mine[mine.findIndex(x => x.pane === p.pane) - 1];
  return a?.terminal && bareId(a.terminal) === bareId(terminal) && !a.zoomed ? a : null;
}
// Whether a tab shows as one card (mods/nightglass/seam.js): it holds an agent and the dock right beside it, nothing
// else, and neither is zoomed. With other panes in the tab every pane is a card of its own: Herdr has one gap for the
// whole tab and draws no line between panes, so without the gap nobody can see where one terminal ends.
export function seamless(all, tab) {
  const mine = (all ?? []).filter(p => p.tab === tab);
  return !!tab && !mine.some(p => p.zoomed) && mine.length === 2 && paired(mine, 1);
}
// Whether the dock at place i of a tab's panes (layout order) is right after the agent it belongs to.
const paired = (mine, i) => {
  const a = mine[i - 1], tag = dockTag(mine[i]);
  return mine[i]?.mod === DOCK_MOD && !!a?.terminal && (!tag || tag === bareId(a.terminal));
};
// The terminals block a tab wants (mods/nightglass/seam.js): "joined" for a tab that shows as one card, "main" for one
// with more cards. A tab with one pane looks the same in either, so it keeps the block that shows (`shown`): no switch.
// The two blocks give every pane the same size (layouts/nightglass.json: same gap and lines, some of them clear), so
// a switch only repaints. Herdr sizes hidden tabs by the block that shows: with other sizes every terminal in them was
// resized, and its program redrew, on the way out and again on the way back. A layout without "joined" keeps "main".
export const blockFor = (hasJoined, all, tab, shown = "joined") => {
  if (!hasJoined) return "main";
  if (seamless(all, tab)) return "joined";
  return (all ?? []).filter(p => p.tab === tab).length === 1 && shown !== "main" ? "joined" : "main";
};
