# Imágenes 3D del inventario y de las herramientas, con el mismo aspecto que la del polvo: negro mate total,
# blancos apenas apagados para que no se pierdan en el fondo, luz de estudio suave y sombra solo de contacto.
# Uso: python imagenes-inventario.py [nombre…]   (necesita `pip install bpy pillow`)
import math, os, random, sys
import bpy, bmesh
from mathutils import Vector
from PIL import Image, ImageChops, ImageDraw, ImageFilter

SALIDA = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'src', 'nuevo', 'img')
TAU = 2 * math.pi


# ---------- materiales ----------
def material(nombre, color, rugoso=.4, metal=0.0, brillo=.5, grano=0.0, escala=90):
    m = bpy.data.materials.new(nombre); m.use_nodes = True
    n, une = m.node_tree.nodes, m.node_tree.links.new
    b = n['Principled BSDF']
    b.inputs['Base Color'].default_value = (color, color, color, 1)
    b.inputs['Roughness'].default_value = rugoso
    b.inputs['Metallic'].default_value = metal
    b.inputs['Specular IOR Level'].default_value = brillo
    if grano:  # la textura fina del plástico mate o del papel: sin ella todo parece dibujo
        co, ru, bu = n.new('ShaderNodeTexCoord'), n.new('ShaderNodeTexNoise'), n.new('ShaderNodeBump')
        ru.inputs['Scale'].default_value = escala; ru.inputs['Detail'].default_value = 3
        bu.inputs['Strength'].default_value = grano; bu.inputs['Distance'].default_value = .02
        une(co.outputs['Object'], ru.inputs['Vector']); une(ru.outputs['Fac'], bu.inputs['Height']); une(bu.outputs['Normal'], b.inputs['Normal'])
    return m


def limpia():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    global NEGRO, TAPA, HUECO, PAPEL, PAPELN, CARTON, ACERO, POLVO, GRAFITO, CERDA
    NEGRO = material('negro', .0065, .40, brillo=.32, grano=.10, escala=70)
    TAPA = material('tapa', .0065, .33, brillo=.32, grano=.06, escala=110)
    HUECO = material('hueco', .001, .8, brillo=.05)
    PAPEL = material('papel', .60, .93, brillo=.12, grano=.45, escala=38)
    PAPELN = material('papel negro', .0085, .72, brillo=.22, grano=.45, escala=38)  # tiras de cuello negras
    CARTON = material('carton', .22, .9, brillo=.1, grano=.35, escala=55)
    ACERO = material('acero', .36, .30, metal=1.0, grano=.04, escala=140)
    POLVO = material('polvo', .66, 1.0, brillo=.05, grano=.8, escala=45)
    GRAFITO = material('grafito', .035, .30, metal=1.0)  # cuchillas y metal en negro
    CERDA = material('cerda', .006, .42, brillo=.3)


# ---------- geometría ----------
def objeto(nombre, bm, mat, suave=True, bisel=0.0, quiebre=36):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(nombre); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(nombre, me); bpy.context.collection.objects.link(o)
    me.materials.append(mat)
    if bisel:
        mod = o.modifiers.new('bisel', 'BEVEL'); mod.width = bisel; mod.segments = 6; mod.limit_method = 'ANGLE'; mod.angle_limit = math.radians(40)
    if suave:
        for p in me.polygons: p.use_smooth = True
        me.set_sharp_from_angle(angle=math.radians(quiebre))
    return o


def aros(bm, anillos, tapas=True):
    vs = [[bm.verts.new(p) for p in a] for a in anillos]
    n = len(vs[0])
    for a, b in zip(vs, vs[1:]):
        for i in range(n):
            bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    if tapas:
        bm.faces.new(list(reversed(vs[0]))); bm.faces.new(vs[-1])


def torno(perfil, mat, lados=160, pos=(0, 0, 0), bisel=0.0, tapas=True, giro=(0, 0, 0)):
    """Sólido de revolución: perfil = [(radio, altura), …] de abajo hacia arriba."""
    bm = bmesh.new()
    aros(bm, [[(r * math.cos(TAU * i / lados), r * math.sin(TAU * i / lados), z) for i in range(lados)] for r, z in perfil], tapas)
    o = objeto('torno', bm, mat, bisel=bisel); o.location = pos; o.rotation_euler = giro
    return o


def estriado(radio, z0, z1, mat, dientes=56, prof=.016, pos=(0, 0, 0), bisel=.012, giro=(0, 0, 0)):
    """Tapa o empuñadura con estrías."""
    lados = dientes * 6
    def r(i): return radio - (prof if i % 6 >= 3 else 0)
    bm = bmesh.new()
    aros(bm, [[(r(i) * math.cos(TAU * i / lados), r(i) * math.sin(TAU * i / lados), z) for i in range(lados)] for z in (z0, z1)])
    o = objeto('estriado', bm, mat, bisel=bisel, quiebre=30); o.location = pos; o.rotation_euler = giro
    return o


