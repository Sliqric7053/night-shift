"""Build the editable Berlin courier kit, then export three local glTF libraries.
blender -b --factory-startup --python-exit-code 1 --python source/export-assets.py
Blender units are metres, Z up, +Y in race direction. Each object is a draw batch
or one independently articulated part. Tint is linear RGB. Surface U is emission. Pilot V stores the six rigid arm joints as 1-joint.
"""
import bpy, math, os, random
from math import cos, sin, pi
from mathutils import Vector as V, Matrix
from pathlib import Path
src=Path(__file__).resolve().parent
assets=src.parent/'dist'/'assets'
bpy.ops.wm.read_factory_settings(use_empty=True)
sc=bpy.context.scene
sc.render.engine='CYCLES'
sc.cycles.samples=16
sc.cycles.use_denoising=False
sc.view_settings.view_transform='AgX'
sc.world=bpy.data.worlds.new('Before sunrise')
sc.world.color=(0.075,0.12,0.24)
bpy.context.preferences.filepaths.save_version=0
rng=random.Random(2096)
Z=V((0,0,1))
tau=2*pi
ink='111728'; fibre='202c41'; iron='354560'; alloy='647993'; frost='dbf0e9'; mint='55ffdf'; ice='74cfff'; red='ff3861'; orange='ff542d'; gold='ffb047'; sun='ffe5a7'
# Each batch owns its topology. No material slots per small window or bicycle tube.
def linear(c):return tuple((int(c[i:i+2],16)/255/12.92 if int(c[i:i+2],16)/255<=.04045 else ((int(c[i:i+2],16)/255+.055)/1.055)**2.4) for i in [0,2,4])+(1,)
palette={}
def color(c):
 if c not in palette:palette[c]=linear(c)
 return palette[c]
mat=bpy.data.materials.new('Anodised · vertex tint and light')
mat.use_nodes=True
nodes=mat.node_tree.nodes; links=mat.node_tree.links
bs=nodes.get('Principled BSDF')
tint=nodes.new('ShaderNodeVertexColor');tint.layer_name='Tint';tint.location=(-660,300)
tex=nodes.new('ShaderNodeTexCoord');tex.location=(-900,-200)
sep=nodes.new('ShaderNodeSeparateXYZ');sep.location=(-630,-200)
power=nodes.new('ShaderNodeMath');power.operation='MULTIPLY';power.inputs[1].default_value=2.2;power.location=(-400,-150)
links.new(tex.outputs['UV'],sep.inputs[0]);links.new(sep.outputs[0],power.inputs[0])
links.new(tint.outputs[0],bs.inputs['Base Color']);links.new(tint.outputs[0],bs.inputs['Emission Color']);links.new(power.outputs[0],bs.inputs['Emission Strength']);bs.inputs['Roughness'].default_value=.38
batches={}
joint=0
def group(name):
 global lib
 lib=bpy.data.collections.new(name)
 sc.collection.children.link(lib);batches[name]=[]
def begin(name,origin=(0,0,0)):
 global points,faces,surfaces,smooth,tag,pivot
 tag=name;pivot=V(origin);points=[];faces=[];surfaces=[];smooth=[]
def finish():
 mesh=bpy.data.meshes.new(tag)
 mesh.from_pydata(points,[],faces);mesh.update()
 ob=bpy.data.objects.new(tag,mesh);lib.objects.link(ob);ob.location=pivot
 mesh.materials.append(mat)
 col=mesh.color_attributes.new(name='Tint',type='BYTE_COLOR',domain='CORNER')
 uv=mesh.uv_layers.new(name='Surface')
 for poly,(c,e,bone),s in zip(mesh.polygons,surfaces,smooth):
  poly.use_smooth=s
  for i in poly.loop_indices:
   col.data[i].color=color(c)
   uv.data[i].uv=(e,1-bone)
 batches[lib.name].append(ob)
 print(tag,'triangles',sum(len(f)-2 for f in faces))
 return ob
def verts(a):
 start=len(points);points.extend([tuple(V(p)-pivot) for p in a]);return list(range(start,len(points)))
