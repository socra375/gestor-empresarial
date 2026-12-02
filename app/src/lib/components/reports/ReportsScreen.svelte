<script lang="ts">
  import { onMount } from 'svelte';
  import { get } from 'svelte/store';
  import { t, locale } from '../../stores/locale';
  import { currentBusinessId, currentBusiness } from '../../stores/session';
  import { appointments as appointmentsStore } from '../../stores/appointments';
  import { services as servicesStore } from '../../stores/services';
  import { invoices as invoicesStore } from '../../stores/invoices';
  import { customerCredits as creditsStore, customers as customersStore } from '../../stores/customers';
  import { loadAppointments } from '../../actions/appointments';
  import { loadServices } from '../../actions/services';
  import { loadInvoices } from '../../actions/invoices';
  import { loadCustomers, loadCredits } from '../../actions/customers';
  import { addExpense, removeExpense, listExpenses, listRecentExpenses } from '../../actions/reports';
  import {
    buildReport,
    percentChange,
    periodRange,
    isReportPeriod,
    EXPENSE_CATEGORIES,
    type ExpenseCategory,
    type ReportData,
  } from '../../utils/report';
  import { fmtDate, fmtMoney, fmtMonthYear } from '../../utils/format';
  import { toDateInputValue } from '../../utils/dates';
  import { buildXlsx, downloadBlob, XLSX_MIME } from '../../utils/export';
  import type { Tables } from '../../types/database.types';
  import type { TranslationKey } from '../../i18n';

  const CATEGORY_KEY: Record<ExpenseCategory, TranslationKey> = {
    productos: 'rep.cat_productos',
    alquiler: 'rep.cat_alquiler',
    servicios: 'rep.cat_servicios',
    sueldos: 'rep.cat_sueldos',
    publicidad: 'rep.cat_publicidad',
    otros: 'rep.cat_otros',
  };

  const businessId = get(currentBusinessId);
  // El período (semanal o mensual) se elige en Configuración → Reportes.
  const period = $derived(isReportPeriod($currentBusiness?.report_period) ? $currentBusiness!.report_period as 'semanal' | 'mensual' : 'semanal');
  const symbol = $derived($currentBusiness?.currency_symbol ?? '$');

  let offset = $state(0); // 0 = período actual; -1 = el anterior...
  let expenses = $state<Tables<'expenses'>[]>([]);
  let recent = $state<Tables<'expenses'>[]>([]);
  let loadError = $state('');

  const range = $derived(periodRange(period, new Date(), offset));
  const previous = $derived(periodRange(period, new Date(), offset - 1));

  const data = $derived<ReportData>({
    appointments: $appointmentsStore,
    services: $servicesStore,
    invoices: $invoicesStore,
    credits: $creditsStore,
    customers: $customersStore,
    expenses,
  });
  const report = $derived(buildReport(data, range, $t('rep.walkin')));
  const before = $derived(buildReport(data, previous, $t('rep.walkin')));

  async function loadExpenses() {
    if (!businessId) return;
    loadError = '';
    try {
      // Se piden este período y el anterior de una vez, para comparar sin otra consulta.
      expenses = await listExpenses(businessId, previous.from, range.to);
    } catch (err) {
      loadError = err instanceof Error ? err.message : String(err);
    }
  }

  onMount(() => {
    if (!businessId) return;
    void loadAppointments(businessId);
    void loadServices(businessId);
    void loadInvoices(businessId);
    void loadCustomers(businessId);
    void loadCredits(businessId);
    void listRecentExpenses(businessId).then((rows) => (recent = rows)).catch(() => {});
    void loadExpenses();
  });

  function move(delta: number) {
    if (offset + delta > 0) return;
    offset += delta;
    void loadExpenses();
  }

  const periodLabel = $derived(
    period === 'mensual'
      ? fmtMonthYear(range.start.getFullYear(), range.start.getMonth(), $locale)
      : `${fmtDate(range.start, $locale)} – ${fmtDate(new Date(range.end.getFullYear(), range.end.getMonth(), range.end.getDate() - 1), $locale)}`
  );
  const currentLabel = $derived(
    offset === 0 ? $t(period === 'mensual' ? 'rep.this_month' : 'rep.this_week') : periodLabel
  );

  function changeText(current: number, prior: number): string {
    const pct = percentChange(current, prior);
    if (pct === null) return $t('rep.no_prev');
    if (pct === 0) return $t('rep.no_change');
    return $t('rep.vs_prev', { pct: `${pct > 0 ? '+' : ''}${pct}` });
  }
  // Para los gastos, subir es malo: el color lo dice.
  // (sin período anterior con qué comparar no se colorea nada)
  const dir = (current: number, prior: number) => (percentChange(current, prior) === null ? 0 : Math.sign(current - prior));
  const incomeDir = $derived(dir(report.income, before.income));
  const expenseDir = $derived(dir(report.expenses, before.expenses));
  const netDir = $derived(dir(report.net, before.net));

  // ---- Anotar un gasto con pocos toques ----
  let category = $state<ExpenseCategory>('productos');
  let concept = $state('');
  // bind:value de un input numérico entrega un número (o vacío): se acepta cualquiera de los dos.
  let amount = $state<number | string | null>('');
  let spentOn = $state(toDateInputValue(new Date()));
  let saving = $state(false);
  let formError = $state('');

  const suggestions = $derived([...new Set(recent.map((e) => e.concept))].slice(0, 30));
  // Los últimos gastos distintos: un toque rellena concepto, categoría y monto.
  const quickPicks = $derived(
    recent.filter((e, i) => recent.findIndex((x) => x.concept === e.concept) === i).slice(0, 5)
  );

  function usePick(e: Tables<'expenses'>) {
    concept = e.concept;
    category = (EXPENSE_CATEGORIES as readonly string[]).includes(e.category) ? (e.category as ExpenseCategory) : 'otros';
    amount = String(e.amount);
  }

  async function submitExpense(event: SubmitEvent) {
    event.preventDefault();
    if (!businessId) return;
    formError = '';
    const value = parseFloat(String(amount ?? '').replace(',', '.'));
    if (!concept.trim() || !(value > 0)) {
      formError = $t('rep.exp_invalid');
      return;
    }
    saving = true;
    try {
      const created = await addExpense({ businessId, concept, category, amount: value, spentOn });
      recent = [created, ...recent].slice(0, 60);
      concept = '';
      amount = '';
      await loadExpenses();
    } catch (err) {
      formError = $t('rep.exp_error', { msg: err instanceof Error ? err.message : String(err) });
    } finally {
      saving = false;
    }
  }

  async function dropExpense(id: string) {
    try {
      await removeExpense(id);
      expenses = expenses.filter((e) => e.id !== id);
      recent = recent.filter((e) => e.id !== id);
    } catch (err) {
      formError = $t('rep.exp_error', { msg: err instanceof Error ? err.message : String(err) });
    }
  }

  const periodExpenses = $derived(expenses.filter((e) => e.spent_on >= range.from && e.spent_on <= range.to));
  const maxCategory = $derived(Math.max(1, ...report.expensesByCategory.map((c) => c.total)));
  const maxServiceCount = $derived(Math.max(1, ...report.topServices.map((s) => s.count)));

  // ---- Compartir y descargar ----
  const shareText = $derived(
    $t('rep.share_text', {
      period: $t(period === 'mensual' ? 'cfg.rep_monthly_short' : 'cfg.rep_weekly_short'),
      business: $currentBusiness?.name ?? '',
      range: periodLabel,
      income: fmtMoney(report.income, symbol),
      expenses: fmtMoney(report.expenses, symbol),
      net: fmtMoney(report.net, symbol),
      count: report.completed,
    })
  );
  const shareHref = $derived(`https://wa.me/?text=${encodeURIComponent(shareText)}`);

  function downloadExcel() {
    const sheets = [
      {
        name: 'Resumen',
        rows: [
          ['Concepto', 'Importe'],
          ['Período', periodLabel],
          ['Lo que ganas', report.income],
          ['Lo que gastas', report.expenses],
          ['Ganancia neta', report.net],
          ['Citas completadas', report.completed],
          ['Ticket promedio', report.averageTicket],
        ],
      },
      {
        name: 'Gastos',
        rows: [['Fecha', 'Concepto', 'Categoría', 'Monto'], ...periodExpenses.map((e) => [e.spent_on, e.concept, e.category, Number(e.amount)])],
      },
      {
        name: 'Clientes frecuentes',
        rows: [['Cliente', 'Visitas', 'Gastado'], ...report.topClients.map((c) => [c.name, c.visits, c.spent])],
      },
      {
        name: 'Servicios',
        rows: [['Servicio', 'Veces', 'Ingreso'], ...report.topServices.map((s) => [s.name, s.count, s.revenue])],
      },
    ];
    downloadBlob(buildXlsx(sheets), `reporte-${range.from}.xlsx`, XLSX_MIME);
  }
