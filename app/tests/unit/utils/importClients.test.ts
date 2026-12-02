import { describe, expect, it } from 'vitest';
import { DecompressionStream as NodeDecompressionStream } from 'node:stream/web';
import { parseCsv, parseXlsx, mapColumns, prepareImport } from '../../../src/lib/utils/importClients';
import { buildXlsx } from '../../../src/lib/utils/export';

// jsdom no trae DecompressionStream; Node sí.
if (typeof globalThis.DecompressionStream === 'undefined') {
  (globalThis as unknown as { DecompressionStream: unknown }).DecompressionStream = NodeDecompressionStream;
}

// Generados con python-zipfile: uno comprimido (deflate, como lo guarda Excel) y otro sin comprimir.
const XLSX_DEFLATED = 'UEsDBBQAAAAIAPcDgl3HHBc8CgAAAAgAAAATAAAAW0NvbnRlbnRfVHlwZXNdLnhtbLMJqSxILda3AwBQSwMEFAAAAAgA9wOCXYJB/eGTAAAA5gAAAA8AAAB4bC93b3JrYm9vay54bWyNjzEOwjAMRa8S+QC4MIBUtV1g6TFC65KIJI7sIDg+UUt3Jn//bz/L3ZvleWd+mk8MSXtwpeQWUSdH0eqBM6WaLCzRltrKAzUL2VkdUYkBT01zxmh9go3Qyj8MXhY/0Y2nV6RUNohQsMVzUuezwtCtF/RXTbKRergGX+dJwazuOPdwBCOtr0LG+QI4dLgv4v7b8AVQSwMEFAAAAAgA9wOCXagvguh7AAAApQAAABoAAAB4bC9fcmVscy93b3JrYm9vay54bWwucmVsc1WOSwrDMAxErxJ0gCh00dJie59tyQVMotoh8QdJ0PT2NV2lq5lh4M2YJ+1e15IlrlW6I+1ZLETV+kCUOVLy0pdKuTWvwslrixyw+nnzgfAyDFfkMwOcOTO7cbHA43KDbvpUsnA04zmQWngX3iQSqeBP7n1bAXQG/165L1BLAwQUAAAACAD3A4Jd2cJ1OYoAAADFAAAAFAAAAHhsL3NoYXJlZFN0cmluZ3MueG1sXc5NCsJADIbhqww9gCkuXMg4ILgWKV4gauoU5o8kC+mNuvAUvZitFUGXed5vESui5hFDkl3lVcsWQK6eIsoqF0pTaTNH1OnkO0hhwpt4Io0B1nW9gYhdqpyVzll1xxwvTBbUWZhl0TOFcWhzyv9hn9CcxoGp/y08xyYLmsX5Q4fxif2X3nOY/ncvUEsDBBQAAAAIAPcDgl3yEFSAswAAAF8BAAAYAAAAeGwvd29ya3NoZWV0cy9zaGVldDkueG1sdZDtCsIgGIVvZXgBvepYVDihjzvoCmRZG00d+rLt8rMVZkH/POc5PqBicv4eWq2xmE1vQ01axGEHEJpWGxVWbtA2kqvzRmGM/gZh8FpdlkumB07pGozqLJFi6U4KlRTeTYWvCYtt8zzsGSmwJiHmUVIBoxTQvNkhZywxiI4k4knEszH/EfGl3dBtVVWU0T+uMrnKzFV+u44v1tm+s/qMPm66IAXKWQDG3TN8zJA9HdKfygdQSwECFAMUAAAACAD3A4JdxxwXPAoAAAAIAAAAEwAAAAAAAAAAAAAAgAEAAAAAW0NvbnRlbnRfVHlwZXNdLnhtbFBLAQIUAxQAAAAIAPcDgl2CQf3hkwAAAOYAAAAPAAAAAAAAAAAAAACAATsAAAB4bC93b3JrYm9vay54bWxQSwECFAMUAAAACAD3A4JdqC+C6HsAAAClAAAAGgAAAAAAAAAAAAAAgAH7AAAAeGwvX3JlbHMvd29ya2Jvb2sueG1sLnJlbHNQSwECFAMUAAAACAD3A4Jd2cJ1OYoAAADFAAAAFAAAAAAAAAAAAAAAgAGuAQAAeGwvc2hhcmVkU3RyaW5ncy54bWxQSwECFAMUAAAACAD3A4Jd8hBUgLMAAABfAQAAGAAAAAAAAAAAAAAAgAFqAgAAeGwvd29ya3NoZWV0cy9zaGVldDkueG1sUEsFBgAAAAAFAAUATgEAAFMDAAAAAA==';
const XLSX_STORED = 'UEsDBBQAAAAAAPcDgl3HHBc8CAAAAAgAAAATAAAAW0NvbnRlbnRfVHlwZXNdLnhtbDxUeXBlcy8+UEsDBBQAAAAAAPcDgl2CQf3h5gAAAOYAAAAPAAAAeGwvd29ya2Jvb2sueG1sPHdvcmtib29rIHhtbG5zPSJodHRwOi8vc2NoZW1hcy5vcGVueG1sZm9ybWF0cy5vcmcvc3ByZWFkc2hlZXRtbC8yMDA2L21haW4iIHhtbG5zOnI9Imh0dHA6Ly9zY2hlbWFzLm9wZW54bWxmb3JtYXRzLm9yZy9vZmZpY2VEb2N1bWVudC8yMDA2L3JlbGF0aW9uc2hpcHMiPjxzaGVldHM+PHNoZWV0IG5hbWU9IkNsaWVudGVzIiBzaGVldElkPSIxIiByOmlkPSJySWQ3Ii8+PC9zaGVldHM+PC93b3JrYm9vaz5QSwMEFAAAAAAA9wOCXagvguilAAAApQAAABoAAAB4bC9fcmVscy93b3JrYm9vay54bWwucmVsczxSZWxhdGlvbnNoaXBzIHhtbG5zPSJodHRwOi8vc2NoZW1hcy5vcGVueG1sZm9ybWF0cy5vcmcvcGFja2FnZS8yMDA2L3JlbGF0aW9uc2hpcHMiPjxSZWxhdGlvbnNoaXAgSWQ9InJJZDciIFR5cGU9IngiIFRhcmdldD0id29ya3NoZWV0cy9zaGVldDkueG1sIi8+PC9SZWxhdGlvbnNoaXBzPlBLAwQUAAAAAAD3A4Jd2cJ1OcUAAADFAAAAFAAAAHhsL3NoYXJlZFN0cmluZ3MueG1sPHNzdCB4bWxucz0iaHR0cDovL3NjaGVtYXMub3BlbnhtbGZvcm1hdHMub3JnL3NwcmVhZHNoZWV0bWwvMjAwNi9tYWluIj48c2k+PHQ+Tm9tYnJlPC90Pjwvc2k+PHNpPjx0PlRlbMOpZm9ubzwvdD48L3NpPjxzaT48dD5BbmEgUMOpcmV6PC90Pjwvc2k+PHNpPjxyPjx0PlJvc2EgPC90Pjwvcj48cj48dD5Ew61hejwvdD48L3I+PC9zaT48L3NzdD5QSwMEFAAAAAAA9wOCXfIQVIBfAQAAXwEAABgAAAB4bC93b3Jrc2hlZXRzL3NoZWV0OS54bWw8d29ya3NoZWV0IHhtbG5zPSJodHRwOi8vc2NoZW1hcy5vcGVueG1sZm9ybWF0cy5vcmcvc3ByZWFkc2hlZXRtbC8yMDA2L21haW4iPjxzaGVldERhdGE+PHJvdyByPSIxIj48YyByPSJBMSIgdD0icyI+PHY+MDwvdj48L2M+PGMgcj0iQjEiIHQ9InMiPjx2PjE8L3Y+PC9jPjwvcm93Pjxyb3cgcj0iMiI+PGMgcj0iQTIiIHQ9InMiPjx2PjI8L3Y+PC9jPjxjIHI9IkIyIj48dj44MDk1NTUwMTAxPC92PjwvYz48L3Jvdz48cm93IHI9IjMiPjxjIHI9IkEzIiB0PSJzIj48dj4zPC92PjwvYz48YyByPSJDMyIgdD0iaW5saW5lU3RyIj48aXM+PHQ+eDwvdD48L2lzPjwvYz48L3Jvdz48L3NoZWV0RGF0YT48L3dvcmtzaGVldD5QSwECFAMUAAAAAAD3A4JdxxwXPAgAAAAIAAAAEwAAAAAAAAAAAAAAgAEAAAAAW0NvbnRlbnRfVHlwZXNdLnhtbFBLAQIUAxQAAAAAAPcDgl2CQf3h5gAAAOYAAAAPAAAAAAAAAAAAAACAATkAAAB4bC93b3JrYm9vay54bWxQSwECFAMUAAAAAAD3A4JdqC+C6KUAAAClAAAAGgAAAAAAAAAAAAAAgAFMAQAAeGwvX3JlbHMvd29ya2Jvb2sueG1sLnJlbHNQSwECFAMUAAAAAAD3A4Jd2cJ1OcUAAADFAAAAFAAAAAAAAAAAAAAAgAEpAgAAeGwvc2hhcmVkU3RyaW5ncy54bWxQSwECFAMUAAAAAAD3A4Jd8hBUgF8BAABfAQAAGAAAAAAAAAAAAAAAgAEgAwAAeGwvd29ya3NoZWV0cy9zaGVldDkueG1sUEsFBgAAAAAFAAUATgEAALUEAAAAAA==';
const bytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer;

