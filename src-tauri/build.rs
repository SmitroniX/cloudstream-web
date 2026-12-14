use std::env;
use std::fs::File;
use std::io::BufReader;
use std::path::PathBuf;

use sha2::{Digest, Sha256};

fn main() {
    println!("cargo:rerun-if-changed=embedded-runtime.zip");
    println!("cargo:rerun-if-changed=../dist");

    if env::var_os("CARGO_FEATURE_EMBED_RUNTIME").is_some() {
        let manifest_dir = PathBuf::from(
            env::var_os("CARGO_MANIFEST_DIR")
                .expect("CARGO_MANIFEST_DIR must be set by Cargo"),
        );
        let zip_path = manifest_dir.join("embedded-runtime.zip");
        let file = File::open(&zip_path).unwrap_or_else(|err| {
            panic!(
                "Feature `embed-runtime` is enabled, but `{}` could not be opened: {err}. \
                 Stage the runtime archive before building with `--features embed-runtime`.",
                zip_path.display()
            );
        });
        let mut reader = BufReader::new(file);
        let mut hasher = Sha256::new();
        std::io::copy(&mut reader, &mut hasher).unwrap_or_else(|err| {
            panic!(
                "Failed to hash `{}` while building with `embed-runtime`: {err}",
                zip_path.display()
            );
        });
        let digest = hasher.finalize();
        let full_hex = hex::encode(digest);
        let short_hash = &full_hex[..16];
        println!("cargo:rustc-env=CS_EMBEDDED_RUNTIME_HASH={short_hash}");
    } else {
        println!("cargo:rustc-env=CS_EMBEDDED_RUNTIME_HASH=none");
    }

    tauri_build::build();
}
