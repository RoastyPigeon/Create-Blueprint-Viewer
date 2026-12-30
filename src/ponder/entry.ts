import type { Home } from './home.ts';

export function installPonder(deps: Home) {
  const buttons = ['ponder-open', 'ponder-start'].map((id) => document.getElementById(id)!);
  let pending = false;
  async function open() {
    if (pending) return;
    pending = true;
    try {
      const { installPonder } = await import('./home.ts');
      if (!buttons[0].isConnected) return;
      const show = installPonder(deps);
      show();
    } catch (error) {
      console.error(error);
      deps.message('思索加载失败，请重新打开。');
    } finally {
      pending = false;
    }
  }
  for (const button of buttons) button.onclick = open;
}
