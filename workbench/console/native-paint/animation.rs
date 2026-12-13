//! The clip is project data. Preview, output and the CLI share frame evaluation.
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Clip {
    pub start: u32,
    pub end: u32,
    pub fps: u32,
    tracks: Vec<Track>,
}
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Track {
    kind: String,
    target: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    parent: Option<String>,
    keys: Vec<Key>,
}
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Key {
    frame: u32,
    values: Vec<f64>,
    interpolation: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    ease: Option<[f64; 2]>,
}
fn name(s: &str) -> bool {
    !s.trim().is_empty() && s.len() <= 1024 && !s.chars().any(char::is_control)
}
fn valid(kind: &str, v: &[f64]) -> bool {
    if !v.iter().all(|x| x.is_finite() && x.abs() <= 1e6) {
        return false;
    }
    match kind {
        "camera" => {
            v.len() == 12
                && (5.0..=120.).contains(&v[9])
                && v[10] > 0.
                && matches!(v[11], 0. | 1.)
                && (0..3).any(|i| (v[i] - v[i + 3]).abs() > 1e-7)
                && v[6..9].iter().any(|x| x.abs() > 1e-7)
        }
        "object" => v.len() == 9 && v[6..].iter().all(|x| *x > 0.),
        "light" => {
            v.len() == 4 && v[3] >= 0. && v[3] <= 20. && v[..3].iter().all(|x| x.abs() <= 12.)
        }
        "material" => v.len() == 2 && v.iter().all(|x| (0.0..=1.).contains(x)),
        "opacity" => v.len() == 1 && (0.0..=1.).contains(&v[0]),
        _ => false,
    }
}
impl Clip {
    pub fn read(value: Value) -> Result<Self, String> {
        let clip: Self = serde_json::from_value(value).map_err(|_| "动画数据格式无效")?;
        if !(1..=120).contains(&clip.fps)
            || clip.start > clip.end
            || clip.end > 100000
            || clip.tracks.len() > 256
            || clip.tracks.iter().map(|t| t.keys.len()).sum::<usize>() > 8192
        {
            return Err("动画帧范围、帧率或轨道数量超限".into());
        }
        let mut seen = HashSet::new();
        let mut parents = HashMap::new();
        for t in &clip.tracks {
            if !name(&t.target)
                || !seen.insert((&t.kind, &t.target))
                || (t.kind == "camera" && t.target != "view")
                || t.keys.is_empty()
            {
                return Err("动画轨道为空、重复或目标无效".into());
            }
            if let Some(p) = &t.parent {
                if !name(p) || p == "*" || t.target == "*" || t.kind != "object" {
                    return Err("父物体无效".into());
                }
                parents.insert(&t.target, p);
            }
            let mut prev = None;
            for k in &t.keys {
                if k.frame > 100000
                    || prev.is_some_and(|p| p >= k.frame)
                    || !valid(&t.kind, &k.values)
                    || !matches!(
                        k.interpolation.as_str(),
                        "step" | "linear" | "smooth" | "in" | "out" | "bezier" | "orbit"
                    )
                    || k.interpolation == "orbit" && t.kind != "camera"
                    || k.ease
                        .is_some_and(|e| e.iter().any(|v| !(0.0..=1.).contains(v)))
                {
                    return Err("动画关键帧需按帧号递增，且数值和插值方式有效".into());
                }
                prev = Some(k.frame);
            }
        }
        for target in parents.keys() {
            let mut current = *target;
            let mut path = HashSet::new();
            while let Some(next) = parents.get(current) {
                if !path.insert(current) {
                    return Err("动画父子关系存在循环".into());
                }
                current = next;
            }
        }
        Ok(clip)
    }
    #[cfg(target_arch = "wasm32")]
    pub fn curve(&self, index: usize, count: u32) -> Result<Value, String> {
        let t = self.tracks.first().ok_or("请选择轨道")?;
        if index >= t.keys[0].values.len() || !(2..=4096).contains(&count) {
            return Err("曲线参数无效".into());
        }
        Ok(json!((0..count)
            .map(|i| t
                .at(self.start as f64
                    + (self.end - self.start) as f64 * i as f64 / (count - 1) as f64)[index])
            .collect::<Vec<_>>()))
    }
    pub fn sample(&self, frame: f64) -> Value {
        Value::Array(self.tracks.iter().map(|t|json!({"kind":t.kind,"target":t.target,"parent":t.parent,"values":t.at(frame)})).collect())
    }
}
// Interpolate the radius and elevation separately from azimuth so opposite
// viewpoints never pass through the focal point. Viewport cameras are Y-up.
fn orbit(a: &[f64], b: &[f64], w: f64, out: &mut [f64]) {
    use std::f64::consts::{PI, TAU};
    let polar = |v: &[f64]| {
        let (x, y, z) = (v[0] - v[3], v[1] - v[4], v[2] - v[5]);
        let h = x.hypot(z);
        (h.hypot(y), y.atan2(h), x.atan2(z))
    };
    let (r0, e0, a0) = polar(a);
    let (r1, e1, a1) = polar(b);
    let r = r0 + (r1 - r0) * w;
    let e = e0 + (e1 - e0) * w;
    let az = a0 + ((a1 - a0 + PI).rem_euclid(TAU) - PI) * w;
    out[0] = out[3] + r * e.cos() * az.sin();
    out[1] = out[4] + r * e.sin();
    out[2] = out[5] + r * e.cos() * az.cos();
}
impl Track {
    fn at(&self, frame: f64) -> Vec<f64> {
        let n = self.keys.partition_point(|k| k.frame as f64 <= frame);
        let a = &self.keys[n.saturating_sub(1)];
        if n == 0 || n == self.keys.len() || a.interpolation == "step" || frame == a.frame as f64 {
            return a.values.clone();
        }
        let b = &self.keys[n];
        let u = (frame - a.frame as f64) / f64::from(b.frame - a.frame);
        let w = match a.interpolation.as_str() {
            "smooth" | "orbit" => u * u * (3. - 2. * u),
            "in" => u * u,
            "out" => u * (2. - u),
            "bezier" => {
                let [s, e] = a.ease.unwrap_or([0., 1.]);
                3. * (1. - u) * (1. - u) * u * s + 3. * (1. - u) * u * u * e + u * u * u
            }
            _ => u,
        };
        let mut out: Vec<_> = a
            .values
            .iter()
            .zip(&b.values)
            .map(|(x, y)| x + (y - x) * w)
            .collect();
        if self.kind == "camera" {
            if a.interpolation == "orbit" {
                orbit(&a.values, &b.values, w, &mut out);
            }
            out[11] = a.values[11];
            if !valid("camera", &out) {
                return a.values.clone();
            }
        }
        out
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    fn clip(mode: &str) -> Value {
        json!({"start":1,"end":25,"fps":24,"tracks":[{"kind":"opacity","target":"a","keys":[
 {"frame":1,"values":[0.],"interpolation":mode},{"frame":25,"values":[1.],"interpolation":"linear"}]}]})
    }
    #[test]
    fn camera_orbit_preserves_radius_and_exact_keys() {
        let mut v = clip("orbit");
        let t = &mut v["tracks"][0];
        t["kind"] = json!("camera");
        t["target"] = json!("view");
        for (i, z) in [2, -2].iter().enumerate() {
            t["keys"][i]["values"] = json!([0, 0, z, 0, 0, 0, 0, 1, 0, 35, 2, 0]);
        }
        let c = Clip::read(v).unwrap();
        let mid = c.tracks[0].at(13.);
        assert!((mid[0].abs() - 2.).abs() < 1e-9);
        assert_eq!(c.tracks[0].at(1.)[2], 2.);
        assert_eq!(c.tracks[0].at(25.)[2], -2.);
    }
    #[test]
    fn interpolation() {
        for (mode, y) in [
            ("linear", 0.25),
            ("step", 0.),
            ("in", 0.0625),
            ("out", 0.4375),
            ("smooth", 0.15625),
            ("bezier", 0.15625),
        ] {
            let c = Clip::read(clip(mode)).unwrap();
            assert_eq!(c.sample(7.)[0]["values"][0], y);
            assert_eq!(c.sample(25.)[0]["values"][0], 1.);
            assert_eq!(c.sample(0.)[0]["values"][0], 0.);
        }
    }
    #[test]
    fn reject_invalid_keys() {
        let mut c = clip("linear");
        c["tracks"][0]["keys"][1]["frame"] = json!(1);
        assert!(Clip::read(c).is_err());
        assert!(Clip::read(clip("bad")).is_err());
    }
}
