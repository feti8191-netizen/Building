"""Vela Harvest - original low-poly Blender assets.
Run: blender -b --python build_assets.py
Origin = ground centre, +Z up in Blender (glTF converts to +Y up).
Crops ~1 unit footprint; barn/tree larger.
"""
import bpy, math, os
from mathutils import Vector

OUT = os.path.expanduser("~/workspace/projects/vela-farm-game/assets")
os.makedirs(OUT, exist_ok=True)

# palette: warm ivory / olive / terracotta house style + crop accents
PAL = {
    "cream": (0.96,0.91,0.80), "olive": (0.42,0.52,0.28), "olive_d": (0.30,0.40,0.20),
    "olive_l": (0.58,0.68,0.36), "terra": (0.78,0.42,0.28), "terra_d": (0.62,0.31,0.20),
    "brown": (0.45,0.30,0.18), "brown_d": (0.32,0.21,0.13), "wood": (0.62,0.44,0.28),
    "gold": (0.92,0.72,0.25), "gold_l": (0.98,0.84,0.42), "orange": (0.95,0.48,0.16),
    "green": (0.32,0.62,0.30), "green_d": (0.20,0.46,0.24), "green_l": (0.48,0.76,0.38),
    "purple": (0.48,0.28,0.72), "purple_l": (0.64,0.42,0.88),
    "melon": (0.36,0.70,0.48), "melon_d": (0.18,0.50,0.34), "melon_l": (0.72,0.90,0.62),
    "yellow": (0.98,0.76,0.18), "amber": (0.85,0.55,0.16),
    "teal": (0.20,0.78,0.74), "teal_d": (0.10,0.58,0.60), "teal_l": (0.55,0.92,0.88),
    "stone": (0.62,0.60,0.56), "stone_d": (0.46,0.44,0.42),
    "white": (0.98,0.98,0.96), "dark": (0.16,0.16,0.18), "soil": (0.38,0.26,0.16),
    "eye": (0.35,0.95,0.90), "red": (0.82,0.30,0.24), "sky": (0.55,0.78,0.92),
}
_mats = {}
def mat(name, emit=0.0):
    if name in _mats: return _mats[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes["Principled BSDF"]
    r,g,b = [c/12.92 if c<=0.04045 else ((c+0.055)/1.055)**2.4 for c in PAL[name]]  # sRGB palette -> linear
    bsdf.inputs["Base Color"].default_value = (r,g,b,1)
    bsdf.inputs["Roughness"].default_value = 0.85
    bsdf.inputs["Metallic"].default_value = 0.0
    if emit:
        # Blender 4.x emission inputs
        try:
            bsdf.inputs["Emission Color"].default_value = (r,g,b,1)
            bsdf.inputs["Emission Strength"].default_value = emit
        except Exception:
            pass
    _mats[name] = m
    return m

def finish(obj, material, smooth=False):
    if material:
        obj.data.materials.append(mat(material, emit=1.6 if material=="eye" else 0.0))
    if smooth:
        for p in obj.data.polygons: p.use_smooth = True
    return obj

def box(name, loc, scale, material, rot=(0,0,0)):
    bpy.ops.mesh.primitive_cube_add(location=loc, rotation=rot)
    o=bpy.context.object; o.name=name; o.dimensions=scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finish(o, material)

def cyl(name, loc, radius, depth, material, rot=(0,0,0), verts=10):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot)
    o=bpy.context.object; o.name=name
    return finish(o, material)

def cone(name, loc, r1, r2, depth, material, rot=(0,0,0), verts=8):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=depth, location=loc, rotation=rot)
    o=bpy.context.object; o.name=name
    return finish(o, material)

def sphere(name, loc, scale, material, rot=(0,0,0), ico=False):
    if ico:
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=1, location=loc, rotation=rot)
    else:
        bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=1, location=loc, rotation=rot)
    o=bpy.context.object; o.name=name; o.scale=scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finish(o, material, smooth=not ico)