def face(a,c,e=0,s=False):faces.append(a);surfaces.append((c,e,joint));smooth.append(s)
def quad(a,b,c,d,col,em=0):face(verts([a,b,c,d]),col,em)
def box(x,y,z,w,d,h,c,e=0,rx=0,ry=0,rz=0):
 R=Matrix.Rotation(rz,3,'Z')@Matrix.Rotation(ry,3,'Y')@Matrix.Rotation(rx,3,'X') if rx or ry or rz else None
 center=V((x,y,z))
 v=[V((a*w*.5,b*d*.5,k*h*.5)) for k in (-1,1) for a,b in [(-1,-1),(1,-1),(1,1),(-1,1)]]
 ids=verts([center+(R@p if R else p) for p in v])
 face(ids[:4][::-1],c,e);face(ids[4:],c,e)
 for i in range(4):j=(i+1)%4;face([ids[i],ids[j],ids[j+4],ids[i+4]],c,e)
def connect(a,b,col,e=0,soft=False):
 n=len(a)
 for i in range(n):
  j=(i+1)%n;face([a[i],a[j],b[j],b[i]],col,e,soft)
def tube(A,B,r,c,e=0,n=7,r2=None,cap=True,soft=True):
 a,b=V(A),V(B);dir=(b-a).normalized()
 x=dir.orthogonal().normalized();y=dir.cross(x)
 axes=[cos(i*tau/n)*x+sin(i*tau/n)*y for i in range(n)]
 m=verts([a+r*p for p in axes]);k=verts([b+(r if r2 is None else r2)*p for p in axes])
 connect(m,k,c,e,soft)
 if cap:face(m[::-1],c,e);face(k,c,e)
def profile(rows,col,e=0,n=12,s=True):
 # ring rows x, y, z, radius x, radius y. A row may override its following surface.
 old=None
 for row in rows:
  x,y,z,a,b=row[:5]
  ring=verts([(x+a*cos(tau*i/n),y+b*sin(tau*i/n),z) for i in range(n)])
  if old is not None:connect(old,ring,c,f,s)
  else:face(ring[::-1],col,e)
  old=ring;c=row[5] if len(row)>5 else col;f=row[6] if len(row)>6 else e
 face(ring,c,f)
def bevel(x,y,z,w,d,h,b,col,e=0,rx=0):
 R=Matrix.Rotation(rx,3,'X')
 old=None
 for dz,inset in [(-h*.5,b*.5),(-h*.5+b,0),(h*.5-b,0),(h*.5,b*.5)]:
  a=w*.5-inset;k=d*.5-inset;l=min(b,a*.7,k*.7)
  p=[(-a+l,-k),(a-l,-k),(a,-k+l),(a,k-l),(a-l,k),(-a+l,k),(-a,k-l),(-a,-k+l)]
  q=verts([V((x,y,z))+R@V((u,v,dz)) for u,v in p])
  if old is not None:connect(old,q,col,e)
  else:face(q[::-1],col,e)
  old=q
 face(q,col,e)
def torusX(x,y,z,r,b,c,e=0,n=32,m=6,width=1):
 rings=[]
 for i in range(n):
  a=tau*i/n
  rings.append(verts([(x+b*width*sin(tau*j/m),y+cos(a)*(r+b*cos(tau*j/m)),z+sin(a)*(r+b*cos(tau*j/m))) for j in range(m)]))
 for i in range(n):connect(rings[(i+1)%n],rings[i],c,e,True)
def badge(y,z,x=0,k=1):
 # Rear-facing slash mark on hard-shell dispatch bag
 for dx in [-.049,.005,.059]:box(x+dx*k,y,z,.026*k,.006,.097*k,frost,.6,ry=.41)

group('courier')
# Rotating 29-inch wheels, aero rims, paired spokes, rotors.
for wheel,y in [('BackWheel',-.584),('FrontWheel',.615)]:
 z=.383
 begin(wheel,(0,y,z))
 torusX(0,y,z,.343,.040,'101624',n=40,m=8,width=1.18)
 torusX(0,y,z,.285,.019,iron,n=36,m=5,width=1.18)
 for side in (-1,1):
  torusX(side*.024,y,z,.302,.008,mint,.88,36,4)
  for i in range(7):
   a=tau*i/7+side*.11
   tube((side*.045,y,z),(side*.012,y+.28*cos(a),z+.28*sin(a)),.0065,alloy,n=3,cap=False,soft=False)
  for i in range(4):
   a=tau*i/4
   box(side*.043,y+.337*cos(a),z+.337*sin(a),.007,.014,.078,frost,.28,rx=a)
 tube((-.085,y,z),(.085,y,z),.052,fibre,n=10)
 tube((-.068,y,z),(-.057,y,z),.102,alloy,n=14)
 tube((-.071,y,z),(-.07,y,z),.075,ink,n=10)
 finish()

