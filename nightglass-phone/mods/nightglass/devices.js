// nightglass: every Android device of the android-control skill (`ad`) and who has it: the emulator slots, and the phones
// that are connected or leased. The sidebar reads it (main.js) and shares it under DEVICES_KEY; deviceui.js draws it.
//
// A lease file only says until when a device is taken. Whether anybody still uses it comes from the same machine:
//   idle   `ad` logs every command when it ends (~/.local/state/ad/log/<day>.jsonl, no owner, but the device): the end of
//          the last one on the device that was not about leases, or the start of the lease. Nothing for IDLE_MS: idle
//          since then. One that still runs (a long logcat) is not in the log yet, so the running ones are asked too.
//   gone   the lease's owner is a Claude session; the running ones are in ~/.claude*/sessions/<pid>.json. A session that
//          ended or was cleared can't release its lease any more: it runs out by itself.
// An emulator can be banned from the list (deviceui.js): `ad` then keeps every agent off it, until it is allowed again.
// No imports from Herdr: its calls come in as `h`, so node can test this file (scripts/check-devices.mjs).
import { SLOTS, LEASE_SSH, LEASE_SCRIPT, parseLeases, leaseAddress, ownCore, leaseMachine, useLeaseMachine, DEVICES_KEY, spanText } from "./leases.js";

export const READ_MS = 10000;
export const IDLE_MS = 10 * 60000;  // as long as `ad` keeps a lease alive after its holder's last command (LEASE_IDLE)
export const GONE_MS = 2 * 60000;   // a missing session counts only with no use for this long, and on two reads in a row
const AWAY_MS = 5000;               // no tick for this long: a hidden sidebar's timers stop, so it never sees that it is hidden
const LOST_MS = 20000;              // a read without an answer for this long (exec gives up after 15 s) has lost it: hidden meanwhile
const STALE_MS = 30000;             // no good read for this long: nothing is shown rather than old times

// After LEASE_SCRIPT's output and a "@@devices" line: `slot|phone <name> <serial>` for ad's named targets (a slot is one ad
// can start and stop) and `addr <name> <ip:port>` for a phone given by host name, as `ad` connects it by address; `up <serial>` for what the machine's running adb server has connected (never starts one),
// `session <id>` for each running Claude session (the first sessionId in its file: former ones follow), `busy <device>` for
// an `ad` command running now, `ban <slot>` for an emulator the user banned, `used <device> <ms>` for the end of the last command on each device. The log is read backwards and only until every leased device has been seen.
export const DEVICE_SCRIPT = `${LEASE_SCRIPT}; echo "@@devices"
now=$(date +%s); S="$HOME/.local/state/ad"; T="$HOME/.config/ad/targets"; want=
for f in "$S/leases"/*; do [ -f "$f" ] || continue; e=$(sed -n 's/^expires=//p' "$f"); [ "\${e:-0}" -gt "$now" ] && want="$want \${f##*/}"; done
for f in "$S/leases"/.ban.*; do case "$f" in *.tmp) ;; *) [ -f "$f" ] && echo "ban \${f##*/.ban.}";; esac; done
[ -f "$T" ] && awk '!/^#/ && NF { s = v = 0; for (i = 3; i <= NF; i++) { if ($i ~ /^#/) break; if (index($i, "start=") == 1) s = 1; if (index($i, "via=") == 1) v = 1 } print (s && v ? "slot" : "phone"), $1, ($2 ~ /:/ ? $2 : $2 ":5555") }' "$T" | while read -r k n s; do
  echo "$k $n $s"; [ "$k" = phone ] || continue
  case "\${s%:*}" in *[!0-9.]*) a=$(timeout 2 getent ahostsv4 "\${s%:*}" | awk 'NR == 1 { print $1 }'); [ -n "$a" ] && echo "addr $n $a:\${s##*:}";; esac
done
pgrep -x adb >/dev/null && "$HOME/Android/Sdk/platform-tools/adb" devices 2>/dev/null | awk 'NR > 1 && $2 == "device" { print "up", $1 }'
set --; for f in "$HOME"/.claude*/sessions/[0-9]*.json; do p=\${f##*/}; kill -0 "\${p%.json}" 2>/dev/null && set -- "$@" "$f"; done
[ $# -gt 0 ] && awk 'match($0, /"sessionId":"[^"]*"/) { print "session", substr($0, RSTART + 13, RLENGTH - 14) }' "$@"
ps -eo args= | awk '$1 ~ /bash$/ && $2 ~ /android-control\\/ad$/ && $3 == "-s" && $5 !~ /^(lease|ban|allow)$/ { print "busy", $4 }'
[ -n "$want" ] && for f in $(ls -r "$S/log" 2>/dev/null | grep '\\.jsonl$' | head -2); do tac "$S/log/$f"; done | awk -v want="$want" '
  BEGIN { n = split(want, w, " "); for (i in w) need[w[i]] = 1 }
  /"cmd":"(lease|devices|ban|allow)"/ || /"err":"[^"]*(lease|is banned)/ { next }
  { i = index($0, "\\"target\\":\\""); if (!i) next; t = substr($0, i + 10); t = substr(t, 1, index(t, "\\"") - 1); if (t == "" || t in seen) next
    seen[t] = 1; split($0, a, /[:,]/); printf "used %s %.0f\\n", t, a[2] + a[4]; if (t in need && --n == 0) exit }'
exit 0`;

