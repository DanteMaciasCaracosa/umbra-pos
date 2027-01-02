# Dibuja las imágenes 3D del inventario (negro mate y plata, fondo blanco, sin marcas), como la del polvo.
# Uso: python imagenes-inventario.py [nombre…]   (necesita `pip install bpy pillow`)
import math, os, random, sys
import bpy, bmesh
from mathutils import Vector
from PIL import Image

SALIDA = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'src', 'nuevo', 'img')
random.seed(7)


def material(nombre, color, rugoso=.4, metal=0.0, capa=0.0):
    m = bpy.data.materials.new(nombre); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (color, color, color, 1)
    b.inputs['Roughness'].default_value = rugoso
    b.inputs['Metallic'].default_value = metal
    b.inputs['Coat Weight'].default_value = capa
    if color < .05: b.inputs['Specular IOR Level'].default_value = .14
    return m


def limpia():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    global NEGRO, SATIN, PLATA, PAPEL, GRIS, POLVO
    NEGRO = material('negro', .0035, .40)
    SATIN = material('satin', .006, .27, capa=.12)
    PLATA = material('plata', .62, .27, metal=1.0)
    PAPEL = material('papel', .80, .88)
    GRIS = material('gris', .30, .55)
    POLVO = material('polvo', .86, 1.0)


def objeto(nombre, bm, mat, suave=True, bisel=0.0):
    me = bpy.data.meshes.new(nombre); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(nombre, me); bpy.context.collection.objects.link(o)
    me.materials.append(mat)
    if bisel:
        mod = o.modifiers.new('bisel', 'BEVEL'); mod.width = bisel; mod.segments = 5; mod.limit_method = 'ANGLE'; mod.angle_limit = math.radians(40)
    if suave:
        for p in me.polygons: p.use_smooth = True
        me.set_sharp_from_angle(angle=math.radians(38))
    return o


def torno(perfil, mat, lados=96, pos=(0, 0, 0)):
    """Sólido de revolución: perfil = [(radio, altura), …] de abajo hacia arriba."""
    bm = bmesh.new(); anillos = []
    for r, z in perfil:
        anillos.append([bm.verts.new((r * math.cos(2 * math.pi * i / lados), r * math.sin(2 * math.pi * i / lados), z)) for i in range(lados)])
    for a, b in zip(anillos, anillos[1:]):
        for i in range(lados):
            bm.faces.new((a[i], a[(i + 1) % lados], b[(i + 1) % lados], b[i]))
    bm.faces.new(list(reversed(anillos[0]))); bm.faces.new(anillos[-1])
    o = objeto('torno', bm, mat); o.location = pos
    return o


def lamina(secciones, mat, lados=96, pos=(0, 0, 0), exp=4.0):
    """Cuerpo a partir de secciones (ancho, fondo, altura[, corrimiento_x]) con esquinas redondeadas."""
    bm = bmesh.new(); anillos = []
    for s in secciones:
        a, f, z = s[:3]; dx = s[3] if len(s) > 3 else 0
        pts = []
        for i in range(lados):
            t = 2 * math.pi * i / lados; c, sn = math.cos(t), math.sin(t)
            pts.append(bm.verts.new((dx + a / 2 * math.copysign(abs(c) ** (2 / exp), c), f / 2 * math.copysign(abs(sn) ** (2 / exp), sn), z)))
        anillos.append(pts)
    for p, q in zip(anillos, anillos[1:]):
        for i in range(lados):
            bm.faces.new((p[i], p[(i + 1) % lados], q[(i + 1) % lados], q[i]))
    bm.faces.new(list(reversed(anillos[0]))); bm.faces.new(anillos[-1])
    o = objeto('lamina', bm, mat); o.location = pos
    return o


def caja(dx, dy, dz, mat, pos=(0, 0, 0), bisel=.04, giro=(0, 0, 0)):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=(dx, dy, dz), verts=bm.verts)
    o = objeto('caja', bm, mat, bisel=bisel); o.location = pos; o.rotation_euler = giro
    return o


