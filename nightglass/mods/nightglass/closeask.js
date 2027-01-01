// nightglass: asks before a pane or tab with a busy agent in it closes. Herdr's own pane.close and tab.close end the
// terminals at once (only a space, or a tab that is the last of its space, is asked about), and a mod can't step in
// between: so everything here that closes goes through requestClose(): the sidebar row's x, the pane menu below (which
// takes the place of Herdr's `menu`, whose Close pane doesn't ask) and the keys (mods close-pane and close-tab, which
// open this mod with the role "close").
// Without an agent, or with idle and finished ones only, it closes at once.
// Straight from "herdr", not live.js: it reads each thing once.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { run, props, openOverlay, closeOverlay, panes, spaces, terminals, theme, shared, setShared } from "herdr";
import { C, MONO, alpha, mix, mark, prog, bindingOf } from "./lib.js";
import { short, paneTitle } from "./data.js";

// The dialog on screen (its overlay id): a second press replaces it, so two never lie on each other.
export const ASK_KEY = "nightglass.closeAsk";
const ROWS = 5, ROW_H = 34, W = 440;

// An agent: a terminal whose program reports a status. Not a plain shell: a report can outlast the agent that sent it.
export const isAgent = (p) => !!p?.terminal && p.status != null && p.program?.shell !== true;
// Asked about: one that works, or waits for the person in the middle of its work. Idle and finished ones are not (the
// user's call, 2026-12-30).
export const isBusy = (p) => isAgent(p) && (p.status === "working" || p.status === "blocked");
const busyFirst = (list) => [...list.filter(isBusy), ...list.filter(p => !isBusy(p))];
const asPane = (t) => ({ terminal: t.address, status: t.status ?? null, program: t.program, title: t.title, name: null });
// The terminals started from these (`hc run`), and from those in turn: core ends them with their parent, and nothing but
// this shows the ones without a pane. One started with --outlive-parent stays; terminals() doesn't say which, so it counts too.
function helpers(ids, terms) {
  const seen = new Set(ids), out = [];
  for (const id of seen) for (const t of terms) { // the set grows as it goes: helpers of helpers
    if (t.parent !== id || t.state === "finished" || seen.has(t.address)) continue;
    seen.add(t.address);
    out.push(asPane(t));
  }
  return out;
}
const ends = (list, terms) => busyFirst([...list, ...helpers(list.map(p => p.terminal).filter(Boolean), terms)].filter(isAgent));

// What closing `target` ({ pane }, { tab } or { terminal }, a terminal without a pane) takes: the command, and the agents
// it ends (the busy ones first), and whether to `ask`. null: nothing there to close. Herdr asks by itself before the last
// pane or tab of a space goes, as the space goes with it: when this question was asked (`asked`: the dialog, where the agent
// may have finished meanwhile) it says so and Herdr's is skipped (`confirmed`, which pane.close lacks).
export function closing(target, all, sps, terms, asked = false) {
  if (target.tab) {
    const own = all.filter(p => p.tab === target.tab), sp = sps.find(s => (s.tabs ?? []).some(t => t.id === target.tab));
    if (!sp && !own.length) return null;
    const agents = ends(own, terms), last = sp?.tabs.length === 1, ask = asked || agents.some(isBusy);
    return { what: "tab", agents, ask, space: last ? sp.name : null, command: ["tab.close", ask ? { id: target.tab, confirmed: true } : { id: target.tab }] };
  }
  if (target.pane) {
    const p = all.find(x => x.pane === target.pane);
    if (!p) return null;
    const sp = sps.find(s => (s.tabs ?? []).some(t => t.id === p.tab));
    const agents = ends([p], terms), ask = asked || agents.some(isBusy), last = ask && sp?.tabs.length === 1 && all.filter(x => x.tab === p.tab).length === 1;
    return { what: "pane", agents, ask, space: last ? sp.name : null,
      command: last ? ["tab.close", { id: p.tab, confirmed: true }] : ["pane.close", { pane: p.pane }] };
  }
  const t = target.terminal && terms.find(x => x.address === target.terminal);
  if (!t) return null;
  const agents = ends([asPane(t)], terms);
  return { what: "terminal", agents, ask: asked || agents.some(isBusy), space: null, command: ["terminal.kill", { terminal: t.address }] };
}

