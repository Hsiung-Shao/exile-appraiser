//! 遊戲畫面文字辨識(PP-OCRv6 small,經 oar-ocr / ONNX Runtime,只用 CPU),給 Electron 的 OCR 子行程用。
//! 一個模型同時讀繁中與英文,不需要 Windows 語言包。介面見 `main/src/ocr/rust-ocr.ts`。
use napi::bindgen_prelude::{Buffer, Error, Result};
use napi_derive::napi;
use oar_ocr::{core::{config::OrtSessionConfig, inference::set_ort_environment}, prelude::*, processors::LimitType};

/// 低於這個信心的多半是圖示被當成字
const MIN_CONFIDENCE: f32 = 0.5;

fn fail(e: impl std::fmt::Display) -> Error {
    Error::from_reason(e.to_string())
}

/// 模型附的 `inference.yml` 裡的字表(一行一字)
fn dictionary(yml: &str) -> Option<String> {
    let yml = yml.replace("\r\n", "\n");
    let list = yml.split("character_dict:\n").nth(1)?;
    let chars: Vec<String> = list
        .lines()
        .map_while(|l| l.strip_prefix("  - "))
        .map(|v| match (v.chars().next(), v.len()) {
            (Some('\''), 2..) => v[1..v.len() - 1].replace("''", "'"),
            (Some('"'), 2..) => v[1..v.len() - 1].replace("\\\"", "\"").replace("\\\\", "\\"),
            _ => v.to_string(),
        })
        .collect();
    (!chars.is_empty()).then(|| chars.join("\n"))
}

/// 先載入同資料夾的 VC++ 執行階段:沒裝的電腦上 `onnxruntime.dll` 才找得到(Windows 不會看它自己的資料夾)
#[cfg(feature = "compat")]
fn preload_crt() {
    let Some(dir) = std::env::var_os("ORT_DYLIB_PATH").and_then(|p| std::path::Path::new(&p).parent().map(|d| d.to_path_buf())) else { return };
    for f in ["vcruntime140.dll", "vcruntime140_1.dll", "msvcp140.dll", "msvcp140_1.dll"] {
        // 載不到就用系統裡的
        let _ = ort::util::preload_dylib(dir.join(f));
    }
}

#[napi(object)]
pub struct Line {
    pub text: String,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

#[napi(object)]
pub struct Page {
    pub w: u32,
    pub h: u32,
    pub lines: Vec<Line>,
}

#[napi]
pub struct Ocr {
    inner: OAROCR,
}

#[napi]
impl Ocr {
    /// `det` / `rec`:ONNX 檔內容;`yml`:辨識模型的 inference.yml;`max_side`:偵測時長邊縮到多少像素
    #[napi(constructor, catch_unwind)]
    pub fn new(det: Buffer, rec: Buffer, yml: String, threads: u32, max_side: u32) -> Result<Self> {
        let dict = dictionary(&yml).ok_or_else(|| fail("inference.yml 沒有字表"))?;
        #[cfg(feature = "compat")]
        preload_crt();
        // ONNX Runtime 預設會記錄使用資料 → 關掉(已經設過 = 同一行程第二個實例,沿用)
        let env = ort::init().with_telemetry(false).build().map_err(fail)?;
        let _ = set_ort_environment(env);
        let mut session = OrtSessionConfig::new().with_intra_threads(threads as usize).with_memory_pattern(false);
        // 算完就讓執行緒休息,不要空轉等下一張(遊戲同時在跑)
        session.session_config_entries = Some([("session.intra_op.allow_spinning".to_string(), "0".to_string())].into());
        let inner = OAROCRBuilder::new(det.to_vec(), rec.to_vec(), "")
            .character_dict_content(dict)
            // 門檻取自這個偵測模型自己的 inference.yml
            .text_detection_config(TextDetectionConfig {
                score_threshold: 0.2,
                box_threshold: 0.45,
                unclip_ratio: 1.4,
                max_candidates: 3000,
                limit_side_len: Some(64),
                limit_type: Some(LimitType::Min),
                max_side_len: Some(max_side),
            })
            .ort_session(session)
            .build()
            .map_err(fail)?;
        Ok(Self { inner })
    }

    /// 同步(子行程一次只處理一張);座標 = 影像像素
    #[napi(catch_unwind)]
    pub fn recognize(&self, image: Buffer) -> Result<Page> {
        let img = load_image_from_memory(&image).map_err(fail)?;
        let (w, h) = img.dimensions();
        let page = self.inner.predict(&[img]).map_err(fail)?.into_iter().next().ok_or_else(|| fail("沒有結果"))?;
        let lines = page
            .text_regions
            .iter()
            .filter_map(|r| {
                let (text, score) = r.text_with_confidence()?;
                if score < MIN_CONFIDENCE || text.trim().is_empty() {
                    return None;
                }
                let b = &r.bounding_box;
                let (x, y) = (f64::from(b.x_min()), f64::from(b.y_min()));
                Some(Line { text: text.trim().to_string(), x, y, w: f64::from(b.x_max()) - x, h: f64::from(b.y_max()) - y })
            })
            .collect();
        Ok(Page { w, h, lines })
    }
}
