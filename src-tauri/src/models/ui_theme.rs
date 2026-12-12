use serde::{Deserialize, Serialize};

/// 必须保留的导航入口，主题不能把它们删掉
pub const REQUIRED_NAV_ITEMS: [&str; 5] = [
    "home", "download", "multiplayer", "accounts", "settings",
];

/// 允许的画布模块类型
pub const WIDGET_KINDS: [&str; 24] = [
    "quickLaunch",
    "stopButton",
    "openFolderButton",
    "refreshButton",
    "installButton",
    "addAccountButton",
    "importButton",
    "studioButton",
    "versionCard",
    "accountCard",
    "multiplayerCard",
    "serverCard",
    "recommendationCard",
    "systemCard",
    "memoryCard",
    "notice",
    "navBar",
    "pageTitle",
    "pageTabs",
    "searchBar",
    "accountBadge",
    "logPanel",
    "progressCard",
    "versionBadge",
];

/// 允许的模块生效页面
pub const WIDGET_SCOPES: [&str; 6] = [
    "all",
    "home",
    "versions",
    "multiplayer",
    "accounts",
    "settings",
];

fn default_format() -> String {
    "lanyou-ui".to_string()
}

fn default_version() -> u32 {
    1
}

fn default_primary() -> String {
    "#2F6BFF".to_string()
}

fn default_radius() -> u32 {
    6
}

fn default_font() -> String {
    "system".to_string()
}

fn default_button_shape() -> String {
    "rounded".to_string()
}

fn default_density() -> String {
    "normal".to_string()
}

fn default_nav_position() -> String {
    "bottom".to_string()
}

fn default_nav_style() -> String {
    "text".to_string()
}

fn default_nav_items() -> Vec<String> {
    REQUIRED_NAV_ITEMS.iter().map(|item| item.to_string()).collect()
}

fn default_true() -> bool {
    true
}

fn default_home_layout() -> String {
    "split".to_string()
}

fn default_wallpaper() -> String {
    "color-1".to_string()
}

fn default_opacity() -> f32 {
    1.0
}