def torus(name, loc, major, minor, material, rot=(0,0,0), scale=(1,1,1)):
    bpy.ops.mesh.primitive_torus_add(major_segments=14, minor_segments=6,
        major_radius=major, minor_radius=minor, location=loc, rotation=rot)
    o=bpy.context.object; o.name=name; o.scale=scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finish(o, material, smooth=True)

def prism(name, loc, w, d, h, material):
    """Triangular roof prism, ridge along Y."""
    x,y,z = loc; hw,hd = w/2, d/2
    verts=[(-hw,-hd,0),(hw,-hd,0),(0,-hd,h),(-hw,hd,0),(hw,hd,0),(0,hd,h)]
    faces=[(0,1,2),(5,4,3),(0,3,4,1),(1,4,5,2),(2,5,3,0)]
    me=bpy.data.meshes.new(name); me.from_pydata(verts,[],faces); me.update()
    o=bpy.data.objects.new(name,me); o.location=(x,y,z)
    bpy.context.collection.objects.link(o)
    return finish(o, material)

def clear():
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete()
    for block in (bpy.data.meshes, bpy.data.materials, bpy.data.cameras, bpy.data.lights):
        for item in list(block):
            if item.users==0: block.remove(item)
    _mats.clear()

def export(name):
    path=os.path.join(OUT, name+".glb")
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_apply=True)
    print(f"EXPORTED {path} {os.path.getsize(path)} bytes  objects={len(bpy.data.objects)}")

D=math.radians

# ---------------- drone ----------------
def drone():
    clear()
    # legs (ground origin, body floats ~0.55)
    for sx in (-1,1):
        for sy in (-1,1):
            cyl("leg",(0.22*sx,0.18*sy,0.16),0.035,0.32,"dark",verts=6)
            box("foot",(0.22*sx,0.18*sy,0.025),(0.16,0.09,0.05),"terra")
    # watering tank under body
    cyl("tank",(0,0,0.38),0.26,0.28,"teal_d",verts=12)
    cyl("tank_band",(0,0,0.38),0.275,0.07,"cream",verts=12)
    cone("nozzle",(0,0,0.18),0.09,0.03,0.14,"terra",rot=(D(180),0,0),verts=8)
    sphere("droplet",(0,0,0.06),(0.045,0.045,0.07),"teal_l")
    # main body: cute rounded cream shell + olive cap + terracotta stripe
    sphere("body",(0,0,0.66),(0.42,0.36,0.26),"cream")
    sphere("cap",(0,0,0.82),(0.34,0.29,0.17),"olive")
    torus("stripe",(0,0,0.62),0.40,0.045,"terra",scale=(1,0.88,0.7))
    # eye light on front (-Y is front)
    sphere("eye_ring",(0,-0.335,0.68),(0.15,0.07,0.15),"dark")
    sphere("eye",(0,-0.385,0.68),(0.105,0.05,0.105),"eye")
    sphere("eye_glint",(0.04,-0.425,0.73),(0.03,0.02,0.03),"white")
    # cheeks
    for sx in (-1,1):
        sphere("cheek",(0.26*sx,-0.27,0.58),(0.07,0.04,0.05),"terra")
    # antenna + beacon
    cyl("antenna",(0.14,0.08,1.02),0.018,0.22,"dark",rot=(D(12),D(-10),0),verts=6)
    sphere("beacon",(0.18,0.05,1.14),(0.05,0.05,0.05),"terra")
    # 4 arms, motors, guards, rotors
    for i,(sx,sy) in enumerate([(1,1),(1,-1),(-1,1),(-1,-1)]):
        ang=math.atan2(sy,sx)
        box(f"arm{i}",(0.38*sx,0.32*sy,0.78),(0.52,0.09,0.07),"olive_d",rot=(0,0,ang))
        cyl(f"motor{i}",(0.58*sx,0.48*sy,0.82),0.085,0.14,"terra",verts=8)
        torus(f"guard{i}",(0.58*sx,0.48*sy,0.90),0.24,0.028,"cream")
        # rotor blades (named for game spin animation)
        box(f"rotor{i}",(0.58*sx,0.48*sy,0.92),(0.44,0.07,0.02),"dark",rot=(0,0,D(25+i*40)))
        box(f"rotor{i}b",(0.58*sx,0.48*sy,0.92),(0.07,0.44,0.02),"dark",rot=(0,0,D(25+i*40)))
        sphere(f"hub{i}",(0.58*sx,0.48*sy,0.94),(0.05,0.05,0.04),"gold")
    export("drone")

