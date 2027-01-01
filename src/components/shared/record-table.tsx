import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export interface RecordColumn<Row> {
  header: string;
  cell: (row: Row) => ReactNode;
  numeric?: boolean;
  /** Takes the full width of the card on small screens, without its header. */
  wide?: boolean;
}

interface RecordTableProps<Row> {
  caption: string;
  columns: readonly RecordColumn<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => string | number;
}

/** A table on wide screens. On phones and tablets each row becomes a card with labelled values. */
export function RecordTable<Row>({ caption, columns, rows, rowKey }: RecordTableProps<Row>) {
  return (
    <div className="@container overflow-x-auto rounded-lg border bg-card">
      <table className="block w-full text-sm @4xl:table">
        <caption className="sr-only">{caption}</caption>
        <thead className="hidden @4xl:table-header-group">
          <tr className="border-b">
            {columns.map((column) => (
              <th
                key={column.header}
                scope="col"
                className={cn(
                  "px-2 py-3 align-bottom font-medium text-muted-foreground first:pl-4 last:pr-4",
                  column.numeric ? "text-right" : "text-left",
                )}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="block divide-y @4xl:table-row-group">
          {rows.map((row) => (
            <tr
              key={rowKey(row)}
              className="grid grid-cols-2 gap-x-4 gap-y-3 p-4 sm:grid-cols-3 @4xl:table-row @4xl:p-0"
            >
              {columns.map((column) => (
                <td
                  key={column.header}
                  className={cn(
                    "min-w-0 break-words empty:hidden @4xl:px-2 @4xl:py-3 @4xl:align-top @4xl:first:pl-4 @4xl:last:pr-4 @4xl:empty:table-cell",
                    column.wide && "col-span-full",
                    column.numeric && "tabular-nums @4xl:text-right",
                  )}
                >
                  {!column.wide && (
                    <span className="block text-xs text-muted-foreground @4xl:hidden">
                      {column.header}
                    </span>
                  )}
                  {column.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