def tubo(puntos, radio, mat):
    c = bpy.data.curves.new('c', 'CURVE'); c.dimensions = '3D'; c.bevel_depth = radio; c.bevel_resolution = 8; c.use_fill_caps = True
    s = c.splines.new('BEZIER'); s.bezier_points.add(len(puntos) - 1)
    for p, xyz in zip(s.bezier_points, puntos):
        p.co = xyz; p.handle_left_type = p.handle_right_type = 'AUTO'
    c.materials.append(mat)
    o = bpy.data.objects.new('tubo', c); bpy.context.collection.objects.link(o)
    return o


# ---------- productos ----------
def cool_care():
    torno([(.60, 0), (.64, .02), (.64, .09), (.62, .11)], PLATA)
    torno([(.62, .11), (.62, 2.42)], NEGRO)
    torno([(.62, .62), (.624, .63), (.624, .70), (.62, .71)], PLATA)
    torno([(.635, 2.40), (.64, 2.46), (.62, 2.50), (.54, 2.58), (.38, 2.68), (.22, 2.72), (.20, 2.74)], PLATA)
    torno([(.20, 2.73), (.20, 2.84), (.17, 2.87)], PLATA)
    torno([(.10, 2.86), (.10, 2.94)], GRIS)
    torno([(.25, 2.93), (.26, 2.97), (.26, 3.17), (.23, 3.21), (.10, 3.22)], NEGRO)
    tubo([(0, -.22, 3.08), (0, -.40, 3.08)], .045, PLATA)


def after_shave():
    lamina([(1.30, .74, 0), (1.46, .86, .05), (1.50, .90, .18), (1.50, .90, 1.72), (1.42, .84, 1.90), (1.08, .66, 2.02), (.56, .52, 2.08), (.50, .50, 2.22)], SATIN, exp=3.2)
    torno([(.30, 2.20), (.30, 2.30)], PLATA)
    torno([(.40, 2.28), (.42, 2.31), (.42, 2.86), (.38, 2.92), (.2, 2.93)], PLATA)
    lamina([(.94, .02, .62), (.94, .02, 1.34)], PLATA, pos=(0, -.448, 0), exp=8)


def hoja_navaja(pos, giro):
    g = [(-.62, -.17), (-.56, -.22), (.56, -.22), (.62, -.17), (.62, .17), (.56, .22), (-.56, .22), (-.62, .17)]
    bm = bmesh.new()
    vs = [bm.verts.new((x, 0, z)) for x, z in g]
    f = bm.faces.new(vs)
    r = bmesh.ops.extrude_face_region(bm, geom=[f])
    bmesh.ops.translate(bm, vec=(0, .016, 0), verts=[v for v in r['geom'] if isinstance(v, bmesh.types.BMVert)])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = objeto('hoja', bm, PLATA, suave=False, bisel=.004); o.location = pos; o.rotation_euler = giro
    for dx, ancho, alto in ((-.30, .16, .05), (0, .22, .09), (.30, .16, .05)):
        h = caja(ancho, .05, alto, NEGRO, bisel=.02); h.parent = o; h.location = (dx, .008, 0)
    return o


def navajas():
    caja(1.62, .78, 1.10, NEGRO, pos=(.10, .30, .55), bisel=.07, giro=(0, 0, math.radians(14)))
    caja(1.66, .82, .22, PLATA, pos=(.10, .30, 1.20), bisel=.05, giro=(0, 0, math.radians(14)))
    hoja_navaja((-.62, -.62, .225), (math.radians(-9), 0, math.radians(-10)))
    hoja_navaja((.62, -.52, .225), (math.radians(-12), 0, math.radians(22)))


