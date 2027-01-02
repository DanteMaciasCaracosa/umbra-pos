# Imágenes 3D del inventario y de las herramientas, con el mismo aspecto que la del polvo: negro mate total,
# blancos apenas apagados para que no se pierdan en el fondo, luz de estudio suave y sombra solo de contacto.
# Uso: python imagenes-inventario.py [nombre…]   (necesita `pip install bpy pillow`)
import json, math, os, random, sys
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
    global NEGRO, TAPA, BRILLO, PLATA, BOTON, HUECO, PAPEL, PAPELN, CARTON, ACERO, POLVO, GRAFITO, CERDA
    NEGRO = material('negro', .0075, .26, brillo=.55, grano=.05, escala=70)
    TAPA = material('tapa', .0075, .19, brillo=.62, grano=.03, escala=110)
    BRILLO = material('piano', .007, .17, brillo=.6)
    PLATA = material('virola', .028, .22, metal=1.0)  # virola y remaches: metal, pero negro
    BOTON = material('boton', .006, .34, brillo=.35)
    HUECO = material('hueco', .001, .8, brillo=.05)
    PAPEL = material('papel', .60, .93, brillo=.12, grano=.45, escala=38)
    PAPELN = material('papel negro', .0085, .72, brillo=.22, grano=.45, escala=38)  # tiras de cuello negras
    CARTON = material('carton', .22, .9, brillo=.1, grano=.35, escala=55)
    ACERO = material('acero', .36, .30, metal=1.0, grano=.04, escala=140)
    POLVO = material('polvo', .66, 1.0, brillo=.05, grano=.8, escala=45)
    GRAFITO = material('grafito', .095, .24, metal=1.0)  # cuchillas y metal en negro
    CERDA = material('cerda', .008, .27, brillo=.65)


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
    # Lata recta de aerosol con tapa alta, en sus colores reales: azul y blanco (apenas apagado).
    azul = material('azul', 0, .24, brillo=.5)
    azul.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (.018, .17, .50, 1)
    blanco = material('tapa blanca', .60, .30, brillo=.45)
    torno([(.44, .05), (.47, .0), (.505, .012), (.515, .045), (.515, .085), (.498, .11)], ACERO)
    torno([(.50, .10), (.50, 2.72), (.511, 2.735), (.511, 2.765), (.49, 2.775)], azul)
    torno([(.492, 2.775), (.508, 2.79), (.508, 3.66), (.496, 3.725), (.462, 3.768), (.40, 3.788), (.20, 3.80), (.001, 3.805)], blanco)


def after_shave():
    # Frasco esmerilado y recto, etiqueta negra, atomizador negro con su tapa ahumada (sin marca ni letras).
    frasco = material('frasco', .52, .26, brillo=.55)
    etiqueta = material('etiqueta', .007, .36, brillo=.4)
    ahumado = material('ahumado', .016, .10, brillo=.7)
    torno([(.40, .03), (.46, .0), (.493, .04), (.50, .12), (.50, 2.94), (.488, 3.01), (.44, 3.07), (.34, 3.11), (.21, 3.13), (.20, 3.16)], frasco)
    torno([(.503, .60), (.503, 2.91)], etiqueta, tapas=False)
    estriado(.23, 3.15, 3.36, TAPA, dientes=40, prof=.010)
    torno([(.175, 3.355), (.18, 3.37), (.17, 3.45), (.14, 3.46)], TAPA)
    torno([(.142, 3.45), (.14, 3.80), (.132, 3.84), (.11, 3.855), (.001, 3.86)], ahumado)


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


def dientes(x0, x1, n, z, alto, y, grosor, punta=.45):
    paso = (x1 - x0) / n
    for i in range(n):
        x = x0 + paso * (i + .5); a = paso * .30
        placa([(x - a, z - .03), (x + a, z - .03), (x + a * punta, z + alto), (x - a * punta, z + alto)], grosor, GRAFITO, bisel=.006, pos=(0, y, 0))


def tornillo(x, y, z, r=.065):
    torno([(r * .5, 0), (r, .004), (r, .022), (r * .8, .034)], GRAFITO, pos=(x, y, z), giro=(math.radians(90), 0, 0))
    caja(r * 1.25, .02, r * .22, HUECO, pos=(x, y - .036, z), bisel=.002, giro=(0, math.radians(35), 0))


