use crate::state::app_state::AppState;
use futures_util::StreamExt;
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::Emitter;
use tokio::io::{AsyncSeekExt, AsyncWriteExt};

pub mod curseforge;
pub mod modrinth;

/// 超过该体积才启用分块并行；小文件直接单连接，避免无谓的连接开销
const CHUNK_MIN_SIZE: u64 = 8 * 1024 * 1024;
/// 最多同时发起的 Range 请求数。
/// 这些是异步连接而不是系统线程，几乎不占 CPU，低配电脑也能安全使用
const CHUNK_MAX_COUNT: u64 = 16;
/// 每个分块的写缓冲大小，减少系统调用次数
const WRITE_BUFFER_SIZE: usize = 512 * 1024;

/// 下载进度统计，按时间节流上报
struct DownloadProgress {
    app: tauri::AppHandle,
    id: String,
    current: AtomicU64,
    total: AtomicU64,
    last_emit: Mutex<Instant>,
}

impl DownloadProgress {
    fn new(app: &tauri::AppHandle, id: &str) -> Self {
        Self {
            app: app.clone(),
            id: id.to_string(),
            current: AtomicU64::new(0),
            total: AtomicU64::new(0),
            last_emit: Mutex::new(Instant::now() - Duration::from_millis(150)),
        }
    }

    fn set_total(&self, total: u64) {
        self.total.store(total, Ordering::SeqCst);
    }

    /// 换源重试前清零已下载字节，避免进度虚高
    fn reset(&self) {
        self.current.store(0, Ordering::SeqCst);
        self.total.store(0, Ordering::SeqCst);
    }

    fn add(&self, bytes: u64) {
        self.current.fetch_add(bytes, Ordering::Relaxed);
        self.emit(false, "mod.downloadingFile");
    }

    fn emit(&self, force: bool, status: &str) {
        if !force {
            let Ok(mut last) = self.last_emit.lock() else {
                return;
            };
            if last.elapsed() < Duration::from_millis(120) {
                return;
            }
            *last = Instant::now();
        }
        let total = self.total.load(Ordering::SeqCst);
        let current = self.current.load(Ordering::SeqCst).min(if total > 0 { total } else { u64::MAX });
        let _ = self.app.emit(
            "download-progress",
            crate::models::version::DownloadProgress {
                id: self.id.clone(),
                task_type: "mod_download".to_string(),
                total,
                current,
                status: status.to_string(),
                speed: None,
                stage: None,
            },
        );
    }
}

/// 下载 Mod / 插件文件到本地
///
/// - 多个候选地址依次尝试，单个地址失败会重试一次
/// - 直接流式写盘，避免整文件读入内存
/// - 大文件按 Range 分块并行，显著提升国内 CDN 下载速度
pub async fn download_to_path(
    state: &AppState,
    app: &tauri::AppHandle,
    progress_id: &str,
    urls: &[String],
    dest: &Path,
) -> Result<(), String> {
    if let Some(parent) = dest.parent() {
        tokio::fs::create_dir_all(parent)
            .await
            .map_err(|e| e.to_string())?;
    }

    let progress = Arc::new(DownloadProgress::new(app, progress_id));
    progress.emit(true, "mod.downloadingFile");

    let mut last_error = String::new();
    for url in urls {
        for _ in 0..2 {
            match download_once(state, &progress, url, dest).await {
                Ok(()) => {
                    progress.emit(true, "mod.downloadComplete");
                    return Ok(());
                }
                Err(error) => {
                    last_error = error;
                    progress.reset();
                    let _ = tokio::fs::remove_file(dest).await;
                }
            }
        }
    }

    Err(last_error)
}

async fn download_once(
    state: &AppState,
    progress: &DownloadProgress,
    url: &str,
    dest: &Path,
) -> Result<(), String> {
    // 直接用 GET 探测，省掉一次 HEAD 往返；同一个响应在不需要分块时直接复用
    let response = state
        .http_client
        .get(url)
        .header(reqwest::header::ACCEPT_ENCODING, "identity")
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(format!("HTTP {}", response.status()));
    }

    let total = response.content_length().unwrap_or(0);
    let supports_range = response
        .headers()
        .get(reqwest::header::ACCEPT_RANGES)
        .and_then(|value| value.to_str().ok())
        .map(|value| value.contains("bytes"))
        .unwrap_or(false);

    if total >= CHUNK_MIN_SIZE && supports_range {
        drop(response);
        // 按文件体积自适应并发数：大文件多连接吃满带宽，小文件不浪费连接
        let chunks = (total / CHUNK_MIN_SIZE).clamp(2, CHUNK_MAX_COUNT);
        if chunked_download(state, progress, url, dest, total, chunks)
            .await
            .is_ok()
        {
            return Ok(());
        }
        let _ = tokio::fs::remove_file(dest).await;
        progress.reset();

        // 分块失败（服务器忽略 Range 等）时退回单连接流式下载
        let response = state
            .http_client
            .get(url)
            .header(reqwest::header::ACCEPT_ENCODING, "identity")
            .send()
            .await
            .map_err(|e| e.to_string())?;
        if !response.status().is_success() {
            return Err(format!("HTTP {}", response.status()));
        }
        return stream_response(response, progress, dest).await;
    }

    progress.set_total(total);
    stream_response(response, progress, dest).await
}

