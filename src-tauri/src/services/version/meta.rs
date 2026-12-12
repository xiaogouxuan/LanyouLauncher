use crate::models::settings::Settings;
use crate::models::version::VersionMeta;
use std::path::Path;

/// 读取版本元数据文件，不存在时返回默认值
pub fn read_version_meta(minecraft_dir: &Path, version_id: &str) -> VersionMeta {
    let meta_path = crate::utils::paths::get_version_meta_file(minecraft_dir, version_id);
    if !meta_path.exists() {
        return VersionMeta::default();
    }
    std::fs::read_to_string(&meta_path)
        .ok()
        .and_then(|content| serde_json::from_str::<VersionMeta>(&content).ok())
        .unwrap_or_default()
}

/// 保存版本元数据文件
pub fn save_version_meta(
    minecraft_dir: &Path,
    version_id: &str,
    meta: &VersionMeta,
) -> Result<(), std::io::Error> {
    let meta_path = crate::utils::paths::get_version_meta_file(minecraft_dir, version_id);
    if let Some(parent) = meta_path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let content = serde_json::to_string_pretty(meta)?;
    std::fs::write(&meta_path, content)
}

/// 设置里的「全局默认开启版本隔离」，未写过设置时默认开启
pub fn global_default_isolation() -> bool {
    let path = crate::utils::paths::get_settings_file(&crate::utils::paths::get_launcher_dir());
    std::fs::read_to_string(path)
        .ok()
        .and_then(|content| serde_json::from_str::<Settings>(&content).ok())
        .map(|settings| settings.default_isolation)
        .unwrap_or(true)
}

/// 加载器版本（fabric-loader-x-y、y-forge-x 等）归到它继承的本体版本
///
/// 加载器安装出来的只是一个增量版本目录，模组、资源包、存档、
/// 配置这些内容都属于本体版本，隔离设置也应该跟本体走，
/// 否则装完加载器就会变成「另一个版本」，内容和本体对不上。
pub fn base_version_id(minecraft_dir: &Path, version_id: &str) -> String {
    crate::services::version::resolve::load_version_chain(minecraft_dir, version_id)
        .ok()
        .and_then(|chain| chain.last().cloned())
        .unwrap_or_else(|| version_id.to_string())
}

/// 计算生效的版本元数据
///
/// 用户单独设置过隔离就用自己的，否则跟随全局默认。
pub fn effective_meta(minecraft_dir: &Path, version_id: &str) -> VersionMeta {
    let base_id = base_version_id(minecraft_dir, version_id);
    let mut meta = read_version_meta(minecraft_dir, &base_id);
    if !meta.isolation_override {
        meta.is_isolated = global_default_isolation();
    }
    meta
}

/// 该版本最终是否隔离（含加载器子版本与全局默认）
pub fn effective_is_isolated(minecraft_dir: &Path, version_id: &str) -> bool {
    effective_meta(minecraft_dir, version_id).is_isolated
}

/// 获取版本实际使用的游戏目录
/// - 启用隔离：返回本体版本的实例目录（自定义目录优先）
/// - 未启用隔离：返回 minecraft_dir
pub fn resolve_version_game_dir(minecraft_dir: &Path, version_id: &str) -> std::path::PathBuf {
    let meta = effective_meta(minecraft_dir, version_id);
    let base_id = base_version_id(minecraft_dir, version_id);

    if !meta.is_isolated {
        if version_has_own_instance(minecraft_dir, &base_id) {
            return crate::utils::paths::get_version_instance_dir(minecraft_dir, &base_id);
        }
        return minecraft_dir.to_path_buf();
    }

    if meta.game_dir.is_empty() {
        crate::utils::paths::get_version_instance_dir(minecraft_dir, &base_id)
    } else {
        Path::new(&meta.game_dir).to_path_buf()
    }
}

/// 判断版本目录是否是外部启动器（HMCL/PCL）留下的隔离实例
fn version_has_own_instance(minecraft_dir: &Path, version_id: &str) -> bool {
    let version_dir = crate::utils::paths::get_versions_dir(minecraft_dir).join(version_id);
    version_dir.join(".minecraft").is_dir()
        || version_dir.join("mods").is_dir()
        || version_dir.join("saves").is_dir()
}
