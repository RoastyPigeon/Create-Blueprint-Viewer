import { el } from '../ui/elements.ts';

// The player is mounted above the lesson iframe. Both use viewport coordinates.
export function challengeDock(
  bar: HTMLElement,
  lead: HTMLElement,
  heading: HTMLElement,
  checklist: HTMLElement,
  reserve: (bottom?: number, corner?: DOMRect) => void
) {
  const toolbar = document.querySelector<HTMLElement>('.view-toolbar')!;
  const workspace = document.querySelector<HTMLElement>('.workspace')!;
  const fold = el('button', 'ponder-fold');
  const count = el('small', 'ponder-count');
  lead.insertBefore(count, heading.nextSibling);
  lead.insertBefore(fold, lead.lastElementChild);
  let compact = false,
    auto = false,
    cramped = false,
    challenge = false;
  const update = () => {
    const closed = compact || auto;
    bar.classList.toggle('folded', challenge && closed);
    fold.hidden = count.hidden = !challenge;
    const answer = !!bar.querySelector('.ponder-field input');
    fold.textContent = closed ? (answer ? '展开答题' : '展开') : '收起';
    fold.setAttribute('aria-expanded', String(!closed));
    fold.setAttribute(
      'aria-label',
      closed ? (answer ? '展开挑战清单并答题' : '展开挑战清单') : '收起挑战清单'
    );
  };
  const reserveSpace = () => {
    if (!bar.isConnected) return;
    const rect = bar.getBoundingClientRect();
    const gap =
      challenge && !compact && !auto && workspace.clientWidth >= 840 ? Math.ceil(rect.width) + 24 : 0;
    workspace.style.setProperty('--task-space', gap + 'px');
    if (challenge)
      workspace.style.setProperty(
        '--task-bottom',
        Math.ceil(rect.bottom - workspace.getBoundingClientRect().top) + 10 + 'px'
      );
    else workspace.style.removeProperty('--task-bottom');
    document.body.style.setProperty(
      '--lesson-inset',
      (challenge ? 0 : Math.ceil(innerHeight - rect.top) + 8) + 'px'
    );
    const area = workspace.getBoundingClientRect();
    // Move only HUD elements which would otherwise disappear under the card.
    const shift = challenge && rect.bottom > area.bottom - 78 ? Math.ceil(area.right - rect.left) + 2 : 0;
    workspace.style.setProperty('--task-hud-shift', shift + 'px');
    const overlap = !challenge && rect.left < area.left + 280 && rect.right > area.left;
    workspace.style.setProperty(
      '--lesson-overlap',
      (overlap ? Math.ceil(area.bottom - rect.top) + 8 : 0) + 'px'
    );
    reserve(challenge ? undefined : rect.top - 8, challenge ? rect : undefined);
  };
  function fit() {
    if (!challenge) {
      reserveSpace();
      return;
    }
    const modal = document.querySelector<HTMLElement>('dialog[open], #app > [role=menu]:not([hidden])');
    const rect = modal?.getBoundingClientRect();
    const edge = rect?.right;
    const split = edge !== undefined && innerWidth - edge > 330;
    bar.style.maxWidth = split ? innerWidth - edge - 20 + 'px' : '';
    const tree = workspace.classList.contains('rt-open');
    const edgeY = tree ? workspace.getBoundingClientRect().top : toolbar.getBoundingClientRect().bottom;
    const top = Math.max(10, Math.ceil(edgeY) + 8);
    const cover = (!!rect && !split) || (tree && workspace.clientWidth < 840);
    const margin = cover ? 6 : top;
    // The iframe's footer is outside the workspace. Constrain even an
    // explicitly expanded checklist to the usable area above it.
    const bottom = Math.min(innerHeight, workspace.getBoundingClientRect().bottom);
    const available = Math.max(0, Math.floor(bottom) - margin - 8);
    // A temporary menu must not override a player's manual fold preference.
    const crowded = innerWidth < 820 || bottom - top - 8 < 310;
    bar.style.setProperty('--task-top', margin + 'px');
    bar.style.setProperty('--task-height', available + 'px');
    if (cover !== auto || crowded !== cramped || !bar.classList.contains('docked')) {
      auto = cover;
      if (crowded !== cramped) compact = crowded;
      cramped = crowded;
    }
    bar.classList.add('docked');
    update();
    reserveSpace();
  }
  fold.onclick = () => {
    compact = !(compact || auto);
    auto = false;
    update();
    reserveSpace();
  };
  const dialogs = new MutationObserver(fit);
  dialogs.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] });
  dialogs.observe(workspace, { attributes: true, attributeFilter: ['class'] });
  // The visibility menu is reused. The catalogue mounts its context menu on demand.
  dialogs.observe(document.getElementById('app')!, { childList: true });
  for (const menu of document.querySelectorAll('#app > [role=menu]'))
    dialogs.observe(menu, { attributes: true, attributeFilter: ['hidden', 'style'] });
  const sizes = new ResizeObserver(reserveSpace);
  sizes.observe(bar);
  const layout = new ResizeObserver(fit);
  layout.observe(toolbar);
  layout.observe(workspace);
  const counts = new MutationObserver(() => {
    count.textContent = checklist.querySelector('strong')?.textContent ?? '';
  });
  counts.observe(checklist, { childList: true, subtree: true });
  window.addEventListener('resize', fit);
  window.addEventListener(
    'pagehide',
    () => {
      for (const ob of [dialogs, sizes, layout, counts]) ob.disconnect();
      window.removeEventListener('resize', fit);
    },
    { once: true }
  );
  update();
  return (active: boolean) => {
    if (!active && !challenge) return;
    if (active !== challenge) {
      challenge = active;
      compact = auto = cramped = false;
      bar.classList.remove('docked');
      bar.style.maxWidth = '';
      bar.scrollTop = 0;
      update();
    }
    fit();
  };
}