begin('Chassis')
bb=(0,.015,.34);seat=(0,-.157,.882);head=(0,.415,.81)
tube(bb,seat,.047,iron,n=8,r2=.033)
tube(seat,head,.042,frost,n=8,r2=.05)
tube(bb,head,.065,'ff6741',n=8,r2=.061)
tube((0,.365,.955),(0,.467,.69),.055,iron,n=8)
tube((0,-.158,.86),(0,-.195,1.005),.025,ink,n=8)
bevel(0,-.2,1.008,.191,.265,.07,.021,ink)
for side in [-1,1]:
 hub=(side*.084,-.584,.383)
 tube(hub,(side*.074,.015,.34),.025,iron,n=6)
 tube(hub,(side*.03,-.157,.882),.022,'ff6947',n=6)
 tube((side*.032,-.165,.83),(side*.073,-.412,.582),.011,mint,.72,5)
 tube((side*.073,.615,.383),(side*.073,.524,.614),.038,fibre,n=7)
 tube((side*.073,.524,.614),(side*.05,.44,.762),.026,gold,n=7)
 tube((0,.418,.989),(side*.323,.414,.952),.016,alloy,n=6)
 tube((side*.228,.414,.96),(side*.347,.414,.95),.024,ink,n=7)
tube((0,.364,.948),(0,.418,.989),.031,ink,n=8)
tube((.074,.015,.34),(.092,.015,.34),.115,iron,n=16)
for a,b in [(.44,.425),(.24,.341)]:tube((.092,.015,a),(.092,-.584,b),.008,alloy,n=4)
tube((0,-.209,.958),(0,-.492,.798),.018,iron,n=6)
bevel(0,-.495,.808,.145,.16,.061,.017,ink)
box(0,-.577,.81,.113,.012,.025,red,1)
bevel(0,.49,.801,.13,.06,.076,.02,frost,.76)
finish()
# Legs are separate two-link chains for a crank-driven pose. Local cuffs follow pedals.
for side,key in [(-1,'L'),(1,'R')]:
 x=.151*side
 hip=(x,-.188,1.064);knee=(x,.124,.752);foot=(x,.036,.32)
 begin('Upper'+key,hip)
 tube(hip,knee,.098,fibre,n=10,r2=.073)
 tube((x,-.115,.991),(x,-.079,.955),.099,alloy,n=9,r2=.097)
 tube((x,.052,.824),knee,.081,ink,n=9,r2=.084)
 finish()
 begin('Lower'+key,knee)
 tube(knee,foot,.074,ink,n=9,r2=.045)
 tube((x,.105,.659),(x,.086,.565),.074,iron,n=9,r2=.068)
 tube((x,.071,.492),(x,.067,.472),.058,mint,.76,9)
 finish()
 begin('Shoe'+key,foot)
 bevel(x,.088,.312,.13,.251,.089,.023,frost)
 box(x,.086,.26,.136,.237,.026,'ff6130')
 box(x,.106,.23,.132,.087,.032,ink)
 finish()
 begin('Crank'+key,bb)
 tube((side*.105,.015,.34),(side*.105,.015,.156),.018,alloy,n=6)
 tube((side*.098,.015,.156),(side*.205,.015,.156),.014,iron,n=6)
 finish()

