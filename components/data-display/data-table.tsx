"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, InputHTMLAttributes, KeyboardEvent, MouseEvent, ReactNode } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Download,
  Search,
  X,
} from "lucide-react";
import {
  columnSizingFeature,
  columnVisibilityFeature,
  createPaginatedRowModel,
  createSortedRowModel,
  flexRender,
  rowPaginationFeature,
  rowSelectionFeature,
  rowSortingFeature,
  sortFns,
  tableFeatures,
  useTable,
} from "@tanstack/react-table";
import type {
  ColumnDef,
  ColumnVisibilityState,
  PaginationState,
  RowData,
  RowSelectionState,
  SortingState,
} from "@tanstack/react-table";
import type { LegacyColumnDef } from "@tanstack/react-table/legacy";

import styles from "./data-table.module.css";

const features = tableFeatures({
  columnSizingFeature,
  columnVisibilityFeature,
  rowPaginationFeature,
  rowSelectionFeature,
  rowSortingFeature,
  paginatedRowModel: createPaginatedRowModel(),
  sortedRowModel: createSortedRowModel(),
  sortFns,
});

type OperationalColumn<TData extends RowData> = ColumnDef<typeof features, TData, unknown>;

function SelectionCheckbox({
  indeterminate = false,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { readonly indeterminate?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate;
  }, [indeterminate]);

  return <input ref={ref} type="checkbox" {...props} />;
}

export interface DataTableProps<TData extends RowData> {
  readonly data: readonly TData[];
  readonly columns: readonly LegacyColumnDef<TData, unknown>[];
  readonly getRowId: (row: TData) => string;
  readonly onRowActivate?: (row: TData) => void;
  readonly selectedRowId?: string | null;
  readonly initialSorting?: SortingState;
  readonly initialColumnVisibility?: ColumnVisibilityState;
  /** Preview the selected row on this page, falling back to the first visible result. */
  readonly renderRowSummary?: (row: TData) => ReactNode;
  readonly pageSize?: number;
  readonly emptyMessage?: string;
  readonly searchTextForRow?: (row: TData) => string;
  readonly searchPlaceholder?: string;
  readonly filterControls?: ReactNode;
  readonly quickFilters?: ReactNode;
  readonly toolbarPosition?: "top" | "bottom";
  /** Adjacent fields that share a display cell but keep independent sorting and visibility. */
  readonly columnPairs?: Readonly<Record<string, string>>;
  readonly bulkActions?: readonly DataTableBulkAction<TData>[];
  readonly csvExport?: DataTableCsvExport<TData>;
  readonly onSelectionChange?: (rows: readonly TData[]) => void;
}

export interface DataTableBulkAction<TData> {
  readonly label: string;
  readonly icon?: ReactNode;
  readonly onActivate: (rows: readonly TData[]) => void | Promise<void>;
}

export interface DataTableCsvExport<TData> {
  readonly filename: string;
  readonly columns: readonly {
    readonly label: string;
    readonly value: (row: TData) => string | number | boolean | null | undefined;
  }[];
}

const csvCell = (value: string | number | boolean | null | undefined): string =>
  `"${String(value ?? "").replaceAll('"', '""')}"`;

