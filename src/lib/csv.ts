/** A small, forgiving CSV reader for kitchen exports (commas, semicolons or tabs; quoted fields; Excel's BOM). */
export type CsvTable = { headers: string[]; rows: Record<string, string>[] };

function detectDelimiter(firstLine: string): string {
  const counts: [string, number][] = [",", ";", "\t"].map((d) => [d, firstLine.split(d).length - 1]);
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][1] > 0 ? counts[0][0] : ",";
}

export function parseCsv(input: string): CsvTable {
  const text = input.replace(/^\uFEFF/, "");
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const delim = detectDelimiter(firstLine);
  const records: string[][] = [];
  let field = "";
  let record: string[] = [];
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === delim) { record.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      record.push(field); field = "";
      if (record.some((x) => x.trim() !== "")) records.push(record);
      record = [];
    } else field += c;
  }
  record.push(field);
  if (record.some((x) => x.trim() !== "")) records.push(record);
  if (records.length === 0) return { headers: [], rows: [] };
  const headers = records[0].map((h) => h.trim());
  const rows = records.slice(1).map((r) => {
    const o: Record<string, string> = {};
    headers.forEach((h, i) => { if (h) o[h] = (r[i] ?? "").trim(); });
    return o;
  });
  return { headers, rows };
}

/** A sample file with times relative to now (Dubai time), so the example always works. */
export function sampleCsv(nowMs: number = Date.now()): string {
  const hhmm = (hoursAgo: number) => {
    const d = new Date(nowMs - hoursAgo * 3600_000 + 4 * 3600_000);
    return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
  };
  const rows: [string, number | string, number | string, string, string][] = [
    ["Chicken biryani", 120, 74, hhmm(3.5), "5"],
    ["Lamb ouzi", 60, 41, hhmm(3), "3"],
    ["Greek salad", 50, 22, hhmm(1.5), ""],
    ["Fresh croissants", 90, 38, hhmm(6), "4"],
    ["Bottled water 330ml", "", "", "", "3"],
    ["Raw marinated chicken", "", "", "", ""],
  ];
  const lines = ["name,prepared,sold,prepared_at,expected_per_hour,remaining"];
  for (const [n, p, s, t, r] of rows) lines.push([n, p, s, t, r, n.startsWith("Bottled") ? 150 : n.startsWith("Raw") ? 25 : ""].join(","));
  return lines.join("\n") + "\n";
}
