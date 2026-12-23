"""Blender: a handheld phone moving around a printed picture on a table, with the true camera pose of every frame.

blender -b -P handheld.py -- PICTURE OUT_DIR WIDTH HEIGHT SECONDS [wall]
"""
import json, math, os, sys
import bpy
from mathutils import Matrix, Vector, noise

picture, out, W, H, seconds = sys.argv[sys.argv.index('--') + 1:][:5]
W, H, FPS = int(W), int(H), 30
frames = int(float(seconds) * FPS)
os.makedirs(out, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

img = bpy.data.images.load(os.path.abspath(picture))
aspect = img.size[1] / img.size[0]


def material(name, build):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    build(n, l, n['Principled BSDF'])
    return m


def cover(n, l, p):
    t = n.new('ShaderNodeTexImage'); t.image = img
    l.new(t.outputs['Color'], p.inputs['Base Color'])
    p.inputs['Roughness'].default_value = 0.42


def wood(n, l, p):
    c = n.new('ShaderNodeTexCoord'); s = n.new('ShaderNodeMapping'); s.inputs['Scale'].default_value = (0.9, 9, 1)
    a = n.new('ShaderNodeTexNoise'); a.inputs['Scale'].default_value = 1.6; a.inputs['Detail'].default_value = 9; a.inputs['Distortion'].default_value = 1.2
    r = n.new('ShaderNodeValToRGB')
    r.color_ramp.elements[0].color, r.color_ramp.elements[0].position = (0.17, 0.085, 0.04, 1), 0.33
    r.color_ramp.elements[1].color, r.color_ramp.elements[1].position = (0.46, 0.27, 0.14, 1), 0.68
    l.new(c.outputs['Object'], s.inputs['Vector']); l.new(s.outputs['Vector'], a.inputs['Vector']); l.new(a.outputs['Fac'], r.inputs['Fac']); l.new(r.outputs['Color'], p.inputs['Base Color'])
    p.inputs['Roughness'].default_value = 0.45


def plain(color, rough=0.6):
    def build(n, l, p):
        p.inputs['Base Color'].default_value = (*color, 1)
        p.inputs['Roughness'].default_value = rough
    return build


def add(op, mat, **k):
    op(**k)
    o = bpy.context.object
    o.data.materials.append(mat)
    return o


# The picture: 1 wide, centre at the origin, lying on a table.
add(bpy.ops.mesh.primitive_plane_add, material('table', wood), size=9, location=(0, 0, -0.045))
paper = add(bpy.ops.mesh.primitive_cube_add, material('pages', plain((0.86, 0.82, 0.74))), size=1, location=(0, 0, -0.0235))
paper.scale = (1, aspect, 0.044)
face = add(bpy.ops.mesh.primitive_plane_add, material('cover', cover), size=1)
face.scale = (1, aspect, 1)
mug = add(bpy.ops.mesh.primitive_cylinder_add, material('mug', plain((0.75, 0.2, 0.12), 0.25)), vertices=64, radius=0.21, depth=0.46, location=(-0.95, 0.75, 0.185))
bpy.ops.object.shade_smooth_by_angle(angle=0.6)
add(bpy.ops.mesh.primitive_cylinder_add, material('tea', plain((0.12, 0.04, 0.015), 0.05)), vertices=48, radius=0.185, depth=0.01, location=(-0.95, 0.75, 0.412))
for i, c in enumerate([(0.9, 0.62, 0.1), (0.1, 0.35, 0.55), (0.75, 0.13, 0.1), (0.12, 0.4, 0.2)]):
    p = add(bpy.ops.mesh.primitive_cylinder_add, material(f'pencil{i}', plain(c, 0.35)), vertices=6, radius=0.018, depth=0.95, location=(0.83 + i * 0.075, -0.05 - i * 0.07, -0.027), rotation=(math.pi / 2, 0, 0.12 + i * 0.09))
note = add(bpy.ops.mesh.primitive_plane_add, material('note', plain((0.93, 0.9, 0.8))), size=1, location=(0.2, 1.35, -0.043), rotation=(0, 0, -0.25))
note.scale = (1.3, 0.9, 1)

world = bpy.data.worlds.new('w'); scene.world = world; world.use_nodes = True
world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.75, 0.83, 1, 1)
world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.55
bpy.ops.object.light_add(type='AREA', location=(-2.4, 2.2, 3.2)); s = bpy.context.object
s.data.energy, s.data.size, s.data.color = 210, 1.6, (1, 0.93, 0.82)
s.rotation_euler = (Vector((0, 0, 0)) - s.location).to_track_quat('-Z', 'Y').to_euler()

cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); scene.collection.objects.link(cam); scene.camera = cam
cam.data.sensor_fit = 'HORIZONTAL' if W >= H else 'VERTICAL'
cam.data.sensor_width = cam.data.sensor_height = 36
cam.data.lens = 27  # 0.75 of the long side, as on phones
cam.data.clip_start = 0.02


def smooth(t, a, b):
    k = min(1, max(0, (t - a) / (b - a)))
    return k * k * (3 - 2 * k)


tall = 1.35 if H > W else 1.0
poses = []
for f in range(frames):
    t = f / FPS
    shake = lambda k, s: noise.noise(Vector((t * s, k * 7.3, 0.5)))
    turn = math.radians(-90 + 34 * math.sin((t - 1) * 0.72) + 3 * shake(1, 1.7))
    rise = math.radians(50 + 13 * math.sin(t * 0.55 + 0.4) + 2.5 * shake(2, 1.9))
    far = (1.95 + 0.38 * math.sin(t * 0.83)) * tall + 0.05 * shake(3, 2.3)
    # Comes in from the side, and later wanders off for a moment.
    away = 1 - smooth(t, 0.4, 1.4) + smooth(t, 9.0, 9.5) * (1 - smooth(t, 10.1, 10.7))
    look = Vector((0.03 * shake(4, 2.1) + away * 1.9, 0.12 + 0.03 * shake(5, 2.4) + away * 0.5, 0.1))
    eye = Vector((math.cos(turn) * math.cos(rise), math.sin(turn) * math.cos(rise), math.sin(rise))) * far + look * 0.4
    q = (look - eye).to_track_quat('-Z', 'Y')
    m = Matrix.Translation(eye) @ q.to_matrix().to_4x4() @ Matrix.Rotation(math.radians(3.5 * shake(6, 1.3)), 4, 'Z')
    cam.matrix_world = m
    cam.keyframe_insert('location', frame=f + 1)
    cam.rotation_mode = 'QUATERNION'
    cam.rotation_quaternion = m.to_quaternion()
    if poses and cam.rotation_quaternion.dot(last) < 0:
        cam.rotation_quaternion.negate()
    last = cam.rotation_quaternion.copy()
    cam.keyframe_insert('rotation_quaternion', frame=f + 1)
    # Tracker convention: picture x right, y down, z into the paper; camera x right, y down, z forward.
    flip = Matrix.Diagonal((1, -1, -1, 1))
    p = flip @ m.inverted() @ flip
    poses.append([list(r) for r in p][:3])
json.dump({'fps': FPS, 'size': [W, H], 'focal': 0.75 * max(W, H), 'aspect': aspect, 'poses': poses}, open(os.path.join(out, 'truth.json'), 'w'))

scene.frame_start, scene.frame_end = 1, frames
r = scene.render
r.engine = 'BLENDER_EEVEE'
r.resolution_x, r.resolution_y, r.resolution_percentage, r.fps = W, H, 100, FPS
scene.eevee.taa_render_samples = 12
r.use_motion_blur, r.motion_blur_shutter = True, 0.25
scene.eevee.use_shadows = True
scene.view_settings.view_transform = 'Standard'
r.image_settings.file_format, r.image_settings.quality = 'JPEG', 93
r.filepath = os.path.join(out, 'f')
bpy.ops.render.render(animation=True)
