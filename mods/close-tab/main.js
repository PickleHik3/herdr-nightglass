// close-tab: Herdr's tab.close, asking first when a busy agent is in one of the tab's panes.
// Bind it in keys.json: "ctrl-shift-w": "mod.open:close-tab". The rest is as in mods/close-pane.
import { View, div } from "gpui-kit";
import { props, openOverlay, closeOverlay, checking, focused } from "herdr";

export default class CloseTab extends View {
  init() {
    if (checking()) return;
    const at = focused(), overlay = props()?.overlay;
    if (overlay) closeOverlay(overlay);
    if (at?.tab) openOverlay({ mod: "nightglass", kind: "popup", width: 1, height: 1, props: { role: "close", target: { tab: at.tab } } });
  }
  render() { return div(); }
}
