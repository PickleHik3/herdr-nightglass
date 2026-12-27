// nightglass-phone: the detail view (Concept B "Inbox", design/PhoneConcepts.html: detail). "Open" on a card, or a tap on
// any agent row, focuses that terminal and swaps the inbox block for the detail blocks: the slim bar (dbar role: Back,
// agent name (and a phone glyph while it holds an emulator), address, keyboard (message box on / off), Files / Changes), the terminal at full height (layout node "term", the shown tab) and the composer
// (composer.js, bound to that terminal). Files / Changes open a sheet under the terminal (layout column "sheet": this
// mod's head (sheet role) over the app's own `files` / `changes` blocks in the stack "sheet-body"). Back returns to the inbox.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { run, shared, setShared } from "herdr";
import { C, MONO, CLEAR, alpha, ico, prog, mark, machineColor } from "./lib.js";
import { snapshot, short } from "./data.js";
import { pico, detailAddress, setViewState, sheetShown, setSheet, DETAIL_IDS, dismissRows, needsRows } from "./phone.js";
import { openComposer, closeComposer, targetTerminal } from "./composer.js";
import { EMU_LIVE_KEY, emuLive } from "./emuzoom.js";
import { zoomDockTab } from "./emudock.js";

// ---- acting on a row (copy of the desktop sidebar's focusRow) ----
export function focusRow(r) {
  if (r.agent) return run("agent.focus", { terminal: r.address });
  if (!r.spaceActive) run("space.select", { id: r.space });
  if (!r.spaceActive || !r.tabActive) run("tab.select", { id: r.tab });
  run("pane.focus", { terminal: r.address });
}

// Open a terminal in the detail view. Opening a finished agent counts as seeing it (it leaves the queue).
export function openDetail(r) {
  if (r.agent && r.kind === "done") dismissRows([r]);
  focusRow(r);
  setViewState({ view: "detail", address: r.address });
  zoomDockTab(); // the agent's pane alone over an emulator dock, before the detail first draws (emudock.js)
  // the message box follows the keyboard button's last choice (shown unless it was turned off)
  if (kbOn()) openComposer(r.address); else closeComposer();
  // show the detail first, then hide the inbox: the column is never empty in between
  for (const id of DETAIL_IDS) if (id !== "composer" || kbOn()) run("layout.show", { id });
  if (!kbOn()) run("layout.hide", { id: "composer" });
  run("layout.hide", { id: "inbox" });
}
// The keyboard button in the slim bar: the message box under the terminal, on or off, remembered (shared, default on).
const KB_KEY = "nightglass-phone.composerOn";
export const kbOn = () => shared(KB_KEY) !== false;
function setKb(on, addr) {
  setShared(KB_KEY, on);
  if (on && addr) { openComposer(addr); run("layout.show", { id: "composer" }); }
  else { closeComposer(); run("layout.hide", { id: "composer" }); }
}
// Back (and the load: `init` also hides blocks a crashed run or the saved layout left shown).
export function showInbox(init) {
  setViewState({ view: "inbox", address: null });
  closeComposer();
  setSheet(null);
  run("layout.show", { id: "inbox" });
  for (const id of DETAIL_IDS) run("layout.hide", { id });
  if (init) run("layout.hide", { id: "sheet" });
}

const roundBtn = (id, icon, on, onClick) => h_flex().id(id).size(40).flex_none().relative().justify_center().items_center().rounded(20)
  .bg(on ? C.accent : C.raised).cursor_pointer().on_click(onClick).child(icon);
const mdot = (key) => div().size(8).flex_none().rounded(4).bg(machineColor(key)).border(2).border_color(alpha(machineColor(key), 0.25));

