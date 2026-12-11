/**
 * Tiny CSV builder for "Download CSV" buttons. Everything is built in the browser from rows that are ALREADY loaded on
 * the screen: amounts stay the exact strings the server sent (nothing is parsed, rounded or recomputed).
 *
 *  - Fields containing a comma, double quote, CR or LF are wrapped in quotes, and inner quotes are doubled (RFC 4180).
 *  - Lines end with CRLF; the file starts with a UTF-8 byte-order mark so Excel shows names with accents / ₹ correctly.
 *  - Spreadsheet-formula guard: text that starts with = @ TAB CR (or + / - when it is not a plain number) gets a leading
 *    apostrophe, otherwise a party named "=HYPERLINK(...)" would run as a formula when the file is opened in Excel.
 *    Plain amounts such as "-350.00" are left exactly as they are.
 */
export type CsvCell = string | number | null | undefined;

const PLAIN_NUMBER = /^[-+]?\d+(\.\d+)?$/;

function guard(s: string): string {
  if (s === "") return s;
  const c = s[0];
  if (c === "=" || c === "@" || c === "\t" || c === "\r") return "'" + s;
  if ((c === "+" || c === "-") && !PLAIN_NUMBER.test(s)) return "'" + s;
  return s;
}

export function csvField(cell: CsvCell): string {
  if (cell === null || cell === undefined) return "";
  const s = guard(String(cell));
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: CsvCell[][]): string {
  return rows.map((r) => r.map(csvField).join(",")).join("\r\n") + "\r\n";
}

/** Safe file name: letters, digits, dot, dash and underscore only. */
export function csvFileName(base: string): string {
  const clean = base.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^_+|_+$/g, "") || "export";
  return clean.toLowerCase().endsWith(".csv") ? clean : `${clean}.csv`;
}

/** Build the CSV and hand it to the browser as a download. Browser-only (call from a click handler). */
export function downloadCsv(fileName: string, rows: CsvCell[][]): void {
  const blob = new Blob(["﻿", toCsv(rows)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = csvFileName(fileName);
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
