"""Offline artistic rendering of the already-distributed HRA brain geometry.
Run from repository root: blender -b -t 4 --python docs/brand/render_brain_mark.py
No Home Assistant or remote data. See brain-anatomy-attribution-v1.txt.
"""
from pathlib import Path
import struct
import bpy
from mathutils import Vector

BASE=Path('custom_components/pilotsuite_single_action')
OUT=Path('docs/brand/brain-mark.png').resolve()
if OUT.exists():raise RuntimeError('Back up the existing render before replacing it')
verts=[(x,-z,y) for x,y,z,*_ in struct.iter_unpack('<6f',(BASE/'brain-anatomy-vertices-v1.bin').read_bytes())]
faces=list(struct.iter_unpack('<3I',(BASE/'brain-anatomy-indices-v1.bin').read_bytes()))
assert len(verts)==25894 and len(faces)==51514 and max(max(f) for f in faces)<len(verts)
bpy.ops.object.select_all(action='SELECT');bpy.ops.object.delete(use_global=False)
mesh=bpy.data.meshes.new('HRA exterior mesh');mesh.from_pydata(verts,[],faces);mesh.update()
brain=bpy.data.objects.new('Artistic HRA outer brain',mesh);bpy.context.collection.objects.link(brain)
for p in mesh.polygons:p.use_smooth=True
material=bpy.data.materials.new('Neural cyan to violet');material.use_nodes=True
n=material.node_tree.nodes; l=material.node_tree.links; bs=n.get('Principled BSDF')
bs.inputs['Metallic'].default_value=.28;bs.inputs['Roughness'].default_value=.32
bs.inputs['Emission Strength'].default_value=.13
coord=n.new('ShaderNodeTexCoord');sep=n.new('ShaderNodeSeparateXYZ');ramp=n.new('ShaderNodeValToRGB');l.new(coord.outputs['Generated'],sep.inputs[0]);l.new(sep.outputs['X'],ramp.inputs[0]);
ramp.color_ramp.elements[0].position=.05;ramp.color_ramp.elements[0].color=(.018,.33,.72,1)
ramp.color_ramp.elements[1].position=.95;ramp.color_ramp.elements[1].color=(.36,.055,.72,1)
mid=ramp.color_ramp.elements.new(.5);mid.color=(.075,.18,.45,1)
l.new(ramp.outputs[0],bs.inputs['Base Color']);l.new(ramp.outputs[0],bs.inputs['Emission Color']);brain.data.materials.append(material)
scene=bpy.context.scene;scene.render.engine='CYCLES';scene.cycles.samples=64;scene.cycles.use_denoising=False
scene.render.resolution_x=512;scene.render.resolution_y=512;scene.render.resolution_percentage=100
scene.render.image_settings.file_format='PNG';scene.render.image_settings.color_mode='RGBA';scene.render.film_transparent=True
scene.render.filepath=str(OUT);scene.view_settings.view_transform='AgX';scene.view_settings.look='AgX - Medium High Contrast';scene.view_settings.exposure=-.25;scene.world.color=(.07,.07,.07)
# Orthographic 3/4 view from front/right and above, looking at the full volume.
camloc=Vector((6,-8,4.4));target=Vector((0,0,0));forward=(target-camloc).normalized()
bpy.ops.object.camera_add(location=camloc);cam=bpy.context.object;cam.rotation_euler=forward.to_track_quat('-Z','Y').to_euler();cam.data.type='ORTHO';cam.data.ortho_scale=4.6;scene.camera=cam
right=cam.rotation_euler.to_matrix()@Vector((1,0,0));up=cam.rotation_euler.to_matrix()@Vector((0,1,0))
def area(name,pos,color,power,size):
 bpy.ops.object.light_add(type='AREA',location=pos);o=bpy.context.object;o.name=name;o.rotation_euler=(-o.location).to_track_quat('-Z','Y').to_euler();o.data.energy=power;o.data.color=color;o.data.shape='DISK';o.data.size=size
area('Cyan key',camloc+right*-4+up*2,(.12,.75,1),1050,5)
area('Violet rim',camloc+right*5+up*1,(.64,.22,1),1100,4)
area('Cool top',Vector((-3,2,6)),(.30,.60,1),650,5)
area('Neutral front',camloc.normalized()*5,(.55,.75,1),220,4)
# Artistic, synthetic network points projected onto the visible outer surface.
# No medically or household-relevant identity or connection is represented.
def em(name,color,power):
 m=bpy.data.materials.new(name);m.use_nodes=True;nt=m.node_tree;nt.nodes.clear();out=nt.nodes.new('ShaderNodeOutputMaterial');sh=nt.nodes.new('ShaderNodeEmission');sh.inputs['Color'].default_value=(*color,1);sh.inputs['Strength'].default_value=power;nt.links.new(sh.outputs[0],out.inputs[0]);return m
cyan=em('Cyan link',(.025,.85,1),2.2);violet=em('Violet link',(.65,.10,1),2.4);white=em('Bright nodes',(.72,.93,1),3.7)
bpy.context.view_layer.update();deps=bpy.context.evaluated_depsgraph_get();points=[]
for u,v in [(-.98,.42),(-.47,-.44),(-.1,.88),(.58,.47),(1.04,-.22),(.27,-.78)]:
 hit,loc,normal,*_=scene.ray_cast(deps,camloc+right*u+up*v,forward)
 if not hit: raise RuntimeError(f'No surface at selected artwork position {u,v}')
 points.append(loc-forward*.055)
for point in points:
 bpy.ops.mesh.primitive_uv_sphere_add(segments=16,ring_count=8,radius=.065,location=point);bpy.context.object.data.materials.append(white)
for i,j,material in [(0,1,cyan),(0,2,cyan),(1,3,cyan),(2,3,violet),(3,4,violet),(3,5,violet),(1,5,cyan)]:
 a,b=points[i],points[j];curve=bpy.data.curves.new('Decorative neural connection','CURVE');curve.dimensions='3D';curve.resolution_u=16;curve.bevel_depth=.022;curve.bevel_resolution=3
 spline=curve.splines.new('BEZIER');spline.bezier_points.add(2)
 for point,co in zip(spline.bezier_points,[a,(a+b)*.5-forward*.24,b]):point.co=co;point.handle_left_type=point.handle_right_type='AUTO'
 obj=bpy.data.objects.new('Illustrative link',curve);bpy.context.collection.objects.link(obj);obj.data.materials.append(material)
bpy.ops.render.render(write_still=True)
