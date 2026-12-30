import {Tags,itemTagPath} from './tags.ts';
/**
 * [块] 包裹物品
 * 负责: 认出哪些物品是包裹，附属模组的包裹（如流体包裹）也算
 * 接入: 资源实例的物品标签就是一个 `PackageTags`；没载入资源时只认 Create 自己的命名
 * 别用于: 判断方块收不收包裹（cargo-kinds 的 packagesOnly）
 * 依据: Create 的 data/create/tags/item/packages.json；本机 createframed 1.7.3、龙+ 1.11.9、mechanicals 1.1.0 的包裹都在这个标签里
 * 关键词: 包裹 纸箱 流体包裹 附属
 */
export {itemTagPath};
const packages = 'create:packages';
export const defaultPackageId = (id:string) => /^create:.*_package(?:_\d+x\d+)?$/.test(id);

/** Item tags that also answer whether an item is a package. */
export class PackageTags extends Tags {
  constructor() { super(itemTagPath); }
  has(id:string) { return this.contains(packages, id) || (!this.replaced(packages) && defaultPackageId(id)); }
}
