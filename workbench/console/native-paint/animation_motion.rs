//! Deterministic clip layers, scalar drivers and skeleton evaluation.
use super::{name, valid, Clip, Track};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap, HashSet};

type V = [f64; 3];
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Bone {
    id: String,
    name: String,
    object: String,
    head: V,
    tail: V,
    #[serde(default)]
    parent: String,
    #[serde(default)]
    chain: usize,
    weight: f64,
    #[serde(default)]
    weights: BTreeMap<usize, f64>,
}
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Shape {
    id: String,
    name: String,
    object: String,
    #[serde(default)]
    deltas: BTreeMap<usize, V>,
}
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Strip {
    name: String,
    start: u32,
    length: u32,
    repeat: u32,
    influence: f64,
    add: bool,
    muted: bool,
    pub(super) action: Track,
}
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Sound {
    pub(super) id: String,
    name: String,
    start: i32,
    volume: f64,
    muted: bool,
    peaks: Vec<f64>,
    duration: f64,
}
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Driver {
    kind: String,
    target: String,
    index: usize,
    source: String,
    #[serde(rename = "sourceKind")]
    source_kind: String,
    #[serde(rename = "sourceIndex")]
    source_index: usize,
    expression: String,
    muted: bool,
    #[serde(skip)]
    program: Vec<Op>,
}
fn dimensions(kind: &str) -> usize {
    match kind {
        "object" => 9,
        "camera" => 12,
        "bone" => 6,
        "light" => 4,
        "material" => 2,
        "shape" | "opacity" => 1,
        "ik" => 3,
        _ => 0,
    }
}
fn bounded(v: &V) -> bool {
    v.iter().all(|x| x.is_finite() && x.abs() <= 1e6)
}
impl Clip {
    pub(super) fn validate_motion(&mut self) -> Result<(), String> {
        if self.bones.len() > 256
            || self.shapes.len() > 256
            || self.strips.len() > 256
            || self.drivers.len() > 512
            || self
                .strips
                .iter()
                .map(|s| s.action.keys.len())
                .sum::<usize>()
                > 16384
            || self.bones.iter().map(|b| b.weights.len()).sum::<usize>()
                + self.shapes.iter().map(|s| s.deltas.len()).sum::<usize>()
                > 500000
        {
            return Err("动画扩展数据过大".into());
        }
        let mut ids = HashSet::new();
        for b in &self.bones {
            if !name(&b.id)
                || !name(&b.name)
                || !name(&b.object)
                || !bounded(&b.head)
                || !bounded(&b.tail)
                || len(sub(b.tail, b.head)) < 1e-8
                || b.chain > 16
                || !(0.0..=1.).contains(&b.weight)
                || b.weights
                    .iter()
                    .any(|(i, w)| *i >= 10000000 || !(0.0..=1.).contains(w))
                || (!b.parent.is_empty() && !ids.contains(&b.parent))
                || !ids.insert(&b.id)
            {
                return Err("骨骼的名称、父级、长度或权重无效".into());
            }
        }
        for s in &self.shapes {
            if !name(&s.id)
                || !name(&s.name)
                || !name(&s.object)
                || !ids.insert(&s.id)
                || s.deltas.iter().any(|(i, v)| *i >= 10000000 || !bounded(v))
            {
                return Err("形态键数据无效".into());
            }
        }
        for s in &self.strips {
            if !name(&s.name)
                || s.length == 0
                || s.length > 100001
                || s.start > 100000
                || !(1..=1000).contains(&s.repeat)
                || !(0.0..=1.).contains(&s.influence)
                || s.action.parent.is_some()
            {
                return Err("动作片段范围或权重无效".into());
            }
        }
        for t in self
            .tracks
            .iter()
            .chain(self.strips.iter().map(|s| &s.action))
        {
            if (matches!(t.kind.as_str(), "bone" | "ik")
                && !self.bones.iter().any(|b| b.id == t.target))
                || (t.kind == "shape" && !self.shapes.iter().any(|s| s.id == t.target))
            {
                return Err("找不到骨骼或形态键".into());
            }
        }
        for d in &mut self.drivers {
            if d.index >= dimensions(&d.kind)
                || d.source_index >= dimensions(&d.source_kind)
                || !name(&d.source)
                || !name(&d.target)
            {
                return Err("驱动器目标无效".into());
            }
            d.program = Parser::compile(&d.expression)
                .ok_or("表达式无效，可使用 x、frame、time、pi、sin、cos、abs 和四则运算")?;
        }
        if let Some(a) = &self.audio {
            if a.id.len() != 64
                || !a.id.bytes().all(|c| c.is_ascii_hexdigit())
                || !name(&a.name)
                || a.start.unsigned_abs() > 100000
                || !(0.0..=1.).contains(&a.volume)
                || !(0.0..=86400.).contains(&a.duration)
                || a.peaks.len() > 8192
                || a.peaks.iter().any(|x| !(0.0..=1.).contains(x))
            {
                return Err("音频信息无效".into());
            }
        }
        Ok(())
    }
    pub(super) fn compose(&self, frame: f64, pose: &mut Vec<Value>) {
        if self.strips.is_empty() && self.drivers.is_empty() && self.bones.is_empty() {
            return;
        }
        for s in &self.strips {
            let t = &s.action;
            let offset = frame - s.start as f64;
            if s.muted || s.influence == 0. || offset < 0. || offset >= (s.length * s.repeat) as f64
            {
                continue;
            }
            let Some(p) = pose
                .iter_mut()
                .find(|p| p["kind"] == t.kind && p["target"] == t.target)
            else {
                continue;
            };
            let a = &t.keys[0];
            let b = t.keys.last().unwrap();
            let u =
                ((offset % s.length as f64) / (s.length.saturating_sub(1).max(1) as f64)).min(1.);
            let mut v = t.at(a.frame as f64 + u * (b.frame - a.frame) as f64);
            let origin = s.add.then(|| t.at(a.frame as f64));
            for (i, x) in v.iter_mut().enumerate() {
                let base = p["values"][i].as_f64().unwrap();
                *x = if let Some(ref origin) = origin {
                    base + (*x - origin[i]) * s.influence
                } else {
                    base + (*x - base) * s.influence
                };
            }
            if valid(&t.kind, &v) {
                p["values"] = json!(v);
            }
        }
        // All expressions read the same post-strip snapshot. No dependency loops.
        let driven: Vec<_> = self
            .drivers
            .iter()
            .filter(|d| !d.muted)
            .filter_map(|d| {
                let src = pose
                    .iter()
                    .find(|p| p["kind"] == d.source_kind && p["target"] == d.source)?;
                let v = d.eval(
                    src["values"][d.source_index].as_f64()?,
                    frame,
                    frame / self.fps as f64,
                )?;
                Some((d, v))
            })
            .collect();
        for (d, v) in driven {
            if let Some(dst) = pose
                .iter_mut()
                .find(|p| p["kind"] == d.kind && p["target"] == d.target)
            {
                let mut values: Vec<_> = dst["values"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|n| n.as_f64().unwrap())
                    .collect();
                values[d.index] = v;
                if valid(&d.kind, &values) {
                    dst["values"] = json!(values);
                }
            }
        }
        if !self.bones.is_empty() {
            self.solve(pose)
        }
    }
}

