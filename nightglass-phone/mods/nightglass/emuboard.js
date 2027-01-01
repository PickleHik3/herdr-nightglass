// nightglass: the board's panel of screens (Emulators, or Screens when a view is no Android device: leases.js) and its metro lines (the plan is emuroute.js's; board.js lays the board out).
//   EmuMatrix: the panel, a child view of the board (cx.new), so new frames redraw only it. Its phones are view-only;
//     a click shows the agent's terminal in the Board (boardterm.js). It streams only while the board shows and the window is visible: then the agents'
//     docks (mods/nightglass-emu) don't, as the board covers their tabs, so one screen has one stream per device.
//     Streams run the dock's stream.sh into this mod's own hidden .frames folder (a mod can't import another's files,
//     but it can run them): with nightglass-emu not installed the phones say so.
//   rowLines: the wide board's lines, down the gutters between the columns and along the band over the panel.
//   sideLines, bandUnder: the same for the narrow board, down its two sides and in the band over the panel.
import { View, div, image } from "gpui-kit";
import { readFile, writeFile } from "fs/promises";
import * as H from "herdr";
import { C, MONO, shownPalette, findNode, windowHidden } from "./lib.js";
import { slotFor, q, adbLine, DEVICES_KEY, nameOf, slotHue, SLOTS } from "./leases.js";
import { deviceNamed } from "./devices.js";
import { leasePill } from "./deviceui.js";
import { showInBoard } from "./boardterm.js";
import { T, R, PAD_IN, PANEL_PAD, TILE_GAP, MID, STATIONS_H, LABEL_H, META_H, LEFT_H, ROW_GAP, GAP_L, phoneSize } from "./emuroute.js";

const M = "mods/nightglass";
const EMU_DIR = "mods/nightglass-emu"; // stream.sh and its helpers
const FRAME_MS = 100, INFO_MS = 5000, ALIVE_MS = 3000, DEAD_MS = 10000, ERR_RETRY_MS = 60000, STACK = 6;
const STREAM_W = 320; // the stream's width: the phones are about 200 px wide
const FPS = Math.round(1000 / FRAME_MS); // the most frames a second pollFrames can show: the device sends no more
const BOOT_S = 60;
let GEN = 0; // stream folders, unique per app run: an image path once shown is never redrawn, so none is reused
const live = new Set(); // the panels, for stopBoardStreams
// Stops every board stream (main.js: the board view closing, a mod reload). stream.sh would stop by itself 15 s later.
export const stopBoardStreams = () => Promise.all([...live].flatMap(v => [...v.devs.values()].map(d => v.stopStream(d))));

const fn = (name) => typeof H[name] === "function" ? H[name] : null;
const call = (name, ...a) => { const f = fn(name); try { return f ? f(...a) : undefined; } catch { return undefined; } };
const boardOn = () => findNode(call("layout"), "main-stack")?.active === "board";
export const zoom = () => { const z = Number(call("settings")?.zoom); return z > 0 ? z : 1; };
export const slotColor = (slot) => shownPalette().mach[slotHue(slot)];

// The board's plan, set by board.js as it draws; the panel follows it (its timer notices a new one).
let current = { plan: null, sig: "" };
export function setPlan(plan) {
  const sig = plan ? JSON.stringify([plan.tiles.map(d => d.slot + d.address + (d.target ?? "")), plan.links.map(l => l.slot + l.tile + l.fromLeft), plan.grid.rows]) : "";
  if (sig !== current.sig) current = { plan, sig };
}

const INFO_SCRIPT = [
  "echo model=$(getprop ro.product.model)", "echo avd=$(getprop ro.boot.qemu.avd_name)",
  "echo sdk=$(getprop ro.build.version.sdk)", "echo boot=$(getprop sys.boot_completed)",
  "echo size=$(wm size | tail -1 | sed 's/.*: //')",
  "echo rot=$(dumpsys window displays 2>/dev/null | grep -m1 -o 'mDisplayRotation=ROTATION_[0-9]*' | sed 's/.*_//')",
].join("; ");

