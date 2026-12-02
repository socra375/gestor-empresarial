<script lang="ts">
  import { untrack } from 'svelte';
  import { t } from '../../stores/locale';
  import { updateReportPeriod } from '../../actions/reports';
  import { isReportPeriod, type ReportPeriod } from '../../utils/report';
  import type { Tables } from '../../types/database.types';

  interface Props {
    businessId: string;
    business: Tables<'businesses'> | null;
  }

  const { businessId, business }: Props = $props();

  const saved: ReportPeriod = untrack(() => (isReportPeriod(business?.report_period) ? business.report_period : 'semanal'));
  let period = $state<ReportPeriod>(saved);
  let submitting = $state(false);
  let message = $state<{ kind: 'error' | 'success'; text: string } | null>(null);

  const shortLabel = (p: ReportPeriod) => $t(p === 'mensual' ? 'cfg.rep_monthly_short' : 'cfg.rep_weekly_short').toLowerCase();

  async function handleSubmit(event: SubmitEvent) {
    event.preventDefault();
    message = null;
    submitting = true;
    try {
      await updateReportPeriod(businessId, period, $t('act.report_period_updated', { period: shortLabel(period) }));
      message = { kind: 'success', text: $t('cfg.rep_saved', { period: shortLabel(period) }) };
    } catch (err) {
      message = { kind: 'error', text: $t('cfg.rep_error', { msg: err instanceof Error ? err.message : String(err) }) };
    } finally {
      submitting = false;
    }
  }
</script>

<h2>{$t('cfg.rep_title')}</h2>
<p>{$t('cfg.rep_body')}</p>

<form onsubmit={handleSubmit}>
  <fieldset class="rep-choice">
    <legend class="sr-only">{$t('cfg.rep_title')}</legend>
    <label class:selected={period === 'semanal'}>
      <input type="radio" name="cfg-report-period" value="semanal" checked={period === 'semanal'} onchange={() => (period = 'semanal')} />
      {$t('cfg.rep_weekly')}
    </label>
    <label class:selected={period === 'mensual'}>
      <input type="radio" name="cfg-report-period" value="mensual" checked={period === 'mensual'} onchange={() => (period = 'mensual')} />
      {$t('cfg.rep_monthly')}
    </label>
  </fieldset>

  {#if message}
    <p role={message.kind === 'error' ? 'alert' : 'status'}>{message.text}</p>
  {/if}

  <button type="submit" disabled={submitting}>{$t('cfg.rep_save')}</button>
</form>

<style>
  .rep-choice {
    display: grid;
    gap: 0.5rem;
    margin: 0 0 1rem;
    padding: 0;
    border: 0;
  }

  .rep-choice label {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    margin: 0;
    padding: 0.7rem 1rem;
    border-radius: var(--r-md);
    border: 1px solid var(--border-strong);
    background: var(--surface);
    color: var(--text);
    font-size: 0.95rem;
    cursor: pointer;
  }

  .rep-choice label.selected {
    border-color: var(--primary);
    background: var(--primary-soft);
    color: var(--primary-ink);
    font-weight: 600;
  }

  .rep-choice label:has(input:focus-visible) {
    box-shadow: var(--ring);
  }
</style>