def suaviza(secciones, pasos=7):
    """Curva que pasa por las secciones, para que hombros y asas no se vean en gajos."""
    p = [tuple(s) + (0,) * (4 - len(s)) for s in secciones]
    salida = []
    for i in range(len(p) - 1):
        a, b, c, d = p[max(i - 1, 0)], p[i], p[i + 1], p[min(i + 2, len(p) - 1)]
        for k in range(pasos):
            t = k / pasos
            v = [.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3) for j in range(4)]
            v[2] = b[2] + (c[2] - b[2]) * t  # la altura avanza pareja: nunca se dobla sobre sí misma
            salida.append(tuple(v))
    return salida + [p[-1]]


def lamina(secciones, mat, lados=160, pos=(0, 0, 0), exp=4.0, bisel=0.0, giro=(0, 0, 0), suave=True):
    """Cuerpo a partir de secciones (ancho, fondo, altura[, corrimiento_x]) con esquinas redondeadas."""
    if suave: secciones = suaviza(secciones)
    anillos = []
    for s in secciones:
        a, f, z = s[:3]; dx = s[3] if len(s) > 3 else 0
        pts = []
        for i in range(lados):
            t = TAU * i / lados; c, sn = math.cos(t), math.sin(t)
            pts.append((dx + a / 2 * math.copysign(abs(c) ** (2 / exp), c), f / 2 * math.copysign(abs(sn) ** (2 / exp), sn), z))
        anillos.append(pts)
    bm = bmesh.new(); aros(bm, anillos)
    o = objeto('lamina', bm, mat, bisel=bisel); o.location = pos; o.rotation_euler = giro
    return o


def placa(contorno, grosor, mat, bisel=.02, pos=(0, 0, 0), giro=(0, 0, 0)):
    """Pieza plana recortada en el plano de frente: contorno = [(x, z), …]."""
    bm = bmesh.new()
    f = bm.faces.new([bm.verts.new((x, -grosor / 2, z)) for x, z in contorno])
    r = bmesh.ops.extrude_face_region(bm, geom=[f])
    bmesh.ops.translate(bm, vec=(0, grosor, 0), verts=[v for v in r['geom'] if isinstance(v, bmesh.types.BMVert)])
    o = objeto('placa', bm, mat, bisel=bisel); o.location = pos; o.rotation_euler = giro
    return o


def caja(dx, dy, dz, mat, pos=(0, 0, 0), bisel=.04, giro=(0, 0, 0)):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=(dx, dy, dz), verts=bm.verts)
    o = objeto('caja', bm, mat, bisel=bisel); o.location = pos; o.rotation_euler = giro
    return o


def tubo(puntos, radio, mat, grosores=None, cerrado=False):
    c = bpy.data.curves.new('c', 'CURVE'); c.dimensions = '3D'; c.bevel_depth = radio; c.bevel_resolution = 14; c.use_fill_caps = True; c.resolution_u = 32
    s = c.splines.new('BEZIER'); s.bezier_points.add(len(puntos) - 1)
    for i, (p, xyz) in enumerate(zip(s.bezier_points, puntos)):
        p.co = xyz; p.handle_left_type = p.handle_right_type = 'AUTO'
        if grosores: p.radius = grosores[i]
    s.use_cyclic_u = cerrado
    c.materials.append(mat)
    o = bpy.data.objects.new('tubo', c); bpy.context.collection.objects.link(o)
    return o


def junta(giro_z=0.0, giro_x=0.0, giro_y=0.0):
    """Gira el conjunto ya armado (para verlo en tres cuartos)."""
    e = bpy.data.objects.new('eje', None); bpy.context.collection.objects.link(e)
    for o in list(bpy.context.scene.objects):
        if o != e and o.parent is None: o.parent = e
    e.rotation_euler = (giro_x, giro_y, giro_z)


# ---------- productos ----------
def cool_care():
    torno([(.54, .03), (.60, 0), (.645, .02), (.655, .06), (.645, .10), (.622, .12), (.62, .15),
           (.62, 2.36), (.622, 2.39), (.648, 2.42), (.652, 2.47), (.630, 2.50), (.600, 2.505),
           (.575, 2.56), (.50, 2.65), (.38, 2.725), (.27, 2.755), (.25, 2.77), (.25, 2.815), (.225, 2.83), (.14, 2.84)], NEGRO)
    torno([(.085, 2.83), (.085, 2.95)], TAPA)
    torno([(.235, 2.935), (.255, 2.955), (.258, 3.17), (.245, 3.215), (.205, 3.235), (.10, 3.24), (.09, 3.228)], TAPA)
    tubo([(0, -.22, 3.11), (0, -.34, 3.11)], .045, TAPA)
    tubo([(0, -.335, 3.11), (0, -.343, 3.11)], .016, HUECO)


def after_shave():
    lamina([(1.26, .70, .02), (1.42, .82, 0), (1.52, .92, .07), (1.54, .94, .16), (1.54, .94, 1.74), (1.52, .92, 1.86), (1.40, .84, 1.98), (1.10, .68, 2.065), (.66, .56, 2.10), (.56, .52, 2.13), (.54, .50, 2.24)], NEGRO, exp=3.6)
    torno([(.30, 2.20), (.30, 2.30)], NEGRO)
    torno([(.40, 2.275), (.425, 2.30), (.43, 2.34), (.425, 2.35)], TAPA)
    estriado(.43, 2.35, 2.86, TAPA, dientes=64, prof=.012)
    torno([(.425, 2.855), (.43, 2.87), (.43, 2.90), (.40, 2.935), (.30, 2.945)], TAPA)