export class EmuMatrix extends View {
  init(_p, cx) {
    this.devs = new Map();  // slot -> device
    this.copy = Math.random().toString(36).slice(2, 8) || "b";
    this.rowW = null;       // the tiles row's width, logical px
    this.panelH = null;
    this.sig = "";
    if (call("checking")) return;
    live.add(this);
    cx.timer.every(1000, (cx) => this.tick(cx));
    cx.timer.every(INFO_MS, (cx) => { if (this.active()) this.pollInfo(cx); });
    cx.timer.every(FRAME_MS, (cx) => {
      if (current.sig !== this.sig) { this.sig = current.sig; cx.notify(); }
      if (this.active()) this.pollFrames(cx);
    });
    cx.timer.every(ALIVE_MS, () => { for (const d of this.devs.values()) if (d.streaming) writeFile(`${this.dir(d)}/alive`, String(Date.now())).catch(() => {}); });
  }
  active() { return !!current.plan && boardOn() && !windowHidden(); }

  // Once a second: follow the plan's devices; stop every stream while the board is away, else keep them alive.
  tick(cx) {
    const want = new Map((current.plan?.tiles ?? []).map(d => [d.slot, d]));
    // Gone, or set up anew in the views file.
    for (const [s, d] of this.devs) if (!want.has(s) || d.src !== SLOTS[s]) { this.stopStream(d); this.devs.delete(s); }
    // This machine's name first: a slot whose emulator is here streams with its adb directly (leases.js slotFor).
    if (this.host === undefined && want.size) {
      this.host = "?";
      const p = call("exec", "uname", ["-n"], { timeout: 5000 });
      if (!p) this.host = null;
      else p.then((r) => { this.host = r?.code === 0 ? r.stdout.trim() : null; }, () => { this.host = null; });
    }
    if (this.host === undefined || this.host === "?") return;
    for (const [s, w] of want) {
      if (!this.devs.has(s)) { this.addDev(w); if (this.active()) this.pollInfo(cx); cx.notify(); }
      const d = this.devs.get(s);
      if (!d) continue; // no such view any more
      d.address = w.address;
      if (d.cfg.picture && d.model !== (w.target ?? null)) { d.model = w.target ?? null; d.err = null; this.stopStream(d); cx.notify(); } // another thing to show: the next tick starts it
    }
    const on = this.active(), now = Date.now();
    for (const d of this.devs.values()) {
      if (!on) { this.stopStream(d); continue; }
      if (d.streaming && now - Math.max(d.startedAt, d.progressAt) > DEAD_MS) this.stopStream(d);
      else if (!d.streaming && !d.stopping && d.booted && (!d.err || now - d.errAt > ERR_RETRY_MS)) this.startStream(d);
      else if (d.streaming) this.readHb(d);
    }
  }

  addDev(w) {
    const cfg = slotFor(w.slot, this.host);
    if (!cfg) return;
    const pic = cfg.picture ? { booted: true, state: "live", w: cfg.w, h: cfg.h, model: w.target ?? null } : {}; // a command's pictures: nothing to ask a device
    this.devs.set(w.slot, { slot: w.slot, src: SLOTS[w.slot], address: w.address, cfg, serial: cfg.serial, model: null, sdk: null, booted: false,
      state: "starting", w: 1080, h: 2400, rot: 0, seenAt: Date.now(), key: null, streaming: false, stopping: null,
      startedAt: 0, progressAt: 0, hb: null, hbBusy: false, err: null, errAt: 0, frame: null, stack: [], ticks: [], reading: false, infoBusy: false, ...pic });
  }
  shown(d) { return d.rot % 2 ? { w: d.h, h: d.w } : { w: d.w, h: d.h }; }
  aspect(d) { const s = this.shown(d); return s.w > 0 ? s.h / s.w : 2.2; }