begin('Pilot')
# Athletic riding posture, articulated waist, reflective jacket, cuffed gloves.
profile([(0,-.21,.986,.142,.114),(0,-.211,1.065,.228,.151),(0,-.169,1.157,.195,.143),(0,-.116,1.201,.181,.14)],fibre)
profile([(0,-.171,1.123,.192,.162,ink),(0,-.132,1.167,.208,.169,orange),(0,-.059,1.257,.19,.168),(0,.073,1.39,.223,.181),(0,.135,1.453,.262,.17,'ff7844'),(0,.174,1.502,.237,.134),(0,.189,1.535,.12,.099)],'fa4b2d',n=14)
tube((0,.157,1.43),(0,.242,1.582),.101,ink,n=10)
for s in (-1,1):
 shoulder=(s*.218,.136,1.432);elbow=(s*.35,.144,1.174);grip=(s*.285,.411,.96)
 profile([(s*.218,.136,1.357,.071,.069),(s*.218,.136,1.438,.105,.106),(s*.218,.136,1.491,.082,.08),(s*.218,.136,1.526,.033,.036)],'ff6339',n=9)
 # Keep both arms in the single Pilot draw. UV.v maps the upper sleeve,
 # lower sleeve and glove to independently solved shoulder and elbow poses.
 joint=1 if s<0 else 4
 tube(shoulder,elbow,.103,'ff6339',n=10,r2=.071)
 tube((s*.247,.138,1.375),(s*.264,.139,1.342),.104,frost,.22,10,r2=.101)
 tube((s*.321,.138,1.227),elbow,.086,ink,n=9)
 profile([(s*.35,.144,1.116,.065,.064),(s*.35,.144,1.178,.083,.086),(s*.35,.144,1.22,.065,.063)],ink,n=9)
 joint+=1
 tube(elbow,grip,.076,fibre,n=9,r2=.045)
 tube((s*.301,.339,1.016),(s*.295,.361,.998),.055,mint,.72,9)
 joint+=1
 bevel(s*.284,.408,.963,.103,.119,.099,.022,ink,rx=-.55)
 joint=0
 tube((s*.135,-.291,1.173),(s*.164,.109,1.512),.028,ink,n=6)
# Delivery hard case, ribbed side latches, pale slash mark and taillight strip.
bevel(0,-.204,1.366,.421,.235,.465,.038,ink,rx=-.54)
bevel(0,-.258,1.409,.406,.189,.398,.038,'f28733',rx=-.54)
bevel(0,-.278,1.434,.377,.183,.348,.03,'ff9c40',rx=-.54)
for s in [-1,1]:
 tube((s*.137,-.457,1.284),(s*.137,-.273,1.585),.017,fibre,n=6)
 box(s*.138,-.407,1.359,.044,.032,.055,alloy,rx=-.54)
box(0,-.37,1.422,.235,.026,.13,ink,rx=-.54)
for x in [-.048,.001,.05]:
 tube((x-.018,-.409,1.386),(x+.018,-.364,1.459),.012,mint,.9,5)
box(0,-.429,1.221,.282,.043,.028,red,1,rx=-.54)
# A separate helmet silhouette, smoked wrap-around visor and a rear ventilation comb.
profile([(0,.249,1.513,.093,.132),(0,.257,1.566,.146,.185),(0,.257,1.614,.162,.209,'092137'),(0,.257,1.684,.165,.205),(0,.256,1.73,.131,.148)],ink,n=16)
profile([(0,.233,1.635,.171,.207,'143048'),(0,.239,1.652,.177,.211,'e6f4f2'),(0,.246,1.732,.16,.191),(0,.25,1.786,.126,.14),(0,.25,1.813,.052,.063)],'e4ede6',n=16)
for x in (-.078,0,.078):box(x,.161,1.79-abs(x)*.39,.028,.169,.018,ink,rx=.345)
box(0,.029,1.671,.185,.021,.029,mint,.94)
for s in [-1,1]:
 tube((s*.147,.19,1.61),(s*.177,.19,1.61),.051,iron,n=9)
 tube((s*.174,.19,1.61),(s*.182,.19,1.61),.033,mint,.75,9)
bevel(0,.389,1.699,.34,.211,.031,.011,frost)
finish()

group('district')
def window(x,y,z,w,h,col,e=0):
 # One recessed pane with a downward shade gradient, facing toward street (-X).
 quad((x,y-w/2,z-h/2),(x,y-w/2,z+h/2),(x,y+w/2,z+h/2),(x,y+w/2,z-h/2),col,e)
def litpane():
 return rng.choice([('224364',.08),('1a354e',.0),('152f4c',.0),('446187',.02),('305571',.1),('ffbe6b',.6),('f58e6b',.52),('6bc4db',.45)])
begin('Altbau')
# West Berlin apartment cornices, vertical casements, street-level arches and mansard.
box(3.88,0,6.1,7.8,11.86,12.2,'586280')
box(3.77,0,1.52,7.8,11.86,3.04,'303c55')
for z,h,t in [(3.12,.24,.31),(6.16,.11,.12),(11.75,.14,.18),(12.16,.31,.32)]:
 box(3.7,0,z,7.8+t,11.96,h,'7484a0')
