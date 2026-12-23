"""
Fair curves and smooth logic for the VANTA coupé (car-b). Pure numpy.

A `Curve` is a quintic B-spline that passes the given points with the smallest
possible change of curvature (the mathematical version of a designer's flexible
batten): long calm lines that accelerate towards their ends, no wobbles.
"""
import numpy as np

_BASIS = None


def _basis():
    """Polynomials (on 0..1) of the six quintic B-spline pieces that touch one interval."""
    global _BASIS
    if _BASIS is None:
        # Cox-de Boor on uniform knots, with polynomials in the local parameter.
        pieces = [np.array([1.0])]
        for p in range(1, 6):
            new = [np.zeros(p + 1) for _ in range(p + 1)]
            for j, poly in enumerate(pieces):
                # N_p(t+j) = (t+j)/p N_{p-1}(t+j) + (p+1-t-j)/p N_{p-1}(t+j-1)
                new[j][: len(poly)] += poly * j / p
                new[j][1: len(poly) + 1] += poly / p
                new[j + 1][: len(poly)] += poly * (p - j) / p
                new[j + 1][1: len(poly) + 1] -= poly / p
            pieces = new
        # pieces[j] belongs to the coefficient that started j intervals back, newest last
        _BASIS = np.array(pieces)
    return _BASIS


class Curve:
    """
    Curve([(y, value), (y, value, slope), ...], stiff=0.01)
    stiff: 0.001 passes the points exactly, 1..100 glides between them.
    """

    def __init__(self, points, stiff=0.01, lo=-2.7, hi=2.9, n=112, weight=None, hold=False):
        self.lo, self.h, self.n = lo, (hi - lo) / n, n
        self.range = (points[0][0], points[-1][0]) if hold else None
        B = _basis()
        nc = n + 5
        rows, rhs = [], []
        for i, pt in enumerate(points):
            w = 1.0 if weight is None else weight[i]
            u = (pt[0] - lo) / self.h
            k = int(np.clip(np.floor(u), 0, n - 1))
            t = u - k
            r = np.zeros(nc)
            r[k: k + 6] = B[::-1][:, :] @ t ** np.arange(6)
            rows.append(r * w)
            rhs.append(pt[1] * w)
            if len(pt) > 2 and pt[2] is not None:
                r = np.zeros(nc)
                d = np.arange(1, 6) * t ** np.arange(0, 5)
                r[k: k + 6] = B[::-1][:, 1:] @ d / self.h
                rows.append(r * 0.3)
                rhs.append(pt[2] * 0.3)
        A = np.array(rows)
        D = np.diff(np.eye(nc), 3, axis=0)
        s = np.sqrt(stiff)
        full = np.vstack([A, D * s, np.eye(nc) * 1e-9])
        c = np.linalg.lstsq(full, np.concatenate([rhs, np.zeros(len(D) + nc)]), rcond=None)[0]
        idx = np.arange(n)[:, None] + np.arange(6)[None]
        self.poly = np.einsum("ij,jk->ik", c[idx], B[::-1])  # (interval, power)

    def _at(self, y):
        y = np.asarray(y, dtype=float)
        if self.range:
            y = np.clip(y, *self.range)  # constant outside the given points
        u = (y - self.lo) / self.h
        k = np.clip(np.floor(u), 0, self.n - 1).astype(np.int64)
        return self.poly[k], u - k

    def __call__(self, y):
        p, t = self._at(y)
        r = p[..., 5]
        for j in (4, 3, 2, 1, 0):
            r = r * t + p[..., j]
        return r

    def d(self, y):
        p, t = self._at(y)
        r = 5 * p[..., 5]
        for j in (4, 3, 2, 1):
            r = r * t + j * p[..., j]
        return r / self.h


def lse(a, b, k):
    """Smooth maximum. Corner radius of a right angle: 1.41 k. Dies out quickly, infinitely smooth."""
    return k * np.logaddexp(a / k, b / k)


def lsemin(a, b, k):
    return -k * np.logaddexp(-a / k, -b / k)


def hyp(a, b, k):
    """Smooth maximum with long, accelerating run-outs (a hyperbola). Corner radius: 0.71 k."""
    return 0.5 * (a + b + np.sqrt((a - b) ** 2 + k * k))


def soft(t, k):
    """Smooth ramp: 0 below zero, t above."""
    return k * np.logaddexp(0, t / k)


def ease(a, b, t):
    """0 below a, 1 above b, with continuous curvature."""
    s = np.clip((t - a) / (b - a), 0, 1)
    return s * s * s * (s * (6 * s - 15) + 10)


def calm(a, b, t):
    """As ease(), but the change of curvature is continuous as well: reflections flow through without a corner."""
    s = np.clip((t - a) / (b - a), 0, 1)
    return s ** 4 * (35 - s * (84 - s * (70 - 20 * s)))