fn default_author() -> String {
    "LanyouLauncher".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct UIThemeTokens {
    pub primary: String,
    pub radius: u32,
    pub font: String,
    pub button_shape: String,
    pub density: String,
}

impl Default for UIThemeTokens {
    fn default() -> Self {
        Self {
            primary: default_primary(),
            radius: default_radius(),
            font: default_font(),
            button_shape: default_button_shape(),
            density: default_density(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct UIThemeNav {
    pub position: String,
    pub style: String,
    pub show_labels: bool,
    pub show_account: bool,
    pub items: Vec<String>,
}

impl Default for UIThemeNav {
    fn default() -> Self {
        Self {
            position: default_nav_position(),
            style: default_nav_style(),
            show_labels: default_true(),
            show_account: default_true(),
            items: default_nav_items(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct UIThemeHome {
    pub layout: String,
    /// 被用户隐藏的首页内置组件
    pub hidden: Vec<String>,
}

impl Default for UIThemeHome {
    fn default() -> Self {
        Self {
            layout: default_home_layout(),
            hidden: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct UIThemeBackground {
    pub wallpaper: String,
    /// 自定义壁纸文件路径，非空时优先于内置壁纸
    pub image: String,
    pub opacity: f32,
    pub blur: f32,
}

impl Default for UIThemeBackground {
    fn default() -> Self {
        Self {
            wallpaper: default_wallpaper(),
            image: String::new(),
            opacity: default_opacity(),
            blur: 0.0,
        }
    }
}

/// 画布上自由摆放的模块
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct UIThemeWidget {
    pub id: String,
    pub kind: String,
    pub scope: String,
    pub x: f32,
    pub y: f32,
    pub scale: String,
    pub radius: Option<u32>,
    pub opacity: f32,
    pub text: String,
}

impl Default for UIThemeWidget {
    fn default() -> Self {
        Self {
            id: String::new(),
            kind: String::new(),
            scope: "all".to_string(),
            x: 8.0,
            y: 8.0,
            scale: "md".to_string(),
            radius: None,
            opacity: 1.0,
            text: String::new(),
        }
    }
}

/// 主题的布局层：记录用户拖到画布上的模块
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct UIThemeLayout {
    pub widgets: Vec<UIThemeWidget>,
}

/// 界面主题（`.lui` 文件结构）：纯数据，不含任何可执行内容
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct UITheme {
    pub format: String,
    pub version: u32,
    pub id: String,
    pub name: String,
    pub author: String,
    pub builtin: bool,
    pub tokens: UIThemeTokens,
    pub nav: UIThemeNav,
    pub home: UIThemeHome,
    pub background: UIThemeBackground,
    pub layout: UIThemeLayout,
    /// 被用户删除的内置组件 id
    pub hidden: Vec<String>,
    pub created_at: String,
}

impl Default for UITheme {
    fn default() -> Self {
        Self {
            format: default_format(),
            version: default_version(),
            id: "lanyou-default".to_string(),
            name: "蓝柚默认".to_string(),
            author: default_author(),
            builtin: true,
            tokens: UIThemeTokens::default(),
            nav: UIThemeNav::default(),
            home: UIThemeHome::default(),
            background: UIThemeBackground::default(),
            layout: UIThemeLayout::default(),
            hidden: Vec::new(),
            created_at: "2026-01-01T00:00:00.000Z".to_string(),
        }
    }
}

impl UITheme {
    /// 收敛外部输入：枚举兜底、数值夹取、补齐必要导航项
    pub fn sanitize(mut self) -> Self {
        self.format = "lanyou-ui".to_string();
        self.version = 1;
        self.id = sanitize_id(&self.id);
        self.name = clamp_text(&self.name, 40, "未命名主题");
        self.author = clamp_text(&self.author, 40, "LanyouLauncher");

        self.tokens.primary = if is_hex_color(&self.tokens.primary) {
            self.tokens.primary.clone()
        } else {
            default_primary()
        };
        self.tokens.radius = self.tokens.radius.clamp(2, 14);
        self.tokens.font = pick(&self.tokens.font, &["system", "serif", "mono"], default_font());
        self.tokens.button_shape = pick(
            &self.tokens.button_shape,
            &["rounded", "pill", "square"],
            default_button_shape(),
        );
        self.tokens.density = pick(
            &self.tokens.density,
            &["compact", "normal", "relaxed"],
            default_density(),
        );

        self.nav.position = pick(
            &self.nav.position,
            &["bottom", "top", "left", "right"],
            default_nav_position(),
        );
        self.nav.style = pick(
            &self.nav.style,
            &["text", "pill", "underline"],
            default_nav_style(),
        );

        // 允许用户删掉任意导航项；全部删光时回退到默认入口，保证界面还能用
        let mut items: Vec<String> = Vec::new();
        for item in self.nav.items.iter() {
            if REQUIRED_NAV_ITEMS.contains(&item.as_str()) && !items.contains(item) {
                items.push(item.clone());
            }
        }
        if items.is_empty() {
            items = default_nav_items();
        }
        self.nav.items = items;

        self.home.layout = pick(
            &self.home.layout,
            &["split", "center", "stack"],
            default_home_layout(),
        );
        self.home.hidden.retain(|key| {
            ["version", "actions", "launch"].contains(&key.as_str())
        });

        self.background.opacity = self.background.opacity.clamp(0.2, 1.0);
        self.background.blur = self.background.blur.clamp(0.0, 20.0);
        if self.background.wallpaper.trim().is_empty() {
            self.background.wallpaper = default_wallpaper();
        }
        self.background.image = self.background.image.chars().take(1024).collect();

        // 内置组件删除记录：只保留短 id，避免外部文件塞入异常长字符串
        self.hidden.retain(|key| {
            !key.is_empty()
                && key.len() <= 64
                && key
                    .chars()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '.' || c == '-')
        });
        self.hidden.dedup();
        self.hidden.truncate(80);

        // 画布模块：丢弃未知类型，位置与透明度夹取到合法区间
        self.layout.widgets.retain(|widget| {
            WIDGET_KINDS.contains(&widget.kind.as_str()) && !widget.id.trim().is_empty()
        });
        self.layout.widgets.truncate(24);
        for widget in self.layout.widgets.iter_mut() {
            widget.x = widget.x.clamp(0.0, 96.0);
            widget.y = widget.y.clamp(0.0, 96.0);
            widget.opacity = widget.opacity.clamp(0.3, 1.0);
            widget.scale = pick(&widget.scale, &["sm", "md", "lg"], "md".to_string());
            widget.scope = pick(&widget.scope, &WIDGET_SCOPES, "all".to_string());
            widget.text = widget.text.chars().take(80).collect();
            widget.radius = widget.radius.map(|radius| radius.min(28));
        }
        self
    }
}

/// id 只允许字母、数字、短横线和下划线，防止拼出目录穿越
pub fn sanitize_id(id: &str) -> String {
    let cleaned: String = id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .take(64)
        .collect();
    if cleaned.is_empty() {
        format!("theme-{}", std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0))
    } else {
        cleaned
    }
}

fn clamp_text(value: &str, max: usize, fallback: &str) -> String {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        fallback.to_string()
    } else {
        trimmed.chars().take(max).collect()
    }
}

fn pick(value: &str, allowed: &[&str], fallback: String) -> String {
    if allowed.contains(&value) {
        value.to_string()
    } else {
        fallback
    }
}

fn is_hex_color(value: &str) -> bool {
    let bytes = value.as_bytes();
    if !(bytes.len() == 4 || bytes.len() == 7) || bytes[0] != b'#' {
        return false;
    }
    bytes[1..].iter().all(|b| b.is_ascii_hexdigit())
}
