<script lang="ts">
  import { t } from '../../stores/locale';
  import { sendForcedPasswordLink } from '../../actions/auth';
  import Modal from '../shared/Modal.svelte';

  interface Props {
    onSaved: () => void;
  }

  const { onSaved }: Props = $props();

  let submitting = $state(false);
  let errorMessage = $state('');
  let sentTo = $state('');

  // Neon Auth no cambia la contraseña desde una sesión abierta: se envía un enlace al correo para crearla.
  async function handleSend() {
    errorMessage = '';
    submitting = true;
    try {
      const { error, email } = await sendForcedPasswordLink(window.location.origin + window.location.pathname);
      if (error) {
        errorMessage = $t('pwd.forced_error', { msg: error.message });
        return;
      }
      sentTo = email;
    } finally {
      submitting = false;
    }
  }
</script>

<!-- Sin `onClose`: definir la contraseña es obligatorio en el onboarding de
     un salón con equipo, no se puede cancelar (igual que el legado). -->
<Modal labelledBy="forced-password-title">
  <h2 id="forced-password-title">{$t('fp.title')}</h2>
  <p>{$t('fp.body')}</p>

  {#if sentTo}
    <p role="status">{$t('fp.sent', { email: sentTo })}</p>
    <button type="button" onclick={onSaved}>{$t('fp.continue')}</button>
  {:else}
    {#if errorMessage}
      <p role="alert">{errorMessage}</p>
    {/if}
    <button type="button" onclick={handleSend} disabled={submitting}>{$t('fp.submit')}</button>
  {/if}
</Modal>