function downloadCsv<TData>(config: DataTableCsvExport<TData>, rows: readonly TData[]): void {
  const header = config.columns.map((column) => csvCell(column.label)).join(",");
  const body = rows.map((row) =>
    config.columns.map((column) => csvCell(column.value(row))).join(","),
  );
  const blob = new Blob(["\uFEFF", [header, ...body].join("\r\n")], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = config.filename;
  link.click();
  URL.revokeObjectURL(url);
}

function displayColumns<T extends { column: { id: string } }>(
  items: readonly T[],
  pairs?: Readonly<Record<string, string>>,
) {
  const groups: T[][] = [];
  for (const item of items) {
    const previous = groups.at(-1);
    if (previous?.length === 1 && pairs?.[previous[0].column.id] === item.column.id) {
      previous.push(item);
    } else {
      groups.push([item]);
    }
  }
  return groups;
}

export function DataTable<TData extends RowData>({
  data,
  columns,
  getRowId,
  onRowActivate,
  selectedRowId = null,
  initialSorting = [],
  initialColumnVisibility = {},
  renderRowSummary,
  pageSize = 6,
  emptyMessage = "没有匹配的记录",
  searchTextForRow,
  searchPlaceholder = "搜索记录…",
  filterControls,
  quickFilters,
  toolbarPosition = "top",
  columnPairs,
  bulkActions = [],
  csvExport,
  onSelectionChange,
}: DataTableProps<TData>) {
  const [sorting, setSorting] = useState<SortingState>(initialSorting);
  const [columnVisibility, setColumnVisibility] =
    useState<ColumnVisibilityState>(initialColumnVisibility);
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [pagination, setPagination] = useState<PaginationState>({
    pageIndex: 0,
    pageSize,
  });
  const [query, setQuery] = useState("");
  const filteredData = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    if (!normalized || !searchTextForRow) return [...data];
    return data.filter((row) => searchTextForRow(row).toLocaleLowerCase().includes(normalized));
  }, [data, query, searchTextForRow]);

  const selectionColumn = useMemo<OperationalColumn<TData>>(
    () => ({
      id: "select",
      header: ({ table }) => (
        <SelectionCheckbox
          aria-label="选择当前页全部记录"
          checked={table.getIsAllPageRowsSelected()}
          indeterminate={table.getIsSomePageRowsSelected()}
          onChange={table.getToggleAllPageRowsSelectedHandler()}
          onClick={(event: MouseEvent<HTMLInputElement>) => event.stopPropagation()}
        />
      ),
      cell: ({ row }) => (
        <SelectionCheckbox
          aria-label={`选择记录 ${row.id}`}
          checked={row.getIsSelected()}
          disabled={!row.getCanSelect()}
          indeterminate={row.getIsSomeSelected()}
          onChange={row.getToggleSelectedHandler()}
          onClick={(event: MouseEvent<HTMLInputElement>) => event.stopPropagation()}
        />
      ),
      enableHiding: false,
      enableSorting: false,
      size: 44,
    }),
    [],
  );
  // Existing column definitions were typed with every feature enabled. Their
  // render callbacks use the row and the column options supported by this table.
  const tableColumns = useMemo<OperationalColumn<TData>[]>(
    () => [selectionColumn, ...(columns as unknown as readonly OperationalColumn<TData>[])],
    [columns, selectionColumn],
  );

  const table = useTable({
    features,
    data: filteredData,
    columns: tableColumns,
    state: { sorting, columnVisibility, rowSelection, pagination },
    onSortingChange: setSorting,
    onColumnVisibilityChange: setColumnVisibility,
    onRowSelectionChange: setRowSelection,
    onPaginationChange: setPagination,
    getRowId,
    enableRowSelection: true,
  });

  const visibleRows = table.getRowModel().rows;
  const summaryRow = renderRowSummary
    ? (visibleRows.find((row) => row.id === selectedRowId) ?? visibleRows[0])
    : undefined;
  const selectedCount = Object.keys(rowSelection).length;
  const selectedRows = useMemo(
    () => filteredData.filter((row) => rowSelection[getRowId(row)]),
    [filteredData, getRowId, rowSelection],
  );
  const exportRows = selectedRows.length ? selectedRows : filteredData;
  const pageCount = Math.max(1, table.getPageCount());
  const pageIndex = Math.min(pagination.pageIndex, pageCount - 1);

  const activateRow = (row: TData): void => onRowActivate?.(row);
  const cameFromInteractiveChild = (
    event: KeyboardEvent<HTMLTableRowElement> | MouseEvent<HTMLTableRowElement>,
  ): boolean => {
    if (event.target === event.currentTarget || !(event.target instanceof Element)) return false;
    const interactive = event.target.closest(
      'a[href],button,input,select,textarea,summary,[role="button"],[role="link"],[contenteditable="true"],[tabindex]:not([tabindex="-1"]),[data-row-activation-ignore]',
    );
    return interactive !== null && interactive !== event.currentTarget;
  };
  const onRowKeyDown = (event: KeyboardEvent<HTMLTableRowElement>, row: TData): void => {
    if (cameFromInteractiveChild(event)) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      activateRow(row);
    }
  };

  useEffect(() => {
    onSelectionChange?.(selectedRows);
  }, [onSelectionChange, selectedRows]);

  const recordCount = (
    <span aria-live="polite" className={styles.recordCount}>
      {quickFilters && "显示 "}
      {filteredData.length} 条记录
      {(!quickFilters || selectedCount > 0) && <> · 已选择 {selectedCount} 条</>}
    </span>
  );
  const toolbar = (
    <div className={styles.toolbar}>
      {quickFilters}
      {quickFilters && recordCount}
      <div className={styles.toolbarPrimary}>
        {searchTextForRow ? (
          <div className={styles.searchGroup}>
            <label className={styles.searchField}>
              <Search size={14} aria-hidden="true" />
              <span className={styles.srOnly}>搜索表格</span>
              <input
                aria-label="搜索表格"
                placeholder={searchPlaceholder}
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            {query ? (
              <button
                className={styles.clearSearch}
                type="button"
                aria-label="清除表格搜索"
                onClick={() => setQuery("")}
              >
                <X size={14} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        ) : null}
        {filterControls}
        {!quickFilters && recordCount}
      </div>
      <div className={styles.toolbarActions}>
        {bulkActions.map((action) => (
          <button
            disabled={!selectedRows.length}
            key={action.label}
            title={action.icon ? action.label : undefined}
            type="button"
            onClick={() =>
              void Promise.resolve(action.onActivate(selectedRows)).then(() => setRowSelection({}))
            }
          >
            {action.icon}
            {action.icon && !selectedCount ? (
              <span className={styles.srOnly}>{action.label}</span>
            ) : (
              action.label
            )}
          </button>
        ))}
        {csvExport ? (
          <button
            disabled={!exportRows.length}
            title={quickFilters ? "导出 CSV" : undefined}
            type="button"
            onClick={() => downloadCsv(csvExport, exportRows)}
          >
            <Download size={14} aria-hidden="true" />{" "}
            {quickFilters ? <span className={styles.srOnly}>导出 CSV</span> : "导出 CSV"}
          </button>
        ) : null}
        <details className={styles.columnsMenu}>
          <summary title={quickFilters ? "列显示" : undefined}>
            <Columns3 size={14} aria-hidden="true" />{" "}
            {quickFilters ? <span className={styles.srOnly}>列显示</span> : "列显示"}
          </summary>
          <div className={styles.columnsPopover}>
            {table
              .getAllLeafColumns()
              .filter((column) => column.getCanHide())
              .map((column) => (
                <label key={column.id}>
                  <input
                    checked={column.getIsVisible()}
                    type="checkbox"
                    onChange={(event: ChangeEvent<HTMLInputElement>) =>
                      column.toggleVisibility(event.target.checked)
                    }
                  />
                  {typeof column.columnDef.header === "string"
                    ? column.columnDef.header
                    : column.id}
                </label>
              ))}
          </div>
        </details>
      </div>
    </div>
  );
  return (
    <div
      className={styles.root}
      data-toolbar-position={toolbarPosition}
      data-compact={quickFilters ? (selectedCount ? "selected" : "") : undefined}
    >
      {toolbarPosition === "top" && toolbar}
      <div className={styles.scroller}>
        <table className={styles.table}>
          <thead>
            {table.getHeaderGroups().map((headerGroup) => (
              <tr key={headerGroup.id}>
                {displayColumns(headerGroup.headers, columnPairs).map((group) => (
                  <th
                    key={group[0].id}
                    data-column={group[0].column.id}
                    style={columnPairs ? undefined : { width: group[0].getSize() }}
                  >
                    {group.map((header) => {
                      const sort = header.column.getIsSorted();
                      return header.isPlaceholder ? null : header.column.getCanSort() ? (
                        <button
                          key={header.id}
                          className={styles.sortButton}
                          type="button"
                          onClick={header.column.getToggleSortingHandler()}
                        >
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          {sort === "asc" ? (
                            <ArrowUp size={13} aria-label="升序" />
                          ) : sort === "desc" ? (
                            <ArrowDown size={13} aria-label="降序" />
                          ) : (
                            <ArrowUpDown size={13} aria-label="可排序" />
                          )}
                        </button>
                      ) : (
                        <Fragment key={header.id}>
                          {flexRender(header.column.columnDef.header, header.getContext())}
                        </Fragment>
                      );
                    })}
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody>
            {visibleRows.length > 0 ? (
              visibleRows.map((row) => (
                <tr
                  className={
                    (summaryRow?.id ?? selectedRowId) === row.id ? styles.activeRow : undefined
                  }
                  key={row.id}
                  tabIndex={onRowActivate ? 0 : undefined}
                  onClick={(event) => {
                    if (!cameFromInteractiveChild(event)) activateRow(row.original);
                  }}
                  onKeyDown={(event) => onRowKeyDown(event, row.original)}
                >
                  {displayColumns(row.getVisibleCells(), columnPairs).map((group) => (
                    <td key={group[0].id} data-column={group[0].column.id}>
                      {group.length === 1 ? (
                        flexRender(group[0].column.columnDef.cell, group[0].getContext())
                      ) : (
                        <div data-pair="">
                          {group.map((cell) => (
                            <div key={cell.id}>
                              {flexRender(cell.column.columnDef.cell, cell.getContext())}
                            </div>
                          ))}
                        </div>
                      )}
                    </td>
                  ))}
                </tr>
              ))
            ) : (
              <tr>
                <td className={styles.empty} colSpan={table.getVisibleLeafColumns().length}>
                  {emptyMessage}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {summaryRow && renderRowSummary?.(summaryRow.original)}
      {toolbarPosition === "bottom" && toolbar}
      <div className={styles.pagination}>
        <span>
          第 {pageIndex + 1} / {pageCount} 页
        </span>
        <div>
          <button
            aria-label="上一页"
            disabled={!table.getCanPreviousPage()}
            type="button"
            onClick={() => table.previousPage()}
          >
            <ChevronLeft size={15} />
          </button>
          <button
            aria-label="下一页"
            disabled={!table.getCanNextPage()}
            type="button"
            onClick={() => table.nextPage()}
          >
            <ChevronRight size={15} />
          </button>
        </div>
      </div>
    </div>
  );
}
