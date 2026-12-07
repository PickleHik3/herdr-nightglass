// Tests for tools/herdr-tb/herdr-tb.mjs, over its socket and the protocol terminal-browser speaks (no Herdr needed):
//   node scripts/check-herdr-tb.mjs
// hc is a fake script that records its arguments. getCurrentPane uses the real /proc for one case (a child started
// with HC_TERMINAL_ID) and a fake process table for the rest (the test itself may run inside an hc terminal, so the
// case without the variable needs a chain that ends before it).
import net from "node:net";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { serve, createHandler, METHODS, terminalOf, terminalOfTty } from "../tools/herdr-tb/herdr-tb.mjs";

let fails = 0;
const eq = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) console.log("ok  ", name);
  else { fails++; console.log("FAIL", name, "\n  got ", g, "\n  want", w); }
};

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "herdr-tb-"));
const log = path.join(dir, "hc.log");
const fakeHc = path.join(dir, "hc");
fs.writeFileSync(fakeHc, `#!/usr/bin/env node
import fs from "node:fs";
const a = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(a) + "\\n");
const T = {
  t142: { labels: { "herdr.space": "sp1", "herdr.tab": "tb1" }, state: "live", cwd: "/agent", foreground: { argv: ["claude"] }, argv: ["bash"] },
  t7: { labels: {}, state: "live", argv: ["bash"] },
  t9: { labels: { "herdr.space": "sp1", "herdr.tab": "tb2" }, state: "live", argv: ["fish"] },
  t10: { labels: { "herdr.space": "sp1", "herdr.tab": "tb2" }, state: "done", argv: ["x"] },
};
if (a[0] === "get" && process.env.HC_SLOW === a[1]) await new Promise((r) => setTimeout(r, 30000));
if (a[0] === "run" && process.env.HC_RUN_SLOW) await new Promise((r) => setTimeout(r, Number(process.env.HC_RUN_SLOW)));
if (a[0] === "get") { const t = T[a[1]]; if (!t) { console.error("no such terminal"); process.exit(1); } console.log(JSON.stringify({ address: a[1], ...t })); }
else if (a[0] === "ls") console.log(JSON.stringify({ terminals: Object.keys(T).map(address => ({ address })) }));
else if (a[0] === "run") { if (a.includes("boom")) { console.error("spawn_failed"); process.exit(1); } console.log(JSON.stringify({ address: "t200" })); }
`);
fs.chmodSync(fakeHc, 0o755);
const calls = () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n").filter(Boolean).map(l => JSON.parse(l)) : []);
const reset = () => fs.rmSync(log, { force: true });

// A child process that has HC_TERMINAL_ID, for the real /proc case.
const child = spawn("sleep", ["30"], { env: { ...process.env, HC_TERMINAL_ID: "t142" }, stdio: "ignore" });
const table = { 500: { ppid: 400, hcId: null }, 400: { ppid: 300, hcId: null }, 300: { ppid: 1, hcId: null }, 600: { ppid: 550, hcId: null }, 550: { ppid: 1, hcId: "t9" } };
const fake = (pid) => table[pid] ?? null;

const sock = path.join(dir, "s.sock");
const server = await serve(sock, createHandler({ hc: fakeHc, read: fake, sock, byTty: (tty) => ({ "/dev/pts/77": "t9" })[tty] ?? null }));
let n = 0;
const ask = (method, params = {}, caller = { pid: 500, cwd: "/work" }) => new Promise((resolve, reject) => {
  const id = `id${++n}`, c = net.connect(sock);
  let buf = "";
  c.setEncoding("utf8");
  c.on("data", (d) => { buf += d; });
  c.on("end", () => { const r = JSON.parse(buf.trim()); r.id === id ? resolve(r) : reject(new Error(`id ${r.id} != ${id}`)); });
  c.on("error", reject);
  c.on("connect", () => c.write(JSON.stringify({ id, method, params, caller }) + "\n"));
});

eq("socket mode 0600", (fs.statSync(sock).mode & 0o777).toString(8), "600");
const hello = await ask("hello", { protocol: 1 });
eq("hello: name and the methods that work", hello.result, { name: "herdr-tb", methods: METHODS });
eq("hello: no sendText or neighbor", METHODS.includes("sendText") || METHODS.includes("neighbor"), false);

