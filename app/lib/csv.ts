export type Bakery = Record<string, string>;

export function toTitleCaseKey(snake: string): string {
  return snake
    .split("_")
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : part))
    .join(" ");
}

export function normalizePhone(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("+")) return "+" + trimmed.slice(1).replace(/\D/g, "");
  const digits = trimmed.replace(/\D/g, "");
  if (digits.startsWith("00")) return "+" + digits.slice(2);
  if (digits.startsWith("33")) return "+" + digits;
  if (digits.startsWith("0")) return "+33" + digits.slice(1);
  return "+" + digits;
}

export function buildPayload(row: Bakery): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(row)) {
    out[toTitleCaseKey(key)] = key === "phone" ? normalizePhone(value) : value;
  }
  return out;
}

function tokenize(text: string): string[][] {
  const lines: string[][] = [];
  let field = "";
  let row: string[] = [];
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const c = text[i];

    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
      continue;
    }

    if (c === '"') {
      inQuotes = true;
      continue;
    }
    if (c === ",") {
      row.push(field);
      field = "";
      continue;
    }
    if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      lines.push(row);
      row = [];
      field = "";
      continue;
    }
    field += c;
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    lines.push(row);
  }

  return lines;
}

function tokenizeRow(text: string): string[] {
  const lines = tokenize(text);
  if (lines.length === 0) return [];
  // Concatenate any rows accidentally split by raw newlines inside the value.
  return lines.flat();
}

export function parseCsv(text: string): { headers: string[]; rows: Bakery[] } {
  const lines = tokenize(text);
  const nonEmpty = lines.filter((r) => r.some((cell) => cell.trim() !== ""));
  if (nonEmpty.length === 0) return { headers: [], rows: [] };

  const headers = nonEmpty[0].map((h) => h.trim());
  const expected = headers.length;

  const rows: Bakery[] = nonEmpty.slice(1).map((raw) => {
    let cells = raw;

    // Some CSVs come doubly-quoted (the entire row wrapped in quotes with ""
    // for inner quotes). After tokenizing, those rows show up as a single
    // field containing the rest of the row's CSV text. Re-tokenize that field
    // when it looks like the row is malformed.
    if (
      expected > 1 &&
      cells.length === 1 &&
      cells[0].includes(",")
    ) {
      cells = tokenizeRow(cells[0]);
    }

    const obj: Bakery = {};
    headers.forEach((h, idx) => {
      obj[h] = (cells[idx] ?? "").trim();
    });
    return obj;
  });

  return { headers, rows };
}
