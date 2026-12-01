<script lang="ts">
  import { t } from '../../stores/locale';
  import { onMount } from 'svelte';
  import { businessAccess, currentUserId } from '../../stores/session';
  import { canExportData, exportBusinessData } from '../../actions/exportData';
  import { signOut } from '../../actions/auth';
  import { teamWhatsappHref } from '../../utils/whatsapp';
  import LegalFooter from '../legal/LegalFooter.svelte';

  const status = $derived($businessAccess?.status ?? 'expired');
  const reason = $derived($businessAccess?.reason ?? null);
  const titleKey = $derived(
    status === 'blocked' ? 'blocked.title_blocked' : status === 'paused' ? 'blocked.title_paused' : 'blocked.title_expired'
  );
  const bodyKey = $derived(
    status === 'blocked' ? 'blocked.body_blocked' : status === 'paused' ? 'blocked.body_paused' : 'blocked.body_expired'
  );
  const whatsappHref = $derived(teamWhatsappHref($t('blocked.whatsapp_message')));

  // Con la prueba o el plan vencido (no bloqueado ni en pausa) la dueña aún puede llevarse sus datos.
  let canExport = $state(false);
  let exporting = $state<'xlsx' | 'csv' | null>(null);
  let exportNote = $state<{ kind: 'error' | 'success'; text: string } | null>(null);

  onMount(async () => {
    const userId = $currentUserId;
    if (status === 'expired' && userId) canExport = await canExportData(userId);
  });

  async function download(kind: 'xlsx' | 'csv') {
    const userId = $currentUserId;
    if (!userId || exporting) return;
    exportNote = null;
    exporting = kind;
    try {
      const { errors } = await exportBusinessData(kind, userId);
      if (errors.length) exportNote = { kind: 'error', text: $t('blocked.export_partial', { msg: errors.join('; ') }) };
    } catch (err) {
      exportNote = { kind: 'error', text: $t('blocked.export_error', { msg: err instanceof Error ? err.message : String(err) }) };
    } finally {
      exporting = null;
    }
  }
</script>

<div class="blocked-page">
  <main class="blocked-card" aria-labelledby="blocked-title">
    <h1 id="blocked-title">{$t(titleKey)}</h1>
    <p>{$t(bodyKey)}</p>
    {#if reason}
      <p class="blocked-reason">{$t('blocked.reason', { reason })}</p>
    {/if}
    <p class="blocked-safe">{$t('blocked.data_safe')}</p>
    {#if canExport}
      <section class="blocked-export" aria-labelledby="blocked-export-title">
        <h2 id="blocked-export-title">{$t('blocked.export_title')}</h2>
        <p>{$t('blocked.export_body')}</p>
        <div class="blocked-actions">
          <button type="button" class="export-primary" onclick={() => download('xlsx')} disabled={exporting !== null}>
            {exporting === 'xlsx' ? $t('blocked.export_busy') : $t('blocked.export_xlsx')}
          </button>
          <button type="button" class="secondary" onclick={() => download('csv')} disabled={exporting !== null}>
            {exporting === 'csv' ? $t('blocked.export_busy') : $t('blocked.export_csv')}
          </button>
        </div>
        {#if exportNote}
          <p role={exportNote.kind === 'error' ? 'alert' : 'status'} class="blocked-reason">{exportNote.text}</p>
        {/if}
      </section>
    {/if}
    <div class="blocked-actions">
      <a href={whatsappHref} target="_blank" rel="noopener noreferrer" role="button">{$t('blocked.contact')}</a>
      <button type="button" class="secondary" onclick={() => signOut()}>{$t('blocked.logout')}</button>
    </div>
    <div class="blocked-legal"><LegalFooter compact /></div>
  </main>
</div>

<style>
  .blocked-page {
    position: fixed;
    inset: 0;
    overflow-y: auto;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 32px 16px;
    background: linear-gradient(135deg, #0f1311 0%, #14352b 55%, #065f46 100%);
  }

  .blocked-legal {
    margin-top: 24px;
  }

  .blocked-card {
    width: min(520px, 100%);
    padding: 32px 28px;
    border-radius: 16px;
    background: var(--bg);
    color: var(--text);
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.35);
  }

  h1 {
    margin: 0 0 12px;
    font-size: 1.6rem;
  }

  .blocked-reason {
    font-style: italic;
  }

  .blocked-safe {
    padding: 10px 12px;
    border-radius: 8px;
    background: var(--surface-2);
    font-weight: 600;
  }

  .blocked-export {
    margin-top: 20px;
    padding-top: 16px;
    border-top: 1px solid var(--border);
  }

  .blocked-export h2 {
    margin: 0 0 6px;
    font-size: 1.1rem;
  }

  .export-primary {
    background-color: var(--primary);
    border-color: var(--primary);
    color: var(--primary-fg);
    font-weight: 600;
  }

  button:disabled {
    opacity: 0.6;
    cursor: progress;
  }

  .blocked-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    margin-top: 20px;
  }
</style>
