import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import * as THREE from 'three';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const output=path.join(root,'public','models','london-modern-office.glb');
const size=128;
const mats=[
 {name:'Pale Portland stone',base:[190,182,165],kind:'stone',rough:.88,metal:.01},
 {name:'Painted structural steel',base:[48,76,72],kind:'steel',rough:.38,metal:.76},
 {name:'Blue-grey walkway glass',base:[76,111,127],kind:'glass',rough:.16,metal:.3},
 {name:'Worn carriageway asphalt',base:[39,43,46],kind:'asphalt',rough:.76,metal:.04},
 {name:'Aged bronze fittings',base:[155,117,62],kind:'metal',rough:.29,metal:.82}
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
// Modern London office tower with curtain-wall glazing, steel mullions,
// deep service cores, recessed lobby, roof crown and plant-screen parapet.
const STONE=0,STEEL=1,GLASS=2,ROAD=3,BRONZE=4;
box(STONE,0,1.0,0,19.2,2.0,16.8);
box(STEEL,0,2.2,0,18.8,.45,16.3);
box(STONE,0,17.0,0,18.1,29.4,15.8);
box(STEEL,0,32.0,0,19.2,.9,16.8);
box(STONE,0,33.2,0,18.4,1.0,16.0);
// Curtain wall grids, floor bands and recessed dark-blue glazing.
for(let floor=0;floor<9;floor++){
 const y=4.0+floor*3.05;
 box(STEEL,0,y-.1,8.02,18.4,.16,.22);
 box(STEEL,0,y-.1,-8.02,18.4,.16,.22);
 for(let col=0;col<12;col++){
  const x=-8.0+col*(16/11);
  box(GLASS,x,y,8.12,1.22,2.65,.08);
  box(GLASS,x,y,-8.12,1.22,2.65,.08);
  box(STEEL,x-.66,y,8.18,.09,2.85,.14);
  box(STEEL,x+.66,y,8.18,.09,2.85,.14);
  box(STEEL,x-.66,y,-8.18,.09,2.85,.14);
  box(STEEL,x+.66,y,-8.18,.09,2.85,.14);
 }
 for(const side of [-1,1]){
  for(let bay=0;bay<8;bay++){
   const z=-6.8+bay*1.95;
   box(GLASS,side*9.12,y,z,.08,2.65,1.62);
   box(STEEL,side*9.19,y,z-.83,.14,2.85,.08);
   box(STEEL,side*9.19,y,z+.83,.14,2.85,.08);
  }
 }
}
// Continuous vertical fins articulate the glass facade and suppress repetition.
for(let i=0;i<7;i++){
 const x=-8.4+i*2.8;
 box(STEEL,x,17.5,8.32,.22,29.8,.34);
 box(STEEL,x,17.5,-8.32,.22,29.8,.34);
}
for(const side of [-1,1])for(let i=0;i<7;i++){
 const z=-6.8+i*2.25;
 box(STEEL,side*9.3,17.5,z,.34,29.8,.2);
}
// Lobby glazing and bronze entrance surround.
box(GLASS,0,3.15,8.25,11.2,4.6,.1);
box(STEEL,0,5.55,8.32,12,.16,.32);
box(STEEL,0,1.0,8.36,12,.2,.32);
for(const x of [-5.6,-3.8,-2.0,0,2.0,3.8,5.6]){
 box(STEEL,x,3.15,8.38,.11,4.45,.12);
}
box(STONE,0,.35,0,20,.7,18);
box(BRONZE,0,5.75,8.55,5.2,.12,.08);
// Roof terrace parapets, HVAC units and a stepped crown.
box(STONE,0,34.0,0,20,.55,17.5);
box(STEEL,0,35.1,0,18.2,1.2,15.8);
for(const x of [-6,-2,2,6]){
 box(STEEL,x,36.0,0,2.1,1.0,3.8);
 box(STONE,x,36.6,0,2.25,.2,4.0);
}
box(STEEL,0,37.0,0,13.5,.55,11.2);
for(const side of [-1,1])for(let i=0;i<5;i++){
 const z=-5+i*2.5;
 box(BRONZE,side*9.2,34.9,z,.08,1.4,.08);
}
const parts=[],views=[],accessors=[];let offset=0;
function append(data,target){const pad=(4-offset%4)%4;if(pad){parts.push(Buffer.alloc(pad));offset+=pad;}const i=views.length;views.push({buffer:0,byteOffset:offset,byteLength:data.length,...(target?{target}:{})});parts.push(data);offset+=data.length;return i;}
function acc(data,componentType,type,count,target,bounds=false){const view=append(Buffer.from(data.buffer,data.byteOffset,data.byteLength),target),a={bufferView:view,componentType,type,count};if(bounds){const len=type==='VEC3'?3:type==='VEC2'?2:1,min=Array(len).fill(Infinity),max=Array(len).fill(-Infinity);for(let i=0;i<data.length;i+=len)for(let j=0;j<len;j++){min[j]=Math.min(min[j],data[i+j]);max[j]=Math.max(max[j],data[i+j]);}a.min=min;a.max=max;}const i=accessors.length;accessors.push(a);return i;}
const images=[],textures=[],gltfMats=[];for(let i=0;i<mats.length;i++){const t=maps(mats[i],55+i*17),tex=(bytes,label)=>{const view=append(bytes),source=images.length;images.push({bufferView:view,mimeType:'image/png',name:mats[i].name+' '+label});const index=textures.length;textures.push({sampler:0,source,name:mats[i].kind+' '+label});return index;};const color=tex(t.a,'albedo'),normal=tex(t.n,'normal'),mr=tex(t.mr,'metallic-roughness');gltfMats.push({name:mats[i].name,pbrMetallicRoughness:{baseColorTexture:{index:color},metallicFactor:mats[i].metal,roughnessFactor:mats[i].rough,metallicRoughnessTexture:{index:mr}},normalTexture:{index:normal,scale:.7},doubleSided:true});}
const meshes=[];for(let i=0;i<geos.length;i++){const g=geos[i],p=new Float32Array(g.p),n=new Float32Array(g.n),uv=new Float32Array(g.uv),ids=new Uint32Array(g.i);if(!ids.length)continue;const pa=acc(p,5126,'VEC3',p.length/3,34962,true),na=acc(n,5126,'VEC3',n.length/3,34962),ua=acc(uv,5126,'VEC2',uv.length/2,34962),ia=acc(ids,5125,'SCALAR',ids.length,34963);meshes.push({name:mats[i].name,primitives:[{attributes:{POSITION:pa,NORMAL:na,TEXCOORD_0:ua},indices:ia,material:i,mode:4}]});}
const binary=Buffer.concat(parts),gltf={asset:{version:'2.0',generator:'Project Atlas Original Modern London Office PBR Asset Generator'},scene:0,scenes:[{nodes:[0],name:'Modern London Glass Office Building'}],nodes:[{name:'Modern London Glass Office Building',children:meshes.map((_,i)=>i+1),extras:{origin:'original-project-procedural-asset',dimensionsMeters:[20,37.6,18],category:'office-building'}},...meshes.map((m,i)=>({name:m.name,mesh:i}))],meshes,materials:gltfMats,textures,images,samplers:[{magFilter:9729,minFilter:9987,wrapS:10497,wrapT:10497}],accessors,bufferViews:views,buffers:[{byteLength:binary.length}]};
const json=Buffer.from(JSON.stringify(gltf)),jp=(4-json.length%4)%4,bp=(4-binary.length%4)%4,jc=Buffer.concat([json,Buffer.alloc(jp,0x20)]),bc=Buffer.concat([binary,Buffer.alloc(bp)]),total=12+8+jc.length+8+bc.length,head=Buffer.alloc(12);head.writeUInt32LE(0x46546c67,0);head.writeUInt32LE(2,4);head.writeUInt32LE(total,8);const jh=Buffer.alloc(8);jh.writeUInt32LE(jc.length,0);jh.writeUInt32LE(0x4e4f534a,4);const bh=Buffer.alloc(8);bh.writeUInt32LE(bc.length,0);bh.writeUInt32LE(0x004e4942,4);fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,Buffer.concat([head,jh,jc,bh,bc]));console.log('Generated '+output+' ('+fs.statSync(output).size+' bytes).');