  pollInfo(cx) {
    for (const d of this.devs.values()) {
      if (d.infoBusy || d.cfg.picture) continue;
      d.infoBusy = true;
      cx.spawn(async (cx) => {
        let r = null;
        try { r = await H.exec("sh", ["-c", adbLine(d.cfg, d.serial, `shell ${q(INFO_SCRIPT)}`)], { on: d.cfg.on, timeout: 10000 }); } catch { r = null; }
        d.infoBusy = false;
        if (this.devs.get(d.slot) !== d) return;
        const kv = {};
        for (const line of String(r?.stdout ?? "").split("\n")) { const i = line.indexOf("="); if (i > 0) kv[line.slice(0, i).trim()] = line.slice(i + 1).trim(); }
        if (r?.code === 0 && kv.sdk) {
          d.model = kv.avd || kv.model || null;
          d.sdk = kv.sdk;
          const m = /(\d+)x(\d+)/.exec(kv.size ?? "");
          if (m) { d.w = Number(m[1]); d.h = Number(m[2]); }
          const rot = ({ "0": 0, "90": 1, "180": 2, "270": 3 })[kv.rot] ?? 0;
          const turned = d.streaming && rot % 2 !== d.streamRot % 2;
          d.rot = rot;
          d.booted = kv.boot === "1";
          d.state = d.booted ? "live" : "booting";
          if (turned) await this.stopStream(d); // the stream's size is fixed when it starts: the next tick starts it the other way round
        } else d.state = "starting";
        cx.notify();
      });
    }
  }

  dir(d) { return `${H.appHome()}/${M}/.frames/${d.key}`; }
  startStream(d) {
    const s = this.shown(d);
    const even = (n) => Math.max(2, Math.round(n / 2) * 2);
    const size = `${even(STREAM_W)}x${even(STREAM_W * s.h / s.w)}`;
    const local = !d.cfg.ssh;
    const adb = local && d.cfg.adb?.startsWith("~/") ? `${H.home()}/${d.cfg.adb.slice(2)}` : d.cfg.adb;
    d.key = `${d.slot}-${this.copy}-${++GEN}`;
    d.streamRot = d.rot;
    Object.assign(d, { streaming: true, startedAt: Date.now(), progressAt: 0, hb: null, err: null, frame: null, ticks: [] });
    d.stack.length = 0;
    const sh = (n) => `${H.appHome()}/${EMU_DIR}/${n}`;
    const args = d.cfg.picture ? [sh("picture-stream.sh"), this.dir(d), d.cfg.picture, d.model ?? "", `${d.w}x${d.h}`, String(d.cfg.every)]
      : [sh("stream.sh"), this.dir(d), d.serial, d.cfg.ssh ?? "-", adb, size, String(FPS)];
    H.exec("sh", ["-c", 'test -f "$1" || exit 3; exec setsid -f sh "$@"', "sh", ...args], { timeout: 10000 })
      .then((r) => { if (r?.code !== 0) throw new Error("setsid"); })
      .catch(() => { d.streaming = false; d.err = "No stream: is the nightglass-emu mod installed?"; d.errAt = Date.now(); });
  }
  // As the dock's: kill the stream's process group by its pid file (waiting up to 3 s for a fresh one to write it).
  stopStream(d) {
    if (!d.streaming) return d.stopping ?? Promise.resolve();
    d.streaming = false;
    const pid = q(this.dir(d) + "/pid");
    const wait = Date.now() - d.startedAt < 5000 ? `i=0; while [ ! -s ${pid} ] && [ $i -lt 30 ]; do sleep 0.1; i=$((i+1)); done; ` : "";
    d.stopping = H.exec("sh", ["-c", `${wait}p=$(cat ${pid} 2>/dev/null) && grep -aq stream.sh /proc/"$p"/cmdline 2>/dev/null && kill -TERM -"$p" 2>/dev/null; true`], { timeout: 5000 })
      .catch(() => {}).finally(() => { d.stopping = null; });
    return d.stopping;
  }
  readHb(d) {
    if (d.hbBusy) return;
    d.hbBusy = true;
    readFile(`${this.dir(d)}/hb`, "utf8").then((v) => v.trim(), () => null).then((v) => {
      d.hbBusy = false;
      if (v && v !== d.hb) { d.hb = v; d.progressAt = Date.now(); }
    });
  }
  pollFrames(cx) {
    for (const d of this.devs.values()) {
      if (!d.streaming || d.reading) continue;
      d.reading = true;
      cx.spawn(async (cx) => {
        let n = null, err = null;
        try { n = Number((await readFile(`${this.dir(d)}/latest`, "utf8")).trim()) || null; } catch {
          try { err = (await readFile(`${this.dir(d)}/error`, "utf8")).trim() || null; } catch { err = null; }
        }
        d.reading = false;
        if (err && d.streaming) { Object.assign(d, { err, errAt: Date.now(), frame: null, streaming: false }); cx.notify(); return; }
        if (n && n !== d.frame) {
          d.frame = n;
          const p = `${M}/.frames/${d.key}/f-${n}.jpg`;
          if (d.stack[d.stack.length - 1] !== p) { d.stack.push(p); while (d.stack.length > STACK) d.stack.shift(); }
          const now = Date.now();
          d.progressAt = now;
          d.ticks.push(now);
          while (d.ticks.length && now - d.ticks[0] > 2000) d.ticks.shift();
          cx.notify();
        }
      });
    }
  }

