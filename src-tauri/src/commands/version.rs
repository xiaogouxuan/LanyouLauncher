use crate::i18n::I18nError;
use crate::i18n_err;
use crate::models::settings::DownloadSource;
use crate::models::version::{LoaderType, LoaderVersionInfo, VersionInfo, VersionType};
use crate::state::app_state::AppState;
use chrono::Datelike;
use std::fs;
use std::io::{Seek, Write};
use std::path::Path;
use tauri::State;
use tauri_plugin_dialog::DialogExt;
use zip::write::FileOptions;
use zip::CompressionMethod;
use zip::ZipWriter;

/// 已知的 Minecraft 愚人节版本 ID（参考 PCL-CE 与 HMCL）
const APRIL_FOOLS_IDS: &[&str] = &[
    "2.0_blue", "2.0_red", "2.0_purple", "2point0_blue", "2point0_red", "2point0_purple", "2.0",
    "20w14infinite", "20w14∞",
    "3d shareware v1.34", "1.rv-pre1", "15w14a", "22w13oneblockatatime",
    "23w13a_or_b", "24w14potato", "25w14craftmine", "26w14a",
];

/// 根据版本 ID 判断是否为已知的愚人节版本
fn is_known_april_fools(id: &str) -> bool {
    let lower = id.to_lowercase();
    APRIL_FOOLS_IDS.iter().any(|&known| lower == known.to_lowercase())
}

/// 规范化版本 ID：将 "2point0_*" 替换为 "2.0_*"
fn normalize_version_id(id: &str) -> String {
    if id.to_lowercase().starts_with("2point0") {
        id.to_lowercase().replace("2point0", "2.0")
    } else {
        id.to_string()
    }
}

/// 根据 version.json 内容判断 Mod 加载器类型
fn detect_loader_from_json(json: &serde_json::Value) -> Option<LoaderType> {
    let main_class = json.get("mainClass").and_then(|v| v.as_str()).unwrap_or("");
    let has_library = |prefix: &str| {
        json.get("libraries")
            .and_then(|v| v.as_array())
            .map(|libraries| {
                libraries.iter().any(|library| {
                    library
                        .get("name")
                        .and_then(|v| v.as_str())
                        .map(|name| name.starts_with(prefix))
                        .unwrap_or(false)
                })
            })
            .unwrap_or(false)
    };

    if main_class.contains("fabricmc") || has_library("net.fabricmc:") {
        return Some(LoaderType::Fabric);
    }
    if main_class.contains("quiltmc") || has_library("org.quiltmc:") {
        return Some(LoaderType::Quilt);
    }
    // NeoForge 必须先于 Forge 判断，避免 "forge" 前缀误判
    if main_class.contains("neoforge") || has_library("net.neoforged") {
        return Some(LoaderType::NeoForge);
    }
    // 新版 Forge 的 mainClass 是 BootstrapLauncher / ModLauncher，需要结合依赖库判断
    if main_class.contains("forge")
        || main_class.contains("modlauncher")
        || has_library("net.minecraftforge:")
        || has_library("net.minecraft:launchwrapper")
    {
        return Some(LoaderType::Forge);
    }

    None
}

/// 判断发布日期是否在愚人节（参考 PCL-CE，将 UTC 时间加 2 小时后判断）
fn is_april_fools_by_date(release_time: &str) -> bool {
    chrono::DateTime::parse_from_rfc3339(release_time)
        .ok()
        .map(|dt| dt.with_timezone(&chrono::Utc) + chrono::Duration::hours(2))
        .is_some_and(|dt| dt.month() == 4 && dt.day() == 1)
}

/// 获取愚人节版本的 lore 翻译键
fn get_april_fools_lore(id: &str) -> Option<String> {
    let lower = id.to_lowercase();
    let key = if lower.starts_with("2.0") {
        "version.lore.aprilFools.2013"
    } else if lower == "15w14a" {
        "version.lore.aprilFools.2015"
    } else if lower == "1.rv-pre1" {
        "version.lore.aprilFools.2016"
    } else if lower == "3d shareware v1.34" {
        "version.lore.aprilFools.2019"
    } else if lower.starts_with("20w14inf") || lower == "20w14∞" {
        "version.lore.aprilFools.2020"
    } else if lower == "22w13oneblockatatime" {
        "version.lore.aprilFools.2022"
    } else if lower == "23w13a_or_b" {
        "version.lore.aprilFools.2023"
    } else if lower == "24w14potato" {
        "version.lore.aprilFools.2024"
    } else if lower == "25w14craftmine" {
        "version.lore.aprilFools.2025"
    } else if lower == "26w14a" {
        "version.lore.aprilFools.2026"
    } else {
        return None;
    };
    Some(key.to_string())
}

