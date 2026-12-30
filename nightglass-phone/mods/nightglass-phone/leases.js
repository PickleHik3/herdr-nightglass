// nightglass: Android emulator leases, as the android-control `ad` tool keeps them. One file per slot in
// ~/.local/state/ad/leases/<slot> on the lease machine, with lines owner=, purpose=, expires= (epoch s), started_emu=,
// since=, terminal=<HC_TERMINAL_ID of the agent that took it> and terminal_core=<name of the core that terminal lives in>.
// The same file is in mods/nightglass/ (the launcher), mods/nightglass-emu/ (the dock) and mods/nightglass-phone/ (the
// phone's emulator glyph); keep them byte-identical (scripts/check-emu.mjs fails otherwise). No imports, so node can
// test it.

// The Herdr machine that keeps the leases (and runs the emu/emu2 emulators). Each app names its machines itself, so
// this is the first of these names that the app has (`useLeaseMachine`, from its `machines()`); "server" until then.
export const LEASE_MACHINES = ["server", "build"];
let machine = LEASE_MACHINES[0];
export const leaseMachine = () => machine;
// Picks the name from the app's machine list; null when the app has none of them (then nothing reads leases).
// A list that is not an array (not known yet) keeps the current name.
export function useLeaseMachine(ms) {
  if (!Array.isArray(ms)) return machine;
  const name = LEASE_MACHINES.find(n => ms.some(m => m?.name === n));
  if (!name) return null;
  if (name !== machine) { machine = name; for (const s of Object.values(SLOTS)) if (s.ssh === LEASE_SSH) s.on = name; }
  return name;
}
// The ssh host the app's machine reaches it by, for the live stream (ssh as configured there).
export const LEASE_SSH = "build";

// The slots the dock can show. `on`: where its adb runs, as exec's `on` (null: the app's own machine). `ssh`: how
// the stream reaches that adb from the app's machine (null: it is local). `adb`: the adb program there; a leading
// "~/" is that machine's home.
// adb is not on the PATH of a non-interactive ssh or exec there.
const SDK_ADB = "~/Android/Sdk/platform-tools/adb";
export const SLOTS = {
  emu: { serial: "emulator-5554", on: LEASE_MACHINES[0], ssh: LEASE_SSH, adb: SDK_ADB },
  emu2: { serial: "emulator-5556", on: LEASE_MACHINES[0], ssh: LEASE_SSH, adb: SDK_ADB },
  // The office laptop's Windows-side emulator, through its CachyOS WSL (no Herdr machine there): from any other app
  // machine every adb command and the stream go over ssh, so that machine needs an `laptop` ssh alias. An app
  // running in that WSL itself (`local`: its `uname -n`) uses its adb directly. scrcpy and python3 there give the
  // exact-frame stream (stream.sh).
  office: { serial: "127.0.0.1:5555", on: null, ssh: "laptop", adb: "~/.local/bin/adb", local: "laptop-host" },
  // desk-ssh's two emulators, reached like the office one; the app on desk itself uses its adb directly.
  desk: { serial: "127.0.0.1:5561", on: null, ssh: "desk-ssh", adb: "adb", local: "desk-host" },
  desk2: { serial: "127.0.0.1:5563", on: null, ssh: "desk-ssh", adb: "adb", local: "desk-host" },
  // Real devices (`phone`: listed only while connected or leased), on the lease machine's adb over Tailscale. `direct`:
  // the app's machines (`uname -n`) that reach the device themselves, and how. desk has a direct link to the handset, the
  // others only Tailscale's relay; the handset takes adb from those two machines' keys only. `connect`: nothing else there
  // keeps the device connected to adb, so adbLine does.
  handset: { serial: "192.0.2.21:5555", on: LEASE_MACHINES[0], ssh: LEASE_SSH, adb: SDK_ADB, phone: true,
    direct: { desk-host: { on: null, ssh: null, adb: "adb", connect: true } } },
  // `board`: on the Board whenever it is connected, leased or not (devices.js boardDevs).
  tablet: { serial: "192.0.2.20:5555", on: LEASE_MACHINES[0], ssh: LEASE_SSH, adb: SDK_ADB, phone: true, board: true },
};