def gel():
    # Parado sobre su tapa: el tubo se aplana hacia arriba y termina en el sellado.
    torno([(.54, 0), (.575, .015), (.59, .05), (.59, .50), (.575, .53), (.53, .545)], TAPA)
    caja(.34, .06, .05, HUECO, pos=(0, -.575, .50), bisel=.02)
    sec = [(.96, .96, .545), (1.00, 1.00, .60), (1.06, 1.00, .80), (1.16, .94, 1.15), (1.28, .80, 1.70), (1.40, .58, 2.30), (1.48, .34, 2.80), (1.52, .16, 3.10), (1.53, .085, 3.20)]
    lamina(sec, NEGRO, exp=2.25)
    caja(1.55, .095, .24, NEGRO, pos=(0, 0, 3.30), bisel=.022)
    for i in range(31): caja(.022, .108, .19, NEGRO, pos=(-.72 + i * .048, 0, 3.30), bisel=.008)


def jabon_manos():
    lamina([(1.16, 1.16, .02), (1.28, 1.28, 0), (1.36, 1.36, .07), (1.37, 1.37, .16), (1.37, 1.37, 1.86), (1.34, 1.34, 1.98), (1.20, 1.20, 2.13), (.96, .96, 2.24), (.64, .64, 2.31), (.52, .52, 2.34), (.50, .50, 2.42)], NEGRO, exp=2.0)
    estriado(.33, 2.40, 2.66, TAPA, dientes=46, prof=.012)
    torno([(.20, 2.65), (.22, 2.67), (.22, 2.74), (.13, 2.76)], TAPA)
    torno([(.085, 2.74), (.085, 3.07)], TAPA)
    torno([(.19, 3.05), (.21, 3.08), (.215, 3.22), (.20, 3.27), (.15, 3.295), (.05, 3.30)], TAPA)
    tubo([(-.05, -.02, 3.185), (-.48, -.19, 3.19), (-.80, -.32, 3.15), (-.93, -.37, 2.99)], .085, TAPA, grosores=[1.05, .92, .82, .68])


def limpiador_pisos():
    lamina([(1.16, .68, .02), (1.30, .80, 0), (1.38, .86, .08), (1.39, .87, .20), (1.30, .83, .72), (1.23, .80, 1.12), (1.28, .83, 1.55), (1.39, .87, 2.12), (1.40, .87, 2.46), (1.33, .84, 2.66, -.02), (1.06, .73, 2.90, -.09), (.72, .59, 3.08, -.17), (.52, .51, 3.17, -.21), (.49, .49, 3.22, -.22), (.48, .48, 3.34, -.22)], NEGRO, exp=3.2)
    torno([(.315, 3.33), (.335, 3.35), (.335, 3.39)], TAPA, pos=(-.22, 0, 0))
    estriado(.33, 3.39, 3.78, TAPA, dientes=50, prof=.013, pos=(-.22, 0, 0))
    torno([(.328, 3.775), (.315, 3.80), (.27, 3.815)], TAPA, pos=(-.22, 0, 0))


def cloro():
    o = lamina([(1.62, .90, .02), (1.80, 1.04, 0), (1.92, 1.14, .09), (1.94, 1.15, .22), (1.94, 1.15, 2.28), (1.90, 1.12, 2.45), (1.76, 1.03, 2.62), (1.48, .90, 2.75), (1.20, .80, 2.82)], NEGRO, exp=4.6)
    corte = lamina([(.86 * math.sqrt(max(.04, 1 - ((z - 2.14) / .37) ** 2)), 1.9, z, .36) for z in [1.775 + .73 * k / 18 for k in range(19)]], NEGRO, exp=2.4, suave=False)
    b = o.modifiers.new('asa', 'BOOLEAN'); b.operation = 'DIFFERENCE'; b.object = corte; b.solver = 'EXACT'
    bis = o.modifiers.new('bisel', 'BEVEL'); bis.width = .11; bis.segments = 8; bis.limit_method = 'ANGLE'; bis.angle_limit = math.radians(50)
    corte.hide_render = True; corte['fuera'] = True
    torno([(.33, 2.78), (.33, 2.96)], NEGRO, pos=(-.44, 0, 0))
    torno([(.40, 2.945), (.425, 2.97), (.425, 3.00)], TAPA, pos=(-.44, 0, 0))
    estriado(.42, 3.00, 3.34, TAPA, dientes=54, prof=.016, pos=(-.44, 0, 0))
    torno([(.418, 3.335), (.40, 3.365), (.33, 3.375)], TAPA, pos=(-.44, 0, 0))


