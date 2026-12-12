use crate::i18n::I18nError;
use crate::i18n_err;
use crate::models::settings::Settings;
use crate::state::app_state::AppState;
use crate::utils::paths;
use tauri::State;
use tauri_plugin_dialog::DialogExt;

/// 获取设置
#[tauri::command]
pub async fn get_settings(
    state: State<'_, AppState>,
) -> Result<Settings, I18nError> {
    let file_path = paths::get_settings_file(&state.launcher_dir);
    if !file_path.exists() {
        return Ok(Settings::default());
    }
    let content = std::fs::read_to_string(&file_path)
        .map_err(|e| i18n_err!("errors.settings.readFileFailed", e))?;
    let settings: Settings = serde_json::from_str(&content)
        .unwrap_or_default();
    Ok(settings)
}

/// 保存设置
#[tauri::command]
pub async fn save_settings(
    state: State<'_, AppState>,
    settings: Settings,
) -> Result<(), I18nError> {
    let file_path = paths::get_settings_file(&state.launcher_dir);
    let content = serde_json::to_string_pretty(&settings)
        .map_err(|e| i18n_err!("errors.settings.serializeFailed", e))?;
    std::fs::write(&file_path, content)
        .map_err(|e| i18n_err!("errors.settings.writeFileFailed", e))?;
    Ok(())
}

/// 读取图片文件为 data URL
///
/// 自定义壁纸通过 asset 协议加载时可能污染画布，导致取色和文字对比度取样失败。
/// 这里由后端直接读文件，前端转成图片后即可安全读取像素。
#[tauri::command]
pub fn read_image_data_url(path: &str) -> Result<String, I18nError> {
    let bytes = std::fs::read(path)
        .map_err(|e| i18n_err!("errors.settings.readFileFailed", e))?;
    let mime = match path
        .rsplit('.')
        .next()
        .unwrap_or("")
        .to_ascii_lowercase()
        .as_str()
    {
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "bmp" => "image/bmp",
        _ => "image/png",
    };
    use base64::Engine;
    let encoded = base64::engine::general_purpose::STANDARD.encode(&bytes);
    Ok(format!("data:{};base64,{}", mime, encoded))
}

/// 自动检测 Java 运行时，返回路径与版本信息，供前端展示
#[tauri::command]
pub async fn detect_java() -> Result<Vec<(String, String)>, I18nError> {
    Ok(crate::services::java::detector::detect_java_runtimes_with_version())
}

/// 为指定 Minecraft 版本选择最合适的 Java 运行时
#[tauri::command]
pub async fn select_java_for_version(
    state: State<'_, AppState>,
    version_id: String,
) -> Result<(String, String), I18nError> {
    let settings_file = paths::get_settings_file(&state.launcher_dir);
    let java_paths = if settings_file.exists() {
        std::fs::read_to_string(&settings_file)
            .ok()
            .and_then(|content| serde_json::from_str::<crate::models::settings::Settings>(&content).ok())
            .map(|s| s.java_paths)
            .unwrap_or_default()
    } else {
        Vec::new()
    };

    Ok(crate::services::java::detector::select_java_for_version(
        &version_id,
        &state.minecraft_dir,
        &java_paths,
    ))
}

/// 自动下载并安装指定主版本的 Java 运行时
/// `mirror` 为空时使用设置里保存的 Java 镜像（默认清华大学）
#[tauri::command]
pub async fn download_java(
    state: State<'_, AppState>,
    app_handle: tauri::AppHandle,
    major: u32,
    mirror: Option<String>,
) -> Result<String, I18nError> {
    let mirror = mirror.unwrap_or_else(|| {
        let settings_file = paths::get_settings_file(&state.launcher_dir);
        std::fs::read_to_string(&settings_file)
            .ok()
            .and_then(|content| serde_json::from_str::<Settings>(&content).ok())
            .map(|s| s.java_mirror)
            .filter(|m| !m.trim().is_empty())
            .unwrap_or_else(|| "tsinghua".to_string())
    });

    crate::services::java::downloader::download_java(&state, Some(&app_handle), major, &mirror).await
}

/// 确保运行环境里有可用的 Java：没有就自动下载，返回可执行文件路径
#[tauri::command]
pub async fn ensure_java_runtime(
    state: State<'_, AppState>,
    app_handle: tauri::AppHandle,
    preferred_major: Option<u32>,
) -> Result<String, I18nError> {
    crate::services::java::downloader::ensure_java(
        &state,
        Some(&app_handle),
        None,
        preferred_major,
    )
    .await
}

