import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const output=path.join(root,'public','models','london-private-lounge-interior.glb');
const SIZE=128;
const mats=[
 {name:'Polished cream marble',base:[177,164,145],kind:'marble',rough:.22,metal:.04},
 {name:'Dark walnut architectural joinery',base:[66,42,32],kind:'wood',rough:.42,metal:.04},
 {name:'Deep burgundy velvet',base:[83,37,48],kind:'velvet',rough:.92,metal:0},
 {name:'Brushed champagne brass',base:[174,132,72],kind:'brass',rough:.26,metal:.86},
 {name:'Smoked bronze architectural glass',base:[37,43,47],kind:'glass',rough:.15,metal:.23},
 {name:'Warm opal lighting',base:[255,217,162],kind:'light',rough:.2,metal:.02,emissive:[.82,.46,.17]},
 {name:'Dark stone plinth finish',base:[54,51,48],kind:'stone',rough:.25,metal:.08},
];
const geo=mats.map(()=>({p:[],n:[],uv:[],i:[]}));
function crc32(d){let c=0xffffffff;for(const b of d){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^(0xedb88320&-(c&1));}return(c^0xffffffff)>>>0;}
function pngChunk(t,d){const b=Buffer.from(t),l=Buffer.alloc(4),c=Buffer.alloc(4);l.writeUInt32BE(d.length);c.writeUInt32BE(crc32(Buffer.concat([b,d])));return Buffer.concat([l,b,d,c]);}
function png(a){const raw=Buffer.alloc((SIZE*4+1)*SIZE);for(let y=0;y<SIZE;y++){const at=y*(SIZE*4+1);raw[at]=0;Buffer.from(a.buffer,a.byteOffset+y*SIZE*4,SIZE*4).copy(raw,at+1);}const h=Buffer.alloc(13);h.writeUInt32BE(SIZE,0);h.writeUInt32BE(SIZE,4);h[8]=8;h[9]=6;return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),pngChunk('IHDR',h),pngChunk('IDAT',deflateSync(raw,{level:8})),pngChunk('IEND',Buffer.alloc(0))]);}
function hash(x,y,s){let v=Math.imul(x+s*17,374761393)+Math.imul(y+s*31,668265263);v=Math.imul(v^(v>>>13),1274126177);return((v^(v>>>16))>>>0)/4294967295;}
function maps(m,seed){const color=new Uint8Array(SIZE*SIZE*4),mr=new Uint8Array(SIZE*SIZE*4),h=new Float32Array(SIZE*SIZE);for(let y=0;y<SIZE;y++)for(let x=0;x<SIZE;x++){const p=(y*SIZE+x)*4;let n=(hash(x,y,seed)-.5)*5;if(m.kind==='marble')n+=Math.sin(x*.08+Math.sin(y*.04)*2)*4+Math.sin(y*.13)*2;if(m.kind==='wood')n+=Math.sin(y*.11+Math.sin(x*.035)*2)*7;if(m.kind==='velvet')n+=Math.sin(x*.31)*1.5+Math.sin(y*.31)*1.5;if(m.kind==='brass')n+=Math.sin((x+y)*.1)*3;for(let c=0;c<3;c++)color[p+c]=Math.max(0,Math.min(255,Math.round(m.base[c]+n*(c===0?1:c===1?.97:.94))));color[p+3]=255;mr[p]=255;mr[p+1]=Math.round(m.rough*255);mr[p+2]=Math.round(m.metal*255);mr[p+3]=255;h[y*SIZE+x]=.5+n/185;}const normal=new Uint8Array(SIZE*SIZE*4);for(let y=0;y<SIZE;y++)for(let x=0;x<SIZE;x++){const l=h[y*SIZE+(x+SIZE-1)%SIZE],r=h[y*SIZE+(x+1)%SIZE],u=h[((y+SIZE-1)%SIZE)*SIZE+x],d=h[((y+1)%SIZE)*SIZE+x],nx=-(r-l)*3,ny=-(d-u)*3,inv=1/Math.hypot(nx,ny,1),p=(y*SIZE+x)*4;normal[p]=Math.round((nx*inv*.5+.5)*255);normal[p+1]=Math.round((ny*inv*.5+.5)*255);normal[p+2]=Math.round((inv*.5+.5)*255);normal[p+3]=255;}return{color:png(color),normal:png(normal),mr:png(mr)};}
function face(mi,v,n){const g=geo[mi],base=g.p.length/3,len=Math.hypot(...n)||1,nn=n.map(x=>x/len),a=nn.map(Math.abs),axes=a[1]>.7?[0,2]:a[0]>.7?[2,1]:[0,1],min=axes.map(k=>Math.min(...v.map(q=>q[k]))),max=axes.map(k=>Math.max(...v.map(q=>q[k])));for(const q of v){g.p.push(...q);g.n.push(...nn);g.uv.push((q[axes[0]]-min[0])/Math.max(.001,max[0]-min[0]),(q[axes[1]]-min[1])/Math.max(.001,max[1]-min[1]));}for(let i=1;i<v.length-1;i++)g.i.push(base,base+i,base+i+1);}
function box(mi,x,y,z,sx,sy,sz){const x0=x-sx/2,x1=x+sx/2,y0=y-sy/2,y1=y+sy/2,z0=z-sz/2,z1=z+sz/2;face(mi,[[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]],[0,0,1]);face(mi,[[x1,y0,z0],[x0,y0,z0],[x0,y1,z0],[x1,y1,z0]],[0,0,-1]);face(mi,[[x1,y0,z1],[x1,y0,z0],[x1,y1,z0],[x1,y1,z1]],[1,0,0]);face(mi,[[x0,y0,z0],[x0,y0,z1],[x0,y1,z1],[x0,y1,z0]],[-1,0,0]);face(mi,[[x0,y1,z1],[x1,y1,z1],[x1,y1,z0],[x0,y1,z0]],[0,1,0]);face(mi,[[x0,y0,z0],[x1,y0,z0],[x1,y0,z1],[x0,y0,z1]],[0,-1,0]);}
function cylinderY(mi,x,y,z,r,h,n=28){for(let i=0;i<n;i++){const a=i/n*Math.PI*2,b=(i+1)/n*Math.PI*2;face(mi,[[x+Math.cos(a)*r,y-h/2,z+Math.sin(a)*r],[x+Math.cos(b)*r,y-h/2,z+Math.sin(b)*r],[x+Math.cos(b)*r,y+h/2,z+Math.sin(b)*r],[x+Math.cos(a)*r,y+h/2,z+Math.sin(a)*r]],[Math.cos(a)+Math.cos(b),0,Math.sin(a)+Math.sin(b)]);}face(mi,Array.from({length:n},(_,i)=>[x+Math.cos(i/n*Math.PI*2)*r,y+h/2,z+Math.sin(i/n*Math.PI*2)*r]).reverse(),[0,1,0]);face(mi,Array.from({length:n},(_,i)=>[x+Math.cos(i/n*Math.PI*2)*r,y-h/2,z+Math.sin(i/n*Math.PI*2)*r]),[0,-1,0]);}
const MARBLE=0,WOOD=1,VELVET=2,BRASS=3,GLASS=4,LIGHT=5,STONE=6;