// getCurrentPane
const real = await createHandler({ hc: fakeHc })(JSON.stringify({ id: "r", method: "getCurrentPane", params: {}, caller: { pid: child.pid, cwd: "/" } }));
eq("getCurrentPane: process with HC_TERMINAL_ID (real /proc)", real.result, { pane: { id: "t142", tab: "tb1" } });
eq("terminalOf: first variable up the chain", terminalOf(600, fake), "t9");
eq("getCurrentPane: an ancestor has it", (await ask("getCurrentPane", {}, { pid: 600, cwd: "/" })).result, { pane: { id: "t9", tab: "tb2" } });
eq("getCurrentPane: none up the chain", (await ask("getCurrentPane", {}, { pid: 500, cwd: "/" })).result, { pane: null });
eq("getCurrentPane: gone process", (await ask("getCurrentPane", {}, { pid: 999999, cwd: "/" })).result, { pane: null });

eq("getCurrentPane: by tty (a caller outside the pane, like the browser daemon)", (await ask("getCurrentPane", { tty: "/dev/pts/77", cwd: "/" }, { pid: 500, cwd: "/" })).result, { pane: { id: "t9", tab: "tb2" } });
eq("getCurrentPane: unknown tty falls back to the caller's chain", (await ask("getCurrentPane", { tty: "/dev/pts/78", cwd: "/" }, { pid: 600, cwd: "/" })).result, { pane: { id: "t9", tab: "tb2" } });
// terminalOfTty on the real /proc: a child on a pty of its own (script), with HC_TERMINAL_ID
const descends = (pid, root) => {
  for (let p = Number(pid), i = 0; p > 1 && i < 32; i++) {
    if (p === root) return true;
    try { p = Number(/^PPid:\s*(\d+)/m.exec(fs.readFileSync(`/proc/${p}/status`, "utf8"))[1]); } catch { return false; }
  }
  return false;
};
{
  const sc = spawn("script", ["-q", "-c", "sleep 30", "/dev/null"], { env: { ...process.env, HC_TERMINAL_ID: "t55" }, stdio: ["pipe", "ignore", "ignore"] });
  let tty = null;
  for (let i = 0; i < 40 && !tty; i++) {
    await new Promise((r) => setTimeout(r, 100));
    for (const pid of fs.readdirSync("/proc").filter((d) => /^\d+$/.test(d))) {
      try {
        if (!descends(pid, sc.pid)) continue;
        if (fs.readFileSync(`/proc/${pid}/cmdline`, "latin1").startsWith("sleep\x0030")) { const l = fs.readlinkSync(`/proc/${pid}/fd/0`); if (l.startsWith("/dev/pts/")) tty = l; }
      } catch { /* gone */ }
    }
  }
  eq("terminalOfTty: real /proc, a process on a pty", tty && terminalOfTty(tty), "t55");
  eq("terminalOfTty: a tty nobody has", terminalOfTty("/dev/pts/99999"), null);
  sc.kill();
}

// split: the hc arguments
reset();
eq("split result", (await ask("split", { from: { id: "t142", tab: "tb1" }, direction: "right", command: ["terminal-browser", "run", "https://x.test/a b"], size: 0.4, tty: null })).result, {});
eq("split: hc run arguments (a sub-agent of the agent, no herdr labels)", calls().find(c => c[0] === "run"), ["run", "--bg", "--json", "--parent", "t142", "--outlive-parent", "--no-notify", "--cwd", "/work",
  "--label", "ng.place=right,t142,0.4",
  "--", "env", "PIXEL_SKIP_GRAPHICS_CHECK=1", `TERMINAL_BROWSER_TERMINAL_SOCKET=${sock}`, "terminal-browser", "run", "https://x.test/a b"]);
reset();
await ask("split", { from: { id: "t142", tab: "tb1" }, direction: "up", command: ["b"], size: null, tty: null }, { pid: 1, cwd: "" });
eq("split: no size; no caller cwd falls back to the agent's", calls().find(c => c[0] === "run").filter((x, i, a) => a[i - 1] === "--cwd" || a[i - 1] === "--label"),
  ["/agent", "ng.place=up,t142,"]);
