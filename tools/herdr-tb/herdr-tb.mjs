#!/usr/bin/env node
// herdr-tb: lets terminal-browser open itself beside an agent's pane in the Herdr desktop app.
// terminal-browser speaks a small socket protocol to "the terminal" (README, "Implementing the API in your
// terminal"); hc terminals have no such API, so this helper answers it on every machine where agents run:
//   getCurrentPane   the pane is the hc terminal (HC_TERMINAL_ID) of a process on the asked tty, else of the first
//                    process up the caller's parent chain that has it
//   split            starts the command as a background hc terminal: a sub-agent of the calling agent's terminal that
//                    outlives it, with no herdr.space/herdr.tab labels (so the app adopts nothing) and one request
//                    label `ng.place=<direction>,<from>,<size>` that the Nightglass header (tbplace.js) acts on: it
//                    gives the terminal a pane beside the agent's. Without Nightglass, or with the agent's pane gone,
//                    the browser runs without a pane; `terminal-browser action` still drives it.
//                    (The browser's own pane question, getCurrentPane on its tty, answers null until it has a pane
//                    and a herdr.tab label; terminal-browser asks again on each `where` until it gets one.)
//   listPanes        live hc terminals that sit in a Herdr tab
//   focusPane        sets `ng.focus=<ms>` on the terminal, a new value each time (nobody clears it); the Nightglass
//                    header focuses its pane once per value
//   pasteKey         hc keys <t> ctrl+v
// Left out on purpose (hello lists only what works): sendText (hc send always presses Enter) and neighbor (no
// geometry outside the app).
//
// Setup (two halves):
//  1. Start the helper where `hc` is on PATH:  node herdr-tb.mjs
//     (socket $XDG_RUNTIME_DIR/herdr-tb.sock, mode 0600; HERDR_TB_SOCKET overrides; a live one makes it exit 1).
//     Env: HC_BIN (the hc binary, default "hc"), HERDR_TB_DEBUG=1 (every request and reply to stderr).
//  2. The CALLER, the process that runs `terminal-browser open ...` (an agent's hc terminal), needs in its env:
//       TERMINAL_BROWSER_TERMINAL_SOCKET=<the socket path>   how terminal-browser finds this helper (it ignores the
//                                                            variable under tmux or when HERDR_PANE_ID is set)
//       PIXEL_SKIP_GRAPHICS_CHECK=1                          without it terminal-browser checks graphics before it
//                                                            ever sends `split` and refuses in an hc terminal
//     The terminals started by split get both variables too (the browser asks this helper for its own pane).
// No dependencies.
import net from "node:net";
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";

export const NAME = "herdr-tb";
export const METHODS = ["getCurrentPane", "split", "listPanes", "focusPane", "pasteKey"];
const DIRECTIONS = ["right", "left", "down", "up"];
const LOOKUP_MS = 3000;
const RUN_REPLY_MS = 3000;   // split's reply waits this long for hc run ...
const RUN_MS = 15000;        // ... which itself may take this long (a run that outlives the reply is remembered)
const SLOW_KEEP_MS = 20000;  // how long a slow run is remembered for a repeated split
// The promise's value, or null when it takes longer than ms.
const within = (promise, ms) => new Promise((resolve) => {
  const timer = setTimeout(() => resolve(null), ms);
  timer.unref?.();
  promise.then((v) => { clearTimeout(timer); resolve(v); });
});
const GRAPHICS_ENV = "PIXEL_SKIP_GRAPHICS_CHECK=1";

const fail = (message) => Object.assign(new Error(message), { reply: true });

// hc as a promise: stdout parsed as JSON when `json`.
function hcCall(bin, args, json = true, timeout = 15000) {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { timeout, maxBuffer: 8 << 20 }, (err, stdout, stderr) => {
      if (err) return reject(fail(`hc ${args[0]} failed: ${(stderr || stdout || err.message).trim().split("\n")[0]}`));
      if (!json) return resolve(stdout);
      try { resolve(JSON.parse(stdout)); } catch { reject(fail(`hc ${args[0]} did not print json`)); }
    });
  });
}