/// 分类结果
struct ClassifiedVersion {
    id: String,
    version_type: VersionType,
    lore: Option<String>,
}

/// 判断版本 ID 是否为预发布版
fn is_pre_release(id_lower: &str) -> bool {
    id_lower.contains("-pre") || id_lower.contains(" pre-release")
}

/// 判断版本 ID 是否为发布候选版
fn is_release_candidate(id_lower: &str) -> bool {
    id_lower.contains("-rc")
        || id_lower.contains(" release candidate ")
        || id_lower.contains(" release candidate")
}

/// 判断版本 ID 是否为反混淆版
fn is_unobfuscated(id_lower: &str) -> bool {
    id_lower.ends_with("_unobfuscated") || id_lower.ends_with(" unobfuscated")
}

/// 将 Mojang 版本清单类型分类为内部版本类型
///
/// 参考 PCL-CE 与 HMCL 的处理：
/// - 已知的愚人节版本 ID 归为 AprilFools
/// - 发布日期在 4 月 1 日的快照也归为 AprilFools
/// - 以 "1." 开头且不含 combat/rc/experimental/pre 的快照/待发布版会被 Mojang 误标，修正为 Release
/// - "old_beta"/"old_alpha" 归为 OldBeta/OldAlpha
/// - 包含 -pre / Pre-Release 的归为 PreRelease
/// - 包含 -rc / Release Candidate 的归为 ReleaseCandidate
/// - 后缀 _unobfuscated / Unobfuscated 的归为 Unobfuscated
fn classify_version(version_type: &str, id: &str, release_time: &str) -> ClassifiedVersion {
    let normalized_id = normalize_version_id(id);
    let id_lower = normalized_id.to_lowercase();

    // 已知愚人节版本
    if is_known_april_fools(&normalized_id) {
        return ClassifiedVersion {
            id: normalized_id,
            version_type: VersionType::AprilFools,
            lore: get_april_fools_lore(&id_lower),
        };
    }

    let base_type = match version_type {
        "release" => VersionType::Release,
        "snapshot" | "pending" => {
            // 先识别特殊后缀
            if is_unobfuscated(&id_lower) {
                VersionType::Unobfuscated
            } else if is_release_candidate(&id_lower) {
                VersionType::ReleaseCandidate
            } else if is_pre_release(&id_lower) {
                VersionType::PreRelease
            } else if id_lower.starts_with("1.")
                && !id_lower.contains("combat")
                && !id_lower.contains("rc")
                && !id_lower.contains("experimental")
                && id_lower != "1.2"
                && !id_lower.contains("pre")
            {
                // 修正 Mojang 对 1.x 快照的误分类
                VersionType::Release
            } else {
                VersionType::Snapshot
            }
        }
        "old_beta" => VersionType::OldBeta,
        "old_alpha" => VersionType::OldAlpha,
        "special" => VersionType::AprilFools,
        _ => VersionType::Snapshot,
    };

    // 快照/待发布版在 4 月 1 日发布的也视为愚人节版本
    let (final_type, lore) = if matches!(
        base_type,
        VersionType::Snapshot | VersionType::Pending | VersionType::PreRelease | VersionType::ReleaseCandidate | VersionType::Unobfuscated
    ) && is_april_fools_by_date(release_time)
    {
        (VersionType::AprilFools, get_april_fools_lore(&id_lower))
    } else {
        (base_type, None)
    };

    ClassifiedVersion {
        id: normalized_id,
        version_type: final_type,
        lore,
    }
}

/// 获取版本清单（远程版本列表）
#[tauri::command]
pub async fn get_manifest(
    state: State<'_, AppState>,
    download_source: DownloadSource,
) -> Result<Vec<VersionInfo>, I18nError> {
    let manifest = crate::services::version::manifest::fetch_manifest(&state, &download_source).await?;
    let versions = manifest.versions.into_iter().map(|v| {
        let classified = classify_version(&v.version_type, &v.id, &v.release_time);
        VersionInfo {
            id: classified.id,
            version_type: classified.version_type,
            release_time: v.release_time,
            loader: None,
            install_time: None,
            is_isolated: false,
            game_dir: None,
            java_path: None,
            lore: classified.lore,
            loader_history: std::collections::HashMap::new(),
        }
    }).collect();
    Ok(versions)
}

