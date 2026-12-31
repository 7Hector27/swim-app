import { useState, type KeyboardEvent } from "react";

import type { CutsGrid } from "./cutsHelpers";

interface CutsTableProps {
  grid: CutsGrid;
  caption: string;
}

interface CellPosition {
  row: number;
  column: number;
}

const ARROW_STEPS: Record<string, CellPosition> = {
  ArrowUp: { row: -1, column: 0 },
  ArrowDown: { row: 1, column: 0 },
  ArrowLeft: { row: 0, column: -1 },
  ArrowRight: { row: 0, column: 1 },
};

function clampIndex(index: number, length: number): number {
  return Math.max(0, Math.min(length - 1, index));
}

// Pointing at a time, or moving to it with the arrow keys, lights up its event
// row and cut column.
export default function CutsTable({ grid, caption }: CutsTableProps) {
  const [hovered, setHovered] = useState<CellPosition | null>(null);
  const [focused, setFocused] = useState<CellPosition | null>(null);
  const active = hovered ?? focused;
  // The one cell Tab lands on; the arrow keys move it.
  const [tabStop, setTabStop] = useState<CellPosition>({ row: 0, column: 0 });
  const { columns, rows } = grid;
  const lastColumn = columns.length - 1;
  const stop = {
    row: clampIndex(tabStop.row, rows.length),
    column: clampIndex(tabStop.column, columns.length),
  };

  function handleKeyDown(
    event: KeyboardEvent<HTMLTableCellElement>,
    position: CellPosition,
  ) {
    const step = ARROW_STEPS[event.key];
    if (!step) return;
    event.preventDefault();
    // The arrow keys take over from a resting mouse.
    setHovered(null);
    const row = clampIndex(position.row + step.row, rows.length);
    const column = clampIndex(position.column + step.column, columns.length);
    event.currentTarget
      .closest("table")
      ?.querySelector<HTMLElement>(`[data-cell="${row}-${column}"]`)
      ?.focus();
  }

  return (
    <table
      role="grid"
      aria-readonly="true"
      onPointerLeave={() => setHovered(null)}
      className="hidden w-full table-fixed border-separate border-spacing-0 tablet:table"
    >
      <caption className="sr-only">{caption}</caption>
      <thead onPointerEnter={() => setHovered(null)}>
        <tr>
          <th
            scope="col"
            className="border-b border-border py-2.5 pr-3 pl-2 text-left text-xs font-bold text-text-secondary"
          >
            Event
          </th>
          {columns.map((heading, column) => (
            <th
              key={heading.id}
              scope="col"
              className={`border-b border-border px-2 py-2.5 text-right text-xs font-bold ${
                active?.column === column ? "text-accent" : "text-text-secondary"
              }`}
            >
              {heading.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, rowIndex) => {
          const isActiveRow = active?.row === rowIndex;
          const line =
            rowIndex === rows.length - 1 ? "" : "border-b border-border";
          return (
            <tr key={row.label}>
              <th
                scope="row"
                onPointerEnter={() => setHovered(null)}
                className={`${line} py-3.5 pr-3 pl-2 text-left text-sm font-bold text-text ${
                  isActiveRow ? "rounded-l-md bg-accent/10" : ""
                }`}
              >
                {row.label}
              </th>
              {columns.map(({ id, isFastest }, column) => {
                const position = { row: rowIndex, column };
                const isActiveColumn = active?.column === column;
                const time = row.timeByColumnId[id];
                // A blank cell never fills in: there is no time to point at.
                const isActiveCell =
                  isActiveRow && isActiveColumn && time !== undefined;
                const tone = isActiveCell
                  ? "rounded-md bg-accent text-on-accent"
                  : `${isActiveRow || isActiveColumn ? "bg-accent/10" : ""} ${
                      isActiveRow && column === lastColumn ? "rounded-r-md" : ""
                    } ${isFastest ? "text-cut-text" : "text-text"}`;
                return (
                  <td
                    key={id}
                    role="gridcell"
                    data-cell={`${rowIndex}-${column}`}
                    tabIndex={
                      stop.row === rowIndex && stop.column === column ? 0 : -1
                    }
                    onPointerEnter={() =>
                      setHovered(time === undefined ? null : position)
                    }
                    onFocus={() => {
                      setFocused(position);
                      setTabStop(position);
                    }}
                    onBlur={() => setFocused(null)}
                    onKeyDown={(event) => handleKeyDown(event, position)}
                    className={`${line} ${tone} px-2 py-3.5 text-right text-sm font-bold tabular-nums`}
                  >
                    {time ?? <span className="sr-only">Not swum</span>}
                  </td>
                );
              })}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
