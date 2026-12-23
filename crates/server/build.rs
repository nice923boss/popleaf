//! rust-embed needs the folders to exist even before the web apps are built.
fn main() {
    let web = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../web");
    for app in ["scan", "studio", "kit"] {
        let _ = std::fs::create_dir_all(web.join(app).join("dist"));
    }
    println!("cargo:rerun-if-changed=../../web/scan/dist");
    println!("cargo:rerun-if-changed=../../web/studio/dist");
    println!("cargo:rerun-if-changed=../../web/kit/dist");
}
