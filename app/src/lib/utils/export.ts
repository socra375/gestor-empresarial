// =====================================================================
// Exportación de datos a tablas (Excel .xlsx y CSV).
//
// Sin dependencias ni red: un .xlsx es un zip de ficheros XML, y un zip «sin compresión» se escribe a mano.
// Así la exportación funciona igual con la prueba vencida, sin conexión a un CDN y sin cargar código de
// terceros justo cuando alguien intenta llevarse sus datos.
// =====================================================================

export type Cell = string | number | boolean | null | undefined;
export interface Sheet {
  name: string;
  rows: Cell[][];
}
export interface ZipFile {
  name: string;
  data: string | Uint8Array;
}

const enc = new TextEncoder();

// ---------- ZIP (sin compresión) ----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ (bytes[i] ?? 0)) & 0xFF]! ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

/** files: [{ name, data: string | Uint8Array }] -> Uint8Array con el .zip */
export function buildZip(files: ZipFile[]): Uint8Array {
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const dosDate = ((Math.max(1980, now.getFullYear()) - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const push = (arr: Uint8Array) => { chunks.push(arr); offset += arr.length; };

  for (const f of files) {
    const name = enc.encode(f.name);
    const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
    const crc = crc32(data);
    const head = new DataView(new ArrayBuffer(30));
    head.setUint32(0, 0x04034b50, true);
    head.setUint16(4, 20, true);
    head.setUint16(6, 0x0800, true);          // nombres en UTF-8
    head.setUint16(8, 0, true);               // método 0: almacenado
    head.setUint16(10, dosTime, true);
    head.setUint16(12, dosDate, true);
    head.setUint32(14, crc, true);
    head.setUint32(18, data.length, true);
    head.setUint32(22, data.length, true);
    head.setUint16(26, name.length, true);
    head.setUint16(28, 0, true);
    const localOffset = offset;
    push(new Uint8Array(head.buffer)); push(name); push(data);

    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint16(8, 0x0800, true);
    c.setUint16(10, 0, true);
    c.setUint16(12, dosTime, true);
    c.setUint16(14, dosDate, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, data.length, true);
    c.setUint32(24, data.length, true);
    c.setUint16(28, name.length, true);
    c.setUint32(42, localOffset, true);
    central.push(new Uint8Array(c.buffer), name);
  }
  const centralStart = offset;
  central.forEach(push);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, offset - centralStart, true);
  end.setUint32(16, centralStart, true);
  push(new Uint8Array(end.buffer));

  const out = new Uint8Array(offset);
  let p = 0;
  for (const ch of chunks) { out.set(ch, p); p += ch.length; }
  return out;
}

// ---------- XLSX ----------
const xmlEsc = (s: unknown): string => String(s)
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')   // caracteres que el XML no admite
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function colName(i: number): string {                     // 0 -> A, 25 -> Z, 26 -> AA
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

// Nombre de hoja válido en Excel: sin []:*?/\ , máximo 31 caracteres y único.
function sheetNames(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((raw) => {
    const base = String(raw || 'Hoja').replace(/[\[\]:*?/\\]/g, ' ').trim().slice(0, 31) || 'Hoja';
    let name = base;
    let n = 2;
    while (used.has(name.toLowerCase())) { const suffix = ` (${n++})`; name = base.slice(0, 31 - suffix.length) + suffix; }
    used.add(name.toLowerCase());
    return name;
  });
}

function sheetXml(rows: Cell[][]): string {
  const widths: number[] = [];
  rows.forEach((r) => r.forEach((v, i) => {
    const len = v == null ? 0 : String(v).length;
    widths[i] = Math.max(widths[i] || 8, Math.min(48, len + 2));
  }));
  const cols = widths.length
    ? '<cols>' + widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('') + '</cols>'
    : '';
  const body = rows.map((r, ri) => {
    const cells = r.map((v, ci) => {
      if (v === null || v === undefined || v === '') return '';
      const ref = colName(ci) + (ri + 1);
      if (ri === 0) return `<c r="${ref}" t="inlineStr" s="1"><is><t>${xmlEsc(v)}</t></is></c>`;
      if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}"><v>${v}</v></c>`;
      if (typeof v === 'boolean') return `<c r="${ref}" t="b"><v>${v ? 1 : 0}</v></c>`;
      return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`;   // texto: nunca se evalúa como fórmula
    }).join('');
    return `<row r="${ri + 1}">${cells}</row>`;
  }).join('');
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    + '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
    + cols + `<sheetData>${body}</sheetData></worksheet>`;
}

/** sheets: [{ name, rows: [[cabecera...], [fila...]] }] -> Uint8Array con el .xlsx */
export function buildXlsx(sheets: Sheet[]): Uint8Array {
  const list = sheets.length ? sheets : [{ name: 'Datos', rows: [['Sin datos']] }];
  const names = sheetNames(list.map((s) => s.name));
  const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const files = [
    { name: '[Content_Types].xml', data: head
      + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
      + '<Default Extension="xml" ContentType="application/xml"/>'
      + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
      + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
      + list.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')
      + '</Types>' },
    { name: '_rels/.rels', data: head
      + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + `<Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: 'xl/workbook.xml', data: head
      + `<workbook xmlns="${NS}" xmlns:r="${R}"><sheets>`
      + names.map((n, i) => `<sheet name="${xmlEsc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')
      + '</sheets></workbook>' },
    { name: 'xl/_rels/workbook.xml.rels', data: head
      + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + list.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')
      + `<Relationship Id="rId${list.length + 1}" Type="${R}/styles" Target="styles.xml"/></Relationships>` },
    { name: 'xl/styles.xml', data: head
      + `<styleSheet xmlns="${NS}">`
      + '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
      + '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
      + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
      + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
      + '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>'
      + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>' },
    ...list.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(s.rows) }))
  ];
  return buildZip(files);
}

// ---------- CSV ----------
/** CSV para Excel (UTF-8 con BOM). Los textos que empiezan con = + - @ se neutralizan: una hoja de cálculo no debe leerlos como fórmula. */
export function toCsv(rows: Cell[][]): string {
  const cell = (v: Cell): string => {
    let s = v == null ? '' : String(v);
    if (/^[=+\-@]/.test(s) && !(typeof v === 'number')) s = "'" + s;
    return `"${s.replace(/"/g, '""')}"`;
  };
  return '﻿' + rows.map((r) => r.map(cell).join(',')).join('\r\n');
}

// ---------- Datos del negocio -> hojas ----------
type Row = Record<string, unknown>;
const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v));
const num = (v: unknown): number | '' => (v === null || v === undefined || v === '' ? '' : Number(v));
const when = (v: unknown): string => {
  if (!v) return '';
  const d = new Date(String(v));
  if (isNaN(d.getTime())) return String(v);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

export const EXPORT_TABLES = ['customers', 'services', 'appointments', 'invoices', 'customer_credits', 'business_members', 'expenses'] as const;
export type ExportTable = (typeof EXPORT_TABLES)[number];

/**
 * readTable(nombreDeTabla) -> filas. Devuelve las hojas listas para buildXlsx / toCsv.
 * Cada hoja es independiente: si una tabla no se puede leer, se avisa en `errors` y el resto se exporta igual.
 */
export async function buildExportSheets(readTable: (table: ExportTable) => Promise<Row[]>): Promise<{
  sheets: Sheet[];
  errors: string[];
  counts: Record<string, number>;
}> {
  const errors: string[] = [];
  const read = async (t: ExportTable): Promise<Row[]> => {
    try {
      return (await readTable(t)) ?? [];
    } catch (e) {
      errors.push(`${t}: ${e instanceof Error ? e.message : String(e)}`);
      return [];
    }
  };
  const [customers, services, appointments, invoices, credits, team, expenses] = await Promise.all(EXPORT_TABLES.map(read));
  const custName = new Map((customers ?? []).map((c) => [text(c.id), text(c.name)]));
  const svcName = new Map((services ?? []).map((x) => [text(x.id), text(x.name)]));
  const staffName = new Map((team ?? []).map((m) => [text(m.user_id), text(m.employee_name)]));
  const apptServices = (a: Row): string => {
    const ids = Array.isArray(a.service_ids) && a.service_ids.length ? (a.service_ids as unknown[]) : [a.service_id];
    return ids.map((id) => svcName.get(text(id)) ?? '').filter(Boolean).join('; ');
  };
  const sheets: Sheet[] = [
    {
      name: 'Clientes',
      rows: [['Cliente', 'Teléfono', 'Correo', 'Dirección', 'Notas', 'Creado'] as Cell[]].concat(
        (customers ?? []).map((c) => [text(c.name), text(c.phone), text(c.email), text(c.address), text(c.notes), when(c.created_at)])
      ),
    },
    {
      name: 'Servicios',
      rows: [['Servicio', 'Categoría', 'Duración (min)', 'Precio', 'Activo'] as Cell[]].concat(
        (services ?? []).map((x) => [text(x.name), text(x.category), num(x.duration_minutes), num(x.price), x.active === false ? 'No' : 'Sí'])
      ),
    },
    {
      name: 'Citas',
      rows: [['Inicio', 'Fin', 'Estado', 'Cliente', 'Servicios', 'Especialista', 'Precio', 'Notas'] as Cell[]].concat(
        (appointments ?? []).map((a) => [
          when(a.start_at),
          when(a.end_at),
          text(a.status),
          custName.get(text(a.customer_id)) ?? '',
          apptServices(a),
          staffName.get(text(a.employee_id)) ?? '',
          num(a.price),
          text(a.notes),
        ])
      ),
    },
    {
      name: 'Facturas',
      rows: [['N° factura', 'Fecha', 'Cliente', 'Método de pago', 'Subtotal', 'Impuesto', 'Total'] as Cell[]].concat(
        (invoices ?? []).map((i) => [
          text(i.invoice_number),
          when(i.created_at),
          text(i.customer_name) || custName.get(text(i.customer_id)) || '',
          text(i.payment_method),
          num(i.subtotal),
          num(i.tax_amount),
          num(i.total),
        ])
      ),
    },
    {
      name: 'Créditos',
      rows: [['Fecha', 'Cliente', 'Monto', 'Abonado', 'Pendiente', 'Estado'] as Cell[]].concat(
        (credits ?? []).map((c) => [
          when(c.created_at),
          custName.get(text(c.customer_id)) ?? '',
          num(c.amount),
          num(c.amount_paid),
          num(Number(c.amount) - Number(c.amount_paid)),
          text(c.status),
        ])
      ),
    },
    {
      name: 'Gastos',
      rows: [['Fecha', 'Concepto', 'Categoría', 'Monto'] as Cell[]].concat(
        (expenses ?? []).map((e) => [text(e.spent_on), text(e.concept), text(e.category), num(e.amount)])
      ),
    },
    {
      name: 'Equipo',
      rows: [['Nombre', 'Cargo', 'Rol'] as Cell[]].concat((team ?? []).map((m) => [text(m.employee_name), text(m.role_title), text(m.role)])),
    },
  ];
  return { sheets, errors, counts: Object.fromEntries(sheets.map((sh) => [sh.name, sh.rows.length - 1])) };
}

export function downloadBlob(bytesOrString: string | Uint8Array, filename: string, type: string): void {
  const blob = new Blob([bytesOrString as BlobPart], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 800);
}

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