/// 获取已安装版本列表
#[tauri::command]
pub async fn get_installed_versions(
    state: State<'_, AppState>,
) -> Result<Vec<VersionInfo>, I18nError> {
    let versions_dir = crate::utils::paths::get_versions_dir(&state.minecraft_dir);
    if !versions_dir.exists() {
        return Ok(Vec::new());
    }

    let mut versions = Vec::new();
    if let Ok(entries) = std::fs::read_dir(&versions_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                let dir_name = path
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or("unknown")
                    .to_string();
                let version_json = path.join(format!("{}.json", dir_name));
                if version_json.exists() {
                    // 读取 version.json 获取真实版本类型、发布时间、加载器类型
                    let parsed_json = std::fs::read_to_string(&version_json)
                        .ok()
                        .and_then(|content| serde_json::from_str::<serde_json::Value>(&content).ok());

                    // 加载器派生版本不再隐藏：HMCL/PCL 的整合包实例本身就是带
                    // inheritsFrom 的加载器版本，隐藏后用户就无法直接启动它们。
                    // 启动时会自动合并父版本，原版与加载器版本都能正常使用。

                    let (version_type, release_time, lore, loader) = parsed_json
                        .map(|json| {
                            let vtype = json.get("type").and_then(|t| t.as_str()).unwrap_or("release");
                            let rtime = json.get("releaseTime").and_then(|t| t.as_str()).unwrap_or("").to_string();
                            let classified = classify_version(vtype, &dir_name, &rtime);
                            let loader = detect_loader_from_json(&json);
                            (classified.version_type, rtime, classified.lore, loader)
                        })
                        .unwrap_or((VersionType::Release, String::new(), None, None));

                    // 读取 metadata 获取安装时间
                    let install_time = std::fs::metadata(&version_json)
                        .ok()
                        .and_then(|metadata| metadata.modified().ok())
                        .and_then(|modified| {
                            modified
                                .duration_since(std::time::UNIX_EPOCH)
                                .map(|d| d.as_millis() as i64)
                                .ok()
                        });

                    // 读取启动器元数据（版本隔离、自定义游戏目录）
                    let meta = crate::services::version::meta::effective_meta(&state.minecraft_dir, &dir_name);
                    let loader_history = meta.loader_history.clone();

                    // 游戏目录：隔离版本使用本体实例目录（兼容 HMCL/PCL 布局），
                    // 共享目录的版本返回 None，由启动参数使用默认 .minecraft
                    let resolved_dir = crate::services::version::meta::resolve_version_game_dir(
                        &state.minecraft_dir,
                        &dir_name,
                    );
                    let game_dir = if resolved_dir == state.minecraft_dir {
                        None
                    } else {
                        Some(resolved_dir.to_string_lossy().to_string())
                    };

                    let java_path = if meta.java_path.is_empty() {
                        None
                    } else {
                        Some(meta.java_path.clone())
                    };

                    versions.push(VersionInfo {
                        id: dir_name,
                        version_type,
                        release_time,
                        loader,
                        install_time,
                        is_isolated: meta.is_isolated,
                        game_dir,
                        java_path,
                        lore,
                        loader_history,
                    });
                }
            }
        }
    }

    Ok(versions)
}

/// 下载版本
#[tauri::command]
pub async fn download_version(
    state: State<'_, AppState>,
    app_handle: tauri::AppHandle,
    version_id: String,
    download_source: DownloadSource,
) -> Result<(), I18nError> {
    crate::services::version::download::download_version(
        &state,
        &version_id,
        &state.minecraft_dir,
        &app_handle,
        &download_source,
    )
    .await
}

/// 取消正在进行的版本下载
#[tauri::command]
pub async fn cancel_version_download(
    state: State<'_, AppState>,
    version_id: String,
) -> Result<bool, I18nError> {
    Ok(state.cancel_download(&version_id))
}

