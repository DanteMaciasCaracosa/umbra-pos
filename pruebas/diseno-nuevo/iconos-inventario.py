# Iconos isométricos grises de «Inventario» y «Herramientas», como los demás de la barra y el menú.
# Uso: python iconos-inventario.py   (necesita `pip install bpy pillow`)
import math, os
import bpy, bmesh
from mathutils import Vector
from PIL import Image

SALIDA = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'src', 'nuevo', 'img')
# Cada pieza tiene tres tonos: arriba, cara izquierda y cara derecha.
CLARO = (231, 200, 172); MEDIO = (190, 160, 132); OSCURO = (62, 38, 24); BLANCO = (255, 255, 255)


def lineal(v):
    v /= 255
    return v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4


def plano(v):
    m = bpy.data.materials.new(f't{v}'); m.use_nodes = True
    n = m.node_tree.nodes; n.remove(n['Principled BSDF'])
    e = n.new('ShaderNodeEmission'); e.inputs['Color'].default_value = (lineal(v),) * 3 + (1,)
    m.node_tree.links.new(e.outputs[0], n['Material Output'].inputs[0])
    return m


def pinta(o, tonos):
    mats = [plano(v) for v in tonos]
    o.data.materials.clear()
    for m in mats: o.data.materials.append(m)
    mw = o.matrix_world.to_3x3()
    for p in o.data.polygons:
        n = (mw @ p.normal).normalized()
        p.material_index = 0 if n.z > .6 else (1 if -n.y >= n.x else 2)


def solido(pts, z0, z1, tonos):
    bm = bmesh.new()
    f = bm.faces.new([bm.verts.new((x, y, z0)) for x, y in pts])
    r = bmesh.ops.extrude_face_region(bm, geom=[f])
    bmesh.ops.translate(bm, vec=(0, 0, z1 - z0), verts=[v for v in r['geom'] if isinstance(v, bmesh.types.BMVert)])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new('s'); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new('s', me); bpy.context.collection.objects.link(o)
    bpy.context.view_layer.update(); pinta(o, tonos)
    return o


def cubo(x, y, z, dx, dy, dz, tonos):
    return solido([(x - dx / 2, y - dy / 2), (x + dx / 2, y - dy / 2), (x + dx / 2, y + dy / 2), (x - dx / 2, y + dy / 2)], z, z + dz, tonos)


def inventario():
    def paquete(x, y, z, tonos):
        cubo(x, y, z, 1.5, 1.5, 1.3, tonos)
        cinta = OSCURO if tonos != OSCURO else CLARO
        cubo(x, y, z + 1.3, .34, 1.5, .012, cinta)
        cubo(x, y - .756, z + .78, .34, .012, .52, cinta)
    paquete(-.84, 0, 0, CLARO)
    paquete(.84, 0, 0, MEDIO)
    paquete(0, 0, 1.36, OSCURO)


def fallas():
    def llave(z0, z1, tonos):
        # Llave de boca: cabeza abierta arriba a la derecha y mango con punta redonda.
        cab = []
        for i in range(0, 41):
            a = math.radians(38 + i * (360 - 76) / 40)
            cab.append((1.0 * math.cos(a), 1.0 * math.sin(a)))
        cab += [(.18, -.40), (.18, .40)]
        cola = [(.34 * math.cos(math.radians(90 + i * 9)) - 2.65, .34 * math.sin(math.radians(90 + i * 9))) for i in range(21)]
        mango = [(-.7, .34)] + cola + [(-.7, -.34)]
        g = math.radians(45)
        gira = lambda p: (p[0] * math.cos(g) - p[1] * math.sin(g) + .55, p[0] * math.sin(g) + p[1] * math.cos(g) + .55)
        solido([gira(p) for p in cab], z0, z1, tonos)
        solido([gira(p) for p in mango], z0, z1 - .004, tonos)
    llave(0, .55, OSCURO)
    circulo = lambda r: [(.95 + r * math.cos(2 * math.pi * i / 48), -1.05 + r * math.sin(2 * math.pi * i / 48)) for i in range(48)]
    solido(circulo(.86), .1, .62, (190, 160, 132))
    cubo(.95, -.90, .62, .22, .62, .012, (25, 25, 25))
    solido([(x + .0, y) for x, y in [(.95 + .13 * math.cos(2 * math.pi * i / 24), -1.52 + .13 * math.sin(2 * math.pi * i / 24)) for i in range(24)]], .62, .632, (25, 25, 25))


def render(nombre, hacer):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    hacer()
    sc = bpy.context.scene
    cam = bpy.data.cameras.new('c'); cam.type = 'ORTHO'
    co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); sc.camera = co
    giro = (math.radians(60), 0, math.radians(32)) if nombre == 'inventario' else (math.radians(40), 0, math.radians(8))
    co.rotation_euler = giro
    sc.render.resolution_x = sc.render.resolution_y = 600
    bpy.context.view_layer.update()
    pts = [c for o in sc.objects if o.type == 'MESH' for v in o.data.vertices for c in (o.matrix_world @ v.co)]
    loc, escala = co.camera_fit_coords(bpy.context.evaluated_depsgraph_get(), pts)
    atras = co.rotation_euler.to_matrix() @ Vector((0, 0, 1))
    co.location = loc + atras * 20
    cam.ortho_scale = escala * 1.06
    sc.render.engine = 'CYCLES'; sc.cycles.samples = 24
    sc.render.film_transparent = True; sc.view_settings.view_transform = 'Standard'
    tmp = f'/tmp/ico_{nombre}.png'; sc.render.filepath = tmp; sc.render.image_settings.color_mode = 'RGBA'
    bpy.ops.render.render(write_still=True)
    im = Image.open(tmp).convert('RGBA')
    ref = Image.open(os.path.join(SALIDA, 'productos.webp')).size
    im.resize(ref, Image.LANCZOS).save(os.path.join(SALIDA, f'{nombre}.webp'), quality=92, method=6)


for n, f in (('inventario', inventario), ('fallas', fallas)):
    render(n, f); print('listo', n, flush=True)