describe('parseCsv', () => {
  it('lee comillas, comas dentro de un campo, saltos de línea internos y BOM', () => {
    const rows = parseCsv('﻿Nombre,Notas\r\n"Pérez, Ana","dijo ""hola""\nluego"\r\nRosa,\r\n');
    expect(rows).toEqual([['Nombre', 'Notas'], ['Pérez, Ana', 'dijo "hola"\nluego'], ['Rosa', '']]);
  });

  it('detecta punto y coma (Excel en español) y tabulador', () => {
    expect(parseCsv('Nombre;Teléfono\nAna;809\n')).toEqual([['Nombre', 'Teléfono'], ['Ana', '809']]);
    expect(parseCsv('Nombre\tTeléfono\nAna\t809')).toEqual([['Nombre', 'Teléfono'], ['Ana', '809']]);
  });

  it('ignora las filas vacías', () => {
    expect(parseCsv('a,b\n\n,\nc,d\n')).toEqual([['a', 'b'], ['c', 'd']]);
  });
});

describe('parseXlsx', () => {
  it('lee un .xlsx comprimido: hoja según el libro, textos compartidos, formato enriquecido y teléfono numérico', async () => {
    const rows = await parseXlsx(bytes(XLSX_DEFLATED));
    expect(rows).toEqual([['Nombre', 'Teléfono'], ['Ana Pérez', '8095550101'], ['Rosa Díaz', '', 'x']]);
  });

  it('lee también un .xlsx sin comprimir', async () => {
    expect(await parseXlsx(bytes(XLSX_STORED))).toHaveLength(3);
  });

  it('lee el .xlsx que genera la propia exportación de la app (ida y vuelta)', async () => {
    const out = buildXlsx([{ name: 'Clientes', rows: [['Nombre', 'Teléfono'], ['Luisa', '849-555-0104'], ['Marta', 8295550105]] }]);
    const rows = await parseXlsx(out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer);
    expect(rows).toEqual([['Nombre', 'Teléfono'], ['Luisa', '849-555-0104'], ['Marta', '8295550105']]);
  });

  it('un archivo que no es .xlsx da un error claro', async () => {
    await expect(parseXlsx(new TextEncoder().encode('hola, esto no es un zip').buffer as ArrayBuffer)).rejects.toThrow(/xlsx/i);
  });
});

