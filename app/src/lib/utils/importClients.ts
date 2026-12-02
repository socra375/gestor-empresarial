// Importación de clientes desde una hoja de cálculo (.csv o .xlsx). Todo en el navegador y sin dependencias:
// un .xlsx es un zip de XML (se lee con DecompressionStream) y el CSV se interpreta a mano.
import type { Tables } from '../types/database.types';

export type Row = string[];

// ---------- CSV ----------
/** Interpreta CSV (comillas, saltos de línea dentro de campos, BOM) y detecta el separador: coma, punto y coma o tabulador. */
export function parseCsv(input: string): Row[] {
  const text = input.replace(/^﻿/, '');
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const delimiter = ([',', ';', '\t'] as const)
    .map((d) => ({ d, n: firstLine.split(d).length }))
    .sort((a, b) => b.n - a.n)[0]!.d;

  const rows: Row[] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

// ---------- XLSX ----------
const dec = new TextDecoder();

interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  offset: number;
}

function listZip(bytes: Uint8Array): ZipEntry[] {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65_557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('El archivo no es un .xlsx válido.');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const entries: ZipEntry[] = [];
  for (let i = 0; i < count; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('El archivo no es un .xlsx válido.');
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    entries.push({
      name: dec.decode(bytes.subarray(p + 46, p + 46 + nameLen)),
      method: dv.getUint16(p + 10, true),
      compressedSize: dv.getUint32(p + 20, true),
      offset: dv.getUint32(p + 42, true),
    });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

async function readEntry(bytes: Uint8Array, entry: ZipEntry): Promise<string> {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const start = entry.offset + 30 + dv.getUint16(entry.offset + 26, true) + dv.getUint16(entry.offset + 28, true);
  const raw = bytes.subarray(start, start + entry.compressedSize);
  if (entry.method === 0) return dec.decode(raw);
  if (entry.method !== 8) throw new Error('El archivo usa una compresión que no se puede leer.');
  if (typeof DecompressionStream === 'undefined') throw new Error('XLSX_UNSUPPORTED');
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  void writer.write(raw as BufferSource).then(() => writer.close());
  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.length;
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return dec.decode(out);
}

const colIndex = (ref: string): number => {
  let n = 0;
  for (const ch of ref.replace(/[^A-Z]/gi, '').toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

/** Lee la primera hoja de un .xlsx y devuelve sus filas como texto. */
export async function parseXlsx(buffer: ArrayBuffer): Promise<Row[]> {
  const bytes = new Uint8Array(buffer);
  const entries = listZip(bytes);
  const find = (name: string) => entries.find((e) => e.name === name);

  const parser = new DOMParser();
  const xml = async (name: string) => {
    const e = find(name);
    return e ? parser.parseFromString(await readEntry(bytes, e), 'application/xml') : null;
  };

  // La primera hoja según el libro (no siempre es sheet1.xml).
  let sheetPath = 'xl/worksheets/sheet1.xml';
  const wb = await xml('xl/workbook.xml');
  const rels = await xml('xl/_rels/workbook.xml.rels');
  const firstSheet = wb?.getElementsByTagName('sheet')[0];
  const rid = firstSheet?.getAttribute('r:id') ?? firstSheet?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
  if (rid && rels) {
    const rel = [...rels.getElementsByTagName('Relationship')].find((r) => r.getAttribute('Id') === rid);
    const target = rel?.getAttribute('Target');
    if (target) sheetPath = target.startsWith('/') ? target.slice(1) : `xl/${target}`;
  }
  const sheet = await xml(sheetPath);
  if (!sheet) throw new Error('No encontré la hoja de datos en el archivo.');

  const shared: string[] = [];
  const sst = await xml('xl/sharedStrings.xml');
  if (sst) {
    for (const si of [...sst.getElementsByTagName('si')]) {
      shared.push([...si.getElementsByTagName('t')].map((t) => t.textContent ?? '').join(''));
    }
  }

  const rows: Row[] = [];
  for (const r of [...sheet.getElementsByTagName('row')]) {
    const row: string[] = [];
    for (const c of [...r.getElementsByTagName('c')]) {
      const idx = colIndex(c.getAttribute('r') ?? '');
      const type = c.getAttribute('t');
      let value = '';
      if (type === 'inlineStr') value = [...c.getElementsByTagName('t')].map((t) => t.textContent ?? '').join('');
      else {
        const v = c.getElementsByTagName('v')[0]?.textContent ?? '';
        if (type === 's') value = shared[Number(v)] ?? '';
        else if (type === 'b') value = v === '1' ? 'Sí' : 'No';
        else if (v !== '' && /^-?\d+(\.\d+)?(E[+-]?\d+)?$/i.test(v) && Number.isFinite(Number(v))) {
          // Un teléfono guardado como número no debe salir como 8.0955E9.
          const n = Number(v);
          value = Number.isInteger(n) ? String(BigInt(Math.round(n))) : v;
        } else value = v;
      }
      if (idx >= 0) row[idx] = value;
    }
    for (let i = 0; i < row.length; i++) row[i] ??= '';
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

function readAsArrayBuffer(file: Blob): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === 'function') return file.arrayBuffer();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error('No se pudo leer el archivo.'));
    reader.readAsArrayBuffer(file);
  });
}

/** Lee un archivo del usuario: .xlsx/.xlsm por su contenido, el resto como texto CSV. */
export async function readSpreadsheet(file: File): Promise<Row[]> {
  const buffer = await readAsArrayBuffer(file);
  const isZip = new Uint8Array(buffer.slice(0, 4)).join(',') === '80,75,3,4';
  if (isZip || /\.xls[xm]$/i.test(file.name)) return parseXlsx(buffer);
  return parseCsv(dec.decode(buffer));
}

// ---------- Columnas ----------
export interface ColumnMap {
  name: number[];
  phone: number;
  email: number;
  address: number;
  notes: number;
  /** true cuando no había títulos reconocibles y se asumió el orden Nombre, Teléfono, Correo. */
  positional: boolean;
}

const norm = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const SYNONYMS = {
  name: ['nombre', 'nombres', 'nombre completo', 'cliente', 'clientes', 'name', 'full name', 'contacto', 'customer', 'nom', 'nome'],
  surname: ['apellido', 'apellidos', 'surname', 'last name', 'lastname'],
  phone: ['telefono', 'tel', 'celular', 'movil', 'whatsapp', 'phone', 'mobile', 'numero', 'cell', 'telefone', 'telephone'],
  email: ['correo', 'email', 'e mail', 'correo electronico', 'mail', 'courriel'],
  address: ['direccion', 'address', 'domicilio', 'adresse', 'endereco'],
  notes: ['notas', 'nota', 'observaciones', 'comentarios', 'notes', 'comments'],
} as const;

export function mapColumns(header: Row): ColumnMap {
  const find = (list: readonly string[]) => header.findIndex((h) => list.includes(norm(h ?? '')));
  const name = find(SYNONYMS.name);
  const surname = find(SYNONYMS.surname);
  const map: ColumnMap = {
    name: name >= 0 ? (surname >= 0 ? [name, surname] : [name]) : surname >= 0 ? [surname] : [],
    phone: find(SYNONYMS.phone),
    email: find(SYNONYMS.email),
    address: find(SYNONYMS.address),
    notes: find(SYNONYMS.notes),
    positional: false,
  };
  const recognized = map.name.length > 0 || map.phone >= 0 || map.email >= 0 || map.address >= 0 || map.notes >= 0;
  if (!recognized) return { name: [0], phone: header.length > 1 ? 1 : -1, email: header.length > 2 ? 2 : -1, address: -1, notes: -1, positional: true };
  return map;
}

// ---------- Preparación ----------
export type ImportStatus = 'new' | 'dup' | 'invalid';

export interface ImportItem {
  name: string;
  phone: string;
  email: string;
  address: string;
  notes: string;
  status: ImportStatus;
}

export interface ImportPlan {
  items: ImportItem[];
  positional: boolean;
  noNameColumn: boolean;
}

const digitsOf = (s: string) => s.replace(/\D/g, '');

function samePhone(a: string, b: string): boolean {
  const x = digitsOf(a);
  const y = digitsOf(b);
  if (x.length < 7 || y.length < 7) return false;
  return x === y || x.endsWith(y) || y.endsWith(x);
}

/** Convierte las filas leídas en clientes listos para crear, marcando los duplicados (por teléfono o nombre) y las filas sin nombre. */
export function prepareImport(rows: Row[], existing: Pick<Tables<'customers'>, 'name' | 'phone'>[]): ImportPlan {
  if (rows.length === 0) return { items: [], positional: false, noNameColumn: false };
  const map = mapColumns(rows[0]!);
  const noNameColumn = map.name.length === 0;
  const dataRows = map.positional ? rows : rows.slice(1);
  const cell = (r: Row, i: number) => (i >= 0 ? (r[i] ?? '').trim() : '');

  const seenPhones: string[] = existing.map((c) => c.phone ?? '').filter(Boolean);
  const seenNames = new Set(existing.map((c) => norm(c.name)));

  const items: ImportItem[] = dataRows.map((r) => {
    const name = map.name.map((i) => cell(r, i)).filter(Boolean).join(' ').slice(0, 120);
    const item: ImportItem = {
      name,
      phone: cell(r, map.phone),
      email: cell(r, map.email),
      address: cell(r, map.address),
      notes: cell(r, map.notes),
      status: 'new',
    };
    if (!name) {
      item.status = 'invalid';
      return item;
    }
    const dupPhone = item.phone !== '' && seenPhones.some((p) => samePhone(p, item.phone));
    const dupName = item.phone === '' && seenNames.has(norm(name));
    if (dupPhone || dupName) {
      item.status = 'dup';
      return item;
    }
    if (item.phone) seenPhones.push(item.phone);
    seenNames.add(norm(name));
    return item;
  });
  return { items, positional: map.positional, noNameColumn };
}

export const TEMPLATE_ROWS: Row[] = [
  ['Nombre', 'Teléfono', 'Correo', 'Dirección', 'Notas'],
  ['Ana Pérez', '809-555-0101', 'ana@correo.com', '', 'Prefiere citas por la tarde'],
  ['Rosa Díaz', '829-555-0102', '', 'Calle 5 #12', ''],
];

/** Límite de clientes del plan (el mismo que aplica la base): prueba y Mensual 15, Semestral 90, Anual y cuentas ilimitadas sin tope. */
export function planCustomerLimit(access: { plan: string | null; trial_plan: string | null; is_super_admin: boolean } | null): number | null {
  if (!access || access.is_super_admin) return null;
  const plan = access.plan === 'prueba' ? (access.trial_plan ?? 'mensual') : access.plan;
  return plan === 'mensual' ? 15 : plan === 'semestral' ? 90 : null;
}
