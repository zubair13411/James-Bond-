import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const output=path.join(root,'public','models','london-safehouse-control-wall.glb');
const size=128;
const mats=[
 {name:'Blackened walnut acoustic panels',base:[48,40,34],kind:'wood',rough:.64,metal:.04},
 {name:'Charcoal architectural slate',base:[56,62,66],kind:'slate',rough:.76,metal:.08},
 {name:'Brushed aged brass details',base:[160,123,69],kind:'brass',rough:.3,metal:.84},
 {name:'Graphite display glass',base:[16,27,35],kind:'glass',rough:.13,metal:.28},
 {name:'Cool information display glow',base:[48,133,157],kind:'display',rough:.2,metal:.12,emissive:[.09,.46,.68]},
 {name:'Warm paper case notes',base:[208,197,176],kind:'paper',rough:.93,metal:0},
 {name:'Warm practical light diffuser',base:[255,218,164],kind:'lamp',rough:.24,metal:.02,emissive:[.72,.4,.14]},
];
const geos=mats.map(()=>({p:[],n:[],uv:[],i:[]}));
function crc32(d){let c=0xffffffff;for(const b of d){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^(0xedb88320&-(c&1));}return(c^0xffffffff)>>>0;}
function chunk(t,d){const b=Buffer.from(t),l=Buffer.alloc(4),c=Buffer.alloc(4);l.writeUInt32BE(d.length);c.writeUInt32BE(crc32(Buffer.concat([b,d])));return Buffer.concat([l,b,d,c]);}
function png(a){const raw=Buffer.alloc((size*4+1)*size);for(let y=0;y<size;y++){const at=y*(size*4+1);raw[at]=0;Buffer.from(a.buffer,a.byteOffset+y*size*4,size*4).copy(raw,at+1);}const h=Buffer.alloc(13);h.writeUInt32BE(size,0);h.writeUInt32BE(size,4);h[8]=8;h[9]=6;return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',h),chunk('IDAT',deflateSync(raw,{level:8})),chunk('IEND',Buffer.alloc(0))]);}
function hash(x,y,s){let v=Math.imul(x+s*19,374761393)+Math.imul(y+s*31,668265263);v=Math.imul(v^(v>>>13),1274126177);return((v^(v>>>16))>>>0)/4294967295;}
function maps(m,seed){const col=new Uint8Array(size*size*4),mr=new Uint8Array(size*size*4),h=new Float32Array(size*size);for(let y=0;y<size;y++)for(let x=0;x<size;x++){const p=(y*size+x)*4;let n=(hash(x,y,seed)-.5)*5;if(m.kind==='wood')n+=Math.sin(y*.12+Math.sin(x*.035)*2)*7;if(m.kind==='slate')n+=Math.sin(x*.17)*1.5+Math.sin(y*.14)*1.7;if(m.kind==='brass')n+=Math.sin((x+y)*.09)*3;if(m.kind==='paper')n+=Math.sin(x*.32)*.7+Math.sin(y*.32)*.7;for(let c=0;c<3;c++)col[p+c]=Math.max(0,Math.min(255,Math.round(m.base[c]+n*(c===0?1:c===1?.97:.94))));col[p+3]=255;mr[p]=255;mr[p+1]=Math.round(m.rough*255);mr[p+2]=Math.round(m.metal*255);mr[p+3]=255;h[y*size+x]=.5+n/190;}const normal=new Uint8Array(size*size*4);for(let y=0;y<size;y++)for(let x=0;x<size;x++){const l=h[y*size+(x+size-1)%size],r=h[y*size+(x+1)%size],u=h[((y+size-1)%size)*size+x],d=h[((y+1)%size)*size+x],nx=-(r-l)*3,ny=-(d-u)*3,inv=1/Math.hypot(nx,ny,1),p=(y*size+x)*4;normal[p]=Math.round((nx*inv*.5+.5)*255);normal[p+1]=Math.round((ny*inv*.5+.5)*255);normal[p+2]=Math.round((inv*.5+.5)*255);normal[p+3]=255;}return{col:png(col),normal:png(normal),mr:png(mr)};}
function face(mi,v,n){const g=geos[mi],base=g.p.length/3,len=Math.hypot(...n)||1,nn=n.map(x=>x/len),a=nn.map(Math.abs),axes=a[1]>.7?[0,2]:a[0]>.7?[2,1]:[0,1],min=axes.map(k=>Math.min(...v.map(q=>q[k]))),max=axes.map(k=>Math.max(...v.map(q=>q[k])));for(const q of v){g.p.push(...q);g.n.push(...nn);g.uv.push((q[axes[0]]-min[0])/Math.max(.001,max[0]-min[0]),(q[axes[1]]-min[1])/Math.max(.001,max[1]-min[1]));}for(let i=1;i<v.length-1;i++)g.i.push(base,base+i,base+i+1);}
function box(mi,x,y,z,sx,sy,sz){const x0=x-sx/2,x1=x+sx/2,y0=y-sy/2,y1=y+sy/2,z0=z-sz/2,z1=z+sz/2;face(mi,[[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]],[0,0,1]);face(mi,[[x1,y0,z0],[x0,y0,z0],[x0,y1,z0],[x1,y1,z0]],[0,0,-1]);face(mi,[[x1,y0,z1],[x1,y0,z0],[x1,y1,z0],[x1,y1,z1]],[1,0,0]);face(mi,[[x0,y0,z0],[x0,y0,z1],[x0,y1,z1],[x0,y1,z0]],[-1,0,0]);face(mi,[[x0,y1,z1],[x1,y1,z1],[x1,y1,z0],[x0,y1,z0]],[0,1,0]);face(mi,[[x0,y0,z0],[x1,y0,z0],[x1,y0,z1],[x0,y0,z1]],[0,-1,0]);}
function cylinderY(mi,x,y,z,r,h,n=20){for(let i=0;i<n;i++){const a=i/n*Math.PI*2,b=(i+1)/n*Math.PI*2;face(mi,[[x+Math.cos(a)*r,y-h/2,z+Math.sin(a)*r],[x+Math.cos(b)*r,y-h/2,z+Math.sin(b)*r],[x+Math.cos(b)*r,y+h/2,z+Math.sin(b)*r],[x+Math.cos(a)*r,y+h/2,z+Math.sin(a)*r]],[Math.cos(a)+Math.cos(b),0,Math.sin(a)+Math.sin(b)]);}face(mi,Array.from({length:n},(_,i)=>[x+Math.cos(i/n*Math.PI*2)*r,y+h/2,z+Math.sin(i/n*Math.PI*2)*r]).reverse(),[0,1,0]);face(mi,Array.from({length:n},(_,i)=>[x+Math.cos(i/n*Math.PI*2)*r,y-h/2,z+Math.sin(i/n*Math.PI*2)*r]),[0,-1,0]);}

// Architectural wall carcass, acoustic walnut fins and brass perimeter inlays.
box(0,0,1.72,-.18,8.5,3.05,.34);
for(const x of [-4.0,4.0])box(2,x,1.72,.02,.055,2.82,.045);
for(let i=0;i<31;i++)box(0,-3.72+i*.248,1.72,.025,.045,2.72,.045);
box(2,0,.22,.08,8.18,.055,.06);box(2,0,3.22,.08,8.18,.055,.06);

// Three dark information displays with layered glass, abstract status lines and softly lit readouts.
for(const x of [-2.75,0,2.75]){box(1,x,2.22,-.0,2.25,1.25,.18);box(3,x,2.22,.105,2.05,1.05,.035);for(let row=0;row<4;row++){box(4,x-.52,2.53-row*.16,.13,.72,.025,.012);box(2,x+.58,2.53-row*.16,.13,.23,.025,.012);}for(const dx of [-.78,.78])cylinderY(2,x+dx,1.55,.04,.035,.22,10);}

// Evidence boards are visual set dressing; the mission's interactive clues remain separate world objects.
for(const x of [-3.35,3.35]){box(1,x,1.63,.18,.88,1.55,.12);box(5,x,1.63,.25,.72,1.36,.025);for(let row=0;row<3;row++){const y=2.12-row*.44;box(2,x,y,.28,.6,.025,.02);box(5,x-.1,y-.12,.285,.46,.18,.018);box(2,x+.12,y-.12,.31,.12,.015,.01);}}

// A restrained central case chronology board with connecting lines and metal pin points.
box(1,0,1.14,.25,1.65,.5,.08);for(let i=0;i<5;i++){const x=-.58+i*.29;box(5,x,1.15,.32,.18,.28,.025);cylinderY(2,x,1.32,.34,.032,.035,10);}for(let i=0;i<4;i++)box(2,-.435+i*.29,1.15,.34,.11,.018,.015);

// Low side cabinets with ventilated doors, filing drawers and warm under-shelf lighting.
for(const x of [-2.25,2.25]){box(1,x,.46,.18,1.85,.82,.68);for(const dx of [-.62,0,.62]){box(2,x+dx,.46,.54,.025,.7,.02);box(3,x+dx,.54,.558,.42,.26,.025);box(2,x+dx,.54,.58,.13,.025,.015);box(2,x+dx,.22,.58,.13,.025,.015);}box(6,x,.95,.0,1.75,.04,.22);}

// Reading lights and brass suspension rails create a layered pool of warm practical light.
for(const x of [-3.45,3.45]){cylinderY(2,x,2.95,.2,.025,.38,10);cylinderY(2,x,2.73,.2,.22,.07,24);cylinderY(6,x,2.61,.2,.15,.18,24);}
box(2,0,.15,.34,7.9,.045,.045);

const binaryParts=[],bufferViews=[],accessors=[];let binaryLength=0;
function addView(data,target){const pad=(4-binaryLength%4)%4;if(pad){binaryParts.push(Buffer.alloc(pad));binaryLength+=pad;}const i=bufferViews.length;bufferViews.push({buffer:0,byteOffset:binaryLength,byteLength:data.length,...(target?{target}:{})});binaryParts.push(data);binaryLength+=data.length;return i;}
function addAccessor(data,componentType,type,count,target,bounds=false){const view=addView(Buffer.from(data.buffer,data.byteOffset,data.byteLength),target),a={bufferView:view,componentType,type,count};if(bounds){const n=type==='VEC3'?3:type==='VEC2'?2:1,min=Array(n).fill(Infinity),max=Array(n).fill(-Infinity);for(let i=0;i<data.length;i+=n)for(let j=0;j<n;j++){min[j]=Math.min(min[j],data[i+j]);max[j]=Math.max(max[j],data[i+j]);}a.min=min;a.max=max;}accessors.push(a);return accessors.length-1;}
const images=[],textures=[],materials=[];
for(let i=0;i<mats.length;i++){const map=maps(mats[i],151+i*17),add=(bytes,label)=>{const view=addView(bytes),source=images.length;images.push({bufferView:view,mimeType:'image/png',name:mats[i].name+' '+label});const index=textures.length;textures.push({sampler:0,source,name:mats[i].name+' '+label});return index;};const base=add(map.col,'albedo'),normal=add(map.normal,'normal'),mr=add(map.mr,'metallic-roughness');materials.push({name:mats[i].name,pbrMetallicRoughness:{baseColorTexture:{index:base},metallicFactor:mats[i].metal,roughnessFactor:mats[i].rough,metallicRoughnessTexture:{index:mr}},normalTexture:{index:normal,scale:.6},...(mats[i].emissive?{emissiveFactor:mats[i].emissive}:{}),doubleSided:true});}
const meshes=[];for(let i=0;i<geos.length;i++){const g=geos[i];if(!g.i.length)continue;const p=new Float32Array(g.p),n=new Float32Array(g.n),uv=new Float32Array(g.uv),idx=new Uint32Array(g.i),pa=addAccessor(p,5126,'VEC3',p.length/3,34962,true),na=addAccessor(n,5126,'VEC3',n.length/3,34962),ua=addAccessor(uv,5126,'VEC2',uv.length/2,34962),ia=addAccessor(idx,5125,'SCALAR',idx.length,34963);meshes.push({name:mats[i].name,primitives:[{attributes:{POSITION:pa,NORMAL:na,TEXCOORD_0:ua},indices:ia,material:i,mode:4}]});}
const binary=Buffer.concat(binaryParts),gltf={asset:{version:'2.0',generator:'Project Atlas Original London Safehouse Control Wall Generator'},scene:0,scenes:[{name:'London Safehouse Operations Wall',nodes:[0]}],nodes:[{name:'London Safehouse Operations Wall',children:meshes.map((_,i)=>i+1),extras:{category:'safehouse-operations-wall',origin:'original-project-procedural-asset',dimensionsMeters:[8.5,3.3,.8]}},...meshes.map((m,i)=>({name:m.name,mesh:i}))],meshes,materials,textures,images,samplers:[{magFilter:9729,minFilter:9987,wrapS:10497,wrapT:10497}],accessors,bufferViews,buffers:[{byteLength:binary.length}]};
const json=Buffer.from(JSON.stringify(gltf)),jp=(4-json.length%4)%4,bp=(4-binary.length%4)%4,jchunk=Buffer.concat([json,Buffer.alloc(jp,0x20)]),bchunk=Buffer.concat([binary,Buffer.alloc(bp)]),total=12+8+jchunk.length+8+bchunk.length,header=Buffer.alloc(12);header.writeUInt32LE(0x46546c67,0);header.writeUInt32LE(2,4);header.writeUInt32LE(total,8);const jh=Buffer.alloc(8);jh.writeUInt32LE(jchunk.length,0);jh.writeUInt32LE(0x4e4f534a,4);const bh=Buffer.alloc(8);bh.writeUInt32LE(bchunk.length,0);bh.writeUInt32LE(0x004e4942,4);fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,Buffer.concat([header,jh,jchunk,bh,bchunk]));console.log('Generated '+output+' ('+fs.statSync(output).size+' bytes).');
