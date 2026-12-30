import { bindFeedbackCopy } from './feedback-copy.ts';
import project from '../../package.json' with { type: 'json' };
import { el } from './elements.ts';

const config = (import.meta as ImportMeta & { env: Record<string, string> }).env;
const repo = (config.VITE_GITHUB_REPOSITORY ?? 'RoastyPigeon/Create-Blueprint-Viewer').trim();
let context: () => Record<string, string> = () => ({});
const labels: Record<string, string> = {
  version: '查看器',
  minecraft: '蓝图数据版本',
  resources: '资源',
  browser: '浏览器',
  viewport: '窗口',
  feature: '当前功能',
  lesson: '思索',
  size: '蓝图尺寸',
  blocks: '方块数',
};
export function browser() {
  const m =
    navigator.userAgent.match(/(Edg|Firefox|OPR)\/(\d+)/) ??
    navigator.userAgent.match(/(Chrome|Version)\/(\d+)/);
  return m ? ({ Edg: 'Edge', OPR: 'Opera', Version: 'Safari' }[m[1]] ?? m[1]) + ' ' + m[2] : '其他';
}
export function installFeedback(snapshot: typeof context) {
  context = snapshot;
  const button = document.getElementById('feedback-open')!;
  button.onclick = () => open(button);
}
export function lessonFeedback(heading: () => string) {
  const button = el('button', 'lesson-feedback', '反馈');
  button.type = 'button';
  button.title = '反馈这一步';
  button.setAttribute('aria-haspopup', 'dialog');
  button.onclick = () => open(button, heading());
  return button;
}
export function feedbackTarget(e: Event) {
  return e.target instanceof Element && !!e.target.closest('.feedback-dialog');
}
function open(trigger: HTMLElement, lesson?: string) {
  const doc = trigger.ownerDocument;
  if (doc.querySelector('.feedback-dialog[open]')) return;
  const info: Record<string, string> = {
    version: project.version,
    ...context(),
    browser: browser(),
    viewport: innerWidth + ' × ' + innerHeight,
  };
  if (lesson) info.lesson = lesson;
  const dialog = el('dialog', 'feedback-dialog');
  dialog.setAttribute('aria-labelledby', 'feedback-title');
  dialog.innerHTML = `
 <div class="feedback-head dialog-cap"><h2 id="feedback-title">意见反馈</h2><button type="button" aria-label="关闭反馈">×</button></div>
 <form>
 <label>反馈类型<select name="category"><option>功能异常</option><option>显示异常</option><option>教程问题</option><option>功能建议</option><option>其他</option></select></label>
 <label>反馈内容<textarea autofocus name="message" required maxlength="2000" placeholder="请描述你遇到的问题或建议…"></textarea></label>
 <section><label><input type="checkbox" checked name="include">附带环境信息</label><details><summary>查看详情</summary><dl></dl></details></section>
 <small>复制只写入剪贴板。GitHub 问题公开可见，请先删掉正文里的 QQ 号、邮箱、本机路径等私人信息。</small>
 <div role="status" aria-live="polite"></div>
 <div class="feedback-actions"><a hidden target="_blank" rel="noopener noreferrer">GitHub 公开反馈 ↗</a>
 <button type="button" class="copy primary">复制反馈</button></div>
 </form>`;
  const find = <T extends HTMLElement>(s: string) => dialog.querySelector<T>(s)!;
  const form = find<HTMLFormElement>('form'),
    message = find<HTMLTextAreaElement>('textarea'),
    include = find<HTMLInputElement>('[name=include]'),
    copy = find<HTMLButtonElement>('.copy'),
    link = find<HTMLAnchorElement>('a'),
    status = find('[role=status]');
  if (lesson) find<HTMLSelectElement>('select').value = '教程问题';
  const lines = Object.entries(info);
  for (const [key, value] of lines) find('dl').append(el('dt', '', labels[key]), el('dd', '', value));
  include.onchange = () => {
    find('details').hidden = !include.checked;
  };
  if (repo && /^[\w.-]+\/[\w.-]+$/.test(repo)) {
    link.hidden = false;
    link.href = 'https://github.com/' + repo + '/issues/new';
    link.title = '公开页面，请勿粘贴联系方式或私人文件';
  }
  const payload = () => ({
    category: find<HTMLSelectElement>('select').value,
    message: message.value.trim(),
    environment: include.checked ? info : undefined,
  });
  bindFeedbackCopy(form, message, copy, status, () => {
    const data = payload();
    return [
      data.category,
      data.message,
      ...(data.environment ? lines.map(([k, v]) => labels[k] + ' · ' + v) : []),
    ].join('\n');
  });
  form.onsubmit = (e) => e.preventDefault();
  const close = find<HTMLButtonElement>('.feedback-head button');
  close.onclick = () => dialog.close();
  dialog.onclose = () => {
    trigger.removeAttribute('aria-expanded');
    dialog.remove();
    if (trigger.isConnected) trigger.focus({ preventScroll: true });
  };
  dialog.addEventListener('keydown', (e) => e.stopPropagation());
  doc.body.append(dialog);
  trigger.setAttribute('aria-expanded', 'true');
  dialog.showModal();
}
