"""
Where everything stands in the NOIR dining room: tables, chairs, settings,
lamps, bottles. Plain data, shared by previews, bakes and the export.
"""
import math

import numpy as np

import restaurant_props as props
import restaurant_room as room
from restaurant_kit import TAU, place, rotation

CLOTH_TOP = 0.748  # upper side of the linen
LAMP_RIM = 1.60

# id, x, y, cloth, cloth turn, seats as (angle around the table, chair?), lamp scale and rim height.
# Optional: `close` seats that the camera visits (finer light), `glasses` and `slide` move the glasses
# or the whole setting of a seat, `candle` and `menu` are positions relative to the middle of the table.
TABLES = [
    dict(id="two", x=0.42, y=-3.95, cloth="round", turn=0.50, half=0.43, seats=[(-0.25, "chair"), (-0.25 + math.pi, "chair")], lamp=(1.0, 1.60), close=(0, 1), candle=(0.010, -0.020), menu=(0.233, 0.243, -0.70)),
    dict(id="niche1", x=-3.40, y=room.BAYS[0], cloth="square", turn=0.02, half=0.40, seats=[(math.pi, None), (0.0, "chair")], lamp=(0.86, 1.62)),
    dict(id="niche2", x=-3.41, y=room.BAYS[1], cloth="square2", turn=1.58, half=0.40, seats=[(math.pi, None), (0.0, "chair")], lamp=(0.86, 1.62)),
    dict(id="niche3", x=-3.39, y=room.BAYS[2], cloth="square", turn=3.13, half=0.40, seats=[(math.pi, None), (0.0, "chair")], lamp=(0.86, 1.62), close=(0, 1), menu=(0.020, 0.285, 1.90)),
    dict(id="niche4", x=-3.40, y=room.BAYS[3], cloth="square2", turn=0.0, half=0.40, seats=[(math.pi, None), (0.0, "chair")], lamp=(0.86, 1.62), close=(0, 1)),
    dict(id="middle", x=-0.30, y=0.55, cloth="large", turn=0.3, half=0.74, seats=[(math.radians(a), "chair") for a in (-126, -54, 18, 90, 162)], lamp=(1.55, 1.74), close=(0, 1, 2)),
    # One chair looks straight out of the window, the other one sits around the corner.
    dict(id="window2", x=3.30, y=room.BAYS[1], cloth="square", turn=1.55, half=0.40, seats=[(math.pi, "chair"), (-math.pi / 2, "chair")], lamp=(0.86, 1.62), close=(0, 1), slide=(0.10, -0.10), glasses=((0.020, 0.006), (-0.020, 0.112)), candle=(0.060, 0.150), menu=(0.200, 0.290, 1.95)),
    dict(id="window3", x=3.28, y=room.BAYS[2], cloth="square2", turn=3.16, half=0.40, seats=[(-math.pi / 2, "chair"), (math.pi / 2, "chair")], lamp=(0.86, 1.62)),
    dict(id="window4", x=3.26, y=room.BAYS[3], cloth="square", turn=4.70, half=0.40, seats=[(-math.pi / 2, "chair"), (math.pi / 2, "chair")], lamp=(0.86, 1.62)),
]
STOOLS = [-2.25, -1.12, 0.03, 1.10, 2.24]
STOOL_Y = 4.50
BAR_LAMPS = [-1.69, 0.0, 1.69]
CONSOLE = (1.42, 3.05)


