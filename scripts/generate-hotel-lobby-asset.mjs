import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const output=path.join(root,'public','models','london-hotel-lobby-set.glb');
const size=128;
const mats=[
  {name:'Cream veined marble',base:[190,181,164],kind:'marble',rough:.24,metal:.02},
  {name:'Dark walnut joinery',base:[70,45,31],kind:'wood',rough:.46,metal:.04},
  {name:'Burgundy velvet upholstery',base:[85,40,48],kind:'velvet',rough:.94,metal:0},
  {name:'Satin aged brass',base:[164,123,66],kind:'brass',rough:.29,metal:.82},
  {name:'Smoked architectural glass',base:[33,45,49],kind:'glass',rough:.16,metal:.22},
  {name:'Warm opal lighting',base:[255,216,164],kind:'glow',rough:.22,metal:0,emissive:[.9,.48,.16]},
  {name:'Polished dark stone',base:[45,43,42],kind:'stone',rough:.22,metal:.08},
];
const geos=mats.map(()=>({p:[],n:[],uv:[],i:[]}));
function crc32(data){let c=0xffffffff;for(const b of data){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^(0xedb88320&-(c&1));}return(c^0xffffffff)>>>0;}
function pngChunk(t,d){const name=Buffer.from(t),len=Buffer.alloc(4),sum=Buffer.alloc(4);len.writeUInt32BE(d.length);sum.writeUInt32BE(crc32(Buffer.concat([name,d])));return Buffer.concat([len,name,d,sum]);}
function png(pixels){const raw=Buffer.alloc((size*4+1)*size);for(let y=0;y<size;y++){const at=y*(size*4+1);raw[at]=0;Buffer.from(pixels.buffer,pixels.byteOffset+y*size*4,size*4).copy(raw,at+1);}const h=Buffer.alloc(13);h.writeUInt32BE(size,0);h.writeUInt32BE(size,4);h[8]=8;h[9]=6;return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),pngChunk('IHDR',h),pngChunk('IDAT',deflateSync(raw,{level:8})),pngChunk('IEND',Buffer.alloc(0))]);}
function hash(x,y,s){let v=Math.imul(x+s*13,374761393)+Math.imul(y+s*29,668265263);v=Math.imul(v^(v>>>13),1274126177);return((v^(v>>>16))>>>0)/4294967295;}
function maps(m,seed){const color=new Uint8Array(size*size*4),mr=new Uint8Array(size*size*4),height=new Float32Array(size*size);for(let y=0;y<size;y++)for(let x=0;x<size;x++){const p=(y*size+x)*4;let n=(hash(x,y,seed)-.5)*5;if(m.kind==='marble')n+=Math.sin(x*.09+Math.sin(y*.04)*3)*5+Math.sin(y*.19)*2;if(m.kind==='wood')n+=Math.sin(y*.11+Math.sin(x*.03)*2)*8;if(m.kind==='velvet')n+=Math.sin(x*.31)*1.6+Math.sin(y*.31)*1.6;if(m.kind==='brass')n+=Math.sin((x+y)*.08)*3;for(let c=0;c<3;c++)color[p+c]=Math.max(0,Math.min(255,Math.round(m.base[c]+n*(c===0?1:c===1?.97:.93))));color[p+3]=255;mr[p]=255;mr[p+1]=Math.round(m.rough*255);mr[p+2]=Math.round(m.metal*255);mr[p+3]=255;height[y*size+x]=.5+n/190;}const normal=new Uint8Array(size*size*4);for(let y=0;y<size;y++)for(let x=0;x<size;x++){const l=height[y*size+(x+size-1)%size],r=height[y*size+(x+1)%size],u=height[((y+size-1)%size)*size+x],d=height[((y+1)%size)*size+x],nx=-(r-l)*3,ny=-(d-u)*3,inv=1/Math.hypot(nx,ny,1),p=(y*size+x)*4;normal[p]=Math.round((nx*inv*.5+.5)*255);normal[p+1]=Math.round((ny*inv*.5+.5)*255);normal[p+2]=Math.round((inv*.5+.5)*255);normal[p+3]=255;}return{color:png(color),normal:png(normal),mr:png(mr)};}
function face(mi,v,n,uvScale=1){const g=geos[mi],base=g.p.length/3,len=Math.hypot(...n)||1,nn=n.map(x=>x/len),abs=nn.map(Math.abs),axes=abs[1]>.7?[0,2]:abs[0]>.7?[2,1]:[0,1],min=axes.map(k=>Math.min(...v.map(q=>q[k]))),max=axes.map(k=>Math.max(...v.map(q=>q[k])));for(const q of v){g.p.push(...q);g.n.push(...nn);g.uv.push((q[axes[0]]-min[0])/Math.max(.001,max[0]-min[0])*uvScale,(q[axes[1]]-min[1])/Math.max(.001,max[1]-min[1])*uvScale);}for(let i=1;i<v.length-1;i++)g.i.push(base,base+i,base+i+1);}
function box(mi,cx,cy,cz,sx,sy,sz){const x0=cx-sx/2,x1=cx+sx/2,y0=cy-sy/2,y1=cy+sy/2,z0=cz-sz/2,z1=cz+sz/2;face(mi,[[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]],[0,0,1],Math.max(.5,sx*.6));face(mi,[[x1,y0,z0],[x0,y0,z0],[x0,y1,z0],[x1,y1,z0]],[0,0,-1],Math.max(.5,sx*.6));face(mi,[[x1,y0,z1],[x1,y0,z0],[x1,y1,z0],[x1,y1,z1]],[1,0,0]);face(mi,[[x0,y0,z0],[x0,y0,z1],[x0,y1,z1],[x0,y1,z0]],[-1,0,0]);face(mi,[[x0,y1,z1],[x1,y1,z1],[x1,y1,z0],[x0,y1,z0]],[0,1,0]);face(mi,[[x0,y0,z0],[x1,y0,z0],[x1,y0,z1],[x0,y0,z1]],[0,-1,0]);}
function cylinderY(mi,x,y,z,r,h,segments=18){for(let i=0;i<segments;i++){const a=i/segments*Math.PI*2,b=(i+1)/segments*Math.PI*2;const p0=[x+Math.cos(a)*r,y-h/2,z+Math.sin(a)*r],p1=[x+Math.cos(b)*r,y-h/2,z+Math.sin(b)*r],p2=[x+Math.cos(b)*r,y+h/2,z+Math.sin(b)*r],p3=[x+Math.cos(a)*r,y+h/2,z+Math.sin(a)*r];face(mi,[p0,p1,p2,p3],[Math.cos(a)+Math.cos(b),0,Math.sin(a)+Math.sin(b)]);}face(mi,Array.from({length:segments},(_,i)=>[x+Math.cos(i/segments*Math.PI*2)*r,y+h/2,z+Math.sin(i/segments*Math.PI*2)*r]).reverse(),[0,1,0]);face(mi,Array.from({length:segments},(_,i)=>[x+Math.cos(i/segments*Math.PI*2)*r,y-h/2,z+Math.sin(i/segments*Math.PI*2)*r]),[0,-1,0]);}
const MARBLE=0,WOOD=1,VELVET=2,BRASS=3,GLASS=4,GLOW=5,STONE=6;

