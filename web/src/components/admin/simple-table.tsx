import type { ReactNode } from "react";
import { EmptyState, Table, TableWrap, Td, Th } from "@/components/ui/layout";

export interface Column<T> {
  header: ReactNode;
  cell: (row: T) => ReactNode;
  align?: "right";
  className?: string;
  num?: boolean;
}

/** Dense read-only table with an honest empty state. Used by the client-profile tabs. */
export function SimpleTable<T>({
  columns, rows, rowKey, emptyTitle, emptyText, minWidth,
}: { columns: Column<T>[]; rows: T[]; rowKey: (row: T) => string | number; emptyTitle: string; emptyText?: string; minWidth?: number }) {
  if (rows.length === 0) return <EmptyState title={emptyTitle} description={emptyText} />;
  return (
    <TableWrap>
      <div style={minWidth ? { minWidth } : undefined}>
        <Table>
          <thead>
            <tr>{columns.map((c, i) => <Th key={i} align={c.align} className={c.className}>{c.header}</Th>)}</tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={rowKey(r)} className="hover:bg-canvas/60">
                {columns.map((c, i) => <Td key={i} align={c.align} num={c.num} className={c.className}>{c.cell(r)}</Td>)}
              </tr>
            ))}
          </tbody>
        </Table>
      </div>
    </TableWrap>
  );
}