# ---------- herramientas (todo en negro, con las formas de las que se usan en la barbería) ----------
# Las medidas vienen en píxeles de las fotos que mandó Dante; `de` las pasa a unidades de la escena.
def de(cx, base, escala):
    return (lambda px: (px - cx) * escala), (lambda py: (base - py) * escala)


def moleteado(nombre, k, fuerza, rugoso=.34):
    """Empuñadura con rombos en relieve."""
    m = material(nombre, .0085, rugoso, brillo=.55)
    n, une = m.node_tree.nodes, m.node_tree.links.new
    co, sep = n.new('ShaderNodeTexCoord'), n.new('ShaderNodeSeparateXYZ')
    une(co.outputs['Object'], sep.inputs[0])

    def op(tipo, a, b=None):
        x = n.new('ShaderNodeMath'); x.operation = tipo
        for i, v in enumerate((a, b)):
            if v is None: continue
            if isinstance(v, (int, float)): x.inputs[i].default_value = v
            else: une(v, x.inputs[i])
        return x.outputs[0]
    onda = lambda s: op('ABSOLUTE', op('SINE', op('MULTIPLY', s, k)))
    alto = op('MULTIPLY', onda(op('ADD', sep.outputs['X'], sep.outputs['Z'])), onda(op('SUBTRACT', sep.outputs['X'], sep.outputs['Z'])))
    bu = n.new('ShaderNodeBump'); bu.inputs['Strength'].default_value = fuerza; bu.inputs['Distance'].default_value = .045
    une(alto, bu.inputs['Height']); une(bu.outputs['Normal'], n['Principled BSDF'].inputs['Normal'])
    return m


def cuerpo(filas, mat, de_x, de_z, fondo, exp=3.0, lados=160, suave=True):
    """Cuerpo visto de frente: filas = [(y de la foto, orilla izquierda, orilla derecha)], de abajo hacia arriba."""
    return lamina([((de_x(d) - de_x(i)), (de_x(d) - de_x(i)) * fondo, de_z(y), (de_x(i) + de_x(d)) / 2) for y, i, d in filas], mat, exp=exp, lados=lados, suave=suave)


def acostado(secciones, mat, exp=2.2, lados=120):
    """Cuerpo acostado a lo largo de X: secciones = [(x, centro_z, alto, fondo)]."""
    anillos, p = [], secciones
    for i in range(len(p) - 1):  # curva continua entre secciones: sin caras planas en el cañón
        a, b, c, d = p[max(i - 1, 0)], p[i], p[i + 1], p[min(i + 2, len(p) - 1)]
        for k in range(8):
            t = k / 8
            anillos.append([b[0] + (c[0] - b[0]) * t] + [.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3) for j in (1, 2, 3)])
    secciones, anillos = anillos + [list(p[-1])], []
    for x, zc, alto, fondo in secciones:
        pts = []
        for i in range(lados):
            t = TAU * i / lados; c, sn = math.cos(t), math.sin(t)
            pts.append((x, fondo / 2 * math.copysign(abs(c) ** (2 / exp), c), zc + alto / 2 * math.copysign(abs(sn) ** (2 / exp), sn)))
        anillos.append(pts)
    bm = bmesh.new(); aros(bm, anillos)
    return objeto('acostado', bm, mat)


def plano(contornos, grosor, mat, de_x, de_z, y=0.0, bisel=.02):
    """Pieza recortada con sus huecos: el primer contorno es la orilla y los demás son ventanas."""
    c = bpy.data.curves.new('plano', 'CURVE'); c.dimensions = '2D'; c.fill_mode = 'BOTH'
    c.extrude = grosor / 2; c.bevel_depth = bisel; c.bevel_resolution = 4; c.offset = -bisel
    for puntos in contornos:
        s = c.splines.new('POLY'); s.points.add(len(puntos) - 1)
        for p, (px, py) in zip(s.points, puntos): p.co = (de_x(px), de_z(py), 0, 1)
        s.use_cyclic_u = True
    c.materials.append(mat)
    o = bpy.data.objects.new('plano', c); bpy.context.collection.objects.link(o)
    o.rotation_euler = (math.radians(90), 0, 0); o.location = (0, y, 0)
    return o


def remache(x, y, z, r):
    torno([(r * .35, 0), (r, .005), (r, .03), (r * .75, .055), (r * .2, .065)], PLATA, pos=(x, y, z), giro=(math.radians(90), 0, 0))