# ---------------- crops ----------------
def wheat():
    clear()
    sphere("soil",(0,0,0.02),(0.42,0.42,0.09),"soil",ico=True)
    positions=[(0,0,0.95),(-0.18,0.08,0.82),(0.18,0.06,0.86),(-0.10,-0.16,0.76),
               (0.12,-0.15,0.80),(0.02,0.20,0.84),(-0.24,-0.08,0.70),(0.25,-0.05,0.72)]
    for i,(x,y,h) in enumerate(positions):
        tilt_x, tilt_y = y*0.5, -x*0.5
        cyl(f"stalk{i}",(x,y,h/2),0.022,h,"gold",rot=(tilt_x,tilt_y,0),verts=6)
        # grain head: stacked chevron ellipsoids
        for j in range(4):
            gz=h-0.02+j*0.085; s=0.075-j*0.008
            for sx in (-1,1):
                sphere(f"grain{i}_{j}_{sx}",(x+0.045*sx - tilt_y*gz*0.4, y+tilt_x*gz*0.4, gz),
                       (s*0.75,s*0.75,s*1.5),"gold_l" if (i+j)%2 else "gold",
                       rot=(0,D(28*sx),0))
        cone(f"awn{i}",(x-tilt_y*h*0.4,y+tilt_x*h*0.4,h+0.38),0.035,0.0,0.24,"gold_l",verts=6)
    # tie band
    torus("tie",(0,0,0.30),0.20,0.035,"terra",scale=(1,1,0.8))
    export("wheat")

def carrot():
    clear()
    sphere("soil",(0,0,0.02),(0.44,0.44,0.10),"soil",ico=True)
    for i,(x,y,s) in enumerate([(0,0,1.0),(-0.22,0.12,0.75),(0.22,0.10,0.8),(-0.08,-0.22,0.65),(0.16,-0.18,0.7)]):
        # orange shoulder peeking above ground, tip buried
        cone(f"root{i}",(x,y,0.16*s),0.02,0.13*s,0.34*s,"orange",verts=9)
        sphere(f"shoulder{i}",(x,y,0.33*s),(0.13*s,0.13*s,0.07*s),"orange")
        torus(f"ring{i}",(x,y,0.26*s),0.105*s,0.018,"terra",scale=(1,1,0.6))
        # leafy tops
        for k in range(5):
            a=D(k*72+i*20)
            lx,ly=x+math.cos(a)*0.09*s, y+math.sin(a)*0.09*s
            cone(f"leaf{i}_{k}",(lx,ly,0.55*s),0.055*s,0.0,0.48*s,
                 "green" if k%2 else "green_l",
                 rot=(math.sin(a)*0.55,-math.cos(a)*0.55,0),verts=6)
        cone(f"leaf_c{i}",(x,y,0.62*s),0.06*s,0.0,0.55*s,"green",verts=6)
    export("carrot")

