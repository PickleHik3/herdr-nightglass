// Tests for views that are no Android device (no Herdr needed): node scripts/check-views.mjs
//  - tools/view/nightglass-view: what it writes, read back by LEASE_SCRIPT and leases.js; whose view it is
//  - mods/nightglass-emu/picture-stream.sh: new pictures only, its target as an argument, its errors, how it ends
//  - the dock's width for a wide view
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, existsSync, readdirSync, utimesSync } from "node:fs";
import { spawnSync, spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LEASE_SCRIPT, parseLeases, liveLeases, leaseAddress, useViews, useLeaseMachine } from "../mods/nightglass-emu/leases.js";
import { layoutFor, frameH, bezel } from "../mods/nightglass-emu/fit.js";
import { SITE } from "./fixture-views.mjs";

let failed = 0;
const eq = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) console.log("ok  ", name); else { failed++; console.log("FAIL", name, "\n  got ", g, "\n  want", w); }
};
const root = new URL("..", import.meta.url).pathname, T = mkdtempSync(join(tmpdir(), "ng-views-"));
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const until = async (f, ms = 6000) => { const end = Date.now() + ms; while (!f() && Date.now() < end) await wait(50); return !!f(); };

{ // the tool, and what the app reads of it
  const home = join(T, "home"); mkdirSync(home);
  const env = (t) => ({ HOME: home, PATH: process.env.PATH, ...(t ? { HC_TERMINAL_ID: t, HC_TERMINAL_SOCKET: "/run/x/default.sock" } : {}) });
  const view = (t, ...a) => { const r = spawnSync("sh", [join(root, "tools/view/nightglass-view"), ...a], { env: env(t), encoding: "utf8" }); return r.status; };
  const live = () => { useViews(JSON.stringify({ views: { site: SITE } })); useLeaseMachine([{ name: null }]);
    return liveLeases(parseLeases(spawnSync("sh", ["-c", LEASE_SCRIPT], { env: env(), encoding: "utf8" }).stdout)).map(l => [l.slot, leaseAddress(l), l.target, l.purpose]); };
  eq("show: the app finds it, with its target", [view("t5", "show", "site", "http://localhost:3000/a?b=c", "--why", "the cart"), live()], [0, [["site", "t5", "http://localhost:3000/a?b=c", "the cart"]]]);
  const file = join(home, ".local/state/nightglass/views/site"), since = /^since=(\d+)$/m.exec(readFileSync(file, "utf8"))[1];
  writeFileSync(file, readFileSync(file, "utf8").replace(`since=${since}`, `since=${since - 500}`));
  view("t5", "show", "site", "http://localhost:3000/other\nterminal=t9");
  eq("shown again: another target at once, the same lease; a target is one line", [live()[0].slice(0, 3), readFileSync(file, "utf8").includes(`since=${since - 500}\n`)], [["site", "t5", "http://localhost:3000/other terminal=t9"], true]);
  eq("another agent can't take or hide it", [view("t6", "show", "site"), view("t6", "hide", "site"), live().length], [1, 1, 1]);
  eq("its own agent hides it", [view("t5", "hide", "site"), live()], [0, []]);
  eq("refused: no Herdr terminal, a name with a path, minutes that are none", [view(null, "show", "site"), view("t5", "show", "../site"), view("t5", "show", "site", "--for", "soon")], [1, 1, 1]);
}

