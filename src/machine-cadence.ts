// Cadences that follow from stepping the Create source (6.0.8 / 6.0.10) tick by tick, in Java floats.
// Every function here is checked against in-game timings on 1.21.1 in tests/game-cadence.test.ts.
const f=Math.fround;

/**
 * Ticks between stacks leaving a packed horizontal belt into a depot or inventory (BeltInventory.tick):
 * a stack stays put on the tick its neighbour is exactly one block ahead, so the interval is the next
 * whole tick after 480 / RPM. Where 480 / RPM is a whole number the float sum can also land one tick earlier, depending on
 * where the items are put on the belt and its length; the speeds below did so in game (8 long, fed by chutes).
 */
const roundedEarly=new Map([[160,3],[40,12],[24,20],[12,40],[8,60]]);
export const beltInterval=(rpm:number)=>roundedEarly.get(rpm)??Math.floor(480/rpm)+1;
/** 480 / RPM is whole and RPM / 480 is not exact in binary: the interval may be that number or one more. */
export function beltEitherWay(rpm:number){const n=480/rpm;return Number.isInteger(n)&&!Number.isInteger(Math.log2(n));}

/** Average ticks between stacks into a brass tunnel from one full entry (in game 3 / 3.4 / 4 / 4.75 / 5.8 … at 12 speeds, modes 0–5 alike; synchronized adds a floor of 4). */
export const tunnelInterval=(rpm:number)=>Math.max(3,480/rpm+1);

/** Average ticks between deliveries of an arm with goods ready and the target empty (ArmBlockEntity, lazy tick every 10). */
const arms=new Map<number,number>();
export function armInterval(rpm:number){
  const known=arms.get(rpm);if(known)return known;
  const step=f(Math.min(256,rpm)/1024),out:number[]=[];
  let progress=f(1),lazy=0,phase='search-in' as string;
  const search=()=>{if(progress>=.5&&phase==='search-out'){phase='to-out';progress=0;}};
  for(let t=0;t<400000&&out.length<400;t++){
    if(lazy--<=0){lazy=10;search();}
    const before=progress>=1;
    progress=Math.min(1,f(progress+step));
    if(progress<1)continue;
    if(phase==='to-in'){phase='search-out';progress=0;}
    else if(phase==='to-out'){out.push(t);phase='search-in';progress=0;}
    else if(phase==='search-in'){phase='to-in';progress=0;}
    if(!before)search();
  }
  const a=out.slice(20),mean=a.length>1?(a[a.length-1]-a[0])/(a.length-1):4*Math.ceil(1024/rpm);
  arms.set(rpm,mean);return mean;
}

/** Ticks an ejector lid spends winding back (EjectorBlockEntity.getWindUpSpeed: RPM / 256 over the launch distance). */
export function ejectorRetract(distance:number,rpm:number){
  const wind=f(f(Math.min(256,rpm)/256)/f(distance));
  let lid=f(1),ticks=0;
  for(;ticks<100000;){ticks++;if(lid===0)break;lid=Math.max(0,f(lid-wind));}
  return ticks;
}