def jabon_polvo():
    g = math.radians(-17)
    caja(1.80, .86, 2.34, NEGRO, pos=(.30, .42, 1.17), bisel=.045, giro=(0, 0, g))
    caja(1.803, .863, .012, HUECO, pos=(.30, .42, 2.07), bisel=.002, giro=(0, 0, g))  # junta de la tapa
    cx, cy = -.66, -.66
    torno([(.38, 0), (.46, .03), (.49, .08), (.56, .50), (.585, .535), (.57, .55), (.545, .545), (.52, .50), (.46, .14), (.40, .10)], TAPA, pos=(cx, cy, 0), tapas=False)
    torno([(.02, .01), (.40, .01)], TAPA, pos=(cx, cy, 0))
    tubo([(cx - .50, cy - .09, .44), (cx - .86, cy - .26, .50), (cx - 1.20, cy - .42, .53)], .085, TAPA, grosores=[1.0, .95, 1.15])
    torno([(.50, .40), (.50, .47), (.44, .55), (.33, .64), (.19, .71), (.07, .745), (.005, .75)], POLVO, pos=(cx, cy, 0))
    random.seed(3)
    for _ in range(900):
        a, r = random.uniform(0, TAU), .47 * math.sqrt(random.random())
        z = .752 - .30 * (r / .48) ** 2
        s = random.uniform(.014, .032)
        caja(s, s, s, POLVO, pos=(cx + r * math.cos(a), cy + r * math.sin(a), z), bisel=s * .3, giro=(a, r * 9, a * 2))


def hoja_navaja(pos, giro):
    g = [(-.70, -.19), (-.64, -.25), (.64, -.25), (.70, -.19), (.70, -.07), (.66, -.05), (.66, .05), (.70, .07), (.70, .19), (.64, .25), (-.64, .25), (-.70, .19), (-.70, .07), (-.66, .05), (-.66, -.05), (-.70, -.07)]
    o = placa(g, .018, GRAFITO, bisel=.004, pos=pos, giro=giro)
    for dx, ancho, alto in ((-.34, .18, .055), (0, .26, .10), (.34, .18, .055)):
        h = caja(ancho, .012, alto, HUECO, bisel=.004); h.parent = o; h.location = (dx, -.011, 0)
    return o


def navajas():
    g = math.radians(16)
    caja(1.70, .80, 1.18, NEGRO, pos=(.14, .34, .59), bisel=.04, giro=(0, 0, g))
    caja(1.725, .825, .30, TAPA, pos=(.14, .34, 1.12), bisel=.035, giro=(0, 0, g))
    hoja_navaja((-.50, -.50, .255), (math.radians(-13), 0, math.radians(-8)))


def rollo(pos, radio, alto, nucleo, mat=None, tubo_mat=None):
    """Rollo de papel: cantos redondeados, las vueltas del papel arriba y el tubo de cartón."""
    b = .045
    perfil = [(nucleo, 0), (radio - b, 0), (radio - b * .3, b * .3), (radio, b), (radio, alto - b), (radio - b * .3, alto - b * .3), (radio - b, alto)]
    vueltas = 14
    for i in range(1, vueltas * 2):
        perfil.append((radio - b - i * (radio - b - nucleo) / (vueltas * 2), alto - (.006 if i % 2 else 0)))
    perfil += [(nucleo, alto), (nucleo - .012, alto - .02)]
    mat, tubo_mat = mat or PAPEL, tubo_mat or CARTON
    torno(perfil, mat, pos=pos, tapas=False)
    torno([(nucleo - .012, alto - .02), (nucleo - .02, alto - .3)], tubo_mat, pos=pos, tapas=False)
    torno([(nucleo - .02, alto - .3), (.01, alto - .31)], tubo_mat, pos=pos, tapas=False)


def hoja_suelta(cx, cy, radio, z0, z1, desde, hasta, cola, mat=None):
    """La punta de la tira, despegándose del rollo."""
    n = 40
    pts = [(cx + (radio + .008) * math.cos(desde + (hasta - desde) * i / n), cy + (radio + .008) * math.sin(desde + (hasta - desde) * i / n)) for i in range(n + 1)]
    x, y = pts[-1]; tx, ty = -math.sin(hasta), math.cos(hasta)
    pts += [(x + tx * cola * i / 10, y + ty * cola * i / 10 - .05 * (i / 10) ** 2) for i in range(1, 11)]
    bm = bmesh.new()
    filas = [[bm.verts.new((px, py, z)) for z in (z0, z1)] for px, py in pts]
    for a, b in zip(filas, filas[1:]): bm.faces.new((a[0], a[1], b[1], b[0]))
    o = objeto('tira', bm, mat or PAPEL); o.modifiers.new('grosor', 'SOLIDIFY').thickness = .012


def rollos_collar():
    for i, (dx, dy) in enumerate(((0, 0), (.035, -.02), (-.025, .012))):
        rollo((dx - .34, dy + .22, i * .545), .86, .54, .27, PAPELN, TAPA)
    rollo((.84, -.50, 0), .62, .54, .22, PAPELN, TAPA)
    hoja_suelta(.84, -.50, .62, .012, .528, math.radians(20), math.radians(-92), .86, PAPELN)


def papel_higienico():
    for x, y, z in ((-.735, .42, 0), (.735, .42, 0), (-.72, .42, 1.355), (.745, .42, 1.355), (.03, -.96, 0)):
        rollo((x, y, z), .72, 1.35, .27)
    hoja_suelta(.03, -.96, .72, .012, 1.338, math.radians(-150), math.radians(-78), .30)


# ---------- herramientas (todo en negro) ----------
def dientes(x0, x1, n, z, alto, y, grosor, punta=.45):
    paso = (x1 - x0) / n
    for i in range(n):
        x = x0 + paso * (i + .5); a = paso * .30
        placa([(x - a, z - .03), (x + a, z - .03), (x + a * punta, z + alto), (x - a * punta, z + alto)], grosor, GRAFITO, bisel=.006, pos=(0, y, 0))


