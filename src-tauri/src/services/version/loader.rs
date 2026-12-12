// Deserialization-only fields
#![allow(dead_code)]

use crate::i18n::I18nError;
use crate::i18n_err;
use crate::models::version::{LoaderType, LoaderVersionInfo};
use crate::state::app_state::AppState;
use serde::Deserialize;
use std::path::Path;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

/// Forge Maven 元数据地址：包含全部 Minecraft 版本对应的加载器版本，比按版本查询的 index json 可靠得多
const FORGE_MAVEN_METADATA: &str =
    "https://maven.minecraftforge.net/net/minecraftforge/forge/maven-metadata.xml";
/// Forge 推荐版/最新版标记
const FORGE_PROMOTIONS: &str =
    "https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json";
/// 元数据缓存有效期，避免每次打开版本选择器都重新下载大文件
const FORGE_META_TTL: Duration = Duration::from_secs(1800);

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[derive(Debug, Deserialize)]
struct FabricLoaderVersion {
    loader: FabricLoaderInfo,
    intermediary: FabricMavenInfo,
}

#[derive(Debug, Deserialize)]
struct FabricLoaderInfo {
    version: String,
    maven: String,
}

#[derive(Debug, Deserialize)]
struct FabricMavenInfo {
    version: String,
    maven: String,
}

#[derive(Debug, Deserialize)]
struct QuiltLoaderVersion {
    loader: QuiltLoaderInfo,
    intermediary: QuiltMavenInfo,
    launcher_meta: QuiltLauncherMeta,
}

#[derive(Debug, Deserialize)]
struct QuiltLoaderInfo {
    version: String,
    maven: String,
}

#[derive(Debug, Deserialize)]
struct QuiltMavenInfo {
    version: String,
    maven: String,
}

#[derive(Debug, Deserialize)]
struct QuiltLauncherMeta {
    version: QuiltLauncherVersion,
}

#[derive(Debug, Deserialize)]
struct QuiltLauncherVersion {
    // quilt-loader 的 launcher 元数据，按需扩展
}

/// 获取指定 Minecraft 版本可用的加载器版本列表
pub async fn get_loader_versions(
    state: &AppState,
    version_id: &str,
    loader: &LoaderType,
) -> Result<Vec<LoaderVersionInfo>, I18nError> {
    match loader {
        LoaderType::Fabric => fabric_loader_versions(state, version_id).await,
        LoaderType::Quilt => quilt_loader_versions(state, version_id).await,
        LoaderType::Forge => forge_loader_versions(state, version_id).await,
        LoaderType::NeoForge => neoforge_loader_versions(state, version_id).await,
    }
}

/// 安装 Mod 加载器，返回实际安装的加载器版本号
pub async fn install_loader(
    state: &AppState,
    version_id: &str,
    loader: &LoaderType,
    loader_version: Option<&str>,
    minecraft_dir: &Path,
) -> Result<String, I18nError> {
    match loader {
        LoaderType::Fabric => install_fabric(state, version_id, loader_version, minecraft_dir).await,
        LoaderType::Forge => install_forge(state, version_id, loader_version, minecraft_dir).await,
        LoaderType::NeoForge => install_neoforge(state, version_id, loader_version, minecraft_dir).await,
        LoaderType::Quilt => install_quilt(state, version_id, loader_version, minecraft_dir).await,
    }
}

/// 删除指定加载器在同一 Minecraft 版本上已生成的旧版本目录
/// 用于覆盖安装时清理旧 Loader 产物
pub fn remove_existing_loader_versions(
    minecraft_dir: &Path,
    version_id: &str,
    loader: &LoaderType,
) -> Result<(), I18nError> {
    let versions_dir = crate::utils::paths::get_versions_dir(minecraft_dir);
    if !versions_dir.exists() {
        return Ok(());
    }

    let patterns: Vec<String> = match loader {
        LoaderType::Fabric => vec![format!("fabric-loader-*-{}", version_id)],
        LoaderType::Quilt => vec![format!("quilt-loader-*-{}", version_id)],
        LoaderType::Forge => vec![format!("{}-forge-*", version_id)],
        LoaderType::NeoForge => vec![format!("{}-neoforge-*", version_id)],
    };

    for entry in std::fs::read_dir(&versions_dir)
        .map_err(|e| i18n_err!("errors.version.readVersionJsonFailed", e))?
    {
        let entry = entry.map_err(|e| i18n_err!("errors.version.readVersionJsonFailed", e))?;
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }

        let dir_name = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("");

        if matches_loader_pattern(dir_name, &patterns) {
            if let Err(e) = std::fs::remove_dir_all(&path) {
                log::warn!("删除旧版本目录失败 {}: {}", path.display(), e);
            }
        }
    }

    Ok(())
}

