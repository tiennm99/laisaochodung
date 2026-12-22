<script>
  import * as panels from './play-page.svelte';

  /**
   * Test only: renders one panel of the play page.
   * @type {{
   *   panel: 'briefingPanel' | 'pausePanel' | 'rotatePrompt' | 'startErrorPanel',
   *   args?: unknown,
   * }}
   */
  let { panel, args } = $props();
  const snippet = $derived(/** @type {import('svelte').Snippet<[unknown]>} */ (panels[panel]));
</script>

{@render snippet(args)}
