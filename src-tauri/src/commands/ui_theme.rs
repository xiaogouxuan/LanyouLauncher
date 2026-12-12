use crate::i18n::I18nError;
use crate::i18n_err;
use crate::models::ui_theme::{sanitize_id, UITheme, REQUIRED_NAV_ITEMS};
use crate::state::app_state::AppState;
use tauri::State;
use tauri_plugin_dialog::DialogExt;

/// 主题库目录：与壁纸库同级，方便用户直接备份或分享
fn ui_theme_dir(launcher_dir: &std::path::Path) -> std::path::PathBuf {
    launcher_dir.join("ui-themes")
}

fn theme_file(dir: &std::path::Path, id: &str) -> std::path::PathBuf {
    dir.join(format!("{}.lui", sanitize_id(id)))
}

/// 列出主题库中保存过的主题
#[tauri::command]
pub fn list_ui_themes(state: State<'_, AppState>) -> Result<Vec<UITheme>, I18nError> {
    let dir = ui_theme_dir(&state.launcher_dir);
    let mut themes: Vec<UITheme> = Vec::new();
    if let Ok(entries) = std::fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let is_theme = path
                .extension()
                .and_then(|ext| ext.to_str())
                .map(|ext| ext.eq_ignore_ascii_case("lui"))
                .unwrap_or(false);
            if !is_theme {
                continue;
            }
            let Ok(content) = std::fs::read_to_string(&path) else {
                continue;
            };
            let Ok(theme) = serde_json::from_str::<UITheme>(&content) else {
                continue;
            };
            themes.push(theme.sanitize());
        }
    }
    themes.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    Ok(themes)
}

/// 保存主题到主题库
#[tauri::command]
pub fn save_ui_theme(
    state: State<'_, AppState>,
    theme: UITheme,
) -> Result<UITheme, I18nError> {
    let theme = theme.sanitize();
    let dir = ui_theme_dir(&state.launcher_dir);
    std::fs::create_dir_all(&dir)
        .map_err(|e| i18n_err!("errors.settings.createDirFailed", e))?;
    let content = serde_json::to_string_pretty(&theme)
        .map_err(|e| i18n_err!("errors.settings.serializeFailed", e))?;
    std::fs::write(theme_file(&dir, &theme.id), content)
        .map_err(|e| i18n_err!("errors.settings.writeFileFailed", e))?;
    Ok(theme)
}

/// 删除主题库中的主题（内置主题不可删除）
#[tauri::command]
pub fn delete_ui_theme(state: State<'_, AppState>, id: String) -> Result<(), I18nError> {
    if id == "lanyou-default" {
        return Err(i18n_err!("errors.settings.readFileFailed", "builtin theme"));
    }
    let dir = ui_theme_dir(&state.launcher_dir);
    let target = theme_file(&dir, &id);
    if target.parent() != Some(dir.as_path()) {
        return Err(i18n_err!("errors.settings.readFileFailed", id));
    }
    if target.exists() {
        std::fs::remove_file(&target)
            .map_err(|e| i18n_err!("errors.settings.readFileFailed", e))?;
    }
    Ok(())
}

/// 导出主题为 `.lui` 文件，返回实际保存路径
#[tauri::command]
pub async fn export_ui_theme(
    app: tauri::AppHandle,
    theme: UITheme,
) -> Result<Option<String>, I18nError> {
    let theme = theme.sanitize();
    let (tx, rx) = tokio::sync::oneshot::channel::<Option<String>>();
    let tx = std::sync::Mutex::new(Some(tx));
    let file_name = format!("{}.lui", sanitize_id(&theme.name));

    app.dialog()
        .file()
        .add_filter("Lanyou UI Theme", &["lui"])
        .set_file_name(&file_name)
        .save_file(move |file_path| {
            if let Ok(mut lock) = tx.lock() {
                if let Some(sender) = lock.take() {
                    let _ = sender.send(file_path.map(|p| p.to_string()));
                }
            }
        });

    let path_opt = rx
        .await
        .map_err(|_| i18n_err!("errors.settings.writeFileFailed", "dialog closed"))?;
    let Some(path) = path_opt else {
        return Ok(None);
    };

    let mut target = std::path::PathBuf::from(&path);
    if target.extension().is_none() {
        target.set_extension("lui");
    }
    let content = serde_json::to_string_pretty(&theme)
        .map_err(|e| i18n_err!("errors.settings.serializeFailed", e))?;
    std::fs::write(&target, content)
        .map_err(|e| i18n_err!("errors.settings.writeFileFailed", e))?;
    Ok(Some(target.to_string_lossy().to_string()))
}

/// 从 `.lui` 文件导入主题：校验格式后存入主题库，返回主题供前端预览
#[tauri::command]
pub async fn import_ui_theme(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<Option<UITheme>, I18nError> {
    let (tx, rx) = tokio::sync::oneshot::channel::<Option<String>>();
    let tx = std::sync::Mutex::new(Some(tx));

    app.dialog()
        .file()
        .add_filter("Lanyou UI Theme", &["lui", "json"])
        .pick_file(move |file_path| {
            if let Ok(mut lock) = tx.lock() {
                if let Some(sender) = lock.take() {
                    let _ = sender.send(file_path.map(|p| p.to_string()));
                }
            }
        });

    let path_opt = rx
        .await
        .map_err(|_| i18n_err!("errors.settings.readFileFailed", "dialog closed"))?;
    let Some(path) = path_opt else {
        return Ok(None);
    };

    let content = std::fs::read_to_string(&path)
        .map_err(|e| i18n_err!("errors.settings.readFileFailed", e))?;
    let parsed: UITheme = serde_json::from_str(&content)
        .map_err(|e| i18n_err!("errors.settings.readFileFailed", e))?;

    // 只接受蓝柚主题格式，避免把任意 JSON 当主题读取
    if parsed.format != "lanyou-ui" || parsed.version != 1 {
        return Err(i18n_err!("errors.settings.readFileFailed", "invalid theme format"));
    }
    if parsed
        .nav
        .items
        .iter()
        .any(|item| !REQUIRED_NAV_ITEMS.contains(&item.as_str()))
    {
        return Err(i18n_err!("errors.settings.readFileFailed", "invalid nav items"));
    }

    let mut theme = parsed.sanitize();
    theme.builtin = false;

    // 同名主题不覆盖原文件，追加时间戳后缀，导入多少次都不会丢设计
    let dir = ui_theme_dir(&state.launcher_dir);
    std::fs::create_dir_all(&dir)
        .map_err(|e| i18n_err!("errors.settings.createDirFailed", e))?;
    if theme_file(&dir, &theme.id).exists() {
        let suffix = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|duration| duration.as_millis())
            .unwrap_or(0);
        theme.id = format!("{}-{}", theme.id, suffix);
    }

    let content = serde_json::to_string_pretty(&theme)
        .map_err(|e| i18n_err!("errors.settings.serializeFailed", e))?;
    std::fs::write(theme_file(&dir, &theme.id), content)
        .map_err(|e| i18n_err!("errors.settings.writeFileFailed", e))?;

    Ok(Some(theme))
}
