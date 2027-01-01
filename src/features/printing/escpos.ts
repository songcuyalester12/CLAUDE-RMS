/** Turns rows of text into the commands an ESC/POS thermal printer understands. */
export type Row =
  | { text: string; center?: boolean; bold?: boolean; big?: boolean }
  | { left: string; right: string; bold?: boolean }
  | "rule";

/** Characters per line: 58 mm and 80 mm paper. */
export const columns = { 58: 32, 80: 48 } as const;
export type PaperWidth = keyof typeof columns;

/** Printers only know plain letters. */
const plain = (value: string) =>
  value
    .replaceAll("₱", "P")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\x20-\x7e\n]/gu, "?");

function wrap(value: string, width: number): string[] {
  const out: string[] = [];
  for (const paragraph of value.split("\n")) {
    let line = "";
    for (let word of paragraph.split(/ +/).filter(Boolean)) {
      if (line && line.length + 1 + word.length > width) {
        out.push(line);
        line = "";
      }
      while (word.length > width) {
        out.push(word.slice(0, width));
        word = word.slice(width);
      }
      line = line ? `${line} ${word}` : word;
    }
    if (line) out.push(line);
  }
  return out;
}

function layout(row: Row, width: number): string[] {
  if (row === "rule") return ["-".repeat(width)];
  if ("left" in row) {
    const right = plain(row.right);
    const left = wrap(plain(row.left), width);
    const last = left.pop() ?? "";
    // The amount shares the last line of the name when it fits there.
    if (last.length + 1 + right.length <= width) {
      return [...left, last + right.padStart(width - last.length)];
    }
    return [...left, last, right.padStart(width)];
  }
  // Big letters are twice as wide.
  const room = row.big ? Math.floor(width / 2) : width;
  return wrap(plain(row.text), room);
}

export function textLines(rows: readonly Row[], width: number): string[] {
  return rows.flatMap((row) => layout(row, width));
}

export function encode(rows: readonly Row[], width: number): Uint8Array {
  const bytes: number[] = [0x1b, 0x40]; // reset
  for (const row of rows) {
    const style = row === "rule" ? {} : row;
    bytes.push(0x1b, 0x61, "center" in style && style.center ? 1 : 0);
    bytes.push(0x1b, 0x45, "bold" in style && style.bold ? 1 : 0);
    bytes.push(0x1d, 0x21, "big" in style && style.big ? 0x11 : 0);
    for (const line of layout(row, width)) {
      for (const letter of line) bytes.push(letter.charCodeAt(0));
      bytes.push(0x0a);
    }
  }
  // Feed past the tear bar, then cut on printers that have a cutter.
  bytes.push(0x0a, 0x0a, 0x0a, 0x1d, 0x56, 0x01);
  return Uint8Array.from(bytes);
}
