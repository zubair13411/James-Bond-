import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const materials=[
 {name:'Black cast iron',color:[.075,.085,.09,1],metal:.82,rough:.34},
 {name:'Aged bronze',color:[.48,.34,.16,1],metal:.78,rough:.3},
 {name:'Lantern glass',color:[.35,.48,.58,.42],metal:.08,rough:.16,alphaMode:'BLEND'},
 {name:'Warm glass diffuser',color:[1,.78,.43,1],metal:.02,rough:.22,emissive:[1,.48,.13]},
 {name:'Weathered oak',color:[.28,.18,.1,1],metal:.02,rough:.78},
 {name:'Polished brass',color:[.72,.52,.22,1],metal:.86,rough:.24}
];
function makeGeometry(){return materials.map(()=>({p:[],n:[],uv:[],i:[]}));}
function face(gs,mi,v,n){const g=gs[mi],base=g.p.length/3,l=Math.hypot(...n)||1,nn=n.map(x=>x/l),a=nn.map(Math.abs),axes=a[1]>=a[0]&&a[1]>=a[2]?[0,2]:a[0]>=a[2]?[2,1]:[0,1],min=axes.map(k=>Math.min(...v.map(x=>x[k]))),max=axes.map(k=>Math.max(...v.map(x=>x[k])));for(const x of v){g.p.push(...x);g.n.push(...nn);g.uv.push((x[axes[0]]-min[0])/Math.max(.0001,max[0]-min[0]),(x[axes[1]]-min[1])/Math.max(.0001,max[1]-min[1]));}for(let i=1;i<v.length-1;i++)g.i.push(base,base+i,base+i+1);}
function box(gs,m,x,y,z,sx,sy,sz){const x0=x-sx/2,x1=x+sx/2,y0=y-sy/2,y1=y+sy/2,z0=z-sz/2,z1=z+sz/2;face(gs,m,[[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]],[0,0,1]);face(gs,m,[[x1,y0,z0],[x0,y0,z0],[x0,y1,z0],[x1,y1,z0]],[0,0,-1]);face(gs,m,[[x1,y0,z1],[x1,y0,z0],[x1,y1,z0],[x1,y1,z1]],[1,0,0]);face(gs,m,[[x0,y0,z0],[x0,y0,z1],[x0,y1,z1],[x0,y1,z0]],[-1,0,0]);face(gs,m,[[x0,y1,z1],[x1,y1,z1],[x1,y1,z0],[x0,y1,z0]],[0,1,0]);face(gs,m,[[x0,y0,z0],[x1,y0,z0],[x1,y0,z1],[x0,y0,z1]],[0,-1,0]);}
function cylinder(gs,m,x,y,z,r,h,segments=16){for(let i=0;i<segments;i++){const a=i/segments*Math.PI*2,b=(i+1)/segments*Math.PI*2,p0=[x+Math.cos(a)*r,y-h/2,z+Math.sin(a)*r],p1=[x+Math.cos(b)*r,y-h/2,z+Math.sin(b)*r],p2=[x+Math.cos(b)*r,y+h/2,z+Math.sin(b)*r],p3=[x+Math.cos(a)*r,y+h/2,z+Math.sin(a)*r],nx=Math.cos(a)+Math.cos(b),nz=Math.sin(a)+Math.sin(b),l=Math.hypot(nx,nz)||1;face(gs,m,[p0,p1,p2,p3],[nx/l,0,nz/l]);}face(gs,m,Array.from({length:segments},(_,i)=>[x+Math.cos(i/segments*Math.PI*2)*r,y+h/2,z+Math.sin(i/segments*Math.PI*2)*r]).reverse(),[0,1,0]);face(gs,m,Array.from({length:segments},(_,i)=>[x+Math.cos(i/segments*Math.PI*2)*r,y-h/2,z+Math.sin(i/segments*Math.PI*2)*r]),[0,-1,0]);}
function writeGlb(out,name,gs,metadata){
 const parts=[],views=[],accessors=[];let offset=0;
 const append=(data,target)=>{const pad=(4-offset%4)%4;if(pad){parts.push(Buffer.alloc(pad));offset+=pad;}const i=views.length;views.push({buffer:0,byteOffset:offset,byteLength:data.length,...(target?{target}:{})});parts.push(data);offset+=data.length;return i;};
 const acc=(data,componentType,type,count,target,bounds=false)=>{const view=append(Buffer.from(data.buffer,data.byteOffset,data.byteLength),target),a={bufferView:view,componentType,type,count};if(bounds){const len=type==='VEC3'?3:type==='VEC2'?2:1,min=Array(len).fill(Infinity),max=Array(len).fill(-Infinity);for(let i=0;i<data.length;i+=len)for(let j=0;j<len;j++){min[j]=Math.min(min[j],data[i+j]);max[j]=Math.max(max[j],data[i+j]);}a.min=min;a.max=max;}const i=accessors.length;accessors.push(a);return i;};
 const meshes=[];for(let i=0;i<gs.length;i++){const g=gs[i],p=new Float32Array(g.p),n=new Float32Array(g.n),uv=new Float32Array(g.uv),ix=new Uint32Array(g.i);if(!ix.length)continue;const pa=acc(p,5126,'VEC3',p.length/3,34962,true),na=acc(n,5126,'VEC3',n.length/3,34962),ua=acc(uv,5126,'VEC2',uv.length/2,34962),ia=acc(ix,5125,'SCALAR',ix.length,34963);meshes.push({name:materials[i].name,primitives:[{attributes:{POSITION:pa,NORMAL:na,TEXCOORD_0:ua},indices:ia,material:i,mode:4}]});}
 const binary=Buffer.concat(parts),gltfMats=materials.map(m=>({name:m.name,pbrMetallicRoughness:{baseColorFactor:m.color,metallicFactor:m.metal,roughnessFactor:m.rough},...(m.emissive?{emissiveFactor:m.emissive}:{}),...(m.alphaMode?{alphaMode:m.alphaMode}:{}),doubleSided:true}));
 const gltf={asset:{version:'2.0',generator:'Project Atlas Original Street Furniture Asset Generator'},scene:0,scenes:[{nodes:[0],name}],nodes:[{name,children:meshes.map((_,i)=>i+1),extras:metadata},...meshes.map((m,i)=>({name:m.name,mesh:i}))],meshes,materials:gltfMats,accessors,bufferViews:views,buffers:[{byteLength:binary.length}]};
 const json=Buffer.from(JSON.stringify(gltf)),jp=(4-json.length%4)%4,bp=(4-binary.length%4)%4,jc=Buffer.concat([json,Buffer.alloc(jp,0x20)]),bc=Buffer.concat([binary,Buffer.alloc(bp)]),total=12+8+jc.length+8+bc.length,head=Buffer.alloc(12);head.writeUInt32LE(0x46546c67,0);head.writeUInt32LE(2,4);head.writeUInt32LE(total,8);const jh=Buffer.alloc(8);jh.writeUInt32LE(jc.length,0);jh.writeUInt32LE(0x4e4f534a,4);const bh=Buffer.alloc(8);bh.writeUInt32LE(bc.length,0);bh.writeUInt32LE(0x004e4942,4);fs.mkdirSync(path.dirname(out),{recursive:true});fs.writeFileSync(out,Buffer.concat([head,jh,jc,bh,bc]));console.log('Generated '+out+' ('+fs.statSync(out).size+' bytes).');
}