// Small arithmetic grammar. Parsed once per clip batch, never evaluated as script.
enum Op {
    Number(f64),
    X,
    Frame,
    Time,
    Sin,
    Cos,
    Abs,
    Add,
    Sub,
    Mul,
    Div,
    Neg,
}
struct Parser<'a> {
    bytes: &'a [u8],
    ops: Vec<Op>,
}
impl<'a> Parser<'a> {
    fn compile(s: &'a str) -> Option<Vec<Op>> {
        if s.len() > 160 || !s.is_ascii() {
            return None;
        }
        let mut p = Self {
            bytes: s.as_bytes(),
            ops: vec![],
        };
        p.expr(0, 0)?;
        p.ws();
        p.bytes.is_empty().then_some(p.ops)
    }
    fn ws(&mut self) {
        while self.bytes.first().is_some_and(u8::is_ascii_whitespace) {
            self.bytes = &self.bytes[1..]
        }
    }
    fn take(&mut self, t: &[u8]) -> bool {
        self.ws();
        if let Some(left) = self.bytes.strip_prefix(t) {
            self.bytes = left;
            true
        } else {
            false
        }
    }
    fn expr(&mut self, min: u8, depth: u8) -> Option<()> {
        if depth > 24 {
            return None;
        }
        if self.take(b"-") {
            self.expr(3, depth + 1)?;
            self.ops.push(Op::Neg)
        } else if self.take(b"(") {
            self.expr(0, depth + 1)?;
            self.take(b")").then_some(())?;
        } else if self.take(b"x") {
            self.ops.push(Op::X)
        } else if self.take(b"frame") {
            self.ops.push(Op::Frame)
        } else if self.take(b"time") {
            self.ops.push(Op::Time)
        } else if self.take(b"pi") {
            self.ops.push(Op::Number(std::f64::consts::PI))
        } else if self.bytes.first().is_some_and(|c| c.is_ascii_alphabetic()) {
            let op = if self.take(b"sin") {
                Op::Sin
            } else if self.take(b"cos") {
                Op::Cos
            } else if self.take(b"abs") {
                Op::Abs
            } else {
                return None;
            };
            self.take(b"(").then_some(())?;
            self.expr(0, depth + 1)?;
            self.take(b")").then_some(())?;
            self.ops.push(op);
        } else {
            let n = self
                .bytes
                .iter()
                .take_while(|c| c.is_ascii_digit() || **c == b'.')
                .count();
            let v = std::str::from_utf8(&self.bytes[..n]).ok()?.parse().ok()?;
            self.bytes = &self.bytes[n..];
            self.ops.push(Op::Number(v))
        }
        loop {
            self.ws();
            let (prec, op) = match self.bytes.first() {
                Some(b'+') => (1, Op::Add),
                Some(b'-') => (1, Op::Sub),
                Some(b'*') => (2, Op::Mul),
                Some(b'/') => (2, Op::Div),
                _ => break,
            };
            if prec < min {
                break;
            }
            self.bytes = &self.bytes[1..];
            self.expr(prec + 1, depth + 1)?;
            self.ops.push(op);
        }
        Some(())
    }
}
impl Driver {
    fn eval(&self, x: f64, frame: f64, time: f64) -> Option<f64> {
        let mut stack: Vec<f64> = vec![];
        for op in &self.program {
            let n = match op {
                Op::Number(n) => *n,
                Op::X => x,
                Op::Frame => frame,
                Op::Time => time,
                Op::Sin => stack.pop()?.sin(),
                Op::Cos => stack.pop()?.cos(),
                Op::Abs => stack.pop()?.abs(),
                Op::Neg => -stack.pop()?,
                _ => {
                    let b = stack.pop()?;
                    let a = stack.pop()?;
                    match op {
                        Op::Add => a + b,
                        Op::Sub => a - b,
                        Op::Mul => a * b,
                        _ => a / b,
                    }
                }
            };
            if !n.is_finite() {
                return None;
            }
            stack.push(n);
        }
        stack.pop()
    }
}