export function parseDevices(text) {
  const [head, tail = ""] = String(text ?? "").split("@@devices");
  const out = { ...parseLeases(head), targets: [], up: new Set(), sessions: new Set(), busy: new Set(), banned: new Set(), used: new Map() };
  for (const line of tail.split("\n")) {
    const [k, a, b] = line.trim().split(/\s+/);
    if (!a) continue;
    if (k === "slot" || k === "phone") out.targets.push({ name: a, serial: b ?? null, phone: k === "phone" });
    else if (k === "addr") { const t = out.targets.find(t => t.name === a); if (t) t.addr = b; }
    else if (k === "up") out.up.add(a);
    else if (k === "busy") out.busy.add(a);
    else if (k === "ban") out.banned.add(a);
    else if (k === "session") out.sessions.add(a);
    else if (k === "used" && Number(b) > 0) out.used.set(a, Number(b));
  }
  return out;
}

const SESSION = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i; // else a person at a shell ("manual") or $AD_OWNER

// The list to show, slots first: [{ name, phone, banned, leased, up, endsAt, purpose, address, idleAt, gone }].
//   up       true | false | null (not known: an emulator on another machine)
//   endsAt   this computer's ms; idleAt: last used then, null while in use; address: the holder's terminal, or null
// `state` ({ off, missing, was }) is kept between reads: the clocks' difference, so the times don't jitter, the owners that
// were missing on the last read, and for a first read the devices another reader had as gone.
export function deviceList(parsed, nowMs, state = {}) {
  const clock = parsed.now ? parsed.now * 1000 : nowMs, off = clock - nowMs;
  if (state.off == null || Math.abs(off - state.off) > 3000) state.off = off;
  const here = (ms) => ms - state.off;
  const live = new Map(parsed.leases.filter(l => l.expires * 1000 > clock).map(l => [l.slot, l]));
  const all = new Map();
  for (const [name, s] of Object.entries(SLOTS)) if (!s.phone) all.set(name, { name, phone: false, serial: s.ssh === LEASE_SSH ? s.serial : null });
  for (const t of parsed.targets) if (!all.has(t.name) && !t.phone) all.set(t.name, { name: t.name, phone: false, serial: null });
  for (const t of parsed.targets) if (!all.has(t.name) && (live.has(t.name) || parsed.up.has(t.serial) || parsed.up.has(t.addr))) all.set(t.name, t);
  for (const name of live.keys()) if (!all.has(name)) all.set(name, { name, phone: true, serial: null }); // leased by its serial
  const missing = new Set(), list = [];
  for (const { name, phone, serial, addr } of all.values()) {
    const l = live.get(name), ids = [name, serial, addr, l?.serial].filter(Boolean);
    const up = serial ? ids.some(k => parsed.up.has(k)) : null;
    const banned = !phone && parsed.banned.has(name);
    if (!l) { list.push({ name, phone, banned, leased: false, up, endsAt: null, purpose: "", address: null, idleAt: null, gone: false }); continue; }
    const ended = Math.max(l.since * 1000, ...ids.map(k => parsed.used.get(k) ?? 0));
    const used = ids.some(k => parsed.busy.has(k)) ? clock : ended, rest = clock - used;
    const lost = SESSION.test(l.owner ?? "") && parsed.sessions.size > 0 && !parsed.sessions.has(l.owner) && clock - ended >= GONE_MS; // a running command may be one it left behind
    if (lost) missing.add(l.owner);
    list.push({ name, phone, banned, leased: true, up, endsAt: here(l.expires * 1000), purpose: l.purpose,
      address: l.terminal && ownCore(l) ? leaseAddress(l) : null,
      idleAt: rest >= IDLE_MS ? here(used) : null, gone: lost && !!(state.missing ? state.missing.has(l.owner) : state.was?.has(name)) });
  }
  state.missing = missing;
  return list;
}