fn matches_loader_pattern(dir_name: &str, patterns: &[String]) -> bool {
    patterns.iter().any(|pattern| {
        let parts: Vec<&str> = pattern.split('*').collect();
        if parts.is_empty() {
            return dir_name == pattern;
        }
        if parts.len() == 1 {
            return dir_name == pattern;
        }

        let mut current = dir_name;
        for (idx, part) in parts.iter().enumerate() {
            if part.is_empty() {
                continue;
            }
            if idx == 0 {
                if !current.starts_with(part) {
                    return false;
                }
                current = &current[part.len()..];
            } else if idx == parts.len() - 1 {
                return current.ends_with(part);
            } else {
                match current.find(part) {
                    Some(pos) => current = &current[pos + part.len()..],
                    None => return false,
                }
            }
        }
        true
    })
}

/// 获取 Fabric 加载器版本列表
async fn fabric_loader_versions(
    state: &AppState,
    version_id: &str,
) -> Result<Vec<LoaderVersionInfo>, I18nError> {
    let meta_url = format!("https://meta.fabricmc.net/v2/versions/loader/{}", version_id);
    let response = state
        .http_client
        .get(&meta_url)
        .send()
        .await
        .map_err(|e| i18n_err!("errors.version.fetchFabricMetaFailed", e))?;

    if !response.status().is_success() {
        return Err(i18n_err!("errors.version.fabricNotSupported", version_id));
    }

    let fabric_meta: Vec<FabricLoaderVersion> = response
        .json()
        .await
        .map_err(|e| i18n_err!("errors.version.parseFabricMetaFailed", e))?;

    Ok(fabric_meta
        .into_iter()
        .enumerate()
        .map(|(idx, v)| LoaderVersionInfo {
            version: v.loader.version,
            is_recommended: idx == 0,
            is_latest: idx == 0,
        })
        .collect())
}

/// 安装 Fabric 加载器，返回实际安装的加载器版本号
async fn install_fabric(
    state: &AppState,
    version_id: &str,
    loader_version: Option<&str>,
    minecraft_dir: &Path,
) -> Result<String, I18nError> {
    let meta_url = format!("https://meta.fabricmc.net/v2/versions/loader/{}", version_id);
    let response = state
        .http_client
        .get(&meta_url)
        .send()
        .await
        .map_err(|e| i18n_err!("errors.version.fetchFabricMetaFailed", e))?;

    if !response.status().is_success() {
        return Err(i18n_err!("errors.version.fabricNotSupported", version_id));
    }

    let fabric_meta: Vec<FabricLoaderVersion> = response
        .json()
        .await
        .map_err(|e| i18n_err!("errors.version.parseFabricMetaFailed", e))?;

    let selected = if let Some(target) = loader_version {
        fabric_meta
            .into_iter()
            .find(|v| v.loader.version == target)
            .ok_or(i18n_err!("errors.version.noFabricLoaderVersion"))?
    } else {
        fabric_meta
            .into_iter()
            .next()
            .ok_or(i18n_err!("errors.version.noFabricLoaderVersion"))?
    };

    let loader_version = &selected.loader.version;

    // 直接使用 Fabric 官方生成的 profile json：
    // 它包含 asm、mixin、loader、intermediary 等完整依赖，
    // 手写版本 json 只列两个库会导致启动时 NoClassDefFoundError。
    let fabric_version_id = format!("fabric-loader-{}-{}", loader_version, version_id);
    let profile_url = format!(
        "https://meta.fabricmc.net/v2/versions/loader/{}/{}/profile/json",
        version_id, loader_version
    );
    install_from_profile_json(
        state,
        &profile_url,
        &fabric_version_id,
        version_id,
        minecraft_dir,
    )
    .await?;

    Ok(loader_version.clone())
}