def clipper():
    X, Z = de(196, 640, 1 / 170)
    mitad = lambda filas: [(y, 196 - m, 196 + m) for y, m in filas]
    cuerpo(mitad([(638, 46), (632, 60), (618, 69), (596, 69.5)]), TAPA, X, Z, .90, exp=2.4, suave=False)
    cuerpo(mitad([(598, 66), (590, 66)]), HUECO, X, Z, .90, exp=2.4, suave=False)
    cuerpo(mitad([(592, 69.5), (470, 69), (380, 68.5), (270, 70)]), moleteado('rombos', 105, .9), X, Z, .90, exp=2.4)
    cuerpo(mitad([(272, 70), (250, 72.5), (228, 75), (205, 77.5), (150, 78.5), (112, 78), (90, 76), (72, 73), (62, 69)]), NEGRO, X, Z, .84, exp=2.7)
    cuerpo(mitad([(212, 78), (208, 78)]), HUECO, X, Z, .845, exp=2.7, suave=False)
    frente = -78 / 170 * .84
    # placa del nombre (lisa), interruptor en V y sus dos cejas
    caja(122 / 170, .05, 30 / 170, TAPA, pos=(X(195), frente - .012, Z(107)), bisel=.05)
    y = -69 / 170 * .90
    placa([(X(158), Z(268)), (X(228), Z(268)), (X(212), Z(350)), (X(203), Z(358)), (X(184), Z(358)), (X(175), Z(350))], .07, HUECO, bisel=.02, pos=(0, y - .012, 0))
    placa([(X(164), Z(274)), (X(222), Z(274)), (X(208), Z(346)), (X(179), Z(346))], .09, TAPA, bisel=.035, pos=(0, y - .045, 0))
    for py, a in ((302, 40), (322, 32)): caja(a / 170, .04, .03, TAPA, pos=(X(193.5), y - .095, Z(py)), bisel=.012)
    # palanca lateral
    placa([(X(100), Z(106)), (X(124), Z(106)), (X(124), Z(136)), (X(113), Z(150)), (X(113), Z(243)), (X(109), Z(247)), (X(86), Z(247)), (X(82), Z(243)), (X(82), Z(142)), (X(86), Z(136)), (X(100), Z(132))], .20, TAPA, bisel=.04)
    # cuchilla
    placa([(X(124), Z(68)), (X(268), Z(68)), (X(266), Z(38)), (X(126), Z(38))], .20, GRAFITO, bisel=.02, pos=(0, -.03, 0))
    dientes(X(128), X(265), 27, Z(36), 25 / 170, -.085, .06)
    dientes(X(130), X(263), 26, Z(40), 20 / 170, .02, .05)
    junta(math.radians(20))


def trimmer():
    X, Z = de(566, 2000, 1 / 520)
    mitad = lambda filas: [(y, 566 - m, 566 + m) for y, m in filas]
    cuerpo(mitad([(1998, 196), (1984, 212), (1940, 217), (1868, 221)]), TAPA, X, Z, .90, exp=2.4, suave=False)
    cuerpo(mitad([(1872, 226), (1500, 228.5), (1100, 230), (862, 229)]), moleteado('tejido', 100, .75), X, Z, .88, exp=2.4)
    cuerpo(mitad([(866, 219), (760, 224), (660, 234), (560, 232), (490, 223), (400, 203), (300, 166), (210, 128), (150, 102), (128, 92)]), NEGRO, X, Z, .74, exp=2.5)
    frente = -232 / 520 * .74
    caja(325 / 520, .05, 95 / 520, TAPA, pos=(X(562), frente - .005, Z(536)), bisel=.045)
    y = -230 / 520 * .88
    placa([(X(448), Z(810)), (X(686), Z(810)), (X(618), Z(1096)), (X(590), Z(1130)), (X(548), Z(1130)), (X(518), Z(1096))], .06, HUECO, bisel=.02, pos=(0, y - .004, 0))
    placa([(X(472), Z(832)), (X(662), Z(832)), (X(600), Z(1086)), (X(536), Z(1086))], .08, TAPA, bisel=.03, pos=(0, y - .03, 0))
    caja(160 / 520, .03, 34 / 520, TAPA, pos=(X(567), y - .075, Z(862)), bisel=.01)
    for py, a in ((934, 128), (980, 112)): caja(a / 520, .04, .028, TAPA, pos=(X(567), y - .08, Z(py)), bisel=.012)
    # soporte de la cuchilla, sus dos tornillos y la cuchilla en T
    placa([(X(350), Z(70)), (X(784), Z(70)), (X(794), Z(205)), (X(760), Z(255)), (X(700), Z(270)), (X(434), Z(270)), (X(374), Z(255)), (X(340), Z(205))], .17, TAPA, bisel=.03, pos=(0, .02, 0))
    tornillo(X(452), -.085, Z(152), .055); tornillo(X(682), -.085, Z(152), .055)
    for px in (528, 567, 606): caja(.035, .05, .17, GRAFITO, pos=(X(px), -.08, Z(128)), bisel=.006)
    placa([(X(296), Z(34)), (X(300), Z(72)), (X(820), Z(72)), (X(824), Z(34))], .13, GRAFITO, bisel=.015, pos=(0, -.035, 0))
    dientes(X(298), X(822), 34, Z(32), 30 / 520, -.07, .05)
    junta(math.radians(20))


