// nightglass: the Android devices (devices.js) on screen: the phone button in the sidebar's bottom row, the list it opens,
// and the time left under an emulator's screen on the Board.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { run, exec, machines, openOverlay, closeOverlay, props, shared, setShared } from "herdr";
import { C, MONO, CLEAR, ico, stop, machineColor, setPressed, getPressed } from "./lib.js";
import { snapshot, short, LOCAL } from "./data.js";
import { DEVICES_KEY, leaseMachine, useLeaseMachine, androidOnly, hasAndroid, spanText, nameOf } from "./leases.js";
import { deviceNote, isUnused, parseRun, RUN_SCRIPT, BAN_SCRIPT, BANS_KEY, banDone, isBanned } from "./devices.js";
import { showTerminals } from "./seam.js";

const RUN_KEY = "nightglass.devices.run", RUN_MS = 60000; // { at, map }: what `ad devices` said, asked again after this
const W = 330, PAD = 8, HEAD = 26, ROW = 44, MAX = 520;
const heightOf = (n) => Math.min(MAX, 2 * PAD + HEAD + Math.max(1, n) * ROW);

// What the list is of: devices, or screens of any kind (leases.js).
const listTitle = () => androidOnly() ? "Android devices" : "Screens";
const listIcon = () => androidOnly() ? "phone" : "monitor";
const ERR_MS = 8000; // how long a ban that failed says so

// How many are leased, amber while one of them is not in use. Nothing without the lease machine.
export function devicesBtn(w, h, compact) {
  const list = shared(DEVICES_KEY);
  if (!Array.isArray(list)) return [];
  const leased = list.filter(d => d.leased), unused = leased.filter(isUnused).length;
  const now = Date.now(), banned = list.filter(d => isBanned(d, shared(BANS_KEY), now)).length;
  const tip = `${listTitle()}: ${leased.length} of ${list.length} leased${unused ? `, ${unused} not in use` : ""}${banned ? `, ${banned} banned` : ""}`;
  const color = unused ? C.amber : C.muted, height = heightOf(list.length);
  const badge = compact && w >= 32; // a narrower button has no room for it: its icon takes the colour
  return [h_flex().id("tn-devices").h(h).min_w(w).px(leased.length && !compact ? 7 : 0).gap(5).flex_none().relative().justify_center().items_center().rounded(9)
    .bg(CLEAR).cursor_pointer().hover(s => s.bg(C.raised)).tooltip(tip)
    // The list opens above the button, which is at the window's bottom.
    .on_mouse_down("left", (e, cx) => {
      cx.stop_propagation();
      setPressed(e?.local_position ? { x: Math.max(8, Math.round(e.position.x - e.local_position.x)), y: Math.max(8, Math.round(e.position.y - e.local_position.y - height - 6)) } : "pointer");
    })
    .on_click(() => openOverlay({ mod: "nightglass", kind: "popup", frame: "none", width: W, height, at: getPressed(), props: { role: "devices", h: height } }))
    .child(ico(listIcon(), 13, compact && !badge ? color : C.muted))
    .when(leased.length > 0 && !compact, el => el.child(div().font_family(MONO).text_size(10.5).text_color(color).child(String(leased.length))))
    .when(leased.length > 0 && badge, el => el.child(div().absolute().top(1).right(1).px(4).rounded(5).bg(C.raised).font_family(MONO).text_size(9.5).text_color(color).child(String(leased.length))))];
}

// Whether the free emulators on other machines run: only their hosts know, so it is asked when the list opens, and
// again every RUN_MS while it stays open.
export function loadRun(view, cx) {
  const list = shared(DEVICES_KEY), last = shared(RUN_KEY);
  if (!Array.isArray(list) || !list.some(d => !d.leased && !d.phone && !d.view && d.up == null)) return;
  if (view.asking || Date.now() - Math.max(last?.at ?? 0, view.askedAt ?? 0) < RUN_MS) return;
  if (!hasAndroid() || !useLeaseMachine(machines())) return;
  view.asking = true;
  view.askedAt = Date.now(); // a failed answer waits as long as a good one
  cx.spawn(async (cx) => {
    let r = null;
    try { r = await exec("sh", ["-c", RUN_SCRIPT], { on: leaseMachine(), timeout: 30000 }); } catch { r = null; }
    if (r?.code === 0) setShared(RUN_KEY, { at: Date.now(), map: parseRun(r.stdout) });
    view.asking = false;
    cx.notify();
  });
}

// Bans a device for agents, or allows it again. The glyph turns at the click, and back when `ad` could not do it.
function setBan(view, d, ban, cx) {
  view.banning ??= new Set();
  if (view.banning.has(d.name) || !useLeaseMachine(machines())) return;
  view.banning.add(d.name);
  view.banErr = null;
  const last = shared(BANS_KEY)?.[d.name] ?? null; // a click just before may still wait for its read
  const say = (v) => { const all = { ...shared(BANS_KEY) }; if (v) all[d.name] = v; else delete all[d.name]; setShared(BANS_KEY, all); };
  say({ banned: ban, at: Date.now() });
  cx.notify();
  cx.spawn(async (cx) => {
    let r = null;
    try { r = await exec("sh", ["-c", BAN_SCRIPT, "sh", d.name, ban ? "ban" : "allow"], { on: leaseMachine(), timeout: 10000 }); } catch { r = null; }
    if (banDone(r, ban)) say({ banned: ban, at: Date.now() });
    else {
      say(last);
      view.banErr = { name: d.name, at: Date.now(), text: `could not ${ban ? "ban" : "allow"} it: ${String(r?.stderr ?? "").trim().split("\n").pop().replace(/^ad: /, "") || `no answer from ${leaseMachine() ?? "this computer"}`}` };
    }
    view.banning.delete(d.name);
    cx.notify();
  });
}

