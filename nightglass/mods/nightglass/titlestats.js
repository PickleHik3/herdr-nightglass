// nightglass: the open machine's CPU, memory and disk and the AI usage rings in the title row, beside the window buttons.
// They stand there while the Board shows and the sidebar, whose dock has them otherwise, is a rail or hidden.
// The title row reads the stats itself then (main.js pollStats): the sidebar reads none as a rail, and a hidden block's
// timers stop. The usage comes from the sidebar's own reading, or from here while it is hidden.
import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { layout, settings } from "./live.js";
import { C, MONO, dur, ico, level, findNode, ring } from "./lib.js";
import { snapshot, LOCAL, statsMachine, upText, mname } from "./data.js";
import { boardShown } from "./board.js";
import { usageMachine, usageData, usageSpend, ringColors, resetIn, toolIcon } from "./header.js";

const zoom = () => Number(settings()?.zoom) || 1;
const sidebar = () => findNode(layout(), "sidebar");
export const sidebarHidden = () => !!sidebar()?.hidden;
// As sidebar.js draws it: under 160 px on the screen it is a rail. Its size is unset until it is first dragged or folded.
export const sidebarSmall = () => { const n = sidebar(); return !!n && (!!n.hidden || (n.size?.px ?? 264) * zoom() < 160); };
export const titleStatsShown = () => boardShown() && sidebarSmall();

const RING = 18, H = 26, GAP = 6, PAD = 9, BAR = 36, SEP = 13;
const wellW = (n) => 2 * PAD + 16 + n * (RING + 5) + 2;
const LABEL = { CPU: 24, Memory: 44, Disk: 24 }, VALUE = 27;
// What fits in `room` px (the row without the title, its gaps and the window buttons): the stats lose their bars first,
// then the machine's name, then the spend goes, then the stats, then the rings. `rings`: accounts per tool; `spend`: the
// spend's text, or null.
export function titlePlan(room, { rings = [], spend = null, name = "" }) {
  const spendW = (bars) => spend ? 2 * PAD + 20 + 6 + (bars ? BAR + 6 : 0) + Math.ceil(spend.length * 6.4) + GAP : 0;
  const usage = rings.reduce((w, n) => w + wellW(n) + GAP, 0);
  const statsW = (bars, named) => 2 * PAD + 12 + (named ? 6 + Math.min(110, Math.ceil(name.length * 6.4)) : 0)
    + Object.values(LABEL).reduce((w, l) => w + SEP + l + 6 + (bars ? BAR + 6 : 0) + VALUE, 0) + GAP;
  for (const [stats, bars, named, spent] of [[1, 1, 1, 1], [1, 0, 1, 1], [1, 0, 0, 1], [1, 0, 0, 0], [0, 0, 0, 0]])
    if ((stats ? statsW(bars, named) : 0) + usage + (spent ? spendW(bars) : 0) <= room) return { stats: !!stats, bars: !!bars, named: !!named, rings: true, spend: !!(spent && spend) };
  return { stats: false, bars: false, named: false, rings: false, spend: false };
}

const mono = (text, color, w) => div().when(!!w, el => el.w(w)).flex_none().text_right().whitespace_nowrap().font_family(MONO).text_size(10.5).text_color(color).child(text);
const label = (text) => div().flex_none().whitespace_nowrap().text_size(11).text_color(C.muted).child(text);
const item = (name, pct, text, bars, w) => h_flex().flex_none().gap(6).items_center().child(label(name))
  .when(bars, el => el.child(div().w(BAR).h(4).flex_none().rounded(2).bg(C.raisedHi).overflow_hidden()
    .when(pct != null, e => e.child(div().h(4).rounded(2).w(`${Math.max(3, Math.min(100, pct))}%`).bg(level(pct, C.fg))))))
  .child(mono(text, level(pct ?? 0, C.fg), w));
const well = (id, tip) => h_flex().id(id).h(H).flex_none().px(PAD).items_center().rounded(9).bg(C.well).tooltip(tip);

function statsTip(m, st) {
  const d = st?.data;
  if (!d) return m.offline ? `${m.name} is unreachable` : st?.fail ? `${m.name}: stats unavailable` : `${m.name}: reading…`;
  return [[m.name, m.offline ? `stale · ${dur(Date.now() - (st.at ?? Date.now()))}` : upText(d.up)].filter(Boolean).join(" · "),
    `CPU ${d.cpu == null ? "–" : `${d.cpu}%`} of ${d.cores} cores`, `Memory ${d.memText}`,
    `Disk ${d.diskFree >= 100 ? Math.round(d.diskFree) : d.diskFree.toFixed(1)} GB free`].join("\n");
}
function statsWell(m, st, plan) {
  const d = st?.data, pct = (v) => v == null ? "–" : `${v}%`;
  const disk = d && d.diskTotal > 0 ? Math.round(100 - d.diskFree / d.diskTotal * 100) : d ? 0 : null;
  return well("tn-tb-stats", statsTip(m, st)).gap(SEP).opacity(m.offline ? 0.6 : 1)
    .child(h_flex().flex_none().gap(6).items_center().child(ico(m.key === LOCAL ? "monitor" : "server", 12, C.muted))
      .when(plan.named, el => el.child(div().max_w(110).truncate().text_size(11.5).font_medium().text_color(C.fg).child(m.name))))
    .children([["CPU", d?.cpu ?? null], ["Memory", d?.memPct ?? null], ["Disk", disk]].map(([k, v]) => item(k, v, pct(v), plan.bars, VALUE)));
}
const usageTip = (rows, um, stale) => [`AI usage on ${mname(um)}${stale ? " · stale" : ""}`, ...rows.map(r => {
  const part = (n, p, at) => p == null ? null : `${n} ${Math.round(p)}%${resetIn(at) ? ` (resets in ${resetIn(at)})` : ""}`;
  return `${r.name}: ${r.note || [part("week", r.week, r.weekAt), part("5 hours", r.five, r.fiveAt)].filter(Boolean).join(", ")}`;
})].join("\n");

// The elements for the title row, `w` px wide with `buttons` window buttons; none when they don't belong there.
// The presses go through: the row drags the window with them too.
export function titleStats(view, w, buttons) {
  if (!titleStatsShown()) return [];
  const snap = snapshot();
  view.openState = undefined; // the sidebar's choice of machine (localStorage), which may have changed since
  const m = statsMachine(snap, view.openKey(snap));
  const um = usageMachine(), use = usageData(um), spend = use && usageSpend(use.u);
  const plan = titlePlan((w || 900) - 60 - 40 - buttons * 34, { rings: (use?.groups ?? []).map(g => g.rows.length), spend: spend?.text ?? null, name: m?.name ?? "" });
  return [
    ...(m && plan.stats ? [statsWell(m, view.stats?.[m.key], plan)] : []),
    ...(use && plan.rings ? use.groups.map(g => well(`tn-tb-use-${g.tool}`, usageTip(g.rows, um, use.u.stale)).gap(8).opacity(use.u.stale ? 0.6 : 1)
      .child(toolIcon(g.tool, 16)).child(h_flex().flex_none().gap(5).items_center().children(g.rows.map(r => ring(RING, r.week, r.five, ...ringColors(r)))))) : []),
    ...(spend && plan.spend ? [well("tn-tb-spend", spend.tip).opacity(spend.stale ? 0.6 : 1).child(item(spend.label, spend.pct, spend.text, plan.bars))] : []),
  ];
}
