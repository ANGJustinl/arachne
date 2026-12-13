//! Object-space weathering. The seed and object bounds stay independent of UV
//! island placement, tile boundaries and output resolution.
use super::*;

#[derive(Deserialize)]
pub(super) struct Pattern {
    scale: f32,
    threshold: f32,
    softness: f32,
    seed: u32,
    bias: f32,
}

impl Pattern {
    pub(super) fn generate(
        &self,
        op: &Op,
        ids: &[isize],
        scene: &Scene,
        allowed: &[u8],
        cache: &mut PreviewMasks,
    ) -> Option<Vec<f32>> {
        let extent = (0..3)
            .map(|i| scene.high[i] - scene.low[i])
            .fold(1e-8f32, f32::max);
        let bias = self.bias;
        let geometry = match *op {
            Op::Chipping { angle, width, .. } | Op::Rust { angle, width, .. } => {
                let key = Generator::Wear {
                    direction: if matches!(op, Op::Rust { .. }) {
                        Edge::Concave
                    } else {
                        Edge::Convex
                    } as u8,
                    minimum: angle,
                    width: width * 0.01 * extent,
                    softness: 0.75,
                };
                Some(cache.values(key, scene, allowed, ids)?)
            }
            Op::Dust { axis, .. } => {
                let facing = Op::Facing {
                    axis,
                    center: 0.62,
                    feather: 0.34,
                };
                let missing = Anchor {
                    values: null(),
                    first: 0,
                    count: 0,
                };
                let Field::Single(weights) =
                    effect_field::<f32>(&facing, &[], ids, scene, allowed, cache, &missing)?
                else {
                    return None;
                };
                Some(weights)
            }
            _ => None,
        };
        ids.iter()
            .enumerate()
            .map(|(i, &id)| {
                let mut p: [f32; 3] = std::array::from_fn(|axis| unsafe {
                    (mask_component(&scene.points, id as usize, axis) - scene.low[axis]) / extent
                        * self.scale
                });
                if let Op::Oil { axis, .. } = *op {
                    let (k, reverse) = axis.parts();
                    let h = p[k] * if reverse { -1. } else { 1. };
                    let drift =
                        noise_mask(p, [0.; 3], 0.16, 0.5, 1., self.seed, scene.saturating_cells)?;
                    p[(k + 1) % 3] += bias * (drift - 0.5) * 0.4;
                    p[k] = h * (1. - 0.93 * bias);
                }
                let noise =
                    |s, seed| noise_mask(p, [0.; 3], s, 0.5, 1., seed, scene.saturating_cells);
                let grain = noise(1., self.seed)? * 0.62
                    + noise(2.71, self.seed ^ 0xb5ad)? * 0.26
                    + noise(7.37, self.seed ^ 0x4c7b)? * 0.12;
                let weight = geometry.as_ref().map_or(1., |v| v[i]);
                let shift = match op {
                    Op::Chipping { .. } | Op::Rust { .. } => (weight - 0.45) * bias * 0.68,
                    _ => 0.,
                };
                let t = ((grain + shift - self.threshold) / self.softness + 0.5).clamp(0., 1.);
                Some(t * t * (3. - 2. * t) * (1. - bias * (1. - weight)))
            })
            .collect()
    }
}
