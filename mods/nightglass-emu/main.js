// nightglass-emu: the emulator dock. A mod pane split to the right of an agent's pane (by mods/nightglass/emu.js)
// with props { terminal, tab, at }: the agent's address, its tab, and when the split was made. It shows the live screen
// of every view that agent shows (leases.js: the emulators it leased, or what a command takes pictures of; each agent has its own dock), sizes its own pane (fit.js), and closes its pane when the leases end. Design: design/redesign/EmuPane.dc.html, Phone.dc.html.
//   Watch (the default): clicks don't reach the device. Control: clicks tap, drags swipe, the wheel scrolls.
//     A command's pictures have neither: they are only looked at.
//   Folded (the eye in its header): a 52 px strip with a crossed-out eye and one live dot per device.
// Frames: stream.sh (a command: picture-stream.sh), started detached on this machine, writes .frames/<slot>-<copy>/f-<n>.jpg and `latest`; a 33 ms
// timer reads `latest` and shows that file, over the five before it (they cover the new one's load). Unique names, because one name never redraws; a hidden folder, because
// any other file saved under mods/ reloads the mod.
import { View, div, image, svg } from "gpui-kit";
import { readFile, writeFile } from "fs/promises";
// Everything from Herdr through the namespace: a name an older app lacks is undefined there, not a load error.
import * as H from "herdr";
import { SLOTS, VIEWS_FILE, loadViews, viewsKnown, viewsWord, androidOnly, slotFor, q, adbLine, leaseMachine, useLeaseMachine, LEASE_SCRIPT, parseLeases, liveLeases, leaseAddress, stillLeased, dockName, dockTag, dockUnnamed, seamless, DOCK_SIZES_KEY, bareId, DEVICES_KEY, spanText, nameOf } from "./leases.js";
import { HEAD, FOOT, PAD, RAIL, LEFT, layoutFor, toDevice, frameH, bezel, closeDue, ownPane, closeCommand, streamDue, startDue, streamsOn, pushFrame, newSizer, sizerSize, sizerSettle, sizerStep, dockResize, foldedAt, SETTLE_MS } from "./fit.js";

const M = "mods/nightglass-emu";
const MONO = "JetBrains Mono";
const REDRAW_MS = 500;    // back on screen: draw every tick for this long (pollFrames)
const LEASE_MS = 5000, INFO_MS = 5000, FRAME_MS = 33, ALIVE_MS = 3000, NAME_MS = 15000;
const FPS = Math.floor(1000 / FRAME_MS); // the most frames a second pollFrames can show: the device sends no more
const BOOT_S = 60; // a typical cold boot, for the booting bar

const fn = (name) => typeof H[name] === "function" ? H[name] : null;
const call = (name, ...a) => { const f = fn(name); try { return f ? f(...a) : undefined; } catch { return undefined; } };
const hidden = () => call("window")?.visible === false;
// The phone layout has no room for a dock. A dock pane belongs to its tab, so a copy started on the desktop layout
// lives on after a switch to the phone one: it stops its streams there and starts them again on the way back. It still
// reads the leases there, so it closes its pane when they end even with no desktop window open. (The phone shows the
// agent's pane alone over it: nightglass-phone emudock.js.)
const onPhone = () => String(call("shared", "layout") ?? "").includes("phone");
// Hidden window, phone layout: no streams. (The dock's own tab and rail are checked by this.idle().)
const idle = () => hidden() || onPhone();
const zoom = () => { const z = Number(call("settings")?.zoom); return z > 0 ? z : 1; };
const nodeOf = (id) => {
  const find = (n) => n?.id === id ? n : (n?.children ?? []).map(find).find(Boolean) ?? null;
  return find(call("layout"));
};
const mainShown = () => nodeOf("main-stack")?.active;
const boardOn = () => mainShown() === "board";
// The seamless look (mods/nightglass/seam.js): one card round the agent's pane and this dock, so no fill of our own.
const seamlessOn = (tab) => !!nodeOf("joined") && seamless(call("panes"), tab);
const alpha = (hex, a) => /^#[0-9a-f]{6}/i.test(hex ?? "") ? hex.slice(0, 7) + Math.round(a * 255).toString(16).padStart(2, "0") : hex;