def berry():
    clear()
    sphere("soil",(0,0,0.02),(0.42,0.42,0.09),"soil",ico=True)
    cyl("stem",(0,0,0.18),0.05,0.36,"brown",verts=7)
    blobs=[(0,0,0.55,0.42),(-0.28,0.10,0.42,0.30),(0.28,0.08,0.44,0.31),
           (-0.14,-0.24,0.46,0.29),(0.16,-0.22,0.48,0.30),(0,0.24,0.50,0.30),(0,0,0.82,0.30)]
    for i,(x,y,z,r) in enumerate(blobs):
        sphere(f"bush{i}",(x,y,z),(r,r,r*0.88),"green" if i%2 else "green_d",ico=True)
    berries=[(-0.38,-0.18,0.55),(0.40,-0.14,0.58),(-0.18,-0.40,0.48),(0.22,-0.38,0.52),
             (0,-0.44,0.68),(-0.44,0.12,0.42),(0.46,0.14,0.46),(-0.24,-0.28,0.78),
             (0.26,-0.24,0.80),(0.02,-0.30,0.95),(-0.12,0.38,0.62),(0.30,0.34,0.60),
             (-0.34,-0.30,0.34),(0.36,-0.30,0.36),(0.10,-0.46,0.40)]
    for i,(x,y,z) in enumerate(berries):
        sphere(f"berry{i}",(x,y,z),(0.075,0.075,0.075),"purple" if i%3 else "purple_l")
        sphere(f"berry_shine{i}",(x-0.025,y-0.05,z+0.03),(0.022,0.022,0.022),"white")
    export("berry")

def melon():
    clear()
    sphere("soil",(0,0,0.02),(0.46,0.46,0.09),"soil",ico=True)
    # big moonmelon resting on ground
    sphere("melon",(0,0,0.42),(0.44,0.40,0.42),"melon")
    # pale crescent stripes: tilted tori hugging the rind
    for i,a in enumerate([0,45,90,135]):
        torus(f"stripe{i}",(0,0,0.42),0.425,0.035,"melon_l",
              rot=(0,D(a),0),scale=(1,0.94,1))
    torus("stripe_d",(0,0,0.42),0.43,0.028,"melon_d",rot=(D(90),0,0),scale=(1,1,0.96))
    # crescent moon mark on front
    sphere("moon",(0.14,-0.38,0.55),(0.09,0.03,0.11),"gold_l")
    sphere("moon_cut",(0.19,-0.40,0.57),(0.075,0.03,0.095),"melon")
    # curly vine + leaves
    pts=[(0,0,0.84),(0.10,0.05,0.95),(0.24,0.02,0.92),(0.32,-0.06,0.80),(0.28,-0.14,0.70)]
    for i in range(len(pts)-1):
        a,b=Vector(pts[i]),Vector(pts[i+1]); mid=(a+b)/2; d=b-a
        o=cyl(f"vine{i}",tuple(mid),0.03,d.length,"green_d",verts=6)
        o.rotation_mode='QUATERNION'
        o.rotation_quaternion=Vector((0,0,1)).rotation_difference(d.normalized())
    cyl("stem",(0,0,0.86),0.045,0.14,"brown",rot=(D(15),0,0),verts=7)
    for i,(x,y,z,rz) in enumerate([(-0.42,-0.18,0.10,30),(0.44,-0.14,0.10,-35),(-0.30,0.30,0.08,140)]):
        sphere(f"leaf{i}",(x,y,z),(0.20,0.13,0.035),"green",rot=(D(12),0,D(rz)))
    sphere("baby_melon",(-0.38,0.22,0.14),(0.15,0.14,0.14),"melon_d")
    export("melon")

