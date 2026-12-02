const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));
export function roomDecorOverlaps(a,b,padding=6){return a.x<b.x+b.width+padding&&a.x+a.width+padding>b.x&&a.y<b.y+b.height+padding&&a.y+a.height+padding>b.y;}
export function petRoomDecorLayout(room,width=600,height=600,slots=[],size=76,paged=false){
 const w=Math.max(180,Number.isFinite(width)?width:600),h=Math.max(140,Number.isFinite(height)?height:600),petSize=Number.isFinite(size)&&size>0?size:76,short=h<=280,wallHeight=short?60:100;
 if(!['bedroom','care'].includes(room))return {width:w,height:h,wallHeight,wall:[],floor:[]};
 const narrow=w<=350,left=short?144:narrow?140:274,right=w-(short?88:narrow?104:156),span=right-left;
 const wall=[];if(span>=32){const count=Math.min(4,Math.max(1,Math.floor((span+12)/(short?58:76)))),boxWidth=Math.min(short?52:80,span/count-8),boxHeight=boxWidth*52/80,kinds=room==='bedroom'?['books','mobile','photos','clock']:['pantry','towels','medical','clock'];for(let i=0;i<count;i++)wall.push({id:'wall-'+i,kind:kinds[i],x:left+(count===1?(span-boxWidth)/2:(span-boxWidth)*i/(count-1)),y:wallHeight-boxHeight-6,width:boxWidth,height:boxHeight});}
 const blocked=slots.filter(s=>Number.isFinite(s.x)&&Number.isFinite(s.y)).map(s=>({x:s.x-2,y:s.y-2,width:petSize+28,height:Math.max(petSize+42,petSize*.62+(room==='bedroom'?86:68))+2}));
 blocked.push({x:w-116,y:h-66,width:116,height:66});if(paged)blocked.push({x:0,y:h-64,width:160,height:64});
 const raw=room==='bedroom'?[{kind:'toybox',width:54,height:26,x:16},{kind:'bookstack',width:40,height:22,x:w*.5-20},{kind:'plant',width:30,height:46,x:w-152}]:[{kind:'supplycart',width:54,height:34,x:16},{kind:'hamper',width:36,height:36,x:w*.5-18},{kind:'plant',width:30,height:46,x:w-152}];
 const floor=[];if(h>=320)for(const [i,item] of raw.entries()){const box={...item,id:'floor-'+i,x:clamp(item.x,8,w-item.width-8),y:h-item.height-8};if(box.y>=wallHeight+12&&blocked.every(b=>!roomDecorOverlaps(box,b))&&floor.every(b=>!roomDecorOverlaps(box,b,10)))floor.push(box);}
 return {width:w,height:h,wallHeight,wall,floor};
}
