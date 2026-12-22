<script>
  import BreachDetails from './breach-details.svelte';
  import { formatClock, formatFineBand, formatScore } from '../lib/format.js';
  import { LICENCE_NOTE, endReasonLabel, focusHeading, licenceLabel, resultVariant, zeroScoreReason } from '../lib/result.js';

  /**
   * `onnext` opens the next lesson; without it the screen has no "Bài tiếp theo".
   * @type {{
   *   report: import('../../contracts/score.js').ScoreReport,
   *   mode?: import('../../contracts/hud.js').RunMode,
   *   onretry: () => void,
   *   onchangemap: () => void,
   *   onnext?: () => void,
   * }}
   */
  let { report, mode = 'scored', onretry, onchangemap, onnext } = $props();
  const variant = $derived(resultVariant(mode));
  const total = $derived(formatFineBand(report.fineTotalVnd) ?? '0 ₫');
  const zeroReason = $derived(zeroScoreReason(report, mode));
  const titleId = $props.id();

  const PRIMARY = 'rounded-lg bg-police-500 text-stone-900 hover:bg-police-400 px-4 py-2 font-semibold';
  const SECONDARY = 'rounded-lg border border-stone-300 bg-white text-stone-900 hover:bg-stone-100 px-4 py-2';
</script>

<!-- Only the middle scrolls, so the score and the actions stay in view however long the list is. -->
<div
  class="mx-auto flex max-h-full w-full max-w-3xl flex-col overflow-hidden rounded-xl border-t-4 border-police-500 bg-white text-stone-900 shadow-2xl"
  role="dialog"
  aria-modal="true"
  aria-labelledby={titleId}
  data-testid="result-screen"
  data-mode={mode === 'free' ? 'free' : 'scored'}
>
  <header class="flex shrink-0 items-baseline justify-between gap-4 px-6 pb-4 pt-6 [@media(max-height:480px)]:pb-2 [@media(max-height:480px)]:pt-3">
    <div>
      <h2 id={titleId} class="text-2xl font-bold outline-none!" tabindex="-1" data-testid="result-title" {@attach focusHeading}>{variant.title}</h2>
      {#if variant.showEndReason}
        <p class="text-stone-700" data-testid="result-ended-by">{endReasonLabel(report.endedBy)}</p>
      {/if}
      {#if zeroReason}
        <p class="font-semibold text-kepi-600" data-testid="result-zero-reason">{zeroReason}</p>
      {/if}
    </div>
    {#if variant.showScore}
      <p class="shrink-0 text-4xl font-bold" data-testid="result-score">{formatScore(report.score)}</p>
    {/if}
  </header>

  <div class="flex min-h-0 flex-col gap-4 overflow-y-auto px-6 pb-4" data-testid="result-body">
    <dl class="grid grid-cols-2 gap-3 rounded-lg border border-stone-200 bg-stone-50 p-4 text-sm">
      <div>
        <dt class="text-stone-600">Tổng tiền phạt <span class="text-police-700">(ước tính)</span></dt>
        <dd class="text-lg font-semibold" data-testid="result-fine-total">{total}</dd>
      </div>
      {#if variant.showLicence}
        <div>
          <dt class="text-stone-600">Điểm giấy phép lái xe</dt>
          <dd class="text-lg font-semibold" data-testid="result-licence">{licenceLabel(report.licence)}</dd>
        </div>
      {/if}
      <p class="col-span-2 text-xs text-stone-600">
        Tổng tiền phạt cộng khung phạt của từng lỗi, trừ lỗi đã tính trong mức phạt gây tai nạn, chỉ để tham khảo.
        {#if variant.showLicence}{LICENCE_NOTE}{/if}
      </p>
    </dl>

    <div>
      <h3 class="mb-2 font-semibold">Các lỗi vi phạm ({report.breaches.length})</h3>
      {#if report.breaches.length === 0}
        <p class="rounded-lg bg-emerald-50 px-3 py-2 text-emerald-700" data-testid="result-clean">Không có lỗi nào. Lái rất tốt!</p>
      {:else}
        <ol class="space-y-3" data-testid="result-breaches">
          {#each report.breaches as breach (breach.episodeId)}
            <li class="rounded-lg border border-stone-200 border-l-4 border-l-kepi-500 bg-white p-3" data-testid="result-breach">
              <p class="mb-1 flex justify-between gap-2">
                <span class="font-semibold">{breach.title.vi}</span>
                <span class="text-xs tabular-nums text-stone-600">{formatClock(breach.t)}</span>
              </p>
              <BreachDetails {breach} scored={mode !== 'free'} />
            </li>
          {/each}
        </ol>
      {/if}
    </div>

    {#if report.notices.length > 0}
      <div>
        <h3 class="mb-2 font-semibold">Thông báo (không trừ điểm)</h3>
        <ol class="space-y-2" data-testid="result-notices">
          {#each report.notices as notice, i (i)}
            <li class="flex justify-between gap-2 rounded-lg border border-stone-200 border-l-4 border-l-stone-400 bg-white px-3 py-2 text-sm" data-testid="result-notice">
              <span>{notice.text.vi}</span>
              <span class="shrink-0 text-xs tabular-nums text-stone-600">{formatClock(notice.t)}</span>
            </li>
          {/each}
        </ol>
      </div>
    {/if}
  </div>

  <footer class="flex shrink-0 flex-wrap justify-end gap-3 border-t border-stone-200 px-6 py-4 [@media(max-height:480px)]:py-2">
    <button type="button" class={SECONDARY} data-testid="result-change-map" onclick={onchangemap}>Đổi bản đồ</button>
    <button type="button" class={onnext ? SECONDARY : PRIMARY} data-testid="result-retry" onclick={onretry}>Chơi lại</button>
    {#if onnext}
      <button type="button" class={PRIMARY} data-testid="result-next" onclick={onnext}>Bài tiếp theo</button>
    {/if}
  </footer>
</div>