/// 获取指定 Minecraft 版本可用的加载器版本列表
#[tauri::command]
pub async fn get_loader_versions(
    state: State<'_, AppState>,
    version_id: String,
    loader: String,
) -> Result<Vec<LoaderVersionInfo>, I18nError> {
    let loader_type = parse_loader_type(&loader)?;

    crate::services::version::loader::get_loader_versions(
        &state,
        &version_id,
        &loader_type,
    )
    .await
}

/// 安装 Mod 加载器
#[tauri::command]
pub async fn install_loader(
    state: State<'_, AppState>,
    version_id: String,
    loader: String,
    loader_version: Option<String>,
) -> Result<(), I18nError> {
    let loader_type = parse_loader_type(&loader)?;

    // 删除该加载器在此 Minecraft 版本上已生成的旧版本目录
    crate::services::version::loader::remove_existing_loader_versions(
        &state.minecraft_dir,
        &version_id,
        &loader_type,
    )?;

    let installed_version = crate::services::version::loader::install_loader(
        &state,
        &version_id,
        &loader_type,
        loader_version.as_deref(),
        &state.minecraft_dir,
    )
    .await?;

    // 记录加载器版本历史到版本元数据
    let mut meta = crate::services::version::meta::read_version_meta(&state.minecraft_dir, &version_id);
    meta.loader_history.insert(loader_type.clone(), installed_version);
    crate::services::version::meta::save_version_meta(&state.minecraft_dir, &version_id, &meta)
        .map_err(|e| i18n_err!("errors.settings.writeFileFailed", e))?;

    Ok(())
}

/// 在文件管理器中打开版本目录
#[tauri::command]
pub async fn open_version_dir(
    state: State<'_, AppState>,
    version_id: String,
) -> Result<(), I18nError> {
    let version_dir = crate::utils::paths::get_versions_dir(&state.minecraft_dir).join(&version_id);
    if !version_dir.exists() {
        return Err(i18n_err!("errors.version.notFound", version_id));
    }
    open::that(&version_dir).map_err(|e| i18n_err!("errors.system.openPathFailed", e))
}

/// 从版本目录名推断加载器版本号
/// 例：fabric-loader-0.15.11-1.20.1 / 1.20.1-forge-47.2.0
fn loader_version_from_id(version_id: &str, loader: &LoaderType) -> Option<String> {
    match loader {
        LoaderType::Fabric => version_id
            .strip_prefix("fabric-loader-")
            .and_then(|rest| rest.split_once('-'))
            .map(|(version, _)| version.to_string()),
        LoaderType::Quilt => version_id
            .strip_prefix("quilt-loader-")
            .and_then(|rest| rest.split_once('-'))
            .map(|(version, _)| version.to_string()),
        LoaderType::Forge => version_id
            .split_once("-forge-")
            .map(|(_, version)| version.to_string()),
        LoaderType::NeoForge => version_id
            .split_once("-neoforge-")
            .map(|(_, version)| version.to_string()),
    }
}

fn parse_loader_type(loader: &str) -> Result<LoaderType, I18nError> {    match loader {
        "Forge" => Ok(LoaderType::Forge),
        "Fabric" => Ok(LoaderType::Fabric),
        "NeoForge" => Ok(LoaderType::NeoForge),
        "Quilt" => Ok(LoaderType::Quilt),
        _ => Err(i18n_err!("errors.version.unknownLoader", loader)),
    }
}

/// 删除版本
#[tauri::command]
pub async fn delete_version(
    state: State<'_, AppState>,
    version_id: String,
) -> Result<(), I18nError> {
    let versions_dir = crate::utils::paths::get_versions_dir(&state.minecraft_dir);
    let version_dir = versions_dir.join(&version_id);

    if !version_dir.exists() {
        return Err(i18n_err!("errors.version.notFound", version_id));
    }

    std::fs::remove_dir_all(&version_dir)
        .map_err(|e| i18n_err!("errors.version.deleteFailed", e))?;

    Ok(())
}

/// 清除版本的自定义游戏目录
#[tauri::command]
pub async fn clear_version_game_dir(
    state: State<'_, AppState>,
    version_id: String,
) -> Result<(), I18nError> {
    let versions_dir = crate::utils::paths::get_versions_dir(&state.minecraft_dir);
    if !versions_dir.join(&version_id).exists() {
        return Err(i18n_err!("errors.version.notFound", version_id));
    }

    let mut meta = crate::services::version::meta::read_version_meta(&state.minecraft_dir, &version_id);
    meta.game_dir = String::new();
    crate::services::version::meta::save_version_meta(&state.minecraft_dir, &version_id, &meta)
        .map_err(|e| i18n_err!("errors.settings.writeFileFailed", e))?;

    Ok(())
}

