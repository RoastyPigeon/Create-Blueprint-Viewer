import { parseBlueprint } from './blueprint.ts';
self.onmessage=(event:MessageEvent<{buffer:ArrayBuffer;name:string}>)=>{try{self.postMessage({blueprint:parseBlueprint(new Uint8Array(event.data.buffer),event.data.name)})}catch(error){self.postMessage({error:(error as Error).message})}};