// One process from /proc: { ppid, hcId }. null when it is gone or unreadable.
export function readProc(pid, root = "/proc") {
  try {
    const status = fs.readFileSync(path.join(root, String(pid), "status"), "utf8");
    const ppid = Number(/^PPid:\s*(\d+)/m.exec(status)?.[1]);
    let hcId = null;
    try {
      const env = fs.readFileSync(path.join(root, String(pid), "environ"), "latin1");
      for (const kv of env.split("\0")) if (kv.startsWith("HC_TERMINAL_ID=")) { hcId = kv.slice(15) || null; break; }
    } catch { /* another user's, or exited */ }
    return { ppid: Number.isFinite(ppid) ? ppid : 0, hcId };
  } catch { return null; }
}

// The hc terminal a process runs in: the first HC_TERMINAL_ID up its parent chain.
export function terminalOf(pid, read = readProc) {
  const seen = new Set();
  for (let p = Number(pid); p > 1 && !seen.has(p) && seen.size < 64; ) {
    seen.add(p);
    const r = read(p);
    if (!r) return null;
    if (r.hcId) return r.hcId;
    p = r.ppid;
  }
  return null;
}

// The hc terminal that owns a pty: the first process with that tty on its stdin, stdout or stderr that has
// HC_TERMINAL_ID. (terminal-browser's browser runs in a shared daemon, so its question comes from a process outside
// the pane and only the tty tells which pane it asks about.)
export function terminalOfTty(tty, root = "/proc", read = readProc) {
  if (typeof tty !== "string" || !tty.startsWith("/dev/")) return null;
  let pids = [];
  try { pids = fs.readdirSync(root).filter((d) => /^\d+$/.test(d)); } catch { return null; }
  for (const pid of pids) {
    let on = false;
    for (const fd of [0, 1, 2]) {
      try { if (fs.readlinkSync(path.join(root, pid, "fd", String(fd))) === tty) { on = true; break; } } catch { /* not ours, or gone */ }
    }
    const id = on && read(pid, root)?.hcId;
    if (id) return id;
  }
  return null;
}

const idOf = (pane) => (typeof pane === "string" ? pane : pane?.id);
const validId = (id) => typeof id === "string" && /^[A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)?$/.test(id);