// A slot's settings as seen from the app's machine (`host`: its `uname -n`): a slot whose emulator is on that very
// machine runs its adb there directly, not over ssh to itself. A device with a `direct` way from that machine takes it.
export function slotFor(slot, host) {
  const s = SLOTS[slot];
  if (host && s?.direct?.[host]) return { ...s, ...s.direct[host] };
  return s && s.local && host && s.local === host ? { ...s, ssh: null } : s;
}

// One word for a POSIX shell, single-quoted.
export const q = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
// One word for the login shell that ssh hands a remote command to, which may be fish (desk and laptop log in with
// fish). Inside single quotes fish reads \' and \\ as escapes and sh does not, so q's '\'' breaks there. Here ' and \
// go in double quotes instead, which both shells read the same.
const qLogin = (s) => `'${String(s).replace(/[\\']/g, (c) => (c === "'" ? `'"'"'` : `'"\\\\"'`))}'`;
// The adb program for a shell on its machine: a leading ~/ is that machine's home.
const adbSh = (adb) => adb.startsWith("~/") ? `"$HOME"/${q(adb.slice(2))}` : q(adb);
// One adb command for a slot, as a shell line to run with exec's `on: cfg.on`. A slot with `ssh` but no Herdr machine
// (`on` null, the office laptop) is reached over ssh from the app's machine; `sh -c` there, whatever the login shell.
export const adbLine = (cfg, serial, args) => {
  const adb = adbSh(cfg.adb), at = `${adb} -s ${q(serial)}`;
  const up = cfg.connect ? `${at} get-state >/dev/null 2>&1 || timeout 5 ${adb} connect ${q(serial)} >/dev/null 2>&1; ` : "";
  const cmd = `${up}${at} ${args}`;
  return cfg.on == null && cfg.ssh ? `ssh -o BatchMode=yes -o ConnectTimeout=5 ${q(cfg.ssh)} ${q(`sh -c ${qLogin(cmd)}`)}` : cmd;
};

// Prints the machine's clock (so expiry is judged on its own clock) and every lease file. Hidden files are skipped.
export const LEASE_SCRIPT = 'echo "now=$(date +%s)"; for f in "$HOME/.local/state/ad/leases"/*; do [ -f "$f" ] || continue; echo "@lease ${f##*/}"; cat "$f"; echo; done';

// { now, leases: [{ slot, owner, purpose, expires, since, started, serial, terminal, core }] } from LEASE_SCRIPT's output.
export function parseLeases(text) {
  const out = { now: null, leases: [] };
  let cur = null;
  for (const raw of String(text ?? "").split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("@lease ")) {
      cur = { slot: line.slice(7).trim(), owner: null, purpose: "", expires: 0, since: 0, started: false, serial: null, terminal: null, core: null };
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

// The app address of the terminal that holds a lease: "server/t142".
export const leaseAddress = (l) => l.terminal.includes("/") ? l.terminal : `${machine}/${l.terminal}`;

// What people call the devices. A slot is a device's id: the lease files, `ad`'s log, its targets file and everything
// here go by it, and only what is drawn takes the name. `ad` prints the same names (its `name=`, as local-1).
const NAMES = { emu: "Local 1", emu2: "Local 2", office: "Laptop", desk: "Desk 1", desk2: "Desk 2", handset: "Handset", tablet: "Tablet" };
export const nameOf = (slot) => NAMES[slot] ?? slot;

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
export const DOCK_NAME = "Emulators";
// Shared value: the height of each agent's dock below its header, { <bare terminal id>: px }. The dock writes it, the
// outline round the two cards reads it (mods/nightglass/outline.js): side by side, they are equally high.
export const DOCK_SIZES_KEY = "nightglass-emu.heights";
// An address without its machine part: windows name the machines differently, the ids are the core's.
export const bareId = (a) => a.slice(a.lastIndexOf("/") + 1);
export const dockName = (terminal) => `${DOCK_NAME} · ${bareId(terminal)}`;
// The agent's bare terminal id in a dock pane's name, or null.
export const dockTag = (p) => typeof p?.name === "string" && p.name.startsWith(`${DOCK_NAME} · `) ? p.name.slice(DOCK_NAME.length + 3).trim() || null : null;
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
