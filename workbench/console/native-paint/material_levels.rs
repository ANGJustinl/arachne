//! A levels adjustment operates on unassociated input, before the channel blend.
use serde::Deserialize;

#[derive(Clone, Copy, Deserialize)]
pub(crate) struct Levels {
    pub black: f64,
    pub white: f64,
    pub gamma: f64,
    #[serde(default, rename = "outBlack")]
    pub low: f64,
    #[serde(default = "one", rename = "outWhite")]
    pub high: f64,
}

fn one() -> f64 { 1. }

impl Levels {
    pub fn adjust(self, value: f64, opacity: f64) -> f64 {
        let x = ((value - self.black) / (self.white - self.black)).clamp(0., 1.);
        let output = self.low + (self.high - self.low) * x.powf(1. / self.gamma);
        value + (output - value) * opacity
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn endpoints_gamma_inversion_and_mix() {
        let l = Levels { black: 0.25, white: 0.75, gamma: 2., low: 1., high: 0. };
        assert_eq!(l.adjust(0., 1.), 1.);
        assert_eq!(l.adjust(1., 1.), 0.);
        assert_eq!(l.adjust(0.375, 1.), 0.5);
        assert_eq!(l.adjust(0.375, 0.5), 0.4375);
    }
}
