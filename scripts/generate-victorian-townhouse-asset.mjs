import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import * as THREE from 'three';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const output=path.join(root,'public','models','london-victorian-townhouse.glb');
const size=128;
const mats=[
 {name:'Weathered London red brick',base:[126,73,57],kind:'stone',rough:.9,metal:.01},
 {name:'Pale Portland stone trim',base:[190,180,161],kind:'stone',rough:.86,metal:.01},
 {name:'Deep sash glass',base:[35,50,62],kind:'glass',rough:.17,metal:.28},
 {name:'Dark Welsh roof slate',base:[52,58,66],kind:'steel',rough:.82,metal:.12},
 {name:'Aged iron and brass details',base:[125,96,57],kind:'metal',rough:.3,metal:.78}
];
const geos=mats.map(()=>({p:[],n:[],uv:[],i:[]}));
function crc32(data){let c=0xffffffff;for(const b of data){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^(0xedb88320&-(c&1));}return(c^0xffffffff)>>>0;}
function chunk(t,d){const tb=Buffer.from(t),l=Buffer.alloc(4),c=Buffer.alloc(4);l.writeUInt32BE(d.length);c.writeUInt32BE(crc32(Buffer.concat([tb,d])));return Buffer.concat([l,tb,d,c]);}
function png(data){const raw=Buffer.alloc((size*4+1)*size);for(let y=0;y<size;y++){const at=y*(size*4+1);raw[at]=0;Buffer.from(data.buffer,data.byteOffset+y*size*4,size*4).copy(raw,at+1);}const h=Buffer.alloc(13);h.writeUInt32BE(size,0);h.writeUInt32BE(size,4);h[8]=8;h[9]=6;return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',h),chunk('IDAT',deflateSync(raw,{level:8})),chunk('IEND',Buffer.alloc(0))]);}
function rand(x,y,s){let v=Math.imul(x+s*19,374761393)+Math.imul(y+s*37,668265263);v=Math.imul(v^(v>>>13),1274126177);return((v^(v>>>16))>>>0)/4294967295;}
function maps(m,seed){const a=new Uint8Array(size*size*4),mr=new Uint8Array(size*size*4),h=new Float32Array(size*size);for(let y=0;y<size;y++)for(let x=0;x<size;x++){const p=(y*size+x)*4;let shade=(rand(x,y,seed)-.5)*9,bump=.5;if(m.kind==='stone'){const mortar=x%44<2||y%28<2;shade=mortar?-32+(rand(x,y,seed+9)-.5)*7:(rand(Math.floor(x/44),Math.floor(y/28),seed+17)-.5)*17+(rand(x,y,seed+21)-.5)*6;bump=mortar?.26:.6+rand(x,y,seed+23)*.12;}if(m.kind==='steel'){shade+=Math.sin(y*.08+Math.sin(x*.04))*3;bump=.5;}if(m.kind==='glass'){shade+=Math.sin(x*.035+y*.02)*5;bump=.5;}if(m.kind==='asphalt'){shade+=(rand(x,y,seed+31)-.5)*7;bump=.49+(rand(x,y,seed+33)-.5)*.025;}if(m.kind==='metal'){shade+=Math.sin((x+y)*.07)*2.5;bump=.5;}for(let k=0;k<3;k++)a[p+k]=Math.max(0,Math.min(255,Math.round(m.base[k]+shade*(k===0?1:k===1?.97:.93))));a[p+3]=255;mr[p]=255;mr[p+1]=Math.round(m.rough*255);mr[p+2]=Math.round(m.metal*255);mr[p+3]=255;h[y*size+x]=bump;}const n=new Uint8Array(size*size*4);for(let y=0;y<size;y++)for(let x=0;x<size;x++){const l=h[y*size+(x+size-1)%size],r=h[y*size+(x+1)%size],u=h[((y+size-1)%size)*size+x],d=h[((y+1)%size)*size+x],nx=-(r-l)*3,ny=-(d-u)*3,inv=1/Math.hypot(nx,ny,1),p=(y*size+x)*4;n[p]=Math.round((nx*inv*.5+.5)*255);n[p+1]=Math.round((ny*inv*.5+.5)*255);n[p+2]=Math.round((inv*.5+.5)*255);n[p+3]=255;}return{a:png(a),n:png(n),mr:png(mr)};}
function face(m,v,n){const g=geos[m],base=g.p.length/3,l=Math.hypot(...n)||1,nn=n.map(x=>x/l),abs=nn.map(Math.abs),axes=abs[1]>=abs[0]&&abs[1]>=abs[2]?[0,2]:abs[0]>=abs[2]?[2,1]:[0,1],min=axes.map(k=>Math.min(...v.map(x=>x[k]))),max=axes.map(k=>Math.max(...v.map(x=>x[k])));for(const x of v){g.p.push(...x);g.n.push(...nn);g.uv.push((x[axes[0]]-min[0])/Math.max(.0001,max[0]-min[0])*2,(x[axes[1]]-min[1])/Math.max(.0001,max[1]-min[1])*2);}for(let i=1;i<v.length-1;i++)g.i.push(base,base+i,base+i+1);}
function box(m,x,y,z,sx,sy,sz){const x0=x-sx/2,x1=x+sx/2,y0=y-sy/2,y1=y+sy/2,z0=z-sz/2,z1=z+sz/2;face(m,[[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]],[0,0,1]);face(m,[[x1,y0,z0],[x0,y0,z0],[x0,y1,z0],[x1,y1,z0]],[0,0,-1]);face(m,[[x1,y0,z1],[x1,y0,z0],[x1,y1,z0],[x1,y1,z1]],[1,0,0]);face(m,[[x0,y0,z0],[x0,y0,z1],[x0,y1,z1],[x0,y1,z0]],[-1,0,0]);face(m,[[x0,y1,z1],[x1,y1,z1],[x1,y1,z0],[x0,y1,z0]],[0,1,0]);face(m,[[x0,y0,z0],[x1,y0,z0],[x1,y0,z1],[x0,y0,z1]],[0,-1,0]);}
function rod(m,a,b,r,segments=8){const start=new THREE.Vector3(...a),end=new THREE.Vector3(...b),axis=end.clone().sub(start),len=axis.length();if(len<.01)return;axis.normalize();const ref=Math.abs(axis.y)<.88?new THREE.Vector3(0,1,0):new THREE.Vector3(1,0,0),u=new THREE.Vector3().crossVectors(axis,ref).normalize(),v=new THREE.Vector3().crossVectors(axis,u).normalize();for(let i=0;i<segments;i++){const t0=i/segments*Math.PI*2,t1=(i+1)/segments*Math.PI*2,p0=start.clone().addScaledVector(u,Math.cos(t0)*r).addScaledVector(v,Math.sin(t0)*r),p1=start.clone().addScaledVector(u,Math.cos(t1)*r).addScaledVector(v,Math.sin(t1)*r),p2=end.clone().addScaledVector(u,Math.cos(t1)*r).addScaledVector(v,Math.sin(t1)*r),p3=end.clone().addScaledVector(u,Math.cos(t0)*r).addScaledVector(v,Math.sin(t0)*r),normal=u.clone().multiplyScalar(Math.cos((t0+t1)/2)).addScaledVector(v,Math.sin((t0+t1)/2)).toArray();face(m,[p0.toArray(),p1.toArray(),p2.toArray(),p3.toArray()],normal);}const capStart=Array.from({length:segments},(_,i)=>{const a=i/segments*Math.PI*2;return start.clone().addScaledVector(u,Math.cos(a)*r).addScaledVector(v,Math.sin(a)*r).toArray();}).reverse();const capEnd=Array.from({length:segments},(_,i)=>{const a=i/segments*Math.PI*2;return end.clone().addScaledVector(u,Math.cos(a)*r).addScaledVector(v,Math.sin(a)*r).toArray();});face(m,capStart,axis.clone().negate().toArray());face(m,capEnd,axis.toArray());}
const STONE=0,STEEL=1,GLASS=2,ROAD=3,BRONZE=4;
//// Compact Victorian London terraced townhouse with layered red-brick
// elevations, bay window, sash glazing, cornices, mansard slate and chimneys.
const BRICK=0,STONE=1,GLASS=2,SLATE=3,METAL=4;
box(BRICK,0,7.4,0,10.8,14.8,8.8);
box(STONE,0,.55,0,11.2,1.0,9.2);
box(STONE,0,14.85,0,11.4,.65,9.3);
box(BRICK,0,15.7,0,10.9,1.1,8.9);
// Main sash windows with reveals, stone lintels, sills and vertical muntins.
for(const floor of [3.3,6.6,9.9,13.0]){
 for(const x of [-3.25,3.25]){
  box(GLASS,x,floor,4.47,1.75,2.0,.08);
  box(STONE,x-.97,floor,4.5,.14,2.35,.25);
  box(STONE,x+.97,floor,4.5,.14,2.35,.25);
  box(STONE,x,floor-1.18,4.55,2.0,.18,.28);
  box(STONE,x,floor+1.18,4.55,2.0,.18,.28);
  box(METAL,x,floor,4.58,.045,1.9,.04);
  box(METAL,x,floor,4.59,1.64,.045,.04);
 }
}
// Central projecting bay with three floors of glazing and decorative trim.
box(BRICK,0,8.15,4.62,2.95,8.6,.62);
for(const floor of [4.2,7.4,10.6]){
 box(GLASS,0,floor,4.98,2.35,2.25,.08);
 box(STONE,-1.28,floor,5.0,.16,2.55,.22);
 box(STONE,1.28,floor,5.0,.16,2.55,.22);
 box(STONE,0,floor-1.32,5.0,2.7,.2,.28);
 box(STONE,0,floor+1.32,5.0,2.7,.2,.28);
 box(METAL,0,floor,5.04,.05,2.1,.04);
}
box(STONE,0,3.0,5.0,3.2,.32,.75);
box(STONE,0,6.05,5.0,3.25,.28,.75);
box(STONE,0,9.2,5.0,3.25,.28,.75);
box(STONE,0,11.95,5.0,3.45,.4,.9);
// Front entrance with recessed timber door, fanlight and stone surround.
box(STONE,0,1.85,4.58,2.4,3.6,.35);
box(BRICK,0,1.65,4.8,1.9,3.0,.16);
box(METAL,0,1.65,4.91,1.48,2.45,.08);
box(METAL,0,1.65,4.97,.06,2.35,.04);
box(STONE,0,3.55,4.75,2.4,.35,.42);
box(GLASS,0,3.9,4.8,1.7,.42,.08);
for(const x of [-1,1]){
 box(STONE,x*1.2,1.8,4.65,.18,3.2,.32);
 box(STONE,x*1.35,.22,4.75,.55,.35,.9);
}
for(let i=0;i<4;i++)box(STONE,0,.18+i*.22,5.1+i*.2,2.7+i*.45,.18,.55);
// String courses and brick pilasters.
for(const y of [5.0,8.25,11.45,14.1]){
 box(STONE,0,y,4.48,10.95,.18,.34);
 box(STONE,0,y,-4.48,10.95,.18,.34);
}
for(const x of [-5.1,5.1]){
 box(STONE,x,7.5,4.48,.35,14.3,.42);
 box(STONE,x,7.5,-4.48,.35,14.3,.42);
}
// Mansard-like roof tiers with dormer glazing and chimneys.
box(SLATE,0,16.65,0,11.7,1.0,9.6);
box(SLATE,0,17.6,0,10.4,1.0,8.8);
for(const x of [-3.1,3.1]){
 box(BRICK,x,18.2,2.1,2.0,1.2,1.4);
 box(GLASS,x,18.25,2.84,1.3,.8,.08);
 box(STONE,x,18.78,2.84,1.65,.18,.22);
 box(SLATE,x,19.0,2.1,2.3,.25,1.7);
}
for(const x of [-4.1,4.1]){
 box(BRICK,x,18.4,-2.5,.9,2.7,.9);
 box(STONE,x,19.8,-2.5,1.1,.25,1.1);
}
box(STONE,0,16.0,0,11.6,.4,9.5);
for(let i=0;i<11;i++){
 const x=-5+i;
 box(STONE,x,15.95,4.7,.28,.8,.32);
}
const parts=[],views=[],accessors=[];let offset=0;
function append(data,target){const pad=(4-offset%4)%4;if(pad){parts.push(Buffer.alloc(pad));offset+=pad;}const i=views.length;views.push({buffer:0,byteOffset:offset,byteLength:data.length,...(target?{target}:{})});parts.push(data);offset+=data.length;return i;}
function acc(data,componentType,type,count,target,bounds=false){const view=append(Buffer.from(data.buffer,data.byteOffset,data.byteLength),target),a={bufferView:view,componentType,type,count};if(bounds){const len=type==='VEC3'?3:type==='VEC2'?2:1,min=Array(len).fill(Infinity),max=Array(len).fill(-Infinity);for(let i=0;i<data.length;i+=len)for(let j=0;j<len;j++){min[j]=Math.min(min[j],data[i+j]);max[j]=Math.max(max[j],data[i+j]);}a.min=min;a.max=max;}const i=accessors.length;accessors.push(a);return i;}
const images=[],textures=[],gltfMats=[];for(let i=0;i<mats.length;i++){const t=maps(mats[i],55+i*17),tex=(bytes,label)=>{const view=append(bytes),source=images.length;images.push({bufferView:view,mimeType:'image/png',name:mats[i].name+' '+label});const index=textures.length;textures.push({sampler:0,source,name:mats[i].kind+' '+label});return index;};const color=tex(t.a,'albedo'),normal=tex(t.n,'normal'),mr=tex(t.mr,'metallic-roughness');gltfMats.push({name:mats[i].name,pbrMetallicRoughness:{baseColorTexture:{index:color},metallicFactor:mats[i].metal,roughnessFactor:mats[i].rough,metallicRoughnessTexture:{index:mr}},normalTexture:{index:normal,scale:.7},doubleSided:true});}
const meshes=[];for(let i=0;i<geos.length;i++){const g=geos[i],p=new Float32Array(g.p),n=new Float32Array(g.n),uv=new Float32Array(g.uv),ids=new Uint32Array(g.i);if(!ids.length)continue;const pa=acc(p,5126,'VEC3',p.length/3,34962,true),na=acc(n,5126,'VEC3',n.length/3,34962),ua=acc(uv,5126,'VEC2',uv.length/2,34962),ia=acc(ids,5125,'SCALAR',ids.length,34963);meshes.push({name:mats[i].name,primitives:[{attributes:{POSITION:pa,NORMAL:na,TEXCOORD_0:ua},indices:ia,material:i,mode:4}]});}
const binary=Buffer.concat(parts),gltf={asset:{version:'2.0',generator:'Project Atlas Original Victorian London Townhouse PBR Asset Generator'},scene:0,scenes:[{nodes:[0],name:'Victorian London Terraced Townhouse'}],nodes:[{name:'Victorian London Terraced Townhouse',children:meshes.map((_,i)=>i+1),extras:{origin:'original-project-procedural-asset',dimensionsMeters:[11.7,20.0,9.6],category:'residential-building'}},...meshes.map((m,i)=>({name:m.name,mesh:i}))],meshes,materials:gltfMats,textures,images,samplers:[{magFilter:9729,minFilter:9987,wrapS:10497,wrapT:10497}],accessors,bufferViews:views,buffers:[{byteLength:binary.length}]};
const json=Buffer.from(JSON.stringify(gltf)),jp=(4-json.length%4)%4,bp=(4-binary.length%4)%4,jc=Buffer.concat([json,Buffer.alloc(jp,0x20)]),bc=Buffer.concat([binary,Buffer.alloc(bp)]),total=12+8+jc.length+8+bc.length,head=Buffer.alloc(12);head.writeUInt32LE(0x46546c67,0);head.writeUInt32LE(2,4);head.writeUInt32LE(total,8);const jh=Buffer.alloc(8);jh.writeUInt32LE(jc.length,0);jh.writeUInt32LE(0x4e4f534a,4);const bh=Buffer.alloc(8);bh.writeUInt32LE(bc.length,0);bh.writeUInt32LE(0x004e4942,4);fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,Buffer.concat([head,jh,jc,bh,bc]));console.log('Generated '+output+' ('+fs.statSync(output).size+' bytes).');
