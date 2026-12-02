import { describe, expect, it } from 'vitest';
import { buildExportSheets, buildXlsx, buildZip, toCsv, crc32, type ExportTable } from '../../../src/lib/utils/export';

const dec = new TextDecoder();

/** Lee el directorio central de un .zip «almacenado» y devuelve nombre → contenido. */
function readZip(zip: Uint8Array): Record<string, string> {
  const dv = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const eocd = zip.length - 22;
  expect(dv.getUint32(eocd, true)).toBe(0x06054b50);
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out: Record<string, string> = {};
  for (let i = 0; i < count; i++) {
    expect(dv.getUint32(p, true)).toBe(0x02014b50);
    const crc = dv.getUint32(p + 16, true);
    const size = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const local = dv.getUint32(p + 42, true);
    const name = dec.decode(zip.subarray(p + 46, p + 46 + nameLen));
    const dataStart = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const data = zip.subarray(dataStart, dataStart + size);
    expect(crc32(data)).toBe(crc);
    out[name] = dec.decode(data);
    p += 46 + nameLen;
  }
  return out;
}

describe('exportación a tablas', () => {
  it('crc32 coincide con el valor conocido de "123456789"', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('buildZip guarda cada archivo íntegro (con nombres UTF-8)', () => {
    const files = readZip(buildZip([{ name: 'Créditos.csv', data: 'a,b\n1,2' }, { name: 'x.txt', data: new Uint8Array([104, 105]) }]));
    expect(files['Créditos.csv']).toBe('a,b\n1,2');
    expect(files['x.txt']).toBe('hi');
  });

  it('buildXlsx arma un libro con una hoja por tabla, nombres válidos y celdas de texto/número', () => {
    const files = readZip(
      buildXlsx([
        { name: 'Citas: hoy/mañana?', rows: [['Cliente', 'Precio'], ['Ana & Co', 800], [null, '']] },
        { name: 'Citas: hoy/mañana?', rows: [['Solo cabecera']] },
      ])
    );
    expect(Object.keys(files)).toEqual(
      expect.arrayContaining(['[Content_Types].xml', 'xl/workbook.xml', 'xl/styles.xml', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml'])
    );
    const wb = files['xl/workbook.xml']!;
    expect(wb).not.toMatch(/[:?/]/.exec('Citas hoy mañana')?.[0] ? /name="[^"]*[:?/\\][^"]*"/ : /$^/);
    expect(wb).toContain('sheetId="2"');
    const sheet = files['xl/worksheets/sheet1.xml']!;
    expect(sheet).toContain('Ana &amp; Co');
    expect(sheet).toContain('<v>800</v>');
  });

  it('toCsv neutraliza las fórmulas y escapa comillas', () => {
    const csv = toCsv([['a', 'b'], ['=1+1', 'dijo "hola"'], [-5, '@x']]);
    expect(csv.startsWith('﻿')).toBe(true);
    expect(csv).toContain(`"'=1+1"`);
    expect(csv).toContain('"dijo ""hola"""');
    expect(csv).toContain('"-5"');
    expect(csv).toContain(`"'@x"`);
  });

  it('buildExportSheets resuelve nombres de cliente, servicios y especialista', async () => {
    const data: Record<ExportTable, Record<string, unknown>[]> = {
      customers: [{ id: 'c1', name: 'Ana', phone: '809', email: null, address: null, notes: null, created_at: '2026-01-02T10:00:00Z' }],
      services: [
        { id: 's1', name: 'Corte', category: 'Cabello', duration_minutes: 45, price: 800, active: true },
        { id: 's2', name: 'Tinte', category: 'Cabello', duration_minutes: 90, price: 2500, active: false },
      ],
      appointments: [
        { id: 'a1', customer_id: 'c1', employee_id: 'u1', service_id: 's1', service_ids: ['s1', 's2'], start_at: '2026-01-05T15:00:00Z', end_at: '2026-01-05T16:00:00Z', status: 'completada', price: 3300, notes: null },
      ],
      invoices: [{ invoice_number: 'F-001', customer_id: 'c1', customer_name: null, payment_method: 'efectivo', subtotal: 3300, tax_amount: 0, total: 3300, created_at: '2026-01-05T16:00:00Z' }],
      customer_credits: [{ customer_id: 'c1', amount: 100, amount_paid: 40, status: 'pendiente', created_at: '2026-01-05T16:00:00Z' }],
      business_members: [{ user_id: 'u1', employee_name: 'Marta', role_title: 'Estilista', role: 'admin' }],
      expenses: [{ spent_on: '2026-01-04', concept: 'Tinte', category: 'productos', amount: 500 }],
    };
    const { sheets, errors, counts } = await buildExportSheets(async (t) => data[t]);
    expect(errors).toEqual([]);
    expect(counts).toEqual({ Clientes: 1, Servicios: 2, Citas: 1, Facturas: 1, Créditos: 1, Gastos: 1, Equipo: 1 });
    const citas = sheets.find((s) => s.name === 'Citas')!.rows[1]!;
    expect(citas.slice(2)).toEqual(['completada', 'Ana', 'Corte; Tinte', 'Marta', 3300, '']);
    expect(sheets.find((s) => s.name === 'Facturas')!.rows[1]![2]).toBe('Ana');
    expect(sheets.find((s) => s.name === 'Créditos')!.rows[1]![4]).toBe(60);
    expect(sheets.find((s) => s.name === 'Servicios')!.rows[2]![4]).toBe('No');
  });

  it('si una tabla no se puede leer, el resto se exporta y se avisa', async () => {
    const { sheets, errors } = await buildExportSheets(async (t) => {
      if (t === 'invoices') throw new Error('sin permiso');
      return [];
    });
    expect(errors).toEqual(['invoices: sin permiso']);
    expect(sheets).toHaveLength(7);
  });
});
