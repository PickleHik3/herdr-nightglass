// nightglass: hdw workers (the orchestrator tool), started by `hc run --bg --label hdw.worker=<name>
// --label hdw.account=<account> --label hdw.color=<hex>`: the pane header's account colour, from the labels.
// No imports, so node can test this file.

// The one account table.
export const HDW_COLORS = { main: "#3b82f6", famn: "#8b5cf6", lib: "#f59e0b", syd: "#22c55e", nano: "#ec4899", codex: "#14b8a6" };

const labelsOf = (terms, addr) => (addr && terms?.find(t => t.address === addr)?.labels) || null;

// A pane's account colour: its terminal's `hdw.color` label (3 or 6 hex, with or without #), else its `hdw.account`
// label through the table, else a trailing "· <account>" in the title. null: not a worker, the pane stays as it was.
export function hdwColor(p, terms) {
  const l = labelsOf(terms, p?.terminal);
  const hex = String(l?.["hdw.color"] ?? "").trim().replace(/^#/, "");
  if (/^[0-9a-f]{6}$/i.test(hex)) return `#${hex.toLowerCase()}`;
  if (/^[0-9a-f]{3}$/i.test(hex)) return `#${[...hex.toLowerCase()].map(c => c + c).join("")}`;
  const acct = l?.["hdw.account"] ?? /·\s*([\w-]+)\s*$/.exec(String(p?.title ?? ""))?.[1];
  return HDW_COLORS[String(acct ?? "").toLowerCase()] ?? null;
}