// hc run slower than split's reply: an error, and the same split asked again waits for that run (no second browser)
reset();
process.env.HC_RUN_SLOW = "4500";
{
  const req = { from: { id: "t142", tab: "tb1" }, direction: "right", command: ["slow-browser"], size: null, tty: null };
  const t0 = Date.now();
  const first = await ask("split", req);
  const t1 = Date.now() - t0;
  const second = await ask("split", req);
  eq("split: hc run slower than its limit: error within the client's 8 s", [/^hc run is slow/.test(first.error?.message ?? ""), t1 < 6000], [true, true]);
  eq("split: hc run slower than its limit: asking again reuses that run", [second.result ?? second.error, calls().filter(c => c[0] === "run").length], [{}, 1]);
}
delete process.env.HC_RUN_SLOW;

// errors
const err = async (method, params) => (await ask(method, params)).error?.message;
eq("split: terminal outside a Herdr tab", await err("split", { from: { id: "t7", tab: "x" }, direction: "right", command: ["b"], size: null }), "t7 is not in a Herdr tab");
eq("split: unknown terminal", await err("split", { from: { id: "t404", tab: "x" }, direction: "right", command: ["b"], size: null }), "hc get failed: no such terminal");
eq("split: bad direction", await err("split", { from: { id: "t142", tab: "x" }, direction: "sideways", command: ["b"], size: null }), "direction must be one of right, left, down, up");
eq("split: empty command", await err("split", { from: { id: "t142", tab: "x" }, direction: "right", command: [], size: null }), "command must be a non-empty array of strings");
eq("split: bad size", await err("split", { from: { id: "t142", tab: "x" }, direction: "right", command: ["b"], size: 2 }), "size must be between 0 and 1");
eq("split: no from", await err("split", { direction: "right", command: ["b"], size: null }), "no pane given");
eq("split: hc fails", await err("split", { from: { id: "t142", tab: "x" }, direction: "right", command: ["boom"], size: null }), "hc run failed: spawn_failed");
eq("unknown method", await err("neighbor", { from: { id: "t142", tab: "x" }, direction: "right" }), "unknown method neighbor");
eq("a pane id that is not an id", await err("focusPane", { pane: "t1; rm -rf" }), "no pane given");

// listPanes, focusPane, pasteKey
eq("listPanes: live terminals in a Herdr tab", (await ask("listPanes", { tty: null })).result, { panes: [
  { id: "t142", tab: "tb1", tty: null, command: "claude" }, { id: "t9", tab: "tb2", tty: null, command: "fish" }] });
reset();
eq("focusPane", (await ask("focusPane", { pane: "t9" })).result, {});
const lab = calls()[0];
eq("focusPane: ng.focus=<ms> on that terminal", [lab[0], lab[1], /^ng\.focus=\d{13}$/.test(lab[2])], ["label", "t9", true]);
reset();
await Promise.all([ask("focusPane", { pane: "t9" }), ask("focusPane", { pane: "t9" })]);
const vals = calls().map((c) => Number(c[2].split("=")[1]));
eq("focusPane: a new value for each request, above the last", [vals.length, vals[0] !== vals[1], Math.min(...vals) > Number(lab[2].split("=")[1])], [2, true, true]);
reset();
await ask("pasteKey", { pane: "t9" });
eq("pasteKey: hc keys ctrl+v", calls(), [["keys", "t9", "ctrl+v"]]);

// one slow terminal must not hide the healthy panes: the reply comes well inside terminal-browser's 8 s
process.env.HC_SLOW = "t142";
{
  const t0 = Date.now();
  const r = (await ask("listPanes", { tty: null })).result;
  eq("listPanes: slow terminal skipped, healthy panes returned", r?.panes?.map((p) => p.id), ["t9"]);
  eq("listPanes: within the client's 8 s (and inside 5 s)", Date.now() - t0 < 5000, true);
}
delete process.env.HC_SLOW;