  async close() { live.delete(this); await Promise.all([...this.devs.values()].map(d => this.stopStream(d))); }

  // ---- drawing: tiles in the same places as the band's phone cells (PANEL_PAD, TILE_GAP, MID), in one or two rows ----
  render() {
    const plan = current.plan;
    const { rows, cols, keys } = plan?.grid ?? { rows: 1, cols: 0, keys: [] };
    const at = new Map(keys.map((k, t) => [k, plan.tiles[t]])), linked = new Map((plan?.links ?? []).map(l => [l.key, l]));
    const keyAt = (r, c) => 2 * c + (r ? 0 : 1);
    const cells = (f) => Array.from({ length: cols }, (_x, c) => c ? [div().w(TILE_GAP).flex_none(), f(c)] : [f(c)]).flat();
    const row = (r) => div().w_full().flex_none().relative().flex().flex_col().when(r < rows - 1, el => el.pb(ROW_GAP))
      // Stations: each linked phone's line comes down from the panel's top edge to here, or for the lower row out of the gap.
      .child(div().w_full().h(STATIONS_H).flex_none().flex().flex_row().children(cells((c) => {
        const l = linked.get(keyAt(r, c)), col = l ? slotColor(l.slot) : null, mid = STATIONS_H / 2;
        return div().flex_1().min_w(0).flex().flex_row()
          .child(div().flex_1().relative().when(!!l && r > 0, el => el.child(div().absolute().left(-GAP_L).right(0).top(-1).h(mid + 2)
            .border_l(T).border_b(T).rounded_bl(R).border_color(col))))
          .child(div().w(MID).flex_none().h_full().relative()
            // The end of the line: an edge of a box, as the turn above it is, or the two are a pixel apart where the centre
            // falls on half a pixel.
            .when(!!l && !r, el => { const end = div().absolute().top(-1).h(9).border_color(col), far = (MID - T) / 2;
              return el.child(l.fromLeft ? end.left(0).right(far).border_r(T) : end.left(far).right(0).border_l(T)); })
            .when(!!l, el => el.child(div().absolute().left(0).top(mid - 8).size(16).rounded(8).border(T).border_color(col).bg(C.glass))))
          .child(div().flex_1());
      })))
      .child(div().id(`tn-emu-tiles${r || ""}`).w_full().flex().flex_row()
        .when(!r, el => el.on_size_change((s, cx) => {
          const w = s.width / zoom();
          if (!(Math.abs(w - (this.rowW ?? 0)) < 1)) { this.rowW = w; cx.notify(); }
        }))
        .children(cells((c) => at.has(keyAt(r, c)) ? this.tile(at.get(keyAt(r, c)), cols, rows) : div().flex_1().min_w(0))))
      // The lower row's lines pass this one in the gaps.
      .when(r < rows - 1, el => el.child(div().absolute().top(0).left(0).size_full().flex().flex_row().children(cells((c) => {
        const l = linked.get(keyAt(r + 1, c));
        return div().flex_1().min_w(0).h_full().relative()
          .when(!!l, el => el.child(div().absolute().left(-GAP_L).top(-1).bottom(0).w(T).bg(slotColor(l.slot))));
      }))));
    return div().id("tn-emu-panel").size_full().flex().flex_col().px(PANEL_PAD - 1).pb(12).rounded(16).bg(C.glass)
      .border(1).border_color(C.rim).shadow_sm()
      .on_size_change((s, cx) => { const h = s.height / zoom(); if (!(Math.abs(h - (this.panelH ?? 0)) < 1)) { this.panelH = h; cx.notify(); } })
      .children(Array.from({ length: rows }, (_x, r) => row(r)));
  }

