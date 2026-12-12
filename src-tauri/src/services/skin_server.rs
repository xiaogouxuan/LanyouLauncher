use crate::models::account::Account;
use base64::Engine;
use rsa::pkcs1v15::SigningKey;
use rsa::pkcs8::{EncodePublicKey, LineEnding};
use rsa::signature::{SignatureEncoding, Signer};
use rsa::RsaPrivateKey;
use sha1::Sha1;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;
use tiny_http::{Header, Response, Server};

/// 本地 Yggdrasil 皮肤服务
///
/// 离线账号在游戏内没有官方档案，原版客户端只会显示默认皮肤。
/// 这里启动一个仅监听 127.0.0.1 的迷你 Yggdrasil 服务，并通过
/// authlib-injector 把它注入游戏，使单人存档里的皮肤与启动器显示一致。
pub struct SkinServer {
    /// 注入给 authlib-injector 的服务地址，如 http://127.0.0.1:12345
    pub url: String,
    /// 预取的 Yggdrasil 元数据（base64），避免游戏启动时再请求一次
    pub prefetched: String,
    stop: Arc<AtomicBool>,
    handle: Option<std::thread::JoinHandle<()>>,
}

impl SkinServer {
    fn shutdown(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
        if let Some(handle) = self.handle.take() {
            let _ = handle.join();
        }
    }
}

impl Drop for SkinServer {
    fn drop(&mut self) {
        self.shutdown();
    }
}

/// 按游戏进程 PID 保存皮肤服务，进程退出后关闭
fn registry() -> &'static Mutex<HashMap<u32, SkinServer>> {
    static SERVERS: OnceLock<Mutex<HashMap<u32, SkinServer>>> = OnceLock::new();
    SERVERS.get_or_init(|| Mutex::new(HashMap::new()))
}

/// 注册正在运行的皮肤服务
pub fn register(pid: u32, server: SkinServer) {
    if let Ok(mut servers) = registry().lock() {
        servers.insert(pid, server);
    }
}

/// 关闭并移除指定游戏进程的皮肤服务
pub fn stop(pid: u32) {
    if let Ok(mut servers) = registry().lock() {
        if let Some(mut server) = servers.remove(&pid) {
            server.shutdown();
        }
    }
}

/// 关闭全部皮肤服务（启动器退出时调用）
pub fn stop_all() {
    if let Ok(mut servers) = registry().lock() {
        for (_, mut server) in servers.drain() {
            server.shutdown();
        }
    }
}

struct SkinSigner {
    key: SigningKey<Sha1>,
    public_pem: String,
}

/// 皮肤签名密钥在一次运行期间复用，避免每次启动游戏都重新生成 RSA 密钥
fn signer() -> &'static SkinSigner {
    static SIGNER: OnceLock<SkinSigner> = OnceLock::new();
    SIGNER.get_or_init(|| {
        let mut rng = rand::thread_rng();
        let private = RsaPrivateKey::new(&mut rng, 2048).expect("生成皮肤签名密钥失败");
        let public_pem = private
            .to_public_key()
            .to_public_key_pem(LineEnding::LF)
            .unwrap_or_default();
        SkinSigner {
            key: SigningKey::new(private),
            public_pem,
        }
    })
}

fn base64_encode(data: &[u8]) -> String {
    base64::engine::general_purpose::STANDARD.encode(data)
}

