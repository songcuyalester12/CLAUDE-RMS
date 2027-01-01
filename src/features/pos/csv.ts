/** Rows as a file that opens in Excel. */
function cell(value: string | number): string {
  if (typeof value === "number") return value.toFixed(2);
  // Spreadsheets run text that starts like a formula, and staff type some of this text.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function toCsv(rows: (string | number)[][]): string {
  return rows.map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n";
}

export function downloadCsv(name: string, csv: string) {
  // The first character tells Excel the file is UTF-8, so ₱ and ñ read correctly.
  const file = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
}
