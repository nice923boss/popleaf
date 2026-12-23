//! Decoding reference images and making thumbnails.
use std::io::Cursor;

use image::codecs::jpeg::JpegEncoder;
use image::{DynamicImage, ImageDecoder, ImageFormat, ImageReader, Limits};
use popleaf_tracker::Gray;

/// Long side of the grayscale image the tracker is built from.
const COMPILE_SIDE: u32 = 1400;
const THUMB_SIDE: u32 = 720;

pub fn decode(data: &[u8]) -> Result<DynamicImage, String> {
    let mut limits = Limits::default();
    limits.max_image_width = Some(16_000);
    limits.max_image_height = Some(16_000);
    limits.max_alloc = Some(768 * 1024 * 1024);
    let fail = |e: &dyn std::fmt::Display| format!("無法讀取圖片（{e}），請用 PNG、JPG 或 WebP");
    let mut reader = ImageReader::new(Cursor::new(data)).with_guessed_format().map_err(|e| fail(&e))?;
    reader.limits(limits);
    let mut decoder = reader.into_decoder().map_err(|e| fail(&e))?;
    // Phone photos carry their rotation as metadata.
    let turn = decoder.orientation().map_err(|e| fail(&e))?;
    let mut img = DynamicImage::from_decoder(decoder).map_err(|e| fail(&e))?;
    img.apply_orientation(turn);
    Ok(img)
}

/// Transparent areas count as white paper.
fn flatten(img: &DynamicImage) -> image::RgbImage {
    let rgba = img.to_rgba8();
    image::RgbImage::from_fn(rgba.width(), rgba.height(), |x, y| {
        let p = rgba.get_pixel(x, y).0;
        let a = p[3] as u32;
        image::Rgb(std::array::from_fn(|i| ((p[i] as u32 * a + 255 * (255 - a)) / 255) as u8))
    })
}

fn fit(img: &DynamicImage, side: u32) -> DynamicImage {
    if img.width().max(img.height()) <= side {
        return img.clone();
    }
    img.resize(side, side, image::imageops::FilterType::Triangle)
}

/// File extension of a picture browsers can show, from its content.
pub fn extension(data: &[u8]) -> Option<&'static str> {
    match image::guess_format(data).ok()? {
        ImageFormat::Png => Some("png"),
        ImageFormat::Jpeg => Some("jpg"),
        ImageFormat::WebP => Some("webp"),
        _ => None,
    }
}

pub fn gray(img: &DynamicImage) -> Gray {
    let rgb = flatten(&fit(img, COMPILE_SIDE));
    let (w, h) = rgb.dimensions();
    let data = rgb
        .pixels()
        .map(|p| ((p.0[0] as u32 * 77 + p.0[1] as u32 * 150 + p.0[2] as u32 * 29) >> 8) as u8)
        .collect();
    Gray::from_raw(w as usize, h as usize, data)
}

pub fn thumbnail(img: &DynamicImage) -> Vec<u8> {
    let rgb = flatten(&fit(img, THUMB_SIDE));
    let mut out = Vec::new();
    // Encoding RGB8 into a Vec cannot fail for sizes checked above.
    let _ = JpegEncoder::new_with_quality(&mut out, 84).encode_image(&rgb);
    out
}
