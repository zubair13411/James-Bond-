import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const output=path.join(root,'public','models','london-modern-office-interior.glb');
const SIZE=128;
const materials=[
 {name:'Smoked walnut veneer',base:[77,51,36],kind:'wood',rough:.42,metal:.04},
 {name:'Graphite acoustic wall finish',base:[48,55,61],kind:'wall',rough:.78,metal:.03},
 {name:'Brushed champagne aluminium',base:[164,143,105],kind:'metal',rough:.27,metal:.82},
 {name:'Smoked privacy glass',base:[27,42,51],kind:'glass',rough:.16,metal:.2},
 {name:'Woven charcoal upholstery',base:[62,66,69],kind:'fabric',rough:.9,metal:0},
 {name:'Display glass and status light',base:[44,112,130],kind:'display',rough:.19,metal:.12,emissive:[.05,.26,.34]},
 {name:'Warm opal architectural lighting',base:[255,218,169],kind:'light',rough:.2,metal:.02,emissive:[.75,.4,.14]},
];
const geo=materials.map(()=>({p:[],n:[],uv:[],i:[]}));
function crc32(d){let c=0xffffffff;for(const b of d){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^(0xedb88320&-(c&1));}return(c^0xffffffff)>>>0;}
function chunk(t,d){const b=Buffer.from(t),l=Buffer.alloc(4),c=Buffer.alloc(4);l.writeUInt32BE(d.length);c.writeUInt32BE(crc32(Buffer.concat([b,d])));return Buffer.concat([l,b,d,c]);}
function png(rgba){const raw=Buffer.alloc((SIZE*4+1)*SIZE);for(let y=0;y<SIZE;y++){const at=y*(SIZE*4+1);raw[at]=0;Buffer.from(rgba.buffer,rgba.byteOffset+y*SIZE*4,SIZE*4).copy(raw,at+1);}const h=Buffer.alloc(13);h.writeUInt32BE(SIZE,0);h.writeUInt32BE(SIZE,4);h[8]=8;h[9]=6;return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',h),chunk('IDAT',deflateSync(raw,{level:8})),chunk('IEND',Buffer.alloc(0))]);}
function hash(x,y,s){let v=Math.imul(x+s*17,374761393)+Math.imul(y+s*29,668265263);v=Math.imul(v^(v>>>13),1274126177);return((v^(v>>>16))>>>0)/4294967295;}
function textureSet(m,seed){const color=new Uint8Array(SIZE*SIZE*4),mr=new Uint8Array(SIZE*SIZE*4),h=new Float32Array(SIZE*SIZE);for(let y=0;y<SIZE;y++)for(let x=0;x<SIZE;x++){const p=(y*SIZE+x)*4;let n=(hash(x,y,seed)-.5)*5;if(m.kind==='wood')n+=Math.sin(y*.11+Math.sin(x*.04)*2)*7;if(m.kind==='fabric')n+=Math.sin(x*.32)*1.4+Math.sin(y*.31)*1.3;if(m.kind==='metal')n+=Math.sin((x+y)*.11)*3;for(let c=0;c<3;c++)color[p+c]=Math.max(0,Math.min(255,Math.round(m.base[c]+n*(c===0?1:c===1?.97:.94))));color[p+3]=255;mr[p]=255;mr[p+1]=Math.round(m.rough*255);mr[p+2]=Math.round(m.metal*255);mr[p+3]=255;h[y*SIZE+x]=.5+n/190;}const normal=new Uint8Array(SIZE*SIZE*4);for(let y=0;y<SIZE;y++)for(let x=0;x<SIZE;x++){const l=h[y*SIZE+(x+SIZE-1)%SIZE],r=h[y*SIZE+(x+1)%SIZE],u=h[((y+SIZE-1)%SIZE)*SIZE+x],d=h[((y+1)%SIZE)*SIZE+x],nx=-(r-l)*3,ny=-(d-u)*3,inv=1/Math.hypot(nx,ny,1),p=(y*SIZE+x)*4;normal[p]=Math.round((nx*inv*.5+.5)*255);normal[p+1]=Math.round((ny*inv*.5+.5)*255);normal[p+2]=Math.round((inv*.5+.5)*255);normal[p+3]=255;}return{color:png(color),normal:png(normal),mr:png(mr)};}
function face(mi,v,n,scale=1){const g=geo[mi],base=g.p.length/3,len=Math.hypot(...n)||1,nn=n.map(x=>x/len),a=nn.map(Math.abs),axes=a[1]>.7?[0,2]:a[0]>.7?[2,1]:[0,1],min=axes.map(k=>Math.min(...v.map(q=>q[k]))),max=axes.map(k=>Math.max(...v.map(q=>q[k])));for(const q of v){g.p.push(...q);g.n.push(...nn);g.uv.push((q[axes[0]]-min[0])/Math.max(.001,max[0]-min[0])*scale,(q[axes[1]]-min[1])/Math.max(.001,max[1]-min[1])*scale);}for(let i=1;i<v.length-1;i++)g.i.push(base,base+i,base+i+1);}
function box(mi,x,y,z,sx,sy,sz){const x0=x-sx/2,x1=x+sx/2,y0=y-sy/2,y1=y+sy/2,z0=z-sz/2,z1=z+sz/2;face(mi,[[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]],[0,0,1]);face(mi,[[x1,y0,z0],[x0,y0,z0],[x0,y1,z0],[x1,y1,z0]],[0,0,-1]);face(mi,[[x1,y0,z1],[x1,y0,z0],[x1,y1,z0],[x1,y1,z1]],[1,0,0]);face(mi,[[x0,y0,z0],[x0,y0,z1],[x0,y1,z1],[x0,y1,z0]],[-1,0,0]);face(mi,[[x0,y1,z1],[x1,y1,z1],[x1,y1,z0],[x0,y1,z0]],[0,1,0]);face(mi,[[x0,y0,z0],[x1,y0,z0],[x1,y0,z1],[x0,y0,z1]],[0,-1,0]);}
function cylinderY(mi,x,y,z,r,h,n=24){for(let i=0;i<n;i++){const a=i/n*Math.PI*2,b=(i+1)/n*Math.PI*2;face(mi,[[x+Math.cos(a)*r,y-h/2,z+Math.sin(a)*r],[x+Math.cos(b)*r,y-h/2,z+Math.sin(b)*r],[x+Math.cos(b)*r,y+h/2,z+Math.sin(b)*r],[x+Math.cos(a)*r,y+h/2,z+Math.sin(a)*r]],[Math.cos(a)+Math.cos(b),0,Math.sin(a)+Math.sin(b)]);}face(mi,Array.from({length:n},(_,i)=>[x+Math.cos(i/n*Math.PI*2)*r,y+h/2,z+Math.sin(i/n*Math.PI*2)*r]).reverse(),[0,1,0]);face(mi,Array.from({length:n},(_,i)=>[x+Math.cos(i/n*Math.PI*2)*r,y-h/2,z+Math.sin(i/n*Math.PI*2)*r]),[0,-1,0]);}
const WOOD=0,WALL=1,METAL=2,GLASS=3,FABRIC=4,DISPLAY=5,LIGHT=6;

// Acoustic backdrop and walnut storage credenza.
box(WALL,0,1.6,-2.35,7.85,3.05,.18);
for(let x=-3.65;x<=3.65;x+=.24)box(WOOD,x,1.58,-2.23,.035,2.72,.045);
box(WOOD,0,.48,-1.72,7.25,.82,.68);
box(METAL,0,.91,-1.72,7.32,.055,.72);
for(const x of [-2.8,-1.4,0,1.4,2.8]){box(METAL,x,.45,-1.365,.025,.65,.02);box(GLASS,x,.55,-1.34,.72,.25,.025);}

// A 10-seat boardroom table with a solid walnut top, chamfer-like trim, cable hatch and pedestal frame.
box(WOOD,0,.86,.05,4.55,.16,2.05);
box(METAL,0,.945,.05,4.34,.025,1.84);
box(GLASS,0,.965,.05,.9,.025,.38);
for(const x of [-1.55,1.55]){box(METAL,x,.42,.05,.16,.78,.16);box(WOOD,x,.14,.05,.82,.1,1.5);}
for(const z of [-.88,.98])for(let i=0;i<5;i++){const x=-1.7+i*.85;box(METAL,x,.995,z,.28,.018,.04);}

// Ten upholstered conference chairs with separate bases, seats, backs, arms and metal feet.
for(const z of [-1.28,1.38])for(let i=0;i<5;i++){const x=-1.75+i*.875;box(METAL,x,.13,z,.66,.08,.66);cylinderY(METAL,x,.36,z,.055,.45,12);box(FABRIC,x,.57,z,.65,.2,.65);box(FABRIC,x,.98,z+(z<0?-.25:.25),.63,.72,.14);for(const dx of [-.28,.28]){box(METAL,x+dx,.72,z,.045,.32,.44);box(METAL,x+dx,.28,z,.04,.28,.04);}}

// A pair of private executive workstations with monitor plinths and cable channels.
for(const x of [-2.55,2.55]){box(WOOD,x,.78,-.82,1.25,.12,1.55);box(METAL,x,.39,-.82,.08,.72,.08);box(METAL,x,.9,-.82,.86,.06,.22);box(GLASS,x,1.36,-1.02,.96,.7,.045);box(DISPLAY,x,1.36,-.985,.82,.54,.018);box(WOOD,x,1.02,-.34,.48,.045,.34);}

// Reception return and a restrained visitor chair at the room entrance end.
box(WOOD,0,.62,2.0,3.5,.98,.88);
box(METAL,0,1.13,2.0,3.65,.09,.96);
for(const x of [-1.4,1.4]){box(METAL,x,.23,2.0,.06,.4,.65);box(WOOD,x,.38,2.05,.1,.06,.8);}
box(GLASS,0,1.45,1.55,3.2,.58,.025);
for(let i=0;i<8;i++)box(LIGHT,-1.35+i*.385,1.48,1.53,.22,.035,.01);

// Three suspended linear light bars with brass rails and opal diffusers.
for(const x of [-2.2,0,2.2]){cylinderY(METAL,x,2.88,-.1,.025,.42,10);box(METAL,x,2.64,-.1,2.3,.07,.16);box(LIGHT,x,2.58,-.1,2.18,.05,.13);}

// A small visitor lounge on the side, separate from the accessible room exit.
for(const x of [-3.0,3.0]){box(WOOD,x,.35,2.62,1.2,.25,.82);box(FABRIC,x,.61,2.62,1.15,.28,.78);box(FABRIC,x,.94,2.29,1.15,.62,.16);for(const dx of [-.48,.48])cylinderY(METAL,x+dx,.16,2.62,.035,.3,10);}

const binaryParts=[],bufferViews=[],accessors=[];let binaryLength=0;
function addView(bytes,target){const pad=(4-binaryLength%4)%4;if(pad){binaryParts.push(Buffer.alloc(pad));binaryLength+=pad;}const i=bufferViews.length;bufferViews.push({buffer:0,byteOffset:binaryLength,byteLength:bytes.length,...(target?{target}:{})});binaryParts.push(bytes);binaryLength+=bytes.length;return i;}
function addAccessor(data,componentType,type,count,target,bounds=false){const view=addView(Buffer.from(data.buffer,data.byteOffset,data.byteLength),target),a={bufferView:view,componentType,type,count};if(bounds){const n=type==='VEC3'?3:type==='VEC2'?2:1,min=Array(n).fill(Infinity),max=Array(n).fill(-Infinity);for(let i=0;i<data.length;i+=n)for(let j=0;j<n;j++){min[j]=Math.min(min[j],data[i+j]);max[j]=Math.max(max[j],data[i+j]);}a.min=min;a.max=max;}accessors.push(a);return accessors.length-1;}
const images=[],textures=[],gltfMaterials=[];
for(let i=0;i<materials.length;i++){const maps=textureSet(materials[i],111+i*19),add=(bytes,label)=>{const view=addView(bytes),source=images.length;images.push({bufferView:view,mimeType:'image/png',name:materials[i].name+' '+label});const index=textures.length;textures.push({sampler:0,source,name:materials[i].kind+' '+label});return index;};const color=add(maps.color,'albedo'),normal=add(maps.normal,'normal'),mr=add(maps.mr,'metallic-roughness');gltfMaterials.push({name:materials[i].name,pbrMetallicRoughness:{baseColorTexture:{index:color},metallicFactor:materials[i].metal,roughnessFactor:materials[i].rough,metallicRoughnessTexture:{index:mr}},normalTexture:{index:normal,scale:.65},...(materials[i].emissive?{emissiveFactor:materials[i].emissive}:{}),doubleSided:true});}
const meshes=[];for(let i=0;i<geo.length;i++){const g=geo[i];if(!g.i.length)continue;const p=new Float32Array(g.p),n=new Float32Array(g.n),uv=new Float32Array(g.uv),idx=new Uint32Array(g.i),pa=addAccessor(p,5126,'VEC3',p.length/3,34962,true),na=addAccessor(n,5126,'VEC3',n.length/3,34962),ua=addAccessor(uv,5126,'VEC2',uv.length/2,34962),ia=addAccessor(idx,5125,'SCALAR',idx.length,34963);meshes.push({name:materials[i].name,primitives:[{attributes:{POSITION:pa,NORMAL:na,TEXCOORD_0:ua},indices:ia,material:i,mode:4}]});}
const binary=Buffer.concat(binaryParts),gltf={asset:{version:'2.0',generator:'Project Atlas Original Modern Office Interior Generator'},scene:0,scenes:[{name:'London Executive Office Boardroom',nodes:[0]}],nodes:[{name:'London Executive Office Boardroom',children:meshes.map((_,i)=>i+1),extras:{category:'office-interior',origin:'original-project-procedural-asset',dimensionsMeters:[7.85,3.25,5.3]}},...meshes.map((m,i)=>({name:m.name,mesh:i}))],meshes,materials:gltfMaterials,textures,images,samplers:[{magFilter:9729,minFilter:9987,wrapS:10497,wrapT:10497}],accessors,bufferViews,buffers:[{byteLength:binary.length}]};
const json=Buffer.from(JSON.stringify(gltf)),jp=(4-json.length%4)%4,bp=(4-binary.length%4)%4,jchunk=Buffer.concat([json,Buffer.alloc(jp,0x20)]),bchunk=Buffer.concat([binary,Buffer.alloc(bp)]),total=12+8+jchunk.length+8+bchunk.length,header=Buffer.alloc(12);header.writeUInt32LE(0x46546c67,0);header.writeUInt32LE(2,4);header.writeUInt32LE(total,8);const jh=Buffer.alloc(8);jh.writeUInt32LE(jchunk.length,0);jh.writeUInt32LE(0x4e4f534a,4);const bh=Buffer.alloc(8);bh.writeUInt32LE(bchunk.length,0);bh.writeUInt32LE(0x004e4942,4);fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,Buffer.concat([header,jh,jchunk,bh,bchunk]));console.log('Generated '+output+' ('+fs.statSync(output).size+' bytes, '+meshes.length+' PBR mesh groups).');