def shaver():
    X, Z = de(352, 775, 1 / 215)
    malla = material('malla', .075, .30, metal=1.0, grano=1.0, escala=58)  # las láminas, también negras
    cuerpo([(774, 166, 538), (766, 156, 546), (740, 156.5, 545.5), (640, 153, 549), (520, 147.5, 554), (420, 145, 558), (282, 144, 561), (272, 148, 558)], NEGRO, X, Z, .36, exp=7)
    cuerpo([(272, 156, 550), (262, 156, 550)], HUECO, X, Z, .36, exp=7, suave=False)
    cuerpo([(263, 159, 545), (220, 163, 540), (160, 168, 535.5), (100, 177, 524), (82, 183, 517), (74, 192, 508)], TAPA, X, Z, .33, exp=7)
    frente = -385 / 215 * .33 / 2
    for py, alto in ((111, 24),):  # la lámina de enfrente
        caja(292 / 215, .06, alto / 215, HUECO, pos=(X(360), frente + .005, Z(py)), bisel=.03)
        caja(280 / 215, .06, 18 / 215, malla, pos=(X(360), frente - .012, Z(py)), bisel=.025)
    for y, py in ((-.13, 72), (.11, 64)):
        tubo([(X(222), y, Z(py)), (X(498), y, Z(py))], .085, malla)
        for px in (208, 512): caja(.085, .20, .19, TAPA, pos=(X(px), y, Z(py + 2)), bisel=.035)
    caja(14 / 215, .22, 52 / 215, TAPA, pos=(X(140), 0, Z(276)), bisel=.025)
    caja(14 / 215, .22, 112 / 215, TAPA, pos=(X(562), 0, Z(322)), bisel=.025)
    junta(math.radians(22))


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
    # Abierta, como en la foto: la hoja hacia la izquierda y el mango bajando por la derecha.
    d = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'porta-navajas.json')))
    X, Z = de(915, 1810, 1 / 460)
    plano(d['todo'], .09, NEGRO, X, Z, bisel=.022)
    plano(d['mango'], .20, TAPA, X, Z, y=-.015, bisel=.04)
    plano(d['hoja'], .17, TAPA, X, Z, y=-.02, bisel=.03)
    for px, py, r in ((808, 583, 23), (1329, 346, 19)): remache(X(px), -.14, Z(py), r / 460 * 1.5)
    for px, py, r in ((325, 868, 19), (631, 716, 16)):
        torno([(0, 0), (r / 460, .004)], HUECO, pos=(X(px), -.119, Z(py)), giro=(math.radians(90), 0, 0))
    junta(math.radians(8))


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


def cerdas(puntos_de, cuantas, grosor=.0085, semilla=11):
    random.seed(semilla)
    c = bpy.data.curves.new('cerdas', 'CURVE'); c.dimensions = '3D'; c.bevel_depth = grosor; c.bevel_resolution = 1; c.resolution_u = 8; c.materials.append(CERDA)
    for _ in range(cuantas):
        pts = puntos_de()
        s = c.splines.new('POLY'); s.points.add(len(pts) - 1)
        for i, (p, xyz) in enumerate(zip(s.points, pts)):
            p.co = (*xyz, 1); p.radius = 1.0 if i < len(pts) - 1 else .4
    o = bpy.data.objects.new('cerdas', c); bpy.context.collection.objects.link(o)


