function cell(value: string | number): string {
  if (typeof value === 'number') return String(value)
  // A leading ' stops spreadsheets from running the text as a formula.
  const text = /^[=+\-@\t\r]/.test(value) ? "'" + value : value
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

/** UTF-8 with BOM, so Excel reads names in any language. */
export function toCsv(headers: string[], rows: (string | number)[][]): string {
  return '\uFEFF' + [headers, ...rows].map(row => row.map(cell).join(',') + '\r\n').join('')
}
