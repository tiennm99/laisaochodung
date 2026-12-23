<script module>
  import BreachDetails from '../result/breach-details.svelte';
  import { formatClock } from '../lib/format.js';
  import { PRESET_NAMES } from '../lib/hud-view.js';
  import { pageHref } from '../lib/route.js';

  // The panels are module snippets, so a component test can render each one in any state.
  export { briefingPanel, pausePanel, rotatePrompt, startErrorPanel };

  const PRIMARY = 'rounded-lg bg-police-500 px-4 py-2 font-semibold text-stone-900 hover:bg-police-400';
  const SECONDARY = 'rounded-lg border border-stone-300 bg-white px-4 py-2 text-stone-900 hover:bg-stone-100';

  /**
   * Moves focus to a panel's heading when the panel opens, so a screen reader announces it. Never
   * to a button: a driving key still held must not press it.
   * @param {HTMLElement} node Heading with `tabindex="-1"`.
   */
  function takeFocus(node) {
    node.focus({ preventScroll: true });
  }
</script>

<script>
  import { onMount, untrack } from 'svelte';
  import Hud from '../hud/hud.svelte';
  import ResultScreen from '../result/result-screen.svelte';
  import { readControlPreset } from '../lib/control-preset-store.js';
  import { briefingView } from '../lib/briefing.js';
  import { emptyBreachLog, logBreaches } from '../lib/breach-log.js';
  import { needsRotation, startErrorView } from '../lib/hud-view.js';
  import { watchBadgeVisibility } from '../lib/key-label.js';
  import { dismissToast, emptyToastStack, followPause, ingestBreaches, newPlayClock, playTime, pruneToasts } from '../lib/toast-stack.js';
  import { playHref } from '../lib/route.js';

  /**
   * The play screen. A map with a briefing starts held: the briefing covers the first frame and the
   * clock starts with "Bắt đầu lái". `mapEntry` is read when the run starts, so mount the screen
   * once the map index has loaded or failed. `nextMapId` is the lesson "Bài tiếp theo" opens.
   * @type {{
   *   game: import('../../contracts/hud.js').GameApi | null,
   *   canvas: HTMLElement | null,
   *   camera?: import('../../game/camera-control.js').CameraControl | null,
   *   mapId: string | null,
   *   vehicleId: string | null,
   *   mode?: import('../../contracts/hud.js').RunMode,
   *   vehicles: ReadonlyArray<import('../../contracts/vehicle.js').VehicleInfo>,
   *   mapEntry: import('../../contracts/catalog.js').MapIndexEntry | null,
   *   nextMapId?: string | null,
   * }}
   */
  let { game, canvas, camera = null, mapId, vehicleId, mode = 'scored', vehicles, mapEntry, nextMapId = null } = $props();

  /** @type {import('../../contracts/controls.js').CameraMode} */
  let cameraMode = $state('chase');
  $effect(() =>
    camera?.subscribe((mode) => {
      cameraMode = mode;
    }),
  );

  const vehicle = $derived(vehicles.find((v) => v.id === vehicleId) ?? null);

  let hud = $state(/** @type {import('../../contracts/hud.js').HudState | null} */ (null));
  let error = $state(/** @type {import('../lib/hud-view.js').StartErrorView | null} */ (null));
  let stack = $state.raw(emptyToastStack());
  let breachLog = $state.raw(emptyBreachLog());
  /** Toasts age on this clock, which stops while the run is paused. */
  let clock = newPlayClock();
  /** Counts "Thử lại" presses; each one starts the run again. */
  let attempt = $state(0);
  /** The run waits at `ready` for the player to close the briefing. */
  let held = $state(false);
  /** The briefing is open again over a paused run. */
  let reviewing = $state(false);
  /** Counts restarts; the HUD rebuilds its on-screen controls when it changes. */
  let runKey = $state(0);

  const problem = $derived(
    !game
      ? 'Trò chơi chưa sẵn sàng.'
      : !mapId
        ? 'Chưa chọn bản đồ.'
        : !vehicle
          ? 'Phương tiện không hợp lệ.'
          : null,
  );

  const briefing = $derived(
    vehicle && hud ? briefingView(mapEntry, { legalClass: vehicle.legalClass, preset: hud.controlPreset, mode: hud.mode }) : null,
  );

  let windowW = $state(0);
  let windowH = $state(0);
  const rotate = $derived(
    vehicle !== null && !problem && !error && hud?.runStatus !== 'finished' && needsRotation(windowW, windowH, vehicle.legalClass),
  );
  // Nobody can drive under the prompt. Turning the phone back only uncovers the pause panel.
  $effect(() => {
    if (rotate && hud?.runStatus === 'running') untrack(() => game?.pause());
  });

  let showKeys = $state(true);
  onMount(() => {
    // No input has reached this screen yet, so the device decides first: no key names on a phone.
    showKeys = !window.matchMedia('(pointer: coarse)').matches;
    return watchBadgeVisibility(window, (shown) => (showKeys = shown), showKeys);
  });

  const briefingOpen = $derived(!rotate && briefing !== null && ((held && hud?.runStatus === 'ready') || reviewing));
  // Decided as the briefing opens and kept while it is open: key names change its height, and the
  // press that brings them out would move the button from under the pointer before its release.
  let briefingKeys = $state(false);
  $effect.pre(() => {
    if (briefingOpen) briefingKeys = untrack(() => showKeys);
  });

  /** Forgets the breaches of the last run. */
  function clearBreaches() {
    stack = emptyToastStack();
    breachLog = emptyBreachLog();
    clock = newPlayClock();
  }

  $effect(() => {
    void attempt;
    const g = game;
    const map = mapId;
    const v = vehicle;
    if (!g || !map || !v) return;
    return untrack(() => {
      let active = true;
      hud = null;
      error = null;
      reviewing = false;
      clearBreaches();
      const off = g.subscribe((state) => {
        if (!active) return;
        if (state.runStatus === 'ready' && hud?.runStatus !== 'ready') clearBreaches();
        if (state.runStatus !== 'ready') held = false;
        if (state.runStatus !== 'paused') reviewing = false;
        hud = state;
        const now = performance.now();
        clock = followPause(clock, state.runStatus === 'paused', now);
        stack = ingestBreaches(stack, state.toasts, playTime(clock, now));
        breachLog = logBreaches(breachLog, state.toasts);
      });
      // Set after subscribing, which may replay a state of the last run.
      held = Boolean(mapEntry?.briefing);
      g.start(map, v.id, { controlPreset: readControlPreset(), mode, ...(held ? { holdAtStart: true } : {}) }).catch((/** @type {unknown} */ err) => {
        console.error('Failed to start the run', err);
        if (active) error = startErrorView(err);
      });
      const timer = setInterval(() => {
        stack = pruneToasts(stack, playTime(clock, performance.now()));
      }, 250);
      return () => {
        active = false;
        clearInterval(timer);
        off();
        try {
          g.quit();
        } catch (err) {
          console.error('Failed to end the run on leaving the play screen', err);
        }
      };
    });
  });

  /**
   * Keeps the game canvas in the play screen; removing it on leave does not destroy it.
   * @param {HTMLElement} node Container.
   * @returns {(() => void) | undefined} Cleanup.
   */
  function attachCanvas(node) {
    const el = canvas;
    if (!el) return undefined;
    node.appendChild(el);
    return () => el.remove();
  }

  function togglePause() {
    if (!game || !hud) return;
    if (hud.runStatus === 'running') game.pause();
    else if (hud.runStatus === 'paused') game.resume();
  }

  function restart() {
    held = false;
    clearBreaches();
    runKey += 1;
    // The old run is gone: its pause or result panel must not take presses while the new one loads.
    hud = null;
    game?.restart().catch((/** @type {unknown} */ err) => {
      console.error('Failed to restart the run', err);
      error = startErrorView(err);
    });
  }

  /** Opens the next lesson: offered only after a scored run that reached its finish. */
  const openNext = $derived.by(() => {
    const next = nextMapId;
    if (!next || !vehicleId || hud?.mode === 'free' || hud?.report?.endedBy !== 'finish') return undefined;
    return () => {
      location.hash = playHref(next, vehicleId, mode);
    };
  });

  function changeMap() {
    location.hash = pageHref('home');
  }
