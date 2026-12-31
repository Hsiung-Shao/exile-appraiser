fn main() {
    napi_build::setup();
    // ONNX Runtime 的 Windows 版連著 DirectML / D3D12,但只用 CPU → 延遲載入,不必附 18 MB 的 DirectML.dll,舊系統沒有也能跑
    if cfg!(feature = "bundled") && std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc") {
        println!("cargo:rustc-link-lib=delayimp");
        for dll in ["DirectML.dll", "d3d12.dll", "dxgi.dll"] {
            println!("cargo:rustc-link-arg=/DELAYLOAD:{dll}");
        }
    }
}
