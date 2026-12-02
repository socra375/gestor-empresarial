import type { Locale } from '../i18n';

/**
 * Igual que las fmt* del index.html legado, pero reciben el `locale` como
 * parámetro en vez de leer `currentLang` de un global — así son puras y
 * comprobables sin montar ningún estado de la app.
 */
export const LOCALE_MAP: Record<Locale, string> = {
  es: 'es-ES',
  en: 'en-US',
  fr: 'fr-FR',
  pt: 'pt-BR',
  de: 'de-DE',
  it: 'it-IT',
};

function toDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

export function fmtDate(value: Date | string, locale: Locale): string {
  return toDate(value).toLocaleDateString(LOCALE_MAP[locale]);
}

export function fmtDateTime(value: Date | string, locale: Locale): string {
  return toDate(value).toLocaleString(LOCALE_MAP[locale]);
}

export function fmtTime(value: Date | string, locale: Locale): string {
  return toDate(value).toLocaleTimeString(LOCALE_MAP[locale], { hour: '2-digit', minute: '2-digit' });
}

/** Día de la semana abreviado (p. ej. "lun.") -- para las etiquetas del gráfico del dashboard. */
export function fmtWeekdayShort(value: Date | string, locale: Locale): string {
  return toDate(value).toLocaleDateString(LOCALE_MAP[locale], { weekday: 'short' });
}

/** Fecha larga con mayúscula inicial (p. ej. "Miércoles, 24 de septiembre") -- para el saludo del Inicio. */
export function fmtDateLong(value: Date | string, locale: Locale): string {
  const formatted = toDate(value).toLocaleDateString(LOCALE_MAP[locale], {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

/** Mes y año con mayúscula inicial (p. ej. "Septiembre 2026") -- para el resumen mensual de la cuenta del cliente. */
export function fmtMonthYear(year: number, month: number, locale: Locale): string {
  const formatted = new Date(year, month, 1).toLocaleDateString(LOCALE_MAP[locale], {
    month: 'long',
    year: 'numeric',
  });
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

/** Importe con el símbolo de moneda del negocio y dos decimales: "RD$1,250.00". */
export function fmtMoney(amount: number, symbol: string | null | undefined): string {
  const n = Number.isFinite(amount) ? amount : 0;
  const sign = n < 0 ? '-' : '';
  return `${sign}${symbol ?? '$'}${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
