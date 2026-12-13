//! Isolate one layer's linear base color, filter it, then apply its original
//! blend once. Other PBR channels retain their independent masks and blends.
use super::*;

pub(super) struct Filters {
    pub(super) plan: MaskPlan,
    blend: FillBlend,
    publish: u8,
    pub(super) input_only: bool,
}

impl Filters {
    pub(super) fn prepare(
        effects: &Value,
        color: &mut Fill,
        publish: u8,
        input_only: bool,
    ) -> Result<Option<Self>> {
        let plan = MaskPlan::color_filters(effects)?;
        if !plan.active() {
            return Ok(None);
        }
        let blend = std::mem::replace(&mut color.blend, FillBlend::new(0, 1., "normal", None)?);
        Ok(Some(Self {
            plan,
            blend,
            publish,
            input_only,
        }))
    }
}

impl Layer {
    pub(super) fn apply(
        &self,
        result: &mut [WorkingPixel],
        tile: &TileCoordinates<'_>,
        graph_work: &mut [WorkingPixel],
        written: &mut [u8],
    ) -> Result<()> {
        self.apply_filtered(result, tile, graph_work, written)?;
        if self.anchor_channels & 4 != 0 && self.decal.is_none() {
            let mask = self.coverage(tile, tile.ids, None)?;
            tile.anchors.borrow_mut().entry(self.id.clone()).or_default().extra[0] =
                Some((0..tile.ids.len()).map(|i| mask.at(i) as f32).collect());
        }
        Ok(())
    }

    fn apply_filtered(
        &self, result: &mut [WorkingPixel], tile: &TileCoordinates<'_>,
        graph_work: &mut [WorkingPixel], written: &mut [u8],
    ) -> Result<()> {
        let Some(filters) = &self.color_filters else {
            return self.apply_raw(result, tile, graph_work, written);
        };
        let scene = tile.surface.ok_or("图层滤镜缺少表面坐标")?;
        let allowed = &scene.atlas.allowed[tile.start..tile.start + result.len()];
        let mut isolated = result.to_vec();
        for p in &mut isolated {
            p[..3].fill(0.);
        }
        let mut marks = vec![0; result.len()];
        self.apply_raw(&mut isolated, tile, graph_work, &mut marks)?;
        let Some(alpha) = tile
            .anchors
            .borrow_mut()
            .get_mut(&self.id)
            .and_then(|a| a.coverage.take())
        else {
            // No color strokes intersect this tile, but other channels may exist.
            if !filters.input_only {
                for (i, p) in isolated.iter().enumerate() {
                    result[i][3..].copy_from_slice(&p[3..]);
                    written[i] |= marks[i];
                }
            }
            return Ok(());
        };
        let mut ids = Vec::new();
        let mut rgba = Vec::new();
        // Pointwise corrections must not erase the other two channels in UV gutters.
        let pointwise = filters.plan.pointwise_only();
        for (i, p) in isolated.iter().enumerate() {
            if !filters.input_only {
                result[i][3..].copy_from_slice(&p[3..]);
                written[i] |= marks[i];
            }
            if (pointwise || allowed[i] != 0) && self.geometry.as_ref().is_none_or(|g| g.allows(scene,tile.start+i)) {
                ids.push((tile.start + i) as isize);
                rgba.push([p[0], p[1], p[2], alpha[i]]);
            }
        }
        filters
            .plan
            .filter_rgba(&ids, scene.atlas.allowed.len(), &mut rgba)?;
        let mut anchor = PaintAnchors {
            extra: tile.anchors.borrow_mut().remove(&self.id).unwrap_or_default().extra,
            coverage: (filters.publish & 1 != 0).then(|| vec![0.; result.len()]),
            luminance: (filters.publish & 2 != 0).then(|| vec![0.; result.len()]),
        };
        let mut weights = Vec::with_capacity(ids.len());
        let mut colors = Vec::with_capacity(ids.len());
        for (id, [r, g, b, a]) in ids.iter_mut().zip(rgba) {
            *id -= tile.start as isize;
            let i = *id as usize;
            let color = if a > 0. {
                [r / a, g / a, b / a]
            } else {
                [0.; 3]
            };
            let weight = f64::from(a) * filters.blend.opacity;
            if let Some(values) = &mut anchor.coverage {
                values[i] = weight as f32;
            }
            if let Some(values) = &mut anchor.luminance {
                values[i] =
                    (weight * crate::transfer::linear_luminance64(color.map(f64::from))) as f32;
            }
            if !filters.input_only {
                written[i] |= u8::from(a > 0.);
                weights.push(f64::from(a));
                colors.push(color);
            }
        }
        if filters.publish != 0 {
            tile.anchors.borrow_mut().insert(self.id.clone(), anchor);
        }
        if !filters.input_only && !ids.is_empty() {
            filters
                .blend
                .apply(result, &ids, &weights, FillSamples::Narrow(&colors), None);
        }
        Ok(())
    }
}