/// 选择版本独立 Java 可执行文件
#[tauri::command]
pub async fn select_version_java(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    version_id: String,
) -> Result<Option<String>, I18nError> {
    let versions_dir = crate::utils::paths::get_versions_dir(&state.minecraft_dir);
    if !versions_dir.join(&version_id).exists() {
        return Err(i18n_err!("errors.version.notFound", version_id));
    }

    let (tx, rx) = tokio::sync::oneshot::channel::<Option<String>>();
    let tx = std::sync::Mutex::new(Some(tx));

    app.dialog()
        .file()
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

    if let Some(ref path) = path_opt {
        if !Path::new(path).is_file() {
            return Ok(None);
        }

        let mut meta = crate::services::version::meta::read_version_meta(&state.minecraft_dir, &version_id);
        meta.java_path = path.clone();
        crate::services::version::meta::save_version_meta(&state.minecraft_dir, &version_id, &meta)
            .map_err(|e| i18n_err!("errors.settings.writeFileFailed", e))?;
    }

    Ok(path_opt)
}

/// 清除版本独立 Java 设置，恢复使用全局自动选择
#[tauri::command]
pub async fn clear_version_java(
    state: State<'_, AppState>,
    version_id: String,
) -> Result<(), I18nError> {
    let versions_dir = crate::utils::paths::get_versions_dir(&state.minecraft_dir);
    if !versions_dir.join(&version_id).exists() {
        return Err(i18n_err!("errors.version.notFound", version_id));
    }

    let mut meta = crate::services::version::meta::read_version_meta(&state.minecraft_dir, &version_id);
    meta.java_path = String::new();
    crate::services::version::meta::save_version_meta(&state.minecraft_dir, &version_id, &meta)
        .map_err(|e| i18n_err!("errors.settings.writeFileFailed", e))?;

    Ok(())
}

/// 切换版本隔离状态
///
/// 未单独设置过的版本沿用全局默认；这里切换后写入单独设置，
/// 之后就不再受全局开关影响。
#[tauri::command]
pub async fn toggle_version_isolation(
    state: State<'_, AppState>,
    version_id: String,
) -> Result<(), I18nError> {
    let versions_dir = crate::utils::paths::get_versions_dir(&state.minecraft_dir);
    let version_dir = versions_dir.join(&version_id);
    if !version_dir.exists() {
        return Err(i18n_err!("errors.version.notFound", version_id));
    }

    // 隔离状态记录在本体版本上，加载器子版本跟着本体走
    let base_id = crate::services::version::meta::base_version_id(&state.minecraft_dir, &version_id);
    let mut meta = crate::services::version::meta::read_version_meta(&state.minecraft_dir, &base_id);
    let current = crate::services::version::meta::effective_is_isolated(&state.minecraft_dir, &base_id);

    meta.is_isolated = !current;
    meta.isolation_override = true;

    // 启用隔离时确保隔离目录存在
    if meta.is_isolated && meta.game_dir.is_empty() {
        let isolation_dir =
            crate::utils::paths::get_version_isolation_dir(&state.minecraft_dir, &base_id);
        std::fs::create_dir_all(&isolation_dir)
            .map_err(|e| i18n_err!("errors.launch.startProcessFailed", e))?;
    }

    crate::services::version::meta::save_version_meta(&state.minecraft_dir, &base_id, &meta)
        .map_err(|e| i18n_err!("errors.settings.writeFileFailed", e))?;

    Ok(())
}