// Colours from the theme, so the dock follows every palette (dark and light).
function colors() {
  const t = call("theme") ?? {};
  const fg = t.foreground ?? "#eceef2";
  const light = (() => { const m = /^#(..)(..)(..)/.exec(t.background ?? "#000000"); return m ? (parseInt(m[1], 16) + parseInt(m[2], 16) + parseInt(m[3], 16)) / 3 > 140 : false; })();
  return {
    fg, muted: t.muted ?? "#a8adba", rim: alpha(fg, 0.1), light,
    bg: light ? alpha(fg, 0.04) : alpha("#000000", 0.2), well: light ? alpha(fg, 0.07) : alpha("#000000", 0.38),
    raised: alpha(fg, 0.09), hover: alpha(fg, 0.06), green: t.ansi2 ?? "#5fd38d", amber: t.ansi3 ?? "#e0af68",
    tint: t.accent ?? "#4fd1b8",
  };
}

const INFO_SCRIPT = [
  "echo sdk=$(getprop ro.build.version.sdk)", "echo boot=$(getprop sys.boot_completed)",
  "echo size=$(wm size | tail -1 | sed 's/.*: //')",
  "echo rot=$(dumpsys window displays 2>/dev/null | grep -m1 -o 'mDisplayRotation=ROTATION_[0-9]*' | sed 's/.*_//')",
].join("; ");

export default class EmuDock extends View {
  init(_p, cx) {
    const p = H.props() ?? {};
    this.terminal = p.terminal ?? null;
    this.tab = p.tab ?? null;
    this.myPane(); // this window's names for tab and terminal, as soon as the pane is known
    this.copy = Math.random().toString(36).slice(2, 8) || "c";
    this.devs = new Map();   // slot -> device (see addDev)
    this.had = false;        // it has shown a view
    this.elsewhere = false;  // what it is for shows in another device's window only
    this.gen = 0;            // streams started: one name for each, also for a slot that comes back
    this.order = [];         // slots in the order they appeared; order[0] is the one in focus
    this.mode = "watch";
    this.size = null;        // logical px
    this.sizer = newSizer();
    this.started = Date.now();
    this.emptyReads = 0;
    this.wasShown = false;   // the dock's tab was on screen at the last watch(), and when it left (0: never shown)
    this.leftAt = 0;
    this.seenFrom = 0;       // since when the screens are drawn (0: they are not)
    this.namedAt = 0;        // when this copy last asked for its pane's name
    this.hidden = this.load("hidden") === true;
    if (call("checking")) return;
    this.pollLeases(cx);
    cx.timer.every(LEASE_MS, (cx) => { if (!hidden()) this.pollLeases(cx); });
    cx.timer.every(INFO_MS, (cx) => { if (!this.idle()) this.pollInfo(cx); });
    cx.timer.every(FRAME_MS, (cx) => {
      if (this.idle()) { this.seenFrom = 0; return; }
      // Back on screen: a picture the app forgot meanwhile loads again, and nothing draws the dock once it has (a still
      // screen sends no frames). So it draws on each tick for a moment.
      this.seenFrom ||= Date.now();
      if (Date.now() - this.seenFrom < REDRAW_MS) cx.notify();
      this.pollFrames(cx);
    });
    cx.timer.every(1000, (cx) => this.watch(cx));
    cx.timer.every(ALIVE_MS, () => this.touchAlive());
  }

  // Nothing to draw (no frames or device facts are read) while nobody sees the screens: the window hidden, the phone
  // layout, the dock folded to its rail (it only draws dots), the Board (it streams the devices itself: one stream per
  // device), or its tab not shown. Without `focused` (an older app) the tab counts as shown.
  off() { return idle() || this.hidden || boardOn(); }
  onScreen() { return fn("focused") === null || this.tabShown(); }
  idle() { return this.off() || !this.onScreen(); }
  // Whether the streams run (they cost ssh and ffmpeg decoding): also for a while after the tab left (fit.js WARM_MS).
  streams() { return streamsOn({ off: this.off(), shown: this.onScreen(), leftAt: this.leftAt }, Date.now()); }
  // Once a second: stop the streams nobody needs, start them again when the dock shows; apply a settled resize.
  watch(cx) {
    const now = Date.now(), shown = this.onScreen();
    if (shown !== this.wasShown) {
      if (shown) { if (!this.off()) this.pollInfo(cx); } // back on screen: the device may have turned meanwhile
      else if (this.wasShown) this.leftAt = now;
      this.wasShown = shown;
    }
    if (!this.streams()) { for (const d of this.devs.values()) this.stopStream(d); }
    else for (const d of this.devs.values()) {
      const due = streamDue(d, now); // see fit.js: dead streams stop, then start again
      if (due === "stop") this.stopStream(d);
      else if (due === "start") this.startStream(d);
      else if (d.streaming) this.readHb(d, cx);
    }
    if (onPhone() || !this.size || !this.tabShown()) return;
    const was = this.hidden;
    if (this.sizer.dirtyAt && !this.sizer.asked && now - this.sizer.dirtyAt > SETTLE_MS) this.hidden = foldedAt(this.size.w, was);
    if (this.hidden !== was) this.save("hidden", this.hidden);
    if (sizerSettle(this.sizer, this.size.w, now, this.hidden !== was ? this.sig() : null)) { if (this.sizer.total != null) this.save("total", this.sizer.total); cx.notify(); }
    this.shareHeight(this.size.h); // again, for a size that came before the tab showed
    this.fit(cx);
  }

  // stream.sh's heartbeat (its `hb` file changes every second while it runs): progress even on a still screen. And the
  // reason it left if it ended: off screen no frames are read, and without it a dead stream started again every 10 s.
  readHb(d, cx) {
    if (d.hbBusy) return;
    d.hbBusy = true;
    const dir = this.dir(d);
    cx.spawn(async (cx) => {
      const read = async (f) => { try { return (await readFile(`${dir}/${f}`, "utf8")).trim() || null; } catch { return null; } };
      const v = await read("hb"), err = await read("error");
      d.hbBusy = false;
      if (!d.streaming || dir !== this.dir(d)) return; // stopped, or started again, meanwhile
      if (err) this.failed(d, err, cx);
      else if (v && v !== d.hb) { d.hb = v; d.progressAt = Date.now(); }
    });
  }
  // The stream ended with this reason: it shows in place of the picture, and the next try is in a minute (streamDue).
  failed(d, err, cx) { d.err = err; d.errAt = Date.now(); d.frame = null; d.stack.length = 0; d.streaming = false; cx.notify(); }

  // ---- per props: localStorage is shared by copies with the same mod and props ----
  load(k) { try { return JSON.parse(localStorage.getItem(k) ?? "null"); } catch { return null; } }
  save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage unavailable */ } }

  // The dock's pane in this window. The props name the machines as the window that split the dock does, which may not
  // be this one's names (fit.js ownPane): take this window's, so the leases, tabShown() and closing match its panes.
  myPane() {
    const o = ownPane(call("panes"), this.tab, this.terminal);
    if (!o) return null;
    this.tab = o.tab;
    if (o.terminal) this.terminal = o.terminal;
    return o.pane;
  }

  // ---- leases ----
  pollLeases(cx) {
    if (this.leaseBusy) return;
    this.leaseBusy = true;
    cx.spawn(async (cx) => {
      await loadViews(() => readFile(`${H.appHome()}/${VIEWS_FILE}`, "utf8"));
      // No views: nothing to read. Where this copy showed some, the person took them away, and the pane goes. Every window on
      // the core has a copy of this pane, so one that never showed any leaves it alone: another device may be showing it.
      const none = viewsKnown() && !Object.keys(SLOTS).length;
      // Not known yet, or no machine of that name: no exec, and what shows stays.
      if (!none && (!viewsKnown() || !useLeaseMachine(call("machines")))) { this.leaseBusy = false; return; }
      // This machine's name, once: a slot whose emulator is here uses its adb directly (leases.js slotFor).
      if (this.host === undefined && !none) {
        try { const h = await H.exec("uname", ["-n"], { timeout: 5000 }); this.host = h?.code === 0 ? h.stdout.trim() : null; }
        catch { this.host = null; }
      }
      let list = none ? [] : null, read = null;
      if (!none) try {
        const r = await H.exec("sh", ["-c", LEASE_SCRIPT], { on: leaseMachine(), timeout: 15000 });
        if (r.code === 0) {
          read = parseLeases(r.stdout);
          list = liveLeases(read, Math.floor(Date.now() / 1000));
          this.clockOff = read.now ? read.now * 1000 - Date.now() : 0; // the lease machine's clock against this one's
        }
      } catch { list = null; }
      this.leaseBusy = false;
      if (!list) return; // unreachable: keep what shows
      const me = this.myPane(); // first: it gives this.terminal this window's name for the machine
      const want = list.filter(l => leaseAddress(l) === this.terminal);
      const slots = new Set(want.map(l => l.slot));
      for (const [s, d] of [...this.devs]) if (!slots.has(s) || d.src !== SLOTS[s]) this.dropDev(s); // gone, or set up anew in the views file
      for (const l of want) if (!this.devs.has(l.slot)) this.addDev(l);
      for (const l of want) {
        const d = this.devs.get(l.slot);
        d.lease = l;
        // A command that shows another thing now (a new address): its stream starts again with it (watch).
        if (d.cfg.picture && d.serial !== (l.target ?? "")) { d.serial = l.target ?? ""; d.err = null; this.stopStream(d); }
      }
      const over = !want.length && (none ? this.had : !stillLeased(read, Math.floor(Date.now() / 1000), this.terminal));
      this.emptyReads = over ? this.emptyReads + 1 : 0;
      this.elsewhere = !want.length && !over;
      // The leases ended (twice in a row, and not in the first seconds): close this pane.
      if (over && closeDue(this.emptyReads, this.started, Date.now())) { this.closeSelf(); return; }
      if (want.length && !this.idle()) this.pollInfo(cx);
      // The pane's name says whose dock it is (leases.js): name it unless the person did. A rename can get lost (the
      // core not answering for a moment), so while the name is not there it is asked again, every 15 s.
      if (me && this.terminal && dockUnnamed(me) && Date.now() - this.namedAt > NAME_MS) { this.namedAt = Date.now(); call("run", "pane.rename", { pane: me.pane, name: dockName(this.terminal) }); }
      this.fit(cx);
      cx.notify();
    });
  }

  addDev(lease) {
    this.had = true;
    const cfg = slotFor(lease.slot, this.host);
    const pic = cfg.picture ? { serial: lease.target ?? "", booted: true, state: "live", w: cfg.w, h: cfg.h } : {}; // nothing to ask a device
    this.devs.set(lease.slot, { slot: lease.slot, src: SLOTS[lease.slot], cfg, lease, serial: cfg.serial, sdk: null, booted: false,
      state: "starting", w: 1080, h: 2400, rot: 0, seenAt: Date.now(), key: null,
      streaming: false, stopping: null, startedAt: 0, progressAt: 0, hb: null, hbBusy: false, err: null, errAt: 0, frame: null, stack: [], held: null, ticks: [], reading: false, infoBusy: false, ...pic });
    this.order.push(lease.slot);
  }
  dropDev(slot) {
    const d = this.devs.get(slot);
    if (d) { this.stopStream(d, false); this.dropHeld(d.held); }
    this.devs.delete(slot);
    this.order = this.order.filter(s => s !== slot);
  }
  closeSelf() {
    for (const d of this.devs.values()) { this.stopStream(d, false); this.dropHeld(d.held); }
    const me = this.myPane();
    if (me) call("run", ...closeCommand(me, call("panes")));
  }

  // ---- device facts: API level, booted, screen size and rotation ----
  adb(d, args, timeout = 10000) {
    return H.exec("sh", ["-c", adbLine(d.cfg, d.serial, args)], { on: d.cfg.on, timeout });
  }
  pollInfo(cx) {
    for (const d of this.devs.values()) {
      if (d.infoBusy || d.cfg.picture) continue; // every 5 s, live ones too: an agent may rotate the device
      d.infoBusy = true;
      cx.spawn(async (cx) => {
        let r = null;
        try { r = await this.adb(d, `shell ${q(INFO_SCRIPT)}`); } catch { r = null; }
        d.infoBusy = false;
        if (!this.devs.has(d.slot)) return;
        const kv = {};
        for (const line of String(r?.stdout ?? "").split("\n")) { const i = line.indexOf("="); if (i > 0) kv[line.slice(0, i).trim()] = line.slice(i + 1).trim(); }
        if (r?.code === 0 && kv.sdk) {
          d.sdk = kv.sdk;
          const m = /(\d+)x(\d+)/.exec(kv.size ?? "");
          if (m) { d.w = Number(m[1]); d.h = Number(m[2]); }
          const rot = ({ "0": 0, "90": 1, "180": 2, "270": 3 })[kv.rot] ?? 0;
          const turned = d.streaming && rot % 2 !== d.streamRot % 2;
          d.rot = rot;
          d.booted = kv.boot === "1";
          d.state = d.booted ? "live" : "booting";
          // The stream's size is fixed when it starts: start it again the other way round.
          if (turned && !this.turning) { await this.stopStream(d); if (startDue(d, Date.now(), !this.streams())) this.startStream(d); this.fit(cx); }
        } else d.state = "starting";
        if (startDue(d, Date.now(), !this.streams())) this.startStream(d);
        cx.notify();
      });
    }
  }
  // The screen as it shows now (rotation applied), in device px.
  shown(d) { return d.rot % 2 ? { w: d.h, h: d.w } : { w: d.w, h: d.h }; }
  aspect(d) { const s = this.shown(d); return s.w > 0 ? s.h / s.w : 2.1; }

  // ---- the stream ----
  dir(d) { return `${H.appHome()}/${M}/.frames/${d.key}`; }
  startStream(d) {
    if (d.streaming || d.stopping) return; // one stream per device at a time
    const s = this.shown(d);
    const even = (n) => Math.max(2, Math.round(n / 4) * 2); // half size, even
    const local = !d.cfg.ssh;
    const adb = local && d.cfg.adb?.startsWith("~/") ? `${H.home()}/${d.cfg.adb.slice(2)}` : d.cfg.adb;
    // A folder per start: a stopped stream removes its own folder when it ends, maybe after the next one started.
    d.key = `${d.slot}-${this.copy}-${++this.gen}`;
    // The last picture stays up until this stream's first one, unless the screen turned: it has the other shape then.
    if (d.streamRot !== d.rot) d.stack.length = 0;
    d.streamRot = d.rot;
    d.streaming = true;
    d.startedAt = Date.now();
    d.progressAt = 0;
    d.hb = null;
    d.err = null;
    d.frame = null;
    d.ticks = [];
    const args = d.cfg.picture ? ["picture-stream.sh", this.dir(d), d.cfg.picture, d.serial, `${d.w}x${d.h}`, String(d.cfg.every)]
      : ["stream.sh", this.dir(d), d.serial, d.cfg.ssh ?? "-", adb, `${even(s.w)}x${even(s.h)}`, String(FPS)];
    H.exec("setsid", ["-f", "sh", `${H.appHome()}/${M}/${args[0]}`, ...args.slice(1)], { timeout: 10000 })
      .then((r) => { if (r?.code !== 0) throw new Error("setsid"); })
      .catch(() => { d.streaming = false; d.err = "Could not start the stream (needs Linux: setsid, GNU stat)"; d.errAt = Date.now(); });
  }
  // Kills the stream's process group by its `pid` file. A stream started a moment ago may not have written it yet:
  // wait for it (up to 3 s). Until it is done `stopping` blocks a new start, so there are never two per device.
  // `keep`: the newest frame is copied out of the folder first (stream.sh removes that) and shown until the next stream
  // has one. The app forgets pictures that are off screen once others load, so the file has to be there.
  stopStream(d, keep = true) {
    if (!d.streaming) return d.stopping ?? Promise.resolve();
    d.streaming = false;
    const pid = q(this.dir(d) + "/pid"), dir = q(this.dir(d)), was = d.held;
    const held = `last-${d.key}.jpg`, path = (n) => `${H.appHome()}/${M}/.frames/${n}`;
    const save = keep ? `n=$(cat ${dir}/latest 2>/dev/null) && cp ${dir}/f-"$n".jpg ${q(path(held))} 2>/dev/null && echo held; ` : "";
    const wait = Date.now() - d.startedAt < 5000 ? `i=0; while [ ! -s ${pid} ] && [ $i -lt 30 ]; do sleep 0.1; i=$((i+1)); done; ` : "";
    d.stopping = H.exec("sh", ["-c", `${save}${wait}p=$(cat ${pid} 2>/dev/null) && grep -aq stream.sh /proc/"$p"/cmdline 2>/dev/null && kill -TERM -"$p" 2>/dev/null; true`], { timeout: 5000 })
      .then((r) => {
        if (!String(r?.stdout ?? "").includes("held")) return;
        d.held = held;
        if (this.idle()) d.stack.length = 0; // nobody sees it: the older ones, whose files are gone, needn't cover its load
        pushFrame(d.stack, `${M}/.frames/${held}`);
        if (was) this.dropHeld(was);
      })
      .catch(() => {}).finally(() => { d.stopping = null; });
    return d.stopping;
  }
  dropHeld(name) { return name ? H.exec("rm", ["-f", `${H.appHome()}/${M}/.frames/${name}`], { timeout: 5000 }).catch(() => {}) : null; }
  touchAlive() {
    for (const d of this.devs.values()) if (d.streaming) writeFile(`${this.dir(d)}/alive`, String(Date.now())).catch(() => {});
  }
  pollFrames(cx) {
    for (const d of this.devs.values()) {
      if (!d.streaming || d.reading) continue;
      d.reading = true;
      cx.spawn(async (cx) => {
        let n = null;
        let err = null;
        try { n = Number((await readFile(`${this.dir(d)}/latest`, "utf8")).trim()) || null; } catch {
          n = null;
          // stream.sh left a reason (no ffmpeg here, ffmpeg stopped): show it, and try again in a minute.
          try { err = (await readFile(`${this.dir(d)}/error`, "utf8")).trim() || null; } catch { err = null; }
        }
        d.reading = false;
        if (err && d.streaming) { this.failed(d, err, cx); return; }
        if (n && n !== d.frame) {
          d.frame = n;
          pushFrame(d.stack, `${M}/.frames/${d.key}/f-${n}.jpg`);
          d.progressAt = Date.now();
          const now = Date.now();
          d.ticks.push(now);
          while (d.ticks.length && now - d.ticks[0] > 2000) d.ticks.shift();
          cx.notify();
        }
      });
    }
  }
  fps(d) { const now = Date.now(); return Math.round(d.ticks.filter(t => now - t <= 2000).length / 2); }

  // ---- input (Control) ----
  frac(e) {
    const b = e.bounds, l = e.local_position;
    if (!b || !l || !(b.width > 0) || !(b.height > 0)) return null;
    return { x: l.x / b.width, y: l.y / b.height };
  }
  press(d, e) { const f = this.frac(e); this.down = f ? { slot: d.slot, ...f, t: Date.now() } : null; }
  release(d, e) {
    const a = this.down;
    this.down = null;
    const f = this.frac(e);
    if (!a || !f || a.slot !== d.slot) return;
    const s = this.shown(d);
    const p0 = toDevice(a.x, a.y, s), p1 = toDevice(f.x, f.y, s);
    const far = Math.hypot(p1.x - p0.x, p1.y - p0.y) > s.w * 0.02;
    const ms = Math.min(2000, Math.max(80, Date.now() - a.t));
    this.adb(d, far ? `shell input swipe ${p0.x} ${p0.y} ${p1.x} ${p1.y} ${ms}` : `shell input tap ${p0.x} ${p0.y}`).catch(() => {});
  }
  wheel(d, e, cx) {
    const f = this.frac(e);
    const dy = Number(e.delta?.y) || 0;
    if (!f || !dy) return;
    this.wheelAcc = (this.wheelAcc ?? 0) + dy / (e.bounds.height || 1);
    if (this.wheelTask) return;
    this.wheelTask = cx.timer.after(120, () => {
      this.wheelTask = null;
      const acc = Math.max(-0.4, Math.min(0.4, this.wheelAcc * 1.5));
      this.wheelAcc = 0;
      const s = this.shown(d);
      const p0 = toDevice(0.5, 0.5, s), p1 = toDevice(0.5, 0.5 + acc, s);
      if (p0.y !== p1.y) this.adb(d, `shell input swipe ${p0.x} ${p0.y} ${p1.x} ${p1.y} 150`).catch(() => {});
    });
  }

  // ---- footer: Back, Home, Rotate, Screenshot (the device in focus) ----
  focusDev() { return this.devs.get(this.order[0]) ?? null; }
  key(code) { const d = this.focusDev(); if (d?.booted && !d.cfg.picture) this.adb(d, `shell input keyevent ${code}`).catch(() => {}); }
  rotate(cx) {
    const d = this.focusDev();
    if (!d?.booted || d.cfg.picture || this.turning) return;
    const r = d.rot % 2 ? 0 : 1; // portrait <-> landscape
    this.turning = true;
    cx.spawn(async (cx) => {
      // The sleep gives the display time to turn. Then read how it turned (an app can hold portrait): pollInfo
      // starts the stream again the other way round if it did.
      try { await this.adb(d, `shell 'settings put system accelerometer_rotation 0; settings put system user_rotation ${r}; sleep 1'`); }
      catch { /* the info poll shows what happened */ }
      this.turning = false;
      this.pollInfo(cx);
    });
  }
  screenshot(cx) {
    const d = this.focusDev();
    if (!d?.booted || d.cfg.picture) return;
    const t = new Date(), two = (n) => String(n).padStart(2, "0");
    const stamp = `${t.getFullYear()}${two(t.getMonth() + 1)}${two(t.getDate())}-${two(t.getHours())}${two(t.getMinutes())}${two(t.getSeconds())}`;
    const file = `${H.home()}/Pictures/emulator-${d.slot}-${stamp}.png`;
    // Run on the app's machine (the file lands there): over ssh for any slot whose adb is elsewhere.
    const cap = adbLine({ ...d.cfg, on: d.cfg.ssh ? null : d.cfg.on }, d.serial, "exec-out screencap -p");
    cx.spawn(async () => {
      let ok = false;
      try {
        const r = await H.exec("sh", ["-c", `mkdir -p "$HOME/Pictures" && ${cap} > ${q(file)} && [ -s ${q(file)} ] || { rm -f ${q(file)}; false; }`], { timeout: 30000 });
        ok = r.code === 0;
      } catch { ok = false; }
      call("notify", ok ? { title: "Screenshot saved", body: file, level: "success" }
        : { title: "Screenshot failed", body: `${nameOf(d.slot)} (${d.serial})`, level: "error" });
    });
  }

  // ---- size: the pane is as wide as the phones want, at most 40% of the dock and the agent's pane together ----
  onSize(s, cx) {
    const z = zoom();
    const w = s.width / z, h = s.height / z;
    const was = this.size;
    this.size = { w, h };
    const sz = this.sizer;
    sz.total ??= this.load("total");
    if (onPhone()) { cx.notify(); return; } // the phone layout's copy does no sizing
    this.measureTotal();
    sizerSize(sz, w, was?.w ?? null, Date.now(), this.tabShown());
    this.shareHeight(h);
    this.fit(cx);
    cx.notify();
  }
  // For the outline round the two cards (mods/nightglass/outline.js).
  shareHeight(h) {
    if (!this.terminal || !this.tabShown()) return;
    const id = bareId(this.terminal), all = call("shared", DOCK_SIZES_KEY) ?? {};
    if (Math.abs((all[id] ?? 0) - h) >= 0.5) {
      const docks = new Set((call("panes") ?? []).map(dockTag).filter(Boolean)); // gone docks' heights go too
      call("setShared", DOCK_SIZES_KEY, { ...Object.fromEntries(Object.entries(all).filter(([k]) => docks.has(k))), [id]: h });
    }
  }
  // Whether this window shows the dock's tab: a pane in a tab not on screen reports a size that isn't its own.
  // Not while the Board covers the terminals (main-stack shows `board`: the panes are not laid out then).
  tabShown() { return !!this.tab && call("focused")?.tab === this.tab && !boardOn(); }
  // The width of the dock and the agent's pane together, once: a fresh split halves the agent's pane, so together
  // they are twice the dock (and the gap). Measured the first time this window shows the tab with the dock unhidden
  // and never resized (the split may come while another tab shows); kept, so a restarted dock keeps it.
  measureTotal() {
    const sz = this.sizer;
    if (sz.total != null || sz.moved || this.hidden || !this.size || !this.tabShown()) return;
    sz.total = 2 * this.size.w + 8;
    sz.base = this.size.w;
    this.save("total", sz.total);
  }
  n() { return Math.max(1, Math.min(3, this.devs.size)); }
  // The view in focus is a wide one that is no phone: it may be wider than one (fit.js layoutFor).
  wide() { const d = this.focusDev(); return !!d?.cfg.picture && this.aspect(d) < 1; }
  aspectAll() { const d = this.focusDev(); return d ? this.aspect(d) : 2.1; }
  // Size the pane when the rules in fit.js (sizerStep) say so: it opens, what it shows changes, or it is over 40%.
  fit() {
    const me = this.myPane();
    if (!me || !this.size || onPhone()) return;
    this.measureTotal();
    const { w, h } = this.size;
    // The agent's pane, on the dock's left: dockResize narrows the dock through it.
    const agent = this.terminal ? (call("panes") ?? []).find(p => p.terminal === this.terminal && p.tab === me.tab)?.pane ?? null : null;
    const step = sizerStep(this.sizer, { w, want: layoutFor(this.n(), w, h, this.aspectAll(), this.wide()).want, hidden: this.hidden,
      sig: this.sig(), shown: this.tabShown(), now: Date.now(), narrow: !!agent });
    const r = dockResize(step, me.pane, agent);
    if (r) call("run", "pane.resize", r);
  }
  sig() { return `${this.hidden}|${this.n()}|${this.aspectAll().toFixed(2)}`; }
  setHidden(v, cx) {
    this.hidden = v;
    this.save("hidden", v);
    this.fit();
    cx.notify();
  }

  async close(_cx) {
    await Promise.all([...this.devs.values()].map(d => Promise.all([this.dropHeld(d.held), this.stopStream(d, false)])));
  }

  // ---- drawing ----
  render(_cx) {
    hidden(); // read so the view draws again when the window shows (the frame timer pauses while it is hidden)
    const c = colors();
    const root = div().id("emu-root").size_full().flex().flex_col().relative().overflow_hidden().bg(seamlessOn(this.tab) ? "#00000000" : c.bg).text_color(c.fg).text_size(12)
      .on_size_change((s, cx) => this.onSize(s, cx));
    if (onPhone()) return root.items_center().justify_center().text_color(c.muted).child(`${viewsWord()} show on the desktop layout`);
    if (this.hidden) return root.child(this.rail(c));
    const devs = this.order.map(s => this.devs.get(s)).filter(Boolean);
    return root
      .child(this.header(c, devs))
      .child(this.stage(c, devs))
      .child(this.footer(c, devs));
  }

  dot(c, d, size = 7) { return div().size(size).flex_none().rounded(size).bg(d.state === "live" ? c.green : c.amber); }
  meta(d) { return d.cfg.picture ? (d.frame ? "live" : d.err ? "no picture" : "connecting") : d.state === "live" ? `API ${d.sdk ?? "?"} · ${d.frame ? `${this.fps(d)} fps` : "connecting"}` : d.state === "booting" ? `API ${d.sdk ?? "?"} · booting` : "starting"; }
  btn(c, id, icon, size, w, h, onClick) {
    return div().id(id).w(w).h(h).flex_none().flex().items_center().justify_center().rounded(w >= 30 ? 8 : 7)
      .hover((s) => s.bg(c.hover)).cursor_pointer()
      .on_click((_e, cx) => onClick(cx))
      .child(svg(`${M}/${icon}.svg`).size(size).flex_none().text_color(c.muted));
  }

  header(c, devs) {
    const row = div().h(HEAD).flex_none().flex().items_center().gap(8).pl(14).pr(8).border_b(seamlessOn(this.tab) ? 0 : 1).border_color(c.rim);
    const hide = this.btn(c, "emu-hide", "eye", 15, 26, 26, (cx) => this.setHidden(true, cx)).tooltip(androidOnly() ? "Fold the emulator to a strip" : "Fold this to a strip");
    if (devs.length === 1) {
      const d = devs[0];
      return row.child(this.dot(c, d))
        .child(div().flex_none().font_weight(500).child(nameOf(d.slot)))
        .child(div().min_w(0).flex_shrink(1).truncate().font_family(MONO).text_size(10.5).text_color(c.muted).child(d.serial))
        .child(div().flex_1().min_w(0).truncate().font_family(MONO).text_size(10.5).text_color(c.muted).child(this.meta(d)))
        .child(hide);
    }
    return row.child(div().flex_none().font_semibold().child(viewsWord()))
      .child(div().flex_1().min_w(0).truncate().text_color(c.muted).child(devs.length ? `${devs.length} ${androidOnly() ? "devices" : "screens"}` : this.elsewhere ? "shown in another window" : androidOnly() ? "waiting for a device" : "waiting for a screen"))
      .child(hide);
  }

  stage(c, devs) {
    const st = div().flex_1().min_h(0).flex().items_center().justify_center().gap(24).p(PAD).overflow_hidden();
    if (!devs.length || !this.size) return st;
    const L = layoutFor(devs.length, this.size.w, this.size.h, this.aspectAll(), this.wide());
    const label = (d, focus) => div().max_w_full().flex().items_center().gap(6).child(this.dot(c, d))
      .child(div().flex_none().font_weight(500).child(nameOf(d.slot)))
      .child(div().min_w(0).truncate().font_family(MONO).text_size(10.5).text_color(c.muted).child([d.serial, focus && "in focus"].filter(Boolean).join(" · ")));
    const metaRow = (d) => div().font_family(MONO).text_size(10.5).text_color(c.muted).child(this.meta(d));
    if (devs.length === 1) return st.child(div().flex().flex_col().items_center().gap(8).child(this.phoneEl(c, devs[0], L.phone, true)).child(this.leftEl(c, devs[0], this.size.w - 2 * PAD)));
    if (devs.length === 2) {
      return st.children(devs.map(d => div().flex().flex_col().items_center().gap(8).min_w(0)
        .child(label(d)).child(this.phoneEl(c, d, L.phone, true)).child(metaRow(d)).child(this.leftEl(c, d, L.phone + 24))));
    }
    const [f, ...rest] = devs;
    return st
      .child(div().max_w(L.phone + 24).flex().flex_col().items_center().gap(8).child(label(f, true)).child(this.phoneEl(c, f, L.phone, true)).child(metaRow(f)).child(this.leftEl(c, f, L.phone)))
      .child(div().flex().flex_col().gap(16).children(rest.slice(0, 2).map(d =>
        div().id(`emu-thumb-${d.slot}`).flex().flex_col().items_center().gap(6).cursor_pointer()
          .on_click((_e, cx) => { this.order = [d.slot, ...this.order.filter(s => s !== d.slot)]; cx.notify(); })
          .child(div().flex().items_center().gap(5).text_size(11).child(this.dot(c, d, 7)).child(nameOf(d.slot)))
          .child(this.phoneEl(c, d, L.thumb, false)).child(this.leftEl(c, d, L.thumb)))));
  }

  // The time left on a device's lease, after how long it has not been used (the sidebar works that out: devices.js).
  // `room` px wide; without the 160 for both, the time alone, in amber; under 60 without its "left".
  leftEl(c, d, room) {
    const now = Date.now(), info = (call("shared", DEVICES_KEY) ?? []).find?.(x => x.name === d.slot && x.leased);
    const unused = info?.gone ? "session ended" : info?.idleAt != null ? `idle ${spanText(now - info.idleAt)}` : null;
    const both = !!unused && room >= 160;
    return div().h(LEFT).flex_none().max_w_full().px(room < 90 ? 6 : 9).flex().items_center().gap(5).rounded(LEFT / 2).bg(c.raised).overflow_hidden().text_size(11).text_color(c.muted)
      .when(both, el => el.child(div().min_w(0).truncate().text_color(c.amber).child(`${unused} ·`)))
      .child(div().flex_none().font_weight(500).text_color(unused && !both ? c.amber : c.fg).child(spanText(d.lease.expires * 1000 - (this.clockOff ?? 0) - now)))
      .when(room >= 60, el => el.child(div().flex_none().child("left")));
  }

  // One phone: a black frame around the live screen, or "Booting" with how far along it is.
  phoneEl(c, d, w, input) {
    const a = this.aspect(d), b = bezel(w), pic = !!d.cfg.picture; // a phone's round corners, or a plain frame
    const frame = div().w(w).h(frameH(w, a)).flex_none().p(b).rounded(pic ? 6 + b : Math.round(w * 0.12)).bg("#000000")
      .border(1).border_color("#ffffff26");
    const r = pic ? 6 : Math.round(w * 0.1);
    if (d.state !== "live" || !d.stack.length) {
      const pct = d.state === "booting" ? Math.min(0.95, (Date.now() / 1000 - (d.lease?.since || d.seenAt / 1000)) / BOOT_S) : 0.1;
      return frame.child(div().size_full().rounded(r).bg("#101318").flex().flex_col().items_center().justify_center().gap(10)
        .child(div().max_w_full().px(8).text_center().text_size(pic ? 12 : Math.max(10, Math.round(w / 20 * 0.85))).text_color("#c9ced8").child(d.err ?? (d.state === "live" ? "Connecting" : "Booting")))
        .child(div().w(Math.round(w * 0.5)).h(Math.max(3, Math.round(w / 20 * 0.3))).rounded(2).bg("#ffffff1f").overflow_hidden()
          .child(div().h_full().w(Math.max(2, Math.round(w * 0.5 * Math.max(0.05, pct)))).bg(c.light ? "#e6e6e3" : c.tint))));
    }
    // The last few frames stacked, newest on top: each keeps showing until the one above it has loaded (fit.js pushFrame).
    let scr = div().id(`emu-scr-${d.slot}`).relative().size_full().rounded(r).overflow_hidden().bg("#101318")
      .children(d.stack.map(p => div().absolute().top(0).left(0).size_full().child(image(p).size_full().rounded(r))));
    // Not on a picture kept from an earlier stream: a tap there would land on whatever the device shows by now.
    if (input && !pic && this.mode === "control" && d.streaming && d.frame) {
      scr = scr.cursor_pointer()
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.press(d, e); })
        .on_mouse_up("left", (e, cx) => { cx.stop_propagation(); this.release(d, e); })
        .on_scroll_wheel((e, cx) => { cx.stop_propagation(); this.wheel(d, e, cx); });
    }
    return frame.child(scr);
  }

  footer(c, devs) {
    const seg = (id, label, on) => div().id(id).h(26).px(10).flex().items_center().rounded(7).cursor_pointer()
      .bg(this.mode === on ? c.raised : "#00000000").text_color(this.mode === on ? c.fg : c.muted)
      .on_click((_e, cx) => { this.mode = on; cx.notify(); }).child(label);
    const foot = div().h(FOOT).flex_none().flex().items_center().gap(4).px(10).border_t(seamlessOn(this.tab) ? 0 : 1).border_color(c.rim);
    const d = this.focusDev();
    if (d?.cfg.picture) return foot.px(14).child(div().min_w(0).truncate().text_color(c.muted).child(d.lease?.purpose || "Only to look at")); // nothing to press
    return foot.child(div().flex().p(2).rounded(9).bg(c.well).child(seg("emu-watch", "Watch", "watch")).child(seg("emu-control", "Control", "control")))
      .child(div().flex_1())
      .child(this.btn(c, "emu-back", "back", 13, 30, 30, () => this.key(4)))
      .child(this.btn(c, "emu-home", "home", 13, 30, 30, () => this.key(3)))
      .child(this.btn(c, "emu-rotate", "rotate", 13, 30, 30, (cx) => this.rotate(cx)))
      .child(this.btn(c, "emu-shot", "shot", 13, 30, 30, (cx) => this.screenshot(cx)));
  }

  rail(c) {
    const devs = this.order.map(s => this.devs.get(s)).filter(Boolean);
    return div().size_full().flex().flex_col().items_center().gap(6).py(8)
      .child(this.btn(c, "emu-show", "eye-off", 16, 36, 30, (cx) => this.setHidden(false, cx)).tooltip(androidOnly() ? "Show the emulator" : "Show the screen"))
      .children(devs.map(d => div().id(`emu-rail-${d.slot}`).relative().w(36).h(40).flex_none().flex().items_center().justify_center()
        .rounded(8).bg(c.hover).cursor_pointer().on_click((_e, cx) => this.setHidden(false, cx))
        .child(svg(`${M}/${d.cfg.picture ? "screen" : "phone"}.svg`).size(16).flex_none().text_color(c.tint))
        .child(div().absolute().top(5).right(5).size(6).rounded(6).bg(d.state === "live" ? c.green : c.amber))));
  }
}