  // `n` phones share a row, in one of `rows`.
  tile(w, n, rows) {
    const d = this.devs.get(w.slot);
    const pic = SLOTS[w.slot]?.picture ? SLOTS[w.slot] : null; // a command's pictures, in their own shape from the first draw
    const col = slotColor(w.slot);
    const name = nameOf(w.slot);
    const { w: pw, h: ph } = phoneSize(this.rowW ?? 0, this.panelH ?? 0, n, d ? this.aspect(d) : pic ? pic.h / pic.w : 2.2, rows);
    const live = d?.state === "live";
    const meta = pic ? (d?.frame ? "live" : d?.err ? "no picture" : "connecting") : !d ? "starting" : live ? `API ${d.sdk ?? "?"} · ${Math.round(d.ticks.filter(t => Date.now() - t <= 2000).length / 2)} fps`
      : d.state === "booting" ? `API ${d.sdk ?? "?"} · booting` : "starting";
    return div().id(`tn-emu-${w.slot}`).flex_1().min_w(0).flex().flex_col().items_center().gap(8)
      .tooltip(`Show the agent using ${name}`).cursor_pointer()
      .on_click(() => showInBoard(w.address))
      .child(div().w_full().h(LABEL_H).line_height(`${LABEL_H}px`).flex_none().flex().flex_row().items_center().justify_center().gap(5).text_size(11.5)
        .child(div().size(7).flex_none().rounded(4).bg(live ? C.green : C.amber))
        .child(div().flex_none().font_weight(500).text_color(C.fg).child(name))
        .child(div().min_w(0).truncate().font_family(MONO).text_size(10.5).text_color(col).child(d?.model ?? "")))
      .when(this.rowW != null && this.panelH != null, el => el.child(this.phone(d, pw, ph, !!pic)))
      .child(div().h(META_H).line_height(`${META_H}px`).flex_none().max_w_full().truncate().font_family(MONO).text_size(10.5).text_color(C.muted).child(meta))
      .child(leasePill(deviceNamed(call("shared", DEVICES_KEY), w.slot), LEFT_H));
  }

  phone(d, w, h, pic) {
    const b = Math.max(2, Math.round((pic ? Math.min(w, 320) : w) * 0.025)), r = pic ? 6 : Math.round(w * 0.1); // a phone's round corners, or a plain frame
    const frame = div().w(w).h(h).flex_none().p(b).rounded(pic ? 6 + b : Math.round(w * 0.12)).bg("#000000").border(1).border_color("#ffffff26");
    if (!d || d.state !== "live" || !d.frame) {
      const pct = d?.state === "booting" ? Math.min(0.95, (Date.now() - d.seenAt) / 1000 / BOOT_S) : 0.1;
      return frame.child(div().size_full().rounded(r).bg("#101318").flex().flex_col().items_center().justify_center().gap(10).px(w < 90 ? 2 : 10)
        .child(div().text_size(11).text_color("#c9ced8").text_center().child(d?.err ?? (pic || d?.state === "live" ? "Connecting" : "Booting")))
        .child(div().w(Math.round(w * 0.5)).h(3).rounded(2).bg("#ffffff1f").overflow_hidden()
          .child(div().h_full().w(Math.max(2, Math.round(w * 0.5 * pct))).bg(C.fg))));
    }
    return frame.child(div().relative().size_full().rounded(r).overflow_hidden().bg("#101318")
      .children(d.stack.map(p => div().absolute().top(0).left(0).size_full().child(image(p).size_full().rounded(r)))));
  }
}