def bledo():
    # Pomo redondo, virola plateada y las cerdas abiertas en abanico.
    X, Z = de(99.5, 196, 1 / 42)
    torno([(r / 42, Z(y)) for y, r in ((196, 13), (193.5, 18.5), (188, 21.5), (180, 22), (172, 20.5), (166, 17.5), (160, 15))], TAPA)
    torno([(r / 42, Z(y)) for y, r in ((161, 15.2), (159, 15.8), (156, 15), (150, 14.6), (136, 14.6), (132, 15.4), (130, 15))], PLATA)
    base, cima = Z(131), Z(63)

    def pelo():
        a, q = random.uniform(0, TAU), math.sqrt(random.random())
        x0, y0 = math.cos(a) * q * 13 / 42, math.sin(a) * q * 13 / 42
        t = math.cos(a) * q if random.random() < .5 else random.uniform(-1, 1)
        x1 = t * 59 / 42 + random.uniform(-.02, .02)
        y1 = math.sin(a) * q * 22 / 42 * (1 - .35 * t * t)
        z1 = cima - 18 / 42 * t * t - random.uniform(0, .09)
        return [(x0, y0, base - .03), (x0 + (x1 - x0) * .36, y0 + (y1 - y0) * .4, base + (z1 - base) * .52), (x1, y1, z1)]
    cerdas(pelo, 2600, .0075)
    junta(0)


def bledo_cepillo():
    # Mango torneado, base ovalada de madera negra y las cerdas rectas y tupidas.
    X, Z = de(354, 772, 1 / 160)
    torno([(r / 160, Z(y)) for y, r in ((772, 34), (769, 46), (760, 51), (752, 58), (748, 54.5), (744, 59), (736, 60), (731, 55.5), (727, 59), (705, 58), (675, 55), (645, 48), (615, 39), (585, 35.5), (555, 38), (525, 47), (495, 57), (478, 60), (472, 58))], TAPA)
    base = torno([(r / 160, Z(y)) for y, r in ((473, 150), (469, 200), (462, 219), (452, 223), (440, 216), (428, 224), (408, 227), (392, 221), (384, 212), (378, 203), (374, 190), (372, 0))], TAPA)
    base.scale = (1, .40, 1)

    def pelo():
        while True:
            u, v = random.uniform(-1, 1), random.uniform(-1, 1)
            if abs(u) ** 5 + abs(v) ** 2.2 <= 1: break
        x0, y0 = u * 192 / 160, v * 70 / 160
        x1, y1 = x0 * 1.015 + random.uniform(-.025, .025), y0 * 1.08 + random.uniform(-.025, .025)
        z1 = Z(110) - random.uniform(0, .11) - .02 * u * u
        return [(x0, y0, Z(378)), ((x0 + x1) / 2, (y0 + y1) / 2, (Z(378) + z1) / 2), (x1, y1, z1)]
    cerdas(pelo, 3000, .0095, semilla=5)
    junta(math.radians(-10))


def cepillos():
    # Cepillo de limpieza: paleta larga con ojal en el mango y un bloque de cerdas cortas.
    def planta(puntos):
        return [(x, z) for x, z in puntos]
    X = Z = lambda v: v
    media = [(-2.42, .30), (-2.30, .40), (-.20, .40), (-.08, .44), (.08, .40), (.34, .23), (.62, .23), (1.00, .36), (1.45, .45), (1.95, .45), (2.28, .36), (2.44, .18)]
    orilla = media + [(x, -y) for x, y in reversed(media)]
    ojo = [(2.06 + .11 * math.cos(TAU * i / 20), .09 * math.sin(TAU * i / 20)) for i in range(20)]
    o = plano([orilla, ojo], .11, TAPA, X, Z, bisel=.045); o.rotation_euler = (0, 0, 0); o.location = (0, 0, 0)
    tubo([(1.34 + .58 * math.cos(TAU * i / 16), .27 * math.sin(TAU * i / 16), .10) for i in range(16)], .038, TAPA, cerrado=True)
    random.seed(3)
    matas = [(-2.22 + .125 * i + random.uniform(-.012, .012), -.27 + .108 * j + random.uniform(-.012, .012)) for i in range(17) for j in range(6)]

    def pelo():
        x, y = matas[random.randrange(len(matas))]
        a, q = random.uniform(0, TAU), math.sqrt(random.random()) * .052
        dx, dy = math.cos(a) * q, math.sin(a) * q
        alto = .92 + random.uniform(-.05, .03)
        return [(x + dx * .7, y + dy * .7, .09), (x + dx, y + dy, .09 + alto * .6), (x + dx * 1.35, y + dy * 1.35, .09 + alto)]
    cerdas(pelo, 2600, .0095, semilla=9)
    junta(math.radians(-38))