def sunbloom():
    clear()
    sphere("soil",(0,0,0.02),(0.40,0.40,0.09),"soil",ico=True)
    cyl("stem",(0,0,0.75),0.045,1.5,"green_d",verts=7)
    for i,(z,sx) in enumerate([(0.45,-1),(0.80,1),(1.10,-1)]):
        sphere(f"leaf{i}",(0.24*sx,0,z),(0.26,0.11,0.04),"green",rot=(0,D(-22*sx),D(18*sx)))
    # flower head facing front (-Y), slight nod
    cz=1.62
    cyl("head_back",(0,0.05,cz),0.24,0.12,"green_d",rot=(D(90),0,0),verts=10)
    cyl("center",(0,-0.04,cz),0.23,0.10,"brown",rot=(D(90),0,0),verts=12)
    cyl("center_in",(0,-0.10,cz),0.15,0.05,"amber",rot=(D(90),0,0),verts=10)
    for i in range(9):  # seed dots
        a=D(i*40); r=0.09 if i else 0
        sphere(f"seed{i}",(math.cos(a)*r,-0.135,cz+math.sin(a)*r),(0.028,0.02,0.028),"brown_d")
    for i in range(14):  # petals
        a=D(i*360/14)
        px,pz=math.cos(a)*0.36, cz+math.sin(a)*0.36
        sphere(f"petal{i}",(px,0.0,pz),(0.20,0.045,0.095),
               "yellow" if i%2 else "gold_l",rot=(0,-a,0))
    export("sunbloom")

def reed():
    clear()
    sphere("base",(0,0,0.03),(0.44,0.44,0.12),"stone_d",ico=True)
    sphere("rock1",(-0.30,-0.20,0.08),(0.16,0.14,0.10),"stone",ico=True)
    sphere("rock2",(0.32,0.16,0.07),(0.13,0.12,0.09),"stone",ico=True)
    crystals=[(0,0,1.25,0.13,"teal"),(-0.20,0.10,0.90,0.10,"teal_d"),
              (0.21,0.08,1.0,0.11,"teal"),(-0.13,-0.20,0.68,0.085,"teal_l"),
              (0.16,-0.18,0.78,0.09,"teal_d"),(0.02,0.24,0.58,0.075,"teal_l"),
              (-0.30,-0.06,0.48,0.07,"teal")]
    for i,(x,y,h,r,m) in enumerate(crystals):
        cone(f"crystal{i}",(x,y,h/2),r,r*0.55,h*0.72,m,
             rot=(y*0.45,-x*0.45,D(i*24)),verts=5)
        cone(f"crystal_tip{i}",(x-x*0.10,y+y*0.10,h*0.72+h*0.14),r*0.55,0.0,h*0.30,
             "teal_l" if m!="teal_l" else "white",
             rot=(y*0.45,-x*0.45,D(i*24)),verts=5)
    for i in range(6):  # reed blades around crystals
        a=D(i*60+18); x,y=math.cos(a)*0.34,math.sin(a)*0.34
        cone(f"blade{i}",(x,y,0.30),0.035,0.0,0.60,"green",
             rot=(math.sin(a)*0.35,-math.cos(a)*0.35,0),verts=5)
    export("reed")

def sprout():
    clear()
    sphere("soil",(0,0,0.03),(0.36,0.36,0.12),"soil",ico=True)
    sphere("soil_top",(0,0,0.10),(0.24,0.24,0.08),"brown",ico=True)
    cyl("stem",(0,0,0.30),0.035,0.42,"green",verts=7)
    for sx in (-1,1):
        sphere(f"leaf{sx}",(0.20*sx,0,0.52),(0.22,0.10,0.045),"green_l",rot=(0,D(-28*sx),D(14*sx)))
        sphere(f"leaf_under{sx}",(0.20*sx,0,0.49),(0.20,0.09,0.03),"green",rot=(0,D(-28*sx),D(14*sx)))
    sphere("bud",(0,0,0.56),(0.07,0.07,0.10),"green_l")
    sphere("seed_shell",(0.10,-0.14,0.16),(0.07,0.05,0.04),"gold",rot=(D(20),0,D(30)))
    export("sprout")

