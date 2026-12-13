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
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pole: Option<V>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    bend: Option<[f64; 2]>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    blend: Option<f64>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    mixes: BTreeMap<u32, f64>,
    #[serde(
        default,
        skip_serializing_if = "super::is_false",
        rename = "weightLocked"
    )]
    weight_locked: bool,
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
pub(super) struct Action {
    name: String,
    pub(super) track: Track,
}
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Strip {
    #[serde(default)]
    lane: u32,
    #[serde(default, rename = "fadeIn")]
    fade_in: u32,
    #[serde(default, rename = "fadeOut")]
    fade_out: u32,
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
pub(super) struct Pose {
    name: String,
    joints: BTreeMap<String, JointPose>,
}
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct JointPose {
    fk: [f64; 6],
    #[serde(default, skip_serializing_if = "Option::is_none")]
    ik: Option<V>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    blend: Option<f64>,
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
            || self.actions.len() > 256
            || self.drivers.len() > 512
            || self
                .strips
                .iter()
                .map(|s| s.action.keys.len())
                .chain(self.actions.iter().map(|a| a.track.keys.len()))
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
                || b.pole.as_ref().is_some_and(|p| !bounded(p))
                || b.bend.is_some_and(|[a, z]| a < 0. || z > 180. || a > z)
                || b.blend.is_some_and(|v| !(0.0..=1.).contains(&v))
                || b.mixes.len() > 4096
                || b.mixes
                    .iter()
                    .any(|(&k, v)| k > 100000 || !(0.0..=1.).contains(v))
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
        if self
            .actions
            .iter()
            .any(|a| !name(&a.name) || a.track.parent.is_some())
        {
            return Err("动作库数据无效".into());
        }
        for s in &self.strips {
            if !name(&s.name)
                || s.lane > 31
                || s.fade_in > 100000
                || s.fade_out > 100000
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
            .chain(self.actions.iter().map(|a| &a.track))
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
        if self.poses.len() > 128
            || self.poses.iter().any(|p| {
                !name(&p.name)
                    || p.joints.is_empty()
                    || p.joints.iter().any(|(id, v)| {
                        !self.bones.iter().any(|b| b.id == *id)
                            || !valid("bone", &v.fk)
                            || v.ik.as_ref().is_some_and(|x| !bounded(x))
                            || v.blend.is_some_and(|w| !(0.0..=1.).contains(&w))
                    })
            })
        {
            return Err("姿态名称、骨骼或变换无效，最多保存 128 个姿态".into());
        }
        if self.sounds.len() > 16 || (self.audio.is_some() && !self.sounds.is_empty()) {
            return Err("音轨数据无效，最多 16 条音轨".into());
        }
        for a in self.audio.iter().chain(&self.sounds) {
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
        let mut ordered: Vec<_> = self.strips.iter().collect();
        ordered.sort_by_key(|s| s.lane);
        for s in ordered {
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
            let fade = |at: f64, n: u32| {
                if n == 0 {
                    1.
                } else {
                    (at / n as f64).clamp(0., 1.)
                }
            };
            let influence = s.influence
                * fade(offset, s.fade_in)
                * fade((s.length * s.repeat - 1) as f64 - offset, s.fade_out);
            let a = &t.keys[0];
            let b = t.keys.last().unwrap();
            let u =
                ((offset % s.length as f64) / (s.length.saturating_sub(1).max(1) as f64)).min(1.);
            let mut v = t.at(a.frame as f64 + u * (b.frame - a.frame) as f64);
            let origin = s.add.then(|| t.at(a.frame as f64));
            for (i, x) in v.iter_mut().enumerate() {
                let base = p["values"][i].as_f64().unwrap();
                *x = if let Some(ref origin) = origin {
                    base + (*x - origin[i]) * influence
                } else {
                    base + (*x - base) * influence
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
            self.solve(pose, frame)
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
fn perpendicular(v: V) -> V {
    cross(
        v,
        if v[0].abs() < 0.8 * len(v) {
            [1., 0., 0.]
        } else {
            [0., 1., 0.]
        },
    )
}
fn swing(u: V, v: V) -> (V, f64) {
    let axis = cross(u, v);
    let angle = len(axis).atan2(dot(u, v));
    (
        if len(axis) < 1e-12 {
            perpendicular(u)
        } else {
            axis
        },
        angle,
    )
}
// Intersect two spheres in the pole plane. Clamp flexion before solving.
fn two_link(
    root: V,
    mid: V,
    end: V,
    goal: V,
    pole: Option<V>,
    bend: Option<[f64; 2]>,
) -> Option<[V; 2]> {
    let (a, b) = (len(sub(mid, root)), len(sub(end, mid)));
    if a.min(b) < 1e-8 {
        return None;
    }
    let dir = sub(goal, root);
    let length = len(dir);
    let n = if length < 1e-9 {
        sub(mid, root).map(|x| x / a)
    } else {
        dir.map(|x| x / length)
    };
    let [lo, hi] = bend.unwrap_or([0., 180.]);
    let reach = |deg: f64| {
        (a * a + b * b + 2. * a * b * deg.to_radians().cos())
            .max(0.)
            .sqrt()
    };
    let d = length.clamp(reach(hi), reach(lo)).max(1e-10);
    let along = (d * d + a * a - b * b) / (2. * d);
    let h = (a * a - along * along).max(0.).sqrt();
    let mut side = cross(n, cross(sub(pole.unwrap_or(mid), root), n));
    if len(side) < 1e-9 {
        side = perpendicular(n);
    }
    let scale = h / len(side);
    Some([
        std::array::from_fn(|k| root[k] + along * n[k] + scale * side[k]),
        std::array::from_fn(|k| root[k] + d * n[k]),
    ])
}
impl Clip {
    fn solve(&self, pose: &mut Vec<Value>, frame: f64) {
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
            let mix = match (
                b.mixes.range(..=frame.floor() as u32).next_back(),
                b.mixes.range(frame.ceil() as u32..).next(),
            ) {
                (Some((&a, &x)), Some((&z, &y))) if z > a => {
                    let u = (frame - a as f64) / (z - a) as f64;
                    x + (y - x) * u * u * (3. - 2. * u)
                }
                (Some((_, &v)), _) | (_, Some((_, &v))) => v,
                _ => b.blend.unwrap_or(1.),
            };
            if mix == 0. {
                continue;
            }
            if b.chain == 2
                && (b.pole.is_some()
                    || b.bend.is_some()
                    || b.blend.is_some()
                    || !b.mixes.is_empty())
            {
                if let Some(j) = parents[i] {
                    let root = point(matrices[j], self.bones[j].head);
                    let mid = point(matrices[i], b.head);
                    let end = point(matrices[i], b.tail);
                    if let Some([knee, foot]) = two_link(root, mid, end, goal, b.pole, b.bend) {
                        // Blend the lower rotation in the parent's original frame, preserving both lengths.
                        let (axis, angle) = swing(sub(mid, root), sub(knee, root));
                        let lower = point(rotation(axis, -angle, [0.; 3]), sub(foot, knee));
                        let (a, r) = swing(sub(end, mid), lower);
                        for (joint, delta) in [
                            (i, rotation(a, r * mix, mid)),
                            (j, rotation(axis, angle * mix, root)),
                        ] {
                            for k in joint..matrices.len() {
                                moved[k] = k == joint
                                    || parents[k].is_some_and(|p| p >= joint && moved[p]);
                                if moved[k] {
                                    matrices[k] = mul(delta, matrices[k]);
                                }
                            }
                        }
                        continue;
                    }
                }
            }
            let start = point(matrices[i], b.tail);
            let goal = std::array::from_fn(|k| start[k] + mix * (goal[k] - start[k]));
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