{ // the pictures
  const setsid = spawnSync("sh", ["-c", "command -v setsid"], { encoding: "utf8" }).stdout.trim();
  const start = (name, cmd, target = "", every = "0.1") => {
    const dir = join(T, "frames", name);
    const p = spawn(setsid, ["-w", "sh", join(root, "mods/nightglass-emu/picture-stream.sh"), dir, cmd, target, "1280x800", every], { stdio: "ignore" });
    const done = new Promise(r => p.on("exit", r));
    const read = (f) => existsSync(join(dir, f)) ? readFileSync(join(dir, f), "latin1").trim() : null;
    return { dir, read, done, stop: () => { try { process.kill(-Number(read("pid")), "SIGTERM"); } catch { /* gone */ } } };
  };
  const src = join(T, "pic"), jpg = (s) => writeFileSync(src, Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(s)]));
  jpg("one");
  const a = start("a", `printf '%s|' "$@" > ${T}/args; cat ${src}`, `x"; touch ${T}/pwned; $(touch ${T}/pwned)`);
  eq("pictures: the first one", [await until(() => a.read("latest") === "1"), a.read("f-1.jpg").endsWith("one")], [true, true]);
  await wait(500);
  eq("pictures: the same picture again is no new one, but a sign of life", [a.read("latest"), /^\d+$/.test(a.read("hb"))], ["1", true]);
  jpg("two");
  eq("pictures: another one is", await until(() => a.read("latest") === "2"), true);
  eq("pictures: the target is an argument, never run", [readFileSync(`${T}/args`, "utf8").endsWith("|1280|800|"), existsSync(`${T}/pwned`)], [true, false]);
  a.stop(); await a.done;
  eq("pictures: stopped: its folder is gone", existsSync(a.dir), false);

  const b = start("b", "echo 'no route to host' >&2; exit 7", "", "60"), c = start("c", "echo hello");
  await Promise.all([b.done, c.done]);
  eq("pictures: three failures in a row: the reason stays for the app to show", [b.read("error"), c.read("error"), b.read("latest")], ["No picture: no route to host", "No picture: printed no JPEG or PNG", null]);

  const d = start("d", `echo $$ > ${T}/slow; sleep 30`);
  await until(() => existsSync(`${T}/slow`) && readFileSync(`${T}/slow`, "utf8").trim());
  const slow = Number(readFileSync(`${T}/slow`, "utf8")), lives = () => { try { process.kill(slow, 0); return true; } catch { return false; } };
  const ran = lives(); d.stop(); await d.done;
  eq("pictures: stopped in the middle of a slow command: that ends too", [ran, await until(() => !lives(), 2000)], [true, true]);

  const g = start("g", `cat ${src}`, "", "60"), h = start("h", "sleep 7; echo late >&2; exit 1", "", "60"); // a long pause, and a slow command
  await until(() => g.read("hb") && h.read("hb")); const was = [g.read("hb"), h.read("hb")]; await wait(4200);
  eq("pictures: signs of life all along, through a long pause and a slow command", [g.read("hb") > was[0], h.read("hb") > was[1], g.read("latest")], [true, true, "1"]);
  utimesSync(join(g.dir, "alive"), new Date(Date.now() - 60000), new Date(Date.now() - 60000));
  eq("pictures: nobody looks any more during a long pause: it ends at once, not after it", await Promise.race([g.done, wait(4000).then(() => "still there")]), 0);
  h.stop(); await h.done; eq("pictures: nothing stays behind", [existsSync(g.dir), existsSync(h.dir)], [false, false]);

  const e = start("e", `cat ${src}`); await until(() => e.read("latest") === "1");
  utimesSync(join(e.dir, "alive"), new Date(Date.now() - 60000), new Date(Date.now() - 60000));
  eq("pictures: nobody looks any more: it ends by itself", [await Promise.race([e.done, wait(4000).then(() => "still there")]), existsSync(e.dir)], [0, false]);
}

{ // a landscape view may be wider than a phone; a phone's sizes stay
  const phone = layoutFor(1, 2000, 1200, 2.2), turned = layoutFor(1, 2000, 1200, 0.45), web = layoutFor(1, 2000, 1200, 0.625, true);
  eq("dock: widths", [phone.phone, turned.phone, web.phone], [320, 320, 960]);
  eq("dock: its frame has the page's shape", Math.abs((frameH(960, 0.625) - 2 * bezel(960)) / (960 - 2 * bezel(960)) - 0.625) < 0.001, true);
}
rmSync(T, { recursive: true, force: true });
console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