# ---------------- scenery ----------------
def tree():
    clear()
    cone("trunk",(0,0,0.75),0.30,0.17,1.5,"brown",verts=8)
    for i,(x,y,z,rz) in enumerate([(0.45,0,1.55,-50),(-0.42,0.10,1.65,55),(0.05,-0.42,1.75,0)]):
        cyl(f"branch{i}",(x*0.6,y*0.6,z-0.25),0.08,0.85,"brown_d",
            rot=(D(50) if i==2 else 0, D(rz), 0),verts=7)
    blobs=[(0,0,2.25,0.95),(-0.72,0.15,1.95,0.62),(0.72,0.10,2.0,0.66),
           (-0.30,-0.55,2.05,0.58),(0.35,-0.50,2.15,0.60),(0,0.45,2.45,0.62)]
    for i,(x,y,z,r) in enumerate(blobs):
        sphere(f"canopy{i}",(x,y,z),(r,r,r*0.9),
               ["olive","olive_d","olive_l"][i%3],ico=True)
    fruit=[(-0.85,-0.45,1.95),(0.85,-0.40,2.05),(-0.35,-0.95,2.10),(0.45,-0.88,2.25),
           (0.05,-1.0,2.45),(-0.95,0.25,2.25),(0.98,0.30,2.30),(0.20,-0.75,1.75)]
    for i,(x,y,z) in enumerate(fruit):
        sphere(f"fruit{i}",(x,y,z),(0.11,0.11,0.11),"terra" if i%2 else "gold")
    for i in range(5):
        a=D(i*72+20)
        sphere(f"root{i}",(math.cos(a)*0.34,math.sin(a)*0.34,0.06),(0.20,0.10,0.08),"brown_d",rot=(0,0,a))
    export("tree")

def barn():
    clear()
    box("base",(0,0,0.08),(2.5,2.0,0.16),"stone")
    box("walls",(0,0,0.95),(2.3,1.8,1.6),"terra")
    # cream corner trim
    for sx in (-1,1):
        for sy in (-1,1):
            box("trim",(1.12*sx,0.87*sy,0.95),(0.12,0.12,1.62),"cream")
    prism("roof",(0,0,1.75),2.7,2.15,0.85,"terra_d")
    box("ridge",(0,0,2.62),(0.16,2.2,0.10),"brown_d")
    prism("gable_front",(0,-0.92,1.75),2.3,0.06,0.78,"cream")
    # big door on front (-Y) with X brace
    box("door",(0,-0.93,0.85),(0.95,0.08,1.35),"brown")
    box("door_frame_t",(0,-0.98,1.55),(1.05,0.06,0.10),"cream")
    for s in (-1,1):
        box("door_brace",(0,-0.98,0.85),(1.25,0.05,0.13),"cream",rot=(0,D(52*s),0))
        box("door_side",(0.50*s,-0.98,0.85),(0.10,0.06,1.40),"cream")
    sphere("knob",(0.34,-1.0,0.85),(0.05,0.04,0.05),"gold")
    # hayloft window + side windows
    box("loft",(0,-0.97,2.05),(0.45,0.06,0.45),"sky")
    box("loft_frame",(0,-0.96,2.05),(0.55,0.04,0.08),"cream")
    for sx in (-1,1):
        box("window",(1.17*sx,-0.35,1.25),(0.06,0.50,0.50),"sky")
        box("window_bar",(1.19*sx,-0.35,1.25),(0.04,0.06,0.52),"cream")
        box("window_bar2",(1.19*sx,-0.35,1.25),(0.04,0.52,0.06),"cream")
    # silo beside barn
    cyl("silo",(1.75,0.45,1.15),0.48,2.3,"cream",verts=12)
    sphere("silo_dome",(1.75,0.45,2.30),(0.50,0.50,0.42),"olive")
    for z in (0.55,1.15,1.75):
        torus("silo_band",(1.75,0.45,z),0.49,0.035,"terra")
    # hay bale
    cyl("hay",(-1.55,-0.75,0.34),0.34,0.55,"gold",rot=(D(90),0,0),verts=10)
    torus("hay_band",(-1.55,-0.75,0.34),0.345,0.03,"terra",rot=(D(90),0,0))
    export("barn")

