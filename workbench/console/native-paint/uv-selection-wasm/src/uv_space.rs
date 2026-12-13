//! Keep stationary islands in place. For a partial pack use maximal empty
//! rectangles so that gaps above, below and between locked charts are usable.
use super::uv_atlas::{Chart, Placement, SIDE};

#[derive(Clone, Copy)]
struct Rect {
    l: f64,
    t: f64,
    r: f64,
    b: f64,
}
impl Rect {
    fn contains(self, other: Self) -> bool {
        self.l <= other.l && self.r >= other.r && self.t <= other.t && self.b >= other.b
    }
    fn width(self) -> f64 {
        self.r - self.l
    }
    fn height(self) -> f64 {
        self.b - self.t
    }
}
pub(super) struct Space(Vec<Rect>);
impl Space {
    pub(super) fn reserve(stationary: &[Chart], pad: f64) -> Option<Self> {
        let mut room = Self(vec![Rect {
            l: pad,
            t: pad,
            r: SIDE,
            b: SIDE,
        }]);
        for chart in stationary {
            let [x, y] = chart.min.map(|v| v * SIDE);
            let [w, h] = chart.size.map(|v| v * SIDE);
            room.subtract(
                Rect {
                    l: x.floor(),
                    t: y.floor(),
                    r: (x + w).ceil() + pad,
                    b: (y + h).ceil() + pad,
                },
                pad,
            )?;
        }
        Some(room)
    }
    fn subtract(&mut self, cut: Rect, pad: f64) -> Option<()> {
        let mut fragments = Vec::new();
        self.0.retain(|&r| {
            if cut.r <= r.l || r.r <= cut.l || cut.b <= r.t || r.b <= cut.t {
                return true;
            }
            for part in [
                Rect { r: cut.l, ..r },
                Rect { l: cut.r, ..r },
                Rect { b: cut.t, ..r },
                Rect { t: cut.b, ..r },
            ] {
                if part.width() > pad && part.height() > pad {
                    fragments.push(part);
                }
            }
            false
        });
        for rect in fragments {
            if self.0.iter().any(|r| r.contains(rect)) {
                continue;
            }
            self.0.retain(|r| !rect.contains(*r));
            self.0.push(rect);
        }
        // Fall back to the full-atlas packer via the UI on highly fragmented UVs.
        (self.0.len() <= 4096).then_some(())
    }
    pub(super) fn pack(
        &self,
        charts: &[Chart],
        scale: f64,
        pad: f64,
        rotate: bool,
    ) -> Option<Vec<Placement>> {
        let mut space = Self(self.0.clone());
        let mut placed = Vec::with_capacity(charts.len());
        for chart in charts {
            let [width, height] = chart.size.map(|x| (x * scale).ceil().max(1.) + pad);
            let mut best = None;
            for rect in &space.0 {
                for turn in [false, true] {
                    if turn && (!rotate || width == height) {
                        continue;
                    }
                    let (w, h) = if turn {
                        (height, width)
                    } else {
                        (width, height)
                    };
                    let (a, b) = (rect.width() - w, rect.height() - h);
                    if a < 0. || b < 0. {
                        continue;
                    }
                    let score = (a.min(b), a.max(b), rect.t, rect.l, turn, w, h);
                    if best.is_none_or(|old| score < old) {
                        best = Some(score);
                    }
                }
            }
            let (_, _, y, x, turn, w, h) = best?;
            placed.push(Placement { x, y, turn });
            space.subtract(
                Rect {
                    l: x,
                    t: y,
                    r: x + w,
                    b: y + h,
                },
                pad,
            )?;
        }
        Some(placed)
    }
}