// Inlaid floor medallion, border rails and feature wall panelling.
box(MARBLE,0,.045,0,8.0,.08,5.8);box(STONE,0,.095,.25,2.25,.025,1.55);
for(const x of [-3.88,3.88])box(BRASS,x,.1,0,.035,.025,5.5);
for(const z of [-2.72,2.72])box(BRASS,0,.1,z,7.78,.025,.035);
box(WOOD,0,2.12,-2.78,7.7,3.35,.18);
for(let x=-3.55;x<=3.55;x+=.36){box(BRASS,x,2.12,-2.64,.025,3.0,.025);box(WOOD,x+.12,2.12,-2.61,.16,2.85,.035);}
for(const x of [-2.55,0,2.55]){box(GLASS,x,2.05,-2.55,1.55,2.15,.035);box(BRASS,x,2.05,-2.51,1.66,2.24,.04);}

// Host console and an illuminated stone frontage. This is a reception desk, not a betting counter.
box(WOOD,0,.62,-1.88,4.6,1.08,.92);box(STONE,0,1.19,-1.88,4.85,.12,1.06);box(BRASS,0,.22,-1.39,4.25,.07,.035);
for(const x of [-1.65,-.55,.55,1.65])box(BRASS,x,.62,-1.39,.025,.78,.025);
for(const x of [-1.45,1.45]){box(GLASS,x,1.49,-1.95,.52,.42,.045);box(WOOD,x,1.26,-1.9,.62,.06,.32);}