/// 选择版本的自定义游戏目录
#[tauri::command]
pub async fn select_version_game_dir(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    version_id: String,
) -> Result<Option<String>, I18nError> {
    let versions_dir = crate::utils::paths::get_versions_dir(&state.minecraft_dir);
    if !versions_dir.join(&version_id).exists() {
        return Err(i18n_err!("errors.version.notFound", version_id));
    }

    let (tx, rx) = tokio::sync::oneshot::channel::<Option<String>>();
    let tx = std::sync::Mutex::new(Some(tx));

    app.dialog()
        .file()
        .pick_folder(move |folder_path| {
            if let Ok(mut lock) = tx.lock() {
                if let Some(sender) = lock.take() {
                    let path_str = folder_path.map(|p| p.to_string());
                    let _ = sender.send(path_str);
                }
            }
        });

    let path_opt = rx
        .await
        .map_err(|_| i18n_err!("errors.settings.readFileFailed", "dialog closed"))?;

    if let Some(ref path) = path_opt {
        if !Path::new(path).is_dir() {
            return Ok(None);
        }

        let mut meta = crate::services::version::meta::read_version_meta(&state.minecraft_dir, &version_id);
        meta.game_dir = path.clone();
        // 设置自定义目录时自动启用隔离，且视为用户单独指定
        meta.is_isolated = true;
        meta.isolation_override = true;
        crate::services::version::meta::save_version_meta(&state.minecraft_dir, &version_id, &meta)
            .map_err(|e| i18n_err!("errors.settings.writeFileFailed", e))?;
    }

    Ok(path_opt)
}

fn version_export_key(key: &str) -> Option<&'static str> {
    match key {
        "manifest" => Some("manifest.json"),
        "versionJson" => Some("version.json"),
        "assets" => Some("assets"),
        "libraries" => Some("libraries"),
        "mods" => Some("mods"),
        "saves" => Some("saves"),
        "options" => Some("options.txt"),
        "resourcepacks" => Some("resourcepacks"),
        "shaderpacks" => Some("shaderpacks"),
        "config" => Some("config"),
        _ => None,
    }
}

fn should_export_file(relative: &Path, key: &str) -> bool {
    match key {
        "versionJson" => relative.extension().and_then(|ext| ext.to_str()) == Some("json"),
        "options" => relative.file_name().and_then(|name| name.to_str()) == Some("options.txt"),
        // manifest 在主循环中单独处理，不通过目录扫描导出
        "manifest" => false,
        _ => false,
    }
}

