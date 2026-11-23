import type { DeckPlugin } from '../types';
import {attachReading} from './reading-player';
// Per-slide reveal state survives navigation within the loaded lesson. No student data is stored.
const steps = new Map<string, number>();
function attach(root: HTMLElement) {
 const slide = root.querySelector<HTMLElement>('.pg-slide');
 if (!slide) return () => {};
 const page = slide;
 const reader = attachReading(page);
 const id = page.id, max = Number(page.dataset.steps ?? 0), final = page.dataset.final === 'true';
 let current = Math.min(max, steps.get(id) ?? 0), timers: number[] = [];
 const prev = page.querySelector<HTMLButtonElement>('[data-action="pg-prev"]')!;
 const next = page.querySelector<HTMLButtonElement>('[data-action="pg-next"]')!;
 const replay = page.querySelector<HTMLButtonElement>('[data-action="pg-replay"]');
 const cancel = () => { timers.forEach(window.clearTimeout); timers = []; };
 function render() {
  steps.set(id, current); page.dataset.step = String(current);
  page.querySelectorAll<HTMLElement>('[data-reveal]').forEach(el => {
   const shown = Number(el.dataset.reveal) <= current;
   el.classList.toggle('pg-hidden', !shown); el.setAttribute('aria-hidden', String(!shown));
  });
  page.querySelectorAll<HTMLElement>('[data-highlight]').forEach(el => el.classList.toggle('pg-on', current >= Number(el.dataset.highlight)));
  page.querySelectorAll<HTMLElement>('[data-dot], [data-word]').forEach(el => {
   const n = Number(el.dataset.dot ?? el.dataset.word);
   el.classList.toggle('pg-on', current === 6 + n);
  });
  prev.textContent = current > 0 ? '上一步' : '上一頁';
  prev.disabled = id === 'pg-cover' && current === 0;
  next.disabled = final && current === max;
  next.textContent = final && current === max ? '示範完成' : current < max ? '下一步' : '下一頁';
  if (replay) replay.disabled = current < 5;
  const progress = page.querySelector('.pg-progress');
  if (progress) progress.textContent = max ? `${current + 1} / ${max + 1} 步` : '';
 }
 function navigate(key: 'ArrowLeft' | 'ArrowRight') {
  // Reuse the host's existing preview/projector navigation, including cloud sync.
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
 }
 function move(delta: number, navigateAtEdge: boolean) {
  cancel();
  if (delta > 0 && current < max || delta < 0 && current > 0) { current += delta; render(); return true; }
  if (navigateAtEdge && !(final && delta > 0)) navigate(delta < 0 ? 'ArrowLeft' : 'ArrowRight');
  return false;
 }
 function act(action: string) {
  if(action.startsWith('pg-read-')){reader.action(action);return;}
  if(reader.isOpen()&&(action==='pg-next'||action==='pg-prev'||action==='pg-reset'))reader.action('pg-read-stop');
  if (action === 'pg-next') move(1, true);
  if (action === 'pg-prev') move(-1, true);
  if (action === 'pg-reset') { cancel(); current = 0; render(); }
  if (action === 'pg-replay' && final && current >= 5) {
   cancel(); current = 6; render();
   [7, 8, 9].forEach((value, i) => timers.push(window.setTimeout(() => { current = value; render(); }, (i + 1) * 750)));
  }
 }
 const click = (event: MouseEvent) => {
  const button = (event.target as HTMLElement).closest<HTMLElement>('[data-action]');
  if (!button || !root.contains(button)) return;
  event.stopPropagation(); act(button.dataset.action ?? '');
 };
 const key = (event: KeyboardEvent) => {
  if(reader.handleKey(event)){event.preventDefault();event.stopImmediatePropagation();return;}
  if (event.altKey || event.ctrlKey || event.metaKey || !(event.target instanceof HTMLElement)) return;
  if (event.target.closest('input,textarea,select,button,[contenteditable="true"]')) return;
  const right = event.key === 'ArrowRight' || event.code === 'Space';
  if (!right && event.key !== 'ArrowLeft') return;
  if (event.repeat) { event.preventDefault(); event.stopImmediatePropagation(); return; }
  if (right && current < max || !right && current > 0 || final && right) {
   event.preventDefault(); event.stopImmediatePropagation(); move(right ? 1 : -1, false);
  }
 };
 const visibility = () => { if (document.hidden) cancel(); };
 render(); root.addEventListener('click', click); window.addEventListener('keydown', key, true);
 document.addEventListener('visibilitychange', visibility);
 return () => { reader.destroy(); cancel(); root.removeEventListener('click', click); window.removeEventListener('keydown', key, true); document.removeEventListener('visibilitychange', visibility); };
}
export default { attach } satisfies DeckPlugin;
