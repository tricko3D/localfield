import math
import numpy as np
from build123d import Axis, Compound, Face, Location, Plane, Solid, Vector, Wire
from nanocct.BRep import BRep_Tool
from nanocct.BRepLib import BRepLib_ToolTriangulatedShape
from nanocct.BRepMesh import BRepMesh_IncrementalMesh
from nanocct.BRepTools import BRepTools
from nanocct.TopAbs import TopAbs_Orientation
from nanocct.TopLoc import TopLoc_Location

warnings = []


def one(shape):
    """A single Solid, or a Compound when a cut left several."""
    solids = shape.solids()
    return solids[0] if len(solids) == 1 else Compound(list(solids))


def _extrude(points, d):
    return Solid.extrude(Face(Wire.make_polygon(points, close=True)), Vector(*d))


def prism_y(pts, y0, y1):
    """Side outline of (x, z) points, extruded across."""
    return _extrude([Vector(x, y0, z) for x, z in pts], (0, y1 - y0, 0))


def prism_x(pts, x0, x1):
    """Cross-section of (y, z) points, extruded along."""
    return _extrude([Vector(x0, y, z) for y, z in pts], (x1 - x0, 0, 0))


def prism_z(pts, z0, z1):
    return _extrude([Vector(x, y, z0) for x, y in pts], (0, 0, z1 - z0))


def box(x0, x1, y0, y1, z0, z1):
    return prism_y([(x0, z0), (x1, z0), (x1, z1), (x0, z1)], min(y0, y1), max(y0, y1))


def cyl(origin, axis, r, h):
    return Solid.make_cylinder(r, h, Plane(origin=origin, z_dir=axis))


def lathe(pts, y=0, z=0):
    """Revolve (x, radius) points around an axis along X."""
    face = Face(Wire.make_polygon([Vector(x, 0, r) for x, r in pts], close=True))
    return Solid.revolve(face, 360, Axis((0, 0, 0), (1, 0, 0))).moved(Location((0, y, z)))


def octagon(x0, x1, z0, z1, c):
    return [(x0 + c, z0), (x1 - c, z0), (x1, z0 + c), (x1, z1 - c), (x1 - c, z1), (x0 + c, z1), (x0, z1 - c), (x0, z0 + c)]


def _key(e):
    p = e.position_at(0.37) + e.position_at(0.63)
    return tuple(round(c, 3) for c in (p.X, p.Y, p.Z)) + (round(e.length, 3),)


def _chains(edges):
    groups = []
    for e in edges:
        ends = {tuple(round(c, 3) for c in (v.X, v.Y, v.Z)) for v in e.vertices()}
        merged = ([e], set(ends))
        for g in [g for g in groups if g[1] & ends]:
            merged[0].extend(g[0]), merged[1].update(g[1])
            groups.remove(g)
        groups.append(merged)
    return [g[0] for g in groups]


def soften(shape, r, edges=None, name=""):
    """Round edges. A chain that fails is retried smaller; what stays sharp is noted in `warnings`."""
    edges = list(shape.edges() if edges is None else edges)
    if not edges:
        return shape
    try:
        out = one(shape.fillet(r, edges))
        if out.is_valid and out.volume > 0:
            return out
    except Exception:
        pass
    todo = [{_key(e) for e in g} for g in _chains(edges)]
    if len(todo) == 1:
        todo = [{_key(e)} for e in edges]
    for wanted in todo:
        for radius in (r, r * 0.6, r * 0.3):
            live = [e for e in shape.edges() if _key(e) in wanted]
            if not live:
                break
            try:
                out = one(shape.fillet(radius, live))
                if out.is_valid and out.volume > 0:
                    shape = out
                    break
            except Exception:
                continue
        else:
            warnings.append(f"{name}: sharp edge left near {next(iter(wanted))}")
    return shape


def cut(body, cutters, r=0.0, name=""):
    """Subtract cutters, then round only the new rims on the surface."""
    cutters = cutters if isinstance(cutters, (list, tuple)) else [cutters]
    out = one(body.cut(*cutters))
    if not r:
        return out
    old = {_key(e) for e in body.edges()}
    skin, tools = Compound(list(body.faces())), [Compound(list(c.faces())) for c in cutters]
    rim = [e for e in out.edges() if _key(e) not in old
           and skin.distance_to(e.position_at(.43)) < 1e-3
           and any(t.distance_to(e.position_at(.43)) < 1e-3 for t in tools)]
    return soften(out, r, rim, name)


def mesh(shape, tol, ang):
    """Triangles with exact surface normals: vertices, triangles, normals per corner.
    Detailed: tol 0.025, ang 0.16. Game: tol 0.25, ang 0.8."""
    BRepTools.Clean_s(shape.wrapped)
    BRepMesh_IncrementalMesh(shape.wrapped, tol, False, ang, False)
    V, T, N, base = [], [], [], 0
    for f in shape.faces():
        loc = TopLoc_Location()
        tri = BRep_Tool.Triangulation_s(f.wrapped, loc)
        if tri is None:
            continue
        BRepLib_ToolTriangulatedShape.ComputeNormals_s(f.wrapped, tri)
        move = loc.Transformation()
        flip = f.wrapped.Orientation() == TopAbs_Orientation.TopAbs_REVERSED
        for i in range(1, tri.NbNodes() + 1):
            p, d = tri.Node(i).Transformed(move), tri.Normal(i).Transformed(move)
            V.append((p.X(), p.Y(), p.Z())), N.append((d.X(), d.Y(), d.Z()))
        for i in range(1, tri.NbTriangles() + 1):
            a, b, c = tri.Triangle(i).Get()
            T.append((base + a - 1, base + (c if flip else b) - 1, base + (b if flip else c) - 1))
        base += tri.NbNodes()
    V, T, N = np.array(V), np.array(T), np.array(N)[np.array(T)]
    g = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]])
    s = np.sign((N * g[:, None]).sum(2))
    s[s == 0] = 1
    return V, T, N * s[..., None]