// Marble floor inset with a brass border and a dark stone centre medallion.
box(MARBLE,0,.045,0,8.1,.08,4.8);
for(const x of [-3.95,3.95])box(BRASS,x,.092,0,.035,.018,4.62);
for(const z of [-2.32,2.32])box(BRASS,0,.092,z,7.95,.018,.035);
box(STONE,0,.096,.12,2.3,.024,1.3);

// Reception desk: walnut body, recessed panels, stone counter and brass reveals.
box(WOOD,-.45,.56,-1.48,4.7,1.05,.92);
box(STONE,-.45,1.12,-1.48,4.95,.13,1.08);
for(let x=-2.05;x<=1.15;x+=.8){box(BRASS,x,.62,-.99,.035,.72,.025);box(WOOD,x,.62,-.972,.56,.66,.04);}
box(BRASS,-.45,.15,-.98,4.45,.08,.055);
box(STONE,-.45,1.22,-1.48,1.65,.08,1.1); // polished central desk inlay
// Discreet service screens and brass desk lamps.
for(const x of [-1.55,.55]){box(GLASS,x,1.48,-1.58,.48,.36,.055);box(WOOD,x,1.29,-1.57,.62,.045,.25);cylinderY(BRASS,x,1.37,-1.42,.035,.22,10);}

