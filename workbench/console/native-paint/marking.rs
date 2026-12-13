//! Parametric panel artwork. The CLI and the WebAssembly preview share this
//! geometry. Store a normal selection mask as well as its editable dimensions.
use serde::Deserialize;
use serde_json::{json, Value};
#[path = "marking/print_surface.rs"]
mod print_surface;
pub(crate) use print_surface::PrintSurface;

type Point = [f64; 2];
type Ring = Vec<Point>;
type Regions = Vec<Vec<Ring>>;
type Result<T> = std::result::Result<T, String>;
const TEXEL: f64 = 1. / 4096.;
const EPS: f64 = 1e-9;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Layout {
    region: [f64; 4],
    // Physical dimensions of this UV rectangle, if backed by a uniform surface.
    mm: Option<Point>,
    surface: Option<PrintSurface>,
    mark: Mark,
}
#[derive(Deserialize, Clone, Copy, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Kind {
    Plate,
    Frame,
    Bands,
    Ellipse,
    Ring,
    Arrow,
    Chevron,
    Ticks,
}

#[derive(Deserialize, Clone, Copy, PartialEq, Default)]
enum Unit {
    #[default]
    #[serde(rename = "%")]
    Percent,
    #[serde(rename = "px")]
    Pixel,
    #[serde(rename = "mm")]
    Mm,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Mark {
    kind: Kind,
    #[serde(default)]
    unit: Unit,
    size: Point,
    align: Option<String>,
    #[serde(default)]
    offset: Point,
    #[serde(default)]
    margin: f64,
    #[serde(default)]
    rotate: f64,
    #[serde(default)]
    flip_x: bool,
    #[serde(default)]
    flip_y: bool,
    #[serde(default)]
    cut: f64,
    corners: Option<[bool; 4]>,
    #[serde(default)]
    round: bool,
    line: Option<f64>,
    count: Option<u8>,
    gap: Option<f64>,
    slant: Option<f64>,
    ratio: Option<f64>,
    major_every: Option<u8>,
}

fn anchor(name: &str) -> Result<Point> {
    Ok(match name {
        "top-left" => [0., 0.],
        "top" => [0.5, 0.],
        "top-right" => [1., 0.],
        "left" => [0., 0.5],
        "center" => [0.5, 0.5],
        "right" => [1., 0.5],
        "bottom-left" => [0., 1.],
        "bottom" => [0.5, 1.],
        "bottom-right" => [1., 1.],
        _ => return Err("align 需为 center、left、top-right 等九宫格位置".into()),
    })
}

// Corner order follows reading around the perimeter, starting at top left.
// For a bevel, an inward parallel offset shortens its legs by (2 - √2)*line.
fn plate([w, h]: Point, cut: f64, corners: [bool; 4], round: bool, inset: f64) -> Ring {
    let mut ring = Vec::new();
    let radius = (cut
        - inset
            * if round {
                1.
            } else {
                2. - std::f64::consts::SQRT_2
            })
    .max(0.);
    for (i, [x, y]) in [
        [inset, inset],
        [w - inset, inset],
        [w - inset, h - inset],
        [inset, h - inset],
    ]
    .into_iter()
    .enumerate()
    {
        if !corners[i] || radius == 0. {
            ring.push([x, y]);
            continue;
        }
        let dx = if i == 0 || i == 3 { radius } else { -radius };
        let dy = if i < 2 { radius } else { -radius };
        let steps = if round { 10 } else { 1 };
        for j in 0..=steps {
            let phi = std::f64::consts::FRAC_PI_2 * (i as f64 + j as f64 / steps as f64);
            ring.push([x + dx - radius * phi.cos(), y + dy - radius * phi.sin()]);
        }
    }
    ring
}
fn oval([w, h]: Point, inset: f64) -> Ring {
    (0..96)
        .map(|i| {
            let (s, c) = (std::f64::consts::TAU * i as f64 / 96.).sin_cos();
            [w / 2. + (w / 2. - inset) * c, h / 2. + (h / 2. - inset) * s]
        })
        .collect()
}

impl Mark {
    fn regions(&self, size @ [w, h]: Point, scale: f64) -> Result<Regions> {
        use Kind::*;
        let half = w.min(h) * 0.5;
        if (self.cut != 0. || self.round || self.corners.is_some())
            && !matches!(self.kind, Plate | Frame)
        {
            return Err("切角和圆角只适用于色块或边框".into());
        }
        if self.line.is_some() && !matches!(self.kind, Frame | Ring)
            || (self.count.is_some() || self.gap.is_some())
                && !matches!(self.kind, Bands | Ticks | Chevron)
            || (self.ratio.is_some() || self.slant.is_some()) && self.kind != Bands
            || self.major_every.is_some() && self.kind != Ticks
        {
            return Err("标识参数与图形类型不匹配".into());
        }
        match self.kind {
            Plate | Frame | Ellipse | Ring => {
                let cut = self.cut * scale;
                if cut < 0. || cut > half + EPS {
                    return Err("切角不能超过图形短边的一半".into());
                }
                let outline = |inset| {
                    if matches!(self.kind, Ellipse | Ring) {
                        oval(size, inset)
                    } else {
                        plate(
                            size,
                            cut,
                            self.corners.unwrap_or([true; 4]),
                            self.round,
                            inset,
                        )
                    }
                };
                let mut rings = vec![outline(0.)];
                if matches!(self.kind, Frame | Ring) {
                    let line = self.line.map_or(half * 0.12, |v| v * scale);
                    if !(line > 0. && line < half)
                        || !self.round
                            && cut - (2. - std::f64::consts::SQRT_2) * line > half - line + EPS
                    {
                        return Err("边框过厚或切角过大，无法保留内孔".into());
                    }
                    let mut hole = outline(line);
                    hole.reverse();
                    rings.push(hole);
                }
                Ok(vec![rings])
            }
            Arrow => Ok(vec![vec![vec![
                [0., h * 0.3],
                [w * 0.56, h * 0.3],
                [w * 0.56, 0.],
                [w, h / 2.],
                [w * 0.56, h],
                [w * 0.56, h * 0.7],
                [0., h * 0.7],
            ]]]),
            Bands | Ticks | Chevron => {
                let count = self
                    .count
                    .unwrap_or(if self.kind == Ticks { 11 } else { 2 });
                if !(1..=64).contains(&count) {
                    return Err("重复数量需在 1–64 之间".into());
                }
                let n = f64::from(count);
                let ratio = self.ratio.unwrap_or(1.);
                let angle = self.slant.unwrap_or(0.);
                let major = self.major_every.unwrap_or(5);
                if !(0.1..=10.).contains(&ratio) || !(-75.0..=75.).contains(&angle) || major < 2 {
                    return Err(
                        "首条宽度倍数需在 0.1–10 之间，倾角在 ±75° 以内，主刻度间隔至少为 2".into(),
                    );
                }
                let lean = if self.kind == Chevron {
                    (w * 0.28).min(h * 0.38)
                } else {
                    h * angle.to_radians().tan()
                };
                let gap = self
                    .gap
                    .map_or(w / n * if self.kind == Ticks { 0.72 } else { 0.24 }, |v| {
                        v * scale
                    });
                let width = (w - lean.abs() - gap * (n - 1.)) / (n - 1. + ratio);
                if width <= EPS || gap < 0. || (count > 1 && gap == 0.) {
                    return Err("宽度不足以放下这些图形，请调小间距、倾角或数量".into());
                }
                let mut regions = Vec::with_capacity(count as usize);
                let mut x = 0.;
                for i in 0..count {
                    let end = x + width * if i == 0 { ratio } else { 1. };
                    let ring = match self.kind {
                        Chevron => vec![
                            [x, 0.],
                            [end, 0.],
                            [end + lean, h / 2.],
                            [end, h],
                            [x, h],
                            [x + lean, h / 2.],
                        ],
                        Ticks => {
                            let y = if i % major == 0 { 0. } else { h * 0.48 };
                            vec![[x, y], [end, y], [end, h], [x, h]]
                        }
                        _ => {
                            let a = lean.max(0.);
                            let b = (-lean).max(0.);
                            vec![[x + a, 0.], [end + a, 0.], [end + b, h], [x + b, h]]
                        }
                    };
                    regions.push(vec![ring]);
                    x = end + gap;
                }
                Ok(regions)
            }
        }
    }
}

fn bounds(regions: &Regions) -> [f64; 4] {
    regions.iter().flatten().flatten().fold(
        [
            f64::INFINITY,
            f64::INFINITY,
            f64::NEG_INFINITY,
            f64::NEG_INFINITY,
        ],
        |[l, t, r, b], &[x, y]| [x.min(l), t.min(y), r.max(x), b.max(y)],
    )
}
fn area(points: &Ring) -> f64 {
    points
        .iter()
        .zip(points.iter().cycle().skip(1))
        .map(|([x, y], [u, v])| x * v - y * u)
        .sum::<f64>()
        .abs()
        / 2.
}
fn rounded(v: f64) -> f64 {
    (v * 1000.).round() / 1000.
}

// Preserve physical layout between % and mm. Entering/leaving atlas-pixel
// mode instead preserves relative panel placement: pixels are never warped.
pub fn convert_units(request: &Value, to: &Value) -> Result<Value> {
    let Layout {
        region: [l, t, r, b],
        mm,
        mark,
        ..
    } = serde_json::from_value(request.clone()).map_err(|e| format!("标识参数无效：{e}"))?;
    let target: Unit = serde_json::from_value(to.clone()).map_err(|_| "标识单位无效")?;
    let span = |unit: Unit| -> Result<Point> {
        let pair = match unit {
            Unit::Percent => [100.; 2],
            Unit::Mm => mm.ok_or("当前区域没有可用的毫米标尺")?,
            Unit::Pixel => [(r - l) / TEXEL, (b - t) / TEXEL],
        };
        if pair.iter().any(|&v| !v.is_finite() || v <= 0.) {
            return Err("可用区域尺寸无效".into());
        }
        Ok(pair)
    };
    let from = span(mark.unit)?;
    let dest = span(target)?;
    let scalar = dest[0].min(dest[1]) / from[0].min(from[1]);
    let mut out = request["mark"].clone();
    for key in ["size", "offset"] {
        if let Some(pair) = out.get_mut(key).and_then(Value::as_array_mut) {
            for (i, entry) in pair.iter_mut().enumerate() {
                *entry = json!(entry.as_f64().ok_or("标识尺寸无效")? * dest[i] / from[i]);
            }
        }
    }
    for key in ["line", "cut", "margin", "gap"] {
        if let Some(n) = out[key].as_f64() {
            out[key] = json!(n * scalar);
        }
    }
    out["unit"] = to.clone();
    Ok(out)
}

/// Place the *rotated* bounds at the chosen anchor. Never silently crop or
/// shrink a specified size. Reflect the entire placement for the opposite side.
pub fn layout(request: &Value) -> Result<Value> {
    let Layout {
        region: [l, t, r, b],
        mm,
        surface,
        mark: m,
    } = serde_json::from_value(request.clone()).map_err(|e| format!("标识参数无效：{e}"))?;
    if ![l, t, r, b].iter().all(|v| (0.0..=1.).contains(v)) || r - l < TEXEL || b - t < TEXEL {
        return Err("请在贴图内指定至少 1 像素的标识区域".into());
    }
    if mm.is_some_and(|s| s.iter().any(|&v| !(1e-6..=1e9).contains(&v))) {
        return Err("模型尺寸无效".into());
    }
    let px = [(r - l) / TEXEL, (b - t) / TEXEL];
    if let Some(ref warp) = surface {
        if mm.is_none() {
            return Err("缺少印刷面尺寸".into());
        }
        warp.check([l, t, r, b])?;
    }
    let use_mm = mm.is_some() && m.unit != Unit::Pixel;
    let panel = match m.unit {
        Unit::Pixel => px,
        Unit::Mm => mm.ok_or("这块区域无法可靠换算毫米，请缩小至平整表面或改用像素")?,
        Unit::Percent => mm.unwrap_or(px),
    };
    let factor = if m.unit == Unit::Percent {
        panel.map(|v| v / 100.)
    } else {
        [1.; 2]
    };
    let scale = factor[0].min(factor[1]);
    let size = [m.size[0] * factor[0], m.size[1] * factor[1]];
    let margin = m.margin * scale;
    if m.margin < 0.
        || !(-360.0..=360.).contains(&m.rotate)
        || !(0..2).all(|i| {
            size[i] > 0. && size[i] <= panel[i].max(panel[1 - i]) * 2. && m.offset[i].abs() <= 1e10
        })
    {
        return Err("请检查宽高、边距和旋转角度".into());
    }
    let mut regions = m.regions(size, scale)?;
    let (s, c) = m.rotate.to_radians().sin_cos();
    for p in regions.iter_mut().flatten().flatten() {
        let [x, y] = *p;
        *p = [x * c - y * s, x * s + y * c];
    }
    let [x, y, u, v] = bounds(&regions);
    let align = anchor(m.align.as_deref().unwrap_or("center"))?;
    let at = |i: usize, length: f64| -> Result<f64> {
        let delta = panel[i] - length;
        let offset = margin + align[i] * (delta - 2. * margin) + m.offset[i] * factor[i];
        if offset < margin - EPS || offset > delta - margin + EPS {
            return Err(format!(
                "{}超出可用区域，请检查尺寸、边距或偏移",
                ["水平范围", "垂直范围"][i]
            ));
        }
        Ok(offset)
    };
    let left = at(0, u - x)?;
    let top = at(1, v - y)?;
    for p in regions.iter_mut().flatten().flatten() {
        let a = (left + p[0] - x) / panel[0];
        let b0 = (top + p[1] - y) / panel[1];
        *p = [
            (if m.flip_x { 1. - a } else { a }).clamp(0., 1.),
            (if m.flip_y { 1. - b0 } else { b0 }).clamp(0., 1.),
        ];
    }
    let [a, d, e, f] = bounds(&regions);
    // Measure the design before warping. Atlas pixel area and physical ink
    // coverage can differ substantially on a tapered surface.
    let fill: f64 = regions
        .iter()
        .map(|rings| area(&rings[0]) - rings.iter().skip(1).map(area).sum::<f64>())
        .sum();
    if !fill.is_finite() || fill <= 0. {
        return Err("标识面积过小".into());
    }
    let edges = [
        a * panel[0],
        d * panel[1],
        (1. - e) * panel[0],
        (1. - f) * panel[1],
    ];
    let project = |points: &[Point]| -> Ring {
        if let Some(warp) = surface.as_ref().filter(|_| use_mm) {
            return warp.project(points);
        }
        points
            .iter()
            .map(|&[a, b0]| [l + (r - l) * a, t + (b - t) * b0])
            .collect()
    };
    let paper = project(&print_surface::BOX);
    let design = json!(regions);
    for ring in regions.iter_mut().flatten() {
        *ring = project(ring);
    }
    let rect @ [a, d, e, f] = bounds(&regions);
    if e - a < TEXEL || f - d < TEXEL {
        return Err("标识小于 1 个 4K 贴图像素，请放大".into());
    }
    let mut stroke = json!({"uv":true,"rect":rect,"value":1,"opacity":1,"marking":request});
    if regions.len() == 1 && regions[0].len() == 1 {
        stroke["polygon"] = json!(regions[0][0]);
    } else {
        stroke["regions"] = json!(regions);
    }
    Ok(
        json!({"stroke":stroke,"paper":paper,"design":design,"unit":if use_mm{"mm"}else{"px"},"panel":panel.map(rounded),"size":[rounded(u-x),rounded(v-y)],"edges":edges.map(rounded),"coverage":rounded(fill*100.)}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn near(x: f64, y: f64) {
        assert!((x - y).abs() < 1e-8, "{x} != {y}");
    }

    #[test]
    fn mirror_and_rotate_in_surface_units() {
        let mut input = json!({"region":[0.1,0.2,0.7,0.5],"mm":[200,80],
            "mark":{"kind":"plate","unit":"mm","size":[32,18],"margin":6,"align":"left","rotate":90}});
        let result = layout(&input).unwrap();
        assert_eq!(result["edges"], json!([6., 24., 176., 24.]));
        near(result["stroke"]["rect"][0].as_f64().unwrap(), 0.118);
        input["mark"]["flipX"] = json!(true);
        let result = layout(&input).unwrap();
        assert_eq!(result["edges"], json!([176., 24., 6., 24.]));
        assert_eq!(result["coverage"], json!(3.6));
        input["mm"] = Value::Null;
        assert!(layout(&input).is_err());
    }

    #[test]
    fn frame_keeps_inner_hole_and_bevel_thickness() {
        let input = json!({"region":[0.,0.,1.,1.],"mark":{"kind":"frame","size":[80,60],"line":5,"cut":10}});
        let result = layout(&input).unwrap();
        let regions = &result["stroke"]["regions"];
        assert_eq!(regions[0].as_array().unwrap().len(), 2);
        near(regions[0][1][0][0].as_f64().unwrap(), 0.15);
        near(
            regions[0][1][0][1].as_f64().unwrap(),
            0.75 - 0.05 * std::f64::consts::SQRT_2,
        );
        // Outer area 80×60 − 2×10², inner area 70×50 − 2×(5√2)².
        assert_eq!(result["coverage"], json!(12.));
    }
    #[test]
    fn slanted_bands_report_true_coverage_and_reject_overlap() {
        let mut input = json!({"region":[0.,0.,1.,1.],"mm":[100,50],
            "mark":{"kind":"bands","size":[50,40],"count":2,"gap":10,"ratio":2,"slant":45}});
        let result = layout(&input).unwrap();
        assert_eq!(result["coverage"], json!(10.));
        assert_eq!(result["stroke"]["regions"].as_array().unwrap().len(), 2);
        input["mark"]["gap"] = json!(65);
        assert!(layout(&input).is_err());
        input["mark"]["gap"] = json!(0);
        assert!(layout(&input).is_err());
    }
}
