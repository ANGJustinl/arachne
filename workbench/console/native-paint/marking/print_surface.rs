//! Piecewise inverse mapping of a plane to two UV triangles. The diagonal
//! matters for tapered panels: even a straight stroke may bend on the atlas.
use super::{Point, Result, Ring, EPS};
use serde::{Deserialize, Serialize};

pub(super) const BOX: [Point; 4] = [[0., 0.], [1., 0.], [1., 1.], [0., 1.]];

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct PrintSurface {
    // Bounds of the two triangles in UV space.
    pub(crate) rect: [f64; 4],
    // In design coordinates, the inner print rectangle is 0..1 on both axes.
    pub(crate) corners: [Point; 4],
    // Diagonal connects this corner to the opposite corner.
    pub(crate) diagonal: usize,
}

fn orient([x, y]: Point, [u, v]: Point, [px, py]: Point) -> f64 {
    (u - x) * (py - y) - (v - y) * (px - x)
}
impl PrintSurface {
    pub(crate) fn check(&self, [l, t, r, b]: [f64; 4]) -> Result<()> {
        let [a, d, e, f] = self.rect;
        if self.diagonal > 1
            || a < l
            || d < t
            || e > r
            || f > b
            || e <= a
            || f <= d
            || self.corners.iter().flatten().any(|n| n.abs() > 100.)
        {
            return Err("印刷面超出标识区域".into());
        }
        for i in 0..4 {
            let [p, q, v] = [i, (i + 1) % 4, (i + 2) % 4].map(|k| self.corners[k]);
            if orient(p, q, v) < EPS || BOX.iter().any(|&c| orient(p, q, c) < -EPS) {
                return Err("标识区域没有连续平面".into());
            }
        }
        Ok(())
    }
    fn side(&self, p: Point) -> f64 {
        orient(
            self.corners[self.diagonal],
            self.corners[self.diagonal + 2],
            p,
        )
    }
    fn point(&self, p: Point) -> Point {
        let i = self.diagonal;
        let j = i + 2;
        let k = if self.side(p) >= 0. {
            (i + 3) % 4
        } else {
            i + 1
        };
        let [a, b, c] = [i, j, k].map(|n| self.corners[n]);
        let area = orient(a, b, c);
        let s = orient(a, p, c) / area;
        let t = orient(a, b, p) / area;
        let uv = |axis: usize| {
            let start = BOX[i][axis];
            let x = start + s * (BOX[j][axis] - start) + t * (BOX[k][axis] - start);
            self.rect[axis] + x.clamp(0., 1.) * (self.rect[axis + 2] - self.rect[axis])
        };
        [uv(0), uv(1)]
    }
    pub(super) fn project(&self, points: &[Point]) -> Ring {
        let mut result = Vec::with_capacity(points.len() + 2);
        for (&a, &b) in points.iter().zip(points.iter().cycle().skip(1)) {
            result.push(self.point(a));
            let (x, y) = (self.side(a), self.side(b));
            if (x > EPS && y < -EPS) || (x < -EPS && y > EPS) {
                let t = x / (x - y);
                result.push(self.point(std::array::from_fn(|i| a[i] + (b[i] - a[i]) * t)));
            }
        }
        result
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn straight_design_segments_follow_the_real_mesh_diagonal() {
        for diagonal in [0, 1] {
            let m = PrintSurface {
                rect: [0., 0., 1., 1.],
                corners: [[0., 0.], [1., 0.], [1.25, 1.], [-0.25, 1.]],
                diagonal,
            };
            m.check([0., 0., 1., 1.]).unwrap();
            let edges = m.project(&BOX);
            assert_eq!(edges.len(), 5);
            for [u, v] in edges {
                let left = if diagonal == 0 { u < v } else { u + v < 1. };
                let x = if diagonal == 0 {
                    if left {
                        1.5 * u - 0.25 * v
                    } else {
                        u + 0.25 * v
                    }
                } else if left {
                    u - 0.25 * v
                } else {
                    1.5 * u + 0.25 * v - 0.5
                };
                assert!(x.abs() < 1e-8 || (x - 1.).abs() < 1e-8);
            }
        }
    }
}
