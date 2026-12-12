use crate::i18n::I18nError;
use crate::i18n_err;
use crate::models::settings::Settings;
use crate::state::app_state::AppState;
use futures_util::StreamExt;
use std::path::{Path, PathBuf};
use tauri::Emitter;

/// 当前平台架构标识，用于镜像目录拼装
struct PlatformArch {
    os: &'static str,
    arch: &'static str,
    ext: &'static str,
}

/// 根据当前操作系统和 CPU 架构生成下载参数
fn current_platform() -> Result<PlatformArch, I18nError> {
    let os = if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "macos") {
        "mac"
    } else if cfg!(target_os = "linux") {
        "linux"
    } else {
        return Err(i18n_err!("errors.java.unsupportedPlatform"));
    };

    let arch = if cfg!(target_arch = "x86_64") {
        "x64"
    } else if cfg!(target_arch = "aarch64") {
        "aarch64"
    } else {
        return Err(i18n_err!("errors.java.unsupportedPlatform"));
    };

    let ext = if cfg!(target_os = "windows") {
        "zip"
    } else {
        "tar.gz"
    };

    Ok(PlatformArch { os, arch, ext })
}

/// 镜像地址：默认清华大学，另提供南京大学与 Adoptium 官方
fn mirror_base(mirror: &str) -> Option<&'static str> {
    match mirror {
        // bfsu 为旧版本遗留值，统一指向南京大学镜像
        "nju" | "bfsu" => Some("https://mirrors.nju.edu.cn/adoptium"),
        "adoptium" | "official" => None,
        // 默认清华大学镜像
        _ => Some("https://mirrors.tuna.tsinghua.edu.cn/Adoptium"),
    }
}

/// 从目录页 HTML 中挑选版本号最高的 jdk 压缩包
fn pick_archive(html: &str, ext: &str) -> Option<String> {
    let mut best: Option<(Vec<u64>, String)> = None;

    for part in html.split("href=\"").skip(1) {
        let link = part.split('"').next().unwrap_or("");
        let lower = link.to_lowercase();
        if !lower.ends_with(ext) || !lower.contains("-jdk_") {
            continue;
        }
        let key = version_key(&lower);
        let better = best
            .as_ref()
            .map(|(current, _)| key > *current)
            .unwrap_or(true);
        if better {
            best = Some((key, link.to_string()));
        }
    }

    best.map(|(_, link)| link)
}

/// 从文件名中提取数字段，用于比较版本高低
fn version_key(name: &str) -> Vec<u64> {
    let mut result = Vec::new();
    let mut current = String::new();

    for ch in name.chars() {
        if ch.is_ascii_digit() {
            current.push(ch);
        } else if !current.is_empty() {
            if let Ok(value) = current.parse::<u64>() {
                result.push(value);
            }
            current.clear();
        }
    }
    if !current.is_empty() {
        if let Ok(value) = current.parse::<u64>() {
            result.push(value);
        }
    }

    result
}

/// 通过镜像目录列表解析真实的下载地址
async fn resolve_mirror_url(
    client: &reqwest::Client,
    mirror: &str,
    major: u32,
    platform: &PlatformArch,
) -> Result<String, I18nError> {
    let base = mirror_base(mirror).ok_or(i18n_err!("errors.java.mirrorUnavailable"))?;
    let listing_url = format!(
        "{}/{}/jdk/{}/{}/",
        base.trim_end_matches('/'),
        major,
        platform.arch,
        platform.os
    );

    let response = client
        .get(&listing_url)
        .send()
        .await
        .map_err(|e| i18n_err!("errors.java.downloadFailed", e))?;

    if !response.status().is_success() {
        return Err(I18nError::new("errors.java.mirrorUnavailable")
            .param("status", response.status().to_string()));
    }

    let html = response
        .text()
        .await
        .map_err(|e| i18n_err!("errors.java.downloadFailed", e))?;

    let link = pick_archive(&html, platform.ext)
        .ok_or(i18n_err!("errors.java.mirrorNoBuild", major.to_string()))?;

    if link.starts_with("http://") || link.starts_with("https://") {
        Ok(link)
    } else if let Some(rest) = link.strip_prefix('/') {
        // 绝对路径链接：拼回域名
        let origin = base
            .splitn(4, '/')
            .take(3)
            .collect::<Vec<_>>()
            .join("/");
        Ok(format!("{}/{}", origin, rest))
    } else {
        Ok(format!("{}{}", listing_url, link))
    }
}