/// 下载加载器官方 profile json 并写入版本目录
///
/// profile json 由加载器官方生成，libraries 是完整的依赖列表，
/// 启动前会由文件校验流程自动补全缺失的库。
async fn install_from_profile_json(
    state: &AppState,
    profile_url: &str,
    version_id: &str,
    base_version_id: &str,
    minecraft_dir: &Path,
) -> Result<(), I18nError> {
    let response = state
        .http_client
        .get(profile_url)
        .send()
        .await
        .map_err(|e| i18n_err!("errors.version.downloadFailed", e))?;

    if !response.status().is_success() {
        return Err(i18n_err!(
            "errors.version.downloadHttpFailed",
            response.status().to_string()
        ));
    }

    let mut profile: serde_json::Value = response
        .json()
        .await
        .map_err(|e| i18n_err!("errors.version.parseVersionJsonFailed", e))?;

    let obj = profile
        .as_object_mut()
        .ok_or(i18n_err!("errors.version.parseVersionJsonFailed", "profile"))?;
    obj.insert("id".to_string(), serde_json::Value::String(version_id.to_string()));
    obj.insert(
        "inheritsFrom".to_string(),
        serde_json::Value::String(base_version_id.to_string()),
    );

    let versions_dir = crate::utils::paths::get_versions_dir(minecraft_dir);
    let version_dir = versions_dir.join(version_id);
    std::fs::create_dir_all(&version_dir)
        .map_err(|e| i18n_err!("errors.version.createVersionDirFailed", e))?;

    let json_path = version_dir.join(format!("{}.json", version_id));
    let json_content = serde_json::to_string_pretty(&profile)
        .map_err(|e| i18n_err!("errors.version.serializeVersionJsonFailed", e))?;
    std::fs::write(&json_path, json_content)
        .map_err(|e| i18n_err!("errors.version.writeVersionJsonFailed", e))?;

    Ok(())
}

/// 获取 Quilt 加载器版本列表
async fn quilt_loader_versions(
    state: &AppState,
    version_id: &str,
) -> Result<Vec<LoaderVersionInfo>, I18nError> {
    let meta_url = format!("https://meta.quiltmc.org/v3/versions/loader/{}", version_id);
    let response = state
        .http_client
        .get(&meta_url)
        .send()
        .await
        .map_err(|e| i18n_err!("errors.version.fetchQuiltMetaFailed", e))?;

    if !response.status().is_success() {
        return Err(i18n_err!("errors.version.quiltNotSupported", version_id));
    }

    let quilt_meta: Vec<QuiltLoaderVersion> = response
        .json()
        .await
        .map_err(|e| i18n_err!("errors.version.parseQuiltMetaFailed", e))?;

    Ok(quilt_meta
        .into_iter()
        .enumerate()
        .map(|(idx, v)| LoaderVersionInfo {
            version: v.loader.version,
            is_recommended: idx == 0,
            is_latest: idx == 0,
        })
        .collect())
}

/// 安装 Quilt 加载器（逻辑与 Fabric 类似），返回实际安装的加载器版本号
async fn install_quilt(
    state: &AppState,
    version_id: &str,
    loader_version: Option<&str>,
    minecraft_dir: &Path,
) -> Result<String, I18nError> {
    let meta_url = format!("https://meta.quiltmc.org/v3/versions/loader/{}", version_id);
    let response = state
        .http_client
        .get(&meta_url)
        .send()
        .await
        .map_err(|e| i18n_err!("errors.version.fetchQuiltMetaFailed", e))?;

    if !response.status().is_success() {
        return Err(i18n_err!("errors.version.quiltNotSupported", version_id));
    }

    let quilt_meta: Vec<QuiltLoaderVersion> = response
        .json()
        .await
        .map_err(|e| i18n_err!("errors.version.parseQuiltMetaFailed", e))?;

    let selected = if let Some(target) = loader_version {
        quilt_meta
            .into_iter()
            .find(|v| v.loader.version == target)
            .ok_or(i18n_err!("errors.version.noQuiltLoaderVersion"))?
    } else {
        quilt_meta
            .into_iter()
            .next()
            .ok_or(i18n_err!("errors.version.noQuiltLoaderVersion"))?
    };

    let loader_version = &selected.loader.version;

    // 与 Fabric 一致，直接使用 Quilt 官方 profile json，依赖齐全才能启动
    let quilt_version_id = format!("quilt-loader-{}-{}", loader_version, version_id);
    let profile_url = format!(
        "https://meta.quiltmc.org/v3/versions/loader/{}/{}/profile/json",
        version_id, loader_version
    );
    install_from_profile_json(
        state,
        &profile_url,
        &quilt_version_id,
        version_id,
        minecraft_dir,
    )
    .await?;

    Ok(loader_version.clone())
}