def atomizador():
    torno([(.48, .03), (.56, 0), (.61, .05), (.62, .14), (.62, 2.46), (.60, 2.64), (.52, 2.80), (.37, 2.92), (.25, 2.98), (.23, 3.06)], NEGRO)
    estriado(.285, 3.05, 3.32, TAPA, dientes=40, prof=.015)
    torno([(.17, 3.31), (.16, 3.52)], TAPA)
    # cabeza de gatillo: cuerpo, boquilla, y el gatillo que baja por delante
    placa([(-.66, 3.74), (-.60, 3.62), (-.22, 3.58), (.12, 3.48), (.30, 3.52), (.40, 3.80), (.30, 3.98), (-.06, 4.02), (-.52, 3.92), (-.66, 3.88)], .27, TAPA, bisel=.08)
    torno([(.11, 0), (.125, .02), (.125, .15), (.095, .18)], NEGRO, pos=(-.63, 0, 3.75), giro=(0, math.radians(-90), 0))
    tubo([(-.812, 0, 3.75), (-.818, 0, 3.75)], .032, HUECO)
    tubo([(-.30, 0, 3.62), (-.44, 0, 3.36), (-.42, 0, 3.10), (-.56, 0, 2.90)], .072, TAPA, grosores=[1.2, 1.0, .9, .6])
    junta(math.radians(14))


def secadora():
    X, Z = de(340, 585, 1 / 130)
    # cañón: de la boca (izquierda) a la tapa trasera
    arriba = {70: 58, 74: 50, 90: 47, 150: 48, 230: 47, 265: 40, 300: 33, 360: 27, 420: 32, 470: 48, 505: 66, 530: 86, 545: 106, 551: 128}
    abajo = {70: 172, 74: 180, 90: 183, 150: 185, 230: 192, 265: 199, 300: 209, 360: 217, 420: 213, 470: 207, 505: 199, 530: 188, 545: 166, 551: 142}
    acostado([(X(x), (Z(arriba[x]) + Z(abajo[x])) / 2, Z(arriba[x]) - Z(abajo[x]), (Z(arriba[x]) - Z(abajo[x])) * .86) for x in arriba], BRILLO, exp=2.35)
    # mango
    cuerpo([(527, 303, 345), (516, 290, 362), (500, 287, 379), (480, 286, 394), (450, 288, 397), (420, 290, 404), (390, 293, 411), (350, 299, 420), (320, 307, 423), (290, 316, 426), (260, 325, 428), (232, 326, 434), (212, 308, 455), (196, 292, 470)], BRILLO, X, Z, .62, exp=2.6)
    # boca: aro, fondo oscuro y rejilla
    zc, r = (Z(58) + Z(172)) / 2, (Z(58) - Z(172)) / 2
    giro = (0, math.radians(90), 0)
    torno([(r * .80, 0), (r * 1.0, .0), (r * 1.06, -.07), (r * .93, -.12), (r * .80, -.08)], TAPA, pos=(X(70), 0, zc), giro=giro, tapas=False)
    torno([(.001, -.02), (r * .84, -.015)], HUECO, pos=(X(70), 0, zc), giro=giro)
    for k in (.25, .5, .72):
        tubo([(X(70) - .045, r * k * math.cos(TAU * i / 14), zc + r * k * math.sin(TAU * i / 14)) for i in range(14)], .014, GRAFITO, cerrado=True)
    for a in (0, 60, 120):
        u, v = math.cos(math.radians(a)) * r * .8, math.sin(math.radians(a)) * r * .8
        tubo([(X(70) - .05, -u, zc - v), (X(70) - .05, u, zc + v)], .012, GRAFITO)
    # ceja trasera dentada y junta de la tapa
    for i in range(17):
        a = -1.35 + 2.7 * i / 16
        caja(.085, .085, .055, TAPA, pos=(X(545) - .10 * (1 - math.cos(a)) * 1.6, -math.sin(abs(a)) * .06 - .18 * math.cos(a), (Z(106) + Z(166)) / 2 + math.sin(a) * .50), bisel=.025)
    tubo([(X(470), -.40, Z(52)), (X(478), -.455, Z(125)), (X(470), -.40, Z(203))], .010, HUECO)
    # botón, interruptor y salida del cable
    frente = -(Z(40) - Z(200)) * .86 / 2
    o = torno([(0, 0), (.11, .01), (.12, .05), (.09, .075), (0, .085)], HUECO, pos=(X(408), -(Z(30) - Z(215)) * .43 + .02, Z(104)), giro=(math.radians(90), 0, 0)); o.scale = (1.5, 1, 1)
    y = -(X(420) - X(295)) * .62 / 2
    caja(50 / 130, .06, 98 / 130, HUECO, pos=(X(328), y + .005, Z(362)), bisel=.028)
    caja(30 / 130, .14, 22 / 130, HUECO, pos=(X(318), y - .06, Z(356)), bisel=.05)  # interruptor, negro mate
    for i in range(6): torno([(.105, 0), (.125, .015), (.125, .045), (.105, .06)], TAPA, pos=(X(320), 0, Z(580) + i * .068))
    tubo([(X(368) + .15 * math.cos(TAU * i / 14), 0, Z(566) + .15 * math.sin(TAU * i / 14)) for i in range(14)], .048, TAPA, cerrado=True)
    junta(math.radians(26))


