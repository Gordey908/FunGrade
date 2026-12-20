import bpy, math, os, sys
from mathutils import Vector
from math import sin,cos,pi
from pathlib import Path
out=Path(os.environ.get('FUNGRADE_CHEST_OUT','/tmp/fungrade-chest-render'));out.mkdir(parents=True,exist_ok=True)
bpy.ops.object.select_all(action='SELECT');bpy.ops.object.delete(use_global=False)
scene=bpy.context.scene
scene.render.engine='CYCLES';scene.cycles.samples=32;scene.cycles.use_denoising=False
scene.render.resolution_x=256;scene.render.resolution_y=256;scene.render.resolution_percentage=100
scene.render.film_transparent=True;scene.render.image_settings.file_format='PNG';scene.render.image_settings.color_mode='RGBA'
scene.view_settings.view_transform='AgX'
scene.world.color=(.26,.26,.26)
scene.render.threads_mode='FIXED';scene.render.threads=min(8,os.cpu_count() or 4)
def mat(name,c,metal=0,rough=.4):
 m=bpy.data.materials.new(name);m.diffuse_color=(*c,1);m.use_nodes=True
 n=m.node_tree.nodes.get('Principled BSDF');n.inputs['Base Color'].default_value=(*c,1);n.inputs['Metallic'].default_value=metal;n.inputs['Roughness'].default_value=rough
 return m
body=mat('walnut',(.27,.105,.033),.05,.38);panel=mat('warm wood',(.46,.21,.07),.03,.42)
gold=mat('brass',(.82,.49,.13),.72,.27);dark=mat('dark metal',(.095,.065,.035),.65,.35);inside=mat('inside',(.055,.028,.014),0,.72);steel=mat('edge gold',(.93,.67,.25),.68,.25)
def bevel(o,w=.035):
 mod=o.modifiers.new('Rounded edges','BEVEL');mod.width=w;mod.segments=3
 mod=o.modifiers.new('Weighted normals','WEIGHTED_NORMAL')
def parent(o,p):
 if p:o.parent=p
 return o
def box(name,loc,size,m,p=None,r=.024):
 bpy.ops.mesh.primitive_cube_add(size=1,location=loc);o=bpy.context.object;o.name=name;o.dimensions=size;bpy.ops.object.transform_apply(location=False,rotation=False,scale=True);o.data.materials.append(m)
 if r:bevel(o,r)
 return parent(o,p)
def mesh(name,verts,faces,m,p=None,smooth=(),edge=.0):
 me=bpy.data.meshes.new(name);me.from_pydata(verts,[],faces);me.update();ob=bpy.data.objects.new(name,me);scene.collection.objects.link(ob);me.materials.append(m)
 for i in smooth:me.polygons[i].use_smooth=True
 if edge:bevel(ob,edge)
 return parent(ob,p)
def rivet(name,loc,p=None):
 bpy.ops.mesh.primitive_uv_sphere_add(segments=12,ring_count=6,radius=.039,location=loc);o=bpy.context.object;o.name=name;o.scale=(1,.52,1);o.data.materials.append(steel)
 for f in o.data.polygons:f.use_smooth=True
 return parent(o,p)
root=bpy.data.objects.new('Chest',None);scene.collection.objects.link(root);root.scale.z=1.28
lid=bpy.data.objects.new('Hinge',None);scene.collection.objects.link(lid);lid.parent=root;lid.location=(0,.72,.82)
# hollow body, overlaps and bevels hide all joins
box('Floor',(0,0,.10),(2.22,1.47,.20),body,root,.055)
for y in [-.66,.66]:box('Long wall',(0,y,.47),(2.22,.16,.74),body,root,.044)
for x in [-1.04,1.04]:box('End wall',(x,0,.47),(.16,1.32,.74),body,root,.044)
box('Interior floor',(0,0,.22),(1.96,1.14,.07),inside,root,.025)
# cedar inset panels: separate, simple geometry without UV maps
for y in [-.752,.752]:
 for z in [.35,.53,.71]:box('Wood panel',(0,y,z),(1.91,.035,.15),panel,root,.016)
for x in [-1.133,1.133]:
 for z in [.35,.53,.71]:box('End panel',(x,0,z),(.034,1.12,.15),panel,root,.016)
# brass base and rim with four overlapping edge bars
for z in [.15,.80]:
 for y in [-.75,.75]:box('Long rim',(0,y,z),(2.30,.105,.115),gold,root,.027)
 for x in [-1.11,1.11]:box('Side rim',(x,0,z),(.105,1.49,.115),gold,root,.027)
# vertical corner binding
for x in [-1.04,1.04]:
 for y in [-.759,.759]:
  box('Corner strap',(x,y,.47),(.17,.10,.68),gold,root,.027)
  for z in [.28,.65]:rivet('Rivet',(x,y+(-.057 if y<0 else .057),z),root)
for x in [-1.135,1.135]:
 for y in [-.64,.64]:box('Corner wrap',(x,y,.47),(.10,.17,.68),gold,root,.027)
# Sculpted corner feet, raised lower piping and central inlay.
for x in [-.94,.94]:
 for y in [-.61,.61]:
  box('Armored foot',(x,y,.09),(.33,.32,.19),dark,root,.045)
