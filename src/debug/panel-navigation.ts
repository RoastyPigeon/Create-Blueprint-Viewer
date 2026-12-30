/** Preserve focus across synchronous panel rebuilds. Match by identity for list rows. */
export function panelFocus(host: HTMLElement) {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || !host.contains(active)) return () => {};
  const selector = 'button,input,select,summary';
  const controls = () => Array.from(host.querySelectorAll<HTMLElement>(selector));
  const index = controls().indexOf(active);
  const signature = (el: HTMLElement) =>
    [
      el.tagName,
      el.getAttribute('type'),
      el.id,
      el.getAttribute('aria-label') ?? el.title,
      el.dataset.kinetic,
      el.getAttribute('role'),
    ].join('|');
  const key = signature(active);
  return () => {
    if (active.isConnected || index < 0) return;
    const all = controls();
    const target =
      all[index] && signature(all[index]) === key ? all[index] : all.find((e) => signature(e) === key);
    target?.focus({ preventScroll: true });
  };
}

export function installGroupKeys(host: HTMLElement) {
  host.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || !(e.target instanceof HTMLButtonElement))
      return;
    const group = e.target.closest<HTMLElement>('[role=radiogroup],.rb-tabs,.menu-tabs');
    if (!group) return;
    const buttons = Array.from(group.querySelectorAll<HTMLButtonElement>('button:not([hidden]):enabled'));
    const i = buttons.indexOf(e.target),
      n = buttons.length;
    if (i < 0) return;
    const at = (
      { ArrowRight: (i + 1) % n, ArrowLeft: (i + n - 1) % n, Home: 0, End: n - 1 } as Record<string, number>
    )[e.key];
    if (at === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    const button = buttons[at];
    button.focus();
    button.click();
    if (!button.isConnected && group.classList.contains('rb-tabs'))
      host.querySelectorAll<HTMLButtonElement>('.rb-tabs button')[at]?.focus();
  });
}

/** Keep item, fluid, kind and nested size lists independent even when several are open. */
const listPositions = new WeakMap<HTMLElement, Map<string, number>>();
export function saveListScroll(host: HTMLElement, nextMode: string) {
  const saved = listPositions.get(host) ?? new Map<string, number>();
  listPositions.set(host, saved);
  const lists = () => host.querySelectorAll<HTMLElement>('[data-network-list]');
  const previous = host.dataset.activeMode;
  if (previous)
    for (const list of lists()) saved.set(previous + ':' + list.dataset.networkList, list.scrollTop);
  host.dataset.activeMode = nextMode;
  return () => {
    for (const list of lists()) list.scrollTop = saved.get(nextMode + ':' + list.dataset.networkList) ?? 0;
  };
}
