<script lang="ts">
  import { t } from '../../stores/locale';
  import { resetPasswordWithToken } from '../../actions/auth';
  import Modal from '../shared/Modal.svelte';

  interface Props {
    /** Token del enlace del correo (?reset=1&token=…); null si el enlace venció o es inválido. */
    token: string | null;
    onDone: () => void;
  }

  const { token, onDone }: Props = $props();

  let password = $state('');
  let submitting = $state(false);
  let errorMessage = $state('');
  let saved = $state(false);

  async function handleSave(event: SubmitEvent) {
    event.preventDefault();
    errorMessage = '';
    if (password.length < 8) {
      errorMessage = $t('reset.min');
      return;
    }
    if (!token) return;
    submitting = true;
    try {
      const { error } = await resetPasswordWithToken(token, password);
      if (error) {
        errorMessage = $t('reset.error', { msg: error.message });
        return;
      }
      password = '';
      saved = true;
    } finally {
      submitting = false;
    }
  }
</script>

<Modal labelledBy="reset-password-title" onClose={onDone}>
  <h2 id="reset-password-title">{$t('reset.title')}</h2>
  {#if !token}
    <p role="alert">{$t('reset.invalid')}</p>
    <button type="button" onclick={onDone}>{$t('fp.continue')}</button>
  {:else if saved}
    <p role="status">{$t('reset.ok')}</p>
    <button type="button" onclick={onDone}>{$t('fp.continue')}</button>
  {:else}
    <form onsubmit={handleSave}>
      <label for="reset-password-input">{$t('reset.label')}</label>
      <input id="reset-password-input" type="password" autocomplete="new-password" minlength="8" required bind:value={password} />
      {#if errorMessage}
        <p role="alert">{errorMessage}</p>
      {/if}
      <button type="submit" disabled={submitting}>{$t('reset.submit')}</button>
      <button type="button" onclick={onDone}>{$t('reset.cancel')}</button>
    </form>
  {/if}
</Modal>
