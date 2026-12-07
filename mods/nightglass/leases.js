// nightglass: Android emulator leases, as the android-control `ad` tool keeps them. One file per slot in
// ~/.local/state/ad/leases/<slot> on the lease machine, with lines owner=, purpose=, expires= (epoch s), started_emu=,
// since=, terminal=<HC_TERMINAL_ID of the agent that took it> and terminal_core=<name of the core that terminal lives in>.
// The same file is in mods/nightglass/ (the launcher) and mods/nightglass-emu/ (the dock); keep them byte-identical
// (scripts/check-emu.mjs fails otherwise). No imports, so node can test it.

// The Herdr machine that keeps the leases (and runs the emu/emu2 emulators): its name in `hc machine ls`.
export const LEASE_MACHINE = "server";
// The ssh host the app's machine reaches it by, for the live stream (ssh as configured there).
export const LEASE_SSH = "amal-build";

// The slots the dock can show. `on`: where its adb runs, as exec's `on` (null: the app's own machine). `ssh`: how
// the stream reaches that adb from the app's machine (null: it is local). `adb`: the adb program there; a leading
// "~/" is that machine's home.
// adb is not on the PATH of a non-interactive ssh or exec there.
const SDK_ADB = "~/Android/Sdk/platform-tools/adb";
export const SLOTS = {
  emu: { serial: "emulator-5554", on: LEASE_MACHINE, ssh: LEASE_SSH, adb: SDK_ADB },
  emu2: { serial: "emulator-5556", on: LEASE_MACHINE, ssh: LEASE_SSH, adb: SDK_ADB },
  office: { serial: "127.0.0.1:5555", on: null, ssh: null, adb: "~/.local/bin/adb" },
};

// Prints the machine's clock (so expiry is judged on its own clock) and every lease file. Hidden files are skipped.
export const LEASE_SCRIPT = 'echo "now=$(date +%s)"; for f in "$HOME/.local/state/ad/leases"/*; do [ -f "$f" ] || continue; echo "@lease ${f##*/}"; cat "$f"; echo; done';

// { now, leases: [{ slot, owner, purpose, expires, since, started, terminal, core }] } from LEASE_SCRIPT's output.
export function parseLeases(text) {
  const out = { now: null, leases: [] };
  let cur = null;
  for (const raw of String(text ?? "").split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("@lease ")) {
      cur = { slot: line.slice(7).trim(), owner: null, purpose: "", expires: 0, since: 0, started: false, terminal: null, core: null };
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
    else if (k === "terminal") cur.terminal = v || null;
    else if (k === "terminal_core") cur.core = v || null;
  }
  return out;
}

// A bare terminal id is an address on the lease machine's own core, called "default" (the basename of
// $HC_TERMINAL_SOCKET). A lease from another core (a sandbox) names a terminal that is not "server/<id>": ignored.
// terminal_core absent means a lease written before `ad` recorded it: treated as default for now (drop this once no
// such lease can be live; leases expire within hours).
const ownCore = (l) => l.core == null || l.core === "default";

// The unexpired leases of slots the dock can show that name a terminal of the default core, judged on the lease
// machine's clock (else `nowS`, epoch seconds).
export function liveLeases(parsed, nowS) {
  const now = parsed?.now ?? nowS;
  return (parsed?.leases ?? []).filter(l => SLOTS[l.slot] && l.terminal && ownCore(l) && l.expires > now);
}

// The app address of the terminal that holds a lease: "server/t142".
export const leaseAddress = (l) => l.terminal.includes("/") ? l.terminal : `${LEASE_MACHINE}/${l.terminal}`;