/// 可下载的 Java 版本列表（来自 Adoptium 官方发布信息）
#[derive(serde::Serialize)]
pub struct JavaReleases {
    pub releases: Vec<u32>,
    pub latest_lts: u32,
    pub latest_feature: u32,
}

/// 获取 Adoptium 当前可用的 Java 主版本，避免界面上写死版本号
#[tauri::command]
pub async fn get_java_releases(state: State<'_, AppState>) -> Result<JavaReleases, I18nError> {
    let fallback = || JavaReleases {
        releases: vec![8, 11, 17, 21, 25],
        latest_lts: 21,
        latest_feature: 25,
    };

    let response = match state
        .http_client
        .get("https://api.adoptium.net/v3/info/available_releases")
        .send()
        .await
    {
        Ok(response) => response,
        Err(_) => return Ok(fallback()),
    };

    if !response.status().is_success() {
        return Ok(fallback());
    }

    let value: serde_json::Value = match response.json().await {
        Ok(value) => value,
        Err(_) => return Ok(fallback()),
    };

    let mut releases: Vec<u32> = value
        .get("available_releases")
        .and_then(|item| item.as_array())
        .map(|items| {
            items
                .iter()
                .filter_map(|item| item.as_u64())
                .map(|item| item as u32)
                .filter(|item| *item >= 8)
                .collect()
        })
        .unwrap_or_default();
    releases.sort_unstable();
    releases.dedup();

    let latest_lts = value
        .get("most_recent_lts")
        .and_then(|item| item.as_u64())
        .map(|item| item as u32)
        .unwrap_or(21);
    let latest_feature = value
        .get("most_recent_feature_release")
        .or_else(|| value.get("most_recent"))
        .and_then(|item| item.as_u64())
        .map(|item| item as u32)
        .unwrap_or_else(|| releases.last().copied().unwrap_or(25));

    if releases.is_empty() {
        return Ok(fallback());
    }

    Ok(JavaReleases {
        releases,
        latest_lts,
        latest_feature,
    })
}

/// 运行环境检测结果
#[derive(serde::Serialize)]
pub struct WebviewStatus {
    pub installed: bool,
    pub version: Option<String>,
}

/// 检测 WebView2 运行时是否已安装（Windows 读取 EdgeUpdate 注册表）
#[tauri::command]
pub async fn check_webview2() -> Result<WebviewStatus, I18nError> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;

        let keys = [
            r"HKEY_LOCAL_MACHINE\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}",
            r"HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}",
            r"HKEY_CURRENT_USER\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}",
        ];

        for key in keys {
            let output = std::process::Command::new("reg")
                .args(["query", key, "/v", "pv"])
                .creation_flags(CREATE_NO_WINDOW)
                .output();
            let Ok(output) = output else {
                continue;
            };
            if !output.status.success() {
                continue;
            }
            let text = String::from_utf8_lossy(&output.stdout);
            if let Some(line) = text.lines().find(|line| line.contains("REG_SZ")) {
                let version = line
                    .split("REG_SZ")
                    .nth(1)
                    .map(str::trim)
                    .filter(|v| !v.is_empty())
                    .map(str::to_string);
                return Ok(WebviewStatus {
                    installed: true,
                    version,
                });
            }
        }

        Ok(WebviewStatus {
            installed: false,
            version: None,
        })
    }
    #[cfg(not(target_os = "windows"))]
    {
        Ok(WebviewStatus {
            installed: true,
            version: None,
        })
    }
}

/// 获取指定 Java 可执行文件的版本号
#[tauri::command]
pub async fn get_java_version(java_path: String) -> Result<String, I18nError> {
    let version = crate::services::java::detector::get_java_version(&std::path::PathBuf::from(&java_path))
        .unwrap_or_default();
    Ok(version)
}

/// 自定义壁纸库目录
fn custom_wallpaper_dir(launcher_dir: &std::path::Path) -> std::path::PathBuf {
    launcher_dir.join("img").join("backgrounds")
}

/// 壁纸库最多保留的张数，避免长期使用后无限堆积
const MAX_CUSTOM_WALLPAPERS: usize = 24;

