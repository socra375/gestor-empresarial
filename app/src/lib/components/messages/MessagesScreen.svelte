<script lang="ts">
  import { onMount } from 'svelte';
  import { get } from 'svelte/store';
  import { t, locale } from '../../stores/locale';
  import { currentBusinessId, currentBusiness } from '../../stores/session';
  import { appointments as appointmentsStore } from '../../stores/appointments';
  import { services as servicesStore } from '../../stores/services';
  import { customers as customersStore } from '../../stores/customers';
  import { loadAppointments } from '../../actions/appointments';
  import { loadServices } from '../../actions/services';
  import { loadCustomers } from '../../actions/customers';
  import { buildMessageQueues, firstName, MISS_DAYS, type MessageKind, type MessageTarget } from '../../utils/messages';
  import { markReminderSent, reminderDateLabel, sentReminderIds, whatsappReminderHref } from '../../utils/reminders';
  import { apptServicesLabel } from '../../utils/appointments';
  import { fmtTime } from '../../utils/format';
  import type { TranslationKey } from '../../i18n';

  onMount(() => {
    const businessId = get(currentBusinessId);
    if (!businessId) return;
    void loadAppointments(businessId);
    void loadServices(businessId);
    void loadCustomers(businessId);
  });

  const GROUPS: { kind: MessageKind; title: TranslationKey; hint: TranslationKey; template: TranslationKey }[] = [
    { kind: 'remind', title: 'msg.g_remind', hint: 'msg.h_remind', template: 'msg.tpl_remind' },
    { kind: 'confirm', title: 'msg.g_confirm', hint: 'msg.h_confirm', template: 'msg.tpl_confirm' },
    { kind: 'thanks', title: 'msg.g_thanks', hint: 'msg.h_thanks', template: 'msg.tpl_thanks' },
    { kind: 'miss', title: 'msg.g_miss', hint: 'msg.h_miss', template: 'msg.tpl_miss' },
  ];

  // Se recalcula con los datos cargados (y cada vez que se marca uno como enviado).
  let sent = $state(sentReminderIds());
  const queues = $derived(buildMessageQueues($appointmentsStore, $customersStore, new Date()));
  const total = $derived(GROUPS.reduce((n, g) => n + queues[g.kind].filter((m) => !sent.has(m.id)).length, 0));
  const anything = $derived(GROUPS.some((g) => queues[g.kind].length > 0));

  function textFor(target: MessageTarget, template: TranslationKey): string {
    const appt = target.appointment;
    return $t(template, {
      name: firstName(target.name),
      business: $currentBusiness?.name ?? '',
      date: appt ? reminderDateLabel(appt.start_at, $locale) : '',
      time: appt ? fmtTime(appt.start_at, $locale) : '',
      services: appt ? apptServicesLabel(appt, $servicesStore) : '',
    });
  }

  function hrefFor(target: MessageTarget, template: TranslationKey): string {
    return whatsappReminderHref(target.phone, textFor(target, template));
  }

  function detailFor(target: MessageTarget): string {
    if (target.kind === 'miss') return $t('msg.detail_miss', { days: target.daysSince ?? 0 });
    const appt = target.appointment!;
    return $t('msg.detail_appt', {
      date: reminderDateLabel(appt.start_at, $locale),
      time: fmtTime(appt.start_at, $locale),
      services: apptServicesLabel(appt, $servicesStore),
    });
  }

  function markSent(target: MessageTarget) {
    markReminderSent(target.id);
    sent = sentReminderIds();
  }

  // «Abrir el siguiente»: el navegador solo deja abrir una ventana por toque, así que se manda de uno en uno.
  function openNext(kind: MessageKind, template: TranslationKey) {
    const next = queues[kind].find((m) => !sent.has(m.id));
    if (!next) return;
    window.open(hrefFor(next, template), '_blank', 'noopener,noreferrer');
    markSent(next);
  }
</script>

