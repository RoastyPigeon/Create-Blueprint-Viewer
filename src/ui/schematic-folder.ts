// The handle stays in this browser. The local server never accepts a folder path.
type Directory = FileSystemDirectoryHandle & {
  values(): AsyncIterableIterator<FileSystemDirectoryHandle | FileSystemFileHandle>;
  queryPermission(options: { mode: 'read' }): Promise<PermissionState>;
  requestPermission(options: { mode: 'read' }): Promise<PermissionState>;
};
const read = { mode: 'read' } as const;

// One optional directory per resource profile, separate from saved blueprints.
async function preference(profile: string, value?: Directory | null) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('create-viewer-folders', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('folders');
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
  });
  try {
    return await new Promise<Directory | undefined>((resolve, reject) => {
      const tx = db.transaction('folders', value === undefined ? 'readonly' : 'readwrite');
      const store = tx.objectStore('folders');
      const request =
        value === undefined ? store.get(profile) : value ? store.put(value, profile) : store.delete(profile);
      tx.oncomplete = () =>
        resolve(value === undefined ? (request.result as Directory | undefined) : undefined);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export function installSchematicFolder(container: HTMLElement, open: (file: FileSystemFileHandle) => void) {
  const picker = (
    window as Window & {
      showDirectoryPicker?: (options: { id: string; mode: 'read' }) => Promise<Directory>;
    }
  ).showDirectoryPicker;
  if (!picker) return;
  const get = (id: string) => container.querySelector<HTMLButtonElement>('#' + id)!;
  const choose = get('folder-pick'),
    forget = get('folder-clear'),
    grant = get('folder-grant');
  const list = container.querySelector<HTMLElement>('#folder-entries')!;
  const message = container.querySelector<HTMLElement>('#folder-status')!;
  const handles = new Map<string, Directory | null>();
  const temporary = new Set<string>();
  let current = '',
    generation = 0;
  async function scan(profile = current) {
    current = profile;
    const ticket = ++generation;
    container.hidden = !profile;
    if (!profile) return;
    list.replaceChildren();
    forget.hidden = grant.hidden = true;
    message.textContent = '';
    if (!handles.has(profile)) {
      const saved = await preference(profile).catch(() => undefined);
      if (ticket !== generation) return;
      handles.set(profile, saved ?? null);
    }
    const dir = handles.get(profile);
    choose.textContent = dir ? '更换目录' : '选择目录';
    if (!dir) return;
    forget.hidden = false;
    message.textContent = dir.name + ' · 正在读取…';
    try {
      const allowed = await dir.queryPermission(read);
      if (ticket !== generation) return;
      if (allowed !== 'granted') {
        grant.hidden = false;
        message.textContent = dir.name + ' · 需要重新允许读取。';
        return;
      }
      const files: FileSystemFileHandle[] = [];
      for await (const entry of dir.values()) {
        if (ticket !== generation) return;
        if (entry.kind === 'file' && /\.nbt$/i.test(entry.name)) files.push(entry);
      }
      if (ticket !== generation) return;
      const sort = new Intl.Collator('zh-CN', { numeric: true });
      const rows = files
        .sort((a, b) => sort.compare(a.name, b.name))
        .map((file) => {
          const button = document.createElement('button');
          button.className = 'file-button';
          const span = document.createElement('span');
          span.textContent = button.title = file.name;
          button.append(span);
          button.onclick = () => open(file);
          return button;
        });
      list.replaceChildren(...rows);
      message.textContent =
        dir.name +
        ' · ' +
        (files.length ? files.length + ' 份蓝图' : '当前目录没有 .nbt 文件') +
        (temporary.has(profile) ? ' · 仅本次有效' : '');
    } catch {
      if (ticket === generation) message.textContent = '目录无法读取，请重新选择。';
    }
  }
  async function change(value: Directory | null) {
    const profile = current;
    handles.set(profile, value);
    ++generation;
    try {
      await preference(profile, value);
      temporary.delete(profile);
    } catch {
      temporary.add(profile);
    }
    if (current !== profile) return;
    await scan(profile);
    if (!value && temporary.has(profile)) message.textContent = '已断开，但浏览器未能清除保存的目录。';
  }
  choose.onclick = async () => {
    const profile = current;
    try {
      const dir = await picker.call(window, { id: 'viewer-schematics', mode: 'read' });
      if (current === profile) await change(dir);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError'))
        message.textContent = '无法选择目录，也可直接导入 .nbt 文件。';
    }
  };
  forget.onclick = () => change(null);
  grant.onclick = async () => {
    try {
      await handles.get(current)?.requestPermission(read);
    } catch {
      /* Recheck the grant below. */
    }
    await scan();
  };
  return scan;
}