def rollo(pos, radio, alto, nucleo, mat=None, hueco=None):
    mat, hueco = mat or PAPEL, hueco or NEGRO
    n = 96; bm = bmesh.new(); an = []
    for r, z in ((nucleo, 0), (radio - .03, 0), (radio, .03), (radio, alto - .03), (radio - .03, alto), (nucleo, alto), (nucleo, 0)):
        an.append([bm.verts.new((r * math.cos(2 * math.pi * i / n), r * math.sin(2 * math.pi * i / n), z)) for i in range(n)])
    for a, b in zip(an, an[1:]):
        for i in range(n):
            bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    o = objeto('rollo', bm, mat); o.location = pos
    t = torno([(nucleo + .002, .02), (nucleo + .002, alto - .04)], hueco)  # cartón del centro
    bm2 = bmesh.new(); bm2.from_mesh(t.data)
    bmesh.ops.delete(bm2, geom=[f for f in bm2.faces if abs(f.normal.z) > .9], context='FACES_ONLY'); bm2.to_mesh(t.data); bm2.free()
    t.location = pos
    return o


def rollos_collar():
    for i, (dx, dy) in enumerate(((0, 0), (.05, -.02), (-.03, .01))):
        rollo((dx - .35, dy + .20, i * .56), .88, .52, .28)
    r = rollo((.86, -.52, 0), .62, .52, .22)
    tira = tubo([(.60, -1.14, .26), (.10, -1.25, .26), (-.55, -1.16, .26)], .012, PAPEL)
    bm = bmesh.new()
    pts = [(.86, -1.14), (.40, -1.22), (-.05, -1.27), (-.55, -1.18)]
    filas = [[bm.verts.new((x, y, z)) for z in (.04, .50)] for x, y in pts]
    for a, b in zip(filas, filas[1:]): bm.faces.new((a[0], a[1], b[1], b[0]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = objeto('tira', bm, PAPEL); o.modifiers.new('grosor', 'SOLIDIFY').thickness = .012
    bpy.data.objects.remove(tira)


def gel():
    torno([(.46, 0), (.50, .03), (.50, .46), (.47, .50)], PLATA)
    sec = [(.84, .84, .50), (.98, .98, .66), (1.14, .98, .95), (1.28, .86, 1.55), (1.40, .62, 2.15), (1.48, .36, 2.70), (1.52, .12, 3.05), (1.52, .09, 3.12)]
    lamina(sec, NEGRO, exp=2.2)
    caja(1.54, .11, .22, NEGRO, pos=(0, 0, 3.20), bisel=.025)
    for i in range(15): caja(.028, .125, .18, SATIN, pos=(-.69 + i * .099, 0, 3.20), bisel=.008)
    torno([(.432, .50), (.432, .56)], PLATA)


def papel_higienico():
    for x, y, z in ((-.74, .35, 0), (.74, .35, 0), (-.74, .35, 1.36), (.74, .35, 1.36), (.02, -1.05, 0)):
        rollo((x, y, z), .72, 1.34, .26, hueco=GRIS)
    for z in (0, 1.36):
        for x in (-.74, .74):
            torno_hueco(.728, z + .42, z + .92, (x, .35, 0))
    torno_hueco(.728, .42, .92, (.02, -1.05, 0))


def torno_hueco(radio, z0, z1, pos):
    n = 96; bm = bmesh.new()
    an = [[bm.verts.new((radio * math.cos(2 * math.pi * i / n), radio * math.sin(2 * math.pi * i / n), z)) for i in range(n)] for z in (z0, z1)]
    for i in range(n): bm.faces.new((an[0][i], an[0][(i + 1) % n], an[1][(i + 1) % n], an[1][i]))
    o = objeto('banda', bm, NEGRO); o.location = pos
    return o


def jabon_manos():
    lamina([(1.12, 1.12, 0), (1.28, 1.28, .06), (1.30, 1.30, .20), (1.30, 1.30, 1.80), (1.18, 1.18, 2.04), (.76, .76, 2.22), (.46, .46, 2.28), (.44, .44, 2.36)], SATIN, exp=2.0)
    torno([(.30, 2.34), (.31, 2.36), (.31, 2.60), (.27, 2.63)], PLATA)
    torno([(.09, 2.62), (.09, 3.04)], PLATA)
    torno([(.20, 3.02), (.21, 3.05), (.21, 3.22), (.17, 3.26)], NEGRO)
    tubo([(.0, 0, 3.15), (-.42, -.18, 3.15), (-.80, -.34, 3.10), (-.90, -.38, 2.94)], .085, NEGRO)


def limpiador_pisos():
    lamina([(1.20, .70, 0), (1.34, .82, .06), (1.36, .84, .20), (1.24, .80, 1.10), (1.36, .84, 2.10), (1.34, .82, 2.55), (1.10, .72, 2.86, -.06), (.66, .56, 3.08, -.16), (.46, .46, 3.18, -.20), (.44, .44, 3.32, -.20)], NEGRO, exp=3.0)
    torno([(.29, 3.30), (.31, 3.33), (.31, 3.68), (.28, 3.72)], PLATA, pos=(-.20, 0, 0))
    lamina([(1.274, .81, .92), (1.254, .80, 1.10), (1.30, .826, 1.55)], PLATA, exp=3.0)


def cloro():
    o = lamina([(1.70, .96, 0), (1.90, 1.12, .08), (1.92, 1.14, .24), (1.92, 1.14, 2.30), (1.80, 1.06, 2.56), (1.40, .88, 2.74), (1.10, .76, 2.82)], PLATA if False else NEGRO, exp=4.2)
    corte = lamina([(.70, 1.6, 1.84, .34), (.86, 1.6, 2.02, .36), (.84, 1.6, 2.36, .34), (.62, 1.6, 2.50, .30)], NEGRO, exp=2.6)
    b = o.modifiers.new('asa', 'BOOLEAN'); b.operation = 'DIFFERENCE'; b.object = corte; b.solver = 'EXACT'
    bis = o.modifiers.new('bisel', 'BEVEL'); bis.width = .07; bis.segments = 5; bis.limit_method = 'ANGLE'; bis.angle_limit = math.radians(40)
    corte.hide_render = True; corte.hide_viewport = False; corte['fuera'] = True
    torno([(.30, 2.80), (.30, 2.98)], NEGRO, pos=(-.46, 0, 0))
    torno([(.36, 2.96), (.38, 2.99), (.38, 3.28), (.35, 3.32)], PLATA, pos=(-.46, 0, 0))
    for i in range(36):
        a = 2 * math.pi * i / 36
        caja(.022, .022, .24, PLATA, pos=(-.46 + .378 * math.cos(a), .378 * math.sin(a), 3.13), bisel=.006, giro=(0, 0, a))
    lamina([(1.932, 1.152, .62), (1.932, 1.152, 1.34)], PLATA, exp=4.2)


def jabon_polvo():
    g = math.radians(-18)
    caja(1.86, .92, 2.46, NEGRO, pos=(.25, .40, 1.23), bisel=.08, giro=(0, 0, g))
    caja(1.875, .935, .34, PLATA, pos=(.25, .40, 1.36), bisel=.02, giro=(0, 0, g))
    # cucharón con polvo
    cx, cy = -.72, -.66
    torno([(.40, 0), (.47, .04), (.56, .52), (.57, .55), (.53, .55), (.45, .10), (.40, .08)], PLATA, pos=(cx, cy, 0))
    tubo([(cx - .50, cy - .10, .45), (cx - .98, cy - .32, .52), (cx - 1.30, cy - .46, .56)], .09, PLATA)
    torno([(.50, .40), (.48, .48), (.38, .60), (.24, .70), (.08, .76), (.01, .77)], POLVO, pos=(cx, cy, 0))
    for _ in range(420):
        a, r = random.uniform(0, 6.283), random.uniform(0, .47) ** 1
        z = .77 - .33 * (r / .48) ** 2
        caja(.03, .03, .03, POLVO, pos=(cx + r * math.cos(a), cy + r * math.sin(a), z), bisel=.01, giro=(a, r * 9, a * 2))


PRODUCTOS = {'inv_cool_care': cool_care, 'inv_after_shave': after_shave, 'inv_navajas': navajas, 'inv_rollos_collar': rollos_collar,
             'inv_gel': gel, 'inv_papel_higienico': papel_higienico, 'inv_jabon_manos': jabon_manos, 'inv_limpiador_pisos': limpiador_pisos,
             'inv_cloro': cloro, 'inv_jabon_polvo': jabon_polvo}


# ---------- estudio ----------
def luz(nombre, pos, potencia, tam, tam_y=None):
    l = bpy.data.lights.new(nombre, 'AREA'); l.energy = potencia; l.size = tam
    if tam_y: l.shape = 'RECTANGLE'; l.size_y = tam_y
    o = bpy.data.objects.new(nombre, l); bpy.context.collection.objects.link(o); o.location = pos
    o.rotation_euler = (Vector((0, 0, 1.4)) - Vector(pos)).to_track_quat('-Z', 'Y').to_euler()
    o.visible_camera = False
    return o


def render(nombre, ruta):
    limpia(); PRODUCTOS[nombre]()
    sc = bpy.context.scene
    bpy.context.view_layer.update()
    puntos = []
    dg = bpy.context.evaluated_depsgraph_get()
    for o in sc.objects:
        if o.type in ('MESH', 'CURVE') and not o.get('fuera'):
            e = o.evaluated_get(dg); me = e.to_mesh()
            puntos += [e.matrix_world @ v.co for v in me.vertices]; e.to_mesh_clear()
    bpy.ops.mesh.primitive_plane_add(size=60, location=(0, 0, -.001))
    piso = bpy.context.object; piso.is_shadow_catcher = True
    cam = bpy.data.cameras.new('cam'); cam.lens = 110
    co = bpy.data.objects.new('cam', cam); sc.collection.objects.link(co); sc.camera = co
    elev = math.radians(13)
    co.rotation_euler = (math.radians(90) - elev, 0, 0)
    sc.render.resolution_x = sc.render.resolution_y = 600
    bpy.context.view_layer.update()
    loc, _ = co.camera_fit_coords(bpy.context.evaluated_depsgraph_get(), [c for p in puntos for c in p])
    centro = sum(puntos, Vector()) / len(puntos)
    co.location = loc + (loc - centro) * .10
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
    f = w.node_tree.nodes['Background']; f.inputs['Color'].default_value = (1, 1, 1, 1); f.inputs['Strength'].default_value = .40
    luz('principal', (-4.5, -5.0, 7.0), 470, 4.0)
    luz('relleno', (5.5, -3.0, 2.6), 90, 1.2, 5.0)
    luz('filo', (-5.0, 1.2, 2.8), 170, .7, 5.0)
    luz('atras', (3.0, 4.5, 5.5), 260, 2.0)
    sc.render.engine = 'CYCLES'; sc.cycles.samples = 72; sc.cycles.use_denoising = True
    sc.render.film_transparent = True
    sc.view_settings.view_transform = 'Standard'
    tmp = f'/tmp/{nombre}.png'; sc.render.filepath = tmp; sc.render.image_settings.color_mode = 'RGBA'
    bpy.ops.render.render(write_still=True)
    # Segunda toma sin el producto: lo que ya salía gris en el piso vacío se resta, para dejar el fondo blanco limpio.
    for o in sc.objects:
        if o.type in ('MESH', 'CURVE') and o != piso: o.hide_render = True
    vacio = f'/tmp/{nombre}_vacio.png'; sc.render.filepath = vacio; sc.cycles.samples = 24
    bpy.ops.render.render(write_still=True)
    im = Image.open(tmp).convert('RGBA')
    px, base = im.load(), Image.open(vacio).convert('RGBA').load()
    for y in range(im.height):
        for x in range(im.width):
            r, g, b, a = px[x, y]
            if a < 250 and r < 8 and g < 8 and b < 8:  # sombra: más suave y sin el tono del piso vacío
                a0 = base[x, y][3]
                resto = max(0, (a - a0) * 255 / max(1, 255 - a0) - 6)
                px[x, y] = (r, g, b, int(resto * .55))
    blanco = Image.new('RGBA', im.size, (255, 255, 255, 255))
    blanco.alpha_composite(im)
    blanco.convert('RGB').resize((400, 400), Image.LANCZOS).save(ruta, quality=88, method=6)


if __name__ == '__main__':
    for n in (sys.argv[1:] or PRODUCTOS):
        render(n, os.path.join(SALIDA, f'{n}.webp'))
        print('listo', n, flush=True)