<section aria-labelledby="msg-title">
  <h1 id="msg-title">{$t('msg.title')}</h1>
  <p>{$t('msg.subtitle')}</p>
  <p class="msg-note">{$t('msg.no_phone_hint')}</p>

  {#if !anything}
    <p class="msg-clear" role="status">{$t('msg.all_clear')}</p>
  {/if}

  <div class="msg-groups">
    {#each GROUPS as group (group.kind)}
      {@const items = queues[group.kind]}
      {@const pending = items.filter((m) => !sent.has(m.id)).length}
      <section class="card msg-group" aria-labelledby={`msg-g-${group.kind}`}>
        <header class="msg-head">
          <div>
            <h2 id={`msg-g-${group.kind}`}>{$t(group.title)}</h2>
            <p class="msg-hint">{group.kind === 'miss' ? $t(group.hint, { days: MISS_DAYS }) : $t(group.hint)}</p>
          </div>
          <span class="msg-count" class:zero={pending === 0}>{$t('msg.pending', { count: pending })}</span>
        </header>

        {#if items.length === 0}
          <p class="msg-empty">{$t('msg.empty')}</p>
        {:else}
          {#if pending > 1}
            <button type="button" class="msg-next" onclick={() => openNext(group.kind, group.template)}>{$t('msg.next')}</button>
          {/if}
          <ul class="msg-list">
            {#each items as item (item.id)}
              {@const done = sent.has(item.id)}
              <li class:done>
                <div class="msg-who">
                  <b>{item.name}</b>
                  <small>{detailFor(item)}</small>
                </div>
                <a
                  class="msg-send"
                  class:done
                  href={hrefFor(item, group.template)}
                  target="_blank"
                  rel="noopener noreferrer"
                  role="button"
                  onclick={() => markSent(item)}
                >
                  {done ? $t('msg.resend') : $t('msg.send')}
                </a>
              </li>
            {/each}
          </ul>
        {/if}
      </section>
    {/each}
  </div>
  <p class="sr-only" aria-live="polite">{$t('msg.pending', { count: total })}</p>
</section>

<style>
  .msg-note {
    color: var(--text-3);
    font-size: 0.88rem;
    margin: 0 0 1rem;
  }

  .msg-clear {
    padding: 0.9rem 1.1rem;
    border-radius: var(--r-md);
    background: var(--primary-soft);
    color: var(--primary-ink);
  }

  .msg-groups {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 1rem;
    align-items: start;
  }

  .msg-head {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 0.75rem;
    background: transparent;
    border: 0;
    padding: 0;
    margin-bottom: 0.5rem;
  }

  .msg-head h2 {
    margin: 0;
    font-size: 1.05rem;
  }

  .msg-hint,
  .msg-empty {
    margin: 0.2rem 0 0;
    color: var(--text-3);
    font-size: 0.88rem;
  }

  .msg-count {
    flex: none;
    padding: 0.2rem 0.65rem;
    border-radius: var(--r-pill);
    background: var(--primary-soft);
    color: var(--primary-ink);
    font-size: 0.8rem;
    font-weight: 600;
  }

  .msg-count.zero {
    background: var(--surface-3);
    color: var(--text-3);
  }

  .msg-next {
    margin: 0.25rem 0 0.4rem;
    padding: 0.3rem 0.8rem;
    border-radius: var(--r-pill);
    font-size: 0.85rem;
  }

  .msg-list {
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .msg-list li {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.75rem;
    padding: 0.6rem 0;
    border-top: 1px solid var(--border);
  }

  .msg-list li.done .msg-who {
    opacity: 0.6;
  }

  .msg-who {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .msg-who b {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .msg-who small {
    color: var(--text-3);
    font-size: 0.82rem;
  }

  .msg-send {
    flex: none;
    font-size: 0.88rem;
    padding: 0.4rem 0.9rem;
  }

  .msg-send.done {
    background-color: transparent;
    color: var(--primary-ink);
    border-color: var(--border-strong);
    font-weight: 500;
  }

  @media (max-width: 860px) {
    .msg-groups {
      grid-template-columns: 1fr;
    }
  }
</style>
