use std::path::{Path, PathBuf};

/// Paths to the self-extracted Java runtime binary, `cs3-runtime-all.jar`,
/// and optional bundled `libmpv` shared library.
#[derive(Debug, Clone)]
pub struct ExtractedRuntime {
    pub java_path: PathBuf,
    pub jar_path: PathBuf,
    pub libmpv_path: Option<PathBuf>,
}

#[cfg(not(feature = "embed-runtime"))]
pub fn ensure_embedded_runtime<F: FnMut(u8, &str)>(
    data_dir: &Path,
    mut on_progress: F,
) -> anyhow::Result<Option<ExtractedRuntime>> {
    let _ = (data_dir, &mut on_progress);
    Ok(None)
}

#[cfg(feature = "embed-runtime")]
pub fn ensure_embedded_runtime<F: FnMut(u8, &str)>(
    data_dir: &Path,
    on_progress: F,
) -> anyhow::Result<Option<ExtractedRuntime>> {
    static EMBEDDED_RUNTIME: &[u8] = include_bytes!("../embedded-runtime.zip");
    const RUNTIME_HASH: &str = env!("CS_EMBEDDED_RUNTIME_HASH");

    let runtime_root = data_dir.join("runtime");
    let extracted = extract_zip_if_needed(&runtime_root, RUNTIME_HASH, EMBEDDED_RUNTIME, on_progress)?;
    Ok(Some(extracted))
}

#[cfg_attr(not(feature = "embed-runtime"), allow(dead_code))]
fn java_relative_path() -> &'static Path {
    if cfg!(windows) {
        Path::new("jre/bin/java.exe")
    } else {
        Path::new("jre/bin/java")
    }
}

#[cfg_attr(not(feature = "embed-runtime"), allow(dead_code))]
fn libmpv_relative_path() -> &'static Path {
    if cfg!(windows) {
        Path::new("libmpv-2.dll")
    } else if cfg!(target_os = "macos") {
        Path::new("libmpv.2.dylib")
    } else {
        Path::new("libmpv.so.2")
    }
}

#[cfg_attr(not(feature = "embed-runtime"), allow(dead_code))]
fn extract_zip_if_needed<F: FnMut(u8, &str)>(
    runtime_root: &Path,
    runtime_hash: &str,
    zip_bytes: &[u8],
    mut on_progress: F,
) -> anyhow::Result<ExtractedRuntime> {
    let target_dir = runtime_root.join(runtime_hash);
    let java_rel = java_relative_path();
    let jar_rel = Path::new("cs3-runtime-all.jar");
    let libmpv_rel = libmpv_relative_path();

    let ready_marker = target_dir.join(".ready");
    let fast_java = target_dir.join(java_rel);
    let fast_jar = target_dir.join(jar_rel);
    let fast_libmpv = target_dir.join(libmpv_rel);
    if ready_marker.is_file() && fast_java.is_file() && fast_jar.is_file() {
        return Ok(ExtractedRuntime {
            java_path: fast_java,
            jar_path: fast_jar,
            libmpv_path: fast_libmpv.is_file().then_some(fast_libmpv),
        });
    }

    std::fs::create_dir_all(runtime_root)?;
    cleanup_stale_tmp_dirs(runtime_root);

    let tmp_dir = runtime_root.join(format!("{runtime_hash}.tmp-{}", std::process::id()));
    if tmp_dir.exists() {
        std::fs::remove_dir_all(&tmp_dir)?;
    }
    std::fs::create_dir_all(&tmp_dir)?;

    let extract_res = extract_archive_entries(zip_bytes, &tmp_dir, &mut on_progress);
    if let Err(err) = extract_res {
        let _ = std::fs::remove_dir_all(&tmp_dir);
        return Err(err);
    }

    let tmp_java = tmp_dir.join(java_rel);
    let tmp_jar = tmp_dir.join(jar_rel);
    if !tmp_java.is_file() {
        let _ = std::fs::remove_dir_all(&tmp_dir);
        anyhow::bail!(
            "Embedded runtime archive is missing expected Java executable at {}",
            java_rel.display()
        );
    }
    if !tmp_jar.is_file() {
        let _ = std::fs::remove_dir_all(&tmp_dir);
        anyhow::bail!(
            "Embedded runtime archive is missing expected runtime JAR at {}",
            jar_rel.display()
        );
    }

    std::fs::write(tmp_dir.join(".ready"), runtime_hash.as_bytes())?;

    if target_dir.exists() {
        std::fs::remove_dir_all(&target_dir)?;
    }
    std::fs::rename(&tmp_dir, &target_dir)?;

    cleanup_old_runtime_dirs(runtime_root, runtime_hash);

    let final_libmpv = target_dir.join(libmpv_rel);
    Ok(ExtractedRuntime {
        java_path: target_dir.join(java_rel),
        jar_path: target_dir.join(jar_rel),
        libmpv_path: final_libmpv.is_file().then_some(final_libmpv),
    })
}

