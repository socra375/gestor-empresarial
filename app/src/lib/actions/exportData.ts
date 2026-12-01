import { neon } from '../api/client';
import { getBusinessById } from '../api/businesses';
import {
  buildExportSheets,
  buildXlsx,
  buildZip,
  toCsv,
  downloadBlob,
  XLSX_MIME,
  type ExportTable,
} from '../utils/export';

const PAGE = 1000;

/**
 * Con el plan vencido la base solo deja leer su negocio al dueño (y nada de escribir): si esta lectura
 * devuelve el negocio, esta persona es la dueña y puede llevarse sus datos.
 */
export async function canExportData(userId: string): Promise<boolean> {
  try {
    return (await getBusinessById(userId)) !== null;
  } catch {
    return false;
  }
}

// La API de datos corta cada respuesta en páginas: se piden todas hasta que una venga incompleta.
async function readAllRows(table: ExportTable, businessId: string): Promise<Record<string, unknown>[]> {
  const rows: Record<string, unknown>[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await (neon as unknown as { from: (t: string) => any }) // eslint-disable-line @typescript-eslint/no-explicit-any
      .from(table)
      .select('*')
      .eq('business_id', businessId)
      .order('created_at', { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    const page = (data ?? []) as Record<string, unknown>[];
    rows.push(...page);
    if (page.length < PAGE) return rows;
  }
}

const slugOf = (name: string | null | undefined): string =>
  (name ?? 'negocio')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'negocio';

export interface ExportResult {
  errors: string[];
  counts: Record<string, number>;
}

/** Descarga todos los datos del negocio como Excel (.xlsx) o como un .zip con un CSV por tabla. */
export async function exportBusinessData(kind: 'xlsx' | 'csv', userId: string): Promise<ExportResult> {
  const business = await getBusinessById(userId);
  if (!business) throw new Error('No hay un negocio que exportar con esta cuenta.');
  const { sheets, errors, counts } = await buildExportSheets((table) => readAllRows(table, userId));
  const stamp = new Date().toISOString().slice(0, 10);
  const slug = slugOf(business.name);
  if (kind === 'xlsx') {
    downloadBlob(buildXlsx(sheets), `${slug}-datos-${stamp}.xlsx`, XLSX_MIME);
  } else {
    downloadBlob(
      buildZip(sheets.map((sh) => ({ name: `${sh.name}.csv`, data: toCsv(sh.rows) }))),
      `${slug}-datos-${stamp}.zip`,
      'application/zip'
    );
  }
  return { errors, counts };
}
