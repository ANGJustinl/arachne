//! Trace the two sides of a non-branching edge chain in polygon winding
//! order. A single vertex may instead choose any incident edge as its rail.
use super::{difference, dot, edge, Edge, HashMap, HashSet, Point, Rails, Result};
use std::collections::{BTreeMap, BTreeSet};

const AMBIGUOUS: &str = "请选择不分叉的连续边或循环边";
const NO_RAIL: &str = "所选元素缺少可滑移的相邻边，请调整选区";
fn vertex_paths(
    points: &HashMap<u32, Point>,
    faces: &[Vec<Edge>],
    selected: &HashSet<u32>,
) -> Result<BTreeMap<u32, Rails>> {
    let mut exits = BTreeMap::<u32, BTreeSet<u32>>::new();
    for &[a, b] in faces.iter().flatten() {
        for (id, other) in [(a, b), (b, a)] {
            let distance = difference(points[&id], points[&other]);
            if selected.contains(&id)
                && !selected.contains(&other)
                && dot(distance, distance) > 1e-24
            {
                exits.entry(id).or_default().insert(other);
            }
        }
    }
    if exits.len() != selected.len() {
        return Err(NO_RAIL);
    }
    Ok(exits
        .into_iter()
        .map(|(id, paths)| (id, paths.into_iter().map(|p| Some(points[&p])).collect()))
        .collect())
}

fn oriented(pairs: &[Edge]) -> Result<BTreeMap<Edge, Edge>> {
    let mut links = BTreeMap::<u32, BTreeSet<u32>>::new();
    for &[a, b] in pairs {
        if a == b {
            return Err(AMBIGUOUS);
        }
        links.entry(a).or_default().insert(b);
        links.entry(b).or_default().insert(a);
    }
    if links.values().any(|l| l.len() > 2) {
        return Err(AMBIGUOUS);
    }
    let ends: Vec<_> = links
        .iter()
        .filter_map(|(&id, n)| (n.len() == 1).then_some(id))
        .collect();
    let mut out = BTreeMap::new();
    let mut walk = |mut a, links: &mut BTreeMap<u32, BTreeSet<u32>>| {
        while let Some(b) = links.get_mut(&a).and_then(|n| n.pop_first()) {
            links.get_mut(&b).unwrap().remove(&a);
            out.insert(edge(a, b), [a, b]);
            a = b;
        }
    };
    for start in ends {
        walk(start, &mut links);
    }
    for start in links.keys().copied().collect::<Vec<_>>() {
        walk(start, &mut links);
    }
    Ok(out)
}

pub(super) fn plan(
    points: &HashMap<u32, Point>,
    faces: &[Vec<Edge>],
    selected: &HashSet<u32>,
    pairs: &[Edge],
) -> Result<BTreeMap<u32, Rails>> {
    if pairs.is_empty() {
        return vertex_paths(points, faces, selected);
    }
    let chain = oriented(pairs)?;
    let mut rails = BTreeMap::<u32, [Option<u32>; 2]>::new();
    let mut seen = HashSet::new();
    let mut blocked = [false; 2];
    for face in faces {
        if !face.iter().any(|&[a, b]| chain.contains_key(&edge(a, b))) {
            continue;
        }
        let incoming: HashMap<_, _> = face.iter().map(|&[a, b]| (b, a)).collect();
        let outgoing: HashMap<_, _> = face.iter().map(|&[a, b]| (a, b)).collect();
        for &[a, b] in face {
            let Some(pair) = chain.get(&edge(a, b)) else {
                continue;
            };
            if !seen.insert([a, b]) {
                return Err("所选边相邻面的方向不一致或包含非流形边");
            }
            let side = usize::from(*pair != [a, b]);
            for (id, other) in [(a, incoming.get(&a)), (b, outgoing.get(&b))] {
                let &other = other.ok_or(AMBIGUOUS)?;
                if selected.contains(&other) {
                    continue;
                }
                let dest = &mut rails.entry(id).or_default()[side];
                if dest.is_some_and(|v| v != other) {
                    blocked[side] = true;
                }
                *dest = Some(other);
            }
        }
    }
    if rails.len() != selected.len() {
        return Err(NO_RAIL);
    }
    for (side, invalid) in blocked.iter_mut().enumerate() {
        *invalid |= rails.values().any(|pair| pair[side].is_none());
    }
    if blocked == [true, true] {
        return Err(NO_RAIL);
    }
    Ok(rails
        .into_iter()
        .map(|(id, pair)| {
            (
                id,
                pair.iter()
                    .enumerate()
                    .map(|(i, p)| {
                        if blocked[i] {
                            None
                        } else {
                            p.map(|v| points[&v])
                        }
                    })
                    .collect(),
            )
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reversed_edge_pick_keeps_consistent_rails() {
        let points = (0..9).map(|n| (n, [n as f64, 0., 0.])).collect();
        let faces = vec![
            vec![[0, 1], [1, 4], [4, 3], [3, 0]],
            vec![[1, 2], [2, 5], [5, 4], [4, 1]],
            vec![[3, 4], [4, 7], [7, 6], [6, 3]],
            vec![[4, 5], [5, 8], [8, 7], [7, 4]],
        ];
        let rails = plan(
            &points,
            &faces,
            &HashSet::from([3, 4, 5]),
            &[[4, 3], [4, 5]],
        )
        .unwrap();
        for id in 3..=5 {
            assert_eq!(
                rails[&id],
                vec![Some(points[&(id + 3)]), Some(points[&(id - 3)])]
            );
        }
        assert!(oriented(&[[0, 1], [1, 2], [1, 3]]).is_err());
    }
}