/// 为离线账号启动本地皮肤服务；没有自定义皮肤时返回 None
pub fn start(account: &Account) -> Option<SkinServer> {
    let skin_path = account.skin_path.as_deref()?;
    let skin = std::fs::read(skin_path).ok()?;
    if skin.is_empty() {
        return None;
    }

    let server = Server::http("127.0.0.1:0").ok()?;
    let port = server.server_addr().to_ip()?.port();
    let base_url = format!("http://127.0.0.1:{}", port);

    // 与启动参数里的 auth_uuid 保持一致，游戏才会把这个档案当成当前玩家
    let profile_id = crate::services::auth::offline::generate_offline_uuid(&account.username)
        .replace('-', "")
        .to_lowercase();

    let signer = signer();

    let metadata = serde_json::json!({
        "meta": {
            "serverName": "LanyouLauncher",
            "implementationName": "LanyouLauncher",
            "implementationVersion": env!("CARGO_PKG_VERSION"),
        },
        "skinDomains": ["127.0.0.1", "localhost"],
        "signaturePublickey": signer.public_pem,
    });
    let metadata_body = serde_json::to_string(&metadata).ok()?;
    let prefetched = base64_encode(metadata_body.as_bytes());

    let texture_url = format!("{}/textures/{}.png", base_url, profile_id);
    // 与前端预览使用同一套像素规则判断 Steve / Alex，避免游戏内外模型不一致
    let model = if detect_slim(&skin) { "slim" } else { "classic" };
    let textures_payload = serde_json::json!({
        "timestamp": chrono::Utc::now().timestamp_millis(),
        "profileId": profile_id,
        "profileName": account.username,
        "textures": {
            "SKIN": {
                "url": texture_url,
                "metadata": { "model": model }
            }
        }
    });
    let value = base64_encode(
        &serde_json::to_vec(&textures_payload).ok()?,
    );
    let signature = base64_encode(&signer.key.sign(value.as_bytes()).to_vec());

    let profile_body = serde_json::json!({
        "id": profile_id,
        "name": account.username,
        "properties": [{
            "name": "textures",
            "value": value,
            "signature": signature,
        }],
    })
    .to_string();
    let profile_lookup_body = serde_json::json!([{
        "id": profile_id,
        "name": account.username,
    }])
    .to_string();

    let skin = Arc::new(skin);
    let stop_flag = Arc::new(AtomicBool::new(false));
    let stop_thread = stop_flag.clone();

    let handle = std::thread::spawn(move || {
        while !stop_thread.load(Ordering::SeqCst) {
            match server.recv_timeout(Duration::from_millis(300)) {
                Ok(Some(request)) => {
                    let path = request
                        .url()
                        .split('?')
                        .next()
                        .unwrap_or("")
                        .to_string();

                    if path.is_empty() || path == "/" || path == "/api/yggdrasil" {
                        respond_json(request, 200, metadata_body.clone());
                    } else if path.starts_with("/sessionserver/session/minecraft/profile/") {
                        respond_json(request, 200, profile_body.clone());
                    } else if path == "/api/profiles/minecraft" {
                        respond_json(request, 200, profile_lookup_body.clone());
                    } else if path.starts_with("/textures/") {
                        respond_bytes(request, 200, "image/png", &skin);
                    } else {
                        respond_json(request, 404, "{}".to_string());
                    }
                }
                Ok(None) => {}
                Err(_) => break,
            }
        }
    });

    Some(SkinServer {
        url: base_url,
        prefetched,
        stop: stop_flag,
        handle: Some(handle),
    })
}

/// 从皮肤 PNG 判断是否为 Alex（slim）模型
///
/// 与前端 `detectSlimFromImage` 使用相同的检测区域，
/// 确保启动器预览与游戏内模型完全一致。
fn detect_slim(skin: &[u8]) -> bool {
    let decoder = png::Decoder::new(std::io::Cursor::new(skin));
    let Ok(mut reader) = decoder.read_info() else {
        return false;
    };
    let mut buffer = vec![0; reader.output_buffer_size()];
    let Ok(info) = reader.next_frame(&mut buffer) else {
        return false;
    };
    // 64x32 是旧版经典皮肤，不可能是 Alex
    if info.height < info.width {
        return false;
    }
    let channels = match info.color_type {
        png::ColorType::Rgba => 4,
        png::ColorType::Rgb => 3,
        _ => return false,
    };
    let scale = info.width as f32 / 64.0;

    let region_is_transparent_or_black = |x: f32, y: f32, w: f32, h: f32| -> bool {
        let x0 = (x * scale).floor() as u32;
        let y0 = (y * scale).floor() as u32;
        let x1 = ((x + w) * scale).floor() as u32;
        let y1 = ((y + h) * scale).floor() as u32;
        for py in y0..y1.min(info.height) {
            for px in x0..x1.min(info.width) {
                let idx = ((py * info.width + px) as usize) * channels;
                let alpha = if channels == 4 { buffer[idx + 3] } else { 255 };
                let is_black = buffer[idx] == 0 && buffer[idx + 1] == 0 && buffer[idx + 2] == 0;
                if alpha != 0 && !(is_black && alpha == 255) {
                    return false;
                }
            }
        }
        true
    };

    region_is_transparent_or_black(50.0, 16.0, 2.0, 4.0)
        || region_is_transparent_or_black(54.0, 20.0, 2.0, 12.0)
        || region_is_transparent_or_black(42.0, 48.0, 2.0, 4.0)
        || region_is_transparent_or_black(46.0, 52.0, 2.0, 12.0)
}

fn respond_json(request: tiny_http::Request, status: u16, body: String) {
    let content_type =
        Header::from_bytes(&b"Content-Type"[..], &b"application/json; charset=utf-8"[..])
            .expect("valid header");
    let _ = request.respond(
        Response::from_string(body)
            .with_status_code(status)
            .with_header(content_type),
    );
}

fn respond_bytes(request: tiny_http::Request, status: u16, content_type: &str, data: &[u8]) {
    let header =
        Header::from_bytes(&b"Content-Type"[..], content_type.as_bytes()).expect("valid header");
    let _ = request.respond(
        Response::from_data(data.to_vec())
            .with_status_code(status)
            .with_header(header),
    );
}