/// 获取 NeoForge 加载器版本列表
async fn neoforge_loader_versions(
    state: &AppState,
    version_id: &str,
) -> Result<Vec<LoaderVersionInfo>, I18nError> {
    let metadata_url =
        "https://maven.neoforged.net/releases/net/neoforged/neoforge/maven-metadata.xml";
    let response = state
        .http_client
        .get(metadata_url)
        .send()
        .await
        .map_err(|e| i18n_err!("errors.version.fetchNeoforgeMetaFailed", e))?;

    if !response.status().is_success() {
        return Err(i18n_err!("errors.version.neoforgeNotSupported", version_id));
    }

    let metadata_text = response
        .text()
        .await
        .map_err(|e| i18n_err!("errors.version.readNeoforgeMetaFailed", e))?;

    let major_prefix = neoforge_major_prefix(version_id)
        .ok_or(i18n_err!("errors.version.noNeoforgeVersion", version_id))?;

    let mut versions: Vec<LoaderVersionInfo> = Vec::new();
    for line in metadata_text.lines() {
        let trimmed = line.trim();
        if let Some(start) = trimmed.find("<version>") {
            if let Some(end) = trimmed.find("</version>") {
                let version = &trimmed[start + 9..end];
                if version.starts_with(&major_prefix) && versions.iter().all(|v| v.version != version) {
                    versions.push(LoaderVersionInfo {
                        version: version.to_string(),
                        is_recommended: false,
                        is_latest: false,
                    });
                }
            }
        }
    }

    // 按版本号降序排列，标记最新版（按数字段比较，避免 21.1.10 排在 21.1.9 前面）
    versions.sort_by(|a, b| compare_loader_versions_desc(&a.version, &b.version));
    if let Some(first) = versions.first_mut() {
        first.is_latest = true;
    }

    if versions.is_empty() {
        return Err(i18n_err!("errors.version.noNeoforgeVersion", version_id));
    }

    Ok(versions)
}

/// 获取 Forge 加载器版本列表（按 Maven 元数据解析，覆盖包括 1.21.6 在内的全部版本）
async fn forge_loader_versions(
    state: &AppState,
    version_id: &str,
) -> Result<Vec<LoaderVersionInfo>, I18nError> {
    let metadata = fetch_forge_metadata(state).await?;
    let mut versions = parse_forge_versions(&metadata, version_id);

    if versions.is_empty() {
        return Err(i18n_err!("errors.version.forgeNotSupported", version_id));
    }

    // 推荐版/最新版来自 promotions_slim.json；该请求失败不影响列表展示
    let (recommended, latest) = fetch_forge_promotions(state, version_id).await;

    Ok(versions
        .drain(..)
        .enumerate()
        .map(|(idx, version)| LoaderVersionInfo {
            is_recommended: recommended.as_deref() == Some(version.as_str()),
            // 无 promotions 数据时，按版本号降序的第一项作为最新版
            is_latest: latest
                .as_deref()
                .map(|l| l == version)
                .unwrap_or(idx == 0),
            version,
        })
        .collect())
}

/// Forge Maven 元数据缓存
fn forge_metadata_cache() -> &'static Mutex<Option<(Instant, String)>> {
    static CACHE: OnceLock<Mutex<Option<(Instant, String)>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(None))
}

/// Forge 推荐版缓存
fn forge_promotions_cache() -> &'static Mutex<Option<(Instant, serde_json::Value)>> {
    static CACHE: OnceLock<Mutex<Option<(Instant, serde_json::Value)>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(None))
}

/// 下载并缓存 Forge Maven 元数据
async fn fetch_forge_metadata(state: &AppState) -> Result<String, I18nError> {
    if let Ok(cache) = forge_metadata_cache().lock() {
        if let Some((cached_at, text)) = cache.as_ref() {
            if cached_at.elapsed() < FORGE_META_TTL {
                return Ok(text.clone());
            }
        }
    }

    let response = state
        .http_client
        .get(FORGE_MAVEN_METADATA)
        .send()
        .await
        .map_err(|e| i18n_err!("errors.version.fetchForgeMetaFailed", e))?;

    if !response.status().is_success() {
        return Err(i18n_err!(
            "errors.version.fetchForgeMetaFailed",
            response.status().to_string()
        ));
    }

    let text = response
        .text()
        .await
        .map_err(|e| i18n_err!("errors.version.readForgeMetaFailed", e))?;

    if let Ok(mut cache) = forge_metadata_cache().lock() {
        *cache = Some((Instant::now(), text.clone()));
    }

    Ok(text)
}

