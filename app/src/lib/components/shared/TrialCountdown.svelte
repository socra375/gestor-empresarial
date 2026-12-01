<script lang="ts">
  import { onMount } from 'svelte';
  import { t, locale } from '../../stores/locale';
  import { businessAccess } from '../../stores/session';
  import { fmtDateTime } from '../../utils/format';
  import { splitRemaining, trialLevel } from '../../utils/trial';

  interface Props {
    /** compact: una línea (aviso arriba de Configuración); completo: cronómetro grande. */
    compact?: boolean;
    /** Margen lateral para la barra suelta del cuerpo de la app. */
    inset?: boolean;
    /** Solo se muestra en los últimos 2 días (aviso general de la app). */
    onlyWhenClose?: boolean;
    onDetails?: () => void;
  }
  const { compact = false, inset = false, onlyWhenClose = false, onDetails }: Props = $props();

  let now = $state(Date.now());
  onMount(() => {
    const id = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(id);
  });

  const access = $derived($businessAccess);
  // Solo la prueba tiene cuenta atrás: un plan pagado muestra su fecha de vencimiento en «Cambiar de plan»;
  // las cuentas ilimitadas (súper admin) no vencen.
  const active = $derived(access?.status === 'trial' && !access.is_super_admin && !!access.expires_at);
  const left = $derived(active ? Date.parse(access!.expires_at!) - now : 0);
  const parts = $derived(splitRemaining(left));
  const level = $derived(trialLevel(left));
  const visible = $derived(active && (!onlyWhenClose || trialLevel(left) !== ''));
  const pad = (n: number) => String(n).padStart(2, '0');
  const short = $derived(
    parts.d > 0
      ? $t('trial.time_dh', { d: parts.d, h: parts.h })
      : parts.h > 0
        ? $t('trial.time_hm', { h: parts.h, m: parts.m })
        : $t('trial.time_m', { m: parts.m })
  );
</script>

{#if visible}
  {#if compact}
    <div class="trial-bar" class:inset class:warn={level === 'warn'} class:danger={level === 'danger'} role="status">
      <span>{$t('trial.banner', { time: short })}</span>
      {#if onDetails}
        <button type="button" class="trial-bar-btn" onclick={onDetails}>{$t('trial.banner_btn')}</button>
      {/if}
    </div>
  {:else}
    <section class="trial-card" class:warn={level === 'warn'} class:danger={level === 'danger'} aria-labelledby="trial-title">
      <h3 id="trial-title">{$t('trial.title')}</h3>
      <div class="trial-clock" role="timer" aria-live="off">
        <div><b>{parts.d}</b><small>{$t('trial.d')}</small></div>
        <div><b>{pad(parts.h)}</b><small>{$t('trial.h')}</small></div>
        <div><b>{pad(parts.m)}</b><small>{$t('trial.m')}</small></div>
        <div><b>{pad(parts.s)}</b><small>{$t('trial.s')}</small></div>
      </div>
      <p class="trial-until">{$t('trial.until', { date: fmtDateTime(access!.expires_at!, $locale) })}</p>
    </section>
  {/if}
{/if}

<style>
  .trial-card {
    margin: 0 0 1.25rem;
    padding: 1.1rem 1.25rem;
    border-radius: var(--r-lg);
    border: 1px solid var(--border);
    background: var(--surface);
  }

  .trial-card h3 {
    margin: 0 0 0.75rem;
    font-size: 1rem;
  }

  .trial-clock {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.5rem;
    max-width: 22rem;
  }

  .trial-clock div {
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 0.55rem 0.25rem;
    border-radius: var(--r-md);
    background: var(--primary-soft);
    color: var(--primary-ink);
  }

  .trial-clock b {
    font-family: var(--font-display);
    font-size: 1.6rem;
    line-height: 1.1;
    font-variant-numeric: tabular-nums;
  }

  .trial-clock small {
    font-size: 0.72rem;
    opacity: 0.85;
  }

  .trial-card.warn .trial-clock div {
    background: var(--warn-soft);
    color: var(--warn-ink);
  }

  .trial-card.danger .trial-clock div {
    background: var(--danger-soft);
    color: var(--danger-ink);
  }

  .trial-until {
    margin: 0.75rem 0 0;
    color: var(--text-2);
    font-size: 0.9rem;
  }

  .trial-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    margin: 0 0 1rem;
    padding: 0.65rem 0.9rem;
    border-radius: var(--r-md);
    background: var(--primary-soft);
    color: var(--primary-ink);
    font-size: 0.92rem;
  }

  .trial-bar.inset {
    margin: 1rem 1.25rem 0;
  }

  .trial-bar.warn {
    background: var(--warn-soft);
    color: var(--warn-ink);
  }

  .trial-bar.danger {
    background: var(--danger-soft);
    color: var(--danger-ink);
  }

  .trial-bar-btn {
    padding: 0.3rem 0.8rem;
    border-radius: var(--r-pill);
    border: 1px solid currentColor;
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: 0.85rem;
    cursor: pointer;
  }
</style>
