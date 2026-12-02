<script lang="ts">
  import { t } from '../../stores/locale';
  import { customers as customersStore } from '../../stores/customers';
  import { businessAccess } from '../../stores/session';
  import { importCustomers } from '../../actions/customers';
  import { readSpreadsheet, prepareImport, planCustomerLimit, TEMPLATE_ROWS, type ImportPlan } from '../../utils/importClients';
  import { toCsv, downloadBlob } from '../../utils/export';
  import Modal from '../shared/Modal.svelte';
  import type { TranslationKey } from '../../i18n';

  interface Props {
    businessId: string;
    onClose: () => void;
  }

  const { businessId, onClose }: Props = $props();

  type Stage = 'choose' | 'preview' | 'done';
  let stage = $state<Stage>('choose');
  let busy = $state(false);
  let error = $state('');
  let result = $state('');
  let plan = $state<ImportPlan | null>(null);

  const PREVIEW_ROWS = 8;
  const STATUS_KEY: Record<'new' | 'dup' | 'invalid', TranslationKey> = {
    new: 'imp.st_new',
    dup: 'imp.st_dup',
    invalid: 'imp.st_invalid',
  };

  const ready = $derived(plan?.items.filter((i) => i.status === 'new') ?? []);
  const dups = $derived(plan?.items.filter((i) => i.status === 'dup').length ?? 0);
  const invalid = $derived(plan?.items.filter((i) => i.status === 'invalid').length ?? 0);
  const limit = $derived(planCustomerLimit($businessAccess));
  const room = $derived(limit === null ? Infinity : Math.max(0, limit - $customersStore.length));
  const toImport = $derived(ready.slice(0, room));

  function downloadTemplate() {
    downloadBlob(toCsv(TEMPLATE_ROWS), 'plantilla-clientes.csv', 'text/csv;charset=utf-8');
  }

  async function onFile(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    error = '';
    busy = true;
    try {
      if (/\.xls$/i.test(file.name)) throw new Error('OLD_XLS');
      const rows = await readSpreadsheet(file);
      const next = prepareImport(rows, $customersStore);
      if (next.noNameColumn) throw new Error('NO_NAME_COLUMN');
      if (next.items.length === 0) throw new Error('EMPTY');
      plan = next;
      stage = 'preview';
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      error =
        msg === 'OLD_XLS' ? $t('imp.old_xls')
        : msg === 'XLSX_UNSUPPORTED' ? $t('imp.xlsx_unsupported')
        : msg === 'NO_NAME_COLUMN' ? $t('imp.no_name_col')
        : msg === 'EMPTY' ? $t('imp.empty')
        : $t('imp.error_read', { msg });
    } finally {
      busy = false;
    }
  }

  async function confirm() {
    if (toImport.length === 0) return;
    error = '';
    busy = true;
    try {
      const res = await importCustomers(businessId, toImport, $customersStore.length, (count) => $t('act.customers_imported', { count }));
      result = res.limitReached
        ? $t('imp.done_limit', { count: res.inserted, limit: res.limit ?? limit ?? 0 })
        : $t('imp.done', { count: res.inserted });
      stage = 'done';
    } catch (err) {
      error = $t('imp.error', { msg: err instanceof Error ? err.message : String(err) });
    } finally {
      busy = false;
    }
  }

  function again() {
    plan = null;
    error = '';
    stage = 'choose';
  }
</script>