for y in [-.795,.795]:
 box('Raised lower trim',(0,y,.22),(1.83,.045,.04),steel,root,.012)
 for x in [-.76,.76]:
  box('Inlay bar',(x,y,.46),(.11,.045,.51),gold,root,.014)
  for z in [.31,.61]:rivet('Inlay pin',(x,y+(-.027 if y<0 else .027),z),root)
gem=mat('gem',(.055,.9,.68),.62,.22)
def diamond(name,x,y,z,scale,m,p):
 o=box(name,(x,y,z),(scale,.075,scale),m,p,.014)
 o.rotation_euler.y=pi/4
 return o
diamond('Escutcheon',0,-.802,.44,.34,gold,root)
diamond('Jewel',0,-.86,.44,.21,gem,root)
for x in [-.52,.52]:
 diamond('Brass motif',x,-.784,.44,.095,steel,root)
# round lid solid half-cylinder; coordinates relative to rear hinge
N=36
def arch(name,x0,x1,ry,rz,m,base=0,edge=.012):
 # end caps + curved surface + flat underside; exact shared vertices
 pts=[(-.72+ry*cos(i*pi/N),base+rz*sin(i*pi/N)) for i in range(N+1)]
 verts=[(x,y,z) for x in [x0,x1] for y,z in pts]
 fs=[tuple(range(N,-1,-1)),tuple(range(N+1,2*(N+1)))]
 fs += [(i,i+1,N+2+i,N+1+i) for i in range(N)]
 fs += [(0,N+1,2*N+1,N)]
 return mesh(name,verts,fs,m,lid,range(2,N+2),edge)
arch('Rounded lid',-1.12,1.12,.75,.69,panel,0,.018)
# arch straps are closed solid and cover underlying dome at both ends
for x in [-1.02,1.02,-.61,.61]:
 arch('Solid curved brass band',x-(.105 if abs(x)>.9 else .038),x+(.105 if abs(x)>.9 else .038),.777,.725,gold,-.015,.012)
for y in [-1.47,0.03]:box('Lid rim',(0,y,.015),(2.28,.11,.105),gold,lid,.024)
# latch is attached to lid front; has dark inset and key slot
box('Lock housing',(0,-1.535,-.005),(.42,.15,.36),dark,lid,.05)
box('Lock face',(0,-1.615,-.005),(.32,.075,.28),steel,lid,.04)
box('Key slot',(0,-1.653,-.02),(.047,.014,.10),inside,lid,.012)
for x in [-.12,.12]:rivet('Lock rivet',(x,-1.65,.079),lid)
# side hinges on body rear
for x in [-.70,.70]:box('Hinge bracket',(x,.79,.78),(.26,.13,.18),dark,root,.04)
# camera and studio lighting
def point(obj,target):obj.rotation_euler=(Vector(target)-obj.location).to_track_quat('-Z','Y').to_euler()
bpy.ops.object.camera_add(location=(4,-6,3.4));camera=bpy.context.object;point(camera,(0,0,.95));camera.data.type='ORTHO';camera.data.ortho_scale=3.85;scene.camera=camera
def area(name,loc,power,col,size):
 bpy.ops.object.light_add(type='AREA',location=loc);o=bpy.context.object;o.name=name;o.data.energy=power;o.data.color=col;o.data.shape='DISK';o.data.size=size;point(o,(0,0,.65))
area('Key',(-3,-4,6),670,(1,.86,.68),4)
area('Fill',(4,-3,3),420,(.70,.82,1),4)
area('Rim',(0,4,5),750,(1,.90,.70),3)
# Render all orientations and the opening sequence into individual frames.
scene.render.resolution_x=320;scene.render.resolution_y=320
scene.cycles.samples=24
scene.cycles.pixel_filter_type='BLACKMAN_HARRIS'
scene.cycles.filter_width=1.0
palettes=[((.04,.09,.18),(.12,.22,.39),(.58,.69,.87)),((.014,.13,.11),(.027,.29,.22),(.52,.89,.74)),((.16,.045,.014),(.29,.105,.025),(.90,.53,.10))]
def setcolor(m,c):
 m.diffuse_color=(*c,1);m.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value=(*c,1)
for tier,(base,pan,metal) in enumerate(palettes):
 if os.environ.get('PREVIEW') and tier!=2:continue
 setcolor(body,base);setcolor(panel,pan);setcolor(gold,metal);setcolor(steel,tuple(min(1,v*1.16) for v in metal))
 setcolor(gem,[(.10,.40,.95),(.035,.85,.60),(.95,.19,.035)][tier]);root.rotation_euler.z=0;lid.rotation_euler.x=0
 camera.data.ortho_scale=3.85;point(camera,(0,0,.95))
 scene.render.resolution_x=512;scene.render.resolution_y=512;scene.cycles.samples=64
 scene.render.filepath=str(out/f't{tier}-cover.png');bpy.ops.render.render(write_still=True)
 scene.render.resolution_x=320;scene.render.resolution_y=320;scene.cycles.samples=24
 for f in ([32] if os.environ.get('PREVIEW') else range(33)):
  root.rotation_euler.z=2*pi*f/24 if f<24 else 0
  lid.rotation_euler.x=0 if f<24 else -math.radians((f-23)*105/9)
  k=max(0,(f-23)/9)
  camera.data.ortho_scale=3.85+.65*k
  point(camera,(0,0,.95+.35*k))
  scene.render.filepath=str(out/f't{tier}-{f:02}.png');bpy.ops.render.render(write_still=True)