export function renderDevicesPopup(view) {
  const p = props(), list = shared(DEVICES_KEY), now = Date.now(), h = p.h ?? heightOf(6);
  const ran = shared(RUN_KEY), map = ran && now - ran.at < 2 * RUN_MS ? ran.map : {};
  const rows = Array.isArray(list) ? list : [], snap = snapshot(), bans = shared(BANS_KEY);
  const err = view.banErr && now - view.banErr.at < ERR_MS ? view.banErr : null;
  const row = (d) => {
    const r = d.address ? snap.rows.find(x => x.address === d.address) : null;
    const unused = isUnused(d), banned = isBanned(d, bans, now), failed = err?.name === d.name;
    const note = failed ? err.text : [banned && d.leased ? "banned" : null, deviceNote(d, now, map[d.name] ?? (view.asking ? "checking…" : ""))].filter(Boolean).join(" · ");
    return h_flex().id(`tn-dev-${d.name}`).w_full().h(ROW).flex_none().px(8).gap(10).items_center().rounded(8)
      .when(!!r, el => el.cursor_pointer().hover(s => s.bg(C.raised)).tooltip(`Open ${r.title}`)
        .on_click(() => { closeOverlay(p.overlay); run("agent.focus", { terminal: d.address }); showTerminals(); }))
      .child(v_flex().h(34).flex_none().pt(5).child(div().size(8).rounded(4).when(d.leased, el => el.bg(unused ? C.amber : C.green))
        .when(!d.leased, el => el.border(1.5).border_color(C.idle))))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(h_flex().w_full().h(18).gap(8).items_center()
          .child(div().min_w(0).truncate().font_family(MONO).text_size(11.5).text_color(banned ? C.muted : C.fg).child(nameOf(d.name)))
          .when(!!d.address, el => el.child(div().flex_none().px(5).rounded(4).bg(machineColor(r?.machine ?? LOCAL)).font_family(MONO).text_size(10).font_medium().text_color(C.ink).child(short(d.address))))
          .child(div().flex_1().min_w(0).h(1))
          .child(div().flex_none().font_family(MONO).text_size(11).text_color(d.leased ? C.fg : C.muted).child(d.leased ? `${spanText(d.endsAt - now)} left` : banned ? "banned" : "free")))
        .child(div().w_full().h(16).truncate().text_size(11).text_color(failed ? C.red : unused ? C.amber : C.muted).child(note)))
      // Whether agents may use it: a click bans the emulator, or allows it again. A phone or another view has an empty place there.
      .child(d.phone || d.view ? div().w(24).flex_none() : h_flex().id(`tn-ban-${d.name}`).size(24).flex_none().justify_center().items_center().rounded(6)
        .cursor_pointer().hover(s => s.bg(C.raisedHi)).tooltip(failed ? note : banned ? "Banned for agents. Click to allow" : "Agents may use it. Click to ban")
        .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); setBan(view, d, !banned, cx); })
        .child(ico(banned ? "ban" : "check-circle", 14, banned ? C.red : C.green)));
  };
  return v_flex().id("tn-devpop").w_full().h(h).bg(C.glass).rounded(14).border(1).border_color(C.rim).shadow_xl().overflow_hidden().p(PAD - 1)
    .child(h_flex().w_full().h(HEAD).flex_none().px(8).items_center().text_size(12).font_semibold().text_color(C.fg).child(listTitle()))
    .child(v_flex().id("tn-devlist").w_full().flex_1().min_h(0).overflow_y_scrollbar()
      .children(rows.map(row))
      .when(!rows.length, el => el.child(div().px(8).py(6).text_size(12).text_color(C.muted).child(`Can't read the ${androidOnly() ? "devices" : "screens"} on ${leaseMachine() ?? "this computer"}`))));
}

// Under a phone on the Board: the time left, after how long it has not been used. An empty row until it is known.
export function leasePill(d, height) {
  const row = h_flex().h(height).max_w_full().flex_none().items_center().justify_center();
  if (!d?.leased) return row;
  const now = Date.now();
  return row.child(h_flex().h(height).min_w(0).px(9).gap(5).items_center().rounded(height / 2).bg(C.raised).overflow_hidden().text_size(11).text_color(C.muted)
    .when(isUnused(d), el => el.child(div().min_w(0).truncate().text_color(C.amber).child(`${d.gone ? "session ended" : `idle ${spanText(now - d.idleAt)}`} ·`)))
    .child(div().flex_none().font_medium().text_color(C.fg).child(spanText(d.endsAt - now))).child(div().flex_none().child("left")));
}
