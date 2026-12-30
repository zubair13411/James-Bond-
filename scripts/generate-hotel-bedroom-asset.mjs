import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const output=path.join(root,'public','models','london-hotel-bedroom-set.glb');
const size=128;
const mats=[
 {name:'Dark walnut',kind:'wood',base:[86,57,38],rough:.72,metal:.03},
 {name:'Woven upholstery',kind:'fabric',base:[106,102,94],rough:.94,metal:0},
 {name:'Ivory linen',kind:'linen',base:[214,207,190],rough:.96,metal:0},
 {name:'Brushed brass',kind:'metal',base:[166,127,70],rough:.28,metal:.82},
 {name:'Dark iron',kind:'iron',base:[35,39,43],rough:.48,metal:.72},
 {name:'Warm opal lamp diffuser',kind:'glow',base:[255,214,163],rough:.28,metal:0,emissive:[0.9,0.52,0.22]}
];
const geos=mats.map(()=>({p:[],n:[],uv:[],i:[]}));
function crc32(data){let c=0xffffffff;for(const b of data){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^(0xedb88320&-(c&1));}return(c^0xffffffff)>>>0;}
function chunk(t,d){const tb=Buffer.from(t),l=Buffer.alloc(4),c=Buffer.alloc(4);l.writeUInt32BE(d.length);c.writeUInt32BE(crc32(Buffer.concat([tb,d])));return Buffer.concat([l,tb,d,c]);}
function png(data){const raw=Buffer.alloc((size*4+1)*size);for(let y=0;y<size;y++){const at=y*(size*4+1);raw[at]=0;Buffer.from(data.buffer,data.byteOffset+y*size*4,size*4).copy(raw,at+1);}const h=Buffer.alloc(13);h.writeUInt32BE(size,0);h.writeUInt32BE(size,4);h[8]=8;h[9]=6;return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',h),chunk('IDAT',deflateSync(raw,{level:8})),chunk('IEND',Buffer.alloc(0))]);}
function rand(x,y,s){let v=Math.imul(x+s*13,374761393)+Math.imul(y+s*29,668265263);v=Math.imul(v^(v>>>13),1274126177);return((v^(v>>>16))>>>0)/4294967295;}
function maps(m,seed){const a=new Uint8Array(size*size*4),mr=new Uint8Array(size*size*4),h=new Float32Array(size*size);for(let y=0;y<size;y++)for(let x=0;x<size;x++){const p=(y*size+x)*4;let n=(rand(x,y,seed)-.5)*12,b=.5;if(m.kind==='fabric'){const warp=Math.sin(x/size*Math.PI*2*42),weft=Math.sin(y/size*Math.PI*2*38);n+=(warp+weft)*3+Math.abs(warp*weft)*3;b=.5+(warp+weft)*.025;}if(m.kind==='linen'){n+=(Math.sin(x*.09)+Math.sin(y*.08))*.8;b=.5+Math.sin(y*.22)*.018;}if(m.kind==='wood'){n+=Math.sin(y*.13+Math.sin(x*.04)*2)*9;b=.5+Math.sin(y*.18)*.045;}if(m.kind==='metal'){n+=Math.sin((x+y)*.06)*3;}for(let k=0;k<3;k++)a[p+k]=Math.max(0,Math.min(255,Math.round(m.base[k]+n*(k===0?1:k===1?.97:.93))));a[p+3]=255;mr[p]=255;mr[p+1]=Math.round(m.rough*255);mr[p+2]=Math.round(m.metal*255);mr[p+3]=255;h[y*size+x]=b;}const normal=new Uint8Array(size*size*4);for(let y=0;y<size;y++)for(let x=0;x<size;x++){const l=h[y*size+(x+size-1)%size],r=h[y*size+(x+1)%size],u=h[((y+size-1)%size)*size+x],d=h[((y+1)%size)*size+x],nx=-(r-l)*3,ny=-(d-u)*3,inv=1/Math.hypot(nx,ny,1),p=(y*size+x)*4;normal[p]=Math.round((nx*inv*.5+.5)*255);normal[p+1]=Math.round((ny*inv*.5+.5)*255);normal[p+2]=Math.round((inv*.5+.5)*255);normal[p+3]=255;}return{a:png(a),n:png(normal),mr:png(mr)};}
function face(mi,v,n){const g=geos[mi],base=g.p.length/3,l=Math.hypot(...n)||1,nn=n.map(x=>x/l),abs=nn.map(Math.abs),axes=abs[1]>=abs[0]&&abs[1]>=abs[2]?[0,2]:abs[0]>=abs[2]?[2,1]:[0,1],min=axes.map(k=>Math.min(...v.map(x=>x[k]))),max=axes.map(k=>Math.max(...v.map(x=>x[k])));for(const x of v){g.p.push(...x);g.n.push(...nn);g.uv.push((x[axes[0]]-min[0])/Math.max(.0001,max[0]-min[0])*2,(x[axes[1]]-min[1])/Math.max(.0001,max[1]-min[1])*2);}for(let i=1;i<v.length-1;i++)g.i.push(base,base+i,base+i+1);}
function box(mi,cx,cy,cz,sx,sy,sz){const x0=cx-sx/2,x1=cx+sx/2,y0=cy-sy/2,y1=cy+sy/2,z0=cz-sz/2,z1=cz+sz/2;face(mi,[[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]],[0,0,1]);face(mi,[[x1,y0,z0],[x0,y0,z0],[x0,y1,z0],[x1,y1,z0]],[0,0,-1]);face(mi,[[x1,y0,z1],[x1,y0,z0],[x1,y1,z0],[x1,y1,z1]],[1,0,0]);face(mi,[[x0,y0,z0],[x0,y0,z1],[x0,y1,z1],[x0,y1,z0]],[-1,0,0]);face(mi,[[x0,y1,z1],[x1,y1,z1],[x1,y1,z0],[x0,y1,z0]],[0,1,0]);face(mi,[[x0,y0,z0],[x1,y0,z0],[x1,y0,z1],[x0,y0,z1]],[0,-1,0]);}
function cyl(mi,x,y,z,r,h,segments=12){for(let i=0;i<segments;i++){const a=i/segments*Math.PI*2,b=(i+1)/segments*Math.PI*2,p0=[x+Math.cos(a)*r,y-h/2,z+Math.sin(a)*r],p1=[x+Math.cos(b)*r,y-h/2,z+Math.sin(b)*r],p2=[x+Math.cos(b)*r,y+h/2,z+Math.sin(b)*r],p3=[x+Math.cos(a)*r,y+h/2,z+Math.sin(a)*r],nx=Math.cos(a)+Math.cos(b),nz=Math.sin(a)+Math.sin(b),l=Math.hypot(nx,nz)||1;face(mi,[p0,p1,p2,p3],[nx/l,0,nz/l]);}face(mi,Array.from({length:segments},(_,i)=>[x+Math.cos(i/segments*Math.PI*2)*r,y+h/2,z+Math.sin(i/segments*Math.PI*2)*r]).reverse(),[0,1,0]);face(mi,Array.from({length:segments},(_,i)=>[x+Math.cos(i/segments*Math.PI*2)*r,y-h/2,z+Math.sin(i/segments*Math.PI*2)*r]),[0,-1,0]);}
const WOOD=0,FABRIC=1,LINEN=2,BRASS=3,IRON=4,GLOW=5;
// Sculpted walnut plinth, recessed panels and a raised upholstered bed base.
box(WOOD,0,.24,0,2.42,.34,2.74);
box(WOOD,0,.48,0,2.28,.22,2.58);
box(FABRIC,0,.66,.02,2.3,.3,2.53);
box(LINEN,0,.84,.34,2.22,.11,1.88);
box(LINEN,0,.91,.64,2.12,.08,1.18);
box(WOOD,0,1.28,-1.26,2.48,1.6,.2);
box(FABRIC,0,1.34,-1.14,2.25,1.25,.11);
box(WOOD,0,1.88,-1.13,2.35,.12,.13);
for(const x of [-.72,.72]){box(LINEN,x,1.05,-.75,.82,.18,.58);box(LINEN,x,1.13,-.82,.75,.08,.52);}
// Deep stitched duvet folds and a folded throw at the bed foot.
box(LINEN,0,.96,.63,2.08,.08,1.12);
for(let i=0;i<7;i++)box(LINEN,-.86+i*.286,1.005,.6,.025,.045,1.02);
box(FABRIC,0,1.02,1.05,2.12,.12,.54);
// Pair of integrated bedside tables with drawer reveals, brass pulls and legs.
for(const x of [-1.62,1.62]){box(WOOD,x,.42,-.78,.72,.78,.74);box(WOOD,x,.82,-.78,.76,.12,.78);for(const z of [-1,1])for(const xx of [-1,1])cyl(IRON,x+xx*.28,.18,-.78+z*.28,.035,.34,8);for(const y of [.37,.62]){box(WOOD,x,y,-.39,.62,.025,.035);cyl(BRASS,x,y,-.35,.045,.045,10);}}
// Tall bespoke lamps with brass stems, fabric shades and a visible warm diffuser.
for(const x of [-1.62,1.62]){cyl(BRASS,x,1.06,-.78,.045,.42,12);box(BRASS,x,1.28,-.78,.35,.06,.35);cyl(FABRIC,x,1.48,-.78,.18,.34,16);box(GLOW,x,1.3,-.78,.14,.12,.14);box(LINEN,x,1.3,-.78,.24,.06,.24);}
// Foot bench, brass feet and fabric upholstered cushion.
box(WOOD,0,.42,1.92,1.85,.38,.62);box(FABRIC,0,.68,1.92,1.92,.22,.68);for(const x of [-.76,.76])for(const z of [1.7,2.14])cyl(BRASS,x,.18,z,.045,.38,10);
// Low-pile rug under the whole bed set, edge binding and repeating stitched border.
box(FABRIC,0,.035,.06,3.45,.07,4.35);for(const x of [-1.62,1.62])box(BRASS,x,.076,.06,.035,.018,4.1);for(const z of [-2.04,2.16])box(BRASS,0,.076,z,3.25,.018,.035);
// Two framed bedside wall sconces.
for(const x of [-1.85,1.85]){box(WOOD,x,1.72,-1.72,.26,.48,.12);box(BRASS,x,1.75,-1.64,.18,.28,.04);box(GLOW,x,1.76,-1.57,.12,.19,.025);}
const bin=[],views=[],accessors=[];let offset=0;
function append(data,target){const pad=(4-offset%4)%4;if(pad){bin.push(Buffer.alloc(pad));offset+=pad;}const i=views.length;views.push({buffer:0,byteOffset:offset,byteLength:data.length,...(target?{target}:{})});bin.push(data);offset+=data.length;return i;}
function acc(data,type,kind,count,target,bounds=false){const view=append(Buffer.from(data.buffer,data.byteOffset,data.byteLength),target),a={bufferView:view,componentType:type,count,type:kind};if(bounds){const len=kind==='VEC3'?3:kind==='VEC2'?2:1,min=Array(len).fill(Infinity),max=Array(len).fill(-Infinity);for(let i=0;i<data.length;i+=len)for(let j=0;j<len;j++){min[j]=Math.min(min[j],data[i+j]);max[j]=Math.max(max[j],data[i+j]);}a.min=min;a.max=max;}const i=accessors.length;accessors.push(a);return i;}
const images=[],textures=[],gltfMats=[];
for(let i=0;i<mats.length;i++){const t=maps(mats[i],100+i*13),texture=(bytes,label)=>{const view=append(bytes),source=images.length;images.push({bufferView:view,mimeType:'image/png',name:mats[i].name+' '+label});const index=textures.length;textures.push({sampler:0,source,name:mats[i].kind+' '+label});return index;};const color=texture(t.a,'albedo'),normal=texture(t.n,'normal'),mr=texture(t.mr,'metallic-roughness');gltfMats.push({name:mats[i].name,pbrMetallicRoughness:{baseColorTexture:{index:color},metallicFactor:mats[i].metal,roughnessFactor:mats[i].rough,metallicRoughnessTexture:{index:mr}},normalTexture:{index:normal,scale:.55},...(mats[i].emissive?{emissiveFactor:mats[i].emissive}:{}),doubleSided:true});}
const meshes=[];for(let i=0;i<geos.length;i++){const g=geos[i],p=new Float32Array(g.p),n=new Float32Array(g.n),uv=new Float32Array(g.uv),ids=new Uint32Array(g.i);if(!ids.length)continue;const pa=acc(p,5126,'VEC3',p.length/3,34962,true),na=acc(n,5126,'VEC3',n.length/3,34962),ua=acc(uv,5126,'VEC2',uv.length/2,34962),ia=acc(ids,5125,'SCALAR',ids.length,34963);meshes.push({name:mats[i].name,primitives:[{attributes:{POSITION:pa,NORMAL:na,TEXCOORD_0:ua},indices:ia,material:i,mode:4}]});}
const binary=Buffer.concat(bin),gltf={asset:{version:'2.0',generator:'Project Atlas Original Hotel Bedroom Asset Generator'},scene:0,scenes:[{nodes:[0],name:'London Luxury Hotel Bedroom Set'}],nodes:[{name:'London Luxury Hotel Bedroom Set',children:meshes.map((_,i)=>i+1),extras:{category:'interior-bedroom-furniture',origin:'original-project-procedural-asset',dimensionsMeters:[3.45,2.15,4.35]}},...meshes.map((m,i)=>({name:m.name,mesh:i}))],meshes,materials:gltfMats,textures,images,samplers:[{magFilter:9729,minFilter:9987,wrapS:10497,wrapT:10497}],accessors,bufferViews:views,buffers:[{byteLength:binary.length}]};
const json=Buffer.from(JSON.stringify(gltf)),jpad=(4-json.length%4)%4,bpad=(4-binary.length%4)%4,jchunk=Buffer.concat([json,Buffer.alloc(jpad,0x20)]),bchunk=Buffer.concat([binary,Buffer.alloc(bpad)]),total=12+8+jchunk.length+8+bchunk.length,header=Buffer.alloc(12);header.writeUInt32LE(0x46546c67,0);header.writeUInt32LE(2,4);header.writeUInt32LE(total,8);const jh=Buffer.alloc(8);jh.writeUInt32LE(jchunk.length,0);jh.writeUInt32LE(0x4e4f534a,4);const bh=Buffer.alloc(8);bh.writeUInt32LE(bchunk.length,0);bh.writeUInt32LE(0x004e4942,4);fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,Buffer.concat([header,jh,jchunk,bh,bchunk]));console.log('Generated '+output+' ('+fs.statSync(output).size+' bytes).');