def tornillo(x, y, z, r=.065):
    torno([(r * .5, 0), (r, .004), (r, .022), (r * .8, .034)], GRAFITO, pos=(x, y, z), giro=(math.radians(90), 0, 0))
    caja(r * 1.25, .02, r * .22, HUECO, pos=(x, y - .036, z), bisel=.002, giro=(0, math.radians(35), 0))


def clipper():
    lamina([(.62, .48, .02), (.80, .62, 0), (.90, .70, .10), (.92, .72, .35), (.86, .70, .90), (.88, .72, 1.45), (1.04, .76, 2.10), (1.14, .72, 2.50), (1.14, .62, 2.68), (1.10, .50, 2.76)], NEGRO, exp=3.0)
    lamina([(1.108, .738, 2.371), (1.112, .737, 2.389)], HUECO, exp=3.0, suave=False)
    # cuchilla
    placa([(-.58, 2.74), (.58, 2.74), (.55, 3.06), (-.55, 3.06)], .16, GRAFITO, bisel=.025, pos=(0, -.06, 0))
    dientes(-.55, .55, 24, 3.08, .17, -.11, .06)
    dientes(-.53, .53, 23, 3.05, .13, -.005, .05)
    tornillo(-.28, -.14, 2.89); tornillo(.28, -.14, 2.89)
    # palanca lateral, interruptor y detalle del frente
    tubo([(-.55, -.14, 2.16), (-.70, -.20, 2.40), (-.74, -.22, 2.66)], .065, TAPA, grosores=[.75, 1.0, 1.5])
    caja(.24, .07, .52, TAPA, pos=(0, -.375, 1.62), bisel=.03)
    for i in range(5): caja(.20, .03, .022, TAPA, pos=(0, -.415, 1.48 + i * .07), bisel=.008)
    for i in range(7): caja(.50, .03, .020, TAPA, pos=(0, -.352, .42 + i * .075), bisel=.007)
    torno([(.11, -.10), (.13, -.02), (.13, .03)], TAPA)
    junta(math.radians(24), 0, math.radians(-8))


def trimmer():
    lamina([(.40, .36, .02), (.52, .46, 0), (.60, .52, .08), (.62, .54, .22)], TAPA, exp=2.6)
    estriado(.30, .22, 1.55, NEGRO, dientes=30, prof=.020)
    lamina([(.62, .54, 1.55), (.64, .56, 1.65), (.62, .52, 2.20), (.68, .46, 2.55), (.80, .34, 2.76), (.86, .28, 2.86)], NEGRO, exp=2.8)
    placa([(-.62, 2.86), (.62, 2.86), (.60, 3.08), (-.60, 3.08)], .14, GRAFITO, bisel=.02)
    dientes(-.60, .60, 30, 3.10, .14, -.035, .05)
    tornillo(-.26, -.085, 2.96, .05); tornillo(.26, -.085, 2.96, .05)
    caja(.17, .06, .40, TAPA, pos=(0, -.285, 1.93), bisel=.028)
    for i in range(4): caja(.14, .025, .02, TAPA, pos=(0, -.318, 1.83 + i * .065), bisel=.007)
    junta(math.radians(22), 0, math.radians(-9))


def shaver():
    lamina([(.86, .56, .02), (1.04, .68, 0), (1.14, .74, .12), (1.18, .76, .50), (1.06, .70, 1.20), (1.08, .70, 1.75), (1.28, .74, 2.25), (1.34, .72, 2.42), (1.32, .70, 2.50)], NEGRO, exp=3.2)
    lamina([(1.277, .743, 2.231), (1.281, .744, 2.249)], HUECO, exp=3.2, suave=False)
    lamina([(1.34, .72, 2.50), (1.38, .76, 2.54), (1.38, .76, 2.74), (1.34, .72, 2.78)], TAPA, exp=5)
    malla = material('malla', .03, .34, metal=1.0, grano=1.0, escala=46)
    for y in (-.17, .17):
        tubo([(-.60, y, 2.76), (.60, y, 2.76)], .155, malla)
        for x in (-.63, .63): caja(.07, .33, .24, TAPA, pos=(x, y, 2.80), bisel=.03)
    caja(1.20, .045, .17, GRAFITO, pos=(0, 0, 2.84), bisel=.012)
    caja(.28, .07, .46, TAPA, pos=(0, -.36, 1.52), bisel=.034)
    for i in range(4): caja(.22, .03, .022, TAPA, pos=(0, -.40, 1.41 + i * .072), bisel=.008)
    for i in range(6): caja(.62, .03, .022, TAPA, pos=(0, -.375, .38 + i * .085), bisel=.007)
    junta(math.radians(24), 0, math.radians(-7))