/// 读取指定 Minecraft 版本的推荐版/最新版 Forge 版本号
async fn fetch_forge_promotions(
    state: &AppState,
    version_id: &str,
) -> (Option<String>, Option<String>) {
    if let Ok(cache) = forge_promotions_cache().lock() {
        if let Some((cached_at, value)) = cache.as_ref() {
            if cached_at.elapsed() < FORGE_META_TTL {
                return promotions_for_version(value, version_id);
            }
        }
    }

    let Ok(response) = state.http_client.get(FORGE_PROMOTIONS).send().await else {
        return (None, None);
    };
    if !response.status().is_success() {
        return (None, None);
    }
    let Ok(value) = response.json::<serde_json::Value>().await else {
        return (None, None);
    };

    if let Ok(mut cache) = forge_promotions_cache().lock() {
        *cache = Some((Instant::now(), value.clone()));
    }

    promotions_for_version(&value, version_id)
}

/// 从 promotions 结构中取出推荐版/最新版
fn promotions_for_version(
    value: &serde_json::Value,
    version_id: &str,
) -> (Option<String>, Option<String>) {
    let promos = match value.get("promos").and_then(|p| p.as_object()) {
        Some(promos) => promos,
        None => return (None, None),
    };
    let read = |suffix: &str| {
        promos
            .get(&format!("{}-{}", version_id, suffix))
            .and_then(|v| v.as_str())
            .map(|v| v.to_string())
    };
    (read("recommended"), read("latest"))
}

/// 从 Maven 元数据中解析出指定 MC 版本的加载器版本列表（已按版本号降序）
fn parse_forge_versions(metadata: &str, version_id: &str) -> Vec<String> {
    let prefix = format!("{}-", version_id);
    let mut versions: Vec<String> = Vec::new();

    for line in metadata.lines() {
        let trimmed = line.trim();
        let Some(start) = trimmed.find("<version>") else {
            continue;
        };
        let Some(end) = trimmed.find("</version>") else {
            continue;
        };
        if end < start + 9 {
            continue;
        }
        let full = &trimmed[start + 9..end];
        // 1.21.6-56.0.9 -> 56.0.9
        let Some(loader) = full.strip_prefix(&prefix) else {
            continue;
        };
        if loader.is_empty() || versions.iter().any(|v| v == loader) {
            continue;
        }
        versions.push(loader.to_string());
    }

    versions.sort_by(|a, b| compare_loader_versions_desc(a, b));
    versions
}

/// 按数字段比较加载器版本号（降序）
fn compare_loader_versions_desc(a: &str, b: &str) -> std::cmp::Ordering {
    let segments = |value: &str| -> Vec<i64> {
        value
            .split(|c: char| c == '.' || c == '-')
            .map(|part| part.parse::<i64>().unwrap_or(-1))
            .collect()
    };
    let (left, right) = (segments(a), segments(b));
    for idx in 0..left.len().max(right.len()) {
        let x = left.get(idx).copied().unwrap_or(-1);
        let y = right.get(idx).copied().unwrap_or(-1);
        match x.cmp(&y) {
            std::cmp::Ordering::Equal => continue,
            other => return other.reverse(),
        }
    }
    b.cmp(a)
}

/// 判断 Maven 元数据中是否存在完整的 Forge 坐标（如 1.21.6-56.0.9）
fn forge_metadata_contains(metadata: &str, coordinate: &str) -> bool {
    let target = format!("<version>{}</version>", coordinate);
    metadata.lines().any(|line| line.trim().contains(&target))
}

