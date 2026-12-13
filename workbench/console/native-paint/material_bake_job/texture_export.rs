//! Native 8K export. The registration and UVs are the source of samples, never
//! a scaled preview frame. Page the requested channel only, in bottom-up order.
use super::*;
use crate::document_png::{document_png_info, encode_scanlines};
use crate::drawing_scratch::temporary_file;
use crate::glb_surface_cache::{Modeling, PreviewSurface};
use memmap2::MmapOptions;

const SIDE: usize = 8192;

fn channel(name: &str) -> Result<(usize, usize)> {
    Ok(match name {
        "color" => (0, 4),
        "metallic" => (3, 1),
        "roughness" => (4, 1),
        "normal" => (6, 3),
        "height" => (9, 1),
        "emission" => (10, 3),
        "alpha" => (13, 1),
        "ao" => (14, 1),
        _ => return Err("贴图通道无效".into()),
    })
}

fn write_channel<const N: usize>(
    stack: &Stack,
    scene: &ProjectionScene,
    offset: usize,
    gutter: bool,
    output: impl Write,
) -> Result<()> {
    let side = scene.atlas.side;
    let mut scratch = temporary_file(&std::env::temp_dir())?;
    // Write sequentially before mapping, so disk-full errors are recoverable.
    for first in (0..side).step_by(64) {
        let frame = stack.bake_rows::<15>(side, Some(scene), false, first..side.min(first + 64))?;
        let mut plane = Vec::with_capacity(frame.maps.len() * N);
        for p in frame.maps {
            plane.extend_from_slice(&p[offset..offset + N.min(3)]);
            if N == 4 {
                plane.push(p[13]);
            }
        }
        scratch.write_all(&plane)?;
    }
    scratch.flush()?;
    // The file is private, delete-on-close, and the sole map covers its written extent.
    let mut pages = unsafe { MmapOptions::new().map_mut(&scratch)? };
    if gutter {
        let (pixels, tail) = pages.as_chunks_mut::<N>();
        if !tail.is_empty() || pixels.len() != side * side {
            return Err("贴图分页不完整".into());
        }
        extend_bake_gutter(&scene.atlas, pixels, None, 64);
    }
    let format = match N {
        1 => png::ColorType::Grayscale,
        3 => png::ColorType::Rgb,
        _ => png::ColorType::Rgba,
    };
    let info = document_png_info(
        side as u32,
        side as u32,
        format,
        u8::from(offset == 0 || offset == 10),
        &[],
    );
    encode_scanlines(info, output, |stream| {
        for row in pages.rchunks_exact(side * N) {
            stream.write_all(row)?;
        }
        Ok(())
    })?;
    Ok(())
}

pub fn export_texture(input: impl Read, output: impl Write) -> Result<()> {
    let mut config: Value = serde_json::from_reader(input)?;
    let (offset, n) = channel(config["channel"].as_str().unwrap_or_default())?;
    LiveFiles::default().verify(&config)?;
    let raw = &config["registration"];
    let path = Path::new(raw["reviewSource"].as_str().ok_or("缺少 GLB 原始模型")?);
    let expected = raw["files"][path.to_str().ok_or("无效模型路径")?]
        .as_str()
        .ok_or("缺少登记指纹")?;
    let uv = raw["uvSha256"].as_str().ok_or("缺少 UV 指纹")?;
    let edit: Option<Modeling> = serde_json::from_value(config["modeling"].clone())?;
    let model = PreviewSurface::open_edited(path, expected, uv, edit)?;
    let preview: MaterialPreview = serde_json::from_value(config.take())?;
    let current = preview.model_fingerprint.as_deref().unwrap_or("original");
    if preview.source.format.as_deref() != Some("glb")
        || preview.source.preserved_surface
        || preview
            .surface_sources
            .keys()
            .any(|key| key != current && key != "original")
    {
        return Err("8K 仅支持当前已登记的 GLB 表面".into());
    }
    let mut stack = Stack::prepare(
        preview.paint,
        &preview.assets,
        preview.material_plan,
        preview.fill_material_plans,
        DocumentRasters::default(),
        StackOptions {
            side: SIDE,
            current,
            inspect: None,
            isolated: None,
        },
        None,
    )?;
    // Old projection surfaces are fixed to the original registration resolution.
    if stack
        .layers
        .iter()
        .flatten()
        .filter_map(|l| l.decal.as_ref())
        .any(|d| d.binding.is_some())
    {
        return Err("历史投影表面需要重新绑定后才能导出 8K".into());
    }
    let (detail, _) = stack.surface_requirements(current, false);
    let source = preview.source;
    let atlas = if detail == AtlasDetail::Coverage {
        MaterialAtlas::from_coverage(
            SIDE,
            model
                .coverage(&source.material, SIDE)?
                .ok_or("当前材质没有可用的 UV")?,
        )
    } else {
        MaterialAtlas::high_surface(
            model.high_surface(&source.material)?,
            &source.cache_run,
            &source.bundle,
            detail == AtlasDetail::Top,
        )?
    };
    drop(model);
    let gutter = stack.projection_normals().is_some()
        || stack.graph_needs_positions()
        || stack
            .layers
            .iter()
            .flatten()
            .any(|l| l.layout.image.is_some());
    let scene = stack.load_scene(
        source,
        1,
        false,
        &preview.surface_sources,
        current,
        None,
        Some(Arc::new(atlas)),
    )?;
    match n {
        1 => write_channel::<1>(&stack, &scene, offset, gutter, output),
        3 => write_channel::<3>(&stack, &scene, offset, gutter, output),
        _ => write_channel::<4>(&stack, &scene, offset, gutter, output),
    }
}