def tijeras():
    def anillo(cx, cz, rx, rz, y):
        tubo([(cx + rx * math.cos(TAU * i / 12), y, cz + rz * math.sin(TAU * i / 12)) for i in range(12)], .085, TAPA, cerrado=True)
    # Cada mitad: hoja hacia un lado, cuello y aro del lado contrario; se cruzan en el tornillo.
    for lado, y in ((1, -.045), (-1, .045)):
        placa([(-.13 * lado, -.10), (.13 * lado, -.02), (-.22 * lado, 1.10), (-.50 * lado, 2.05), (-.535 * lado, 2.08), (-.46 * lado, 1.60), (-.28 * lado, .85)], .06, GRAFITO, bisel=.02, pos=(0, y, 1.72))
        tubo([(0, y, 1.72), (.22 * lado, y, 1.20), (.36 * lado, y, .86), (.42 * lado, y, .74)], .085, TAPA, grosores=[1.25, 1.0, .95, 1.0])
        anillo(.54 * lado, .40, .34, .40, y)
    tubo([(.74, .045 if False else -.045, .12), (.96, -.045, .00), (1.08, -.045, .06)], .07, TAPA, grosores=[1.0, .85, .6])
    tornillo(0, -.085, 1.72, .12)
    junta(math.radians(8), 0, math.radians(0))


def porta_navajas():
    # Abierta: el mango baja hacia un lado y el brazo que sostiene la hoja sube hacia el otro.
    placa([(-.16, .02), (-.02, -.12), (.18, -.06), (.24, .30), (.20, 1.00), (.14, 1.62), (.16, 1.92), (.02, 2.06), (-.14, 1.94), (-.10, 1.55), (-.06, .95), (-.10, .45)], .24, NEGRO, bisel=.08, giro=(0, math.radians(33), 0), pos=(-1.04, 0, .16))
    placa([(-.10, -.10), (.10, -.12), (.15, .50), (.17, 1.72), (.12, 1.90), (-.22, 1.90), (-.17, 1.50), (-.14, .40)], .17, TAPA, bisel=.045, giro=(0, math.radians(-52), 0), pos=(-.02, -.06, 1.80))
    placa([(-.245, .50), (-.165, .50), (-.20, 1.80), (-.285, 1.80)], .03, GRAFITO, bisel=.006, giro=(0, math.radians(-52), 0), pos=(-.02, -.06, 1.80))
    tubo([(-.02, -.05, 1.82), (.24, -.05, 1.74), (.50, -.05, 1.86)], .065, TAPA, grosores=[1.1, .9, .5])
    tornillo(-.02, -.165, 1.81, .095)
    junta(math.radians(10))


def peinetas():
    # Peine guía de la máquina: dientes largos en punta sobre un puente, con los dos costados que se enganchan.
    def pieza(nombre, x, ancho, perfil, mat, bisel):
        bm = bmesh.new()
        f = bm.faces.new([bm.verts.new((x - ancho / 2, y, z)) for y, z in perfil])
        r = bmesh.ops.extrude_face_region(bm, geom=[f])
        bmesh.ops.translate(bm, vec=(ancho, 0, 0), verts=[v for v in r['geom'] if isinstance(v, bmesh.types.BMVert)])
        objeto(nombre, bm, mat, bisel=bisel)
    for i in range(12):
        pieza('diente', -.66 + i * .12, .052, [(-.92, .05), (.40, .20), (.62, .36), (.60, .62), (.44, .66), (.12, .52), (-.30, .30)], NEGRO, .016)
    caja(1.46, .22, .14, NEGRO, pos=(0, .52, .52), bisel=.05)
    caja(1.46, .12, .10, NEGRO, pos=(0, .24, .40), bisel=.035)
    for x in (-.755, .755):
        pieza('lado', x, .07, [(-.20, .06), (.66, .06), (.70, .40), (.56, .70), (.34, .68), (.20, .36)], TAPA, .025)
    junta(math.radians(-42))


def cepillos():
    torno([(.10, .0), (.20, .03), (.25, .14), (.22, .34), (.17, .62), (.19, 1.05), (.27, 1.38), (.31, 1.48), (.30, 1.54)], NEGRO)
    torno([(.305, 1.50), (.35, 1.52), (.35, 1.80), (.33, 1.83)], GRAFITO)
    for z in (1.56, 1.74): torno([(.352, z), (.365, z + .012), (.352, z + .024)], GRAFITO, tapas=False)
    random.seed(11)
    c = bpy.data.curves.new('cerdas', 'CURVE'); c.dimensions = '3D'; c.bevel_depth = .0085; c.bevel_resolution = 1; c.resolution_u = 8; c.materials.append(CERDA)
    for _ in range(1700):
        a, q = random.uniform(0, TAU), math.sqrt(random.random())
        dx, dy = math.cos(a) * q, math.sin(a) * q
        largo = random.uniform(1.18, 1.38) * (1 - .10 * q * q)
        s = c.splines.new('POLY'); s.points.add(2)
        for p, (k, ancho, alto) in zip(s.points, ((0, .31, 0), (.55, .56, .62), (1, .66, 1.0))):
            p.co = (dx * ancho + random.uniform(-.012, .012) * k, dy * ancho * .8 + random.uniform(-.012, .012) * k, 1.80 + largo * alto, 1)
            p.radius = 1.0 if k < 1 else .35
    o = bpy.data.objects.new('cerdas', c); bpy.context.collection.objects.link(o)
    junta(0, 0, math.radians(-16))


