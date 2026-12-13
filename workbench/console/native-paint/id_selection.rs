//! Shared by the mesh-mask writer and the browser's ID preview.
//! Tolerance is the maximum difference per sRGB component, in byte units.
pub(crate) struct Selection {
    colors: Vec<[u8; 3]>,
    tolerance: u8,
}

impl Selection {
    pub(crate) fn new(colors: &[String], tolerance: u8) -> Result<Self, &'static str> {
        if !(1..=32).contains(&colors.len()) {
            return Err("请选择 1 至 32 个 ID 颜色");
        }
        let mut palette = Vec::with_capacity(colors.len());
        for color in colors {
            let hex = color
                .strip_prefix('#')
                .filter(|s| s.len() == 6 && s.bytes().all(|b| b.is_ascii_hexdigit()))
                .ok_or("网格蒙版颜色无效")?;
            let rgb = [0, 2, 4].map(|i| u8::from_str_radix(&hex[i..i + 2], 16).unwrap());
            if !palette.contains(&rgb) {
                palette.push(rgb);
            }
        }
        Ok(Self {
            colors: palette,
            tolerance,
        })
    }
    pub(crate) fn mask(&self, [r, g, b, a]: [u8; 4]) -> u8 {
        let t = self.tolerance;
        if a != 0
            && self
                .colors
                .iter()
                .any(|&[x, y, z]| r.abs_diff(x) <= t && g.abs_diff(y) <= t && b.abs_diff(z) <= t)
        {
            255
        } else {
            0
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn union_and_inclusive_tolerance_ignore_transparent_pixels() {
        let ids = Selection::new(&["#ff0010".into(), "#0070fe".into()], 2).unwrap();
        assert_eq!(ids.mask([255, 0, 16, 0]), 0);
        assert_eq!(ids.mask([255, 0, 16, 1]), 255);
        assert_eq!(ids.mask([2, 112, 252, 255]), 255);
        assert_eq!(ids.mask([3, 112, 252, 255]), 0);
        assert!(Selection::new(&[], 0).is_err());
    }
}
