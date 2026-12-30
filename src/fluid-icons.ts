import {parsePotionFluid,potionColor} from './potion-mixing.ts';
/**
 * [块] 流体图标用的材质
 * 负责: 从流体编号找到它的静止材质（像 JEI 那样画成一格流体）和染色
 * 接入: item-icons.ts 遇到 "fluid:" 开头的键时调用 `fluidTexture`
 * 别用于: 世界里流体方块的渲染（fluids.ts）
 * 依据: 流体方块的模型 particle 材质（原版 water/lava、机械动力 honey/chocolate 都这样写）；找不到时按常见路径 textures/fluid|block/<名字>_still.png；
 *   原版水的材质是灰的，游戏按生物群系染色，这里用默认水色 #3F76E4；机械动力的药水流体按药水效果的颜色染色
 * 关键词: 流体 图标 材质 still 染色 药水 水
 */
interface Files {files:{has(path:string):boolean}; json(path:string):any; potionColors?:ReadonlyMap<string,number>}
const WATER_TINT = 0x3F76E4;

const texturePath = (ref:string) => { const [ns, path] = ref.includes(':') ? ref.split(':') : ['minecraft', ref]; return `assets/${ns}/textures/${path}.png`; };

/** Particle texture of a block's first model, following parents a few levels. */
function blockParticle(id:string, res:Files):string|undefined {
  const [ns, path] = id.split(':'), state = `assets/${ns}/blockstates/${path}.json`;
  if (!res.files.has(state)) return;
  let model:any;
  try {
    const json = res.json(state), first = json.variants ? Object.values(json.variants)[0] : json.multipart?.[0]?.apply;
    model = Array.isArray(first) ? first[0]?.model : (first as any)?.model;
  } catch { return; }
  for (let depth = 0; typeof model === 'string' && depth < 4; depth++) {
    const [mns, mpath] = model.includes(':') ? model.split(':') : ['minecraft', model], file = `assets/${mns}/models/${mpath}.json`;
    if (!res.files.has(file)) return;
    let json:any; try { json = res.json(file); } catch { return; }
    let ref = json.textures?.particle;
    for (let hop = 0; typeof ref === 'string' && ref.startsWith('#') && hop < 4; hop++) ref = json.textures?.[ref.slice(1)];
    if (typeof ref === 'string' && !ref.startsWith('#') && res.files.has(texturePath(ref))) return texturePath(ref);
    model = json.parent;
  }
}

/** Still texture and tint for a fluid id ("minecraft:water", "create:honey", "create:potion@splash/minecraft:swiftness"). */
export function fluidTexture(id:string, res:Files):{texture:string;color?:number}|undefined {
  const potion = parsePotionFluid(id);
  if (potion) {
    const texture = ['assets/create/textures/fluid/potion_still.png', 'assets/minecraft/textures/block/water_still.png'].find(p => res.files.has(p));
    return texture ? {texture, color: potionColor(potion.potion, res.potionColors)} : undefined;
  }
  const [ns, path] = id.split(':'), still = path.replace(/^flowing_/, '').replace(/_flowing$/, '');
  const texture = blockParticle(ns+':'+still, res) ?? [`fluid/${still}_still`, `block/${still}_still`, `block/fluid/${still}_still`, `fluid/${still}`, `block/${still}`]
    .map(p => `assets/${ns}/textures/${p}.png`).find(p => res.files.has(p));
  if (!texture) return;
  return {texture, color: id === 'minecraft:water' || id === 'minecraft:flowing_water' ? WATER_TINT : undefined};
}