// ---- the slim bar ----
export function renderDbar(view) {
  const snap = snapshot();
  const addr = detailAddress() ?? targetTerminal();
  const r = snap.rows.find(x => x.address === addr) ?? null;
  const n = needsRows(snap, null).length;
  const sheet = sheetShown();
  const changes = shared("nightglass-phone.changes") ?? 0;
  const toggle = (which) => (_e, cx) => { setSheet(sheet === which ? null : which); cx.notify(); };
  return h_flex().id("tnp-dbar").size_full().px(8).child(
    h_flex().w_full().h_full().pl(6).pr(6).gap(8).items_center().rounded(16).bg(C.glass).border(1).border_color(C.rim).shadow_md()
      .child(h_flex().id("tnp-back").h(40).flex_none().pl(4).pr(10).gap(2).items_center().rounded(20).bg(C.raised).cursor_pointer()
        .on_click((_e, cx) => { showInbox(false); cx.notify(); })
        .child(pico("chevron-left", 20, C.fg))
        .child(div().font_medium().text_color(C.fg).child("Inbox"))
        .when(n > 0, el => el.child(h_flex().ml(6).h(18).min_w(18).px(5).justify_center().items_center().rounded(9).bg(C.red)
          .font_family(MONO).text_size(10.5).font_semibold().text_color(C.ink).child(String(n)))))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(h_flex().min_w(0).gap(6).items_center()
          .when(!!r, el => el.child(prog(r.program, 14, C.muted)))
          .child(div().min_w(0).truncate().font_semibold().text_color(C.fg).child(r?.title ?? (addr ? short(addr) : "No terminal")))
          // A live emulator leased by this agent (emudock.js keeps the list): the phone glyph, as on the desktop's rows.
          .when(emuLive(shared(EMU_LIVE_KEY), addr), el => el.child(ico("phone", 14, C.teal))))
        .when(!!r, el => el.child(h_flex().min_w(0).gap(6).items_center()
          .child(mdot(r.machine))
          .child(div().min_w(0).truncate().font_family(MONO).text_size(10.5).text_color(C.muted)
            .child([r.machineName, r.short, r.branch].filter(Boolean).join(" · "))))))
      .when(!!r, el => el.child(mark(r.kind, 14)))
      .child(roundBtn("tnp-kb", pico("keyboard", 18, kbOn() ? C.ink : C.fg), kbOn(), (_e, cx) => { setKb(!kbOn(), addr); cx.notify(); }))
      .child(roundBtn("tnp-files", ico("folder", 18, sheet === "files" ? C.ink : C.fg), sheet === "files", toggle("files")))
      .child(roundBtn("tnp-changes", ico("changes", 18, sheet === "changes" ? C.ink : C.fg), sheet === "changes", toggle("changes"))
        .when(changes > 0 && sheet !== "changes", el => el.child(div().absolute().top(4).right(3).size(11).rounded(6).bg(C.amber).border(2).border_color(C.glassSolid)))));
}

// ---- the sheet's head: Files | Changes (n), close ----
export function renderSheetHead() {
  const sheet = sheetShown() ?? "files";
  const changes = shared("nightglass-phone.changes") ?? 0;
  const seg = (id, which, icon, label, count) => h_flex().id(id).flex_1().min_w(0).h(40).gap(6).justify_center().items_center().rounded(11)
    .bg(sheet === which ? C.raisedHi : CLEAR).when(sheet === which, el => el.shadow_md())
    .font_medium().text_color(sheet === which ? C.fg : C.muted).cursor_pointer()
    .on_click((_e, cx) => { setSheet(which); cx.notify(); })
    .child(ico(icon, 15, sheet === which ? C.fg : C.muted)).child(div().child(label))
    .when(count != null, el => el.child(div().px(6).rounded(8).bg(C.raised).font_family(MONO).text_size(10.5).text_color(C.fg).child(String(count))));
  return h_flex().id("tnp-sheethead").size_full().pb(6).gap(8).items_center()
    .child(h_flex().flex_1().min_w(0).h(46).p(3).rounded(14).bg(C.well).border(1).border_color(C.rim)
      .child(seg("tnp-sheet-files", "files", "folder", "Files", null))
      .child(seg("tnp-sheet-changes", "changes", "changes", "Changes", changes)))
    .child(roundBtn("tnp-sheet-close", ico("win-close", 12, C.fg), false, (_e, cx) => { setSheet(null); cx.notify(); }));
}
