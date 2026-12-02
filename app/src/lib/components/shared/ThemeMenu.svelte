<script lang="ts">
  import { tick } from 'svelte';
  import { t } from '../../stores/locale';
  import { themePreference, setThemePreference, type ThemePreference } from '../../theme';

  const OPTIONS: { value: ThemePreference; key: 'theme.light' | 'theme.dark' | 'theme.auto' }[] = [
    { value: 'light', key: 'theme.light' },
    { value: 'dark', key: 'theme.dark' },
    { value: 'auto', key: 'theme.auto' },
  ];

  let open = $state(false);
  let root = $state<HTMLDivElement | null>(null);
  let trigger = $state<HTMLButtonElement | null>(null);

  async function toggle() {
    open = !open;
    if (open) {
      await tick();
      root?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
    }
  }

  function choose(value: ThemePreference) {
    setThemePreference(value);
    open = false;
    trigger?.focus();
  }

  function onWindowClick(e: MouseEvent) {
    if (open && root && !root.contains(e.target as Node)) open = false;
  }

  function onKeydown(e: KeyboardEvent) {
    if (!open) return;
    if (e.key === 'Escape') {
      open = false;
      trigger?.focus();
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = [...(root?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next = e.key === 'ArrowDown' ? (at + 1) % items.length : (at - 1 + items.length) % items.length;
    items[next]?.focus();
  }
</script>

<svelte:window onclick={onWindowClick} onkeydown={onKeydown} />

<div class="theme-menu" bind:this={root}>
  <button
    type="button"
    class="theme-menu-btn"
    bind:this={trigger}
    aria-haspopup="menu"
    aria-expanded={open}
    aria-label={$t('theme.label')}
    title={$t('theme.label')}
    onclick={toggle}
  >
    <svg class="i" viewBox="0 0 24 24" aria-hidden="true">
      {#if $themePreference === 'light'}
        <circle cx="12" cy="12" r="4" /><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4" />
      {:else if $themePreference === 'dark'}
        <path d="M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z" />
      {:else}
        <rect x="3.5" y="4.5" width="17" height="11.5" rx="2.2" /><path d="M9 20h6M12 16v4" />
      {/if}
    </svg>
  </button>
  {#if open}
    <div class="theme-menu-pop" role="menu" aria-label={$t('theme.label')}>
      {#each OPTIONS as opt (opt.value)}
        <button
          type="button"
          role="menuitemradio"
          aria-checked={$themePreference === opt.value}
          class="theme-menu-item"
          class:on={$themePreference === opt.value}
          onclick={() => choose(opt.value)}
        >
          <svg class="i" viewBox="0 0 24 24" aria-hidden="true">
            {#if opt.value === 'light'}
              <circle cx="12" cy="12" r="4" /><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4" />
            {:else if opt.value === 'dark'}
              <path d="M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z" />
            {:else}
              <rect x="3.5" y="4.5" width="17" height="11.5" rx="2.2" /><path d="M9 20h6M12 16v4" />
            {/if}
          </svg>
          <span>{$t(opt.key)}</span>
          {#if $themePreference === opt.value}
            <svg class="i check" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
          {/if}
        </button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .theme-menu {
    position: relative;
  }

  .theme-menu-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 2.4rem;
    height: 2.4rem;
    padding: 0;
    border-radius: var(--r-pill);
    background: var(--surface);
    border: 1px solid var(--border);
    color: var(--text-2);
  }

  .theme-menu-btn:focus-visible,
  .theme-menu-item:focus-visible {
    outline: none;
    box-shadow: var(--ring);
  }

  .i {
    width: 18px;
    height: 18px;
    flex: none;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .theme-menu-pop {
    position: absolute;
    right: 0;
    top: calc(100% + 0.4rem);
    z-index: 200;
    min-width: 11rem;
    padding: 0.35rem;
    border-radius: var(--r-md);
    background: var(--surface);
    border: 1px solid var(--border);
    box-shadow: var(--shadow-lg);
  }

  .theme-menu-item {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    width: 100%;
    padding: 0.5rem 0.65rem;
    border: 0;
    border-radius: var(--r-sm);
    background: transparent;
    color: var(--text);
    text-align: left;
  }

  .theme-menu-item span {
    flex: 1;
  }

  .theme-menu-item:hover {
    filter: none;
    background: var(--surface-2);
  }

  .theme-menu-item.on {
    color: var(--primary-ink);
    font-weight: 600;
  }

  .check {
    color: var(--primary);
  }
</style>
