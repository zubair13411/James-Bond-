import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const output=path.join(root,'public','models','london-elizabeth-tower.glb');
const size=128;
const mats=[
 {name:'Portland limestone',base:[184,174,154],kind:'stone',rough:.89,metal:.01},
 {name:'Pale carved stone',base:[208,198,176],kind:'stone',rough:.86,metal:.01},
 {name:'Clock dial enamel',base:[222,218,203],kind:'smooth',rough:.35,metal:.05},
 {name:'Aged bronze and gilding',base:[160,122,61],kind:'metal',rough:.28,metal:.84},
 {name:'Dark slate roof',base:[53,61,68],kind:'slate',rough:.82,metal:.14},
 {name:'Belfry shadow glass',base:[20,29,35],kind:'glass',rough:.2,metal:.22}
];
const geos=mats.map(()=>({p:[],n:[],uv:[],i:[]}));
function crc32(data){let c=0xffffffff;for(const b of data){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^(0xedb88320&-(c&1));}return(c^0xffffffff)>>>0;}
function chunk(t,d){const tb=Buffer.from(t),l=Buffer.alloc(4),c=Buffer.alloc(4);l.writeUInt32BE(d.length);c.writeUInt32BE(crc32(Buffer.concat([tb,d])));return Buffer.concat([l,tb,d,c]);}
function png(data){const raw=Buffer.alloc((size*4+1)*size);for(let y=0;y<size;y++){const at=y*(size*4+1);raw[at]=0;Buffer.from(data.buffer,data.byteOffset+y*size*4,size*4).copy(raw,at+1);}const h=Buffer.alloc(13);h.writeUInt32BE(size,0);h.writeUInt32BE(size,4);h[8]=8;h[9]=6;return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',h),chunk('IDAT',deflateSync(raw,{level:8})),chunk('IEND',Buffer.alloc(0))]);}
function rand(x,y,s){let v=Math.imul(x+s*17,374761393)+Math.imul(y+s*31,668265263);v=Math.imul(v^(v>>>13),1274126177);return((v^(v>>>16))>>>0)/4294967295;}
function maps(m,seed){const a=new Uint8Array(size*size*4),mr=new Uint8Array(size*size*4),height=new Float32Array(size*size);for(let y=0;y<size;y++)for(let x=0;x<size;x++){const p=(y*size+x)*4;let shade=(rand(x,y,seed)-.5)*12,bump=.5;if(m.kind==='stone'){const bw=40,bh=28,row=Math.floor(y/bh),off=row%2?bw/2:0,localX=(x+off)%bw,mortar=localX<2||y%bh<2;shade=mortar?-32+(rand(x,y,seed+9)-.5)*7:(rand(Math.floor((x+off)/bw),row,seed+13)-.5)*18+(rand(x,y,seed+17)-.5)*7;bump=mortar?.26:.61+rand(x,y,seed+23)*.12;}if(m.kind==='slate'){const seam=y%22<2||((x+Math.floor(y/22)%2*19)%54)<2;shade+=seam?-25:(rand(x,y,seed+11)-.5)*7;bump=seam?.24:.57;}if(m.kind==='smooth'){shade=(rand(x,y,seed+27)-.5)*2;bump=.5;}if(m.kind==='metal'){shade+=Math.sin((x+y)*.07)*2.5;bump=.5;}if(m.kind==='glass'){shade+=Math.sin(y*.04+x*.015)*4;bump=.5;}for(let k=0;k<3;k++)a[p+k]=Math.max(0,Math.min(255,Math.round(m.base[k]+shade*(k===0?1:k===1?.97:.93))));a[p+3]=255;mr[p]=255;mr[p+1]=Math.round(m.rough*255);mr[p+2]=Math.round(m.metal*255);mr[p+3]=255;height[y*size+x]=bump;}const n=new Uint8Array(size*size*4);for(let y=0;y<size;y++)for(let x=0;x<size;x++){const l=height[y*size+(x+size-1)%size],r=height[y*size+(x+1)%size],u=height[((y+size-1)%size)*size+x],d=height[((y+1)%size)*size+x],nx=-(r-l)*3.3,ny=-(d-u)*3.3,inv=1/Math.hypot(nx,ny,1),p=(y*size+x)*4;n[p]=Math.round((nx*inv*.5+.5)*255);n[p+1]=Math.round((ny*inv*.5+.5)*255);n[p+2]=Math.round((inv*.5+.5)*255);n[p+3]=255;}return{a:png(a),n:png(n),mr:png(mr)};}
function face(m,v,n){const g=geos[m],base=g.p.length/3,l=Math.hypot(...n)||1,nn=n.map(x=>x/l),abs=nn.map(Math.abs),axes=abs[1]>=abs[0]&&abs[1]>=abs[2]?[0,2]:abs[0]>=abs[2]?[2,1]:[0,1],min=axes.map(k=>Math.min(...v.map(x=>x[k]))),max=axes.map(k=>Math.max(...v.map(x=>x[k])));for(const x of v){g.p.push(...x);g.n.push(...nn);g.uv.push((x[axes[0]]-min[0])/Math.max(.0001,max[0]-min[0])*2,(x[axes[1]]-min[1])/Math.max(.0001,max[1]-min[1])*2);}for(let i=1;i<v.length-1;i++)g.i.push(base,base+i,base+i+1);}
function box(m,x,y,z,sx,sy,sz){const x0=x-sx/2,x1=x+sx/2,y0=y-sy/2,y1=y+sy/2,z0=z-sz/2,z1=z+sz/2;face(m,[[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]],[0,0,1]);face(m,[[x1,y0,z0],[x0,y0,z0],[x0,y1,z0],[x1,y1,z0]],[0,0,-1]);face(m,[[x1,y0,z1],[x1,y0,z0],[x1,y1,z0],[x1,y1,z1]],[1,0,0]);face(m,[[x0,y0,z0],[x0,y0,z1],[x0,y1,z1],[x0,y1,z0]],[-1,0,0]);face(m,[[x0,y1,z1],[x1,y1,z1],[x1,y1,z0],[x0,y1,z0]],[0,1,0]);face(m,[[x0,y0,z0],[x1,y0,z0],[x1,y0,z1],[x0,y0,z1]],[0,-1,0]);}
function cylinderY(m,x,y,z,r,h,segs=16){for(let i=0;i<segs;i++){const a=i/segs*Math.PI*2,b=(i+1)/segs*Math.PI*2,p0=[x+Math.cos(a)*r,y-h/2,z+Math.sin(a)*r],p1=[x+Math.cos(b)*r,y-h/2,z+Math.sin(b)*r],p2=[x+Math.cos(b)*r,y+h/2,z+Math.sin(b)*r],p3=[x+Math.cos(a)*r,y+h/2,z+Math.sin(a)*r],nx=Math.cos(a)+Math.cos(b),nz=Math.sin(a)+Math.sin(b),l=Math.hypot(nx,nz)||1;face(m,[p0,p1,p2,p3],[nx/l,0,nz/l]);}face(m,Array.from({length:segs},(_,i)=>[x+Math.cos(i/segs*Math.PI*2)*r,y+h/2,z+Math.sin(i/segs*Math.PI*2)*r]).reverse(),[0,1,0]);face(m,Array.from({length:segs},(_,i)=>[x+Math.cos(i/segs*Math.PI*2)*r,y-h/2,z+Math.sin(i/segs*Math.PI*2)*r]),[0,-1,0]);}
function cylinderZ(m,x,y,z,r,depth,segs=48){for(let i=0;i<segs;i++){const a=i/segs*Math.PI*2,b=(i+1)/segs*Math.PI*2,p0=[x+Math.cos(a)*r,y+Math.sin(a)*r,z-depth/2],p1=[x+Math.cos(b)*r,y+Math.sin(b)*r,z-depth/2],p2=[x+Math.cos(b)*r,y+Math.sin(b)*r,z+depth/2],p3=[x+Math.cos(a)*r,y+Math.sin(a)*r,z+depth/2],nx=Math.cos(a)+Math.cos(b),ny=Math.sin(a)+Math.sin(b),l=Math.hypot(nx,ny)||1;face(m,[p0,p1,p2,p3],[nx/l,ny/l,0]);}const circle=(zz,rev)=>Array.from({length:segs},(_,i)=>{const k=rev?segs-1-i:i,a=k/segs*Math.PI*2;return[x+Math.cos(a)*r,y+Math.sin(a)*r,zz];});face(m,circle(z+depth/2,true),[0,0,1]);face(m,circle(z-depth/2,false),[0,0,-1]);}
function cylinderX(m,x,y,z,r,depth,segs=48){for(let i=0;i<segs;i++){const a=i/segs*Math.PI*2,b=(i+1)/segs*Math.PI*2,p0=[x-depth/2,y+Math.cos(a)*r,z+Math.sin(a)*r],p1=[x-depth/2,y+Math.cos(b)*r,z+Math.sin(b)*r],p2=[x+depth/2,y+Math.cos(b)*r,z+Math.sin(b)*r],p3=[x+depth/2,y+Math.cos(a)*r,z+Math.sin(a)*r],ny=Math.cos(a)+Math.cos(b),nz=Math.sin(a)+Math.sin(b),l=Math.hypot(ny,nz)||1;face(m,[p0,p1,p2,p3],[0,ny/l,nz/l]);}const circle=(xx,rev)=>Array.from({length:segs},(_,i)=>{const k=rev?segs-1-i:i,a=k/segs*Math.PI*2;return[xx,y+Math.cos(a)*r,z+Math.sin(a)*r];});face(m,circle(x+depth/2,true),[1,0,0]);face(m,circle(x-depth/2,false),[-1,0,0]);}
function beamXY(m,x,y,z,x2,y2,t){const dx=x2-x,dy=y2-y,len=Math.hypot(dx,dy)||1,nx=-dy/len*t/2,ny=dx/len*t/2;face(m,[[x+nx,y+ny,z],[x-nx,y-ny,z],[x2-nx,y2-ny,z],[x2+nx,y2+ny,z]],[0,0,1]);}

function beamYZ(m,x,y,z,y2,z2,t){const dy=y2-y,dz=z2-z,len=Math.hypot(dy,dz)||1,ny=-dz/len*t/2,nz=dy/len*t/2;face(m,[[x,y+ny,z+nz],[x,y-ny,z-nz],[x,y2-ny,z2-nz],[x,y2+ny,z2+nz]],[1,0,0]);}
const STONE=0,PALE=1,DIAL=2,BRONZE=3,SLATE=4,GLASS=5;
// Broad plinth, stepped lower storeys and the tall square shaft.
box(STONE,0,1.6,0,17.2,3.2,17.2);
box(PALE,0,3.45,0,15.8,.55,15.8);
box(STONE,0,8.0,0,14.2,8.6,14.2);
box(PALE,0,12.5,0,14.8,.52,14.8);
box(STONE,0,34.1,0,12.6,42.7,12.6);
box(PALE,0,56.2,0,13.4,1.45,13.4);
box(STONE,0,58.2,0,14.1,2.0,14.1);
box(PALE,0,60.3,0,13.4,1.0,13.4);
// Tall narrow shaft windows on all four faces.
for(const side of [-1,1])for(let y=17;y<=51;y+=5.7)for(const x of [-3.8,-1.9,0,1.9,3.8]){
 if(side>0){box(GLASS,x,y,6.36,.48,2.05,.08);box(PALE,x,y-1.15,6.4,.7,.16,.22);box(PALE,x,y+1.15,6.4,.7,.16,.22);}
 else{box(GLASS,x,y,-6.36,.48,2.05,.08);box(PALE,x,y-1.15,-6.4,.7,.16,.22);box(PALE,x,y+1.15,-6.4,.7,.16,.22);}
}
for(const side of [-1,1])for(let y=17;y<=51;y+=5.7)for(const z of [-3.8,-1.9,0,1.9,3.8]){
 box(GLASS,side*6.36,y,z,.08,2.05,.48);
 box(PALE,side*6.4,y-1.15,z,.22,.16,.7);
 box(PALE,side*6.4,y+1.15,z,.22,.16,.7);
}
// Four monumental clock faces at the upper belfry level.
const clockY=68.5;
for(const side of [-1,1]){
 const frontZ=side*7.19;
 cylinderZ(PALE,0,clockY,frontZ,.4,.1);
 cylinderZ(BRONZE,0,clockY,frontZ+side*.08,4.35,.18);
 cylinderZ(DIAL,0,clockY,frontZ+side*.19,3.98,.1);
 cylinderZ(BRONZE,0,clockY,frontZ+side*.275,3.18,.035,96);
 for(let i=0;i<60;i++){
  const a=i/60*Math.PI*2,major=i%5===0;
  const outer=major?3.64:3.58,inner=major?3.27:3.43;
  beamXY(BRONZE,Math.sin(a)*outer,clockY+Math.cos(a)*outer,frontZ+side*.29,
    Math.sin(a)*inner,clockY+Math.cos(a)*inner,major?.105:.045);
 }
 beamXY(BRONZE,0,clockY,frontZ+side*.28,0,clockY+2.05,0.19);
 beamXY(BRONZE,0,clockY,frontZ+side*.29,Math.sin(Math.PI*.58)*2.55,clockY+Math.cos(Math.PI*.58)*2.55,0.14);
 cylinderZ(BRONZE,0,clockY,frontZ+side*.34,.23,.16,24);
}
for(const side of [-1,1]){
 const frontX=side*7.19;
 cylinderX(PALE,frontX,clockY,0,.4,.1);
 cylinderX(BRONZE,frontX+side*.08,clockY,0,4.35,.18);
 cylinderX(DIAL,frontX+side*.19,clockY,0,3.98,.1);
 cylinderX(BRONZE,frontX+side*.275,clockY,0,3.18,.035,96);
 for(let i=0;i<60;i++){
  const a=i/60*Math.PI*2,major=i%5===0;
  const outer=major?3.64:3.58,inner=major?3.27:3.43;
  beamYZ(BRONZE,frontX+side*.29,clockY+Math.cos(a)*outer,Math.sin(a)*outer,
    clockY+Math.cos(a)*inner,Math.sin(a)*inner,major?.105:.045);
 }
 beamYZ(BRONZE,frontX+side*.28,clockY,0,clockY+2.0,0,0.18);
 beamYZ(BRONZE,frontX+side*.29,clockY,0,clockY+Math.cos(Math.PI*.58)*2.55,Math.sin(Math.PI*.58)*2.55,0.14);
}
// Belfry openings, colonnettes, arched-looking lintels and upper parapets.
box(STONE,0,75.3,0,14.2,2.0,14.2);
box(PALE,0,76.5,0,15.2,.55,15.2);
for(const side of [-1,1])for(const off of [-4.2,-1.4,1.4,4.2]){
 box(GLASS,off,80.8,side*7.64,1.25,5.6,.08);
 cylinderY(BRONZE,off-0.85,80.8,side*7.62,.09,5.9,10);
 cylinderY(BRONZE,off+0.85,80.8,side*7.62,.09,5.9,10);
 box(PALE,off,83.8,side*7.6,2.0,.35,.38);
}
for(const side of [-1,1])for(const off of [-4.2,-1.4,1.4,4.2]){
 box(GLASS,side*7.64,80.8,off,.08,5.6,1.25);
 cylinderY(BRONZE,side*7.62,80.8,off-.85,.09,5.9,10);
 cylinderY(BRONZE,side*7.62,80.8,off+.85,.09,5.9,10);
 box(PALE,side*7.6,83.8,off, .38,.35,2.0);
}
box(STONE,0,84.5,0,15.6,1.3,15.6);
box(PALE,0,85.35,0,16.4,.45,16.4);
box(SLATE,0,87.6,0,15.2,4.0,15.2);
for(const x of [-6.4,6.4])for(const z of [-6.4,6.4]){
 box(STONE,x,90.1,z,2.0,1.4,2.0);
 cylinderY(BRONZE,x,92,z,.28,3.6,16);
 cylinderY(BRONZE,x,94,z,.12,1.0,12);
}
box(SLATE,0,92.2,0,10.8,7.2,10.8);
box(PALE,0,95.7,0,8.2,.55,8.2);
cylinderY(BRONZE,0,97.3,0,.2,2.8,20);
cylinderY(BRONZE,0,98.9,0,.09,.7,16);

// GLB packaging with embedded tiled PBR maps.
const parts=[],views=[],accessors=[];let offset=0;
function append(data,target){const pad=(4-offset%4)%4;if(pad){parts.push(Buffer.alloc(pad));offset+=pad;}const i=views.length;views.push({buffer:0,byteOffset:offset,byteLength:data.length,...(target?{target}:{})});parts.push(data);offset+=data.length;return i;}
function acc(data,componentType,type,count,target,bounds=false){const view=append(Buffer.from(data.buffer,data.byteOffset,data.byteLength),target),a={bufferView:view,componentType,type,count};if(bounds){const len=type==='VEC3'?3:type==='VEC2'?2:1,min=Array(len).fill(Infinity),max=Array(len).fill(-Infinity);for(let i=0;i<data.length;i+=len)for(let j=0;j<len;j++){min[j]=Math.min(min[j],data[i+j]);max[j]=Math.max(max[j],data[i+j]);}a.min=min;a.max=max;}const i=accessors.length;accessors.push(a);return i;}
const images=[],textures=[],gltfMaterials=[];
for(let i=0;i<mats.length;i++){const t=maps(mats[i],21+i*17),tex=(bytes,label)=>{const view=append(bytes),source=images.length;images.push({bufferView:view,mimeType:'image/png',name:mats[i].name+' '+label});const index=textures.length;textures.push({sampler:0,source,name:mats[i].kind+' '+label});return index;};const color=tex(t.a,'albedo'),normal=tex(t.n,'normal'),mr=tex(t.mr,'metallic-roughness');gltfMaterials.push({name:mats[i].name,pbrMetallicRoughness:{baseColorTexture:{index:color},metallicFactor:mats[i].metal,roughnessFactor:mats[i].rough,metallicRoughnessTexture:{index:mr}},normalTexture:{index:normal,scale:.65},doubleSided:true});}
const meshes=[];for(let i=0;i<geos.length;i++){const g=geos[i],p=new Float32Array(g.p),n=new Float32Array(g.n),uv=new Float32Array(g.uv),ids=new Uint32Array(g.i);if(!ids.length)continue;const pa=acc(p,5126,'VEC3',p.length/3,34962,true),na=acc(n,5126,'VEC3',n.length/3,34962),ua=acc(uv,5126,'VEC2',uv.length/2,34962),ia=acc(ids,5125,'SCALAR',ids.length,34963);meshes.push({name:mats[i].name,primitives:[{attributes:{POSITION:pa,NORMAL:na,TEXCOORD_0:ua},indices:ia,material:i,mode:4}]});}
const binary=Buffer.concat(parts),gltf={asset:{version:'2.0',generator:'Project Atlas Original Elizabeth Tower PBR Asset Generator'},scene:0,scenes:[{nodes:[0],name:'Elizabeth Tower - Big Ben'}],nodes:[{name:'Elizabeth Tower - Big Ben',children:meshes.map((_,i)=>i+1),extras:{origin:'original-project-procedural-asset',dimensionsMeters:[16.4,99.25,16.4],landmark:'Elizabeth Tower'}},...meshes.map((m,i)=>({name:m.name,mesh:i}))],meshes,materials:gltfMaterials,textures,images,samplers:[{magFilter:9729,minFilter:9987,wrapS:10497,wrapT:10497}],accessors,bufferViews:views,buffers:[{byteLength:binary.length}]};
const json=Buffer.from(JSON.stringify(gltf)),jp=(4-json.length%4)%4,bp=(4-binary.length%4)%4,jc=Buffer.concat([json,Buffer.alloc(jp,0x20)]),bc=Buffer.concat([binary,Buffer.alloc(bp)]),total=12+8+jc.length+8+bc.length,head=Buffer.alloc(12);head.writeUInt32LE(0x46546c67,0);head.writeUInt32LE(2,4);head.writeUInt32LE(total,8);const jh=Buffer.alloc(8);jh.writeUInt32LE(jc.length,0);jh.writeUInt32LE(0x4e4f534a,4);const bh=Buffer.alloc(8);bh.writeUInt32LE(bc.length,0);bh.writeUInt32LE(0x004e4942,4);fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,Buffer.concat([head,jh,jc,bh,bc]));console.log('Generated '+output+' ('+fs.statSync(output).size+' bytes).');