<div class="imp-backdrop">
  <Modal labelledBy="imp-title" {onClose}>
    <div class="imp-card">
      <h2 id="imp-title">{$t('imp.title')}</h2>

      {#if stage === 'choose'}
        <p>{$t('imp.body')}</p>
        <div class="imp-actions">
          <label class="imp-file" class:busy>
            {busy ? $t('imp.reading') : $t('imp.choose')}
            <input type="file" accept=".csv,.xlsx,.xlsm,.xls,text/csv" onchange={onFile} disabled={busy} />
          </label>
          <button type="button" onclick={downloadTemplate}>{$t('imp.template')}</button>
        </div>
      {:else if stage === 'preview' && plan}
        <p class="imp-summary">{$t('imp.summary', { ready: ready.length, dups, invalid })}</p>
        {#if plan.positional}<p class="imp-warn">{$t('imp.positional')}</p>{/if}
        {#if limit !== null && ready.length > room}
          <p class="imp-warn" role="status">{$t('imp.limit_warn', { limit, n: room })}</p>
        {/if}
        <div class="table-responsive">
          <table aria-label={$t('imp.preview')}>
            <thead>
              <tr>
                <th>{$t('imp.col_name')}</th>
                <th>{$t('imp.col_phone')}</th>
                <th>{$t('imp.col_email')}</th>
                <th>{$t('imp.col_status')}</th>
              </tr>
            </thead>
            <tbody>
              {#each plan.items.slice(0, PREVIEW_ROWS) as item, i (i)}
                <tr class={`st-${item.status}`}>
                  <td>{item.name || '—'}</td>
                  <td>{item.phone || '—'}</td>
                  <td>{item.email || '—'}</td>
                  <td>{$t(STATUS_KEY[item.status])}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
        {#if plan.items.length > PREVIEW_ROWS}
          <p class="imp-more">{$t('imp.more', { count: plan.items.length - PREVIEW_ROWS })}</p>
        {/if}
        <div class="imp-actions">
          <button type="button" class="imp-primary" onclick={confirm} disabled={busy || toImport.length === 0}>
            {busy ? $t('imp.importing') : $t('imp.confirm', { count: toImport.length })}
          </button>
          <button type="button" onclick={again} disabled={busy}>{$t('imp.another')}</button>
        </div>
      {:else}
        <p role="status" class="imp-summary">{result}</p>
      {/if}

      {#if error}<p role="alert" class="imp-error">{error}</p>{/if}

      <div class="imp-foot">
        <button type="button" onclick={onClose}>{$t('imp.close')}</button>
      </div>
    </div>
  </Modal>
</div>

<style>
  .imp-backdrop {
    position: fixed;
    inset: 0;
    z-index: 300;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 1rem;
    background: var(--overlay);
  }

  .imp-card {
    width: min(640px, 100%);
    max-height: 88vh;
    overflow-y: auto;
    padding: 1.4rem 1.5rem;
    border-radius: var(--r-lg);
    background: var(--surface);
    color: var(--text);
    border: 1px solid var(--border);
    box-shadow: var(--shadow-lg);
  }

  .imp-card h2 {
    margin: 0 0 0.6rem;
  }

  .imp-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem;
    margin: 1rem 0 0.5rem;
  }

  .imp-file {
    display: inline-block;
    margin: 0;
    padding: 0.55rem 1.1rem;
    border-radius: 8px;
    background: var(--primary);
    color: var(--primary-fg);
    font-size: 0.95rem;
    font-weight: 600;
    cursor: pointer;
  }

  .imp-file.busy {
    opacity: 0.7;
    cursor: progress;
  }

  .imp-file input {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
    pointer-events: none;
  }

  .imp-file:has(input:focus-visible) {
    box-shadow: var(--ring);
  }

  .imp-primary {
    background: var(--primary);
    border-color: var(--primary);
    color: var(--primary-fg);
    font-weight: 600;
  }

  .imp-summary {
    font-weight: 600;
  }

  .imp-warn {
    padding: 0.55rem 0.8rem;
    border-radius: var(--r-md);
    background: var(--warn-soft);
    color: var(--warn-ink);
    font-size: 0.9rem;
  }

  .imp-error {
    color: var(--danger-ink);
  }

  .imp-more {
    color: var(--text-3);
    font-size: 0.85rem;
    margin: 0.3rem 0 0;
  }

  .imp-foot {
    display: flex;
    justify-content: flex-end;
    margin-top: 0.8rem;
  }

  tr.st-dup td {
    color: var(--text-3);
  }

  tr.st-invalid td {
    color: var(--danger-ink);
  }
</style>