// Two club chairs with separate seat, cushion, back and curved-looking arms.
for(const x of [-2.45,2.45]){
  box(WOOD,x,.28,.82,1.42,.34,1.18);
  box(VELVET,x,.51,.82,1.36,.25,1.12);
  box(VELVET,x,.93,.28,1.36,.78,.26);
  box(VELVET,x-0.66,.66,.83,.18,.55,1.16);
  box(VELVET,x+0.66,.66,.83,.18,.55,1.16);
  for(const dx of [-.54,.54])for(const dz of [.38,1.26])cylinderY(BRASS,x+dx,.15,dz,.035,.26,10);
}
// Low walnut tables with marble tops, brass stems and circular bases.
for(const x of [-2.45,2.45]){box(MARBLE,x,.67,1.95,1.08,.12,.72);cylinderY(BRASS,x,.36,1.95,.09,.54,14);cylinderY(BRASS,x,.13,1.95,.36,.09,24);}
// A framed feature wall with repeated walnut flutes, brass ribs and smoked mirror panels.
box(WOOD,0,1.95,-2.32,7.8,3.05,.16);
for(let x=-3.6;x<=3.6;x+=.32){box(BRASS,x,1.95,-2.205,.025,2.72,.03);}
for(const x of [-2.95,0,2.95]){box(GLASS,x,2.0,-2.18,1.3,2.42,.025);box(BRASS,x,2.0,-2.15,1.38,2.5,.035);}
// Chandelier: suspended brass frame with rings, radial arms and opal bulbs.
cylinderY(BRASS,0,3.05,-.1,.055,.7,12);
for(const radius of [1.1,.62]){for(let i=0;i<24;i++){const a=i/24*Math.PI*2,x=Math.cos(a)*radius,z=-.1+Math.sin(a)*radius;cylinderY(BRASS,x,2.95,z,.025,.18,8);box(GLOW,x,2.82,z,.13,.13,.13);}}
for(const side of [-1,1]){cylinderY(BRASS,side*1.7,2.7,1.1,.055,.38,12);box(GLOW,side*1.7,2.48,1.1,.28,.08,.28);}
for(const side of [-1,1]){box(WOOD,side*3.65,1.55,-.15,.22,2.65,.22);box(BRASS,side*3.65,2.92,-.15,.34,.08,.34);}

// A pair of floor lanterns with warm opal inserts and brass collars.
for(const x of [-3.65,3.65]){cylinderY(BRASS,x,.72,1.82,.055,1.2,12);box(WOOD,x,1.34,1.82,.34,.55,.34);box(GLOW,x,1.36,1.82,.22,.39,.22);cylinderY(BRASS,x,.31,1.82,.22,.08,20);}