// split with a lookup past the client's deadline: an error, and no hc run
{
  process.env.HC_SLOW = "t142";
  reset();
  const t0 = Date.now();
  const r = await ask("split", { from: { id: "t142", tab: "tb1" }, direction: "right", command: ["b"], size: null });
  eq("split lookup exceeds client deadline: error, no hc run, inside 5 s", [typeof r.error?.message, calls().some(c => c[0] === "run"), Date.now() - t0 < 5000], ["string", false, true]);
  delete process.env.HC_SLOW;
}

// a method that is not a string: an error reply, and the same server still answers
{
  const raw = (line) => new Promise((resolve) => { const c = net.connect(sock); let b = ""; c.on("data", d => { b += d; }); c.on("end", () => resolve(b.trim() ? JSON.parse(b) : null)); c.on("connect", () => c.write(line + "\n")); });
  const r1 = await raw('{"id":"x1","method":{"toString":1},"params":{}}');
  eq("invalid method type: error reply", [r1?.id, typeof r1?.error?.message], ["x1", "string"]);
  eq("invalid method type: array and number", [(await raw('{"id":"x2","method":[1]}'))?.error?.message, (await raw('{"id":"x3","method":7}'))?.error?.message], ["unknown method [1]", "unknown method 7"]);
  eq("invalid method type, then hello on the same server", (await ask("hello", { protocol: 1 })).result?.name, "herdr-tb");
}

// a fresh caller reaches split: the real `terminal-browser open --split` (discovery by the socket variable, the
// graphics preflight skipped, getCurrentPane by the caller's pid and tty) against a helper on the real /proc. The CLI
// goes on waiting for the new pane once split is answered, so the case ends when the hc run call is seen. Skipped
// without terminal-browser on PATH.
{
  const has = (await new Promise((r) => { const c = spawn("terminal-browser", ["--help"], { stdio: "ignore" }); c.on("error", () => r(false)); c.on("exit", () => r(true)); }));
  if (!has) console.log("skip fresh caller reaches split: no terminal-browser on PATH");
  else {
    const fsock = path.join(dir, "fresh.sock");
    const fserver = await serve(fsock, createHandler({ hc: fakeHc, sock: fsock }));
    reset();
    const env = { ...process.env, TERMINAL_BROWSER_TERMINAL_SOCKET: fsock, PIXEL_SKIP_GRAPHICS_CHECK: "1", HC_TERMINAL_ID: "t142" };
    delete env.TMUX; delete env.HERDR_PANE_ID;
    const cli = spawn("terminal-browser", ["open", "--split", "right", "--size", "0.4", "https://example.test/"], { env, stdio: "ignore" });
    let run = null;
    for (let i = 0; i < 80 && !run; i++) { await new Promise((r) => setTimeout(r, 100)); run = calls().find((c) => c[0] === "run"); }
    cli.kill();
    eq("fresh caller reaches split: hc run with the request label", run && [!run.some((a) => a.startsWith("herdr.")), run.includes("ng.place=right,t142,0.4"), run.includes("env"), run.includes("PIXEL_SKIP_GRAPHICS_CHECK=1"), run.includes(`TERMINAL_BROWSER_TERMINAL_SOCKET=${fsock}`)], [true, true, true, true, true]);
    fserver.close();
  }
}

// a malformed request
const bad = await new Promise((resolve) => { const c = net.connect(sock); let b = ""; c.on("data", d => { b += d; }); c.on("end", () => resolve(JSON.parse(b))); c.on("connect", () => c.write("not json\n")); });
eq("not json", bad.error?.message, "request is not json");

