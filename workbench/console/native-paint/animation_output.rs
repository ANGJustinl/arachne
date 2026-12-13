//! Bounded export history. All subframes are accumulated in linear, premultiplied
//! light. Reject changing pixels before blending the previous resolved frame.
type Pixel = [u8; 4];
pub struct Exposure {
    input: Vec<Pixel>,
    sum: Vec<[f32; 4]>,
    history: Vec<Pixel>,
    linear: [f32; 256],
    srgb: Vec<u8>,
}
impl Exposure {
    fn new(count: usize, blur: bool, temporal: bool) -> Self {
        let linear = std::array::from_fn(|i| {
            let v = i as f32 / 255.;
            if v <= 0.04045 {
                v / 12.92
            } else {
                ((v + 0.055) / 1.055).powf(2.4)
            }
        });
        let srgb = (0..=4096)
            .map(|i| {
                let v = i as f32 / 4096.;
                let x = if v <= 0.0031308 {
                    12.92 * v
                } else {
                    1.055 * v.powf(1. / 2.4) - 0.055
                };
                (x * 255.).round() as u8
            })
            .collect();
        Self {
            input: vec![[0; 4]; count],
            sum: vec![[0.; 4]; if blur { count } else { 0 }],
            history: vec![[0; 4]; if temporal { count } else { 0 }],
            linear,
            srgb,
        }
    }
    fn add(&mut self, weight: f32) {
        for (p, s) in self.input.iter().zip(&mut self.sum) {
            let a = weight * p[3] as f32;
            for j in 0..3 {
                s[j] += self.linear[p[j] as usize] * a;
            }
            s[3] += a;
        }
    }
    fn finish(&mut self, strength: f32, reset: bool) {
        for (p, s) in self.input.iter_mut().zip(&mut self.sum) {
            let k = 4096. / s[3].max(1e-8);
            for j in 0..3 {
                p[j] = self.srgb[((s[j] * k).round() as usize).min(4096)];
            }
            p[3] = s[3].round() as u8;
            *s = [0.; 4];
        }
        for (p, prev) in self.input.iter_mut().zip(&mut self.history) {
            if !reset && p[3] > 0 && p[3] == prev[3] {
                let d = (0..3).map(|c| p[c].abs_diff(prev[c])).max().unwrap();
                if d < 32 {
                    let t = strength.clamp(0., 0.85) * (1. - (d as f32 / 32.).powi(2)).powi(2);
                    for c in 0..3 {
                        p[c] = (p[c] as f32 + t * (prev[c] as f32 - p[c] as f32)).round() as u8;
                    }
                }
            }
            *prev = *p;
        }
    }
}

#[cfg(target_arch = "wasm32")]
mod wasm {
    use super::Exposure;
    #[no_mangle]
    pub extern "C" fn exposure_new(count: usize, blur: bool, temporal: bool) -> *mut Exposure {
        if !(1..=8_388_608).contains(&count) {
            return std::ptr::null_mut();
        }
        Box::into_raw(Box::new(Exposure::new(count, blur, temporal)))
    }
    #[no_mangle]
    pub extern "C" fn exposure_pixels(state: &mut Exposure) -> *mut u8 {
        state.input.as_mut_ptr().cast()
    }
    #[no_mangle]
    pub extern "C" fn exposure_add(state: &mut Exposure, w: f32) {
        state.add(w);
    }
    #[no_mangle]
    pub extern "C" fn exposure_finish(state: &mut Exposure, t: f32, reset: bool) {
        state.finish(t, reset);
    }
    /// # Safety
    /// Only pass a live handle allocated by exposure_new, exactly once.
    #[no_mangle]
    pub unsafe extern "C" fn exposure_free(state: *mut Exposure) {
        drop(unsafe { Box::from_raw(state) });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn linear_blur_preserves_coverage() {
        let mut e = Exposure::new(2, true, false);
        e.input = [[0, 0, 0, 255], [0, 0, 255, 0]].to_vec();
        e.add(0.5);
        e.input = [[255; 4], [255, 0, 0, 255]].to_vec();
        e.add(0.5);
        e.finish(0., true);
        assert_eq!(e.input, [[188, 188, 188, 255], [255, 0, 0, 128]]);
    }
    #[test]
    fn reject_moving_edges_and_cuts() {
        let mut e = Exposure::new(3, false, true);
        e.input.fill([100; 4]);
        e.finish(0.6, true);
        e.input = [
            [108, 108, 108, 100],
            [200, 200, 200, 100],
            [108, 108, 108, 90],
        ]
        .to_vec();
        e.finish(0.6, false);
        assert!(e.input[0][0] < 108);
        assert_eq!(e.input[1][0], 200);
        assert_eq!(e.input[2][0], 108);
        e.input.fill([110, 110, 110, 100]);
        e.finish(0.6, true);
        assert_eq!(e.input[0][0], 110);
    }
}
