<script lang="ts">
  import { onMount } from 'svelte';
  import { t } from '../../stores/locale';
  import { getAccountInfo } from '../../actions/account';
  import { sendForcedPasswordLink, switchAccount } from '../../actions/auth';

  let avatarUrl = $state('');
  let name = $state('');
  let email = $state('');
  let showPasswordForm = $state(false);
  let statusMessage = $state<{ kind: 'error' | 'success'; text: string } | null>(null);
  let submitting = $state(false);

  onMount(() => {
    void getAccountInfo().then((info) => {
      avatarUrl = info.avatarUrl;
      name = info.name;
      email = info.email;
    });
  });

  // Neon Auth no cambia la contraseña desde una sesión abierta: se envía un enlace al correo.
  async function handleSendLink(event: SubmitEvent) {
    event.preventDefault();
    statusMessage = null;
    submitting = true;
    try {
      const { error, email: sentTo } = await sendForcedPasswordLink(window.location.origin + window.location.pathname);
      statusMessage = error
        ? { kind: 'error', text: $t('pwd.save_error', { msg: error.message }) }
        : { kind: 'success', text: $t('fp.sent', { email: sentTo }) };
    } finally {
      submitting = false;
    }
  }
</script>

<div>
  {#if avatarUrl}
    <img src={avatarUrl} alt="" />
  {/if}
  {#if name}
    <p>{name}</p>
  {/if}
  <p>{email}</p>
</div>

<button type="button" onclick={() => (showPasswordForm = !showPasswordForm)}>{$t('header.password_btn')}</button>

{#if showPasswordForm}
  <form onsubmit={handleSendLink}>
    <h2>{$t('pwd.title')}</h2>
    <p>{$t('pwd.body')}</p>

    {#if statusMessage}
      <p role={statusMessage.kind === 'error' ? 'alert' : 'status'}>{statusMessage.text}</p>
    {/if}

    <button type="submit" disabled={submitting}>{$t('fp.submit')}</button>
  </form>
{/if}

<section aria-labelledby="account-switch-title">
  <h2 id="account-switch-title">{$t('acct.switch_title')}</h2>
  <p>{$t('acct.switch_body')}</p>
  <button type="button" onclick={() => switchAccount()}>{$t('acct.switch_btn')}</button>
</section>