export function requestClose(target) {
  const c = closing(target, panes(), spaces(), terminals());
  if (!c) return;
  if (!c.ask) { run(...c.command); return; }
  const open = shared(ASK_KEY);
  if (open) closeOverlay(open);
  const n = Math.min(c.agents.length, ROWS), more = c.agents.length > ROWS;
  setShared(ASK_KEY, openOverlay({ mod: "nightglass", kind: "dialog", width: W, height: 164 + n * ROW_H + (more ? 20 : 0), props: { role: "closeask", target } }));
}

// ---- the dialog ----
const SAYS = { working: "working", blocked: "waiting for you", done: "finished", idle: "idle" };
const DOES = { working: "is still working", blocked: "is waiting for you", done: "has finished", idle: "is idle" };
const COLOR = { working: "green", blocked: "red", done: "green", idle: "muted" };
const kindOf = (status) => status === "blocked" ? "waiting" : status;

// Two lines, one sentence each: a line that wraps would push the rows onto the buttons (the dialog's height is fixed).
export function sentences(c) {
  const n = c.agents.length, one = c.agents[0];
  const who = n === 1 ? `${one.program?.name ?? "The agent"} ${DOES[one.status] ?? "is open"} in this ${c.what}.` : `${n} agents are open in this ${c.what}.`;
  return [who, `Closing it ends ${n === 1 ? "the agent" : "them all"}${c.space ? ` and closes the space “${c.space}”` : ""}.`];
}

export function askKeys(view, e, cx) {
  if (e.key === "enter") answer(view, true);
  else if (e.key === "escape") answer(view, false);
  else return;
  cx.stop_propagation();
}
function answer(view, yes) {
  if (view.answered) return; // Enter held down: once
  view.answered = true;
  const p = props(), c = yes ? closing(p.target, panes(), spaces(), terminals(), true) : null;
  closeOverlay(p.overlay);
  if (c) run(...c.command); // null: it closed meanwhile
}

export function renderCloseAsk(view) {
  const t = theme(), c = closing(props().target, panes(), spaces(), terminals(), true);
  const button = (id, label, key, bg, fg, edge, yes) => h_flex().id(id).h(32).px(14).gap(8).items_center().rounded(8).border(1).border_color(edge).bg(bg)
    .text_color(fg).text_size(12.5).cursor_pointer().hover(s => s.opacity(0.88)).on_click(() => answer(view, yes))
    .child(div().font_medium().child(label)).child(div().text_size(10.5).opacity(0.7).child(key));
  const red = mix("#000000", C.red, 0.22); // the white label reads at 4.5:1 on it
  const body = v_flex().id("tn-closeask").track_focus(view.handle).on_key_down((e, cx) => askKeys(view, e, cx))
    .size_full().p(18).gap(10).bg(t.popover);
  const foot = (yes) => h_flex().w_full().flex_none().justify_end().gap(8)
    .child(button("tn-ca-no", "Cancel", "Esc", C.raised, C.fg, C.rim, false))
    .when(!!yes, el => el.child(button("tn-ca-yes", yes, "Enter", red, "#ffffff", red, true)));
  if (!c) return body.child(div().flex_1().text_color(C.muted).child("It has closed.")).child(foot(null));
  const list = c.agents.slice(0, ROWS), rest = c.agents.length - list.length;
  return body
    .child(div().flex_none().text_size(15).font_semibold().text_color(C.fg).child(`Close this ${c.what}?`))
    .child(v_flex().w_full().flex_none().children((c.agents.length ? sentences(c) : ["Its agent has ended."])
      .map(line => div().w_full().h(18).truncate().text_size(12.5).text_color(C.muted).child(line))))
    .child(v_flex().w_full().flex_1().min_h(0).gap(4)
      .children(list.map(p => h_flex().id(`tn-ca-${p.terminal}`).w_full().h(ROW_H - 4).flex_none().px(10).gap(8).items_center().rounded(8).bg(C.raised)
        .child(mark(kindOf(p.status))).child(prog(p.program, 13, C.muted))
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(C.fg).child(paneTitle(p)))
        .child(div().flex_none().text_size(11).text_color(C[COLOR[p.status]] ?? C.muted).child(SAYS[p.status] ?? ""))
        .child(div().flex_none().px(6).rounded(5).bg(alpha(C.fg, 0.08)).font_family(MONO).text_size(10.5).text_color(C.muted).child(short(p.terminal)))))
      .when(rest > 0, el => el.child(div().px(10).text_size(11).text_color(C.muted).child(`and ${rest} more`))))
    .child(foot(`Close ${c.what}`));
}