describe('mapColumns', () => {
  it('reconoce títulos en español, inglés y con acentos, y une Nombre + Apellido', () => {
    expect(mapColumns(['Nombre', 'Apellidos', 'Celular', 'E-mail', 'Dirección', 'Observaciones'])).toEqual({
      name: [0, 1], phone: 2, email: 3, address: 4, notes: 5, positional: false,
    });
    expect(mapColumns(['Full Name', 'Phone', 'Email'])).toMatchObject({ name: [0], phone: 1, email: 2 });
    expect(mapColumns(['TELÉFONO', 'CLIENTE'])).toMatchObject({ name: [1], phone: 0 });
  });

  it('sin títulos reconocibles asume Nombre, Teléfono, Correo y lo avisa', () => {
    expect(mapColumns(['Ana Pérez', '809-555-0101', 'ana@x.com'])).toMatchObject({ name: [0], phone: 1, email: 2, positional: true });
  });
});

describe('prepareImport', () => {
  const existing = [{ name: 'Ana Pérez', phone: '809-555-0101' }, { name: 'Sin Tel', phone: null }];

  it('marca nuevos, duplicados (por teléfono, con o sin código de país, o por nombre sin teléfono) y filas sin nombre', () => {
    const plan = prepareImport(
      [
        ['Nombre', 'Teléfono', 'Correo'],
        ['Ana P.', '(809) 555-0101', ''],
        ['Rosa Díaz', '829-555-0102', 'rosa@x.com'],
        ['Rosa Otra', '+1 829 555 0102', ''],
        ['', '849-555-0103', ''],
        ['sin tel', '', ''],
        ['Luisa Gómez', '', ''],
        ['LUISA GÓMEZ', '', ''],
        ['Marta', '1', ''],
      ],
      existing
    );
    expect(plan.items.map((i) => [i.name, i.status])).toEqual([
      ['Ana P.', 'dup'], ['Rosa Díaz', 'new'], ['Rosa Otra', 'dup'], ['', 'invalid'], ['sin tel', 'dup'], ['Luisa Gómez', 'new'], ['LUISA GÓMEZ', 'dup'], ['Marta', 'new'],
    ]);
    expect(plan.noNameColumn).toBe(false);
  });

  it('sin columna de nombre lo dice, y con una sola fila de títulos no hay clientes', () => {
    expect(prepareImport([['Teléfono', 'Correo'], ['809-555-0101', 'a@b.c']], []).noNameColumn).toBe(true);
    expect(prepareImport([['Nombre', 'Teléfono']], []).items).toEqual([]);
    expect(prepareImport([], []).items).toEqual([]);
  });

  it('sin títulos, la primera fila también es un cliente', () => {
    const plan = prepareImport([['Ana Pérez', '809-555-0199'], ['Rosa', '829-555-0102']], []);
    expect(plan.positional).toBe(true);
    expect(plan.items.map((i) => i.name)).toEqual(['Ana Pérez', 'Rosa']);
  });
});
