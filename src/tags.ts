/**
 * [块] 物品和流体标签
 * 负责: 合并各资源里的标签文件，按游戏规则处理 replace 和 #子标签，回答“某标签有哪些成员”
 * 接入: `Tags.add` 吃掉资源里匹配的标签文件；`members`、`contains`、`names`；包裹判断在 package-tags.ts
 * 依据: 原版标签 JSON（values 可写字符串或 {id, required}，replace 覆盖先前内容）；世界导出包里成员已由游戏展开
 * 关键词: 标签 tag 物品标签 流体标签 任意木板
 */
export const itemTagPath = /^data\/([^/]+)\/tags\/items?\/(.+)\.json$/;
export const fluidTagPath = /^data\/([^/]+)\/tags\/fluids?\/(.+)\.json$/;
const qualified = (id:string) => id.includes(':') ? id : 'minecraft:'+id;

export class Tags {
  private definitions = new Map<string, Set<string>>();
  private replacedNames = new Set<string>();
  private cache = new Map<string, ReadonlySet<string>>();
  private readonly path: RegExp;
  constructor(path:RegExp) { this.path = path; }

  /** Takes the matching tag files out of `files`; later files add to a tag unless they say replace. */
  add(files:Record<string,Uint8Array>) {
    for (const [path, bytes] of Object.entries(files)) {
      const match = this.path.exec(path);
      if (!match) continue;
      delete files[path];
      let data;
      try { data = JSON.parse(new TextDecoder().decode(bytes)); } catch { continue; }
      if (!Array.isArray(data?.values)) continue;
      const key = match[1]+':'+match[2];
      const values = this.definitions.get(key) ?? new Set<string>();
      if (data.replace === true) { values.clear(); this.replacedNames.add(key); }
      for (const entry of data.values) {
        const id = typeof entry === 'string' ? entry : entry?.id;
        if (typeof id === 'string') values.add(id.startsWith('#') ? '#'+qualified(id.slice(1)) : qualified(id));
      }
      this.definitions.set(key, values);
      this.cache.clear();
    }
  }
  /** Did any loaded file replace this tag outright? */
  replaced(tag:string) { return this.replacedNames.has(tag); }
  names() { return this.definitions.keys(); }
  /** Does any loaded file define this tag? */
  has(tag:string) { return this.definitions.has(tag); }
  get size() { return this.definitions.size; }
  members(tag:string):ReadonlySet<string> {
    const cached = this.cache.get(tag);
    if (cached) return cached;
    const result = new Set<string>(), pending = [tag], visited = new Set<string>();
    while (pending.length) {
      const key = pending.pop()!;
      if (visited.has(key)) continue;
      visited.add(key);
      for (const entry of this.definitions.get(key) ?? []) {
        if (entry.startsWith('#')) pending.push(entry.slice(1));
        else result.add(entry);
      }
    }
    this.cache.set(tag, result);
    return result;
  }
  contains(tag:string, id:string) { return this.members(tag).has(id); }
}
