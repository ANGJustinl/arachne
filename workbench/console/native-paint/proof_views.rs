//! Orthographic contact sheets for checking UV placement without a render service.
//! This deliberately previews base colour under a fixed light, not the final PBR render.
use crate::{
    document_png::{document_png_info, encode_scanlines},
    glb_surface_cache::{load_surface, SurfaceSettings},
    mesh_vectors::{cross, dot, unit, Point},
    registered_glb::with_registered_geometry,
    registration_surface::{to_paint, Surface},
};
use serde_json::Value;
use std::{collections::HashMap, path::Path};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;

pub struct ProofViews {
    mesh: Surface,
    slots: HashMap<String, i32>,
    colors: HashMap<i32, Vec<[u8; 3]>>,
}

impl ProofViews {
    pub fn open(doc: &Value) -> Result<Self> {
        let source = &doc["source"];
        if source["format"] != "glb" {
            return Err("多视角预览需要已登记的 GLB 模型".into());
        }
        let file = source["reviewSource"].as_str().ok_or("缺少模型路径")?;
        let sha = source["files"][file].as_str().ok_or("未登记模型指纹")?;
        with_registered_geometry(
            Path::new(file),
            Some((sha, "模型指纹已改变")),
            |model| {
                if source["uvSha256"] != model.uv_digest()? {
                    return Err("模型 UV 已变化".into());
                }
                let modeling = serde_json::from_value(doc["modeling"].clone())?;
                let (mesh, slots) = load_surface(model, modeling, &SurfaceSettings::default())?;
                Ok(Self {
                    mesh,
                    slots: slots.into_iter().map(|(n, i)| (n.to_owned(), i)).collect(),
                    colors: HashMap::new(),
                })
            },
        )
    }
    pub fn texture(&mut self, slot: &str, frame: &[u8]) -> Result<()> {
        if frame.len() != 512 * 512 * 15 {
            return Err("预览像素不完整".into());
        }
        if let Some(&id) = self.slots.get(slot) {
            if self.colors.len() >= 128 {
                return Err("预览最多支持 128 个纹理集".into());
            }
            self.colors.insert(
                id,
                frame.chunks_exact(15).map(|p| [p[0], p[1], p[2]]).collect(),
            );
        }
        Ok(())
    }
    pub fn missing(&self) -> Vec<&str> {
        let mut missing: Vec<_> = self
            .slots
            .iter()
            .filter(|(_, id)| !self.colors.contains_key(id))
            .map(|(s, _)| s.as_str())
            .collect();
        missing.sort_unstable();
        missing
    }
    pub fn png(&self, directions: &[Point], size: usize) -> Result<Vec<u8>> {
        if !(1..=6).contains(&directions.len()) || !(128..=1024).contains(&size) {
            return Err("视图数量或尺寸无效".into());
        }
        let columns = directions.len().min(3);
        let width = columns * size;
        let height = directions.len().div_ceil(columns) * size;
        let mut pixels = vec![[36, 39, 44]; width * height];
        for (index, &eye) in directions.iter().enumerate() {
            let offset = (index / columns) * size * width + index % columns * size;
            self.draw(unit(eye), size, width, &mut pixels[offset..])?;
        }
        let info = document_png_info(width as u32, height as u32, png::ColorType::Rgb, 1, &[]);
        let mut png = Vec::new();
        encode_scanlines(info, &mut png, |stream| {
            stream.write_all(pixels.as_flattened())
        })?;
        Ok(png)
    }

    fn draw(&self, eye: Point, size: usize, stride: usize, pixels: &mut [[u8; 3]]) -> Result<()> {
        let up = if eye[1].abs() > 0.999 {
            [0., 0., -1.]
        } else {
            [0., 1., 0.]
        };
        // Surface positions and normals are Z-up, CLI directions use glTF Y-up.
        let (eye, up) = (to_paint(eye), to_paint(up));
        let right = unit(cross(up, eye));
        let down = cross(right, eye);
        let project = |p| [dot(p, right), dot(p, down), dot(p, eye)];
        let mut lo = [f64::INFINITY; 2];
        let mut hi = [f64::NEG_INFINITY; 2];
        for &p in self.mesh.positions.iter().flatten() {
            let q = project(p);
            for i in 0..2 {
                lo[i] = lo[i].min(q[i]);
                hi[i] = hi[i].max(q[i]);
            }
        }
        let span = (hi[0] - lo[0]).max(hi[1] - lo[1]);
        if !span.is_finite() || span <= 0. {
            return Err("模型无可见范围".into());
        }
        let scale = 0.91 * size as f64 / span;
        let screen = |p| {
            let mut q = project(p);
            for i in 0..2 {
                q[i] = (q[i] - (hi[i] + lo[i]) * 0.5) * scale + size as f64 * 0.5;
            }
            q
        };
        let mut depth = vec![f64::NEG_INFINITY; size * size];
        let light = unit(std::array::from_fn(|i| {
            eye[i] - 0.55 * down[i] - 0.3 * right[i]
        }));
        for (face, triangle) in self.mesh.positions.iter().enumerate() {
            let [a, b, c] = triangle.map(screen);
            let det = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
            if det.abs() < 1e-10 {
                continue;
            }
            let range = |i: usize| {
                let start = a[i].min(b[i]).min(c[i]).floor() as usize;
                let end = a[i].max(b[i]).max(c[i]).ceil() as usize;
                start..end.min(size)
            };
            let colors = self
                .colors
                .get(&self.mesh.materials[face])
                .filter(|_| self.mesh.valid[face] != 0);
            let uv = self.mesh.uv[face];
            let lights = self.mesh.shading[face].map(|n| 0.54 + 0.52 * dot(n, light).max(0.));
            for y in range(1) {
                for x in range(0) {
                    let dx = x as f64 + 0.5 - a[0];
                    let dy = y as f64 + 0.5 - a[1];
                    let u = (dx * (c[1] - a[1]) - dy * (c[0] - a[0])) / det;
                    let v = (dy * (b[0] - a[0]) - dx * (b[1] - a[1])) / det;
                    if u < -1e-9 || v < -1e-9 || u + v > 1.000000001 {
                        continue;
                    }
                    let weights = [1. - u - v, u, v];
                    let z = dot(weights, [a[2], b[2], c[2]]);
                    if z <= depth[y * size + x] {
                        continue;
                    }
                    depth[y * size + x] = z;
                    let rgb = colors.map_or([145, 148, 153], |tex| {
                        let at = |n: f64| ((n * 512.) as usize).min(511);
                        let s = at(dot(weights, uv.map(|p| p[0])));
                        let t = at(1. - dot(weights, uv.map(|p| p[1])));
                        tex[t * 512 + s]
                    });
                    let strength = dot(weights, lights);
                    pixels[y * stride + x] = rgb.map(|c| (c as f64 * strength).round() as u8);
                }
            }
        }
        Ok(())
    }
}
