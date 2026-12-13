//! Fit one area-preserving transform per island. No vertex is reprojected
//! independently, so a correction cannot open a seam or introduce a fold.
use super::{chart, diagnostics::stretch, dot, sub, Chart, Part, Uv};

fn count(part: &Part, c: &Chart, points: &[Uv]) -> usize {
    c.faces
        .iter()
        .filter(|&&f| {
            let pos = [0, 1, 2].map(|k| part.positions[part.indices[3 * f + k]]);
            let uv = [0, 1, 2].map(|k| points[3 * f + k]);
            stretch(pos, uv).is_some_and(|(s, _, _)| (s * 1000.).round() >= 1500.)
        })
        .count()
}

pub(super) fn correct(
    part: &Part,
    c: &mut Chart,
    points: &mut [Uv],
) -> Result<[usize; 2], &'static str> {
    let mut xx = 0.;
    let mut yy = 0.;
    let mut xy = 0.;
    let mut before = 0;
    // For a triangle with world-to-UV Jacobian J, the trace of
    // C = J*J^T / |det(J)| is r + 1/r, where r is its stretch ratio.
    // Sum the metric with world-area weights to avoid bias from tessellation.
    for &f in &c.faces {
        let pos = [0, 1, 2].map(|k| part.positions[part.indices[3 * f + k]]);
        let uv = [0, 1, 2].map(|k| points[3 * f + k]);
        let Some((ratio, _, paper)) = stretch(pos, uv) else {
            continue;
        };
        before += usize::from((ratio * 1000.).round() >= 1500.);
        let a = sub(pos[1], pos[0]);
        let b = sub(pos[2], pos[0]);
        let (aa, bb, ab) = (dot(a, a) / paper, dot(b, b) / paper, dot(a, b) / paper);
        let [u, v] = [1, 2].map(|i| [uv[i][0] - uv[0][0], uv[i][1] - uv[0][1]]);
        let metric = |i: usize, j: usize| {
            bb * u[i] * u[j] + aa * v[i] * v[j] - ab * (u[i] * v[j] + v[i] * u[j])
        };
        xx += metric(0, 0);
        yy += metric(1, 1);
        xy += metric(0, 1);
    }
    let det = xx * yy - xy * xy;
    if !det.is_finite() || det <= 0. || det < 1e-14 * (xx + yy).powi(2) {
        return Err("岛面积为零或过窄，无法校正比例，请先展开");
    }
    // The unique positive symmetric minimizer under det(M)=1 is
    // det(C)^(1/4) * C^(-1/2). It preserves area, orientation and handedness.
    let s = det.sqrt();
    let factor = 1. / (s * (xx + yy + 2. * s)).sqrt();
    let (a, b, d) = ((yy + s) * factor, -xy * factor, (xx + s) * factor);
    if (a - 1.).abs() + (d - 1.).abs() + b.abs() < 1e-6 {
        return Ok([before, before]);
    }
    for &face in &c.faces {
        for point in &mut points[3 * face..3 * face + 3] {
            let (x, y) = (point[0] - c.min[0], point[1] - c.min[1]);
            *point = [a * x + b * y, b * x + d * y];
        }
    }
    *c = chart(c.part, std::mem::take(&mut c.faces), points);
    Ok([before, count(part, c, points)])
}