export function createHandler({ hc = process.env.HC_BIN || "hc", read = readProc, byTty = terminalOfTty, sock = socketPath() } = {}) {
  const get = (id, ms = LOOKUP_MS) => hcCall(hc, ["get", id, "--json"], true, ms);
  const need = (id) => { if (!validId(id)) throw fail("no pane given"); return id; };
  let lastFocus = 0;
  const slow = new Map(); // split key -> { at, run: Promise<started?> } for runs still going when split replied

  const methods = {
    hello: async () => ({ name: NAME, methods: METHODS }),

    async getCurrentPane(p, caller) {
      const id = byTty(p?.tty) ?? (caller?.pid ? terminalOf(caller.pid, read) : null);
      if (!id) return { pane: null };
      let t;
      try { t = await get(id); } catch { return { pane: null }; }
      const tab = t.labels?.["herdr.tab"];
      return tab ? { pane: { id, tab } } : { pane: null }; // not in a Herdr tab: nowhere to open beside
    },

    async split(p, caller) {
      const from = need(idOf(p.from));
      if (!DIRECTIONS.includes(p.direction)) throw fail(`direction must be one of ${DIRECTIONS.join(", ")}`);
      if (!Array.isArray(p.command) || !p.command.length || !p.command.every((a) => typeof a === "string")) throw fail("command must be a non-empty array of strings");
      const size = p.size == null ? "" : Number(p.size);
      if (size !== "" && !(size > 0 && size < 1)) throw fail("size must be between 0 and 1");
      // The same split again while an earlier one's hc run was still going at its reply: wait for that run (up to
      // RUN_REPLY_MS); if it started the browser, that is the answer.
      const key = JSON.stringify([from, p.direction, size, p.command]);
      for (const [k, s] of slow) if (Date.now() - s.at > SLOW_KEEP_MS) slow.delete(k);
      const earlier = slow.get(key);
      if (earlier) {
        const ok = await within(earlier.run, RUN_REPLY_MS);
        if (ok === null) throw fail("hc run is still starting the browser");
        slow.delete(key);
        if (ok) return {};
      }
      // terminal-browser gives `split` 8 s and treats a later answer as a failure: the lookup gets 2 s and the reply
      // waits 3 s for the launch, and a lookup that ate its share means no launch at all.
      const t0 = Date.now();
      const t = await get(from, 2000);
      if (Date.now() - t0 > 2500) throw fail("looking up the terminal took too long");
      if (!t.labels?.["herdr.tab"]) throw fail(`${from} is not in a Herdr tab`);
      const cwd = typeof caller?.cwd === "string" && caller.cwd ? caller.cwd : t.cwd;
      // No herdr.space/herdr.tab labels: a terminal with them is adopted into a pane at once, wherever the app puts it;
      // without them only tbplace.js gives it one, beside the agent (it gets the labels with that pane).
      // --parent <agent> --outlive-parent: it shows among the agent's sub-agents (where Herdr's peek and Keep can show
      // it when nothing placed it), and neither the agent's end nor this helper's ends it.
      // --no-notify: nothing is typed into the agent's terminal about it.
      // The env: the browser asks this same helper for its own pane (that is how `ls` shows it with one), so the new
      // terminal needs the socket too; and it skips the graphics probe that hc terminals fail.
      const args = ["run", "--bg", "--json", "--parent", from, "--outlive-parent", "--no-notify",
        ...(cwd ? ["--cwd", cwd] : []),
        "--label", `ng.place=${p.direction},${from},${size}`,
        "--", "env", GRAPHICS_ENV, `TERMINAL_BROWSER_TERMINAL_SOCKET=${sock}`, ...p.command];
      // The reply waits RUN_REPLY_MS for hc run; hc run itself gets RUN_MS. A run still going at the reply is recorded:
      // the same split asked again (the agent retrying after the error) waits for that run instead of starting a
      // second browser.
      const run = hcCall(hc, args, true, RUN_MS);
      const ok = await within(run.then(() => true, () => false), RUN_REPLY_MS);
      if (ok === null) {
        slow.set(key, { at: Date.now(), run: run.then(() => true, () => false) });
        throw fail("hc run is slow: the browser may still start (asking again waits for it)");
      }
      await run; // its own error, if it failed
      return {};
    },

    async listPanes() {
      // terminal-browser gives a request 8 s: one list call and the lookups in parallel, each with its own 3 s limit,
      // so one stuck terminal costs its own entry only.
      const ls = await hcCall(hc, ["ls", "--json"], true, LOOKUP_MS);
      const all = await Promise.all((ls.terminals ?? []).map(async ({ address }) => {
        try { return [address, await hcCall(hc, ["get", address, "--json"], true, LOOKUP_MS)]; } catch { return null; }
      }));
      const out = [];
      for (const e of all) {
        if (!e) continue;
        const [address, t] = e;
        const tab = t.labels?.["herdr.tab"];
        if (!tab || t.state !== "live") continue;
        const argv = t.foreground?.argv ?? t.argv;
        out.push({ id: address, tab, tty: null, command: Array.isArray(argv) && argv.length ? argv.join(" ") : null });
      }
      return { panes: out };
    },

    async focusPane(p) {
      // A new value for every request (ms, kept increasing): each window acts once per value, so none is cleared.
      lastFocus = Math.max(Date.now(), lastFocus + 1);
      await hcCall(hc, ["label", need(idOf(p.pane)), `ng.focus=${lastFocus}`], false);
      return {};
    },

    async pasteKey(p) {
      await hcCall(hc, ["keys", need(idOf(p.pane)), "ctrl+v"], false);
      return {};
    },
  };

  return async function handle(line) {
    let req;
    try { req = JSON.parse(line); } catch { return { id: "", error: { message: "request is not json" } }; }
    const id = typeof req?.id === "string" ? req.id : "";
    try {
      const m = req?.method;
      const fn = typeof m === "string" && Object.hasOwn(methods, m) ? methods[m] : null;
      if (!fn) return { id, error: { message: `unknown method ${typeof m === "string" ? m : JSON.stringify(m)}` } };
      return { id, result: await fn(req.params ?? {}, req.caller) };
    } catch (e) { return { id, error: { message: e.reply ? e.message : `internal error: ${e?.message}` } }; }
  };
}

