import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = path.join(root, 'public', 'models', 'london-luxury-hotel.glb');
const size = 128;
const materials = [
  {name:'Portland limestone',base:[185,177,160],kind:'stone',rough:0.88,metal:0.01},
  {name:'Smoked architectural glass',base:[44,62,78],kind:'glass',rough:0.18,metal:0.42},
  {name:'Aged bronze metalwork',base:[135,105,65],kind:'metal',rough:0.32,metal:0.78},
  {name:'Weathered red brick',base:[128,73,57],kind:'brick',rough:0.9,metal:0.01},
  {name:'Dark roof slate',base:[57,63,70],kind:'slate',rough:0.82,metal:0.14},
];
const geometries = materials.map(() => ({p:[],n:[],uv:[],i:[]}));

function crc32(data){let c=0xffffffff;for(const b of data){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^(0xedb88320&-(c&1));}return(c^0xffffffff)>>>0;}
function pngChunk(type,data){const t=Buffer.from(type);const l=Buffer.alloc(4);l.writeUInt32BE(data.length);const c=Buffer.alloc(4);c.writeUInt32BE(crc32(Buffer.concat([t,data])));return Buffer.concat([l,t,data,c]);}
function png(pixels){const raw=Buffer.alloc((size*4+1)*size);for(let y=0;y<size;y++){const at=y*(size*4+1);raw[at]=0;Buffer.from(pixels.buffer,pixels.byteOffset+y*size*4,size*4).copy(raw,at+1);}const h=Buffer.alloc(13);h.writeUInt32BE(size,0);h.writeUInt32BE(size,4);h[8]=8;h[9]=6;return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),pngChunk('IHDR',h),pngChunk('IDAT',deflateSync(raw,{level:8})),pngChunk('IEND',Buffer.alloc(0))]);}
function noise(x,y,s){let v=Math.imul(x+s*17,374761393)+Math.imul(y+s*31,668265263);v=Math.imul(v^(v>>>13),1274126177);return((v^(v>>>16))>>>0)/4294967295;}
function textureSet(mat,seed){
 const color=new Uint8Array(size*size*4),mr=new Uint8Array(size*size*4),height=new Float32Array(size*size);
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const p=(y*size+x)*4;let shade=(noise(x,y,seed)-.5)*12,h=.5;
  if(mat.kind==='stone'||mat.kind==='brick'){const bw=mat.kind==='brick'?32:64,bh=mat.kind==='brick'?16:32,row=Math.floor(y/bh),off=row%2?bw/2:0;const mortar=((x+off)%bw)<2||(y%bh)<2;shade=mortar?-32+(noise(x,y,seed+7)-.5)*8:(noise(Math.floor((x+off)/bw),row,seed+11)-.5)*22+(noise(x,y,seed+13)-.5)*8;h=mortar?.26:.6+noise(x,y,seed+17)*.14;}
  if(mat.kind==='slate'){const seam=y%24<2||((x+Math.floor(y/24)%2*20)%60)<2;shade+=seam?-24:(noise(x,y,seed+19)-.5)*8;h=seam?.25:.6;}
  if(mat.kind==='glass'){shade+=Math.max(0,1-Math.abs(x/size-(.2+.4*y/size)))*28-12;h=.5;}
  if(mat.kind==='metal'){shade+=Math.sin((x+y)*.08)*3;h=.5;}
  for(let c=0;c<3;c++)color[p+c]=Math.max(0,Math.min(255,Math.round(mat.base[c]+shade*(c===0?1:c===1?.97:.92))));
  color[p+3]=255;mr[p]=255;mr[p+1]=Math.round(mat.rough*255);mr[p+2]=Math.round(mat.metal*255);mr[p+3]=255;height[y*size+x]=h;
 }
 const normal=new Uint8Array(size*size*4);
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){const l=height[y*size+(x+size-1)%size],r=height[y*size+(x+1)%size],u=height[((y+size-1)%size)*size+x],d=height[((y+1)%size)*size+x],nx=-(r-l)*3,ny=-(d-u)*3,inv=1/Math.hypot(nx,ny,1),p=(y*size+x)*4;normal[p]=Math.round((nx*inv*.5+.5)*255);normal[p+1]=Math.round((ny*inv*.5+.5)*255);normal[p+2]=Math.round((inv*.5+.5)*255);normal[p+3]=255;}
 return {color:png(color),normal:png(normal),mr:png(mr)};
}
function face(m,verts,n,uvScale=1){const g=geometries[m],base=g.p.length/3,nn=Math.hypot(...n)||1,normal=n.map(v=>v/nn),a=normal.map(Math.abs),axes=a[1]>=a[0]&&a[1]>=a[2]?[0,2]:a[0]>=a[2]?[2,1]:[0,1],mins=axes.map(k=>Math.min(...verts.map(v=>v[k]))),maxs=axes.map(k=>Math.max(...verts.map(v=>v[k])));for(const v of verts){g.p.push(...v);g.n.push(...normal);g.uv.push(((v[axes[0]]-mins[0])/Math.max(.0001,maxs[0]-mins[0]))*uvScale,((v[axes[1]]-mins[1])/Math.max(.0001,maxs[1]-mins[1]))*uvScale);}for(let i=1;i<verts.length-1;i++)g.i.push(base,base+i,base+i+1);}
function box(m,cx,cy,cz,sx,sy,sz,uv=.3){const x0=cx-sx/2,x1=cx+sx/2,y0=cy-sy/2,y1=cy+sy/2,z0=cz-sz/2,z1=cz+sz/2;face(m,[[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]],[0,0,1],Math.max(.3,sx*uv));face(m,[[x1,y0,z0],[x0,y0,z0],[x0,y1,z0],[x1,y1,z0]],[0,0,-1],Math.max(.3,sx*uv));face(m,[[x1,y0,z1],[x1,y0,z0],[x1,y1,z0],[x1,y1,z1]],[1,0,0],Math.max(.3,sz*uv));face(m,[[x0,y0,z0],[x0,y0,z1],[x0,y1,z1],[x0,y1,z0]],[-1,0,0],Math.max(.3,sz*uv));face(m,[[x0,y1,z1],[x1,y1,z1],[x1,y1,z0],[x0,y1,z0]],[0,1,0],Math.max(.3,sx*uv));face(m,[[x0,y0,z0],[x1,y0,z0],[x1,y0,z1],[x0,y0,z1]],[0,-1,0],Math.max(.3,sx*uv));}
function cylinder(m,x,y,z,r,h,segs=16){const y0=y-h/2,y1=y+h/2;for(let i=0;i<segs;i++){const a=i/segs*Math.PI*2,b=(i+1)/segs*Math.PI*2,p0=[x+Math.cos(a)*r,y0,z+Math.sin(a)*r],p1=[x+Math.cos(b)*r,y0,z+Math.sin(b)*r],p2=[x+Math.cos(b)*r,y1,z+Math.sin(b)*r],p3=[x+Math.cos(a)*r,y1,z+Math.sin(a)*r],nx=Math.cos(a)+Math.cos(b),nz=Math.sin(a)+Math.sin(b),l=Math.hypot(nx,nz)||1;face(m,[p0,p1,p2,p3],[nx/l,0,nz/l],Math.max(.2,h*.25));}face(m,Array.from({length:segs},(_,i)=>[x+Math.cos(i/segs*Math.PI*2)*r,y1,z+Math.sin(i/segs*Math.PI*2)*r]).reverse(),[0,1,0],1);face(m,Array.from({length:segs},(_,i)=>[x+Math.cos(i/segs*Math.PI*2)*r,y0,z+Math.sin(i/segs*Math.PI*2)*r]),[0,-1,0],1);}

