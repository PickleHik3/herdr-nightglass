// Tests for mods/nightglass/devices.js (no Herdr needed): node scripts/check-devices.mjs
//  - the list: slots always, phones when connected or leased, leases by serial; free, leased, idle, session gone
//  - DEVICE_SCRIPT itself, in a made-up home folder
//  - every mod file parses (most import Herdr, so no other check loads them)
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readdirSync, readFileSync } from "node:fs";
import { execFileSync, spawnSync, spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEVICE_SCRIPT, parseDevices, deviceList, deviceNamed, heldBy, isUnused, deviceNote, parseRun, boardDevs, startDevices, BAN_SCRIPT, BAN_MS, banDone, isBanned, IDLE_MS, GONE_MS, READ_MS } from "../mods/nightglass/devices.js";
import { spanText } from "../mods/nightglass/leases.js";

let failed = 0;
const eq = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) console.log("ok  ", name); else { failed++; console.log("FAIL", name, "\n  got ", g, "\n  want", w); }
};
const NOW = 1_800_000_000, MS = NOW * 1000, MIN = 60;
const S1 = "11111111-2222-3333-4444-555555555555", S2 = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const lease = (slot, o = {}) => [`@lease ${slot}`, `owner=${o.owner ?? S1}`, `purpose=${o.purpose ?? "work"}`, `expires=${NOW + (o.left ?? 30) * MIN}`,
  "started_emu=1", `since=${NOW - (o.age ?? 60) * MIN}`, ...(o.serial ? [`serial=${o.serial}`] : []), `terminal=${o.term ?? "t1"}`, `terminal_core=${o.core ?? "default"}`, ""].join("\n");
const text = (leases, facts, now = NOW) => [`now=${now}`, ...leases, "@@devices", ...facts].join("\n");
const TARGETS = ["phone tablet np2:5555", "phone surface 10.0.0.9:5555", "slot office 127.0.0.1:5555", "slot desk 127.0.0.1:5561", "slot desk2 127.0.0.1:5563"];
const list = (leases, facts, st = {}, now = MS) => deviceList(parseDevices(text(leases, facts)), now, st);
const used = (n, minAgo) => `used ${n} ${MS - minAgo * MIN * 1000}`;

{
  const l = list([lease("emu"), lease("office", { left: 54 })], [...TARGETS, "up emulator-5554", "up np2:5555", `session ${S1}`, used("emu", 0), used("office", 18)]);
  eq("slots first, then the connected phone; an unconnected one is left out", l.map(d => d.name), ["emu", "emu2", "office", "desk", "desk2", "tablet"]);
  eq("in use, idle, free", ["emu", "office", "desk2"].map(n => isUnused(deviceNamed(l, n))), [false, true, false]);
  eq("one agent, two devices", heldBy(l, "server/t1").map(d => d.name), ["emu", "office"]);
  eq("time left", deviceNamed(l, "office").endsAt - MS, 54 * MIN * 1000);
  eq("notes", [deviceNote(deviceNamed(l, "office"), MS), deviceNote(deviceNamed(l, "emu"), MS), deviceNote(deviceNamed(l, "emu2"), MS), deviceNote(deviceNamed(l, "desk"), MS, "up"), deviceNote(deviceNamed(l, "desk2"), MS), deviceNote(deviceNamed(l, "tablet"), MS)],
    ["idle 18m · work", "work", "stopped", "running", "", "connected"]);
}
{ // the Board: leased devices, and tablet whenever it is connected
  const up = [...TARGETS, "phone handset handset:5555", "up np2:5555", "up handset:5555"], emu = { slot: "emu", address: "server/t1" }, tablet = { slot: "tablet", address: "server/t2" };
  eq("board: tablet without a lease, once; the handset only with one", [boardDevs([emu], list([], up)), boardDevs([tablet], list([lease("tablet", { term: "t2" })], up))],
    [[emu, { slot: "tablet", address: null }], [tablet]]);
  eq("board: tablet away, or nothing known", [boardDevs([emu], list([], TARGETS)), boardDevs(undefined, null)], [[emu], []]);
  eq("a connected handset is listed as a phone, once", list([], up).filter(d => d.name === "handset").map(d => [d.phone, d.up]), [[true, true]]);
}
eq("an expired lease is free", deviceNamed(list([lease("emu", { left: -1 })], []), "emu").leased, false);
eq("never used: idle since it was taken", deviceNamed(list([lease("emu", { age: 25 })], [`session ${S1}`]), "emu").idleAt, MS - 25 * MIN * 1000);
eq("just taken: not idle, whatever the last holder did", deviceNamed(list([lease("emu", { age: 1 })], [used("emu", 300)]), "emu").idleAt, null);
eq("a command still running: in use, whatever the log says", isUnused(deviceNamed(list([lease("emu")], [used("emu", 47), "busy emu"]), "emu")), false);
eq("a phone given by host name, connected by address", list([], ["phone tablet np2:5555", "addr tablet 100.1.2.3:5555", "up 100.1.2.3:5555"]).slice(5).map(d => [d.name, d.up]), [["tablet", true]]);
eq("used through its serial", deviceNamed(list([lease("emu")], [used("emu", 40), used("emulator-5554", 1)]), "emu").idleAt, null);
eq("a leased phone that isn't connected, and one leased by serial", list([lease("surface", { term: "t2" }), lease("emulator-5586")], TARGETS).slice(5).map(d => [d.name, d.leased, d.address]),
  [["surface", true, "server/t2"], ["emulator-5586", true, "server/t1"]]);