export function socketPath(env = process.env) {
  return env.HERDR_TB_SOCKET || path.join(env.XDG_RUNTIME_DIR || "/tmp", "herdr-tb.sock");
}

// The lock file `<sock>.lock` (pid, created O_EXCL) is held for the process's life: exactly one helper may probe,
// unlink and bind the socket. A lock whose pid is dead is moved away by an atomic rename, which only one taker wins.
function takeLock(lock, sock) {
  // pid 0 (an empty lock, left by a helper that died before writing its pid) is nobody: kill(0) would probe our group.
  const alive = (pid) => { if (!(pid > 0)) return false; try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };
  const pidOf = (f) => { try { return Number(fs.readFileSync(f, "utf8")); } catch { return null; } };
  for (let i = 0; i < 5; i++) {
    try {
      const fd = fs.openSync(lock, "wx", 0o600);
      fs.writeSync(fd, String(process.pid));
      fs.closeSync(fd);
      return () => { if (pidOf(lock) === process.pid) try { fs.unlinkSync(lock); } catch { /* gone */ } };
    } catch (e) { if (e.code !== "EEXIST") throw e; }
    const pid = pidOf(lock);
    let young = false;
    try { young = Date.now() - fs.statSync(lock).mtimeMs < 5000; } catch { continue; }
    if (alive(pid) || (!(pid > 0) && young)) throw new Error(`already running at ${sock}`);
    const moved = `${lock}.${process.pid}`;
    try { fs.renameSync(lock, moved); } catch { continue; } // another helper took it
    const was = pidOf(moved);
    if (was !== pid && alive(was)) { try { fs.linkSync(moved, lock); } catch { /* a newer one is there */ } fs.unlinkSync(moved); throw new Error(`already running at ${sock}`); }
    fs.unlinkSync(moved);
  }
  throw new Error(`could not take the lock for ${sock}`);
}

export async function serve(sock, handler = createHandler({ sock })) {
  const release = takeLock(`${sock}.lock`, sock);
  try {
    const server = await serveUnlocked(sock, handler);
    server.once("close", release);
    process.once("exit", release);
    return server;
  } catch (e) { release(); throw e; }
}

// Listens on `sock` (mode 0600), one request per connection. A stale socket file is removed; a live one is an error.
async function serveUnlocked(sock, handler) {
  await new Promise((resolve, reject) => {
    let st = null;
    try { st = fs.lstatSync(sock); } catch { return resolve(); }
    if (!st.isSocket()) return reject(new Error(`${sock} exists and is not a socket`));
    const c = net.connect(sock);
    c.on("connect", () => { c.destroy(); reject(new Error(`already running at ${sock}`)); });
    c.on("error", () => { try { fs.unlinkSync(sock); } catch { /* gone */ } resolve(); });
  });
  const server = net.createServer((conn) => {
    let buf = "";
    const timer = setTimeout(() => conn.destroy(), 10000);
    conn.setEncoding("utf8");
    conn.on("error", () => clearTimeout(timer));
    conn.on("data", async (chunk) => {
      buf += chunk;
      const nl = buf.indexOf("\n");
      if (nl < 0) return;
      conn.removeAllListeners("data");
      clearTimeout(timer);
      let reply;
      try { reply = await handler(buf.slice(0, nl)); } catch (e) { reply = { id: "", error: { message: `internal error: ${e?.message}` } }; }
      if (process.env.HERDR_TB_DEBUG) console.error(new Date().toISOString(), buf.slice(0, nl), "->", JSON.stringify(reply));
      conn.end(JSON.stringify(reply) + "\n");
    });
  });
  const mask = process.umask(0o177); // created 0600
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(sock, resolve); });
  process.umask(mask);
  fs.chmodSync(sock, 0o600);
  return server;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const sock = socketPath();
  try {
    const server = await serve(sock);
    const stop = () => { server.close(); try { fs.unlinkSync(sock); } catch { /* gone */ } process.exit(0); };
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
    console.log(`${NAME} listening at ${sock}`);
  } catch (e) { console.error(`${NAME}: ${e.message}`); process.exit(1); }
}