// Opposing velvet club sofas with separate seats, backs and upholstered arms.
for(const x of [-2.3,2.3]){const facing=x<0?1:-1;box(WOOD,x,.27,.65,2.25,.35,1.18);box(VELVET,x,.52,.65,2.18,.22,1.12);box(VELVET,x,.99,.18,2.12,.82,.22);for(const side of [-1,1]){box(VELVET,x+side*1.0,.73,.65,.22,.62,1.14);for(const z of [.2,1.08])cylinderY(BRASS,x+side*1.0,.16,z,.035,.28,10);}}
 // Two marble cocktail tables with brass collars and ceramic display pieces.
for(const x of [-2.3,2.3]){box(MARBLE,x,.75,1.72,1.22,.12,.78);cylinderY(BRASS,x,.43,1.72,.075,.54,20);cylinderY(BRASS,x,.13,1.72,.32,.08,28);cylinderY(STONE,x-.25,.91,1.65,.11,.12,20);}

// Sculptural central display plinth and decorative wall/floor lamps.
box(STONE,0,.38,.35,1.85,.72,1.12);box(MARBLE,0,.77,.35,1.95,.08,1.2);box(BRASS,0,.83,.35,.95,.025,.62);
for(const x of [-3.55,3.55]){cylinderY(BRASS,x,.92,1.92,.045,1.5,12);box(WOOD,x,1.65,1.92,.3,.54,.3);box(LIGHT,x,1.68,1.92,.2,.4,.2);cylinderY(BRASS,x,.18,1.92,.22,.08,20);}

// Double-ring chandelier with radial arms and warm opal globes.
cylinderY(BRASS,0,3.42,-.1,.06,.58,12);
for(const radius of [1.2,.66])for(let i=0;i<28;i++){const a=i/28*Math.PI*2,x=Math.cos(a)*radius,z=-.1+Math.sin(a)*radius;cylinderY(BRASS,x,3.17,z,.025,.18,8);cylinderY(LIGHT,x,3.02,z,.075,.12,12);}
for(const side of [-1,1]){cylinderY(BRASS,side*2.75,2.85,1.0,.04,.32,10);box(LIGHT,side*2.75,2.65,1.0,.24,.1,.24);}

