import {multiblockRule} from './multiblock-rules.ts';
import {isBeltFunnel,isFunnel} from './block-families.ts';
import { Matrix4, Quaternion, Vector3 } from 'three';
import type { State } from './blueprint.ts';
import type { ModelUse } from './resources.ts';
import {flapStrips,nativeTunnel} from './flap-models.ts';
import {shaftParts,shaftRules} from './shaft-parts.ts';

// Static assembly only. Source/version references and pose limitations: docs/COMPONENTS.md.
type Axis = 'x' | 'y' | 'z';
const directions: Record<string, [number, number, number]> = {
  east: [1, 0, 0], west: [-1, 0, 0], up: [0, 1, 0], down: [0, -1, 0], south: [0, 0, 1], north: [0, 0, -1],
};
const axes: Record<Axis, [number, number, number]> = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
const translate = (x: number, y: number, z: number) => new Matrix4().makeTranslation(x, y, z);
const rotateX = (degrees: number) => new Matrix4().makeRotationX(degrees * Math.PI / 180);
const rotateZ = (degrees: number) => new Matrix4().makeRotationZ(degrees * Math.PI / 180);
const center = (rotation: Matrix4) => translate(.5, .5, .5).multiply(rotation).multiply(translate(-.5, -.5, -.5));
const align = (from: [number, number, number], to: [number, number, number]) => center(new Matrix4().makeRotationFromQuaternion(new Quaternion().setFromUnitVectors(new Vector3(...from), new Vector3(...to))));
const axisOf = (facing: string): Axis => facing === 'east' || facing === 'west' ? 'x' : facing === 'up' || facing === 'down' ? 'y' : 'z';
const part = (name: string, transform?: Matrix4): ModelUse => ({ model: `create:block/${name}`, transform: transform?.toArray(), component: true });
export function componentModels(state: State): ModelUse[] {
  return [...shaftParts(state),...otherComponents(state)];
}
function otherComponents(state: State): ModelUse[] {
  const p = state.properties, id = state.name, axis = (p.axis ?? 'y') as Axis, facing = p.facing ?? 'south';
  if (!axes[axis]) throw new Error(`不支持的传动轴方向：${axis}`);
  if(id==='create:mechanical_harvester'){
    const yaw={south:0,west:-90,north:180,east:90}[facing];
    return yaw===undefined?[]:[part('mechanical_harvester/blade',center(new Matrix4().makeRotationY(yaw*Math.PI/180)))];
  }
  if(id==='create:packager' && p.facing && directions[facing]){
    // PackagerRenderer uses FACING.opposite and a 0.49999 offset for the lid.
    const [x,y,z]=directions[facing].map(v=>-v);
    const yaw=y?0:Math.atan2(x,z),pitch=y?-y*Math.PI/2:0;
    const hatch=translate(x*.49999,y*.49999,z*.49999).multiply(center(new Matrix4().makeRotationY(yaw).multiply(new Matrix4().makeRotationX(pitch))));
    const trayYaw=y?0:Math.atan2(-x,z);
    return [part('packager/hatch_closed',hatch),part('packager/tray',center(new Matrix4().makeRotationY(trayYaw)))];
  }
  if(id==='create:portable_storage_interface'||id==='create:portable_fluid_interface'){
    // PortableStorageInterfaceRenderer: retracted progress=0, unconnected middle.
    const yaw=({south:0,west:-90,north:180,east:90,up:0,down:0}[facing]??0);
    const orientation=center(new Matrix4().makeRotationY(yaw*Math.PI/180).multiply(rotateX(facing==='up'?0:facing==='down'?180:90)));
    const model=id.slice('create:'.length);
    return [part(model+'/block_middle',orientation.clone().multiply(translate(0,.375,0))),part(model+'/block_top',orientation)];
  }
  if (id === 'create:weighted_ejector') {
    // EjectorRenderer.applyLidAngle at rest: the north-facing lid shares the base rotation.
    const yaw = {north:0, east:90, south:180, west:270}[facing];
    return yaw === undefined ? [] : [{model:'create:block/weighted_ejector/top', y:yaw, component:true}];
  }
  if(id==='create:gantry_carriage'){
    // GantryCarriageRenderer/GantryCarriageVisual: GANTRY_COGS is a separate
    // wheels model, behind the mounting face. Static pose uses angle zero.
    const yaw=({south:0,west:-90,north:180,east:90,up:0,down:0}[facing]??0);
    const orientation=center(new Matrix4().makeRotationY(yaw*Math.PI/180)
      .multiply(rotateX(facing==='up'?0:facing==='down'?180:90))
      .multiply(new Matrix4().makeRotationY(((p.axis_along_first==='true')!==(axisOf(facing)==='x')?0:90)*Math.PI/180)));
    return [part('gantry_carriage/wheels',orientation)];
  }
  if (id === 'create:belt') {
    const slope = p.slope, diagonal = slope === 'upward' || slope === 'downward', sideways = slope === 'sideways';
    let end = p.part === 'start' ? 'start' : p.part === 'end' ? 'end' : 'middle';
    if (slope === 'downward' || slope === 'vertical' && ['south', 'east'].includes(facing)) end = end === 'start' ? 'end' : end === 'end' ? 'start' : end;
    // AngleHelper.horizontalAngle, followed by the exact BeltRenderer local rotations.
    const angle = ({south:0, west:-90, north:180, east:-270}[facing] ?? 0) + (slope === 'upward' ? 180 : 0) + (sideways ? 270 : 0);
    const orientation = center(new Matrix4().makeRotationY(angle * Math.PI / 180).multiply(rotateZ(sideways ? 90 : 0)).multiply(rotateX(!diagonal && slope !== 'horizontal' ? 90 : 0)));
    const out = [part(`belt/${diagonal ? 'diagonal_' : ''}${end}`, orientation)];
    if (!diagonal) out.push(part(`belt/${end}_bottom`, orientation));
    if (p.part !== 'middle') out.push(part('belt_pulley', center(new Matrix4().makeRotationY(!sideways && axisOf(facing) === 'z' ? Math.PI / 2 : 0).multiply(rotateX(sideways ? 180 : 90)))));
    return out;
  }
  if (id === 'create:blaze_burner' && p.blaze && p.blaze !== 'none') {
    const out=[part(`blaze_burner/blaze/${p.blaze === 'smouldering' ? 'inert' : p.blaze === 'seething' ? 'super' : 'idle'}`)];
    if(p.blaze!=='smouldering'){
      const prefix=p.blaze==='seething'?'superheated_':'';
      out.push(part(`blaze_burner/${prefix}rods_small`,translate(0,1/8,0)),part(`blaze_burner/${prefix}rods_large`,translate(0,-3/16,0)));
    }
    return out;
  }
  if (id === 'create:spout') return ['top','middle','bottom'].map(name=>part(`spout/${name}`));
  if (isFunnel(id)) {
    const belt=isBeltFunnel(id),z=belt?(p.shape==='extended'?-8/16:['pulling','pushing'].includes(p.shape)?2/16:0):1/16;
    return flapStrips(`create:block/${belt?'belt_funnel':'funnel'}/flap`,facing,z);
  }
  if(['create:mechanical_bearing','create:windmill_bearing','create:clockwork_bearing'].includes(id))return [part(id==='create:windmill_bearing'?'bearing/top_wooden':'bearing/top',align(directions.up,directions[facing]))];
  if(id==='create:mechanical_drill')return [part('mechanical_drill/head',align(directions.south,directions[facing]))];
  if(id==='create:millstone')return [part('millstone/inner')];
  if(id==='create_connected:kinetic_bridge'||id==='create_connected:kinetic_bridge_destination'){
    const dest=id.endsWith('_destination'),dir=dest?directions[facing]:directions[facing].map(v=>-v) as [number,number,number];
    return [{model:'create_connected:block/kinetic_bridge/'+(dest?'destination_coupler':'source_coupler'),component:true,transform:Array.from(align(directions.south,dir).elements)}];
  }
  if(id==='create:encased_fan')return [part('encased_fan/propeller',align(directions.south,directions[Object.keys(directions).find(d=>directions[d].every((v,i)=>v===-directions[facing][i]))!]))];
  if (id === 'create:mechanical_pump') return [part('mechanical_pump/cog', align(directions.south,directions[facing]))];
  if (/^create:(andesite|brass)_encased_(large_)?cogwheel$/.test(id) || id === 'create_connected:encased_chain_cogwheel') {
    const out = [part(id.includes('large_') ? 'large_cogwheel_shaftless' : 'cogwheel_shaftless', align(axes.y, axes[axis]))];
    return out;
  }
  if (id === 'create:mechanical_press') return [part('mechanical_press/head', align(directions.south, directions[facing]))];
  if (id === 'create:mechanical_crafter') return [part('cogwheel_shaftless', align(axes.y, axes[axisOf(facing)]))];
  if (id === 'create:mechanical_mixer') return [part('cogwheel_shaftless'), part('mechanical_mixer/pole', translate(0, -7 / 16, 0)), part('mechanical_mixer/head', translate(0, -7 / 16, 0))];
  if (id === 'create:deployer') {
    const orientation = align(directions.south, directions[facing]);
    const poleOrientation = orientation.clone().multiply(center(rotateZ((p.axis_along_first === 'true') !== (axisOf(facing) === 'z') ? 90 : 0)));
    return [part('deployer/pole', poleOrientation), part('deployer/hand_pointing', orientation)];
  }
  if (id === 'create:mechanical_saw') {
    const vertical = axisOf(facing) === 'y';
    const bladeOrientation = align(directions.south, directions[facing]);
    if (vertical && p.axis_along_first === 'true') bladeOrientation.multiply(center(rotateZ(90)));
    return [part(`mechanical_saw/blade_${vertical ? 'vertical' : 'horizontal'}_inactive`, bladeOrientation)];
  }
  if (id === 'create:mechanical_arm') {
    // ArmAngleTarget.NO_TARGET: base=0, lower=135, upper=45, head=0.
    // Same parent-child matrix order as ArmRenderer, including ceiling inversion.
    const out = [part('mechanical_arm/cog')];
    const pose = translate(.5, .5, .5);
    if (p.ceiling === 'true') pose.multiply(rotateX(180));
    pose.multiply(translate(0, 4 / 16, 0));
    out.push(part('mechanical_arm/base', pose));
    pose.multiply(translate(0, 2 / 16, 0)).multiply(rotateX(135));
    out.push(part('mechanical_arm/lower_body', pose));
    pose.multiply(translate(0, 0, -14 / 16)).multiply(rotateX(-135));
    out.push(part('mechanical_arm/upper_body', pose));
    pose.multiply(translate(0, 0, -15 / 16)).multiply(rotateX(-45));
    out.push(part('mechanical_arm/claw_base', pose));
    out.push(part('mechanical_arm/lower_claw_grip', pose.clone().multiply(translate(0, -1 / 16, -6 / 16))));
    out.push(part('mechanical_arm/upper_claw_grip', pose.clone().multiply(translate(0, 1 / 16, -6 / 16))));
    return out;
  }
  return [];
}

