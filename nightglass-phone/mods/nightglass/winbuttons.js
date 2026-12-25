// nightglass: the window buttons (the title row's right end; the sidebar's own row in a layout without a title row).
import { h_flex } from "gpui-base";
import { run, window } from "herdr";
import { C, ico, stop, layoutOption } from "./lib.js";

const BUTTONS = [
  ["tn-win-min", "win-min", "window.minimize"],
  ["tn-win-max", "win-max", "window.maximize"],
  ["tn-win-close", "win-close", "window.close"],
];

// Which ones to draw. window().buttons: the app leaves all three to the layout. On Linux it is also false when the
// desktop answers that it decorates the window itself. Tiling ones (Hyprland, Sway, River) answer that and then draw no
// buttons, so there the row has close alone: they have no use for the other two. This goes by the answer, not by the
// desktop's name. A desktop that does draw a bar of its own would show a second close: the layout option
// "close_button" (Settings > Look) turns this one off. An app or a layout without the option leaves it on.
function shownButtons() {
  const w = window();
  if (w?.buttons) return BUTTONS;
  if (w?.platform === "linux" && w.titlebar === "none" && layoutOption("close_button") !== false) return BUTTONS.slice(-1);
  return [];
}

// Each stops its left press, so pressing one never drags the window. An empty list where there is nothing to draw.
// Close turns red under the pointer, with a glyph that reads on red: a second face over the plain one, shown by its own
// hover style. (An on_hover flag can miss the pointer leaving after a press or a key, and left that glyph on no red.)
export const windowButtons = (size) => shownButtons().map(([id, icon, command]) => {
  const face = (el, color) => el.flex_none().justify_center().items_center().rounded(8).child(ico(icon, 12, color));
  const close = command === "window.close";
  return face(h_flex().id(id).relative().w(size).h(size), C.muted).cursor_pointer()
    .when(!close, el => el.hover(s => s.bg(C.raised)))
    .when(close, el => el.child(face(h_flex().id(`${id}-hot`).absolute().top(0).left(0).size_full(), C.ink)
      .bg(C.red).opacity(0).hover(s => s.opacity(1))))
    .on_mouse_down("left", stop).on_click(() => run(command));
});