/// 安装 Forge 加载器，返回实际安装的加载器版本号
/// 通过下载 Forge installer 并以无窗口方式运行 --installClient 完成安装
async fn install_forge(
    state: &AppState,
    version_id: &str,
    loader_version: Option<&str>,
    minecraft_dir: &Path,
) -> Result<String, I18nError> {
    // 从 Maven 元数据解析可用的 Forge 版本（index json 在新版本上经常缺失）
    let metadata = fetch_forge_metadata(state).await?;

    let forge_version = if let Some(target) = loader_version {
        // 校验用户指定的版本确实存在于 Maven 元数据中
        let coordinate = if target.contains(version_id) {
            target.to_string()
        } else {
            format!("{}-{}", version_id, target)
        };
        if !forge_metadata_contains(&metadata, &coordinate) {
            return Err(i18n_err!("errors.version.noForgeVersion", version_id));
        }
        target.to_string()
    } else {
        // 未指定版本时优先推荐版，其次最新版
        let (recommended, latest) = fetch_forge_promotions(state, version_id).await;
        recommended
            .or(latest)
            .or_else(|| parse_forge_versions(&metadata, version_id).into_iter().next())
            .ok_or(i18n_err!("errors.version.forgeNotSupported", version_id))?
    };

    // Forge 版本号可能是 "41.1.0"，需要拼接成完整 installer 坐标
    let forge_full_version = if forge_version.contains(version_id) {
        forge_version.clone()
    } else {
        format!("{}-{}", version_id, forge_version)
    };

    let installer_url = format!(
        "https://maven.minecraftforge.net/net/minecraftforge/forge/{}/forge-{}-installer.jar",
        forge_full_version, forge_full_version
    );

    let installer_path = minecraft_dir.join("cache").join(format!(
        "forge-{}-installer.jar",
        forge_full_version
    ));
    if let Some(parent) = installer_path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| i18n_err!("errors.version.createDirFailed", e))?;
    }

    download_file(&state.http_client, &installer_url, &installer_path).await?;

    // 运行 installer
    let java_path = resolve_installer_java(state, version_id).await?;
    run_installer_jar(&installer_path, minecraft_dir, &java_path).await?;

    Ok(forge_version)
}

/// 安装 NeoForge 加载器，返回实际安装的加载器版本号
/// 通过 maven-metadata.xml 获取适合该 MC 版本的最新 NeoForge 版本号，再下载 installer 运行
async fn install_neoforge(
    state: &AppState,
    version_id: &str,
    loader_version: Option<&str>,
    minecraft_dir: &Path,
) -> Result<String, I18nError> {
    let metadata_url =
        "https://maven.neoforged.net/releases/net/neoforged/neoforge/maven-metadata.xml";
    let response = state
        .http_client
        .get(metadata_url)
        .send()
        .await
        .map_err(|e| i18n_err!("errors.version.fetchNeoforgeMetaFailed", e))?;

    if !response.status().is_success() {
        return Err(i18n_err!("errors.version.neoforgeNotSupported", version_id));
    }

    let metadata_text = response
        .text()
        .await
        .map_err(|e| i18n_err!("errors.version.readNeoforgeMetaFailed", e))?;

    let neo_version = if let Some(target) = loader_version {
        target.to_string()
    } else {
        parse_latest_neoforge_version(&metadata_text, version_id)
            .ok_or(i18n_err!("errors.version.noNeoforgeVersion", version_id))?
    };

    let installer_url = format!(
        "https://maven.neoforged.net/releases/net/neoforged/neoforge/{}/neoforge-{}-installer.jar",
        neo_version, neo_version
    );

    let installer_path = minecraft_dir
        .join("cache")
        .join(format!("neoforge-{}-installer.jar", neo_version));
    if let Some(parent) = installer_path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| i18n_err!("errors.version.createDirFailed", e))?;
    }

    download_file(&state.http_client, &installer_url, &installer_path).await?;
    let java_path = resolve_installer_java(state, version_id).await?;
    run_installer_jar(&installer_path, minecraft_dir, &java_path).await?;

    Ok(neo_version)
}

/// 从 maven-metadata.xml 中找出匹配 Minecraft 主版本号的最新 NeoForge 版本
/// 例如 MC 1.20.1 对应 NeoForge 版本形如 47.x.x（NeoForge 大版本号对应 MC 版本）
fn parse_latest_neoforge_version(metadata: &str, version_id: &str) -> Option<String> {
    let major_prefix = neoforge_major_prefix(version_id)?;

    // 用简单字符串解析提取 <version>.*</version>
    let mut latest: Option<String> = None;
    for line in metadata.lines() {
        let trimmed = line.trim();
        if let Some(start) = trimmed.find("<version>") {
            if let Some(end) = trimmed.find("</version>") {
                let version = &trimmed[start + 9..end];
                if version.starts_with(&major_prefix) {
                    if latest.as_ref().map(|l| version > l.as_str()).unwrap_or(true) {
                        latest = Some(version.to_string());
                    }
                }
            }
        }
    }

    latest
}