const listOf = (v) => Array.isArray(v) ? v : [];
export const deviceNamed = (list, name) => listOf(list).find(d => d.name === name) ?? null;
export const heldBy = (list, address) => listOf(list).filter(d => d.leased && d.address === address);
// What the Board streams: the leased devices ([{ slot, address }], emu.js), then the connected ones it shows without a
// lease too (leases.js `board`), with no agent: address null.
export const boardDevs = (devs, list) => [...listOf(devs), ...listOf(list)
  .filter(d => SLOTS[d.name]?.board && d.up && !listOf(devs).some(x => x.slot === d.name)).map(d => ({ slot: d.name, address: null }))];
export const isUnused = (d) => !!d?.leased && (d.gone || d.idleAt != null);
// The second line of a device: what it is taken for, after why it may not be in use. `run`: "up" | "stopped" |
// "unreachable" from `ad devices`, for a free emulator on another machine.
export function deviceNote(d, now, run) {
  if (d.leased) return [d.gone ? "its session ended" : d.idleAt != null ? `idle ${spanText(now - d.idleAt)}` : null, d.purpose].filter(Boolean).join(" · ");
  if (d.phone) return "connected";
  const s = d.up != null ? (d.up ? "up" : "stopped") : run;
  return s === "up" ? "running" : s ?? "";
}

// Banning an emulator, or allowing it again: `sh -c BAN_SCRIPT sh <slot> ban|allow` on the lease machine. An `ad` from
// before it had the two answers with something else, so what it says is read, not only its exit code.
export const BAN_SCRIPT = 'exec "$HOME/.claude/skills/android-control/ad" -s "$1" "$2" "in the Herdr device list"';
export const banDone = (r, ban) => r?.code === 0 && (ban ? /: banned,/ : /: agents may use it/).test(String(r.stdout ?? ""));
// What was just clicked, { <slot>: { banned, at } }, holds until a read that began after it is in: one under way still
// has the old state.
export const BANS_KEY = "nightglass.devices.bans";
export const BAN_MS = READ_MS + 5000;
export const isBanned = (d, clicked, now) => { const c = clicked?.[d.name]; return c && now - c.at < BAN_MS ? c.banned : !!d.banned; };

// { name: "up" | "stopped" | "unreachable" } from `ad devices`, which asks each emulator's host (some seconds).
export const RUN_SCRIPT = 'PATH="$HOME/Android/Sdk/platform-tools:$HOME/.local/bin:$PATH" "$HOME/.claude/skills/android-control/ad" devices';
export function parseRun(text) {
  const line = String(text ?? "").split("\n").find(l => l.startsWith("emulators:")) ?? "";
  return Object.fromEntries([...line.matchAll(/(\S+) \((up|stopped|unreachable)\b/g)].map(m => [m[1], m[2]]));
}

// The sidebar's hook, and the title row's for while the sidebar is hidden (main.js): reads every READ_MS. `h`: { exec,
// machines, shared, setShared, hidden } with `hidden` true while the window is hidden or the other one reads.
export function startDevices(cx, h) {
  const st = { at: -Infinity, okAt: null, run: null, seen: -Infinity };
  // A reader that was away starts anew: nothing it knew is current, and a late answer is dropped (the other one reads).
  const reset = () => { st.at = -Infinity; st.okAt = st.missing = st.run = null; };
  const share = (v) => { if (JSON.stringify(h.shared(DEVICES_KEY) ?? null) !== JSON.stringify(v)) h.setShared(DEVICES_KEY, v); };
  const tick = () => {
    const now = Date.now();
    const away = now - st.seen > AWAY_MS;
    st.seen = now;
    if (away || h.hidden()) reset();
    if (h.hidden()) return;
    st.okAt ??= now;
    if (now - st.okAt > STALE_MS) share(null);
    if ((st.run != null && now - st.run < LOST_MS) || now - st.at < READ_MS) return;
    st.at = now;
    if (!useLeaseMachine(h.machines())) { share(null); return; } // a gallery install without that machine: no exec
    const run = st.run = now;
    if (!st.missing) st.was = new Set(listOf(h.shared(DEVICES_KEY)).filter(d => d.gone).map(d => d.name));
    Promise.resolve(h.exec("sh", ["-c", DEVICE_SCRIPT], { on: leaseMachine(), timeout: 15000 })).then((r) => {
      if (r?.code !== 0 || st.run !== run) return;
      const t = Date.now();
      share(deviceList(parseDevices(r.stdout), t, st));
      st.okAt = t;
    }).catch(() => {}).finally(() => { if (st.run === run) st.run = null; });
  };
  cx.timer.every(1000, tick);
  return st;
}
