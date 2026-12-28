use std::io::{Read, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::time::Duration;
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

/// Open one AI account in its own window with isolated session storage.
/// Desktop (Windows): each account gets its own WebView2 data directory
/// under <app-data>/accounts/<id>, so logins never mix between accounts.
/// If a proxy URL (http:// or socks5://, optionally with user:pass@) is
/// given, it is applied to this account's window only via proxy_url.
/// Note: WebView2 only receives host:port from wry — proxy credentials
/// do not reach it, so an authenticated proxy may show a login prompt
/// (or error 407) inside the window. See README.
/// Android: proxy assignment is stored by the app but Android WebView
/// has no per-window proxy API in Tauri, so it is not applied there.
/// Login always happens on the provider's own page; this app never sees
/// or stores provider passwords.
#[tauri::command]
fn open_account(
    app: tauri::AppHandle,
    id: String,
    title: String,
    url: String,
    proxy: Option<String>,
) -> Result<(), String> {
    let label = format!("acct-{id}");
    if let Some(win) = app.get_webview_window(&label) {
        let _ = win.show();
        let _ = win.set_focus();
        return Ok(());
    }
    let parsed: tauri::Url = url.parse().map_err(|e| format!("bad url: {e}"))?;
    let mut builder = WebviewWindowBuilder::new(&app, &label, WebviewUrl::External(parsed))
        .title(title)
        .inner_size(1100.0, 800.0);
    #[cfg(desktop)]
    {
        let dir = app
            .path()
            .app_data_dir()
            .map_err(|e| e.to_string())?
            .join("accounts")
            .join(&id);
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        builder = builder.data_directory(dir);
        if let Some(p) = proxy.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            let proxy_url: tauri::Url = p.parse().map_err(|_| "bad proxy url".to_string())?;
            if !matches!(proxy_url.scheme(), "http" | "socks5") || proxy_url.host_str().is_none() {
                return Err("proxy must be http:// or socks5:// with a host".into());
            }
            builder = builder.proxy_url(proxy_url);
        }
    }
    #[cfg(not(desktop))]
    let _ = proxy;
    builder.build().map_err(|e| e.to_string())?;
    Ok(())
}

