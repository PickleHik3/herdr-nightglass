// A made-up views file (mods/*/leases.js VIEWS_FILE) for the tests: two emulators where the agents run, one on a laptop and
// two on a desk computer over ssh, two real devices, and a web page a command takes pictures of.
export const VIEWS = {
  machines: ["server", "build"], ssh: "build-ssh",
  views: {
    emu: { name: "Local 1", color: 2, serial: "emulator-5554", adb: "~/sdk/adb" },
    emu2: { name: "Local 2", color: 8, serial: "emulator-5556", adb: "~/sdk/adb" },
    lap: { name: "Laptop", color: 6, serial: "127.0.0.1:5555", ssh: "lap-ssh", host: "lap-host", adb: "~/.local/bin/adb" },
    desk: { name: "Desk 1", color: 3, serial: "127.0.0.1:5561", ssh: "desk-ssh", host: "desk-host" },
    desk2: { name: "Desk 2", color: 7, serial: "127.0.0.1:5563", ssh: "desk-ssh", host: "desk-host" },
    tablet: { name: "Tablet", color: 1, serial: "192.0.2.20:5555", adb: "~/sdk/adb", phone: true, direct: { "desk-host": { adb: "adb", connect: true } } },
    handset: { name: "Handset", color: 0, serial: "192.0.2.21:5555", adb: "~/sdk/adb", phone: true },
  },
};
export const SITE = { name: "Website", color: 5, picture: 'shot "$1"', size: "1280x800", every: 2 };
export const text = (more = {}) => JSON.stringify({ ...VIEWS, views: { ...VIEWS.views, ...more } });
