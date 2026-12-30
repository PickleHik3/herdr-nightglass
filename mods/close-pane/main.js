// close-pane: Herdr's pane.close, asking first when a busy agent is in the pane.
// Bind it in keys.json: "ctrl-shift-x": "mod.open:close-pane". It opens as a 1 px popup, hands the focused pane to the
// nightglass mod (role "close", mods/nightglass/closeask.js), which closes it or asks, and goes. A key can't give a mod
// arguments, so close-tab is the same for tab.close. Needs mods/nightglass, whatever layout shows.
import { View, div } from "gpui-kit";
import { props, openOverlay, closeOverlay, checking, focused } from "herdr";

export default class ClosePane extends View {
  init() {
    if (checking()) return;
    const at = focused(), overlay = props()?.overlay;
    if (overlay) closeOverlay(overlay);
    if (at?.pane) openOverlay({ mod: "nightglass", kind: "popup", width: 1, height: 1, props: { role: "close", target: { pane: at.pane } } });
  }
  render() { return div(); }
}