/// 单连接流式下载（复用已建立的响应，不再重复请求）
async fn stream_response(
    response: reqwest::Response,
    progress: &DownloadProgress,
    dest: &Path,
) -> Result<(), String> {
    progress.set_total(response.content_length().unwrap_or(0));
    let file = tokio::fs::File::create(dest)
        .await
        .map_err(|e| e.to_string())?;
    let mut writer = tokio::io::BufWriter::with_capacity(WRITE_BUFFER_SIZE, file);
    let mut stream = response.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| e.to_string())?;
        writer.write_all(&chunk).await.map_err(|e| e.to_string())?;
        progress.add(chunk.len() as u64);
    }
    writer.flush().await.map_err(|e| e.to_string())?;

    let total = progress.total.load(Ordering::SeqCst);
    if total > 0 && progress.current.load(Ordering::SeqCst) < total {
        return Err("incomplete download".to_string());
    }
    Ok(())
}

/// 分块并行下载
///
/// 每个分块是一个异步任务，共享同一个 HTTP 客户端连接池；
/// 除网络 I/O 外的 CPU 开销可以忽略，不会因为核数少而拖慢系统。
async fn chunked_download(
    state: &AppState,
    progress: &DownloadProgress,
    url: &str,
    dest: &Path,
    total: u64,
    chunks: u64,
) -> Result<(), String> {
    progress.set_total(total);

    // 预分配文件，保证各分块可以并发写入各自区间
    let file = tokio::fs::File::create(dest)
        .await
        .map_err(|e| e.to_string())?;
    file.set_len(total).await.map_err(|e| e.to_string())?;
    drop(file);

    let done = Arc::new(AtomicU64::new(0));
    let chunk_size = total / chunks;
    let mut join_set = tokio::task::JoinSet::new();
    for index in 0..chunks {
        let start = index * chunk_size;
        let end = if index == chunks - 1 {
            total - 1
        } else {
            start + chunk_size - 1
        };
        let client = state.http_client.clone();
        let url = url.to_string();
        let dest = dest.to_path_buf();
        let done = done.clone();
        join_set.spawn(async move {
            download_range(&client, &url, &dest, start, end, &done).await
        });
    }

    // 汇总各分块已写入字节并节流上报
    let app = progress.app.clone();
    let id = progress.id.clone();
    let done_watch = done.clone();
    let reporter = tokio::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_millis(150)).await;
            let current = done_watch.load(Ordering::Relaxed);
            let _ = app.emit(
                "download-progress",
                crate::models::version::DownloadProgress {
                    id: id.clone(),
                    task_type: "mod_download".to_string(),
                    total,
                    current: current.min(total),
                    status: "mod.downloadingFile".to_string(),
                    speed: None,
                    stage: None,
                },
            );
            if current >= total {
                break;
            }
        }
    });

    let result = async {
        while let Some(res) = join_set.join_next().await {
            res.map_err(|e| e.to_string())??;
        }
        Ok::<(), String>(())
    }
    .await;
    reporter.abort();

    if result.is_ok() {
        progress.current.store(total, Ordering::SeqCst);
    }
    result
}

async fn download_range(
    client: &reqwest::Client,
    url: &str,
    dest: &Path,
    start: u64,
    end: u64,
    done: &Arc<AtomicU64>,
) -> Result<(), String> {
    let response = client
        .get(url)
        .header(reqwest::header::ACCEPT_ENCODING, "identity")
        .header(reqwest::header::RANGE, format!("bytes={}-{}", start, end))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    // 必须返回 206，否则说明服务器忽略了 Range，继续按偏移写入会损坏文件
    if response.status() != reqwest::StatusCode::PARTIAL_CONTENT {
        return Err(format!("HTTP {}", response.status()));
    }

    let mut file = tokio::fs::OpenOptions::new()
        .write(true)
        .open(dest)
        .await
        .map_err(|e| e.to_string())?;
    file.seek(std::io::SeekFrom::Start(start))
        .await
        .map_err(|e| e.to_string())?;
    let mut writer = tokio::io::BufWriter::with_capacity(WRITE_BUFFER_SIZE, file);

    let mut stream = response.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| e.to_string())?;
        writer
            .write_all(&chunk)
            .await
            .map_err(|e| e.to_string())?;
        done.fetch_add(chunk.len() as u64, Ordering::Relaxed);
    }
    writer.flush().await.map_err(|e| e.to_string())?;
    Ok(())
}