#[cfg_attr(not(feature = "embed-runtime"), allow(dead_code))]
fn extract_archive_entries<F: FnMut(u8, &str)>(
    zip_bytes: &[u8],
    dest_dir: &Path,
    on_progress: &mut F,
) -> anyhow::Result<()> {
    let mut archive = zip::ZipArchive::new(std::io::Cursor::new(zip_bytes))?;
    let total = archive.len().max(1);
    let mut last_pct: u8 = 5;
    on_progress(last_pct, "Extracting CloudStream runtime...");

    for i in 0..archive.len() {
        let mut entry = archive.by_index(i)?;
        let Some(rel_path) = entry.enclosed_name() else {
            anyhow::bail!("Unsafe path in embedded runtime archive: {}", entry.name());
        };

        let out_path = dest_dir.join(&rel_path);
        if entry.is_dir() {
            std::fs::create_dir_all(&out_path)?;
        } else {
            if let Some(parent) = out_path.parent() {
                std::fs::create_dir_all(parent)?;
            }
            let mut out_file = std::fs::File::create(&out_path)?;
            std::io::copy(&mut entry, &mut out_file)?;

            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let rel_norm = rel_path.to_string_lossy().replace('\\', "/");
                let needs_exec = rel_norm.starts_with("jre/bin/")
                    || rel_norm == "jre/lib/jspawnhelper"
                    || entry.unix_mode().map(|m| m & 0o111 != 0).unwrap_or(false);
                if needs_exec {
                    let mut perms = std::fs::metadata(&out_path)?.permissions();
                    perms.set_mode(0o755);
                    std::fs::set_permissions(&out_path, perms)?;
                }
            }
        }

        let pct = (5 + (((i + 1) * 75) / total) as u8).min(80);
        if pct >= last_pct.saturating_add(5) || (i + 1 == total && pct > last_pct) {
            on_progress(pct, "Extracting CloudStream runtime...");
            last_pct = pct;
        }
    }

    Ok(())
}

#[cfg_attr(not(feature = "embed-runtime"), allow(dead_code))]
fn cleanup_stale_tmp_dirs(runtime_root: &Path) {
    let Ok(entries) = std::fs::read_dir(runtime_root) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        if name.to_string_lossy().contains(".tmp-") && entry.path().is_dir() {
            let _ = std::fs::remove_dir_all(entry.path());
        }
    }
}

#[cfg_attr(not(feature = "embed-runtime"), allow(dead_code))]
fn cleanup_old_runtime_dirs(runtime_root: &Path, keep_hash: &str) {
    let Ok(entries) = std::fs::read_dir(runtime_root) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        if name.to_string_lossy() != keep_hash && entry.path().is_dir() {
            let _ = std::fs::remove_dir_all(entry.path());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use tempfile::TempDir;
    use zip::write::SimpleFileOptions;

    fn build_test_zip(entries: &[(&str, &[u8])]) -> Vec<u8> {
        let mut buf = std::io::Cursor::new(Vec::new());
        {
            let mut writer = zip::ZipWriter::new(&mut buf);
            let options = SimpleFileOptions::default();
            for (name, data) in entries {
                writer.start_file(*name, options).expect("start_file");
                writer.write_all(data).expect("write_all");
            }
            writer.finish().expect("finish zip");
        }
        buf.into_inner()
    }

    #[test]
    fn extracts_runtime_cleans_stale_dirs_and_uses_fast_path() {
        let temp = TempDir::new().expect("tempdir");
        let runtime_root = temp.path().join("runtime");
        std::fs::create_dir_all(runtime_root.join("oldhash123")).expect("old dir");
        std::fs::create_dir_all(runtime_root.join("abc123.tmp-9999")).expect("stale tmp");
        // Partial previous target without `.ready` should be cleanly replaced.
        std::fs::create_dir_all(runtime_root.join("abc123")).expect("partial dir");

        let java_entry = if cfg!(windows) {
            "jre/bin/java.exe"
        } else {
            "jre/bin/java"
        };
        let zip_bytes = build_test_zip(&[
            (java_entry, b"fake-java"),
            ("jre/lib/jspawnhelper", b"helper"),
            ("cs3-runtime-all.jar", b"fake-jar"),
        ]);

        let mut progress_events = Vec::new();
        let extracted = extract_zip_if_needed(&runtime_root, "abc123", &zip_bytes, |pct, msg| {
            progress_events.push((pct, msg.to_string()));
        })
        .expect("extract");

        assert!(extracted.java_path.is_file());
        assert!(extracted.jar_path.is_file());
        assert!(extracted.libmpv_path.is_none());
        assert!(runtime_root.join("abc123").join(".ready").is_file());
        assert!(!runtime_root.join("oldhash123").exists());
        assert!(!runtime_root.join("abc123.tmp-9999").exists());
        assert!(!progress_events.is_empty());
        assert_eq!(progress_events.first().unwrap().0, 5);
        assert_eq!(progress_events.last().unwrap().0, 80);

        // Second call hits fast path without emitting extraction progress.
        let mut second_progress = Vec::new();
        let fast = extract_zip_if_needed(&runtime_root, "abc123", b"corrupt-unused", |pct, _| {
            second_progress.push(pct);
        })
        .expect("fast path");
        assert_eq!(fast.java_path, extracted.java_path);
        assert_eq!(fast.jar_path, extracted.jar_path);
        assert!(second_progress.is_empty());
    }

    #[test]
    fn rejects_zip_slip_entries() {
        let temp = TempDir::new().expect("tempdir");
        let runtime_root = temp.path().join("runtime");
        let zip_bytes = build_test_zip(&[("../evil.txt", b"nope")]);

        let err = extract_zip_if_needed(&runtime_root, "deadbeef", &zip_bytes, |_, _| {})
            .expect_err("should reject traversal");
        assert!(err.to_string().contains("Unsafe path"));
    }
}