eq("a terminal of another core: leased, no agent", (({ leased, address }) => [leased, address])(deviceNamed(list([lease("emu", { core: "sandbox" })], []), "emu")), [true, null]);
{ // a holder whose session ended
  const facts = [`session ${S2}`, used("emu", 5)], st = {};
  const gone = (l) => deviceNamed(l, "emu").gone;
  eq("session missing: on the second read only", [gone(list([lease("emu")], facts, st)), gone(list([lease("emu")], facts, st))], [false, true]);
  eq("back again: not gone", gone(list([lease("emu")], [...facts, `session ${S1}`], st)), false);
  const busy = [`session ${S2}`, used("emu", 1)], b = {};
  eq("still used (a session without a file): not gone", [gone(list([lease("emu")], busy, b)), gone(list([lease("emu")], busy, b))], [false, false]);
  const o = {}, left = [...facts, "busy emu"];
  eq("a command its session left running: gone all the same", [gone(list([lease("emu")], left, o)), gone(list([lease("emu")], left, o))], [false, true]);
  eq("a first read after another reader had it as gone", [["emu"], ["desk"]].map(w => gone(list([lease("emu")], facts, { was: new Set(w) }))), [true, false]);
  const p = {};
  eq("a person at a shell is never gone", [1, 2].map(() => gone(list([lease("emu", { owner: "manual" })], facts, p))), [false, false]);
  const n = {};
  eq("no sessions readable: never gone", [1, 2].map(() => gone(list([lease("emu")], [used("emu", 5)], n))), [false, false]);
}
{ // banned emulators
  const l = list([lease("emu")], [...TARGETS, "up np2:5555", "ban emu", "ban desk2", "ban tablet"]);
  eq("banned: leased or not, never a phone", l.filter(d => d.banned).map(d => [d.name, d.leased]), [["emu", true], ["desk2", false]]);
  const emu = deviceNamed(l, "emu"), desk = deviceNamed(l, "desk"), at = (ago, banned) => ({ emu: { banned, at: MS - ago } });
  eq("a click holds over a read that was under way, then the reads count", [isBanned(emu, at(1000, false), MS), isBanned(emu, at(BAN_MS, false), MS), isBanned(emu, undefined, MS), isBanned(desk, at(0, true), MS)], [false, true, true, false]);
  eq("ad's answer is read: an older one prints its help and exits 0", [banDone({ code: 0, stdout: "local-1: banned, no agent may use it\n" }, true), banDone({ code: 0, stdout: "local-1: agents may use it\n" }, false), banDone({ code: 0, stdout: "help" }, true), banDone({ code: 1, stdout: "" }, true), banDone(null, false)], [true, true, false, false, false]);
}
{ // the lease machine's clock is 100 s ahead, and jitters
  const st = {}, a = list([lease("emu")], [], st, MS - 100_000), b = list([lease("emu")], [], st, MS - 101_500);
  eq("times on this computer's clock, steady", [deviceNamed(a, "emu").endsAt, deviceNamed(b, "emu").endsAt], [MS - 100_000 + 30 * MIN * 1000, MS - 100_000 + 30 * MIN * 1000]);
}
eq("spans", [spanText(-5), spanText(59_000), spanText(27 * 60000), spanText(65 * 60000)], ["<1m", "<1m", "27m", "1h 05m"]);
eq("ad devices", parseRun("x\nemulators: desk2 (stopped, free)  desk (up, leased)  office (unreachable, asleep? w wake, free)  emu (up, leased)  | start: ad -s NAME emu start"),
  { desk2: "stopped", desk: "up", office: "unreachable", emu: "up" });