const binaryParts=[],bufferViews=[],accessors=[];let binaryLength=0;
function view(bytes,target){const pad=(4-binaryLength%4)%4;if(pad){binaryParts.push(Buffer.alloc(pad));binaryLength+=pad;}const index=bufferViews.length;bufferViews.push({buffer:0,byteOffset:binaryLength,byteLength:bytes.length,...(target?{target}:{})});binaryParts.push(bytes);binaryLength+=bytes.length;return index;}
function accessor(data,componentType,type,count,target,bounds=false){const bufferView=view(Buffer.from(data.buffer,data.byteOffset,data.byteLength),target),a={bufferView,componentType,type,count};if(bounds){const lanes=type==='VEC3'?3:type==='VEC2'?2:1,min=Array(lanes).fill(Infinity),max=Array(lanes).fill(-Infinity);for(let i=0;i<data.length;i+=lanes)for(let j=0;j<lanes;j++){min[j]=Math.min(min[j],data[i+j]);max[j]=Math.max(max[j],data[i+j]);}a.min=min;a.max=max;}accessors.push(a);return accessors.length-1;}
const images=[],textures=[],gltfMaterials=[];
for(let i=0;i<mats.length;i++){const map=maps(mats[i],171+i*17),add=(bytes,label)=>{const viewIndex=view(bytes),source=images.length;images.push({bufferView:viewIndex,mimeType:'image/png',name:mats[i].name+' '+label});const index=textures.length;textures.push({sampler:0,source,name:mats[i].kind+' '+label});return index;};const color=add(map.color,'albedo'),normal=add(map.normal,'normal'),mr=add(map.mr,'metallic-roughness');gltfMaterials.push({name:mats[i].name,pbrMetallicRoughness:{baseColorTexture:{index:color},metallicFactor:mats[i].metal,roughnessFactor:mats[i].rough,metallicRoughnessTexture:{index:mr}},normalTexture:{index:normal,scale:.66},...(mats[i].emissive?{emissiveFactor:mats[i].emissive}:{}),doubleSided:true});}
const meshes=[];for(let i=0;i<geo.length;i++){const g=geo[i];if(!g.i.length)continue;const p=new Float32Array(g.p),n=new Float32Array(g.n),uv=new Float32Array(g.uv),idx=new Uint32Array(g.i),pa=accessor(p,5126,'VEC3',p.length/3,34962,true),na=accessor(n,5126,'VEC3',n.length/3,34962),ua=accessor(uv,5126,'VEC2',uv.length/2,34962),ia=accessor(idx,5125,'SCALAR',idx.length,34963);meshes.push({name:mats[i].name,primitives:[{attributes:{POSITION:pa,NORMAL:na,TEXCOORD_0:ua},indices:ia,material:i,mode:4}]});}
const binary=Buffer.concat(binaryParts),gltf={asset:{version:'2.0',generator:'Project Atlas Original Private Lounge Interior Generator'},scene:0,scenes:[{name:'London Private Members Salon',nodes:[0]}],nodes:[{name:'London Private Members Salon',children:meshes.map((_,i)=>i+1),extras:{category:'private-lounge-interior',origin:'original-project-procedural-asset',fictionalDecorOnly:true,noWageringMechanics:true,dimensionsMeters:[8.0,3.6,5.8]}},...meshes.map((m,i)=>({name:m.name,mesh:i}))],meshes,materials:gltfMaterials,textures,images,samplers:[{magFilter:9729,minFilter:9987,wrapS:10497,wrapT:10497}],accessors,bufferViews,buffers:[{byteLength:binary.length}]};
const json=Buffer.from(JSON.stringify(gltf)),jp=(4-json.length%4)%4,bp=(4-binary.length%4)%4,jchunk=Buffer.concat([json,Buffer.alloc(jp,0x20)]),bchunk=Buffer.concat([binary,Buffer.alloc(bp)]),total=12+8+jchunk.length+8+bchunk.length,header=Buffer.alloc(12);header.writeUInt32LE(0x46546c67,0);header.writeUInt32LE(2,4);header.writeUInt32LE(total,8);const jh=Buffer.alloc(8);jh.writeUInt32LE(jchunk.length,0);jh.writeUInt32LE(0x4e4f534a,4);const bh=Buffer.alloc(8);bh.writeUInt32LE(bchunk.length,0);bh.writeUInt32LE(0x004e4942,4);fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,Buffer.concat([header,jh,jchunk,bh,bchunk]));console.log('Generated '+output+' ('+fs.statSync(output).size+' bytes, '+meshes.length+' PBR groups).');
