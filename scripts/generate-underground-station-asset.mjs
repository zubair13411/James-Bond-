import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const output=path.join(root,'public','models','london-underground-concourse-set.glb');
const size=128;
const mats=[
 {name:'Glazed platform porcelain tile',base:[148,155,154],kind:'tile',rough:.22,metal:.02},
 {name:'Enamelled deep-blue steel',base:[35,62,76],kind:'enamel',rough:.32,metal:.62},
 {name:'Brushed stainless steel',base:[150,161,165],kind:'steel',rough:.24,metal:.88},
 {name:'Smoked tempered glass',base:[35,55,64],kind:'glass',rough:.14,metal:.24},
 {name:'Oyster-card reader and display glow',base:[46,133,151],kind:'glow',rough:.19,metal:.16,emissive:[.08,.45,.62]},
 {name:'Dark walnut bench slats',base:[91,62,43],kind:'wood',rough:.74,metal:.02},
 {name:'Warm station practical lighting',base:[255,221,176],kind:'lamp',rough:.2,metal:.02,emissive:[.78,.43,.16]},
];
const geos=mats.map(()=>({p:[],n:[],uv:[],i:[]}));
function crc32(data){let c=0xffffffff;for(const b of data){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^(0xedb88320&-(c&1));}return(c^0xffffffff)>>>0;}
function chunk(t,d){const b=Buffer.from(t),l=Buffer.alloc(4),c=Buffer.alloc(4);l.writeUInt32BE(d.length);c.writeUInt32BE(crc32(Buffer.concat([b,d])));return Buffer.concat([l,b,d,c]);}
function png(pixels){const raw=Buffer.alloc((size*4+1)*size);for(let y=0;y<size;y++){const at=y*(size*4+1);raw[at]=0;Buffer.from(pixels.buffer,pixels.byteOffset+y*size*4,size*4).copy(raw,at+1);}const h=Buffer.alloc(13);h.writeUInt32BE(size,0);h.writeUInt32BE(size,4);h[8]=8;h[9]=6;return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',h),chunk('IDAT',deflateSync(raw,{level:8})),chunk('IEND',Buffer.alloc(0))]);}
function hash(x,y,s){let v=Math.imul(x+s*13,374761393)+Math.imul(y+s*29,668265263);v=Math.imul(v^(v>>>13),1274126177);return((v^(v>>>16))>>>0)/4294967295;}
function maps(m,seed){const color=new Uint8Array(size*size*4),mr=new Uint8Array(size*size*4),h=new Float32Array(size*size);for(let y=0;y<size;y++)for(let x=0;x<size;x++){const p=(y*size+x)*4;let n=(hash(x,y,seed)-.5)*5;if(m.kind==='tile')n+=Math.sin(x*.11)*2+Math.sin(y*.13)*2;if(m.kind==='wood')n+=Math.sin(y*.12+Math.sin(x*.04)*2)*8;if(m.kind==='steel')n+=Math.sin((x+y)*.13)*2.5;for(let c=0;c<3;c++)color[p+c]=Math.max(0,Math.min(255,Math.round(m.base[c]+n*(c===0?1:c===1?.98:.94))));color[p+3]=255;mr[p]=255;mr[p+1]=Math.round(m.rough*255);mr[p+2]=Math.round(m.metal*255);mr[p+3]=255;h[y*size+x]=.5+n/180;}const normal=new Uint8Array(size*size*4);for(let y=0;y<size;y++)for(let x=0;x<size;x++){const l=h[y*size+(x+size-1)%size],r=h[y*size+(x+1)%size],u=h[((y+size-1)%size)*size+x],d=h[((y+1)%size)*size+x],nx=-(r-l)*3,ny=-(d-u)*3,inv=1/Math.hypot(nx,ny,1),p=(y*size+x)*4;normal[p]=Math.round((nx*inv*.5+.5)*255);normal[p+1]=Math.round((ny*inv*.5+.5)*255);normal[p+2]=Math.round((inv*.5+.5)*255);normal[p+3]=255;}return{color:png(color),normal:png(normal),mr:png(mr)};}
function face(mi,v,n,scale=1){const g=geos[mi],base=g.p.length/3,len=Math.hypot(...n)||1,nn=n.map(x=>x/len),a=nn.map(Math.abs),axes=a[1]>.7?[0,2]:a[0]>.7?[2,1]:[0,1],min=axes.map(k=>Math.min(...v.map(q=>q[k]))),max=axes.map(k=>Math.max(...v.map(q=>q[k])));for(const q of v){g.p.push(...q);g.n.push(...nn);g.uv.push((q[axes[0]]-min[0])/Math.max(.001,max[0]-min[0])*scale,(q[axes[1]]-min[1])/Math.max(.001,max[1]-min[1])*scale);}for(let i=1;i<v.length-1;i++)g.i.push(base,base+i,base+i+1);}
function box(mi,x,y,z,sx,sy,sz){const x0=x-sx/2,x1=x+sx/2,y0=y-sy/2,y1=y+sy/2,z0=z-sz/2,z1=z+sz/2;face(mi,[[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]],[0,0,1]);face(mi,[[x1,y0,z0],[x0,y0,z0],[x0,y1,z0],[x1,y1,z0]],[0,0,-1]);face(mi,[[x1,y0,z1],[x1,y0,z0],[x1,y1,z0],[x1,y1,z1]],[1,0,0]);face(mi,[[x0,y0,z0],[x0,y0,z1],[x0,y1,z1],[x0,y1,z0]],[-1,0,0]);face(mi,[[x0,y1,z1],[x1,y1,z1],[x1,y1,z0],[x0,y1,z0]],[0,1,0]);face(mi,[[x0,y0,z0],[x1,y0,z0],[x1,y0,z1],[x0,y0,z1]],[0,-1,0]);}
function cylinderY(mi,x,y,z,r,h,n=20){for(let i=0;i<n;i++){const a=i/n*Math.PI*2,b=(i+1)/n*Math.PI*2,p0=[x+Math.cos(a)*r,y-h/2,z+Math.sin(a)*r],p1=[x+Math.cos(b)*r,y-h/2,z+Math.sin(b)*r],p2=[x+Math.cos(b)*r,y+h/2,z+Math.sin(b)*r],p3=[x+Math.cos(a)*r,y+h/2,z+Math.sin(a)*r];face(mi,[p0,p1,p2,p3],[Math.cos(a)+Math.cos(b),0,Math.sin(a)+Math.sin(b)]);}face(mi,Array.from({length:n},(_,i)=>[x+Math.cos(i/n*Math.PI*2)*r,y+h/2,z+Math.sin(i/n*Math.PI*2)*r]).reverse(),[0,1,0]);face(mi,Array.from({length:n},(_,i)=>[x+Math.cos(i/n*Math.PI*2)*r,y-h/2,z+Math.sin(i/n*Math.PI*2)*r]),[0,-1,0]);}
const TILE=0,ENAMEL=1,STEEL=2,GLASS=3,SCREEN=4,WOOD=5,LAMP=6;
// A glossy tiled circulation strip ties the furniture set into the platform floor.
box(TILE,0,.035,0,8.2,.05,7.0);

// Paired deep-blue ticket service desks, steel kick plates and glass transaction screens.
for(const x of [-3.0,3.0]){box(ENAMEL,x,.57,-2.35,2.5,1.05,.82);box(STEEL,x,.16,-1.9,2.46,.12,.08);box(STEEL,x,1.12,-2.35,2.62,.11,.92);box(GLASS,x,1.52,-2.55,2.25,.68,.035);box(SCREEN,x,1.25,-1.92,.34,.22,.10);box(STEEL,x,1.17,-1.85,.45,.08,.34);for(const dx of [-.8,.8]){box(ENAMEL,x+dx,.43,-1.91,.07,.68,.08);box(STEEL,x+dx,.1,-1.91,.12,.12,.13);}}

// Two long benches with individual timber slats, shaped backrests and cast-metal legs.
for(const x of [-3.35,3.35]){box(ENAMEL,x,.48,.85,3.25,.16,.72);for(let i=0;i<8;i++)box(WOOD,x-1.35+i*.385,.59,.85,.34,.09,.67);box(ENAMEL,x,1.04,.49,3.25,.88,.15);for(let i=0;i<8;i++)box(WOOD,x-1.35+i*.385,1.04,.39,.34,.68,.06);for(const dx of [-1.35,1.35]){box(STEEL,x+dx,.26,.85,.11,.45,.55);box(STEEL,x+dx,.08,.85,.42,.08,.72);}}

// Large route map board: blue enamel frame, glass face, coloured schematic lines and stop nodes.
box(ENAMEL,0,2.15,-3.35,6.4,2.05,.22);box(STEEL,0,2.15,-3.22,6.15,1.78,.055);box(GLASS,0,2.15,-3.18,5.92,1.58,.035);
const lines=[{color:0xb34d48,points:[[-2.55,1.82],[-1.75,2.12],[-.75,2.25],[.15,2.07],[1.1,2.3],[2.48,2.16]]},{color:0x438a82,points:[[-2.4,2.42],[-1.4,2.33],[-.35,2.48],[.6,2.34],[1.7,2.52],[2.45,2.38]]},{color:0xd2a84f,points:[[-2.4,1.65],[-1.45,1.82],[-.45,1.69],[.55,1.83],[1.55,1.7],[2.5,1.88]]}];
for(const line of lines){for(let i=0;i<line.points.length-1;i++){const [x1,y1]=line.points[i],[x2,y2]=line.points[i+1],dx=x2-x1,dy=y2-y1,len=Math.hypot(dx,dy),angle=Math.atan2(dy,dx),segments=Math.max(1,Math.ceil(len/.16));for(let j=0;j<segments;j++){const t=(j+.5)/segments;box(SCREEN,x1+dx*t, y1+dy*t, -3.145,.16,.065,.035);}}}
for(const x of [-2.0,-.95,.05,1.05,2.05])cylinderY(SCREEN,x,2.12,-3.12,.07,.035,12);

// Six gate pedestals and sliding barrier wings, with illuminated contactless readers.
for(let i=0;i<6;i++){const x=-2.4+i*.96;box(ENAMEL,x,.52,2.58,.62,1.02,.82);box(STEEL,x,.1,2.58,.70,.15,.9);box(SCREEN,x,.95,2.28,.28,.22,.12);box(GLASS,x+(i%2?-.48:.48),.82,2.58,.82,.68,.035);box(STEEL,x,1.1,2.58,.12,.12,.12);}

// Timetable displays and overhead opal lighting mounted on slim stainless poles.
for(const x of [-2.35,2.35]){box(ENAMEL,x,2.65,.0,1.82,1.1,.13);box(SCREEN,x,2.68,.085,1.62,.86,.035);for(let row=0;row<4;row++){box(STEEL,x-.48,2.94-row*.16,.108,.55,.024,.012);box(LAMP,x+.42,2.94-row*.16,.11,.24,.024,.012);}cylinderY(STEEL,x,1.85,0,.055,1.55,12);box(STEEL,x,1.04,0,.42,.09,.38);}
for(const x of [-2.6,0,2.6]){cylinderY(STEEL,x,3.05,0,.025,.48,10);cylinderY(STEEL,x,2.78,0,.33,.08,32);cylinderY(LAMP,x,2.64,0,.23,.18,32);}

// Yellow tactile edge markers and understated enamel wayfinding rails on the circulation floor.
box(LAMP,0,.035,3.86,8.3,.055,.12);
for(let x=-3.95;x<=3.95;x+=.23)box(LAMP,x,.075,3.72,.11,.025,.17);
box(ENAMEL,0,.075,-.7,8.4,.06,.05);

// Embed the complete material texture set into one binary glTF for deterministic local loading.
const binaryParts=[],bufferViews=[],accessors=[];let binaryLength=0;
function addView(data,target){const pad=(4-binaryLength%4)%4;if(pad){binaryParts.push(Buffer.alloc(pad));binaryLength+=pad;}const i=bufferViews.length;bufferViews.push({buffer:0,byteOffset:binaryLength,byteLength:data.length,...(target?{target}:{})});binaryParts.push(data);binaryLength+=data.length;return i;}
function addAccessor(data,componentType,type,count,target,bounds=false){const view=addView(Buffer.from(data.buffer,data.byteOffset,data.byteLength),target),a={bufferView:view,componentType,type,count};if(bounds){const n=type==='VEC3'?3:type==='VEC2'?2:1,min=Array(n).fill(Infinity),max=Array(n).fill(-Infinity);for(let i=0;i<data.length;i+=n)for(let j=0;j<n;j++){min[j]=Math.min(min[j],data[i+j]);max[j]=Math.max(max[j],data[i+j]);}a.min=min;a.max=max;}accessors.push(a);return accessors.length-1;}
const images=[],textures=[],materials=[];
for(let i=0;i<mats.length;i++){const map=maps(mats[i],121+i*17),addTexture=(bytes,label)=>{const view=addView(bytes),source=images.length;images.push({bufferView:view,mimeType:'image/png',name:mats[i].name+' '+label});const index=textures.length;textures.push({sampler:0,source,name:mats[i].name+' '+label});return index;};const base=addTexture(map.color,'albedo'),normal=addTexture(map.normal,'normal'),mr=addTexture(map.mr,'metallic-roughness');materials.push({name:mats[i].name,pbrMetallicRoughness:{baseColorTexture:{index:base},metallicFactor:mats[i].metal,roughnessFactor:mats[i].rough,metallicRoughnessTexture:{index:mr}},normalTexture:{index:normal,scale:.62},...(mats[i].emissive?{emissiveFactor:mats[i].emissive}:{}),doubleSided:true});}
const meshes=[];for(let i=0;i<geos.length;i++){const g=geos[i];if(!g.i.length)continue;const p=new Float32Array(g.p),n=new Float32Array(g.n),uv=new Float32Array(g.uv),idx=new Uint32Array(g.i),pa=addAccessor(p,5126,'VEC3',p.length/3,34962,true),na=addAccessor(n,5126,'VEC3',n.length/3,34962),ua=addAccessor(uv,5126,'VEC2',uv.length/2,34962),ia=addAccessor(idx,5125,'SCALAR',idx.length,34963);meshes.push({name:mats[i].name,primitives:[{attributes:{POSITION:pa,NORMAL:na,TEXCOORD_0:ua},indices:ia,material:i,mode:4}]});}
const binary=Buffer.concat(binaryParts),gltf={asset:{version:'2.0',generator:'Project Atlas Original Underground Station Interior Generator'},scene:0,scenes:[{name:'London Underground Station Concourse Set',nodes:[0]}],nodes:[{name:'London Underground Station Concourse Set',children:meshes.map((_,i)=>i+1),extras:{category:'underground-station-interior',origin:'original-project-procedural-asset',dimensionsMeters:[10.0,3.3,7.4]}},...meshes.map((m,i)=>({name:m.name,mesh:i}))],meshes,materials,textures,images,samplers:[{magFilter:9729,minFilter:9987,wrapS:10497,wrapT:10497}],accessors,bufferViews,buffers:[{byteLength:binary.length}]};
const json=Buffer.from(JSON.stringify(gltf)),jp=(4-json.length%4)%4,bp=(4-binary.length%4)%4,jchunk=Buffer.concat([json,Buffer.alloc(jp,0x20)]),bchunk=Buffer.concat([binary,Buffer.alloc(bp)]),total=12+8+jchunk.length+8+bchunk.length,header=Buffer.alloc(12);header.writeUInt32LE(0x46546c67,0);header.writeUInt32LE(2,4);header.writeUInt32LE(total,8);const jh=Buffer.alloc(8);jh.writeUInt32LE(jchunk.length,0);jh.writeUInt32LE(0x4e4f534a,4);const bh=Buffer.alloc(8);bh.writeUInt32LE(bchunk.length,0);bh.writeUInt32LE(0x004e4942,4);fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,Buffer.concat([header,jh,jchunk,bh,bchunk]));console.log('Generated '+output+' ('+fs.statSync(output).size+' bytes).');
