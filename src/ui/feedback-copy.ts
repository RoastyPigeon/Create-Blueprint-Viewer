// A lesson may create the button inside an iframe and present its dialog in the parent.
export function bindFeedbackCopy(
  form: HTMLFormElement,
  message: HTMLTextAreaElement,
  copy: HTMLButtonElement,
  status: HTMLElement,
  render: () => string
) {
  let revision = 0;
  let showingCopy = false;
  const invalidate = () => {
    revision++;
    if (showingCopy) status.replaceChildren();
    showingCopy = false;
  };
  form.addEventListener('input', invalidate);
  form.addEventListener('change', (event) => {
    if (event.target !== message) invalidate();
  });
  form.addEventListener('submit', invalidate);
  copy.onclick = async () => {
    invalidate();
    showingCopy = true;
    if (!message.value.trim()) {
      status.textContent = '请填写反馈内容。';
      message.focus();
      return;
    }
    const current = revision;
    const doc = form.ownerDocument;
    const text = render();
    const reminder = '公开前请检查正文和截图，移除个人信息。';
    try {
      await doc.defaultView!.navigator.clipboard.writeText(text);
      if (revision === current) status.textContent = '已复制。' + reminder;
    } catch {
      if (revision !== current || !form.isConnected) return;
      const fallback = doc.createElement('textarea');
      fallback.readOnly = true;
      fallback.value = text;
      status.replaceChildren('请手动复制。' + reminder, fallback);
      fallback.select();
    }
  };
}
