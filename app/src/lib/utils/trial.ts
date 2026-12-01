/** Descompone una duración en milisegundos en días, horas, minutos y segundos (nunca negativos). */
export function splitRemaining(ms: number): { d: number; h: number; m: number; s: number } {
  const t = Math.max(0, Math.floor(ms / 1000));
  return { d: Math.floor(t / 86400), h: Math.floor((t % 86400) / 3600), m: Math.floor((t % 3600) / 60), s: t % 60 };
}

export type TrialLevel = '' | 'warn' | 'danger';
/** Color del cronómetro: aviso en los últimos 2 días, alerta en el último. */
export function trialLevel(ms: number): TrialLevel {
  return ms <= 86_400_000 ? 'danger' : ms <= 2 * 86_400_000 ? 'warn' : '';
}