// ---- the wide board's lines (emuroute.js rowPlan), laid over the gutters and the band ----
// Down to the lane and along it in px from the columns' top left, whole ones, as the pieces are drawn apart and must meet;
// the turn down to the phone in the panel's own cells, so that it rounds as the panel does. Pieces overlap by 1 px.
export function rowLines(plan) {
  const at = (v) => Math.round(v - T / 2), lane = (l) => l.lane - Math.ceil(T / 2);
  const side = (l) => l.fromLeft ? 1 : -1;
  const meet = (l) => l.tx - side(l) * Math.min(2 * R, Math.abs(l.tx - l.sx) / 2); // where the run along the lane ends and the turn starts
  const line = (l) => {
    const x = at(l.sx), y = at(l.y), end = plan.top + lane(l) + T, turn = end - 2 * R, m = Math.round(meet(l)), right = side(l) > 0;
    const piece = (left, top, to, bottom) => div().absolute().left(left).top(top).w(to - left).h(bottom - top).border_color(slotColor(l.slot));
    const r = Math.min(R, Math.abs(m - l.sx));
    return [piece(l.x0, y, x + T, turn + 1).border_t(T).border_r(T).rounded_tr(R),
      right ? piece(x, turn, Math.max(m + 1, x + T), end).border_l(T).border_b(T).rounded_bl(r) : piece(Math.min(m - 1, x), turn, x + T, end).border_r(T).border_b(T).rounded_br(r),
      div().absolute().left(l.x0 - 8).top(Math.round(l.y) - 8).size(16).rounded(8).border(T).border_color(slotColor(l.slot)).bg(C.glass)];
  };
  const down = (l) => {
    const near = MID / 2 - Math.abs(l.tx - meet(l)), far = (MID - T) / 2, r = Math.min(R, Math.abs(l.tx - meet(l)));
    const el = div().absolute().top(lane(l)).bottom(0).border_t(T).border_color(slotColor(l.slot));
    return side(l) > 0 ? el.left(near).right(far).border_r(T).rounded_tr(r) : el.right(near).left(far).border_l(T).rounded_tl(r);
  };
  const cells = plan.tiles.flatMap((_d, t) => [div().w(t ? TILE_GAP : PANEL_PAD).flex_none(), div().flex_1().min_w(0).h_full().flex().flex_row()
    .child(div().flex_1()).child(div().w(MID).flex_none().relative().h_full().children(plan.links.filter(l => l.tile === t).map(down))).child(div().flex_1())]);
  return [...plan.links.flatMap(line), div().absolute().left(0).right(0).top(plan.top).h(plan.band).flex().flex_row().children([...cells, div().w(PANEL_PAD).flex_none()])];
}

// ---- the narrow board's pieces (emuroute.js matrixPlan) ----
// One side's lines beside row `row` (0, 1) or in the gap between the rows (null), laid over the board's edge. The upper
// row's lines pass the gap and the lower row on their way down.
export function sideLines(plan, side, row) {
  const near = (el, px) => side ? el.right(px) : el.left(px), far = (el, px) => side ? el.left(px) : el.right(px);
  const kids = [];
  for (const l of plan.links.filter(l => l.side === side)) {
    const col = slotColor(l.slot);
    if (l.row === row) {
      const bend = far(near(div().absolute().top(l.y - T / 2).bottom(0), l.out - T / 2), -PAD_IN).border_t(T).border_color(col);
      kids.push(side ? bend.border_r(T).rounded_tr(R) : bend.border_l(T).rounded_tl(R));
      kids.push(far(div().absolute().top(l.y - 8).size(16), -PAD_IN - 8).rounded(8).border(T).border_color(col).bg(C.glass));
    } else if (l.row === 0) kids.push(near(div().absolute().top(0).bottom(0).w(T), l.out - T / 2).bg(col));
  }
  return near(div().absolute().top(0).bottom(0).w(plan.gut), 0).children(kids);
}

