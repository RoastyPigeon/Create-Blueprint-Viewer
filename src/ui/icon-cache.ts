/** Coalesce in-flight loads. A miss is retryable on the next request, even without a resource change. */
export class IconCache {
  private readonly entries = new Map<string, Promise<string | undefined>>();
  private readonly capacity: number;
  constructor(capacity: number) {
    this.capacity = capacity;
  }
  clear() {
    this.entries.clear();
  }
  get(key: string, load: () => Promise<string | undefined>) {
    const existing = this.entries.get(key);
    if (existing) return existing;
    const result = Promise.resolve()
      .then(load)
      .catch(() => undefined)
      .then((url) => {
        if (!url && this.entries.get(key) === result) this.entries.delete(key);
        return url;
      });
    if (this.entries.size >= this.capacity) this.entries.delete(this.entries.keys().next().value!);
    this.entries.set(key, result);
    return result;
  }
}