</script>

<section aria-labelledby="rep-title">
  <h1 id="rep-title">{$t('rep.title')}</h1>
  <p>{$t('rep.subtitle')}</p>

  <div class="rep-bar">
    <div class="rep-nav" role="group" aria-label={$t('rep.title')}>
      <button type="button" onclick={() => move(-1)} aria-label={$t('rep.prev')}>‹</button>
      <span class="rep-label" aria-live="polite">{currentLabel}</span>
      <button type="button" onclick={() => move(1)} aria-label={$t('rep.next')} disabled={offset === 0}>›</button>
    </div>
    <span class="rep-period-tag">{$t(period === 'mensual' ? 'cfg.rep_monthly_short' : 'cfg.rep_weekly_short')}</span>
    <div class="rep-actions">
      <button type="button" onclick={downloadExcel}>{$t('rep.export')}</button>
      <a href={shareHref} target="_blank" rel="noopener noreferrer" role="button">{$t('rep.share')}</a>
    </div>
  </div>

  {#if loadError}
    <p role="alert">{$t('rep.exp_error', { msg: loadError })}</p>
  {/if}

  <div class="rep-kpis">
    <div class="rep-kpi good">
      <span class="rep-kpi-label">{$t('rep.income')}</span>
      <b>{fmtMoney(report.income, symbol)}</b>
      <small class:up={incomeDir > 0} class:down={incomeDir < 0}>{changeText(report.income, before.income)}</small>
      <small>{$t('rep.visits_count', { count: report.completed })}</small>
    </div>
    <div class="rep-kpi bad">
      <span class="rep-kpi-label">{$t('rep.expenses')}</span>
      <b>{fmtMoney(report.expenses, symbol)}</b>
      <small class:up={expenseDir < 0} class:down={expenseDir > 0}>{changeText(report.expenses, before.expenses)}</small>
    </div>
    <div class="rep-kpi net" class:neg={report.net < 0}>
      <span class="rep-kpi-label">{$t('rep.net')}</span>
      <b>{fmtMoney(report.net, symbol)}</b>
      <small class:up={netDir > 0} class:down={netDir < 0}>{changeText(report.net, before.net)}</small>
      <small>{$t('rep.avg_ticket', { amount: fmtMoney(report.averageTicket, symbol) })}</small>
    </div>
  </div>

  <div class="rep-grid">
    <section class="card" aria-labelledby="rep-exp-title">
      <h2 id="rep-exp-title">{$t('rep.exp_title')}</h2>
      <p class="rep-hint">{$t('rep.exp_hint')}</p>

      <form class="exp-form" onsubmit={submitExpense}>
        <div class="chips" role="radiogroup" aria-label={$t('rep.exp_category')}>
          {#each EXPENSE_CATEGORIES as cat (cat)}
            <label class="chip" class:on={category === cat}>
              <input type="radio" name="exp-cat" value={cat} checked={category === cat} onchange={() => (category = cat)} />
              {$t(CATEGORY_KEY[cat])}
            </label>
          {/each}
        </div>

        {#if quickPicks.length}
          <div class="quick">
            <span>{$t('rep.exp_quick')}</span>
            {#each quickPicks as pick (pick.id)}
              <button type="button" class="chip-btn" onclick={() => usePick(pick)}>
                {pick.concept} · {fmtMoney(Number(pick.amount), symbol)}
              </button>
            {/each}
          </div>
        {/if}

        <div class="exp-fields">
          <div>
            <label for="exp-concept">{$t('rep.exp_concept')}</label>
            <input id="exp-concept" list="exp-suggestions" bind:value={concept} maxlength="120" autocomplete="off" required />
            <datalist id="exp-suggestions">
              {#each suggestions as s (s)}<option value={s}></option>{/each}
            </datalist>
          </div>
          <div>
            <label for="exp-amount">{$t('rep.exp_amount')}</label>
            <input id="exp-amount" type="number" inputmode="decimal" min="0.01" step="0.01" bind:value={amount} required />
          </div>
          <div>
            <label for="exp-date">{$t('rep.exp_date')}</label>
            <input id="exp-date" type="date" bind:value={spentOn} required />
          </div>
        </div>
        {#if formError}<p role="alert" class="rep-error">{formError}</p>{/if}
        <button type="submit" class="rep-primary" disabled={saving}>{$t('rep.exp_add')}</button>
      </form>

      {#if report.expensesByCategory.length}
        <ul class="bars" aria-label={$t('rep.exp_title')}>
          {#each report.expensesByCategory as c (c.category)}
            <li>
              <span>{(EXPENSE_CATEGORIES as readonly string[]).includes(c.category) ? $t(CATEGORY_KEY[c.category as ExpenseCategory]) : c.category}</span>
              <span class="bar"><i style:width="{(c.total / maxCategory) * 100}%"></i></span>
              <b>{fmtMoney(c.total, symbol)}</b>
            </li>
          {/each}
        </ul>
      {/if}

      {#if periodExpenses.length}
        <ul class="exp-list">
          {#each periodExpenses as e (e.id)}
            <li>
              <span class="exp-date">{fmtDate(e.spent_on + 'T00:00:00', $locale)}</span>
              <span class="exp-concept">{e.concept}</span>
              <b>{fmtMoney(Number(e.amount), symbol)}</b>
              <button type="button" class="exp-del" onclick={() => dropExpense(e.id)} aria-label={$t('rep.exp_delete', { concept: e.concept })}>✕</button>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="rep-empty">{$t('rep.exp_empty')}</p>
      {/if}
    </section>

    <div class="rep-side">
      <section class="card" aria-labelledby="rep-clients-title">
        <h2 id="rep-clients-title">{$t('rep.clients_title')}</h2>
        {#if report.topClients.length}
          <ol class="rank">
            {#each report.topClients as c, i (c.key)}
              <li>
                <span class="pos">{i + 1}</span>
                <span class="who">{c.name}</span>
                <span class="meta">{$t('rep.clients_line', { visits: c.visits, spent: fmtMoney(c.spent, symbol) })}</span>
              </li>
            {/each}
          </ol>
        {:else}
          <p class="rep-empty">{$t('rep.clients_empty')}</p>
        {/if}
      </section>

      <section class="card" aria-labelledby="rep-services-title">
        <h2 id="rep-services-title">{$t('rep.services_title')}</h2>
        {#if report.topServices.length}
          <ul class="bars">
            {#each report.topServices as s (s.id)}
              <li>
                <span>{s.name}</span>
                <span class="bar"><i style:width="{(s.count / maxServiceCount) * 100}%"></i></span>
                <b>{$t('rep.services_line', { count: s.count, amount: fmtMoney(s.revenue, symbol) })}</b>
              </li>
            {/each}
          </ul>
        {:else}
          <p class="rep-empty">{$t('rep.clients_empty')}</p>
        {/if}
      </section>
    </div>
  </div>
</section>

<style>
  .rep-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.75rem;
    margin: 0.5rem 0 1rem;
  }

  .rep-nav {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
  }

  .rep-nav button {
    padding: 0.35rem 0.8rem;
    font-size: 1.1rem;
    line-height: 1;
  }

  .rep-nav button:disabled {
    opacity: 0.4;
    cursor: default;
  }

  .rep-label {
    min-width: 11rem;
    text-align: center;
    font-weight: 600;
  }

  .rep-period-tag {
    padding: 0.2rem 0.65rem;
    border-radius: var(--r-pill);
    background: var(--primary-soft);
    color: var(--primary-ink);
    font-size: 0.8rem;
    font-weight: 600;
  }

  .rep-actions {
    display: flex;
    gap: 0.5rem;
    margin-left: auto;
    flex-wrap: wrap;
  }

  .rep-kpis {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.9rem;
    margin-bottom: 1rem;
  }

  .rep-kpi {
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    padding: 1rem 1.1rem;
    border-radius: var(--r-lg);
    border: 1px solid var(--border);
    background: var(--surface);
  }

  .rep-kpi b {
    font-family: var(--font-display);
    font-size: 1.7rem;
    line-height: 1.2;
    font-variant-numeric: tabular-nums;
  }

  .rep-kpi.good b {
    color: var(--primary-ink);
  }

  .rep-kpi.bad b {
    color: var(--coral-ink);
  }

  .rep-kpi.net b {
    color: var(--text);
  }

  .rep-kpi.net.neg b {
    color: var(--danger-ink);
  }

  .rep-kpi-label {
    color: var(--text-2);
    font-size: 0.9rem;
  }

  .rep-kpi small {
    color: var(--text-3);
  }

  .rep-kpi small.up {
    color: var(--primary-ink);
  }

  .rep-kpi small.down {
    color: var(--danger-ink);
  }

  .rep-grid {
    display: grid;
    grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
    gap: 1rem;
    align-items: start;
  }

  .rep-side {
    display: grid;
    gap: 1rem;
  }

  .card h2 {
    font-size: 1.1rem;
    margin: 0 0 0.35rem;
  }

  .rep-hint,
  .rep-empty {
    color: var(--text-3);
    font-size: 0.9rem;
  }

  .exp-form {
    display: grid;
    gap: 0.7rem;
    margin: 0.5rem 0 1rem;
  }

  .chips,
  .quick {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    align-items: center;
  }

  .quick span {
    color: var(--text-3);
    font-size: 0.82rem;
  }

  .chip {
    display: inline-flex;
    align-items: center;
    margin: 0;
    padding: 0.35rem 0.8rem;
    border-radius: var(--r-pill);
    border: 1px solid var(--border-strong);
    background: var(--surface);
    color: var(--text);
    font-size: 0.88rem;
    cursor: pointer;
  }

  .chip.on {
    background: var(--primary);
    border-color: var(--primary);
    color: var(--primary-fg);
    font-weight: 600;
  }

  .chip input {
    position: absolute;
    opacity: 0;
    pointer-events: none;
  }

  .chip:has(input:focus-visible) {
    box-shadow: var(--ring);
  }

  .chip-btn {
    padding: 0.25rem 0.7rem;
    border-radius: var(--r-pill);
    font-size: 0.82rem;
  }

  .exp-fields {
    display: grid;
    grid-template-columns: 2fr 1fr 1fr;
    gap: 0.6rem;
  }

  .exp-fields input {
    width: 100%;
    box-sizing: border-box;
  }

  .rep-primary {
    justify-self: start;
    background: var(--primary);
    border-color: var(--primary);
    color: var(--primary-fg);
    font-weight: 600;
  }

  .rep-error {
    margin: 0;
    color: var(--danger-ink);
  }

  .bars,
  .exp-list,
  .rank {
    list-style: none;
    margin: 0.5rem 0 0;
    padding: 0;
  }

  .bars li {
    display: grid;
    grid-template-columns: minmax(5rem, 9rem) 1fr auto;
    gap: 0.6rem;
    align-items: center;
    padding: 0.3rem 0;
    font-size: 0.9rem;
  }

  .bar {
    height: 0.55rem;
    border-radius: var(--r-pill);
    background: var(--surface-3);
    overflow: hidden;
  }

  .bar i {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: linear-gradient(90deg, var(--primary), var(--accent));
  }

  .exp-list li {
    display: grid;
    grid-template-columns: auto 1fr auto auto;
    gap: 0.6rem;
    align-items: center;
    padding: 0.45rem 0;
    border-top: 1px solid var(--border);
    font-size: 0.9rem;
  }

  .exp-date {
    color: var(--text-3);
    font-size: 0.82rem;
  }

  .exp-concept {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .exp-del {
    padding: 0.1rem 0.45rem;
    border-radius: var(--r-pill);
    font-size: 0.8rem;
    background: transparent;
    color: var(--text-3);
  }

  .rank li {
    display: grid;
    grid-template-columns: 1.6rem 1fr auto;
    gap: 0.6rem;
    align-items: center;
    padding: 0.45rem 0;
    border-top: 1px solid var(--border);
    font-size: 0.92rem;
  }

  .rank li:first-child {
    border-top: 0;
  }

  .pos {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.5rem;
    height: 1.5rem;
    border-radius: 50%;
    background: var(--primary-soft);
    color: var(--primary-ink);
    font-size: 0.78rem;
    font-weight: 700;
  }

  .meta {
    color: var(--text-3);
    font-size: 0.85rem;
  }

  @media (max-width: 860px) {
    .rep-kpis,
    .rep-grid {
      grid-template-columns: 1fr;
    }

    .exp-fields {
      grid-template-columns: 1fr 1fr;
    }

    .exp-fields > :first-child {
      grid-column: 1 / -1;
    }

    .bars li {
      grid-template-columns: 1fr auto;
    }

    .bars .bar {
      grid-column: 1 / -1;
      order: 3;
    }

    .rep-actions {
      margin-left: 0;
    }
  }
</style>