// The band between the columns and the panel: each line turns in from its side, runs along its lane and turns down at
// its phone's centre column, or for the lower row in the gap before it. The phones' cells are the panel's own.
export function bandUnder(plan) {
  const { links, gut, grid: { cols } } = plan;
  const reach = gut + 8; // where the turn at the side ends and the run over the phones' cells starts (a line to the outer phone: its own)
  const col = (l) => slotColor(l.slot);
  const at = (l) => l.lane - Math.ceil(T / 2); // whole px: the turns and the runs are drawn apart and must meet
  const across = (l) => div().absolute().left(0).right(0).top(at(l)).h(T).bg(col(l));
  const straight = (l) => !l.side && l.key === 0; // the first gap is under the left side: no turn
  // The lines that pass `key` on the way to their phones, and the turn of the one that comes down there, `x` from the cell's sides.
  const past = (key) => links.filter(l => l.side ? l.key < key : l.key > key);
  const turn = (key, left, right) => links.filter(l => l.key === key && !straight(l)).map(l => {
    const down = div().absolute().top(at(l)).bottom(0).border_t(T).border_color(col(l));
    return l.side ? down.left(left).right(-R).border_l(T).rounded_tl(R) : down.left(-R).right(right).border_r(T).rounded_tr(R);
  });
  const cells = [];
  for (let c = 0; c < cols; c++) {
    // The outermost phones' cells hold the end of the side's turn: their runs start after it.
    const half = (side) => div().flex_1().relative().h_full().children(links.filter(l => side
      ? (l.side ? l.key <= 2 * c + 1 : l.key > 2 * c + 1) : (l.side ? l.key < 2 * c + 1 : l.key >= 2 * c + 1)).map(l => {
      const edge = l.side === side && c === (side ? cols - 1 : 0) ? reach - PANEL_PAD : 0;
      return div().absolute().left(side ? 0 : edge).right(side ? edge : 0).top(at(l)).h(T).bg(col(l));
    }));
    const gap = c ? TILE_GAP : PANEL_PAD;
    cells.push(div().w(gap).flex_none().relative().h_full()
      .children([...(c ? past(2 * c).map(across) : []), ...turn(2 * c, gap - GAP_L, GAP_L - T)]));
    cells.push(div().flex_1().min_w(0).h_full().flex().flex_row()
      .child(half(0))
      .child(div().w(MID).flex_none().relative().h_full().children([...past(2 * c + 1).map(across), ...turn(2 * c + 1, (MID - T) / 2, (MID - T) / 2)]))
      .child(half(1)));
  }
  cells.push(div().w(PANEL_PAD).flex_none());
  return div().w_full().h(plan.band).flex_none().relative()
    .child(div().absolute().top(0).left(0).size_full().flex().flex_row().children(cells))
    .children(links.flatMap(l => {
      if (straight(l)) return [div().absolute().top(0).bottom(0).left(PANEL_PAD - GAP_L).w(T).bg(col(l))];
      // The bend alone, then a run placed like the others: at a fractional scale a bend's lower edge can round a pixel off.
      // Pieces overlap by 1 px, so rounding leaves no gap either.
      const near = (el, px) => l.side ? el.right(px) : el.left(px), x = l.out - T / 2;
      const bend = near(div().absolute().top(0).h(at(l) + T).w(3 * R), 0).border_b(T).border_color(col(l)); // cut to R: a narrower one would lose its radius
      return [near(div().absolute().top(0).h(at(l) + T).w(R).overflow_hidden(), x)
        .child(l.side ? bend.border_r(T).rounded_br(R) : bend.border_l(T).rounded_bl(R)),
        near(div().absolute().top(at(l)).h(T).w(l.reach - x - R + 2), x + R - 1).bg(col(l))];
    }));
}

// The card outline for a pinned agent: its first emulator's colour.
export const pinColor = (plan, address) => plan?.colorOf?.[address] ? slotColor(plan.colorOf[address]) : null;