box(3.78,0,13.07,6.1,11.74,1.8,fibre)
box(.462,0,13.09,.22,11.92,1.98,'37445e',ry=.53)
for j in range(5):
 y=(j-2)*2.22
 for k in range(3):
  z=4.62+k*2.83
  window(-.026,y,z,1.49,2.1,ink)
  c,e=litpane()
  for offset in (-.33,.33):
   window(-.036,y+offset,z-.19,.557,1.38,c,e)
  window(-.037,y,z+.716,1.225,.256,c,e*.55)
  if k==0:box(-.1,y,z-1.024,.23,1.65,.112,'8995ae')
 if j%2==0:
  box(.177,y,12.75,.72,1.28,1.11,iron)
  window(-.191,y,12.76,.85,.82,*litpane())
 # Shops with tall door frames
 window(-.145,y,1.235,2.03,1.96,ink)
 for off in (-.45,.45):window(-.153,y+off,1.399,.801,1.411,*litpane())
 for p in range(6):
  a=pi*p/6;b=pi*(p+1)/6
  quad((-.151,y+.94*cos(a),2.13+.69*sin(a)),(-.151,y+.94*cos(b),2.13+.69*sin(b)),(-.151,y+.84*cos(b),2.13+.59*sin(b)),(-.151,y+.84*cos(a),2.13+.59*sin(a)),'8497a4')
box(1.812,-2.61,14.431,.68,.67,1.62,iron)
box(-.442,1.11,2.597,.811,5.84,.105,'d4444d',rx=0,ry=-.14)
box(-.862,1.11,2.542,.042,5.81,.061,'ff896d',.93)
finish()
begin('Werk')
# Modernist service tower and warm vertical stairwell.
box(4.485,0,10.15,9,11.85,20.3,'253955')
for z in [3.4,8.98,14.53,20.23]:
 box(4.31,0,z,9.12,12,.31,iron)
for y in [-5.64,-2.81,.01,2.84,5.68]:
 box(-.126,y,11.83,.24,.18,16.91,alloy)
for k in range(6):
 z=4.8+k*2.786
 for j in range(8):
  y=(j-3.5)*1.41
  c,e=litpane() if j!=2 else ('fc936e',.61)
  window(-.048,y,z,1.264,1.98,c,e)
  if j%3==1:window(-.06,y,z+.57,1.266,.45,iron,.04)
box(-.047,0,1.657,.23,11.85,3.309,ink)
for j in range(7):
 window(-.172,(j-3)*1.62,1.539,1.52,2.525,*litpane())
box(-.64,0,3.139,1.434,10,.237,iron)
box(-1.37,0,3.109,.047,9.92,.049,ice,.87)
box(-.09,-5.51,12,.21,.08,16,'ff646b',.7)
box(2.799,2.3,21.13,3,4,1.72,iron)
finish()
begin('Kiosk')
box(2.975,0,1.72,6,9.79,3.44,'293c57')
box(2.51,0,3.432,7.2,10.73,.3,alloy)
box(-1.11,0,3.418,.06,10.74,.073,sun,.94)
for j in range(6):
 y=(j-2.5)*1.568
 window(-.037,y,1.471,1.401,2.092,'e77a4e',.53)
 for z in [1.01,1.84]:window(-.048,y,z,1.418,.09,iron)
box(-.173,0,2.918,.44,9.88,.75,ink)
for y in [-4.78,4.78]:
 box(-.821,y,1.72,.133,.136,3.28,fibre)
 box(-.898,y,1.891,.04,.088,1.72,'ff7660',.72)
box(1.97,-1,3.89,2.3,1.4,.69,iron)
finish()
begin('Tower')
# Distant office slabs; single sided ribbon windows to limit triangle cost.
box(5.43,0,18,11,13,36,'192b48')
for k in range(12):
 for j in range(3):
  y=(j-1)*4.184
  window(-.087,y,1.8+k*2.83,3.85,1.03,*litpane())
box(.42,-6.376,18,.833,.331,35.67,'516d90')
box(.124,-6.566,18,.211,.12,33.24,ice,.51)
box(3.621,2,37.09,3.3,5.3,2.18,'2a4463')
tube((3.11,2,38),(3.11,2,41.28),.08,alloy,n=5)
box(3.11,2,41.4,.19,.19,.193,red,1)
finish()

