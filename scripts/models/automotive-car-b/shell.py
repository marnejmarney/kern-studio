"""The outer skin of the VANTA coupé: every panel between the lines of cuts.py."""
import numpy as np

import cuts
import surface as S
from mesh import NEAR, SYM, Edge, Hull, Top, crossing, cut, lengths, panel, ribbon

SHUT = Edge(0.0020, 0.0020, 0.014)                       # shut line: 4 mm wide, rounded, black inside
LIP = Edge(0.0, 0.0045, 0.016, "Paint", 3)               # rolled edge of the wheel arches
OPEN = Edge(0.0, 0.0025, 0.014, "Paint")                 # edge of an opening: the paint turns inwards
LAMP = Edge(0.0, 0.0022, 0.0055, "Paint")                # the same around lamps: their housing begins right behind it
NOSE = Edge(0.0020, 0.0020, 0.009)                       # front edge of bonnet and wings, above the lamps
HEM = Edge(0.0, 0.0020, 0.018)                           # lower edge: black parts overlap it
SEAM = Edge(0.0012, 0.0012, 0.010)                       # paint against black trim


class Skin:
    def __init__(self, detail):
        self.detail = detail
        self.L = cuts.all_lines()
        self.hull = Hull(-0.75, Hull.A1, 0.0, 5.0)
        self.front = Hull(Hull.A0, -0.45, 0.0, 5.0)
        self.section = Hull(-0.75, 1.95, 0.0, 5.0, ends=False)
        self.skirts = Hull(-1.10, 1.10, 0.0, 2.0)
        self.top = Top(0.0, 0.86, -2.235, -0.45)
        self.cowl = Top(0.0, 0.86, -0.75, -0.38)

    def middle(self, v0, v1, view):
        return cuts.middle(v0, v1, view)

    def piece(self, name, a, b, chart, over=0.0):
        """Part of a line between its crossings with two others (None: its own end), `over` metres longer at each crossing."""
        P = self.L[name]
        q, s, i = chart.inv(P), lengths(P), np.arange(len(P))
        c = [crossing(q, chart.inv(self.L[o])) if o else None for o in (a, b)]
        u = [c[0][0] if c[0] else 0, c[1][0] if c[1] else len(P) - 1.001]
        way = 1 if u[1] > u[0] else -1
        u = [np.interp(np.interp(v, i, s) + (k * way * over if e else 0), s, i) for v, e, k in zip(u, c, (-1, 1))]
        return cut(P, min(u[0], len(P) - 1.001), min(u[1], len(P) - 1.001))

    def painted(self, b):
        L, D = self.L, self.detail
        F = D.pick(D, NEAR)
        node = "Body"
        panel(b, node, "Paint", self.top, [
            (self.middle(-2.225, -0.60, "top"), SYM), (L["bonnet_back"], SHUT, 0.030), (L["bonnet_side"], SHUT, 0.010), (L["nose"], NOSE, 0.004)], F, name="bonnet")
        panel(b, node, "Paint", self.front, [
            (L["nose"], NOSE, 0.004), (L["wing"], SHUT, 0.004), (L["arch_f"], LIP, 0.004, "last"), (L["skirt"], SHUT, 0.004), (L["door_front"], SHUT, 0.004), (L["bonnet_side"], SHUT, 0.004)], F, name="wing")
        panel(b, node, "Paint", self.hull, [
            (L["skirt"], SHUT, 0.035), (L["door_back"], SHUT, 0.006), (L["belt"], SEAM, 0.004), (L["door_front"], SHUT, 0.022)], D, name="door", holes=[([(L["handle"], SHUT)], True)])
        side = lambda both, holes: panel(b, node, "Paint", self.hull, [
            (L["rail"], SHUT, 0.003), (L["band_top"], LAMP, 0.004),
            (L["tail"], SHUT, 0.004), (L["arch_r"], LIP, 0.004, "first"), (L["skirt"], SHUT, 0.004), (L["door_back"], SHUT, 0.004), (L["belt"], SEAM, 0.008, "last"), (L["window_top"], SEAM, 0.008),
            (L["belt"], SEAM, 0.004), (L["door_front"], SHUT, 0.004)], D, both=both, name="side", holes=holes)
        side(False, [([(L["flap"], SHUT)], True)])
        side("right", ())
        panel(b, node, "Paint", self.section, [
            (L["header"], SEAM, 0.05), (L["rail"], SHUT, 0.05), (L["rear_top"], SEAM, 0), (self.middle(0.0, 0.76, "top"), SYM)], D, name="roof")
        panel(b, node, "Paint", self.hull, [
            (L["rear_low"], SEAM, 0.05), (L["rail"], SHUT, 0.003), (L["band_top"], LAMP, 0), (np.concatenate([self.middle(1.76, 2.33, "top"), self.middle(0.93, 0.86, "rear")]), SYM)], D, name="lid")
        panel(b, node, "Paint", self.front, [
            (self.middle(0.14, 0.24, "front"), SYM), (L["intake"], OPEN, 0, "last"), (self.middle(0.30, 0.60, "front"), SYM), (L["nose"], SHUT, 0.004), (L["lamp_in"], LAMP, 0.006), (L["lamp_low"], LAMP, 0.002),
            (L["wing"], SHUT, 0.004), (L["arch_f"], LIP, 0.02), (L["front_low"], HEM, 0)], F, name="front", holes=[([(L["slot"], OPEN)], True)])
        panel(b, node, "Paint", self.hull, [
            (L["band_low"], LAMP, 0.002), (L["tail"], SHUT, 0.004), (L["arch_r"], LIP, 0.02, "last"), (L["diffuser"], HEM, 0), (self.middle(0.30, 0.55, "rear"), SYM), (L["plate"], OPEN, 0, "last"),
            (self.middle(0.60, 0.80, "rear"), SYM)], D, name="rear")
        panel(b, node, "Paint", self.skirts, [(L["skirt_low"], HEM, 0.012), (L["arch_r"], LIP, 0.004), (L["skirt"], SHUT, 0.004), (L["arch_f"], LIP, 0.012, "last")], D, name="sill")
        panel(b, node, "Paint", self.hull, [(L["handle"], SHUT)], D, closed_curve=True, name="handle")
        panel(b, node, "Paint", self.hull, [(L["flap"], SHUT)], D, closed_curve=True, name="flap", both=False)

    def gaps(self, b):
        """Black strips behind the shut lines: nobody looks through the car. They overlap where lines meet."""
        L = self.L
        step = self.detail.pick(0.04, 0.10)
        cutline = lambda name, a, z, chart: self.piece(name, a, z, chart, 0.010)
        F, H, M = self.front, self.hull, self.section
        for P in (cutline("bonnet_side", "bonnet_back", "nose", F), cutline("nose", None, "lamp_in", F), cutline("wing", "nose", "arch_f", F), cutline("door_front", "skirt", "bonnet_side", F),
                  cutline("door_back", "belt", "skirt", H), cutline("rail", "header", "band_top", H), cutline("tail", "arch_r", "band_top", H), cutline("header", None, "rail", M), cutline("rear_top", None, "rail", M),
                  cutline("skirt", "arch_f", "arch_r", self.skirts), cutline("belt", "door_front", "door_back", H)):
            ribbon(b, "Body", "Dark", P, 0.020, 0.0135, step=step)
        q = F.inv(L["nose"])
        ribbon(b, "Body", "Dark", cut(L["nose"], len(q) * 0.92, len(q) - 1.001), 0.020, 0.0135, step=step)        # beyond the tip of the lamp
        for name, both in (("handle", True), ("flap", False)):
            ribbon(b, "Body", "Dark", L[name], 0.018, 0.0100, step=step, both=both)
        ribbon(b, "Body", "Dark", cutline("rail", "door_front", "cowl", H), 0.050, 0.0150, step=step)
        ribbon(b, "Body", "Dark", cutline("window_top", "belt", None, H), 0.022, 0.0125, step=step, shift=0.0055)      # above the side windows
        ribbon(b, "Body", "Dark", L["lamp_in"], 0.012, 0.0072, step=step, shift=-0.0052)

    def black(self, b):
        """The panel under the rear bumper, with the openings of the tail pipes, and the scuttle below the windscreen."""
        L, D = self.L, self.detail
        rim = Edge(0.0, 0.0025, 0.016, "Carbon")
        panel(b, "Body", "Carbon", self.hull, [
            (L["diffuser"], Edge(-0.010, 0.001, 0), 0), (self.middle(0.17, 0.42, "rear"), SYM), (L["valance_low"], rim, 0.004), (L["arch_r"], Edge(0.003, 0.0015, 0.012, "Carbon"), 0.004, "last")],
            D, offset=0.0060, name="valance", holes=[([(L["exhaust"], Edge(0.0, 0.0020, 0.014, "Carbon"))], True)])
        panel(b, "Body", "Plastic", self.cowl, [
            (L["bonnet_back"], Edge(-0.022, 0.001, 0), 0), (L["door_front"], Edge(-0.007, 0.001, 0), 0), (L["rail"], Edge(-0.007, 0.001, 0), 0), (L["cowl"], Edge(-0.012, 0.001, 0), 0), (self.middle(-0.72, -0.56, "top"), SYM)],
            D, offset=0.016, corner=0, name="cowl", ao=0.55)

    def glass(self, b):
        L, D = self.L, self.detail
        lens = Edge(0.0012, 0.0008, 0.006, "Dark")
        top = Edge(0.0012, 0.0008, 0)                    # no black flange above the light: it would cut a line into it
        panel(b, "Body", "LampLens", self.front, [(L["nose"], top, 0.003), (L["lamp_low"], lens, 0.006), (L["lamp_in"], lens, 0.004)], D.pick(D, NEAR), offset=0.0006, name="lamp cover")
        E = Edge(0.0045, 0.0012, 0.004, "Dark")
        mid = self.middle
        panel(b, "Body", "Glass", self.section, [(L["cowl"], E, 0.05), (L["rail"], E, 0.05), (L["header"], E, 0), (mid(-0.64, 0.05, "top"), SYM)], D, offset=0.0025, name="screen")
        panel(b, "Body", "Glass", self.section, [(L["rear_top"], E, 0.05), (L["rail"], E, 0.05), (L["rear_low"], E, 0), (mid(0.70, 1.83, "top"), SYM)], D, offset=0.0025, name="rear window")
        W = Edge(0.0085, 0.0012, 0.004, "Dark")
        P = Edge(0.0, 0.0012, 0.004, "Dark")
        panel(b, "Body", "Glass", self.section, [(L["belt"], W, 0.004), (cuts.pillar_b(-0.014), P, 0.004), (L["window_top"], W, 0.012)], D, offset=0.005, name="door glass")
        panel(b, "Body", "Glass", self.section, [(L["belt"], W, 0.012, "last"), (L["window_top"], W, 0.004), (cuts.pillar_b(0.014), P, 0.004)], D, offset=0.005, name="quarter glass")