// ---- the pane menu ----
// The items of Herdr's own pane menu (mods/menu), in its look. Opened by a right-click on a terminal (the layout's
// `terminal_menu`), on a sidebar row, and by the pane header's "⋯". On a card of the Board (`card`) it has Rename and Close
// alone: a split or a zoom there would change a tab that is not on the screen.
export const openPaneMenu = (target, at = "pointer", card = false) => openOverlay({ mod: "nightglass", kind: "popup", width: card ? 180 : 220, height: card ? 82 : 260, at, props: { tab: "pane", target, card } });

export function menuItems(target, all, terms, card = false) {
  if (card) return all.some(p => p.pane === target.pane) ? [["Rename", "square-pen", "pane.rename", { pane: target.pane }], ["Close", "x", "pane.close", { pane: target.pane }]] : [];
  const term = terms.find(t => t.address === target.terminal), parent = term?.parent && terms.find(t => t.address === term.parent);
  const pane = target.pane, inTab = all.some(p => p.pane === pane); // a terminal shown outside a tab has no pane to act on
  return [
    ...(inTab ? [
      ["Rename", "square-pen", "pane.rename", { pane }],
      ["Split right", "panel-right", "pane.split", { direction: "right", pane }],
      ["Split down", "panel-bottom", "pane.split", { direction: "down", pane }],
      ["Zoom", "square", "pane.zoom", { pane }],
    ] : []),
    // Once they go to the program, Shift+right-click still opens this menu.
    ...(term ? [term.labels?.["herdr.right-click"] === "program"
      ? ["Use Herdr right-click menu", "terminal", "terminal.right_click", { terminal: term.address, to: "menu" }]
      : ["Send right-clicks to pane", "terminal", "terminal.right_click", { terminal: term.address, to: "program" }]] : []),
    ...(parent ? [[`Send back to ${parent.name || parent.address}`, "terminal", "terminal.park", { terminal: term.address }]] : []),
    ...(inTab ? [["Close pane", "x", "pane.close", { pane }]] : []),
  ];
}
const hint = (command, args) => command === "pane.close" ? bindingOf("mod.open:close-pane") || bindingOf(command)
  : bindingOf(command) || bindingOf(`${command}:${args.direction ?? args.to ?? ""}`);

export function renderPaneMenu(view) {
  const p = props(), t = theme(), list = menuItems(p.target ?? {}, panes(), terminals(), !!p.card);
  const choose = (i) => {
    const [, , command, args] = list[i] ?? [];
    if (!command) return;
    closeOverlay(p.overlay);
    if (command === "pane.close") requestClose(args); else run(command, args);
  };
  view.at ??= 0;
  return v_flex().id("tn-panemenu").track_focus(view.handle).w_full().min_h(0).p(5).bg(t.popover).text_size(12.8)
    .on_key_down((e, cx) => {
      if (e.key === "down") view.at = (view.at + 1) % list.length;
      else if (e.key === "up") view.at = (view.at + list.length - 1) % list.length;
      else if (e.key === "enter") choose(view.at);
      else if (e.key === "escape") closeOverlay(p.overlay);
      else return;
      cx.notify();
    })
    .children(list.map(([label, icon, command, args], i) => v_flex()
      .when(command === "pane.close" && i > 0, el => el.child(div().mx(7).my(4).h(1).bg(t.border)))
      .child(h_flex().id(`tn-pm-${i}`).h(31).px(8).gap(9).rounded(7).items_center().text_color(t.foreground)
        .when(i === view.at, el => el.bg(t.selected)).hover(s => s.bg(t.hover)).on_click(() => choose(i))
        .child(svg(`mods/workspace-chrome/${icon}.svg`).size(14).flex_none().text_color(t.muted))
        .child(div().flex_1().min_w(0).truncate().child(label))
        // A card's: no key, which would act on the focused pane.
        .child(div().flex_none().text_size(11).text_color(t.dim).child(p.card ? "" : hint(command, args))))));
}