def atomizador():
    torno([(.52, .03), (.58, 0), (.64, .04), (.65, .12), (.65, 1.62), (.62, 1.80), (.50, 2.00), (.30, 2.14), (.24, 2.20), (.24, 2.30)], NEGRO)
    torno([(.655, .34), (.662, .35), (.655, .36)], TAPA, tapas=False)
    estriado(.30, 2.28, 2.50, TAPA, dientes=36, prof=.016)
    torno([(.20, 2.49), (.19, 2.72)], TAPA)
    placa([(-.62, 2.80), (-.58, 2.72), (.14, 2.66), (.34, 2.70), (.40, 2.96), (.28, 3.12), (-.16, 3.12), (-.58, 3.00), (-.62, 2.94)], .30, NEGRO, bisel=.07)
    torno([(.115, 0), (.125, .02), (.125, .14), (.10, .17)], TAPA, pos=(-.60, 0, 2.87), giro=(0, math.radians(-90), 0))
    tubo([(-.771, 0, 2.87), (-.775, 0, 2.87)], .035, HUECO)
    tubo([(-.24, 0, 2.70), (-.33, 0, 2.44), (-.30, 0, 2.18), (-.40, 0, 1.98)], .075, TAPA, grosores=[1.15, 1.0, .9, .65])
    junta(math.radians(18))


def secadora():
    girox = (0, math.radians(90), 0)  # el cañón va acostado: el eje del torno apunta a la derecha
    torno([(.46, -.90), (.58, -.86), (.66, -.70), (.68, -.40), (.66, .10), (.58, .55), (.46, .82), (.44, .92)], NEGRO, pos=(0, 0, 2.30), giro=girox)
    torno([(.47, .90), (.485, .93), (.485, 1.02), (.46, 1.05)], TAPA, pos=(0, 0, 2.30), giro=girox)
    lamina([(.86, .86, 1.04), (.80, .80, 1.14), (1.00, .34, 1.40), (1.04, .28, 1.52)], TAPA, pos=(0, 0, 2.30), giro=girox, exp=3.0)
    caja(.012, .20, .94, HUECO, pos=(1.525, 0, 2.30), bisel=.002)
    torno([(.47, -.905), (.49, -.94), (.49, -1.0), (.45, -1.04)], TAPA, pos=(0, 0, 2.30), giro=girox, tapas=False)
    torno([(.02, -.96), (.47, -.955)], HUECO, pos=(0, 0, 2.30), giro=girox)
    for r in (.10, .19, .28, .37):
        tubo([(-1.01, r * math.cos(TAU * i / 12), 2.30 + r * math.sin(TAU * i / 12)) for i in range(12)], .016, GRAFITO, cerrado=True)
    lamina([(.44, .34, 0), (.52, .40, .10), (.48, .38, .60, .06), (.52, .42, 1.20, .15), (.60, .46, 1.75, .22)], NEGRO, pos=(-.44, 0, .10), exp=2.6)
    caja(.06, .14, .30, TAPA, pos=(-.07, 0, 1.24), bisel=.028)
    caja(.06, .14, .18, TAPA, pos=(-.11, 0, .90), bisel=.028)
    torno([(.15, -.18), (.19, -.10), (.23, .02), (.24, .10)], TAPA, pos=(-.44, 0, .10))
    tubo([(-.44, 0, -.08), (-.44, .02, -.34), (-.20, .04, -.52), (.16, .04, -.48)], .065, TAPA)
    junta(math.radians(-22))


PRODUCTOS = {'inv_cool_care': cool_care, 'inv_after_shave': after_shave, 'inv_navajas': navajas, 'inv_rollos_collar': rollos_collar,
             'inv_gel': gel, 'inv_papel_higienico': papel_higienico, 'inv_jabon_manos': jabon_manos, 'inv_limpiador_pisos': limpiador_pisos,
             'inv_cloro': cloro, 'inv_jabon_polvo': jabon_polvo,
             'her_clipper': clipper, 'her_trimmer': trimmer, 'her_shaver': shaver, 'her_tijeras': tijeras, 'her_porta_navajas': porta_navajas,
             'her_peinetas': peinetas, 'her_cepillos': cepillos, 'her_atomizador': atomizador, 'her_secadora': secadora}
BLANCOS = {'inv_papel_higienico'}
DESDE_ARRIBA = {'inv_rollos_collar': 19, 'inv_papel_higienico': 17, 'her_peinetas': 30}


# ---------- estudio ----------
def luz(nombre, pos, potencia, ancho, alto, mira):
    l = bpy.data.lights.new(nombre, 'AREA'); l.energy = potencia; l.shape = 'RECTANGLE'; l.size = ancho; l.size_y = alto
    o = bpy.data.objects.new(nombre, l); bpy.context.collection.objects.link(o); o.location = pos
    o.rotation_euler = (Vector(mira) - Vector(pos)).to_track_quat('-Z', 'Y').to_euler()
    o.visible_camera = False