begin('Mast')
# Cantilever lamp, curb reflector and a race-facing direction blade.
tube((0,0,.167),(0,0,5.43),.077,iron,n=6,r2=.041)
tube((0,0,5.39),(-1.275,0,5.76),.05,alloy,n=6)
box(-1.081,0,5.702,.96,.223,.118,'91a7bc',ry=.23)
box(-1.077,0,5.639,.893,.213,.043,sun,1,ry=.23)
box(0,0,.746,.187,.2,1.189,fibre)
box(0,0,.938,.203,.208,.18,gold,.75)
finish()
begin('Barrier')
box(0,0,.219,.246,3.961,.429,'46536c')
box(0,0,.455,.259,3.732,.041,'c18373',.52)
for y in (-1.88,0,1.88):box(0,y,.681,.094,.1,.757,iron)
box(0,0,1.073,.115,3.999,.102,alloy)
box(0,0,.816,.064,3.963,.051,iron)
finish()

begin('Bahn')
# Riveted elevated viaduct. Clear envelope above all playable lanes.
for side in [-1,1]:
 x=side*5.31
 box(x,0,2.534,.601,2.93,5.1,'384d62')
 box(x,0,.781,.806,3.203,1.56,'566378')
 box(x,-1.49,3.136,.122,.07,2.998,'ff9051',.84)
 tube((x,0,3.21),(side*3.23,0,5.29),.224,iron,n=5,soft=False)
box(0,0,5.517,46,3.92,.563,'243347')
for y in [-1.937,1.937]:
 box(0,y,5.217,46,.252,.189,iron)
 box(0,y,6.299,46,.168,.126,alloy)
 box(0,y,5.588,46,.257,.079,gold,.68)
 for i in range(-9,9):
  x=2.5*i
  tube((x,y,5.636),(x+1.25,y,6.314),.07,iron,n=4,soft=False,cap=False)
  tube((x+1.25,y,6.314),(x+2.5,y,5.636),.07,iron,n=4,soft=False,cap=False)
for x in (-3.05,0,3.05):box(x,0,5.209,.151,3.63,.081,sun,.91)
finish()
begin('Train')
# The crossing car is translated along the bridge at runtime.
bevel(0,0,1.556,12.41,2.49,2.717,.163,'f7af24')
box(0,0,2.943,11.893,2.273,.143,'b1a577')
box(0,-1.25,1.817,12.181,.044,1.331,'232f49')
for j in range(9):
 x=1.293*(j-4);door=j in (1,4,7)
 if door:box(x,-1.287,1.291,1.18,.039,2.29,'e3922a')
 for k in (-1,1):
  xx=x+k*.274
  quad((xx-.241,-1.312,1.413),(xx+.241,-1.312,1.413),(xx+.241,-1.312,2.29),(xx-.241,-1.312,2.29),sun if not door else 'd8ecdb',.78)
for x in [-4.28,4.28]:box(x,0,.136,2.2,1.86,.431,ink)
finish()

begin('IronArch')
# Brick and copper portals on the Spree crossing.
for s in [-1,1]:
 x=s*5.72
 box(x,0,4.304,2.193,3,8.61,'995353')
 for z in [1.016,6.052,8.61]:box(x,0,z,2.506,3.29,.306,'cd7959')
 for off in [-.516,0,.516]:
  box(x+off,-1.522,4.51,.252,.071,2.261,'1a293e')
  box(x+off,-1.579,4.57,.097,.045,2.053,'ffbe78',.76)
 profile([(x,0,8.7,1.72,1.72),(x,0,9.4,1.125,1.125),(x,0,12.579,.102,.102)],'396574',n=8,s=False)
 tube((x,0,12.51),(x,0,13.781),.056,alloy,n=5)
 box(x,0,13.79,.138,.138,.161,red,1)
for i in range(14):
 a=pi*i/14;b=pi*(i+1)/14
 def P(angle,y,r):return (5.39*cos(angle)*r,y,4.334+3.891*sin(angle)*r)
 quad(P(a,-.52,1.241),P(b,-.52,1.241),P(b,-.52,1),P(a,-.52,1),'ce7559' if i%2 else 'b86657')
 quad(P(a,-.52,1),P(b,-.52,1),P(b,.52,1),P(a,.52,1),iron)
 tube(P(a,-.554,1.04),P(b,-.554,1.04),.048,'ffb376',.97,4,cap=False)
finish()
begin('Arcade')
for s in (-1,1):
 x=4.786*s
 box(x,0,2.129,.555,.79,4.258,'44516e')
 tube((x,0,3.591),(3.423*s,0,5.132),.309,iron,n=4,soft=False)
 tube((4.52*s,-.443,3.62),(3.396*s,-.443,4.936),.063,'b88dff',.85,n=4)
