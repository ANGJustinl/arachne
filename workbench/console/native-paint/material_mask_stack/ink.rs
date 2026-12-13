//! Local UV brush history for a single paint effect. Store unit UVs, not
//! preview bitmaps. Dabs within a stroke share one opacity envelope.
use super::{Blend, Coverage, Deserialize};

#[derive(Deserialize)]
pub(super) struct Stroke {
    points: Vec<[f32; 2]>,
    radius: f32,
    opacity: f32,
    value: f32,
    color: String,
    erase: bool,
}

pub(super) fn linear(hex: &str) -> [f32; 3] {
    let rgb = u32::from_str_radix(hex.trim_start_matches('#'), 16).unwrap_or_default();
    [16, 8, 0]
        .map(|shift| crate::transfer::decode_srgb64(f64::from((rgb >> shift) & 255) / 255.) as f32)
}

// Rasterize only the intersecting spans of the registered tile. Decals may
// supply a subset in a different order, so preserve the output row indices.
pub(super) fn raster(
    brushes: &[Stroke],
    ids: &[isize],
    count: usize,
    color: bool,
) -> Vec<[f32; 4]> {
    let side = count.isqrt();
    let mut pixels = vec![[0.; 4]; ids.len()];
    if ids.is_empty() || brushes.is_empty() || side == 0 {
        return pixels;
    }
    let mut order: Vec<_> = (0..ids.len()).collect();
    if !ids.is_sorted() {
        order.sort_unstable_by_key(|&i| ids[i]);
    }
    let mut alpha = vec![0_f32; ids.len()];
    let mut touched = Vec::new();
    for brush in brushes {
        let r = brush.radius * side as f32;
        let ink = if color {
            linear(&brush.color)
        } else {
            [brush.value; 3]
        };
        for &[u, v] in &brush.points {
            let x = u * side as f32 - 0.5;
            let y = v * side as f32 - 0.5;
            let first = ((y - r - 0.5) as usize).max(ids[order[0]] as usize / side);
            let last = ((y + r + 0.5) as usize)
                .min(ids[*order.last().unwrap()] as usize / side)
                .min(side - 1);
            let left = (x - r - 0.5) as usize;
            let right = ((x + r + 0.5) as usize).min(side - 1);
            for row in first..=last {
                let dy = (row as f32 - y).powi(2);
                let start = order.partition_point(|&i| (ids[i] as usize) < row * side + left);
                for &i in &order[start..] {
                    let id = ids[i] as usize;
                    if id > row * side + right {
                        break;
                    }
                    let distance = (((id % side) as f32 - x).powi(2) + dy).sqrt();
                    let amount = (r + 0.5 - distance).clamp(0., 1.) * brush.opacity;
                    if amount > alpha[i] {
                        if alpha[i] == 0. {
                            touched.push(i);
                        }
                        alpha[i] = amount;
                    }
                }
            }
        }
        for i in touched.drain(..) {
            let a = std::mem::take(&mut alpha[i]);
            for c in &mut pixels[i] {
                *c *= 1. - a;
            }
            if !brush.erase {
                for k in 0..3 {
                    pixels[i][k] += ink[k] * a;
                }
                pixels[i][3] += a;
            }
        }
    }
    pixels
}

pub(super) fn compose<T: Coverage>(
    output: &mut [T],
    ink: Vec<[f32; 4]>,
    opacity: f32,
    blend: Blend,
) {
    for (pixel, [value, _, _, a]) in output.iter_mut().zip(ink) {
        if a <= 0. {
            continue;
        }
        let b = value / a;
        let x = (*pixel).into() as f32;
        let y = match blend {
            Blend::Replace => b,
            Blend::Multiply => x * b,
            Blend::Add => (x + b).min(1.),
            Blend::Subtract => (x - b).max(0.),
            Blend::Max => x.max(b),
            Blend::Min => x.min(b),
        };
        pixel.blend_stroke(1. - opacity * a, y * opacity * a);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn repeated_dabs_and_eraser_preserve_underlying_mask() {
        let brush = |erase| Stroke {
            points: vec![[0.4375, 0.4375]; 2],
            radius: 0.125,
            color: "#ff0000".into(),
            value: 1.,
            opacity: 0.5,
            erase,
        };
        // Pixel 27 is the dab center in an 8x8 atlas. An unsorted subset
        // must still return its samples in caller order.
        let ids = [55, 27, 2];
        let ink = raster(&[brush(false), brush(true)], &ids, 64, true);
        assert_eq!(ink, [[0.; 4], [0.25, 0., 0., 0.25], [0.; 4]]);
        let mut mask = [0.5_f32; 3];
        compose(&mut mask, ink, 1., Blend::Replace);
        assert_eq!(mask, [0.5, 0.625, 0.5]);
    }
}
