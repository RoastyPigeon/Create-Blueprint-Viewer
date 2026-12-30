// Steady throughput of a straight chute line, stepped tick by tick from ChuteBlockEntity.tick
// (Create 6.0.8 source). Measured in game on 1.21.1 / Create 6.0.10 at 256 RPM with lines of three:
// gravity 8 ticks per stack, blown down 4, lifted 8; a single gravity chute 7.
const f=Math.fround;

/** ChuteBlockEntity.getItemMotion, in blocks per tick: positive is up. `air` is push + pull in RPM. */
export function chuteItemMotion(air:number){
  const motion=f(air*f(1/64));
  return f((Math.max(-20,Math.min(20,motion))+(motion<=0?-4:0))/20);
}

const cache=new Map<string,number>();
/**
 * Stacks per second through a line of `length` chutes with an endless supply and a free output.
 * An empty chute takes a stack instead of moving it; a stack waits in the middle until the next chute is empty.
 */
export function chuteLineRate(air:number,length:number){
  const n=Math.max(1,Math.min(16,length)),key=air+'/'+n,known=cache.get(key);
  if(known!==undefined)return known;
  const motion=chuteItemMotion(air),down=motion<0,entry=down?1:0,warmup=400,window=4000;
  // Index 0 is the entry, the last index hands the stack out. Lower chutes tick first.
  const pos:(number|undefined)[]=new Array(n).fill(undefined),order=[...Array(n).keys()];
  if(down)order.reverse();
  let delivered=0;
  for(let t=0;t<warmup+window;t++)for(const i of order){
    const p=pos[i];
    if(p===undefined){if(i===0)pos[0]=entry;continue;}
    let next=f(p+motion);
    if(down?next<.5:next>.5){
      if(i<n-1&&pos[i+1]!==undefined)next=.5;
      else if(down?next<0:next>1){
        pos[i]=undefined;
        if(i<n-1)pos[i+1]=entry;else if(t>=warmup)delivered++;
        continue;
      }
    }
    pos[i]=next;
  }
  const rate=delivered/(window/20);
  cache.set(key,rate);return rate;
}
