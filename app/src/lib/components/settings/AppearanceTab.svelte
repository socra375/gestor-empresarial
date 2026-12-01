<script lang="ts">
  import { t } from '../../stores/locale';
  import { updateBusinessAppearance, clearBusinessBackground } from '../../actions/settings';
  import { themePreference, setThemePreference, type ThemePreference } from '../../theme';
  import type { Tables } from '../../types/database.types';

  const THEMES: { value: ThemePreference; key: 'theme.light' | 'theme.dark' | 'theme.auto' }[] = [
    { value: 'light', key: 'theme.light' },
    { value: 'dark', key: 'theme.dark' },
    { value: 'auto', key: 'theme.auto' },
  ];

  interface Props {
    businessId: string;
    business: Tables<'businesses'> | null;
  }

  const { businessId, business }: Props = $props();

  let backgroundFile = $state<File | null>(null);
  let submitting = $state(false);
  let statusMessage = $state<{ kind: 'error' | 'success'; text: string } | null>(null);

  async function handleSubmit(event: SubmitEvent) {
    event.preventDefault();
    statusMessage = null;
    submitting = true;
    try {
      await updateBusinessAppearance(
        { businessId, backgroundFile, currentBackgroundUrl: business?.background_url ?? null },
        $t('act.appearance_updated')
      );
      statusMessage = { kind: 'success', text: $t('cfg.appearance_saved') };
      backgroundFile = null;
    } catch (err) {
      statusMessage = {
        kind: 'error',
        text: $t('cfg.background_upload_error', { msg: err instanceof Error ? err.message : String(err) }),
      };
    } finally {
      submitting = false;
    }
  }

  async function handleClear() {
    statusMessage = null;
    try {
      await clearBusinessBackground(businessId, $t('act.appearance_updated'));
    } catch (err) {
      statusMessage = { kind: 'error', text: $t('cfg.error_generic', { msg: err instanceof Error ? err.message : String(err) }) };
    }
  }
</script>

<p>{$t('cfg.theme_hint')}</p>

<fieldset class="theme-picker">
  <legend>{$t('theme.label')}</legend>
  {#each THEMES as opt (opt.value)}
    <label class:selected={$themePreference === opt.value}>
      <input type="radio" name="cfg-theme" value={opt.value} checked={$themePreference === opt.value} onchange={() => setThemePreference(opt.value)} />
      {$t(opt.key)}
    </label>
  {/each}
</fieldset>

<form onsubmit={handleSubmit}>
  <div>
    <label for="cfg-background-file">{$t('cfg.background_label')}</label>
    {#if business?.background_url}
      <img src={business.background_url} alt="" />
    {/if}
    <input
      id="cfg-background-file"
      type="file"
      accept="image/*"
      onchange={(e) => (backgroundFile = (e.currentTarget as HTMLInputElement).files?.[0] ?? null)}
    />
    <button type="button" onclick={handleClear}>{$t('cfg.background_clear')}</button>
  </div>

  {#if statusMessage}
    <p role={statusMessage.kind === 'error' ? 'alert' : 'status'}>{statusMessage.text}</p>
  {/if}

  <button type="submit" disabled={submitting}>{$t('cfg.save_appearance')}</button>
</form>

<style>
  .theme-picker {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin: 0 0 1.25rem;
    padding: 0;
    border: 0;
  }

  .theme-picker legend {
    padding: 0;
    margin-bottom: 0.5rem;
    font-weight: 600;
  }

  .theme-picker label {
    display: inline-flex;
    align-items: center;
    padding: 0.5rem 1rem;
    border-radius: var(--r-pill);
    border: 1px solid var(--border-strong);
    background: var(--surface);
    cursor: pointer;
  }

  .theme-picker label.selected {
    background: var(--primary);
    border-color: var(--primary);
    color: var(--primary-fg);
    font-weight: 600;
  }

  .theme-picker input {
    position: absolute;
    opacity: 0;
    pointer-events: none;
  }

  .theme-picker label:has(input:focus-visible) {
    box-shadow: var(--ring);
  }
</style>
