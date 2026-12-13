//! Convert top-left UV shapes to editable material fills with native selection masks.
use super::{registered_scene::PaintSession, Error};
use clap::Args;
use serde::Deserialize;
use serde_json::{json, Value};
use std::{fs, path::PathBuf};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
type Point = [f64; 2];
type Bounds = [f64; 4];

#[derive(Args)]
#[command(
    after_help = r##"左上原点，向右、向下，所有坐标均为 0..1。rect = [左,上,右,下]。
arachne draw --project ID --slot Shell --shape '{"name":"底漆","rect":[0.1,0.2,0.7,0.6],"color":"#223344","roughness":0.8}'
arachne draw --project ID --slot Shell --from shapes.json
shapes.json 数组示例（按顺序叠放，每项一个可单独改色的填充层，一次撤销）：
[
 {"name":"条带","stripe":[[0.2,0.3],[0.6,0.3]],"width":0.04,"color":"#ff9900"},
 {"name":"角标","polygon":[[0.2,0.4],[0.4,0.4],[0.2,0.5]],"color":"#eeeeee"},
 {"name":"折线","path":[[0.2,0.6],[0.3,0.5],[0.4,0.6]],"width":0.01,"color":"#ffffff"}
]
可选 region:[左,上,右,下] 将该项坐标映射到局部区域，width 是区域短边的比例。path 含 2–23 点，polygon 含 3–256 点。
可指定 color (#RRGGBB)、roughness、metallic (0..1)，省略的通道保持不变。
改色用 material set --layer-id ID（工作副本先 project checkpoint）。"##
)]
pub struct Draw {
    /// 材质槽名
    #[arg(long)]
    slot: String,
    /// 单个 JSON 图形
    #[arg(long, required_unless_present = "from", conflicts_with = "from")]
    shape: Option<String>,
    /// 指定交付贴图边长，将每项 region 向内对齐到完整像素，避免缩图串色（例如 2048）
    #[arg(long, value_parser=clap::value_parser!(u32).range(1..=4096))]
    region_grid: Option<u32>,
    /// JSON 图形数组，单槽总计最多 64 层（包括已有图层）
    #[arg(long)]
    from: Option<PathBuf>,
    #[arg(long)]
    if_revision: Option<u64>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Shape {
    name: String,
    color: Option<String>,
    roughness: Option<f64>,
    metallic: Option<f64>,
    region: Option<Bounds>,
    rect: Option<Bounds>,
    stripe: Option<[Point; 2]>,
    polygon: Option<Vec<Point>>,
    path: Option<Vec<Point>>,
    width: Option<f64>,
}

pub fn valid_bounds([x, y, r, b]: Bounds) -> bool {
    [x, y, r, b].iter().all(|n| (0.0..=1.0).contains(n))
        && r - x >= 1. / 4096.
        && b - y >= 1. / 4096.
}

fn bounds(points: &[Point]) -> Bounds {
    points
        .iter()
        .fold([1., 1., 0., 0.], |[l, t, r, b], &[x, y]| {
            [l.min(x), t.min(y), r.max(x), b.max(y)]
        })
}

// Each segment becomes a square-ended band. Consecutive segments share a
// bevel at each bend. Store the union as one multi-region UV selection.
fn bands(points: &[Point], width: f64) -> Result<Vec<Vec<Point>>> {
    if !(2..=23).contains(&points.len()) || !(0.0..=1.0).contains(&width) || width == 0. {
        return Err("path 需 2–23 个点，width 应在 (0,1]".into());
    }
    let mut rings = Vec::new();
    let mut last: Option<(f64, f64)> = None;
    for pair in points.windows(2) {
        let [x, y] = pair[0];
        let [u, v] = pair[1];
        let len = (u - x).hypot(v - y);
        if len == 0. {
            return Err("stripe/path 相邻点不能重合".into());
        }
        let a = (y - v) * width / (2. * len);
        let b = (u - x) * width / (2. * len);
        if let Some((c, d)) = last {
            if (a * d - b * c).abs() > 1e-15 {
                for sign in [-1., 1.] {
                    rings.push(vec![
                        [x, y],
                        [x + c * sign, y + d * sign],
                        [x + a * sign, y + b * sign],
                    ]);
                }
            }
        }
        rings.push(vec![
            [x + a, y + b],
            [u + a, v + b],
            [u - a, v - b],
            [x - a, y - b],
        ]);
        last = Some((a, b));
    }
    Ok(rings)
}

impl Shape {
    fn operation(self, slot: &str, grid: Option<u32>) -> Result<(Value, Bounds)> {
        let name = self.name.trim();
        if name.is_empty() || name.encode_utf16().count() > 100 {
            return Err("name 需 1–100 个字符".into());
        }
        if self.color.is_none() && self.roughness.is_none() && self.metallic.is_none() {
            return Err("至少提供 color、roughness 或 metallic".into());
        }
        if self
            .color
            .as_ref()
            .is_some_and(|s| !super::media_cli::rgb(s))
        {
            return Err("color 应为 #RRGGBB".into());
        }
        for (key, value) in [("roughness", self.roughness), ("metallic", self.metallic)] {
            if value.is_some_and(|n| !(0.0..=1.0).contains(&n)) {
                return Err(format!("{key} 应在 0..1").into());
            }
        }
        let region = self.region.unwrap_or([0., 0., 1., 1.]);
        if !valid_bounds(region) {
            return Err("region 需 [左,上,右,下]，范围 0..1".into());
        }
        let [l, t, r, b] = if let Some(grid) = grid {
            if self.region.is_none() {
                return Err("--region-grid 需要每项都有 region".into());
            }
            let [l, t, r, b] = region;
            let side = f64::from(grid);
            let lo = |n: f64| (n * side).ceil() / side;
            let hi = |n: f64| (n * side).floor() / side;
            let snapped = [lo(l), lo(t), hi(r), hi(b)];
            if !valid_bounds(snapped) {
                return Err("region 在指定分辨率下没有完整像素".into());
            }
            snapped
        } else {
            region
        };
        let map = |[x, y]: Point| [l + x * (r - l), t + y * (b - t)];
        if self.width.is_some_and(|w| !(0.0..=1.0).contains(&w)) {
            return Err("width 应在 (0,1]".into());
        }
        let width = self.width.unwrap_or(0.) * (r - l).min(b - t);
        let mut rings = Vec::new();
        let rect = match (self.rect, self.polygon, self.stripe, self.path, self.width) {
            (Some(rect), None, None, None, None) => {
                let [x, y, u, v] = rect;
                let [x, y] = map([x, y]);
                let [u, v] = map([u, v]);
                [x, y, u, v]
            }
            (None, poly, stripe, path, w) => {
                match (poly, stripe, path, w) {
                    (Some(points), None, None, None) if (3..=256).contains(&points.len()) => {
                        let points: Vec<_> = points.into_iter().map(map).collect();
                        let area: f64 = points
                            .iter()
                            .zip(points.iter().cycle().skip(1))
                            .map(|(a, b)| a[0] * b[1] - a[1] * b[0])
                            .sum();
                        if area.abs() < 1e-15 {
                            return Err("polygon 面积为零".into());
                        }
                        rings.push(points);
                    }
                    (None, Some(pair), None, Some(_)) => rings = bands(&pair.map(map), width)?,
                    (None, None, Some(points), Some(_)) => {
                        rings = bands(&points.into_iter().map(map).collect::<Vec<_>>(), width)?
                    }
                    _ => return Err("polygon 为 3–256 点，stripe 和 path 还需 width".into()),
                }
                bounds(&rings.iter().flatten().copied().collect::<Vec<_>>())
            }
            _ => return Err("rect、stripe、polygon、path 只能选一项，rect 不含 width".into()),
        };
        let [x, y, u, v] = rect;
        if !valid_bounds(rect) || x < l - 1e-12 || y < t - 1e-12 || u > r + 1e-12 || v > b + 1e-12 {
            return Err("图形超出 region 或宽高不足 1/4096，请检查坐标与 width".into());
        }
        // UV mask commands use the same top-left convention as glTF textures.
        let mut stroke = json!({"uv":true,"rect":rect,"value":1,"opacity":1});

        if rings.len() == 1 {
            stroke["polygon"] = json!(rings[0]);
        } else if !rings.is_empty() {
            stroke["regions"] = json!(rings.into_iter().map(|ring| [ring]).collect::<Vec<_>>());
        }
        let patch = json!({"name":name,"maskEnabled":true,"maskBase":0,
            "channels":{"color":self.color.is_some(),"roughness":self.roughness.is_some(),"metallic":self.metallic.is_some()},
            "values":{"color":self.color.as_deref().unwrap_or("#ffffff"),"roughness":self.roughness.unwrap_or(0.5),"metallic":self.metallic.unwrap_or(0.)}});
        Ok((
            json!({"op":"textureSet","name":slot,"edit":{"op":"addMasked","kind":"fill","patch":patch,"stroke":stroke}}),
            rect,
        ))
    }
}

pub fn run(project: Option<&str>, data: Option<PathBuf>, args: Draw) -> Result<Value> {
    let entries: Vec<Value> = if let Some(path) = args.from {
        serde_json::from_slice(&fs::read(path)?)
            .map_err(|e| Error::new("usage", format!("--from 需要 JSON 数组：{e}")))?
    } else {
        vec![serde_json::from_str(args.shape.as_deref().unwrap_or(""))
            .map_err(|e| Error::new("usage", format!("--shape 需要 JSON 对象：{e}")))?]
    };
    if !(1..=arachne_paint::LAYER_LIMIT).contains(&entries.len()) || args.slot.trim().is_empty() {
        return Err(Error::new("usage", "请提供材质槽和 1–64 个图形").into());
    }
    let mut operations = vec![];
    let mut boxes = vec![];
    for (i, item) in entries.into_iter().enumerate() {
        let parse = || -> Result<_> {
            serde_json::from_value::<Shape>(item)?.operation(&args.slot, args.region_grid)
        };
        let (op, rect) = parse()
            .map_err(|e| Error::new("usage", format!("图形 #{}: {e}（见 draw --help）", i + 1)))?;
        operations.push(op);
        boxes.push(rect);
    }
    let session = PaintSession::open(project, data, args.if_revision)?;
    let count = session.layer_count(&args.slot)?;
    let available = arachne_paint::LAYER_LIMIT.saturating_sub(count);
    if operations.len() > available {
        return Err(Error::new(
            "usage",
            format!(
                "槽 {} 已有 {count} 层，还可添加 {available} 层，本批需要 {} 层",
                args.slot,
                operations.len()
            ),
        )
        .into());
    }
    let result = session.submit(
        "commands",
        serde_json::Map::from_iter([("operations".into(), Value::Array(operations))]),
    )?;
    let layers = result["createdLayers"]
        .as_array()
        .filter(|l| l.len() == boxes.len())
        .ok_or("缺少新建图层回执")?;
    let rows: Vec<_> = layers
        .iter()
        .zip(boxes)
        .map(|(layer, rect)| json!({"id":layer["id"],"name":layer["name"],"bounds":rect}))
        .collect();
    Ok(json!({"project":session.id,"revision":result["revision"],"slot":args.slot,"drawn":rows}))
}
