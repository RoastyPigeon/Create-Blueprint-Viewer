// IndexedDB is optional. A blocked upgrade must not hold up startup or the draft UI.
export function openDatabase(name: string, create: (db: IDBDatabase) => void) {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    let expired = false;
    const fail = () => {
      clearTimeout(timer);
      expired = true;
      reject(Error('无法打开本机存储，请检查站点权限或关闭其他查看器标签页后重试。'));
    };
    const timer = setTimeout(fail, 5000);
    request.onblocked = request.onerror = fail;
    request.onupgradeneeded = () => {
      if (expired) request.transaction?.abort();
      else create(request.result);
    };
    request.onsuccess = () => {
      clearTimeout(timer);
      if (expired) request.result.close();
      else resolve(request.result);
    };
  });
}