const binaryParts=[],bufferViews=[],accessors=[];let binaryLength=0;
function view(buffer,target){const pad=(4-binaryLength%4)%4;if(pad){binaryParts.push(Buffer.alloc(pad));binaryLength+=pad;}const i=bufferViews.length;bufferViews.push({buffer:0,byteOffset:binaryLength,byteLength:buffer.length,...(target?{target}:{})});binaryParts.push(buffer);binaryLength+=buffer.length;return i;}
function accessor(data,componentType,type,count,target,bounds=false){const bufferView=view(Buffer.from(data.buffer,data.byteOffset,data.byteLength),target),a={bufferView,componentType,type,count};if(bounds){const lanes=type==='VEC3'?3:type==='VEC2'?2:1,min=Array(lanes).fill(Infinity),max=Array(lanes).fill(-Infinity);for(let i=0;i<data.length;i+=lanes)for(let lane=0;lane<lanes;lane++){min[lane]=Math.min(min[lane],data[i+lane]);max[lane]=Math.max(max[lane],data[i+lane]);}a.min=min;a.max=max;}accessors.push(a);return accessors.length-1;}
const images=[],textures=[],materials=[];
for(let i=0;i<mats.length;i++){const map=maps(mats[i],131+i*17),add=(bytes,suffix)=>{const imageView=view(bytes),source=images.length;images.push({bufferView:imageView,mimeType:'image/png',name:mats[i].name+' '+suffix});const index=textures.length;textures.push({sampler:0,source,name:mats[i].kind+' '+suffix});return index;};const base=add(map.color,'albedo'),normal=add(map.normal,'normal'),mr=add(map.mr,'metallic-roughness');materials.push({name:mats[i].name,pbrMetallicRoughness:{baseColorTexture:{index:base},metallicFactor:mats[i].metal,roughnessFactor:mats[i].rough,metallicRoughnessTexture:{index:mr}},normalTexture:{index:normal,scale:.65},...(mats[i].emissive?{emissiveFactor:mats[i].emissive}:{}),doubleSided:true});}
const meshes=[];
for(let i=0;i<geos.length;i++){const g=geos[i];if(!g.i.length)continue;const p=new Float32Array(g.p),n=new Float32Array(g.n),uv=new Float32Array(g.uv),idx=new Uint32Array(g.i),pa=accessor(p,5126,'VEC3',p.length/3,34962,true),na=accessor(n,5126,'VEC3',n.length/3,34962),ua=accessor(uv,5126,'VEC2',uv.length/2,34962),ia=accessor(idx,5125,'SCALAR',idx.length,34963);meshes.push({name:mats[i].name,primitives:[{attributes:{POSITION:pa,NORMAL:na,TEXCOORD_0:ua},indices:ia,material:i,mode:4}]});}
const binary=Buffer.concat(binaryParts),gltf={asset:{version:'2.0',generator:'Project Atlas Original Luxury Hotel Lobby Asset Generator'},scene:0,scenes:[{name:'London Luxury Hotel Lobby',nodes:[0]}],nodes:[{name:'London Luxury Hotel Lobby',children:meshes.map((_,i)=>i+1),extras:{category:'interior-hotel-lobby',origin:'original-project-procedural-asset',dimensionsMeters:[8.1,3.45,4.8]}},...meshes.map((mesh,i)=>({name:mesh.name,mesh:i}))],meshes,materials,textures,images,samplers:[{magFilter:9729,minFilter:9987,wrapS:10497,wrapT:10497}],accessors,bufferViews,buffers:[{byteLength:binary.length}]};
const json=Buffer.from(JSON.stringify(gltf)),jp=(4-json.length%4)%4,bp=(4-binary.length%4)%4,jchunk=Buffer.concat([json,Buffer.alloc(jp,0x20)]),bchunk=Buffer.concat([binary,Buffer.alloc(bp)]),total=12+8+jchunk.length+8+bchunk.length,header=Buffer.alloc(12);header.writeUInt32LE(0x46546c67,0);header.writeUInt32LE(2,4);header.writeUInt32LE(total,8);const jh=Buffer.alloc(8);jh.writeUInt32LE(jchunk.length,0);jh.writeUInt32LE(0x4e4f534a,4);const bh=Buffer.alloc(8);bh.writeUInt32LE(bchunk.length,0);bh.writeUInt32LE(0x004e4942,4);fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,Buffer.concat([header,jh,jchunk,bh,bchunk]));console.log('Generated '+output+' ('+fs.statSync(output).size+' bytes, '+meshes.length+' PBR mesh groups).');
