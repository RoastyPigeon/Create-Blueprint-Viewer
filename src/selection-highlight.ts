import {Color,Group,type Camera,type WebGLRenderer} from 'three';
import type {Block} from './blueprint.ts';
import {OutlineLayer,blockBoxes,mergedOutline,type OutlineBox} from './outline-layer.ts';

// Create 6.0.8 SuperGlueSelectionHandler: HIGHLIGHT=0x68c586.
// Drawn with the shared outline (outline-layer.ts) like the 彩虹调试 borders: fixed-width edges,
// the far side hidden by the selected box itself, a dark rim under the green so it reads on any block.
const GREEN=new Color(0x68c586),RIM=new Color(0x11251b);
export class SelectionHighlight extends Group {
  readonly outline=new OutlineLayer();
  /** The common outline of a group already stands for this box. */
  merged=false;
  private readonly ink:Color;
  private readonly rim:Color;
  constructor(ink=GREEN,rim=RIM){super();this.visible=false;this.ink=ink;this.rim=rim;}
  /** `pos`/`size` in blocks; position and scale stay readable for the info card anchor. */
  select(pos?:number[],size:number[]=[1,1,1]){
    this.visible=!!pos;
    if(!pos){this.outline.clear();return;}
    this.position.set(pos[0],pos[1],pos[2]);this.scale.set(size[0],size[1],size[2]);
    this.selectBoxes([{min:pos,max:pos.map((v,i)=>v+size[i])}]);
  }
  /** Separate cells retain the edge between them, unlike a merged group. */
  selectBoxes(boxes:readonly OutlineBox[]){
    this.visible=boxes.length>0;
    if(!this.visible){this.outline.clear();return;}
    const segments=OutlineLayer.contour([],boxes);
    this.outline.set([{segments,width:.075,color:this.rim},{segments,width:.045,color:this.ink}],boxes);
  }
  /** Parts that belong together: one contour around touching blocks, thinner than the single selection. */
  selectBlocks(blocks:readonly Block[]){
    this.visible=blocks.length>0;
    if(!blocks.length){this.outline.clear();return;}
    const segments=mergedOutline([...blocks]);
    this.outline.set([{segments,width:.06,color:this.rim},{segments,width:.034,color:this.ink}],blockBoxes(blocks));
  }
  render(renderer:WebGLRenderer,camera:Camera){if(this.visible&&!this.merged)this.outline.render(renderer,camera);}
  dispose(){this.outline.dispose();}
}
