// Use the short side of the physical screen in CSS pixels. Rotating the phone,
// opening a keyboard or embedding a lesson must not change which tools exist.
export const phone =
  typeof window !== 'undefined' &&
  window.matchMedia?.('(pointer: coarse) and (hover: none)').matches === true &&
  Math.min(window.screen.width, window.screen.height) <= 600;

/** Expose horizontal overflow without relying on a permanently visible scrollbar. */
export function installPhoneToolbar(toolbar: HTMLElement) {
  const page = document.createElement('button');
  page.className = 'phone-page';
  page.hidden = true;
  toolbar.after(page);
  const atEnd = () => toolbar.scrollLeft + toolbar.clientWidth >= toolbar.scrollWidth - 1;
  function update() {
    const width = toolbar.clientWidth + (page.hidden ? 0 : page.offsetWidth + 2);
    page.hidden = !toolbar.clientWidth || toolbar.scrollWidth <= width;
    const back = atEnd();
    page.textContent = back ? '‹' : '›';
    page.setAttribute('aria-label', back ? '返回工具栏开头' : '显示更多查看工具');
  }
  page.onclick = () => {
    toolbar.scrollLeft = atEnd() ? 0 : toolbar.scrollLeft + toolbar.clientWidth - 28;
  };
  toolbar.addEventListener('scroll', update);
  const resize = new ResizeObserver(update);
  resize.observe(toolbar);
  for (const group of toolbar.children) resize.observe(group);
}
