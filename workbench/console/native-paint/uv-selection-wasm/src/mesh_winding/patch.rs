//! Cap a single open loop or bridge two equal-length loops. Work only on
//! boundary half-edges and retain the surface's original winding.
use super::{cross, dot, sub, Edges, Point, Request, Result};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap, HashSet};

fn key(a: u32, b: u32) -> [u32; 2] {
    [a.min(b), a.max(b)]
}

fn rings(req: &Request, edges: &Edges) -> Result<Vec<Vec<u32>>> {
    let mut picked = HashSet::new();
    if req.mode == "fillVertices" {
        let selected: HashSet<_> = req.picked.iter().copied().collect();
        for (&[a, b], parts) in edges {
            if parts.len() == 1 && selected.contains(&a) && selected.contains(&b) {
                picked.insert([a, b]);
            }
        }
    } else {
        if req.picked.len() % 2 != 0 {
            return Err("请重新选择边界");
        }
        for &[a, b] in req.picked.as_chunks::<2>().0 {
            let e = key(a, b);
            let uses = edges.get(&e).ok_or("边界已变化，请重新选择")?;
            if uses.len() == 1 {
                picked.insert(e);
            }
        }
    }
    let mut next = BTreeMap::new();
    let mut incoming = HashSet::new();
    for edge in picked {
        let (index, j) = edges[&edge][0];
        let face = &req.faces[index];
        let a = face[j].0;
        let b = face[(j + 1) % face.len()].0;
        if next.insert(b, a).is_some() || !incoming.insert(a) {
            return Err("边界分叉或面朝向不一致，请检查选区和法线");
        }
    }
    if next.is_empty() {
        return Err("没有选中开口，请先选择边界环");
    }
    let mut loops = vec![];
    while let Some((&start, _)) = next.first_key_value() {
        let mut row = vec![];
        let mut id = start;
        loop {
            row.push(id);
            id = next.remove(&id).ok_or("开口边没有闭合，请选择一整圈边界")?;
            if id == start {
                break;
            }
        }
        if row.len() < 3 || row.len() > 4096 {
            return Err("每个边界环需要 3 至 4096 个顶点");
        }
        loops.push(row);
    }
    Ok(loops)
}

fn cap(req: &Request, ring: &[u32], positions: &HashMap<u32, Point>) -> Result<Vec<Vec<u32>>> {
    let ids: HashSet<_> = ring.iter().copied().collect();
    if req
        .faces
        .iter()
        .any(|f| f.iter().all(|c| ids.contains(&c.0)))
    {
        return Err("选区已包含覆盖面，请选择未封闭的开口");
    }
    let start = positions[&ring[0]];
    let mut normal = [0.; 3];
    let mut extent: f64 = 0.;
    for edge in ring.windows(2) {
        let a = sub(positions[&edge[0]], start);
        let b = sub(positions[&edge[1]], start);
        let area = cross(a, b);
        extent = extent.max(dot(b, b));
        for i in 0..3 {
            normal[i] += area[i];
        }
    }
    let length = dot(normal, normal).sqrt();
    if length <= extent * 1e-10 {
        return Err("开口面积过小或边界交叉");
    }
    if ring
        .iter()
        .any(|id| dot(sub(positions[id], start), normal).abs() > length * extent.sqrt() * 1e-4)
    {
        return Err("请先将开口边界调整到同一平面，或分段补面");
    }
    Ok(vec![ring.to_vec()])
}

fn bridge(
    a: &[u32],
    b: &[u32],
    positions: &HashMap<u32, Point>,
    edges: &Edges,
) -> Result<Vec<Vec<u32>>> {
    let n = a.len();
    if b.len() != n {
        return Err("两个边界环的顶点数量需要一致");
    }
    // Since winding is fixed by the two rims, only the starting vertex
    // varies. Minimise the sum of squared bridge lengths with a stable tie.
    let at = |offset: usize, i: usize| b[(n + offset - i) % n];
    let mut best = None;
    for offset in 0..n {
        let mut score = 0.;
        for (i, id) in a.iter().enumerate() {
            let d = sub(positions[id], positions[&at(offset, i)]);
            score += dot(d, d);
            if best.is_some_and(|(_, cost)| score >= cost) {
                break;
            }
        }
        if best.is_none_or(|(_, cost)| score < cost) {
            best = Some((offset, score));
        }
    }
    let (offset, _) = best.ok_or("无法匹配两圈边界")?;
    let mut faces = vec![];
    for i in 0..n {
        let j = (i + 1) % n;
        let row = [a[i], a[j], at(offset, j), at(offset, i)];
        if edges.contains_key(&key(row[0], row[3])) {
            return Err("两个开口之间已经有连接边");
        }
        let [p, q, r, s] = row.map(|id| positions[&id]);
        let first = cross(sub(q, p), sub(r, p));
        let second = cross(sub(r, p), sub(s, p));
        if dot(first, second) <= 0. {
            return Err("桥接会产生折叠面，请检查环的方向、位置和大小");
        }
        faces.push(row.to_vec());
    }
    Ok(faces)
}

pub(super) fn close(req: &Request, edges: &Edges) -> Result<Value> {
    let loops = rings(req, edges)?;
    let points = req.faces.iter().flatten().map(|c| (c.0, c.1)).collect();
    let faces = match (req.mode.as_str(), loops.as_slice()) {
        ("bridgeEdges", [a, b]) => bridge(a, b, &points, edges)?,
        ("bridgeEdges", _) => return Err("桥接需要两圈独立的开口边界"),
        (_, [ring]) => cap(req, ring, &points)?,
        _ => return Err("请选择一个开口，多个开口可分别封面"),
    };
    Ok(json!({"faces":faces,"rings":loops}))
}