/// Adoptium 官方 API 获取指定主版本 JDK 的下载链接
async fn resolve_official_url(
    client: &reqwest::Client,
    major: u32,
    platform: &PlatformArch,
) -> Result<String, I18nError> {
    let url = format!(
        "https://api.adoptium.net/v3/binary/latest/{}/ga/{}/{}/jdk/hotspot/normal/eclipse?project=jdk",
        major, platform.os, platform.arch
    );

    let response = client
        .get(&url)
        .send()
        .await
        .map_err(|e| i18n_err!("errors.java.downloadFailed", e))?;

    if !response.status().is_success()
        && response.status() != reqwest::StatusCode::TEMPORARY_REDIRECT
        && response.status() != reqwest::StatusCode::PERMANENT_REDIRECT
    {
        return Err(I18nError::new("errors.java.downloadFailed")
            .param("status", response.status().to_string()));
    }

    response
        .url()
        .to_string()
        .parse()
        .map_err(|_| i18n_err!("errors.java.downloadFailed", "invalid url"))
}

/// 先走镜像，失败时自动回退到 Adoptium 官方，保证不会因为镜像故障卡死
async fn resolve_download_url(
    state: &AppState,
    mirror: &str,
    major: u32,
    platform: &PlatformArch,
) -> Result<String, I18nError> {
    match resolve_mirror_url(&state.http_client, mirror, major, platform).await {
        Ok(url) => Ok(url),
        Err(err) => {
            log::warn!("Java 镜像 {} 解析失败，回退官方源: {}", mirror, err);
            resolve_official_url(&state.http_client, major, platform).await
        }
    }
}

/// 查询 Adoptium 当前最新的 LTS 版本，失败时回退 Java 21。
/// 首次启动优先下载 LTS，保证国内镜像有包且长期稳定；
/// 其他特性版本可在设置里手动选择。
async fn latest_java_major(client: &reqwest::Client) -> u32 {
    let result = async {
        let response = client
            .get("https://api.adoptium.net/v3/info/available_releases")
            .send()
            .await
            .ok()?;
        let value: serde_json::Value = response.json().await.ok()?;
        value
            .get("most_recent_lts")
            .or_else(|| value.get("most_recent_feature_release"))
            .and_then(|v| v.as_u64())
            .map(|v| v as u32)
    }
    .await;

    result.unwrap_or(21)
}