// Z-up affine transformations, represented by three rows. The viewer applies
// them to bind positions before its ordinary object transforms.
type Matrix = [[f64; 4]; 3];
const ID: Matrix = [[1., 0., 0., 0.], [0., 1., 0., 0.], [0., 0., 1., 0.]];
fn sub(a: V, b: V) -> V {
    std::array::from_fn(|i| a[i] - b[i])
}
fn dot(a: V, b: V) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn len(v: V) -> f64 {
    dot(v, v).sqrt()
}
fn cross(a: V, b: V) -> V {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
fn point(m: Matrix, p: V) -> V {
    m.map(|r| dot([r[0], r[1], r[2]], p) + r[3])
}
fn mul(a: Matrix, b: Matrix) -> Matrix {
    a.map(|r| {
        std::array::from_fn(|j| {
            r[0] * b[0][j] + r[1] * b[1][j] + r[2] * b[2][j] + if j == 3 { r[3] } else { 0. }
        })
    })
}
fn rotation(axis: V, angle: f64, pivot: V) -> Matrix {
    let norm = len(axis);
    if norm < 1e-12 {
        return ID;
    }
    let [x, y, z] = axis.map(|v| v / norm);
    let (s, c) = angle.sin_cos();
    let d = 1. - c;
    let mut m = [
        [c + x * x * d, x * y * d - z * s, x * z * d + y * s, 0.],
        [x * y * d + z * s, c + y * y * d, y * z * d - x * s, 0.],
        [x * z * d - y * s, y * z * d + x * s, c + z * z * d, 0.],
    ];
    let p = sub(pivot, point(m, pivot));
    for i in 0..3 {
        m[i][3] = p[i]
    }
    m
}
impl Clip {
    fn solve(&self, pose: &mut Vec<Value>) {
        let index: HashMap<_, _> = self
            .bones
            .iter()
            .enumerate()
            .map(|(i, b)| (b.id.as_str(), i))
            .collect();
        let mut fk = vec![None; self.bones.len()];
        let mut ik = vec![None; self.bones.len()];
        for (slot, p) in pose.iter().enumerate() {
            if let Some(&i) = p["target"].as_str().and_then(|name| index.get(name)) {
                match p["kind"].as_str() {
                    Some("bone") => fk[i] = Some(slot),
                    Some("ik") => ik[i] = Some(slot),
                    _ => {}
                }
            }
        }
        let mut matrices = Vec::with_capacity(self.bones.len());
        let mut parents = Vec::with_capacity(self.bones.len());
        for (i, b) in self.bones.iter().enumerate() {
            let parent = index.get(b.parent.as_str()).copied();
            parents.push(parent);
            let mut local = ID;
            if let Some(slot) = fk[i] {
                let p = &pose[slot];
                let v = |i: usize| p["values"][i].as_f64().unwrap();
                for (i, axis) in [[1., 0., 0.], [0., 1., 0.], [0., 0., 1.]]
                    .into_iter()
                    .enumerate()
                {
                    local = mul(rotation(axis, v(3 + i).to_radians(), b.head), local);
                }
                for (i, r) in local.iter_mut().enumerate() {
                    r[3] += v(i)
                }
            }
            matrices.push(mul(parent.map_or(ID, |j| matrices[j]), local));
        }
        let mut moved = vec![false; matrices.len()];
        // Cyclic coordinate descent: update all descendants, including siblings
        // attached to a rotated joint, with the same pivot correction.
        for (i, b) in self.bones.iter().enumerate() {
            if b.chain == 0 {
                continue;
            }
            let Some(slot) = ik[i] else { continue };
            let p = &pose[slot];
            let goal = std::array::from_fn(|j| p["values"][j].as_f64().unwrap());
            for _ in 0..12 {
                if len(sub(point(matrices[i], b.tail), goal)) < 1e-6 {
                    break;
                }
                let mut joint = Some(i);
                for _ in 0..b.chain {
                    let Some(j) = joint else { break };
                    joint = parents[j];
                    let pivot = point(matrices[j], self.bones[j].head);
                    let u = sub(point(matrices[i], b.tail), pivot);
                    let v = sub(goal, pivot);
                    if len(u) * len(v) < 1e-14 {
                        continue;
                    }
                    let mut axis = cross(u, v);
                    let angle = len(axis).atan2(dot(u, v));
                    if angle < 1e-8 {
                        continue;
                    }
                    if len(axis) < 1e-12 {
                        axis = cross(
                            u,
                            if u[0].abs() < len(u) * 0.8 {
                                [1., 0., 0.]
                            } else {
                                [0., 1., 0.]
                            },
                        )
                    }
                    let r = rotation(axis, angle, pivot);
                    for k in j..matrices.len() {
                        moved[k] = k == j || parents[k].is_some_and(|p| p >= j && moved[p]);
                        if moved[k] {
                            matrices[k] = mul(r, matrices[k])
                        }
                    }
                }
            }
        }
        for ((b, m), slot) in self.bones.iter().zip(matrices).zip(fk) {
            if let Some(slot) = slot {
                pose[slot]["matrix"] = json!(m);
            } else {
                pose.push(json!({"kind":"bone","target":b.id,"values":[0,0,0,0,0,0],"matrix":m}));
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fk_propagates_and_ik_reaches_without_stretching() {
        let mut raw = json!({"start":1,"end":6,"fps":24,"bones":[
            {"id":"A","name":"upper","object":"link","head":[0,0,0],"tail":[1,0,0],"weight":1},
            {"id":"B","name":"lower","object":"foot","head":[1,0,0],"tail":[2,0,0],"weight":1,"parent":"A","chain":0}
        ],"tracks":[
            {"kind":"bone","target":"A","keys":[{"frame":1,"values":[0,0,0,0,0,90],"interpolation":"linear"}]},
            {"kind":"ik","target":"B","keys":[{"frame":1,"values":[1,1,0],"interpolation":"linear"}]}
        ]});
        let read = |v: &Value| -> Matrix {
            let pose = Clip::read(v.clone()).unwrap().sample(1.);
            serde_json::from_value(pose[2]["matrix"].clone()).unwrap()
        };
        let fk = read(&raw);
        assert!(len(sub(point(fk, [2., 0., 0.]), [0., 2., 0.])) < 1e-6);
        raw["bones"][1]["chain"] = json!(2);
        let ik = read(&raw);
        let end = point(ik, [2., 0., 0.]);
        assert!(len(sub(end, [1., 1., 0.])) < 1e-5);
        assert!((len(sub(end, point(ik, [1., 0., 0.]))) - 1.).abs() < 1e-6);
        raw["bones"][0]["parent"] = json!("B");
        assert!(Clip::read(raw).is_err());
    }

    #[test]
    fn repeated_strips_feed_drivers_and_forbid_scripts() {
        let mut raw = json!({"start":1,"end":10,"fps":24,"tracks":[
            {"kind":"opacity","target":"paint","keys":[{"frame":1,"values":[0],"interpolation":"linear"}]}],
            "strips":[{"name":"fade","start":2,"length":3,"repeat":2,"influence":0.5,"add":false,"muted":false,
              "action":{"kind":"opacity","target":"paint","keys":[{"frame":1,"values":[0],"interpolation":"linear"},{"frame":2,"values":[1],"interpolation":"linear"}]}}],
            "drivers":[{"kind":"opacity","target":"paint","index":0,"sourceKind":"opacity","source":"paint","sourceIndex":0,"expression":"abs(-x)*2 + sin(0)","muted":false}]
        });
        let clip = Clip::read(raw.clone()).unwrap();
        for (frame, expected) in [(1., 0.), (3., 0.5), (4., 1.), (5., 0.), (7., 1.), (8., 0.)] {
            assert_eq!(clip.sample(frame)[0]["values"][0], expected);
        }
        raw["drivers"][0]["expression"] = json!("eval(x)");
        assert!(Clip::read(raw).is_err());
    }
}
