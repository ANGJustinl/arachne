//! Display-referred corrections. Unassociate coverage once per operation,
//! blend in linear RGB, and leave the alpha and data channels untouched.
use super::{ink::linear, Op};
use crate::transfer::{decode_srgb64, encode_srgb, linear_luminance64};

type Rgb = [f32; 3];
fn mix(a: Rgb, b: Rgb, t: f32) -> Rgb {
    std::array::from_fn(|i| a[i] + (b[i] - a[i]) * t)
}

fn hsl([r, g, b]: Rgb, hue: f32, saturation: f32, lightness: f32) -> Rgb {
    let hi = r.max(g).max(b);
    let lo = r.min(g).min(b);
    let d = hi - lo;
    let l = (hi + lo) * 0.5;
    let adjust = |v: f32, delta: f32| v + delta * 0.01 * if delta > 0. { 1. - v } else { v };
    let light = adjust(l, lightness);
    if d < 1e-6 {
        return [light; 3];
    }
    let h = if hi == r {
        (g - b) / d
    } else if hi == g {
        2. + (b - r) / d
    } else {
        4. + (r - g) / d
    };
    let s = adjust((d / (1. - (2. * l - 1.).abs())).min(1.), saturation);
    let a = s * light.min(1. - light);
    [0., 8., 4.].map(|n| {
        let k = (n + 2. * h + hue / 30.).rem_euclid(12.);
        light - a * (k - 3.).min(9. - k).clamp(-1., 1.)
    })
}

pub(super) fn apply(op: &Op, pixels: &mut [[f32; 4]], opacity: f32) {
    let run = |f: &dyn Fn(Rgb) -> Rgb| {
        for [r, g, b, a] in pixels {
            if *a <= 0. {
                continue;
            }
            let rgb = [*r, *g, *b].map(|x| (x / *a).clamp(0., 1.));
            [*r, *g, *b] = mix(rgb, f(rgb), opacity).map(|x| x * *a);
        }
    };
    match op {
        Op::Hsl {
            hue,
            saturation,
            lightness,
        } => {
            if (*hue, *saturation, *lightness) == (0., 0., 0.) {
                return;
            }
            run(&|rgb| {
                hsl(rgb.map(encode_srgb), *hue, *saturation, *lightness)
                    .map(|v| decode_srgb64(v.into()) as f32)
            });
        }
        Op::GradientMap {
            shadows,
            midtones,
            highlights,
            midpoint,
        } => {
            let [a, b, c] = [shadows, midtones, highlights].map(|v| linear(v));
            run(&|rgb| {
                let x = encode_srgb(linear_luminance64(rgb.map(f64::from)) as f32);
                if x < *midpoint {
                    mix(a, b, x / midpoint)
                } else {
                    mix(b, c, (x - midpoint) / (1. - midpoint))
                }
            });
        }
        Op::ReplaceColor {
            from,
            to,
            tolerance,
            softness,
        } => {
            let start = linear(from).map(encode_srgb);
            let end = linear(to);
            run(&|rgb| {
                let d = rgb
                    .map(encode_srgb)
                    .into_iter()
                    .zip(start)
                    .map(|(x, y)| (x - y).abs())
                    .fold(0., f32::max)
                    * 100.;
                if d <= tolerance + 0.0001 {
                    end
                } else if d >= tolerance + softness {
                    rgb
                } else {
                    mix(end, rgb, (d - tolerance) / softness)
                }
            });
        }
        _ => unreachable!(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn corrections_preserve_coverage() {
        let mut p = [[0.5, 0., 0., 0.5], [0.; 4]];
        apply(
            &Op::Hsl {
                hue: 120.,
                saturation: 0.,
                lightness: 0.,
            },
            &mut p,
            1.,
        );
        assert!((p[0][1] - 0.5).abs() < 1e-5);
        apply(
            &Op::ReplaceColor {
                from: "#00ff00".into(),
                to: "#ffffff".into(),
                tolerance: 0.,
                softness: 0.,
            },
            &mut p,
            1.,
        );
        assert_eq!(p[0], [0.5; 4]);
        apply(
            &Op::GradientMap {
                shadows: "#000000".into(),
                midtones: "#ff0000".into(),
                highlights: "#0000ff".into(),
                midpoint: 0.5,
            },
            &mut p,
            0.5,
        );
        assert!((p[0][0] - 0.25).abs() < 1e-5);
        assert_eq!(p[0][3], 0.5);
        assert_eq!(p[1], [0.; 4]);
    }
}