const STONE=0,GLASS=1,BRONZE=2,BRICK=3,SLATE=4;
box(STONE,0,.5,0,22.6,1,16.4,.2);
box(STONE,0,9.1,0,20.8,16.2,14.6,.24);
box(STONE,0,17.7,0,19.4,1,13.5,.25);
box(BRICK,0,19.8,0,18.6,3.2,12.8,.25);
box(SLATE,0,21.8,0,22,1,16,.3);
for(const y of [1.2,4.8,8.3,11.9,15.4,18.5,21.5]){box(STONE,0,y,7.35,21.2,.18,.3,.5);box(STONE,0,y,-7.35,21.2,.18,.3,.5);box(STONE,-10.55,y,0,.28,.18,14.4,.5);box(STONE,10.55,y,0,.28,.18,14.4,.5);}
const bays=[-8.2,-5.45,-2.72,2.72,5.45,8.2],floors=[3,6.55,10.1,13.65,17.2];
for(const x of bays){box(STONE,x-1.2,9.3,7.4,.18,16,.24,.6);box(STONE,x+1.2,9.3,7.4,.18,16,.24,.6);for(const y of floors){const w=y>16?1.42:1.55,h=y>16?1.8:2.1;for(const z of [7.43,-7.43]){box(GLASS,x,y,z,w,h,.1,.8);box(BRONZE,x-w/2-.055,y,z,.11,h+.2,.14,1);box(BRONZE,x+w/2+.055,y,z,.11,h+.2,.14,1);box(STONE,x,y-h/2-.2,z,w+.4,.2,.36,.8);box(STONE,x,y+h/2+.16,z,w+.36,.2,.34,.8);box(BRONZE,x,y,z,.045,h,.05,1);}}}
for(const side of [-1,1])for(const z of [-4.8,-1.6,1.6,4.8])for(const y of floors){box(GLASS,side*10.48,y,z,.1,1.95,1.38,.8);box(BRONZE,side*10.56,y,z-.74,.12,2.12,.1,1);box(BRONZE,side*10.56,y,z+.74,.12,2.12,.1,1);box(STONE,side*10.5,y-1.15,z,.34,.22,1.62,.8);box(STONE,side*10.5,y+1.12,z,.34,.2,1.62,.8);}
box(STONE,0,2.55,7.5,4.25,5.1,.42,.6);box(BRONZE,-.72,2.05,7.75,1.3,3.95,.18,.8);box(BRONZE,.72,2.05,7.75,1.3,3.95,.18,.8);box(GLASS,0,4.5,7.8,2.9,.7,.12,.8);box(BRONZE,0,2.1,7.86,.05,3.8,.07,1);
for(const x of [-2.65,2.65]){cylinder(STONE,x,2.15,8.05,.34,4.2,20);box(STONE,x,4.28,8.05,.9,.32,.9,.5);box(STONE,x,.35,8.05,.92,.35,.92,.5);}
box(STONE,0,4.45,8,6.3,.48,1,.6);
for(const x of [-8.2,-5.45,-2.72,2.72,5.45,8.2]){box(STONE,x,8,8.05,1.98,.15,.72,.5);box(BRONZE,x,8.72,8.1,1.95,.1,.08,1);for(let i=0;i<7;i++)cylinder(BRONZE,x-.82+i*.273,8.37,8.1,.028,.68,8);}
for(const x of [-7.1,-2.4,2.4,7.1]){box(SLATE,x,23.4,0,2.4,2.15,2.6,.45);box(BRICK,x,24.65,0,.75,.95,.8,.5);box(STONE,x,25.18,0,1,.12,1.05,.6);}
for(const x of [-8.1,-3.1,3.1,8.1])for(const z of [-5.2,5.2]){box(BRICK,x,23.65,z,.82,3,.82,.5);box(STONE,x,25.2,z,1,.2,1,.6);}
for(const x of [-10.1,-7.6,-5.1,-2.6,0,2.6,5.1,7.6,10.1]){box(STONE,x,22.65,7.9,.28,.75,.34,.6);box(STONE,x,22.65,-7.9,.28,.75,.34,.6);}
for(const x of [-4,4]){box(BRONZE,x,3.15,7.88,.28,.85,.16,1);box(GLASS,x,3.15,7.99,.18,.44,.04,.8);cylinder(BRONZE,x,3.75,7.9,.08,.38,12);}
box(BRONZE,0,.92,8.65,6.8,.12,.16,1);