/// Close one account's desk window (sleeping desk) to free memory.
/// The isolated session data directory stays on disk, so waking the
/// desk reopens the same signed-in session.
#[tauri::command]
fn close_account(app: tauri::AppHandle, id: String) -> Result<(), String> {
    let label = format!("acct-{id}");
    if let Some(win) = app.get_webview_window(&label) {
        win.close().map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn b64(input: &[u8]) -> String {
    const T: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::new();
    for chunk in input.chunks(3) {
        let b = [chunk[0], *chunk.get(1).unwrap_or(&0), *chunk.get(2).unwrap_or(&0)];
        let n = ((b[0] as u32) << 16) | ((b[1] as u32) << 8) | b[2] as u32;
        out.push(T[(n >> 18) as usize & 63] as char);
        out.push(T[(n >> 12) as usize & 63] as char);
        out.push(if chunk.len() > 1 { T[(n >> 6) as usize & 63] as char } else { '=' });
        out.push(if chunk.len() > 2 { T[n as usize & 63] as char } else { '=' });
    }
    out
}

struct ProxyParts {
    scheme: String,
    username: String,
    password: String,
    host: String,
    port: u16,
}

fn parse_proxy(raw: &str) -> Result<ProxyParts, String> {
    let u: tauri::Url = raw.trim().parse().map_err(|_| "proxy format ভুল".to_string())?;
    if !matches!(u.scheme(), "http" | "socks5") {
        return Err("শুধু http:// বা socks5:// proxy চলবে".into());
    }
    let host = u.host_str().ok_or("proxy host নেই")?.to_string();
    let port = u.port().ok_or("proxy port নেই")?;
    let decode = |s: &str| {
        let bytes = s.as_bytes();
        let mut out = Vec::new();
        let mut i = 0;
        while i < bytes.len() {
            if bytes[i] == b'%' && i + 2 < bytes.len() {
                if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                    out.push(v);
                    i += 3;
                    continue;
                }
            }
            out.push(bytes[i]);
            i += 1;
        }
        String::from_utf8_lossy(&out).into_owned()
    };
    Ok(ProxyParts {
        scheme: u.scheme().to_string(),
        username: decode(u.username()),
        password: decode(u.password().unwrap_or("")),
        host,
        port,
    })
}

/// Real proxy test: TCP connect + protocol handshake.
/// HTTP: CONNECT example.com:443 (with Proxy-Authorization if given);
/// 407 means the proxy rejected the username/password.
/// SOCKS5: greeting + username/password auth + CONNECT example.com:443.
/// Returns a human-readable result. Never logs credentials.
#[tauri::command]
fn test_proxy(proxy: String) -> Result<String, String> {
    let p = parse_proxy(&proxy)?;
    let addr = format!("{}:{}", p.host, p.port)
        .to_socket_addrs()
        .map_err(|e| format!("❌ Host খুঁজে পাওয়া যায়নি (DNS): {e}"))?
        .next()
        .ok_or("❌ Host খুঁজে পাওয়া যায়নি")?;
    let mut stream = TcpStream::connect_timeout(&addr, Duration::from_secs(8))
        .map_err(|e| format!("❌ Proxy-তে connect হয়নি ({}:{}): {e}", p.host, p.port))?;
    let _ = stream.set_read_timeout(Some(Duration::from_secs(8)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(8)));

    if p.scheme == "http" {
        let mut req = String::from("CONNECT example.com:443 HTTP/1.1\r\nHost: example.com:443\r\n");
        if !p.username.is_empty() {
            req += &format!(
                "Proxy-Authorization: Basic {}\r\n",
                b64(format!("{}:{}", p.username, p.password).as_bytes())
            );
        }
        req += "\r\n";
        stream.write_all(req.as_bytes()).map_err(|e| e.to_string())?;
        let mut buf = [0u8; 1024];
        let n = stream.read(&mut buf).map_err(|e| e.to_string())?;
        let resp = String::from_utf8_lossy(&buf[..n]).into_owned();
        let status = resp.lines().next().unwrap_or("").to_string();
        if status.contains(" 200") {
            Ok(format!("✅ HTTP proxy কাজ করছে — CONNECT সফল ({status})"))
        } else if status.contains(" 407") {
            Err("❌ Error 407 — proxy username/password ভুল বা মেয়াদ শেষ। Provider-এর dashboard থেকে সঠিক login নাও।".into())
        } else {
            Err(format!("❌ Proxy উত্তর দিয়েছে কিন্তু CONNECT হয়নি: {status}"))
        }
    } else {
        stream.write_all(&[0x05, 0x02, 0x00, 0x02]).map_err(|e| e.to_string())?;
        let mut buf = [0u8; 512];
        let n = stream.read(&mut buf).map_err(|e| e.to_string())?;
        if n < 2 || buf[0] != 0x05 {
            return Err("❌ এটা SOCKS5 proxy বলে মনে হচ্ছে না (greeting fail)।".into());
        }
        match buf[1] {
            0x00 => {}
            0x02 => {
                if p.username.is_empty() {
                    return Err("❌ Proxy login চাইছে, কিন্তু username/password দেওয়া নেই (407-ধরনের error)।".into());
                }
                if p.username.len() > 255 || p.password.len() > 255 {
                    return Err("❌ Username/password অনেক লম্বা।".into());
                }
                let mut auth = vec![0x01, p.username.len() as u8];
                auth.extend_from_slice(p.username.as_bytes());
                auth.push(p.password.len() as u8);
                auth.extend_from_slice(p.password.as_bytes());
                stream.write_all(&auth).map_err(|e| e.to_string())?;
                let n = stream.read(&mut buf).map_err(|e| e.to_string())?;
                if n < 2 || buf[1] != 0x00 {
                    return Err("❌ SOCKS5 login fail — username/password ভুল (407-ধরনের error)। Provider-এর dashboard থেকে সঠিক login নাও।".into());
                }
            }
            0xFF => return Err("❌ Proxy কোনো auth method মানছে না।".into()),
            _ => return Err("❌ SOCKS5 greeting-এ অচেনা উত্তর।".into()),
        }
        let mut req = vec![0x05, 0x01, 0x00, 0x03, 11];
        req.extend_from_slice(b"example.com");
        req.extend_from_slice(&443u16.to_be_bytes());
        stream.write_all(&req).map_err(|e| e.to_string())?;
        let n = stream.read(&mut buf).map_err(|e| e.to_string())?;
        if n >= 2 && buf[1] == 0x00 {
            Ok("✅ SOCKS5 proxy কাজ করছে — login + CONNECT সফল".into())
        } else {
            Err(format!(
                "❌ SOCKS5 CONNECT fail (reply code {}) — proxy হয়তো target block করছে বা মেয়াদ শেষ।",
                if n >= 2 { buf[1] } else { 255 }
            ))
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![open_account, close_account, test_proxy])
        .run(tauri::generate_context!())
        .expect("error while running AI Adda");
}