</script>

<svelte:window bind:innerWidth={windowW} bind:innerHeight={windowH} />

{#snippet startErrorPanel(
  /** @type {{message: string, onretry?: () => void, onreload?: () => void}} */ { message, onretry, onreload },
)}
  <div class="absolute inset-0 flex items-center justify-center p-3">
    <div class="max-w-md rounded-xl border border-stone-200 bg-white p-6 text-center shadow-xl" data-testid="play-error" role="alert">
      <p class="mb-4">{message}</p>
      <div class="flex flex-wrap items-center justify-center gap-3">
        {#if onreload}
          <button type="button" class={PRIMARY} data-testid="play-error-reload" onclick={onreload}>Tải lại trang</button>
        {/if}
        {#if onretry}
          <button type="button" class={PRIMARY} data-testid="play-error-retry" onclick={onretry}>Thử lại</button>
        {/if}
        <a class={SECONDARY} href={pageHref('home')}>Về trang chủ</a>
      </div>
    </div>
  </div>
{/snippet}

{#snippet rotatePrompt()}
  <div class="absolute inset-0 z-30 flex flex-col items-center justify-center gap-6 bg-stone-900 p-6 text-center text-white" data-testid="rotate-prompt" role="dialog" aria-labelledby="rotate-title">
    <svg viewBox="0 0 48 48" class="h-20 w-20 text-police-400" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="6" y="6" width="16" height="28" rx="3" />
      <rect x="18" y="28" width="26" height="14" rx="3" fill="currentColor" fill-opacity="0.25" />
      <path d="M28 10 a12 12 0 0 1 10 10 M34 17 l4 4 l4 -4" />
    </svg>
    <h2 class="text-2xl font-bold outline-none!" id="rotate-title" tabindex="-1" {@attach takeFocus}>Xoay ngang điện thoại để lái</h2>
    <a class="text-police-300 underline" href={pageHref('home')}>Về trang chủ</a>
  </div>
{/snippet}

{#snippet briefingPanel(
  /** @type {{briefing: import('../lib/briefing.js').BriefingView, showKeys: boolean, closeLabel: string, onclose: () => void}} */ {
    briefing: view,
    showKeys: keys,
    closeLabel,
    onclose,
  },
)}
  <!-- Above the HUD's top-right buttons, which do nothing before the run starts. On a short screen
       (a landscape phone) the controls move beside the rules, so more of it fits without scrolling. -->
  <div class="absolute inset-0 z-20 flex items-center justify-center bg-stone-900/40 p-3" data-testid="briefing">
    <div class="flex max-h-full w-full max-w-xl flex-col rounded-xl border-t-4 border-police-500 bg-white shadow-xl [@media(max-height:480px)]:max-w-3xl" role="dialog" aria-labelledby="briefing-title">
      <div class="flex min-h-0 flex-col gap-3 overflow-y-auto p-5 pb-3 [@media(max-height:480px)]:gap-2 [@media(max-height:480px)]:pt-3">
        <h2 class="text-2xl font-bold outline-none!" id="briefing-title" tabindex="-1" {@attach takeFocus}>{view.title}</h2>
        <p data-testid="briefing-goal">{view.goal}</p>
        {#if view.limit}
          <p data-testid="briefing-limit">Thời gian cho phép: <span class="font-semibold tabular-nums">{view.limit}</span></p>
        {/if}
        <div class="flex flex-col gap-3 [@media(max-height:480px)]:flex-row [@media(max-height:480px)]:gap-6">
          <div class="flex-1">
            <h3 class="font-semibold">Luật cần nhớ</h3>
            <ul class="ml-5 list-disc space-y-1" data-testid="briefing-rules">
              {#each view.rules as rule, i (i)}
                <li>{rule}</li>
              {/each}
            </ul>
          </div>
          {#if view.actions.length > 0}
            <div class="flex-1">
              <h3 class="mb-1 font-semibold">Nút điều khiển cần dùng</h3>
              <ul class="flex flex-wrap gap-2 text-sm" data-testid="briefing-actions">
                {#each view.actions as item (item.action)}
                  <li class="flex items-center gap-2 rounded-lg border border-stone-200 bg-stone-50 px-2 py-1">
                    {item.name}
                    {#if keys}
                      <kbd class="rounded border border-stone-400 bg-white px-1.5 font-mono text-xs font-semibold leading-5 text-stone-800 shadow-sm">{item.key}</kbd>
                    {/if}
                  </li>
                {/each}
              </ul>
            </div>
          {/if}
        </div>
      </div>
      <div class="flex shrink-0 justify-end border-t border-stone-200 px-5 py-3 [@media(max-height:480px)]:py-2">
        <button type="button" class={PRIMARY} data-testid="briefing-close" onclick={onclose}>{closeLabel}</button>
      </div>
    </div>
  </div>
{/snippet}

{#snippet pausePanel(
  /** @type {{state: import('../../contracts/hud.js').HudState, breaches: import('../lib/breach-log.js').BreachLog, onresume: () => void, onrestart: () => void, onquit: () => void, onbriefing?: () => void}} */ {
    state: paused,
    breaches,
    onresume,
    onrestart,
    onquit,
    onbriefing,
  },
)}
  {@const scored = paused.mode !== 'free'}
  <!-- Not modal: the HUD's top-right buttons stay usable above the overlay. On a short screen the
       breach list moves beside the buttons, and the panel stays left of the HUD's. -->
  <div
    class="absolute inset-0 flex items-center justify-center bg-stone-900/40 p-3 {breaches.length > 0 ? '[@media(max-height:600px)]:pr-48' : ''}"
    data-testid="pause-overlay"
  >
    <div
      class="flex max-h-full flex-col gap-4 rounded-xl border-t-4 border-police-500 bg-white p-5 shadow-xl {breaches.length > 0
        ? 'w-full max-w-md [@media(max-height:600px)]:max-w-2xl [@media(max-height:600px)]:flex-row'
        : ''}"
      role="dialog"
      aria-labelledby="pause-title"
    >
      <div class="flex max-w-xs shrink-0 flex-col gap-3 self-center text-center [@media(max-height:600px)]:max-h-full [@media(max-height:600px)]:max-w-56 [@media(max-height:600px)]:gap-2 [@media(max-height:600px)]:overflow-y-auto">
        <h2 class="text-2xl font-bold outline-none!" id="pause-title" tabindex="-1" {@attach takeFocus}>Tạm dừng</h2>
        {#if paused.pauseCause === 'graphics'}
          <p class="text-sm font-medium text-kepi-600" data-testid="pause-graphics">Đồ hoạ bị gián đoạn. Bấm Tiếp tục khi hình ảnh trở lại, hoặc Chơi lại.</p>
        {/if}
        <p class="text-sm text-stone-700" data-testid="pause-preset">
          Điều khiển: {PRESET_NAMES[paused.controlPreset]}
          <span class="block text-xs text-stone-500">đổi ở trang chủ, áp dụng ở lượt sau</span>
        </p>
        <button type="button" class={PRIMARY} data-testid="pause-resume" onclick={onresume}>Tiếp tục</button>
        {#if onbriefing}
          <button type="button" class={SECONDARY} data-testid="pause-briefing" onclick={onbriefing}>Xem lại hướng dẫn</button>
        {/if}
        <button type="button" class={SECONDARY} data-testid="pause-restart" onclick={onrestart}>Chơi lại</button>
        <button type="button" class="rounded-lg bg-kepi-500 px-4 py-2 text-white hover:bg-kepi-600" data-testid="pause-quit" onclick={onquit}>
          {scored ? 'Kết thúc lượt chơi' : 'Thoát'}
        </button>
      </div>
      {#if breaches.length > 0}
        <div class="flex min-h-0 flex-1 flex-col gap-2">
          <h3 class="font-semibold" data-testid="pause-breach-count">Lỗi trong lượt này ({breaches.length})</h3>
          <ol class="min-h-0 space-y-2 overflow-y-auto" data-testid="pause-breaches">
            {#each breaches as breach (breach.episodeId)}
              <li class="rounded-lg border border-l-4 border-stone-200 border-l-kepi-500 p-3" data-testid="pause-breach">
                <p class="mb-1 flex justify-between gap-2">
                  <span class="font-semibold">{breach.title.vi}</span>
                  <span class="text-xs tabular-nums text-stone-600">{formatClock(breach.t)}</span>
                </p>
                <BreachDetails {breach} {scored} />
              </li>
            {/each}
          </ol>
        </div>
      {/if}
    </div>
  </div>
{/snippet}

<div class="play-screen relative h-screen w-screen overflow-hidden bg-stone-100 text-stone-900" data-testid="play-screen">
  <div class="absolute inset-0" data-testid="canvas-mount" {@attach attachCanvas}></div>

  {#if problem}
    {@render startErrorPanel({ message: problem })}
  {:else if error}
    {@render startErrorPanel({
      message: error.message,
      onretry: error.action === 'retry' ? () => (attempt += 1) : undefined,
      onreload: error.action === 'reload' ? () => location.reload() : undefined,
    })}
  {:else if hud}
    {#if hud.runStatus !== 'finished' && vehicle}
      <Hud
        state={hud}
        {vehicle}
        toasts={stack.items}
        controls={/** @type {import('../../contracts/hud.js').GameApi} */ (game).controls}
        {cameraMode}
        {runKey}
        onpause={togglePause}
        ondismiss={(id) => (stack = dismissToast(stack, id))}
        onlook={(move) => camera?.look(move, 'drag')}
      />
    {/if}

    {#if rotate}
      <!-- The prompt below covers the screen; a panel opens, and takes focus, once it is gone. -->
    {:else if briefing && held && hud.runStatus === 'ready'}
      {@render briefingPanel({ briefing, showKeys: briefingKeys, closeLabel: 'Bắt đầu lái', onclose: () => game?.resume() })}
    {:else if briefing && reviewing}
      {@render briefingPanel({ briefing, showKeys: briefingKeys, closeLabel: 'Quay lại', onclose: () => (reviewing = false) })}
    {:else if hud.runStatus === 'paused'}
      {@render pausePanel({
        state: hud,
        breaches: breachLog,
        onresume: () => game?.resume(),
        onrestart: restart,
        onquit: () => game?.quit(),
        onbriefing: briefing ? () => (reviewing = true) : undefined,
      })}
    {/if}

    {#if hud.runStatus === 'finished'}
      <div class="absolute inset-0 flex items-center justify-center bg-stone-900/50 px-6 pb-8 pt-6">
        {#if hud.report}
          <ResultScreen report={hud.report} mode={hud.mode} onretry={restart} onchangemap={changeMap} onnext={openNext} />
        {:else}
          <div class="rounded-xl border border-stone-200 bg-white p-6 text-center shadow-xl" data-testid="result-missing">
            <p class="mb-4">Lượt chơi đã kết thúc nhưng không có kết quả.</p>
            <button type="button" class="rounded-lg border border-stone-300 bg-white text-stone-900 hover:bg-stone-100 px-4 py-2" onclick={changeMap}>Về trang chủ</button>
          </div>
        {/if}
      </div>
    {/if}
  {:else}
    <div class="absolute inset-0 flex items-center justify-center"><span class="rounded-lg bg-white/90 px-4 py-2 text-stone-800 shadow">Đang tải bản đồ…</span></div>
  {/if}

  {#if rotate}
    {@render rotatePrompt()}
  {/if}

  {#if mapEntry?.kind === 'osm'}
    <p
      class="pointer-events-none absolute bottom-[max(0.25rem,env(safe-area-inset-bottom))] left-1/2 w-max max-w-80 -translate-x-1/2 rounded bg-white/90 px-2 py-0.5 text-center text-[11px] leading-tight text-stone-700 shadow-sm"
      data-testid="osm-attribution"
    >
      <a class="pointer-events-auto underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">
        {mapEntry.attribution ?? '© OpenStreetMap contributors, ODbL'}
      </a>
      · bản đồ mô phỏng, biển báo có thể khác ngoài thực tế
    </p>
  {/if}
</div>
