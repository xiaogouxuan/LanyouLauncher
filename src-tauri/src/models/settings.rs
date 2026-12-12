use serde::{Deserialize, Serialize};
use crate::models::ui_theme::UITheme;

/// 主题模式
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum ThemeMode {
    #[serde(alias = "Light")]
    Light,
    #[serde(alias = "Dark")]
    Dark,
    #[serde(alias = "System")]
    System,
}

/// 下载源
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum DownloadSource {
    #[serde(alias = "Official")]
    Official,
    #[serde(alias = "Bmclapi")]
    Bmclapi,
}

/// 启动器全局设置
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    /// 语言
    pub language: String,
    /// 主题
    pub theme: ThemeMode,
    /// 下载源
    pub download_source: DownloadSource,
    /// CurseForge API Key
    pub curseforge_api_key: String,
    /// Java 路径列表
    pub java_paths: Vec<String>,
    /// 默认内存（MB）
    pub default_memory: u32,
    /// 默认游戏目录
    pub default_game_dir: String,
    /// 自动检查更新
    pub auto_update: bool,
    /// 内置壁纸名称（空字符串表示不使用，img2/img3/img4 为内置壁纸）
    pub wallpaper: String,
    /// 背景图片路径（空字符串表示无背景）
    pub background_image: String,
    /// 背景图片不透明度（0.0 - 1.0）
    pub background_opacity: f32,
    /// 背景图片模糊半径（px）
    pub background_blur: f32,
    /// 主题主色（HEX 格式，如 #2F6BFF）
    pub theme_color: String,
    /// 主题色是否跟随内置壁纸（手动选色后为 false）
    pub theme_color_auto: bool,
    /// 界面材质：solid / frosted / liquid
    pub ui_material: String,
    /// 游戏启动成功后是否关闭启动器
    pub close_after_launch: bool,
    /// 全局默认开启版本隔离（单版本可单独覆盖）
    pub default_isolation: bool,
    /// Java 下载镜像：tsinghua / bfsu / adoptium
    pub java_mirror: String,
    /// 是否已完成首次启动引导（自动准备 Java 运行环境）
    pub first_launch_done: bool,
    /// 首页是否显示“为你推荐”模组，默认关闭
    pub home_show_recommendations: bool,
    /// 自动分配给游戏的内存比例（物理内存百分比，默认 50）
    pub memory_percent: u32,
    /// 游戏进程优先级：low / normal / high / extreme
    pub game_priority: String,
    /// 当前启用的界面主题
    pub ui_theme: UITheme,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            language: "zh-CN".to_string(),
            theme: ThemeMode::System,
            download_source: DownloadSource::Bmclapi,
            curseforge_api_key: String::new(),
            java_paths: Vec::new(),
            default_memory: 4096,
            default_game_dir: String::new(),
            auto_update: true,
            wallpaper: "color-1".to_string(),
            background_image: String::new(),
            background_opacity: 1.0,
            background_blur: 0.0,
            theme_color: "#2F6BFF".to_string(),
            theme_color_auto: true,
            ui_material: "solid".to_string(),
            close_after_launch: false,
            // 默认全局隔离：每个版本的 mods、资源包、存档、配置互不干扰
            default_isolation: true,
            // 默认走清华大学镜像，国内下载更稳
            java_mirror: "tsinghua".to_string(),
            first_launch_done: false,
            home_show_recommendations: false,
            // 默认拿一半物理内存给游戏，128G 机器也能自动用到大内存
            memory_percent: 50,
            game_priority: "normal".to_string(),
            ui_theme: UITheme::default(),
        }
    }
}