PRODUCTOS = {'inv_cool_care': cool_care, 'inv_after_shave': after_shave, 'inv_navajas': navajas, 'inv_rollos_collar': rollos_collar,
             'inv_gel': gel, 'inv_papel_higienico': papel_higienico, 'inv_jabon_manos': jabon_manos, 'inv_limpiador_pisos': limpiador_pisos,
             'inv_cloro': cloro, 'inv_jabon_polvo': jabon_polvo,
             'her_clipper': clipper, 'her_trimmer': trimmer, 'her_shaver': shaver, 'her_tijeras': tijeras, 'her_porta_navajas': porta_navajas,
             'her_peinetas': peinetas, 'her_cepillos': cepillos, 'her_bledo': bledo, 'her_bledo_cepillo': bledo_cepillo, 'her_atomizador': atomizador, 'her_secadora': secadora}
BLANCOS = {'inv_papel_higienico', 'inv_cool_care', 'inv_after_shave'}
DESDE_ARRIBA = {'inv_rollos_collar': 19, 'inv_papel_higienico': 17, 'her_peinetas': 30, 'her_cepillos': 34, 'her_bledo_cepillo': 13, 'her_bledo': 9, 'her_porta_navajas': 6}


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
    f.inputs['Strength'].default_value = .55 if blanco else .13
    # Mesa que no se ve: recibe el piso de luz y evita que se vea flotando.
    bpy.ops.mesh.primitive_plane_add(size=40, location=(0, 0, bajo.z - .002))
    piso = bpy.context.object; piso.data.materials.append(material('mesa', .8, .9)); piso.visible_camera = False
    if blanco:
        luz('principal', (-4.5, -4.0, 5.5), 260, 4.0, 4.0, c)
        luz('relleno', (5.0, -3.5, 2.5), 60, 3.0, 5.0, c)
        luz('atras', (2.5, 4.0, 5.0), 110, 3.0, 3.0, c)
    else:
        # Franjas altas en los costados, una suave enfrente y dos por detrás: el negro queda negro y
        # los brillos dibujan cada pieza, que a tamaño de tarjeta es lo que deja reconocerla.
        luz('izquierda', (c.x - 4.6, -2.3, c.z + .3), 270, 1.5, 7.0, c)
        luz('derecha', (c.x + 4.8, -1.5, c.z + .2), 200, 1.1, 7.0, c)
        luz('franja', (c.x - 2.2, -6.0, c.z + .6), 90, .8, 7.0, c)
        luz('frente', (c.x + 1.4, -6.5, c.z + 3.2), 110, 4.5, 3.0, c)
        luz('arriba', (c.x - .5, -.8, sobre.z + 3.2), 150, 3.0, 3.0, c)
        luz('canto', (c.x - 3.6, 3.2, c.z + 1.5), 160, 1.2, 6.0, c)
        luz('canto2', (c.x + 3.6, 3.4, c.z + 1.2), 160, 1.2, 6.0, c)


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
