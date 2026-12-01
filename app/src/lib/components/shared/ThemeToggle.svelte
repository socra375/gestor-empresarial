<script lang="ts">
  import { t } from '../../stores/locale';
  import { themePreference, resolveTheme, toggleTheme } from '../../theme';

  interface Props {
    class?: string;
    label?: boolean;
  }
  const { class: className = '', label = false }: Props = $props();

  const dark = $derived(resolveTheme($themePreference) === 'dark');
</script>

<button type="button" class={className} onclick={toggleTheme} aria-label={$t('theme.toggle')} title={$t('theme.toggle')}>
  <svg class="i" viewBox="0 0 24 24" aria-hidden="true">
    {#if dark}
      <circle cx="12" cy="12" r="4" /><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4" />
    {:else}
      <path d="M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z" />
    {/if}
  </svg>
  {#if label}{$t(dark ? 'theme.light' : 'theme.dark')}{/if}
</button>