/// 获取 NeoForge 大版本号前缀
fn neoforge_major_prefix(version_id: &str) -> Option<String> {
    let parts: Vec<&str> = version_id.split('.').collect();
    if parts.len() < 2 {
        return None;
    }

    // NeoForge 大版本号对应关系：1.20.1 -> 47, 1.20.2 -> 48, ...
    // 1.21+ 采用与 Minecraft 次版本号一致的策略：1.21.x -> 21.x, 1.22.x -> 22.x
    let prefix = match (parts[0], parts[1]) {
        ("1", "20") => {
            let patch = parts.get(2).and_then(|s| s.parse::<u32>().ok()).unwrap_or(0);
            match patch {
                1 => "47.",
                2 => "48.",
                3 => "49.",
                4 => "50.",
                5 => "51.",
                6 => "52.",
                _ => return None,
            }
        }
        ("1", "21") => {
            let patch = parts.get(2).and_then(|s| s.parse::<u32>().ok()).unwrap_or(0);
            return Some(format!("21.{}.", patch));
        }
        ("1", "22") => "22.",
        ("1", minor) => {
            if let Ok(n) = minor.parse::<u32>() {
                if n >= 23 {
                    return Some(format!("{}.", n));
                }
            }
            return None;
        }
        _ => return None,
    };

    Some(prefix.to_string())
}

/// 解析用于运行 Forge/NeoForge installer 的 Java 路径。
/// 缺失时自动下载对应主版本的 Java，避免安装阶段直接报错。
async fn resolve_installer_java(
    state: &AppState,
    version_id: &str,
) -> Result<String, I18nError> {
    crate::services::java::downloader::ensure_java(
        state,
        None,
        Some(version_id),
        None,
    )
    .await
}

/// 运行 installer jar，安装加载器到指定 minecraft 目录
async fn run_installer_jar(
    installer_path: &std::path::Path,
    minecraft_dir: &Path,
    java_path: &str,
) -> Result<(), I18nError> {
    let mut cmd = std::process::Command::new(java_path);
    cmd.arg("-jar")
        .arg(installer_path)
        .arg("--installClient")
        .arg(minecraft_dir)
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());

    #[cfg(target_os = "windows")]
    cmd.creation_flags(0x08000000);

    let output = cmd
        .output()
        .map_err(|e| i18n_err!("errors.version.runInstallerFailed", e))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(i18n_err!("errors.version.installerFailed", stderr.to_string()));
    }

    Ok(())
}

/// 下载文件
async fn download_file(
    client: &reqwest::Client,
    url: &str,
    dest: &std::path::PathBuf,
) -> Result<(), I18nError> {
    let response = client
        .get(url)
        .send()
        .await
        .map_err(|e| {
            I18nError::new("errors.version.downloadFailed")
                .param("url", url)
                .param("detail", e.to_string())
        })?;

    if !response.status().is_success() {
        return Err(
            I18nError::new("errors.version.downloadHttpFailed")
                .param("url", url)
                .param("status", response.status().to_string()),
        );
    }

    let bytes = response
        .bytes()
        .await
        .map_err(|e| {
            I18nError::new("errors.version.readResponseFailed")
                .param("url", url)
                .param("detail", e.to_string())
        })?;

    std::fs::write(dest, &bytes)
        .map_err(|e| {
            I18nError::new("errors.version.writeFileFailed")
                .param("path", dest.display().to_string())
                .param("detail", e.to_string())
        })?;

    Ok(())
}

/// 将 Maven 坐标转换为文件路径
fn maven_to_path(maven: &str) -> String {
    let parts: Vec<&str> = maven.split(':').collect();
    if parts.len() >= 3 {
        let group = parts[0].replace('.', "/");
        let artifact = parts[1];
        let version = parts[2];
        format!("{}/{}/{}/{}-{}.jar", group, artifact, version, artifact, version)
    } else {
        format!("{}.jar", maven.replace(':', "/"))
    }
}
