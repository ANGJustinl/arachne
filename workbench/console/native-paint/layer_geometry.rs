//! Bounding boxes in top-left UV coordinates. Unknown projections have no box.
use serde_json::Value;

pub fn bounds(layer: &Value, assets: &Value) -> Option<[f64; 4]> {
    match layer["kind"].as_str()? {
        "decal" if layer["space"] == "uv" => {
            let asset = &assets[layer["image"].as_str()?];
            let (w, h) = (asset["width"].as_f64()?, asset["height"].as_f64()?);
            if w <= 0. || h <= 0. {
                return None;
            }
            let (x, y) = (layer["x"].as_f64()?, layer["y"].as_f64()?);
            let unit = layer["scale"].as_f64()? / w.max(h) / 2.;
            let w = w * layer["uvScale"][0].as_f64().unwrap_or(1.).abs();
            let h = h * layer["uvScale"][1].as_f64().unwrap_or(1.).abs();
            let (s, c) = layer["rotation"]
                .as_f64()
                .unwrap_or(0.)
                .to_radians()
                .sin_cos();
            let dx = unit * (c.abs() * w + s.abs() * h);
            let dy = unit * (c.abs() * h + s.abs() * w);
            Some([x - dx, y - dy, x + dx, y + dy])
        }
        "fill" if layer["maskEnabled"] == false => Some([0., 0., 1., 1.]),
        "fill"
            if !layer["mask"].is_string()
                && layer["maskEffects"].as_array().is_none_or(Vec::is_empty) =>
        {
            let strokes = layer["maskStrokes"]
                .as_array()
                .map_or(&[][..], Vec::as_slice);
            if strokes.is_empty() && layer["maskBase"].as_f64() != Some(0.) {
                return Some([0., 0., 1., 1.]);
            }
            if layer["maskBase"].as_f64() != Some(0.) || strokes.is_empty() {
                return None;
            }
            let mut rect = [1_f64, 1., 0., 0.];
            for stroke in strokes {
                if stroke["uv"] != true {
                    return None;
                }
                for (i, edge) in rect.iter_mut().enumerate() {
                    let n = stroke["rect"][i].as_f64()?;
                    *edge = if i < 2 { edge.min(n) } else { edge.max(n) };
                }
            }
            Some(rect)
        }
        _ => None,
    }
}

#[test]
fn rotated_decal_uses_scaled_axes_before_rotation() {
    let layer = serde_json::json!({
        "kind":"decal", "space":"uv", "image":"label", "x":0.5, "y":0.5,
        "rotation":90, "scale":0.5, "uvScale":[0.25,1.0]
    });
    let assets = serde_json::json!({"label":{"width":200,"height":100}});
    let rect = bounds(&layer, &assets).unwrap();
    for (x, expected) in rect.into_iter().zip([0.375, 0.4375, 0.625, 0.5625]) {
        assert!((x - expected).abs() < 1e-12);
    }
}
