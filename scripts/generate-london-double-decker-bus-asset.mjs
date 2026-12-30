import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const output=path.join(root,'public','models','project-atlas-london-double-decker-bus.glb');
const SIZE=128;
const materials=[
 {name:'Heritage London transit red enamel',base:[148,20,27],kind:'paint',rough:.27,metal:.48},
 {name:'Laminated blue-black passenger glass',base:[19,34,43],kind:'glass',rough:.13,metal:.22},
 {name:'Warm cream lower belt and roof trim',base:[218,204,173],kind:'cream',rough:.38,metal:.06},
 {name:'Brushed aluminium handrails and trim',base:[161,169,169],kind:'metal',rough:.25,metal:.84},
 {name:'Heavy-duty black transit rubber',base:[18,20,22],kind:'rubber',rough:.9,metal:.01},
 {name:'Graphite passenger seating',base:[52,58,61],kind:'fabric',rough:.94,metal:0},
 {name:'Warm interior and exterior LED lenses',base:[247,220,169],kind:'lamp',rough:.2,metal:.04,emissive:[.65,.42,.17]},
];
const geo=materials.map(()=>({p:[],n:[],uv:[],i:[]}));
function crc32(d){let c=0xffffffff;for(const b of d){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^(0xedb88320&-(c&1));}return(c^0xffffffff)>>>0;}
function pngChunk(t,d){const b=Buffer.from(t),l=Buffer.alloc(4),c=Buffer.alloc(4);l.writeUInt32BE(d.length);c.writeUInt32BE(crc32(Buffer.concat([b,d])));return Buffer.concat([l,b,d,c]);}
function png(rgba){const raw=Buffer.alloc((SIZE*4+1)*SIZE);for(let y=0;y<SIZE;y++){const at=y*(SIZE*4+1);raw[at]=0;Buffer.from(rgba.buffer,rgba.byteOffset+y*SIZE*4,SIZE*4).copy(raw,at+1);}const h=Buffer.alloc(13);h.writeUInt32BE(SIZE,0);h.writeUInt32BE(SIZE,4);h[8]=8;h[9]=6;return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),pngChunk('IHDR',h),pngChunk('IDAT',deflateSync(raw,{level:8})),pngChunk('IEND',Buffer.alloc(0))]);}
function hash(x,y,s){let v=Math.imul(x+s*19,374761393)+Math.imul(y+s*31,668265263);v=Math.imul(v^(v>>>13),1274126177);return((v^(v>>>16))>>>0)/4294967295;}
function makeMaps(m,seed){const color=new Uint8Array(SIZE*SIZE*4),mr=new Uint8Array(SIZE*SIZE*4),h=new Float32Array(SIZE*SIZE);for(let y=0;y<SIZE;y++)for(let x=0;x<SIZE;x++){const p=(y*SIZE+x)*4;let n=(hash(x,y,seed)-.5)*5;if(m.kind==='paint')n+=Math.sin(x*.16+Math.sin(y*.035)*2)*2.2;if(m.kind==='metal')n+=Math.sin((x+y)*.13)*3;if(m.kind==='rubber')n+=Math.sin(y*.34+Math.sin(x*.08)*1.8)*6;if(m.kind==='fabric')n+=Math.sin(x*.31)*1.4+Math.sin(y*.31)*1.4;for(let c=0;c<3;c++)color[p+c]=Math.max(0,Math.min(255,Math.round(m.base[c]+n*(c===0?1:c===1?.97:.94))));color[p+3]=255;mr[p]=255;mr[p+1]=Math.round(m.rough*255);mr[p+2]=Math.round(m.metal*255);mr[p+3]=255;h[y*SIZE+x]=.5+n/190;}const normal=new Uint8Array(SIZE*SIZE*4);for(let y=0;y<SIZE;y++)for(let x=0;x<SIZE;x++){const l=h[y*SIZE+(x+SIZE-1)%SIZE],r=h[y*SIZE+(x+1)%SIZE],u=h[((y+SIZE-1)%SIZE)*SIZE+x],d=h[((y+1)%SIZE)*SIZE+x],nx=-(r-l)*3,ny=-(d-u)*3,inv=1/Math.hypot(nx,ny,1),p=(y*SIZE+x)*4;normal[p]=Math.round((nx*inv*.5+.5)*255);normal[p+1]=Math.round((ny*inv*.5+.5)*255);normal[p+2]=Math.round((inv*.5+.5)*255);normal[p+3]=255;}return{color:png(color),normal:png(normal),mr:png(mr)};}
function face(mi,v,n,scale=1){const g=geo[mi],base=g.p.length/3,len=Math.hypot(...n)||1,nn=n.map(x=>x/len),a=nn.map(Math.abs),axes=a[1]>.7?[0,2]:a[0]>.7?[2,1]:[0,1],min=axes.map(k=>Math.min(...v.map(q=>q[k]))),max=axes.map(k=>Math.max(...v.map(q=>q[k])));for(const q of v){g.p.push(...q);g.n.push(...nn);g.uv.push((q[axes[0]]-min[0])/Math.max(.001,max[0]-min[0])*scale,(q[axes[1]]-min[1])/Math.max(.001,max[1]-min[1])*scale);}for(let i=1;i<v.length-1;i++)g.i.push(base,base+i,base+i+1);}
function box(mi,x,y,z,sx,sy,sz){const x0=x-sx/2,x1=x+sx/2,y0=y-sy/2,y1=y+sy/2,z0=z-sz/2,z1=z+sz/2;face(mi,[[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]],[0,0,1]);face(mi,[[x1,y0,z0],[x0,y0,z0],[x0,y1,z0],[x1,y1,z0]],[0,0,-1]);face(mi,[[x1,y0,z1],[x1,y0,z0],[x1,y1,z0],[x1,y1,z1]],[1,0,0]);face(mi,[[x0,y0,z0],[x0,y0,z1],[x0,y1,z1],[x0,y1,z0]],[-1,0,0]);face(mi,[[x0,y1,z1],[x1,y1,z1],[x1,y1,z0],[x0,y1,z0]],[0,1,0]);face(mi,[[x0,y0,z0],[x1,y0,z0],[x1,y0,z1],[x0,y0,z1]],[0,-1,0]);}
function cylinderX(mi,x,y,z,r,depth,n=28){const x0=x-depth/2,x1=x+depth/2;for(let i=0;i<n;i++){const a=i/n*Math.PI*2,b=(i+1)/n*Math.PI*2,y0=y+Math.cos(a)*r,z0=z+Math.sin(a)*r,y1=y+Math.cos(b)*r,z1=z+Math.sin(b)*r;face(mi,[[x0,y0,z0],[x1,y0,z0],[x1,y1,z1],[x0,y1,z1]],[0,Math.cos(a)+Math.cos(b),Math.sin(a)+Math.sin(b)]);}face(mi,Array.from({length:n},(_,i)=>[x0,y+Math.cos(i/n*Math.PI*2)*r,z+Math.sin(i/n*Math.PI*2)*r]).reverse(),[-1,0,0]);face(mi,Array.from({length:n},(_,i)=>[x1,y+Math.cos(i/n*Math.PI*2)*r,z+Math.sin(i/n*Math.PI*2)*r]),[1,0,0]);}
function cylinderY(mi,x,y,z,r,h,n=16){for(let i=0;i<n;i++){const a=i/n*Math.PI*2,b=(i+1)/n*Math.PI*2;face(mi,[[x+Math.cos(a)*r,y-h/2,z+Math.sin(a)*r],[x+Math.cos(b)*r,y-h/2,z+Math.sin(b)*r],[x+Math.cos(b)*r,y+h/2,z+Math.sin(b)*r],[x+Math.cos(a)*r,y+h/2,z+Math.sin(a)*r]],[Math.cos(a)+Math.cos(b),0,Math.sin(a)+Math.sin(b)]);}face(mi,Array.from({length:n},(_,i)=>[x+Math.cos(i/n*Math.PI*2)*r,y+h/2,z+Math.sin(i/n*Math.PI*2)*r]).reverse(),[0,1,0]);face(mi,Array.from({length:n},(_,i)=>[x+Math.cos(i/n*Math.PI*2)*r,y-h/2,z+Math.sin(i/n*Math.PI*2)*r]),[0,-1,0]);}
const RED=0,GLASS=1,CREAM=2,METAL=3,RUBBER=4,FABRIC=5,LAMP=6;
// Chassis and two-level body: the forward direction is +Z, matching the London route controller.
box(RED,0,1.36,0,2.45,1.48,11.45);
box(RED,0,3.02,-.04,2.42,1.35,10.8);
box(CREAM,0,2.14,-.02,2.49,.16,11.48);
box(CREAM,0,3.73,-.04,2.45,.12,10.9);
box(RED,0,4.02,-.04,2.4,.28,10.7);
box(RED,0,.55,-.02,2.5,.42,11.6);
box(METAL,0,.32,-.02,2.43,.08,11.35);
// Lower and upper-deck windows: dark continuous glazing with painted window pillars.
for(const side of [-1,1]){
  const x=side*1.235;
  for(const floor of [0,1]){
    const y=floor===0?1.48:3.11;
    const z0=-4.72,z1=4.72;
    box(GLASS,x,y,(z0+z1)/2,.045,.79,z1-z0);
    for(let k=0;k<8;k++){const z=-4.22+k*1.2;box(RED,side*1.257,y,z,.07,.86,.095);}
    box(RED,side*1.258,y-.49,0,.075,.07,9.65);
    box(RED,side*1.258,y+.49,0,.075,.07,9.65);
  }
  // Door panels, lower-deck access steps and silver handrails.
  box(GLASS,side*1.255,1.48,4.95,.045,1.48,1.05);
  box(RED,side*1.29,1.48,4.95,.07,1.55,.085);
  box(METAL,side*1.32,.83,4.95,.025,.045,1.0);
  for(let level=0;level<3;level++)box(METAL,side*1.34,.42+level*.22,4.95,.025,.035,.94);
  // Mirrors, side marker lights and thin lower trim.
  box(RED,side*1.34,2.05,5.35,.2,.24,.36);
  box(GLASS,side*1.4,2.05,5.38,.08,.13,.2);
  box(CREAM,side*1.255,.79,0,.05,.06,10.8);
}
// Front destination header, windscreen panes, lower saloon windscreen, grille and lamps.
box(GLASS,0,3.34,5.43,1.78,.74,.055);
box(RED,0,3.83,5.43,2.22,.12,.13);
box(CREAM,0,4.02,5.4,2.08,.12,.18);
box(GLASS,0,2.08,5.78,2.02,1.08,.05);
box(RED,0,2.63,5.79,2.3,.13,.12);
box(CREAM,0,.95,5.79,2.22,.13,.14);
box(RED,0,.62,5.83,1.95,.45,.12);
box(METAL,0,.66,5.92,.88,.22,.025);
for(let i=0;i<4;i++)box(RED,-.32+i*.21,.66,5.95,.035,.13,.02);
for(const x of [-.88,.88]){box(LAMP,x,1.02,5.84,.24,.2,.06);box(METAL,x,1.02,5.88,.29,.25,.035);box(LAMP,x,2.88,5.59,.16,.1,.035);box(GLASS,x,2.88,5.62,.19,.13,.025);}
// Rear glazing and lamp clusters.
box(GLASS,0,3.34,-5.43,1.82,.74,.05);
box(GLASS,0,2.08,-5.78,2.0,1.02,.05);
for(const x of [-.92,.92]){box(LAMP,x,.98,-5.83,.18,.38,.06);box(RED,x,.98,-5.86,.26,.47,.04);}
// Wheel assemblies at four corners, with multi-piece alloy hubs and dark tyres.
for(const side of [-1,1])for(const z of [-3.72,3.72]){
  cylinderX(RUBBER,side*1.13,.62,z,.53,.34,36);
  cylinderX(METAL,side*1.325,.62,z,.31,.045,32);
  cylinderX(RED,side*1.353,.62,z,.12,.05,20);
  for(let spoke=0;spoke<8;spoke++){const a=spoke/8*Math.PI*2;box(METAL,side*1.37,.62+Math.cos(a)*.2,z+Math.sin(a)*.2,.028,.06,.2);}
}
// Interior floor strips, paired passenger seats on each deck, poles and stair landing.
box(CREAM,0,.72,0,1.95,.08,10.4);
box(CREAM,0,2.24,0,1.95,.08,10.3);
for(const floor of [0,1]){
  const y=floor===0?1.05:2.57;
  for(const z of [-3.9,-2.5,-1.1,.3,1.7,3.1]){
    for(const side of [-1,1]){
      box(FABRIC,side*.66,y,z,.5,.17,.72);
      box(FABRIC,side*.66,y+.36,z-.2,.5,.58,.14);
      for(const dx of [-.18,.18])cylinderY(METAL,side*.66+dx,y-.11,z,.025,.24,8);
    }
  }
  for(const x of [-.88,.88])for(const z of [-4.2,-1.4,1.3,4.2])cylinderY(METAL,x, y+.44,z,.025,.86,10);
  for(let z=-4;z<=4;z+=1)cylinderY(METAL,0,y+.73,z,.018,.16,8);
}
// Iconic curved stairwell volume and a visible upper-deck staircase, not gameplay collision geometry.
for(let step=0;step<8;step++)box(RED,-.25+step*.075,1.0+step*.17,4.25-step*.32,.58,.12,.46);
box(METAL,.05,1.72,3.15,.035,1.08,.05);
for(let z=3.0;z<4.4;z+=.22)cylinderY(METAL,.32,1.74,z,.018,.9,8);
// Roof ventilation housings, destination board casing, and continuous chrome bumpers.
for(const x of [-.88,.88]){box(RED,x,4.2,-2.5,.32,.12,2.2);box(METAL,x,4.27,-2.5,.24,.025,1.95);}
box(RED,0,4.18,4.95,1.36,.18,.22);
box(CREAM,0,4.27,4.95,1.04,.06,.16);