def estudio(blanco, puntos, elevacion):
    sc = bpy.context.scene
    bajo = Vector([min(p[i] for p in puntos) for i in range(3)]); sobre = Vector([max(p[i] for p in puntos) for i in range(3)])
    c = (bajo + sobre) / 2
    cam = bpy.data.cameras.new('cam'); cam.lens = 150
    co = bpy.data.objects.new('cam', cam); sc.collection.objects.link(co); sc.camera = co
    co.rotation_euler = (math.radians(90 - elevacion), 0, 0)
    sc.render.resolution_x = sc.render.resolution_y = 700
    bpy.context.view_layer.update()
    loc, _ = co.camera_fit_coords(bpy.context.evaluated_depsgraph_get(), [v for p in puntos for v in p])
    co.location = loc + (loc - c) * .06
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
    f = w.node_tree.nodes['Background']; f.inputs['Color'].default_value = (1, 1, 1, 1)
    f.inputs['Strength'].default_value = .55 if blanco else .07
    # Mesa que no se ve: recibe el piso de luz y evita que se vea flotando.
    bpy.ops.mesh.primitive_plane_add(size=40, location=(0, 0, bajo.z - .002))
    piso = bpy.context.object; piso.data.materials.append(material('mesa', .8, .9)); piso.visible_camera = False
    if blanco:
        luz('principal', (-4.5, -4.0, 5.5), 260, 4.0, 4.0, c)
        luz('relleno', (5.0, -3.5, 2.5), 60, 3.0, 5.0, c)
        luz('atras', (2.5, 4.0, 5.0), 110, 3.0, 3.0, c)
    else:
        # Dos cajas de luz altas y angostas: son las franjas suaves que se ven en los costados del polvo.
        luz('izquierda', (c.x - 4.6, -2.3, c.z + .3), 150, 1.5, 7.0, c)
        luz('derecha', (c.x + 4.8, -1.5, c.z + .2), 110, 1.1, 7.0, c)
        luz('frente', (c.x - .8, -7.0, c.z + 2.0), 55, 5.0, 4.0, c)
        luz('arriba', (c.x - .5, -.8, sobre.z + 3.2), 70, 3.0, 3.0, c)


def encuadra(im):
    """Mismo encuadre para todos: el producto lleno y centrado sobre una sombra de contacto suave."""
    alfa = im.split()[-1].point(lambda a: 255 if a > 40 else 0)
    rec = im.crop(alfa.getbbox())
    k = min(1500 / rec.height, 1470 / rec.width)  # lienzo de trabajo de 1600
    rec = rec.resize((round(rec.width * k), round(rec.height * k)), Image.LANCZOS)
    ox = (1600 - rec.width) // 2
    oy = 1552 - rec.height if rec.height > 1300 else (1600 - rec.height) // 2 + 30
    px = rec.split()[-1].point(lambda a: 255 if a > 120 else 0).load()
    bajos = []
    for x in range(rec.width):
        y = next((y for y in range(rec.height - 1, -1, -1) if px[x, y]), None)
        if y is not None: bajos.append((x, y))
    fondo = max(y for _, y in bajos)
    cerca = Image.new('L', (1600, 1600), 0); d = ImageDraw.Draw(cerca)
    ancha = Image.new('L', (1600, 1600), 0); e = ImageDraw.Draw(ancha)
    for x, y in bajos:
        if y < fondo - .14 * rec.height: continue
        d.rectangle((ox + x, oy + y - 22, ox + x + 1, oy + y + 7), fill=255)
        e.rectangle((ox + x, oy + y - 50, ox + x + 1, oy + y + 20), fill=255)
    sombra = ImageChops.add(cerca.filter(ImageFilter.GaussianBlur(11)).point(lambda v: int(v * .34)),
                            ancha.filter(ImageFilter.GaussianBlur(34)).point(lambda v: int(v * .16)))
    lienzo = Image.new('RGBA', (1600, 1600), (255, 255, 255, 255))
    lienzo.paste((0, 0, 0, 255), (0, 0), sombra)
    capa = Image.new('RGBA', (1600, 1600), (0, 0, 0, 0)); capa.paste(rec, (ox, oy))
    lienzo.alpha_composite(capa)
    return lienzo.convert('RGB').resize((400, 400), Image.LANCZOS)


def render(nombre, ruta):
    limpia(); PRODUCTOS[nombre]()
    sc = bpy.context.scene
    bpy.context.view_layer.update()
    puntos = []
    dg = bpy.context.evaluated_depsgraph_get()
    for o in sc.objects:
        if o.type in ('MESH', 'CURVE') and not o.get('fuera'):
            ev = o.evaluated_get(dg); me = ev.to_mesh()
            puntos += [ev.matrix_world @ v.co for v in me.vertices]; ev.to_mesh_clear()
    estudio(nombre in BLANCOS, puntos, DESDE_ARRIBA.get(nombre, 10))
    sc.render.engine = 'CYCLES'; sc.cycles.samples = 64; sc.cycles.use_denoising = True
    sc.cycles.use_adaptive_sampling = True; sc.cycles.adaptive_threshold = .015
    sc.render.film_transparent = True
    sc.view_settings.view_transform = 'Standard'
    tmp = f'/tmp/{nombre}.png'; sc.render.filepath = tmp; sc.render.image_settings.color_mode = 'RGBA'
    bpy.ops.render.render(write_still=True)
    encuadra(Image.open(tmp).convert('RGBA')).save(ruta, quality=92, method=6)


if __name__ == '__main__':
    for n in (sys.argv[1:] or PRODUCTOS):
        render(n, os.path.join(SALIDA, f'{n}.webp'))
        print('listo', n, flush=True)
