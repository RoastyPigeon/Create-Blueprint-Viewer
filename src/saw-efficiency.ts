import type {Block, Blueprint} from './blueprint.ts';

export function fixedSaws(bp:Blueprint, moving:ReadonlySet<Block>){
  return bp.blocks.filter(b=>{
    const state=bp.palette[b.state];
    return state.name==='create:mechanical_saw' && state.properties.facing==='up' && !moving.has(b);
  });
}

export function sawRow(saws:Block[], origin:Block, axis:0|2){
  const positions=new Map(saws.map(b=>[b.pos.join(','),b]));
  const row=[origin];
  for(const direction of [-1,1]){
    const pos=[...origin.pos];
    for(;;){
      pos[axis]+=direction;
      const next=positions.get(pos.join(','));
      if(!next)break;
      row.push(next);
    }
  }
  return row;
}

// SawBlockEntity.tick updates Java floats and applies the recipe strictly below 5.
/** Ticks of one pass split into cutting and handing the result out; undefined when the saw does not run. */
export function sawPhaseTicks(rpm:number, duration:number, batch:number):[number,number]|undefined{
  if(!Number.isFinite(rpm)||rpm===0||Math.abs(rpm)>256) return undefined;
  const step=Math.fround(Math.max(1,Math.abs(rpm)/24));
  function ticks(start:number,done:(remaining:number)=>boolean){
    let count=0,remaining=start;
    do{remaining=Math.fround(remaining-step);count++;}while(!done(remaining));
    return count;
  }
  return [ticks(duration*Math.max(1,Math.floor(batch/5)),r=>r<5),ticks(20,r=>r<=0)];
}
export function sawBatchTicks(rpm:number, duration:number, batch:number){
  const phases=sawPhaseTicks(rpm,duration,batch);
  return phases&&phases[0]+phases[1];
}
