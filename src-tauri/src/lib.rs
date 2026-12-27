use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

/// Open one AI account in its own window with isolated session storage.
/// Desktop (Windows): each account gets its own WebView2 data directory
/// under <app-data>/accounts/<id>, so logins never mix between accounts.
/// Android: Tauri opens a new webview window; Android WebView profile
/// isolation depends on the device WebView version, so accounts of the
/// same provider may share a session on some phones (see README).
/// Login always happens on the provider's own page; this app never sees
/// or stores passwords.
#[tauri::command]
fn open_account(app: tauri::AppHandle, id: String, title: String, url: String) -> Result<(), String> {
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
    }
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![open_account, close_account])
        .run(tauri::generate_context!())
        .expect("error while running AI Adda");
}