/// 下载 Java 运行时并解压到启动器目录，返回解压后的 Java 可执行文件路径
pub async fn download_java(
    state: &AppState,
    app_handle: Option<&tauri::AppHandle>,
    major: u32,
    mirror: &str,
) -> Result<String, I18nError> {
    let platform = current_platform()?;

    let java_dir = state.launcher_dir.join("java");
    let downloads_dir = java_dir.join("downloads");
    let extract_dir = java_dir.join(format!("temurin-{}", major));

    std::fs::create_dir_all(&downloads_dir)
        .map_err(|e| i18n_err!("errors.file.createDirFailed", e))?;
    std::fs::create_dir_all(&extract_dir)
        .map_err(|e| i18n_err!("errors.file.createDirFailed", e))?;

    let download_url = resolve_download_url(state, mirror, major, &platform).await?;
    let file_name = download_url
        .split('/')
        .last()
        .filter(|name| name.contains('.'))
        .map(|name| name.split('?').next().unwrap_or(name).to_string())
        .unwrap_or_else(|| {
            format!(
                "OpenJDK{}-jdk_{}_{}.{}",
                major, platform.arch, platform.os, platform.ext
            )
        });
    let archive_path = downloads_dir.join(&file_name);

    emit_progress(app_handle, "settings.downloadingJava", 0, 100);

    let response = state
        .http_client
        .get(&download_url)
        .send()
        .await
        .map_err(|e| i18n_err!("errors.java.downloadFailed", e))?;

    if !response.status().is_success() {
        return Err(
            I18nError::new("errors.java.downloadFailed")
                .param("status", response.status().to_string()),
        );
    }

    let total = response.content_length().unwrap_or(0);

    // 流式下载并汇报进度
    let mut stream = response.bytes_stream();
    let mut downloaded: u64 = 0;
    let mut file = std::fs::File::create(&archive_path)
        .map_err(|e| i18n_err!("errors.java.downloadFailed", e))?;

    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| i18n_err!("errors.java.downloadFailed", e))?;
        std::io::Write::write_all(&mut file, &chunk)
            .map_err(|e| i18n_err!("errors.java.downloadFailed", e))?;
        downloaded += chunk.len() as u64;
        if total > 0 {
            let percent = (downloaded * 100 / total) as u32;
            emit_progress(app_handle, "settings.downloadingJava", percent, 100);
        }
    }
    drop(file);

    emit_progress(app_handle, "settings.downloadingJava", 100, 100);

    // 清理旧解压目录内容，避免版本混淆
    if extract_dir.exists() {
        let _ = std::fs::remove_dir_all(&extract_dir);
    }
    std::fs::create_dir_all(&extract_dir)
        .map_err(|e| i18n_err!("errors.file.createDirFailed", e))?;

    extract_archive(&archive_path, &extract_dir)
        .map_err(|e| i18n_err!("errors.java.extractFailed", e))?;

    // 压缩包解压完就删除，避免长期占用磁盘
    let _ = std::fs::remove_file(&archive_path);

    // 在解压目录中查找 java 可执行文件
    let java_exe = find_java_executable(&extract_dir).ok_or(i18n_err!("errors.java.notFound"))?;

    // 刷新 settings.java_paths
    refresh_java_paths(state, &java_exe)?;

    Ok(java_exe.to_string_lossy().to_string())
}

/// 读取启动器设置，失败时退回默认值
fn load_settings(state: &AppState) -> Settings {
    let settings_file = crate::utils::paths::get_settings_file(&state.launcher_dir);
    std::fs::read_to_string(settings_file)
        .ok()
        .and_then(|content| serde_json::from_str::<Settings>(&content).ok())
        .unwrap_or_default()
}

/// 确保存在可用的 Java：优先复用已安装且主版本匹配的运行时，缺失时自动下载。
/// - `version_id` 有值时按该 Minecraft 版本需要的 Java 主版本匹配
/// - `preferred_major` 用于指定主版本
/// - 两者都没有时下载官方最新 LTS
pub async fn ensure_java(
    state: &AppState,
    app_handle: Option<&tauri::AppHandle>,
    version_id: Option<&str>,
    preferred_major: Option<u32>,
) -> Result<String, I18nError> {
    let settings = load_settings(state);

    let required = match (version_id, preferred_major) {
        (Some(id), _) => crate::services::java::detector::required_java_major(id, &state.minecraft_dir),
        (None, Some(major)) => major,
        (None, None) => latest_java_major(&state.http_client).await,
    };

    let mut candidates = settings.java_paths.clone();
    candidates.extend(crate::services::java::detector::detect_java_runtimes());

    for path in candidates {
        let version =
            crate::services::java::detector::get_java_version(&PathBuf::from(&path))
                .unwrap_or_default();
        if crate::services::java::detector::parse_java_major_version(&version) == Some(required) {
            return Ok(path);
        }
    }

    let mirror = settings.java_mirror.clone();
    download_java(state, app_handle, required, &mirror).await
}

/// 解压 JDK 归档文件
fn extract_archive(archive_path: &Path, dest: &Path) -> Result<(), std::io::Error> {
    if archive_path.extension().and_then(|s| s.to_str()) == Some("zip")
        || archive_path.to_string_lossy().ends_with(".zip")
    {
        extract_zip(archive_path, dest)
    } else {
        extract_tar_gz(archive_path, dest)
    }
}