def build(seed=12):
    rng = np.random.default_rng(seed)
    items = []

    def put(kind, m, **extra):
        items.append(dict(kind=kind, m=m, **extra))

    for t, table in enumerate(TABLES):
        base = place(table["x"], table["y"], 0, 0)
        put("cloth-" + table["cloth"], base @ rotation("z", table["turn"]), table=table["id"], close="close" in table)
        put("pedestal", base, table=table["id"])
        scale, rim = table["lamp"]
        put("pendant", place(table["x"], table["y"], rim, rng.uniform(0, 6), scale), table=table["id"])
        half = table["half"]
        big = table["cloth"] == "large"
        for k, (angle, seat) in enumerate(table["seats"]):
            d = np.array([math.cos(angle), math.sin(angle)])
            # Local frame of the guest: +y looks at the middle of the table.
            turn = angle + math.pi / 2
            if seat:
                away = half + 0.235 + rng.normal(0, 0.022)
                slip = rng.normal(0, 0.018)
                put("chair", place(table["x"] + d[0] * away - d[1] * slip, table["y"] + d[1] * away + d[0] * slip, 0, turn + rng.normal(0, 0.055)), table=table["id"])
            # Around a corner both settings move away from each other.
            slide = table["slide"][k] if "slide" in table else 0.0
            guest = place(table["x"] + d[0] * (half - 0.185) + d[1] * slide, table["y"] + d[1] * (half - 0.185) - d[0] * slide, CLOTH_TOP, turn + rng.normal(0, 0.012))
            j = lambda s: rng.normal(0, s)
            close = k in table.get("close", ())
            put("plate", guest @ place(j(0.003), j(0.003), 0, rng.uniform(0, 6)), close=close)
            odd = table["id"] == "two" and k == 0  # somebody has straightened this place in a hurry
            put("napkin", guest @ place(0.012 if odd else j(0.004), j(0.004), 0.0072, -0.36 if odd else j(0.045)), close=close)
            put("fork", guest @ place(-0.166 + j(0.0015), -0.105 + j(0.003), 0.0004, j(0.012)))
            put("fork", guest @ place(-0.201 + j(0.0015), -0.105 + j(0.003), 0.0004, j(0.014), 0.9))
            put("knife", guest @ place(0.160 + j(0.0015), -0.110 + j(0.003), 0.0004, j(0.012)))
            put("spoon", guest @ place(0.203 + j(0.0015), -0.100 + j(0.003), 0.0004, j(0.012)))
            wide = 0.045 if table["id"] == "two" else 0.0  # the table everybody sees first: glasses side by side
            gx, gy = table["glasses"][k] if "glasses" in table else (0.0 if big or wide else 0.020, 0.0)
            put("wine", guest @ place(0.150 + wide + gx + j(0.004), 0.185 - wide * 0.3 + gy + j(0.004), 0.0005, rng.uniform(0, 6)))
            put("water", guest @ place(0.073 + wide * 0.8 + gx + j(0.004), 0.212 - wide * 0.2 + gy + j(0.004), 0.0005, rng.uniform(0, 6)))
            if table["id"] in ("two", "middle"):
                put("plate-small", guest @ place(-0.262 + j(0.003), 0.152 + j(0.003), 0.0, rng.uniform(0, 6), 0.56), close=close)
        # Candle and card in the middle of the table.
        a = table["seats"][0][0] + math.pi / 2
        off = 0.006 if not big else 0.16
        cx, cy = table.get("candle", (math.cos(a) * off, math.sin(a) * off))
        put("candle", place(table["x"] + cx, table["y"] + cy, CLOTH_TOP, rng.uniform(0, 6)), wax=float(rng.uniform(0.030, 0.058)), group=t % 3, table=table["id"])
        if big:
            put("candle", place(table["x"] - math.cos(a) * 0.14, table["y"] - math.sin(a) * 0.14 + 0.05, CLOTH_TOP, 1.0), wax=0.044, group=(t + 1) % 3, table=table["id"])
        if table["id"] != "middle":
            mx, my, turn = table.get("menu", (-math.cos(a) * 0.272, -math.sin(a) * 0.272, a + math.pi / 2 + j(0.12)))
            put("menu", place(table["x"] + mx, table["y"] + my, CLOTH_TOP, turn), table=table["id"], close="close" in table)

    for i, x in enumerate(STOOLS):
        put("stool", place(x + rng.normal(0, 0.02), STOOL_Y + rng.normal(0, 0.03), 0, rng.normal(0, 0.10)), table="bar")
    for x in BAR_LAMPS:
        put("pendant", place(x, room.BAR["front"] + 0.13, 1.92, 0, 0.62), table="bar")
    bar_top(put, rng)
    bottles(put, rng)
    return items


def bar_top(put, rng):
    """Three places set at the bar and freshly polished glasses."""
    z = room.BAR["top"] + 0.0002
    y = room.BAR["front"] - room.BAR["overhang"]
    for x in (STOOLS[1], STOOLS[2], STOOLS[3]):
        put("plate", place(x - 0.01, y + 0.175, z, rng.uniform(0, 6)), close=x == STOOLS[2])
        put("napkin", place(x - 0.01, y + 0.175, z + 0.0072, rng.normal(0, 0.05)), close=x == STOOLS[2])
        put("knife", place(x + 0.165, y + 0.065, z, rng.normal(0, 0.03)))
        put("fork", place(x - 0.185, y + 0.070, z, rng.normal(0, 0.03)))
        put("water", place(x + 0.205, y + 0.335, z, 0))
        put("wine", place(x + 0.115, y + 0.365, z, 0))
    for i, x in enumerate((-1.68, 0.52, 1.70)):
        put("candle", place(x, y + 0.42, z, rng.uniform(0, 6)), wax=float(rng.uniform(0.03, 0.056)), group=(i + 1) % 3, table="bar")
    put("menu", place(STOOLS[2] - 0.34, y + 0.38, z, 0.30), table="bar", close=True)
    for i in range(3):
        for k in range(2):
            put("wine", place(-2.62 + i * 0.105 + rng.normal(0, 0.006), y + 0.44 + k * 0.11 + rng.normal(0, 0.006), z + 0.004, 0), upside=False)


def bottles(put, rng):
    kinds = list(props.BOTTLES)
    for c in (-room.BAY, 0.0, room.BAY):
        for level, z in enumerate(room.SHELVES):
            half = room.shelf_half(z) - 0.07
            if level == 3:
                half = room.shelf_half(z + 0.26) - 0.05
            x = -half
            last, run = None, 0
            while x < half:
                if run <= 0:
                    last = kinds[int(rng.integers(len(kinds)))]
                    run = int(rng.integers(1, 5))
                    if rng.random() < 0.22:
                        x += rng.uniform(0.05, 0.16)  # a gap: something is always being used
                r = max(p[0] for p in props.BOTTLES[last][0])
                x += r
                if x + r > half + 0.02:
                    break
                depth = 0.12 + rng.uniform(-0.02, 0.05)
                base = z + (0.0005 if level == 0 else 0.0005)
                put("bottle-" + last, place(c + x, room.HALF_Y + depth, base, rng.normal(0, 0.25), rng.uniform(0.94, 1.04)), arch=c, level=level, tint=int(rng.integers(0, 6)), fill=float(rng.uniform(0.35, 0.95)))
                x += r + rng.uniform(0.008, 0.026)
                run -= 1