// Ornate late-Victorian London street lamp, with four glazed lantern panes.
{
 const g=makeGeometry(),IRON=0,BRONZE=1,GLASS=2,GLOW=3;
 cylinder(g,IRON,0,.12,0,.34,.24);cylinder(g,IRON,0,.42,0,.2,.38);cylinder(g,IRON,0,2.15,0,.075,3.2);cylinder(g,BRONZE,0,.72,0,.15,.12);cylinder(g,BRONZE,0,3.76,0,.15,.12);cylinder(g,BRONZE,0,3.93,0,.1,.22);
 box(g,IRON,0,4.12,0,.92,.1,.92);
 box(g,IRON,0,4.52,0,.72,.78,.72);
 for(const side of [-1,1])for(const depth of [-1,1])box(g,GLASS,side*.31,4.52,depth*.31,.045,.61,.56);
 for(const side of [-1,1]){box(g,BRONZE,side*.38,4.52,0,.065,.7,.78);box(g,BRONZE,0,4.52,side*.38,.78,.7,.065);}
 box(g,GLOW,0,4.48,0,.48,.42,.48);
 box(g,BRONZE,0,4.94,0,.92,.12,.92);
 box(g,IRON,0,5.09,0,.68,.22,.68);
 cylinder(g,BRONZE,0,5.27,0,.12,.22);
 cylinder(g,IRON,0,5.48,0,.07,.24);
 cylinder(g,BRONZE,0,5.67,0,.035,.18);
 box(g,IRON,0,5.8,0,.12,.12,.12);
 writeGlb(path.join(root,'public','models','london-victorian-street-lamp.glb'),'London Victorian Cast-Iron Street Lamp',g,{origin:'original-project-procedural-asset',dimensionsMeters:[.92,5.86,.92],category:'street-furniture'});
}

// London park bench: cast-iron side frames, oak slats, brass fasteners and rails.
{
 const g=makeGeometry(),IRON=0,BRONZE=1,WOOD=4,BRASS=5;
 for(const x of [-.76,.76]){
  box(g,IRON,x,.31,0,.11,.62,.12);box(g,IRON,x,.68,-.21,.11,.66,.12);
  box(g,IRON,x,.89,-.12,.11,.13,.58);box(g,IRON,x,.48,.21,.11,.11,.5);
  box(g,IRON,x,.08,0,.28,.1,.82);
  box(g,BRONZE,x,.95,-.36,.18,.05,.08);
 }
 for(let i=0;i<7;i++){const z=-.31+i*.105;box(g,WOOD,0,.54,z,1.72,.075,.09);}
 for(let i=0;i<6;i++){const y=.68+i*.085;box(g,WOOD,0,y,-.25,1.68,.07,.08);}
 box(g,WOOD,0,.95,-.22,1.76,.07,.12);
 for(const x of [-.62,-.31,0,.31,.62])for(const z of [-.31,.31])cylinder(g,BRASS,x,.6,z,.025,.025,8);
 box(g,IRON,0,.31,0,1.32,.08,.09);
 writeGlb(path.join(root,'public','models','london-park-bench.glb'),'London Cast-Iron and Oak Park Bench',g,{origin:'original-project-procedural-asset',dimensionsMeters:[1.9,1.05,.82],category:'street-furniture'});
}