def well():
    clear()
    cyl("stone_ring",(0,0,0.32),0.52,0.64,"stone",verts=10)
    cyl("inner",(0,0,0.60),0.40,0.10,"dark",verts=10)
    cyl("water",(0,0,0.56),0.38,0.04,"sky",verts=10)
    torus("rim",(0,0,0.66),0.50,0.09,"stone_d",scale=(1,1,0.7))
    for i in range(8):  # stone bumps
        a=D(i*45)
        sphere(f"stone{i}",(math.cos(a)*0.52,math.sin(a)*0.52,0.28+(i%2)*0.22),
               (0.13,0.13,0.11),"stone_d" if i%2 else "stone",ico=True)
    for sx in (-1,1):
        box("post",(0.58*sx,0,0.95),(0.11,0.11,1.55),"wood")
    cyl("axle",(0,0,1.48),0.06,1.30,"brown_d",rot=(0,D(90),0),verts=8)
    cyl("rope",(0,0,1.12),0.022,0.68,"cream",verts=6)
    cone("bucket",(0,0,0.72),0.13,0.17,0.24,"wood",verts=9)
    torus("bucket_band",(0,0,0.80),0.165,0.022,"dark",scale=(1,1,0.7))
    cyl("crank",(0.72,0,1.48),0.035,0.22,"dark",rot=(0,D(90),0),verts=6)
    box("crank_handle",(0.82,0,1.34),(0.06,0.06,0.30),"terra")
    # little pitched roof
    for sy in (-1,1):
        box("roof_panel",(0,0.34*sy,1.92),(1.55,0.85,0.08),"terra",rot=(D(38*sy),0,0))
    box("ridge",(0,0,2.14),(1.6,0.14,0.09),"terra_d")
    export("well")

def fence():
    clear()
    for i,x in enumerate([-0.8,0.0,0.8]):
        box(f"post{i}",(x,0,0.42),(0.13,0.13,0.84),"wood")
        cone(f"post_cap{i}",(x,0,0.90),0.11,0.0,0.14,"brown_d",verts=4,rot=(0,0,D(45)))
    for j,z in enumerate([0.62,0.30]):
        box(f"rail{j}",(0,-0.09,z),(1.78,0.06,0.15),"wood" if j==0 else "brown")
    for x in (-0.8,0,0.8):
        for z in (0.62,0.30):
            sphere("nail",(x,-0.13,z),(0.028,0.02,0.028),"dark")
    # a vine + tiny flowers for charm
    for i,(x,z) in enumerate([(-0.55,0.68),(-0.15,0.55),(0.35,0.70),(0.62,0.52)]):
        sphere(f"vine_leaf{i}",(x,-0.14,z),(0.11,0.04,0.08),"green",rot=(0,0,D(i*35)))
        sphere(f"flower{i}",(x+0.08,-0.17,z+0.05),(0.045,0.03,0.045),"purple_l" if i%2 else "yellow")
    export("fence")

def cloud():
    clear()
    puffs=[(0,0,0.42,0.55),(-0.52,0.05,0.34,0.40),(0.54,0.02,0.36,0.42),
           (-0.25,-0.22,0.30,0.34),(0.28,-0.20,0.32,0.36),(0.05,0.28,0.36,0.38),
           (-0.82,0.10,0.26,0.26),(0.86,0.08,0.27,0.27)]
    for i,(x,y,z,r) in enumerate(puffs):
        sphere(f"puff{i}",(x,y,z),(r,r*0.82,r*0.72),"white")
    # soft flat-ish underside shading puff
    sphere("underside",(0,0,0.20),(0.72,0.48,0.24),"sky")
    export("cloud")

if __name__ == "__main__":
    for fn in [drone,wheat,carrot,berry,melon,sunbloom,reed,tree,barn,well,fence,cloud,sprout]:
        fn()
    print("ALL DONE")