export function componentNotes(state: State): string[] {
  if(state.name.startsWith('bits_n_bobs:')&&/cogwheel(_chain)?$/.test(state.name))return ['显示资源中的齿轮本体；此附属使用独立链条渲染，尚未适配，不能据此判断原结构是否有链条。'];
  const assemblyNote=multiblockRule(state)?.assemblyNote;
  if(assemblyNote)return [assemblyNote];
  if (!state.name.startsWith('create:') && !state.name.startsWith('create_connected:')) return [];
  if(/^create:(andesite|brass|copper|shadow_steel|refined_radiance)_casing$/.test(state.name)||['create:fluid_pipe','create:glass_fluid_pipe','create:encased_fluid_pipe','create:framed_glass','create:horizontal_framed_glass','create:vertical_framed_glass'].includes(state.name))return [];
  if (['create:copycat_panel','create:copycat_step','create:crushing_wheel_controller','create:display_link','create:crushing_wheel'].includes(state.name)) return [];
  if(state.name==='create_connected:item_silo')return ['按保存的组合关系显示连接外观；不重新计算组装。'];
  if(['create:portable_storage_interface','create:portable_fluid_interface'].includes(state.name))return ['已补接口套筒和前端接头，使用收回的静止姿态；不还原对接伸缩进度，不推断正在传输。'];
  if(state.name==='create:weighted_ejector')return ['弹板按水平待发姿态显示，横向传动轴随弹射方向转动朝向。'];
  if(state.name==='create:clipboard')return ['点击方块可阅读保存的分页内容；翻页不会修改蓝图。'];
  if (['create:pulse_repeater','create:pulse_extender','create:pulse_timer'].includes(state.name)) return ['小框显示保存的时间设置；不是正在运行的倒计时。'];
  if(nativeTunnel(state))return [];
  if (!componentModels(state).length) return ['目前显示资源中的静态模型；此方块若有独立活动部件，尚未专门适配。'];
  const notes = ['已补充活动部件的静止外观；不播放动画，不代表机器能运行。'];
  if(state.name==='create:belt') notes.push('传送带按保存的坡度、首尾、包壳材质和护盖状态显示；已支持保存染色；运输物品仍未显示。');
  if(state.name==='create:blaze_burner') notes.push('烈焰人使用固定静止姿态；不还原头部转向、帽子、护目镜及燃烧动画。');
  if (state.name === 'create:mechanical_arm') notes.push('动力臂使用源码中的默认停放姿态；显示保存的手持物品和护目镜，不还原目标角度。');
  if (state.name === 'create:mechanical_press' || state.name === 'create:mechanical_mixer' || state.name === 'create:deployer') notes.push('工作头使用收回姿态，不还原保存时的动作进度；机械手可显示保存物品。');
  if (state.name === 'create:mechanical_crafter') notes.push('已补齿轮，并按保存的方向和相邻合成器显示输出箭头或连接带；盖板和槽内保存物品已补充静止显示。');
  if(state.name==='create:rotation_speed_controller')notes.push('上方有横轴普通大齿轮时显示连接支架；不验证动力是否可用。');
  if(shaftRules.has(state.name))notes.push('传动轴按此方块的实际轴向规则显示；外壳朝向不一定等于传动轴方向。');
  if(['create:speedometer','create:stressometer'].includes(state.name))notes.push('已补传动轴、表头及保存读数指针。');
  if(['create:rope_pulley','create:elevator_pulley','create:hose_pulley'].includes(state.name))notes.push('已补传动轴、卷筒以及保存伸出长度的绳索或软管。');
  if(state.name==='create:chain_conveyor')notes.push('已补中心传动轴、链轮和保存连接的链条；包裹外观尚未显示。');
  notes.push('未列入支持范围的连接纹理和机器内部内容仍未完整适配。');
  return notes;
}