fn add_directory_to_zip<W: Write + Seek>(
    zip: &mut ZipWriter<W>,
    directory: &Path,
    base: &Path,
    root_name: &str,
) -> Result<(), std::io::Error> {
    let options: FileOptions<'_, ()> = FileOptions::default().compression_method(CompressionMethod::Deflated);
    for entry in fs::read_dir(directory)? {
        let entry = entry?;
        let path = entry.path();
        let relative = path.strip_prefix(base).unwrap_or(&path);
        let entry_name = format!("{}/{}", root_name, relative.to_string_lossy().replace('\\', "/"));
        if path.is_dir() {
            zip.add_directory(format!("{}/", entry_name), options)?;
            add_directory_to_zip(zip, &path, base, root_name)?;
        } else {
            zip.start_file(entry_name, options)?;
            let mut file = fs::File::open(&path)?;
            std::io::copy(&mut file, zip)?;
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn export_version_pack(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    version_id: String,
    options: Vec<serde_json::Value>,
) -> Result<Option<String>, I18nError> {
    use crate::services::version::meta::resolve_version_game_dir;

    let versions_dir = crate::utils::paths::get_versions_dir(&state.minecraft_dir);
    let version_dir = versions_dir.join(&version_id);
    if !version_dir.exists() {
        return Err(i18n_err!("errors.version.notFound", version_id));
    }

    let selected_keys: Vec<String> = options
        .into_iter()
        .filter_map(|option| option.get("key").and_then(|v| v.as_str()).map(|s| s.to_string()))
        .collect();
    if selected_keys.is_empty() {
        return Ok(None);
    }

    let (tx, rx) = tokio::sync::oneshot::channel::<Option<String>>();
    let tx = std::sync::Mutex::new(Some(tx));
    let default_name = format!("{}.zip", version_id);

    app.dialog().file().set_file_name(&default_name).save_file(move |path| {
        if let Ok(mut lock) = tx.lock() {
            if let Some(sender) = lock.take() {
                let _ = sender.send(path.map(|p| p.to_string()));
            }
        }
    });

    let export_path = rx
        .await
        .map_err(|_| i18n_err!("errors.settings.readFileFailed", "dialog closed"))?;
    let Some(export_path) = export_path else {
        return Ok(None);
    };

    let meta = crate::services::version::meta::effective_meta(&state.minecraft_dir, &version_id);
    let game_dir = resolve_version_game_dir(&state.minecraft_dir, &version_id);

    // 解析继承链，得到真正的原版版本号与加载器版本，
    // 这样导出的整合包在其它机器上导入时能自动补齐正确的基础版本
    let chain = crate::services::version::resolve::load_version_chain(&state.minecraft_dir, &version_id)
        .unwrap_or_else(|_| vec![version_id.clone()]);
    let base_version = chain.last().cloned().unwrap_or_else(|| version_id.clone());

    let loader = fs::read_to_string(version_dir.join(format!("{}.json", version_id)))
        .ok()
        .and_then(|content| serde_json::from_str::<serde_json::Value>(&content).ok())
        .and_then(|value| detect_loader_from_json(&value));

    let mut manifest = serde_json::json!({
        "format": 2,
        "launcher": "LanyouLauncher",
        "name": version_id,
        "versionId": version_id,
        "baseVersion": base_version,
        "gameVersion": base_version,
        "contents": selected_keys,
        "isolated": meta.is_isolated,
        "gameDir": meta.game_dir,
    });

    if let Some(loader) = &loader {
        manifest["loader"] = serde_json::Value::String(format!("{:?}", loader));
        if let Some(loader_version) = meta
            .loader_history
            .get(loader)
            .cloned()
            .or_else(|| loader_version_from_id(&version_id, loader))
        {
            manifest["loaderVersion"] = serde_json::Value::String(loader_version);
        }
    }

    let file = fs::File::create(&export_path).map_err(|e| i18n_err!("errors.file.createDirFailed", e))?;
    let mut zip = ZipWriter::new(file);
    let options = FileOptions::<'_, ()>::default().compression_method(CompressionMethod::Deflated);

    for key in manifest["contents"].as_array().into_iter().flatten().filter_map(|v| v.as_str()) {
        if key == "manifest" {
            zip.start_file(format!("{}/manifest.json", version_id), options)
                .map_err(|e| i18n_err!("errors.version.writeManifestFailed", e))?;
            zip.write_all(serde_json::to_string_pretty(&manifest).unwrap_or_default().as_bytes())
                .map_err(|e| i18n_err!("errors.version.writeManifestFailed", e))?;
            continue;
        }

        if let Some(folder_name) = version_export_key(key) {
            if key == "versionJson" {
                if let Ok(entries) = fs::read_dir(&version_dir) {
                    for entry in entries.flatten() {
                        let path = entry.path();
                        if path.is_file() && should_export_file(&path, key) {
                            let file_name = path.file_name().and_then(|n| n.to_str()).unwrap_or("file");
                            zip.start_file(format!("{}/{}", version_id, file_name), options)
                                .map_err(|e| i18n_err!("errors.version.addExportFileFailed", e))?;
                            let mut file = fs::File::open(&path).map_err(|e| i18n_err!("errors.version.openExportFileFailed", e))?;
                            std::io::copy(&mut file, &mut zip).map_err(|e| i18n_err!("errors.version.copyExportFileFailed", e))?;
                        }
                    }
                }
                continue;
            }

            let source = match key {
                "assets" => Some(state.minecraft_dir.join("assets")),
                "libraries" => Some(state.minecraft_dir.join("libraries")),
                "mods" => Some(crate::utils::paths::get_mods_dir_for_version(&state.minecraft_dir, Some(&version_id))),
                "saves" => Some(game_dir.join("saves")),
                "options" => Some(game_dir.join("options.txt")),
                "resourcepacks" => Some(game_dir.join("resourcepacks")),
                "shaderpacks" => Some(game_dir.join("shaderpacks")),
                "config" => Some(game_dir.join("config")),
                _ => None,
            };
            if let Some(source) = source {
                if source.exists() {
                    if source.is_dir() {
                        add_directory_to_zip(&mut zip, &source, &source, &format!("{}/{}", version_id, folder_name))
                            .map_err(|e| i18n_err!("errors.file.createDirFailed", e))?;
                    } else {
                        let entry_name = format!("{}/{}", version_id, folder_name);
                        zip.start_file(entry_name, options)
                            .map_err(|e| i18n_err!("errors.file.createDirFailed", e))?;
                        let mut file = fs::File::open(&source).map_err(|e| i18n_err!("errors.file.createDirFailed", e))?;
                        std::io::copy(&mut file, &mut zip).map_err(|e| i18n_err!("errors.file.createDirFailed", e))?;
                    }
                }
            }
        }
    }

    zip.finish().map_err(|e| i18n_err!("errors.file.createDirFailed", e))?;
    Ok(Some(export_path))
}


