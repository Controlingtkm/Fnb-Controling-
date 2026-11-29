import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatDateTimeID } from './inventoryMath';

export function exportRowsToXlsx(
  filename: string,
  sheetName: string,
  headers: string[],
  rows: Array<Array<string | number | null | undefined>>
) {
  const worksheet = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName.slice(0, 31));
  XLSX.writeFile(workbook, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

export function exportRowsToPdf(
  filename: string,
  title: string,
  subtitle: string,
  headers: string[],
  rows: Array<Array<string | number | null | undefined>>
) {
  const doc = new jsPDF({ orientation: headers.length > 6 ? 'landscape' : 'portrait', unit: 'mm', format: 'a4' });
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text(title, 14, 16);

  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(`${subtitle} · Dicetak: ${formatDateTimeID(new Date().toISOString())} WIB`, 14, 22);

  autoTable(doc, {
    startY: 27,
    head: [headers],
    body: rows.map((r) => r.map((cell) => (cell === null || cell === undefined ? '-' : String(cell)))),
    styles: { fontSize: 8, cellPadding: 2.2, textColor: [15, 23, 42] },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    margin: { left: 14, right: 14 },
  });

  doc.save(filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
}

export function exportFullBackupXlsx(backupData: Record<string, unknown>, filename: string) {
  const wb = XLSX.utils.book_new();
  const tableKeys = [
    'categories',
    'units',
    'storage_locations',
    'suppliers',
    'items',
    'inventory_balances',
    'stock_movements',
    'stock_receipts',
    'transfer_headers',
    'waste_transactions',
    'stocktake_sessions',
    'stocktake_lines',
    'stock_adjustments',
    'chicken_stock_counts',
  ];
  for (const key of tableKeys) {
    const arr = backupData[key];
    if (Array.isArray(arr)) {
      const ws = XLSX.utils.json_to_sheet(arr.length > 0 ? arr : [{ catatan: 'Kosong' }]);
      XLSX.utils.book_append_sheet(wb, ws, key.slice(0, 31));
    }
  }
  XLSX.writeFile(wb, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

export function exportFullBackupJson(backupData: Record<string, unknown>, filename: string) {
  const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.json') ? filename : `${filename}.json`;
  a.click();
  URL.revokeObjectURL(url);
}