box(0,0,5.184,7.319,.867,.437,iron)
box(0,0,4.946,6.5,.436,.048,'a080ff',.94)
finish()
begin('Gate')
# Concave luminous portal; mint is remapped to amber for express by the shared shader.
for s in (-1,1):
 x=s*1.234
 box(x,0,.351,.291,.441,.707,iron)
 box(x,0,1.264,.169,.261,2.528,ink)
 box(x,-.143,1.244,.094,.051,2.458,mint,1)
 box(x-s*.091,0,1.266,.032,.221,2.446,mint,.88)
 for z in [.268,.51]:box(x,-.232,z,.243,.044,.065,frost,.96)
 tube((x,0,2.483),(.912*s,0,2.815),.137,fibre,n=6,soft=False)
 tube((x,-.154,2.457),(.912*s,-.154,2.803),.063,mint,1,6)
box(0,0,2.819,1.956,.297,.221,fibre)
box(0,-.157,2.804,1.934,.068,.106,mint,1)
for side in (-1,1):box(side*.151,-.178,2.647,.349,.052,.079,frost,1,ry=-side*.504)
finish()
begin('Hazard')
bevel(0,0,.417,1.742,.803,.832,.117,'250f25')
box(0,-.419,.458,1.687,.062,.609,'8a2338')
for i in range(5):
 box((i-2)*.314,-.455,.46,.159,.05,.548,'ffcf9c',.81,ry=.357)
box(0,-.059,.837,1.647,.615,.074,'ff2547',1)
for x in (-.711,.711):box(x,0,.098,.29,1.01,.196,'16192a')
finish()
begin('Finish')
for s in [-1,1]:
 box(4.06*s,0,2,.34,.5,4,iron)
 box(4.06*s,-.26,2,.112,.066,4,mint,1)
box(0,0,4.209,8.49,.62,.792,ink)
for j in range(20):
 for k in range(2):
  if (j+k)%2==0:box((j-9.5)*.406,-.323,4.023+k*.38,.406,.038,.374,frost,.86)
finish()

group('spire')
begin('Fernsehturm')
# A stylized silhouette based on the Berlin TV tower, scaled for the game skyline.
tube((0,0,-13),(0,0,37),1.322,'839aae',n=10,r2=.535)
tube((0,0,30),(0,0,36),.879,iron,n=10,r2=1.35)
profile([(0,0,33.6,.781,.781),(0,0,34.19,2.14,2.14),(0,0,35.39,3.21,3.21),(0,0,36.57,3.51,3.51,'ffbf7e',.89),(0,0,36.885,3.5,3.5,'203f68'),(0,0,37.66,3.46,3.46,'daffe6',.81),(0,0,37.8,3.44,3.44),(0,0,39.18,2.705,2.705),(0,0,40.105,1.14,1.14)],'8bacbe',n=16,s=False)
for i in range(10):tube((0,0,40+i*1.784),(0,0,40+(i+1)*1.784),.414-i*.032,'ff705f' if i%2 else frost,.2,7,r2=.383-i*.032)
tube((0,0,57.84),(0,0,58.4),.192,red,1,6)
finish()

# Preserve an editable viewport with pieces displayed apart. GLBs use assembly origins.
for name,objects in batches.items():
 bpy.ops.object.select_all(action='DESELECT')
 for ob in objects:ob.select_set(True)
 bpy.context.view_layer.objects.active=objects[0]
 bpy.ops.export_scene.gltf(filepath=str(assets/(name+'.glb')),export_format='GLB',use_selection=True,
  export_yup=True,export_materials='NONE',export_vertex_color='ACTIVE',export_all_vertex_colors=True,
  export_normals=True,export_texcoords=True,export_lights=False,export_cameras=False,export_animations=False)
for i,ob in enumerate(batches['district']):ob.location=V(((i%4-2)*37,(i//4+1)*22,0))
batches['spire'][0].location=V((71,43,0))
for ob in batches['courier']:
 if ob.name.startswith(('Shoe','Lower','Upper','Crank')):ob.hide_render=False
bpy.ops.object.select_all(action='DESELECT')
for ob in batches['courier']:ob.select_set(True)
bpy.context.view_layer.objects.active=batches['courier'][0]
bpy.ops.wm.save_as_mainfile(filepath=str(src/'night-shift.blend'),compress=True)