const binaryParts=[],views=[],accessors=[];let byteOffset=0;
function append(buffer,target){const pad=(4-byteOffset%4)%4;if(pad){binaryParts.push(Buffer.alloc(pad));byteOffset+=pad;}const index=views.length;views.push({buffer:0,byteOffset,byteLength:buffer.length,...(target?{target}:{})});binaryParts.push(buffer);byteOffset+=buffer.length;return index;}
function accessor(data,componentType,type,count,target,bounds=false){const view=append(Buffer.from(data.buffer,data.byteOffset,data.byteLength),target),a={bufferView:view,componentType,type,count};if(bounds){const lanes=type==='VEC3'?3:type==='VEC2'?2:1,min=Array(lanes).fill(Infinity),max=Array(lanes).fill(-Infinity);for(let i=0;i<data.length;i+=lanes)for(let j=0;j<lanes;j++){min[j]=Math.min(min[j],data[i+j]);max[j]=Math.max(max[j],data[i+j]);}a.min=min;a.max=max;}const index=accessors.length;accessors.push(a);return index;}
const images=[],textures=[],gltfMaterials=[];
for(let i=0;i<materials.length;i++){const m=materials[i],set=textureSet(m,40+i*23);const tex=(bytes,name)=>{const view=append(bytes);const image=images.length;images.push({bufferView:view,mimeType:'image/png',name:m.name+' '+name});const index=textures.length;textures.push({sampler:0,source:image,name:m.kind+' '+name});return index;};const color=tex(set.color,'albedo'),normal=tex(set.normal,'normal'),mr=tex(set.mr,'metallic-roughness');gltfMaterials.push({name:m.name,pbrMetallicRoughness:{baseColorTexture:{index:color},metallicFactor:m.metal,roughnessFactor:m.rough,metallicRoughnessTexture:{index:mr}},normalTexture:{index:normal,scale:.75},doubleSided:true});}
const meshes=[];
for(let i=0;i<geometries.length;i++){const g=geometries[i],p=new Float32Array(g.p),n=new Float32Array(g.n),uv=new Float32Array(g.uv),idx=new Uint32Array(g.i);if(!idx.length)continue;const pa=accessor(p,5126,'VEC3',p.length/3,34962,true),na=accessor(n,5126,'VEC3',n.length/3,34962),ua=accessor(uv,5126,'VEC2',uv.length/2,34962),ia=accessor(idx,5125,'SCALAR',idx.length,34963);meshes.push({name:materials[i].name,primitives:[{attributes:{POSITION:pa,NORMAL:na,TEXCOORD_0:ua},indices:ia,material:i,mode:4}]});}
const binary=Buffer.concat(binaryParts),children=meshes.map((_,i)=>i+1);
const gltf={asset:{version:'2.0',generator:'Project Atlas Original Procedural Architecture Asset Generator'},scene:0,scenes:[{nodes:[0],name:'London Mayfair Grand Hotel'}],nodes:[{name:'London Mayfair Grand Hotel',children,extras:{category:'architectural-building',origin:'original-project-procedural-asset',dimensionsMeters:[22.6,25.3,19.8]}},...meshes.map((m,i)=>({name:m.name,mesh:i}))],meshes,materials:gltfMaterials,textures,images,samplers:[{magFilter:9729,minFilter:9987,wrapS:10497,wrapT:10497}],accessors,bufferViews:views,buffers:[{byteLength:binary.length}]};
const json=Buffer.from(JSON.stringify(gltf)),jp=(4-json.length%4)%4,bp=(4-binary.length%4)%4,jchunk=Buffer.concat([json,Buffer.alloc(jp,0x20)]),bchunk=Buffer.concat([binary,Buffer.alloc(bp)]),total=12+8+jchunk.length+8+bchunk.length,header=Buffer.alloc(12);
header.writeUInt32LE(0x46546c67,0);header.writeUInt32LE(2,4);header.writeUInt32LE(total,8);
const jh=Buffer.alloc(8);jh.writeUInt32LE(jchunk.length,0);jh.writeUInt32LE(0x4e4f534a,4);
const bh=Buffer.alloc(8);bh.writeUInt32LE(bchunk.length,0);bh.writeUInt32LE(0x004e4942,4);
fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,Buffer.concat([header,jh,jchunk,bh,bchunk]));
console.log('Generated '+output+' ('+fs.statSync(output).size+' bytes, '+meshes.length+' material meshes).');