/// 超出上限时删除最旧的壁纸（保留刚导入的那张）
fn prune_custom_wallpapers(dir: &std::path::Path, keep: &std::path::Path, max: usize) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    let mut items: Vec<(std::time::SystemTime, std::path::PathBuf)> = entries
        .flatten()
        .filter_map(|entry| {
            let path = entry.path();
            if !path.is_file() {
                return None;
            }
            let modified = entry.metadata().ok()?.modified().ok()?;
            Some((modified, path))
        })
        .collect();
    if items.len() <= max {
        return;
    }
    items.sort_by_key(|(time, _)| *time);
    for (_, path) in items.iter().take(items.len() - max) {
        if path != keep {
            let _ = std::fs::remove_file(path);
        }
    }
}

/// 导入一张自定义壁纸到壁纸库
///
/// 按内容哈希去重：重复导入同一张图不会新增文件；
/// 库内最多保留 24 张，超出的旧图会被清理，既方便切换也不会无限增长。
#[tauri::command]
pub async fn import_custom_wallpaper(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<Option<String>, I18nError> {
    let (tx, rx) = tokio::sync::oneshot::channel::<Option<String>>();
    let tx = std::sync::Mutex::new(Some(tx));

    app.dialog()
        .file()
        .add_filter("Images", &["png", "jpg", "jpeg", "webp", "gif", "bmp"])
        .pick_file(move |file_path| {
            if let Ok(mut lock) = tx.lock() {
                if let Some(sender) = lock.take() {
                    let path_str = file_path.map(|p| p.to_string());
                    let _ = sender.send(path_str);
                }
            }
        });

    let path_opt = rx
        .await
        .map_err(|_| i18n_err!("errors.settings.readFileFailed", "dialog closed"))?;

    let src_path = match path_opt {
        Some(path) => std::path::PathBuf::from(path),
        None => return Ok(None),
    };
    if !src_path.is_file() {
        return Ok(None);
    }

    let bytes = std::fs::read(&src_path)
        .map_err(|e| i18n_err!("errors.settings.readFileFailed", e))?;

    let dir = custom_wallpaper_dir(&state.launcher_dir);
    std::fs::create_dir_all(&dir)
        .map_err(|e| i18n_err!("errors.settings.createDirFailed", e))?;

    let ext = match src_path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("png")
        .to_ascii_lowercase()
        .as_str()
    {
        "jpg" | "jpeg" => "jpg",
        "webp" => "webp",
        "gif" => "gif",
        "bmp" => "bmp",
        other => {
            let _ = other;
            "png"
        }
    };

    let hash = format!("{:x}", md5::compute(&bytes));
    let dest_path = dir.join(format!("{}.{}", hash, ext));
    if !dest_path.exists() {
        std::fs::write(&dest_path, &bytes)
            .map_err(|e| i18n_err!("errors.settings.writeFileFailed", e))?;
    }

    prune_custom_wallpapers(&dir, &dest_path, MAX_CUSTOM_WALLPAPERS);

    Ok(Some(dest_path.to_string_lossy().to_string()))
}

/// 列出壁纸库中已导入的自定义壁纸（按导入时间倒序）
#[tauri::command]
pub fn list_custom_wallpapers(state: State<'_, AppState>) -> Result<Vec<String>, I18nError> {
    let dir = custom_wallpaper_dir(&state.launcher_dir);
    let mut items: Vec<(u128, String)> = Vec::new();
    if let Ok(entries) = std::fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let modified = entry
                .metadata()
                .ok()
                .and_then(|meta| meta.modified().ok())
                .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|duration| duration.as_millis())
                .unwrap_or(0);
            items.push((modified, path.to_string_lossy().to_string()));
        }
    }
    items.sort_by(|a, b| b.0.cmp(&a.0));
    Ok(items.into_iter().map(|(_, path)| path).collect())
}

/// 删除壁纸库中的一张自定义壁纸
#[tauri::command]
pub fn delete_custom_wallpaper(
    state: State<'_, AppState>,
    path: String,
) -> Result<(), I18nError> {
    let dir = custom_wallpaper_dir(&state.launcher_dir);
    let target = std::path::PathBuf::from(&path);
    // 只允许删除壁纸库目录内的文件，避免越界删除
    if target.parent() != Some(dir.as_path()) {
        return Err(i18n_err!("errors.settings.readFileFailed", path));
    }
    std::fs::remove_file(&target)
        .map_err(|e| i18n_err!("errors.settings.readFileFailed", e))?;
    Ok(())
}