/// 解压 zip 文件
fn extract_zip(archive_path: &Path, dest: &Path) -> Result<(), std::io::Error> {
    let file = std::fs::File::open(archive_path)?;
    let reader = std::io::BufReader::new(file);
    let mut archive = zip::ZipArchive::new(reader)?;

    for i in 0..archive.len() {
        let mut file = archive.by_index(i)?;
        let name = file.name();
        let out_path = dest.join(name);

        if name.ends_with('/') {
            std::fs::create_dir_all(&out_path)?;
        } else {
            if let Some(parent) = out_path.parent() {
                std::fs::create_dir_all(parent)?;
            }
            let mut out_file = std::fs::File::create(&out_path)?;
            std::io::copy(&mut file, &mut out_file)?;
        }
    }

    Ok(())
}

/// 解压 tar.gz 文件
fn extract_tar_gz(archive_path: &Path, dest: &Path) -> Result<(), std::io::Error> {
    let file = std::fs::File::open(archive_path)?;
    let decoder = flate2::read::GzDecoder::new(file);
    let mut archive = tar::Archive::new(decoder);
    archive.unpack(dest)?;
    Ok(())
}

/// 在解压目录中查找 java 可执行文件（优先 javaw.exe，回退 java.exe/java）
fn find_java_executable(dir: &Path) -> Option<PathBuf> {
    let primary_name = if cfg!(target_os = "windows") {
        "javaw.exe"
    } else {
        "java"
    };
    let fallback_name = if cfg!(target_os = "windows") {
        "java.exe"
    } else {
        "java"
    };

    find_java_executable_recursive(dir, primary_name, fallback_name, 0)
}

fn find_java_executable_recursive(
    dir: &Path,
    primary_name: &str,
    fallback_name: &str,
    depth: usize,
) -> Option<PathBuf> {
    if depth > 3 {
        return None;
    }

    let mut fallback: Option<PathBuf> = None;

    if let Ok(entries) = std::fs::read_dir(dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                if let Some(found) =
                    find_java_executable_recursive(&path, primary_name, fallback_name, depth + 1)
                {
                    return Some(found);
                }
            } else if path.is_file() {
                let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
                if name.eq_ignore_ascii_case(primary_name) {
                    return Some(path);
                }
                if fallback.is_none() && name.eq_ignore_ascii_case(fallback_name) {
                    fallback = Some(path);
                }
            }
        }
    }

    fallback
}

/// 将新 Java 路径添加到 settings.java_paths 并保存
fn refresh_java_paths(state: &AppState, java_exe: &Path) -> Result<(), I18nError> {
    let settings_file = crate::utils::paths::get_settings_file(&state.launcher_dir);
    let mut settings: Settings = if settings_file.exists() {
        std::fs::read_to_string(&settings_file)
            .ok()
            .and_then(|content| serde_json::from_str(&content).ok())
            .unwrap_or_default()
    } else {
        Settings::default()
    };

    let path_str = java_exe.to_string_lossy().to_string();
    if !settings.java_paths.contains(&path_str) {
        settings.java_paths.push(path_str);
    }

    let content = serde_json::to_string_pretty(&settings)
        .map_err(|e| i18n_err!("errors.settings.serializeFailed", e))?;
    std::fs::write(&settings_file, content)
        .map_err(|e| i18n_err!("errors.settings.writeFileFailed", e))?;

    Ok(())
}

/// 发送下载进度事件到前端
fn emit_progress(
    app_handle: Option<&tauri::AppHandle>,
    status: &str,
    current: u32,
    total: u32,
) {
    let Some(app_handle) = app_handle else {
        return;
    };
    let _ = app_handle.emit(
        "download-progress",
        crate::models::version::DownloadProgress {
            id: format!("java-{}", status),
            task_type: "java_download".to_string(),
            total: total as u64,
            current: current as u64,
            status: status.to_string(),
            speed: None,
            stage: None,
        },
    );
}