// two helpers started at once against one stale socket: exactly one serves, and its socket still answers
{
  const stale = path.join(dir, "race.sock");
  for (let round = 0; round < 6; round++) {
    fs.rmSync(stale, { force: true });
    const lis = spawn(process.execPath, ["-e", `require("net").createServer().listen(${JSON.stringify(stale)}, () => console.log("up"))`], { stdio: ["ignore", "pipe", "ignore"] });
    await new Promise((r) => lis.stdout.once("data", r));
    lis.kill("SIGKILL");
    await new Promise((r) => lis.once("exit", r));
    const helper = () => spawn(process.execPath, [new URL("../tools/herdr-tb/herdr-tb.mjs", import.meta.url).pathname], { env: { ...process.env, HERDR_TB_SOCKET: stale, HC_BIN: fakeHc }, stdio: "ignore" });
    const hs = [helper(), helper()];
    const codes = await Promise.all(hs.map((h) => new Promise((r) => { const to = setTimeout(() => r("running"), 1500); h.once("exit", (c) => { clearTimeout(to); r(c); }); })));
    const running = codes.filter((c) => c === "running").length;
    let hello = null;
    if (running) hello = await new Promise((resolve) => { const c = net.connect(stale); let b = ""; c.on("data", (d) => { b += d; }); c.on("end", () => resolve(b)); c.on("error", () => resolve("")); c.on("connect", () => c.write('{"id":"h","method":"hello","params":{}}\n')); });
    eq(`concurrent stale-socket recovery ${round}: one serves, one exits non-zero, hello answers`, [running, codes.filter((c) => c === 1).length, /herdr-tb/.test(hello ?? "")], [1, 1, true]);
    for (const h of hs) h.kill("SIGTERM");
    await new Promise((r) => setTimeout(r, 100));
  }
}

// a stale socket file is replaced; a live one is refused
server.close();
fs.writeFileSync(path.join(dir, "file.sock"), "keep me");
await serve(path.join(dir, "file.sock")).then(() => eq("regular file at socket path", "started", "refused"), (e) => eq("regular file at socket path: refused", /not a socket/.test(e.message), true));
eq("regular file at socket path: preserved", fs.readFileSync(path.join(dir, "file.sock"), "utf8"), "keep me");
// a real stale socket: a process listens, is killed, and leaves its socket file behind
{
  const lis = spawn(process.execPath, ["-e", `require("net").createServer().listen(${JSON.stringify(path.join(dir, "stale.sock"))}, () => console.log("up"))`], { stdio: ["ignore", "pipe", "ignore"] });
  await new Promise((r) => lis.stdout.once("data", r));
  lis.kill("SIGKILL");
  await new Promise((r) => lis.once("exit", r));
}
const staleIno = fs.statSync(path.join(dir, "stale.sock")).ino;
eq("stale socket left by a killed process", fs.statSync(path.join(dir, "stale.sock")).isSocket(), true);
const again = await serve(path.join(dir, "stale.sock"), createHandler({ hc: fakeHc }));
eq("stale socket replaced at start", [fs.statSync(path.join(dir, "stale.sock")).isSocket(), fs.statSync(path.join(dir, "stale.sock")).ino !== staleIno], [true, true]);
await serve(path.join(dir, "stale.sock")).then(() => eq("live socket refused", "started", "refused"), (e) => eq("live socket refused", /already running/.test(e.message), true));
again.close();
// an empty lock (a helper died before writing its pid): refused while young, taken over once old, and the socket answers
{
  const es = path.join(dir, "empty.sock");
  fs.writeFileSync(`${es}.lock`, "");
  await serve(es, createHandler({ hc: fakeHc })).then((s) => { s.close(); eq("young empty lock: refused", "started", "refused"); }, (e) => eq("young empty lock: refused", /already running/.test(e.message), true));
  const old = new Date(Date.now() - 60000);
  fs.utimesSync(`${es}.lock`, old, old);
  let s2 = null;
  try { s2 = await serve(es, createHandler({ hc: fakeHc })); } catch (e) { eq("stale empty lock: recovered", e.message, "started"); }
  if (s2) {
    const hello = await new Promise((resolve) => { const c = net.connect(es); let b = ""; c.on("data", (d) => { b += d; }); c.on("end", () => resolve(b)); c.on("error", () => resolve("")); c.on("connect", () => c.write('{"id":"h","method":"hello","params":{}}\n')); });
    eq("stale empty lock: recovered, hello answers, lock holds our pid", [/herdr-tb/.test(hello), fs.readFileSync(`${es}.lock`, "utf8")], [true, String(process.pid)]);
    s2.close();
  }
}
child.kill();
fs.rmSync(dir, { recursive: true, force: true });
if (fails) { console.log(`\n${fails} failed`); process.exit(1); }
console.log("\nall ok");
