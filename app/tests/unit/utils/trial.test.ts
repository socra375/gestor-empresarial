import { describe, expect, it } from 'vitest';
import { splitRemaining, trialLevel } from '../../../src/lib/utils/trial';

describe('cronómetro de la prueba', () => {
  it('descompone en días, horas, minutos y segundos', () => {
    expect(splitRemaining(((6 * 24 + 23) * 3600 + 59 * 60 + 58) * 1000)).toEqual({ d: 6, h: 23, m: 59, s: 58 });
    expect(splitRemaining(0)).toEqual({ d: 0, h: 0, m: 0, s: 0 });
  });

  it('nunca devuelve valores negativos si la prueba ya venció', () => {
    expect(splitRemaining(-5000)).toEqual({ d: 0, h: 0, m: 0, s: 0 });
  });

  it('avisa en los últimos 2 días y alerta en el último', () => {
    const day = 86_400_000;
    expect(trialLevel(5 * day)).toBe('');
    expect(trialLevel(2 * day)).toBe('warn');
    expect(trialLevel(day)).toBe('danger');
    expect(trialLevel(-1)).toBe('danger');
  });
});