const binaryParts=[],bufferViews=[],accessors=[];let binaryLength=0;
function addView(bytes,target){const pad=(4-binaryLength%4)%4;if(pad){binaryParts.push(Buffer.alloc(pad));binaryLength+=pad;}const i=bufferViews.length;bufferViews.push({buffer:0,byteOffset:binaryLength,byteLength:bytes.length,...(target?{target}:{})});binaryParts.push(bytes);binaryLength+=bytes.length;return i;}
function addAccessor(data,componentType,type,count,target,bounds=false){const view=addView(Buffer.from(data.buffer,data.byteOffset,data.byteLength),target),a={bufferView:view,componentType,type,count};if(bounds){const lanes=type==='VEC3'?3:type==='VEC2'?2:1,min=Array(lanes).fill(Infinity),max=Array(lanes).fill(-Infinity);for(let i=0;i<data.length;i+=lanes)for(let j=0;j<lanes;j++){min[j]=Math.min(min[j],data[i+j]);max[j]=Math.max(max[j],data[i+j]);}a.min=min;a.max=max;}accessors.push(a);return accessors.length-1;}
const images=[],textures=[],gltfMaterials=[];
for(let i=0;i<materials.length;i++){const maps=makeMaps(materials[i],201+i*17),addTexture=(bytes,label)=>{const view=addView(bytes),source=images.length;images.push({bufferView:view,mimeType:'image/png',name:materials[i].name+' '+label});const index=textures.length;textures.push({sampler:0,source,name:materials[i].kind+' '+label});return index;};const color=addTexture(maps.color,'albedo'),normal=addTexture(maps.normal,'normal'),mr=addTexture(maps.mr,'metallic-roughness');gltfMaterials.push({name:materials[i].name,pbrMetallicRoughness:{baseColorTexture:{index:color},metallicFactor:materials[i].metal,roughnessFactor:materials[i].rough,metallicRoughnessTexture:{index:mr}},normalTexture:{index:normal,scale:.72},...(materials[i].emissive?{emissiveFactor:materials[i].emissive}:{}),doubleSided:true});}
const meshes=[];for(let i=0;i<geo.length;i++){const g=geo[i];if(!g.i.length)continue;const p=new Float32Array(g.p),n=new Float32Array(g.n),uv=new Float32Array(g.uv),idx=new Uint32Array(g.i),pa=addAccessor(p,5126,'VEC3',p.length/3,34962,true),na=addAccessor(n,5126,'VEC3',n.length/3,34962),ua=addAccessor(uv,5126,'VEC2',uv.length/2,34962),ia=addAccessor(idx,5125,'SCALAR',idx.length,34963);meshes.push({name:materials[i].name,primitives:[{attributes:{POSITION:pa,NORMAL:na,TEXCOORD_0:ua},indices:ia,material:i,mode:4}]});}
const binary=Buffer.concat(binaryParts),gltf={asset:{version:'2.0',generator:'Project Atlas Original London Double-Decker Bus Generator'},scene:0,scenes:[{name:'Project Atlas London Double-Decker',nodes:[0]}],nodes:[{name:'Project Atlas London Double-Decker',children:meshes.map((_,i)=>i+1),extras:{category:'london-double-decker-bus',origin:'original-project-procedural-asset',forwardAxis:'+Z',dimensionsMeters:[2.55,4.35,11.7],twoPassengerDecks:true}},...meshes.map((m,i)=>({name:m.name,mesh:i}))],meshes,materials:gltfMaterials,textures,images,samplers:[{magFilter:9729,minFilter:9987,wrapS:10497,wrapT:10497}],accessors,bufferViews,buffers:[{byteLength:binary.length}]};
const json=Buffer.from(JSON.stringify(gltf)),jp=(4-json.length%4)%4,bp=(4-binary.length%4)%4,jchunk=Buffer.concat([json,Buffer.alloc(jp,0x20)]),bchunk=Buffer.concat([binary,Buffer.alloc(bp)]),total=12+8+jchunk.length+8+bchunk.length,header=Buffer.alloc(12);header.writeUInt32LE(0x46546c67,0);header.writeUInt32LE(2,4);header.writeUInt32LE(total,8);const jh=Buffer.alloc(8);jh.writeUInt32LE(jchunk.length,0);jh.writeUInt32LE(0x4e4f534a,4);const bh=Buffer.alloc(8);bh.writeUInt32LE(bchunk.length,0);bh.writeUInt32LE(0x004e4942,4);fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,Buffer.concat([header,jh,jchunk,bh,bchunk]));console.log('Generated '+output+' ('+fs.statSync(output).size+' bytes, '+meshes.length+' PBR groups).');
