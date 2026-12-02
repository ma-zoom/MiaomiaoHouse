const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
export const PET_PROFILE_POSITION_KEY="ma-pet-profile-button-position";
export function petProfileMode(width,height){return height<500&&width>height?"landscape":width<=700?"compact":"wide";}
export function clampPetProfile(point,frame,size){const maxX=Math.max(8,frame.width-size.width-8),maxY=Math.max(8,frame.height-size.height-8);return {x:clamp(Number.isFinite(point?.x)?point.x:maxX,8,maxX),y:clamp(Number.isFinite(point?.y)?point.y:8,8,maxY)};}
export function readPetProfilePosition(raw){try{const p=JSON.parse(raw||"null");if(p?.version!==1||![p.x,p.y,p.width,p.height].every(Number.isFinite)||p.width<=0||p.height<=0||p.x<0||p.y<0||p.x>p.width||p.y>p.height)return null;return {version:1,x:p.x,y:p.y,width:p.width,height:p.height};}catch{return null;}}
export function restorePetProfile(saved,frame,size,mode="wide"){return clampPetProfile(saved?{x:saved.x*frame.width/saved.width,y:saved.y*frame.height/saved.height}:{x:frame.width-size.width-12,y:mode==="compact"?frame.height-size.height-10:12},frame,size);}
export function serializePetProfile(point,frame){return JSON.stringify({version:1,x:point.x,y:point.y,width:frame.width,height:frame.height});}

// The popover follows the launcher. Its size never participates in yard layout.
export function petProfilePopover(point,frame,launcher,size){
 const gap=8,margin=8,width=Math.max(1,Math.min(328,frame.width-16)),x=point?.x??8,y=point?.y??12;
 const left=x-margin-gap,right=frame.width-margin-x-launcher.width-gap,above=y-margin-gap,below=frame.height-margin-y-launcher.height-gap;
 let side,maxHeight,px,py;
 if(left>=width||right>=width){side=left>=width?"left":"right";maxHeight=Math.max(44,Math.min(520,frame.height-16));px=side==="left"?x-width-gap:x+launcher.width+gap;py=y;}
 else{side=below>=above?"below":"above";maxHeight=Math.max(44,Math.min(520,Math.max(below,above)));px=x+launcher.width-width;py=side==="below"?y+launcher.height+gap:y-Math.min(size.height,maxHeight)-gap;}
 const height=Math.min(size.height,maxHeight);return {x:clamp(px,margin,Math.max(margin,frame.width-width-margin)),y:clamp(py,margin,Math.max(margin,frame.height-height-margin)),width,maxHeight,side};
}