eq("limits", [IDLE_MS, GONE_MS], [600000, 120000]);

{ // the script, for real
  const home = mkdtempSync(join(tmpdir(), "ng-devices-")), now = Math.floor(Date.now() / 1000), S = join(home, ".local/state/ad");
  for (const d of [join(S, "leases"), join(S, "log"), join(home, ".config/ad"), join(home, ".claude_x/sessions")]) mkdirSync(d, { recursive: true });
  const put = (slot, owner, exp, since) => writeFileSync(join(S, "leases", slot), `owner=${owner}\npurpose=p q\nexpires=${exp}\nstarted_emu=1\nsince=${since}\nterminal=t9\nterminal_core=default\n`);
  put("office", S1, now + 3600, now - 7200); put("emu", S2, now + 600, now - 7200); put("desk", S1, now - 5, now - 7200);
  writeFileSync(join(home, ".config/ad/targets"), "# c\ntablet localhost drop=termux # x\noffice 127.0.0.1:5555 via=h start=a stop=b\ntablet-laptop 1.2.3.4:5555 via=h # start=no\n");
  writeFileSync(join(home, `.claude_x/sessions/${process.pid}.json`), `{"pid":${process.pid},"sessionId":"${S1}","cwd":"/x","formerNames":[{"name":"n","sessionId":"${S2}"}]}`); // no newline at its end, as Claude writes it
  writeFileSync(join(home, ".claude_x/sessions/999999999.json"), `{"pid":999999999,"sessionId":"${S2}"}`);
  const row = (minAgo, target, cmd, args = "", exit = 0, err = "", mins = 0) => `{"t":${(now - (minAgo + mins) * 60) * 1000},"ms":${mins * 60000 + 5},"run":"","target":"${target}","cmd":"${cmd}","args":"${args}","exit":${exit}${err ? `,"err":"${err}"` : ""}}`;
  writeFileSync(join(S, "log/2026-01-01.jsonl"), row(90, "emu", "tap") + "\n" + row(80, "emu", "logcat", "", 0, "", 47) + "\n");
  writeFileSync(join(S, "log/2026-01-02.jsonl"), [row(50, "office", "tap"), row(18, "office", "top", 'say \\"target\\":\\"emu\\"'), row(9, "office", "tap", "", 1, "office is leased by x"),
    row(3, "office", "lease", "acquire"), row(2, "office", "ban"), row(2, "office", "tap", "", 1, "Laptop is banned: the user switched it off"), row(1, "", "devices")].join("\n") + "\n");
  writeFileSync(join(S, "leases/.ban.desk2"), "said=x\n"); writeFileSync(join(S, "leases/.ban.emu.tmp"), "said=x\n");
  mkdirSync(join(home, "android-control"));
  writeFileSync(join(home, "android-control/ad"), "#!/usr/bin/env bash\nread -r _\n");
  const run = [["ng-dev", "logcat"], ["ng-other", "lease", "acquire", "--wait"], ["ng-ban", "ban", "x"]].map(a => spawn("bash", [join(home, "android-control/ad"), "-s", ...a], { stdio: ["pipe", "ignore", "ignore"] }));
  await new Promise(r => setTimeout(r, 150));
  try {
    const p = parseDevices(execFileSync("sh", ["-c", DEVICE_SCRIPT], { env: { HOME: home, PATH: process.env.PATH }, encoding: "utf8" }));
    eq("script: targets", p.targets, [{ name: "tablet", serial: "localhost:5555", phone: true, addr: "127.0.0.1:5555" }, { name: "office", serial: "127.0.0.1:5555", phone: false }, { name: "tablet-laptop", serial: "1.2.3.4:5555", phone: true }]);
    eq("script: banned emulators", [...p.banned], ["desk2"]);
    eq("script: only sessions that run", [...p.sessions], [S1]);
    eq("script: last use, not lease commands, refusals or quoted text, also from the day before", [...p.used].map(([k, t]) => [k, Math.round((now - t / 1000) / 60)]), [["office", 18], ["emu", 80]]);
    eq("script: a running command, not one waiting for a lease, nor a ban", ["ng-dev", "ng-other", "ng-ban"].map(n => p.busy.has(n)), [true, false, false]);
    p.busy.clear(); // the real devices of this computer: `ps` sees them from the made-up home too
    const l = deviceList(p, Date.now());
    eq("script: the list", l.filter(d => d.leased).map(d => [d.name, d.idleAt != null, d.purpose]), [["emu", true, "p q"], ["office", true, "p q"]]);
  } finally { for (const c of run) c.kill(); rmSync(home, { recursive: true, force: true }); }
}
{ // the hook: one read at a time, nothing without the machine, nothing stale
  const store = {}, real = Date.now; let t = MS, tick, calls = 0, fail = false, stuck = false, names = [{ name: "server" }];
  Date.now = () => t;
  const h = { shared: k => store[k], setShared: (k, v) => { store[k] = v; }, hidden: () => false, machines: () => names,
    exec: async () => { calls++; if (stuck) await new Promise(() => {}); return fail ? { code: 255, stdout: "" } : { code: 0, stdout: text([lease("emu")], [`session ${S1}`, used("emu", 0)]) }; } };
  startDevices({ timer: { every: (_ms, f) => { tick = f; } } }, h);
  const step = async (ms) => { for (let i = 0; i < Math.max(1, ms / 1000); i++) { t += Math.min(ms, 1000); tick(); await new Promise(r => setTimeout(r, 0)); } }; // a tick a second, as the app
  await step(0); await step(1000);
  eq("hook: read once, shared", [calls, heldBy(store["nightglass.devices"], "server/t1").length], [1, 1]);
  fail = true; await step(READ_MS); await step(READ_MS);
  eq("hook: kept through a failed read", Array.isArray(store["nightglass.devices"]), true);
  await step(READ_MS); await step(READ_MS);
  eq("hook: gone when no read works for 30 s", store["nightglass.devices"], null);
  fail = false; stuck = true; await step(READ_MS); const asked = calls; stuck = false; await step(READ_MS);
  eq("hook: waits for a read under way", calls, asked);
  await step(READ_MS);
  eq("hook: a read whose answer is lost does not stop the next", [calls, Array.isArray(store["nightglass.devices"])], [asked + 1, true]);
  names = []; const before = calls; await step(READ_MS);
  eq("hook: no lease machine, no exec", calls, before);
  Date.now = real;
}
{ // the sidebar and the title row take turns; a hidden sidebar's timers stop, so its reader never sees that it is hidden
  const store = {}, real = Date.now, writes = [], ticks = []; let t = MS, hidden = false, slow = null;
  Date.now = () => t;
  let facts = [`session ${S2}`, used("emu", 5)];
  const h = (mine) => ({ shared: k => store[k], setShared: (k, v) => { store[k] = v; writes.push(v && deviceNamed(v, "emu").gone); }, hidden: () => !mine(), machines: () => [{ name: "server" }],
    exec: async () => { if (slow) await slow; return { code: 0, stdout: text([lease("emu")], facts, Math.floor(t / 1000)) }; } });
  for (const mine of [() => !hidden, () => hidden]) startDevices({ timer: { every: (_ms, f) => { ticks.push(f); } } }, h(mine));
  const settle = () => new Promise(r => setTimeout(r, 0));
  const run = async (secs) => { for (let i = 0; i < secs; i++) { t += 1000; if (!hidden) ticks[0](); ticks[1](); await settle(); } };
  await run(25); hidden = true; await run(45);
  eq("turns: gone is known", store["nightglass.devices"] && deviceNamed(store["nightglass.devices"], "emu").gone, true);
  writes.length = 0; hidden = false; await run(3);
  eq("turns: shown again after 45 s, nothing blanks and gone stays", [writes.includes(null), writes.includes(false), deviceNamed(store["nightglass.devices"], "emu").gone], [false, false, true]);
  facts = [`session ${S1}`, used("emu", 5)]; await run(12); hidden = true; await run(3);
  facts = [`session ${S2}`, used("emu", 5)]; await run(25); // the session ends while the title row reads
  const known = deviceNamed(store["nightglass.devices"], "emu").gone;
  let answer; slow = new Promise(r => { answer = r; }); await run(10); // its next read is under way
  hidden = false; await run(1); writes.length = 0; answer(); slow = null; await settle(); await settle();
  eq("turns: shown during the other's read, gone stays", [known, writes.includes(false), deviceNamed(store["nightglass.devices"], "emu").gone], [true, false, true]);
  Date.now = real;
}
{
  const root = new URL("../mods/", import.meta.url).pathname;
  const files = readdirSync(root).flatMap(m => readdirSync(join(root, m)).filter(f => f.endsWith(".js")).map(f => join(root, m, f)));
  const bad = files.filter(f => spawnSync(process.execPath, ["--input-type=module", "--check"], { input: readFileSync(f) }).status !== 0);
  eq(`every mod file parses (${files.length})`, bad, []);
}
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
