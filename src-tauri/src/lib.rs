#[cfg(desktop)]
mod moved;
#[cfg(target_os = "ios")]
mod page;
#[cfg(desktop)]
mod remind;
#[cfg(desktop)]
mod update;
#[cfg(target_os = "linux")]
mod voice;
use serde_json::Value;
#[tauri::command]
async fn workspace(request: Value) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || lemmahop_core::any(request))
        .await
        .map_err(|e| e.to_string())?
}
// Lasts as long as Any goes on reporting changes.
#[tauri::command]
async fn watch(request: Value, on_event: tauri::ipc::Channel<()>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        lemmahop_core::live::watch(&request, || {
            let _ = on_event.send(());
        })
    })
    .await
    .map_err(|e| e.to_string())?
}
// The same for the lesson that is open, with what is being typed on another device.
#[tauri::command]
async fn watch_lesson(request: Value, on_event: tauri::ipc::Channel<Value>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        lemmahop_core::records::watch(&request, |news| {
            let _ = on_event.send(news);
        })
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
fn leave_lesson() {
    lemmahop_core::records::stop()
}
#[tauri::command]
async fn identity(action: String) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || lemmahop_core::identity::identity(&action))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn link_any(words: String) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || lemmahop_core::identity::link(words))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn protect_any(words: String, linked: bool) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || lemmahop_core::identity::protect(words, linked))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn extract(kind: String, source: String) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || lemmahop_core::material::extract(kind, source))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn fetch_link(link: String) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || lemmahop_core::material::fetch(link))
        .await
        .map_err(|e| e.to_string())?
        .map(tauri::ipc::Response::new)
}
#[tauri::command]
async fn feedback(title: String, body: String, image: Option<String>) -> Result<u64, String> {
    tauri::async_runtime::spawn_blocking(move || {
        lemmahop_core::feedback::submit(&title, &body, image.as_deref())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn feedback_direct() -> bool {
    tauri::async_runtime::spawn_blocking(lemmahop_core::feedback::direct)
        .await
        .unwrap_or(false)
}
#[tauri::command]
async fn feedback_draft(
    app: tauri::AppHandle,
    title: String,
    body: String,
    image: Option<String>,
) -> Result<Option<String>, String> {
    use tauri::Manager;
    let dir = app.path().download_dir().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        lemmahop_core::feedback::draft(&dir, &title, &body, image.as_deref())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn studio(app: tauri::AppHandle, request: Value) -> Result<String, String> {
    use tauri::Manager;
    let dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || lemmahop_core::studio::run(request, &dir))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn tutor(request: Value, on_event: tauri::ipc::Channel<Value>) -> Result<Value, Value> {
    tauri::async_runtime::spawn_blocking(move || {
        lemmahop_core::tutor::run(request, |event| {
            let _ = on_event.send(event);
        })
    })
    .await
    .unwrap_or_else(|_| {
        Err(serde_json::json!({"code":"failed","message":"The tutor could not answer. Try again."}))
    })
}
#[tauri::command]
fn tutor_cancel(id: String) {
    lemmahop_core::tutor::cancel(&id)
}
#[tauri::command]
async fn tutor_tools() -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(lemmahop_core::connect::tools)
        .await
        .map_err(|e| e.to_string())
}
// Sign in, install or pay per use without a terminal. Ends with tutor_cancel.
#[tauri::command]
async fn tutor_connect(
    request: Value,
    on_event: tauri::ipc::Channel<Value>,
) -> Result<Value, Value> {
    tauri::async_runtime::spawn_blocking(move || {
        lemmahop_core::connect::run(request, |event| {
            let _ = on_event.send(event);
        })
    })
    .await
    .unwrap_or_else(|_| Err(serde_json::json!({"code":"failed","message":"That did not work."})))
}
// The browser of the computer shows web pages, never the window of the app.
#[tauri::command]
fn open_link(url: String) -> Result<(), String> {
    lemmahop_core::connect::open_link(&url)
}
// A Python with PyTorch in the folder of the app. The setup ends with tutor_cancel.
#[tauri::command]
async fn python_local(
    app: tauri::AppHandle,
    request: Value,
    on_event: tauri::ipc::Channel<Value>,
) -> Result<Value, Value> {
    use tauri::Manager;
    let failed = || serde_json::json!({"code":"failed","message":"That did not work."});
    let dir = app.path().app_local_data_dir().map_err(|_| failed())?;
    tauri::async_runtime::spawn_blocking(move || {
        lemmahop_core::python::run(request, &dir, |event| {
            let _ = on_event.send(event);
        })
    })
    .await
    .unwrap_or_else(|_| Err(failed()))
}
// Desktop webviews do not consistently support blob downloads. Only create
// new notebooks in Downloads. The caller cannot supply a directory or extension.
#[tauri::command]
async fn export_notebook(
    app: tauri::AppHandle,
    name: String,
    data: Value,
) -> Result<String, String> {
    use tauri::Manager;
    let dir = app.path().download_dir().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        lemmahop_core::notebook::write_notebook(&dir, &name, &data)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn export_certificate(
    app: tauri::AppHandle,
    name: String,
    kind: String,
    data: String,
) -> Result<String, String> {
    use tauri::Manager;
    let dir = app.path().download_dir().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        lemmahop_core::notebook::write_certificate(&dir, &name, &kind, &data)
    })
    .await
    .map_err(|e| e.to_string())?
}

// Linux and Windows open the dialog from the page. A Mac needs the app for it.
#[cfg(desktop)]
#[tauri::command]
fn print_page(window: tauri::WebviewWindow) -> Result<(), String> {
    window.print().map_err(|e| e.to_string())
}

// Programs the app started for itself. They end with it, also before an update.
fn stop_all() {
    #[cfg(target_os = "linux")]
    let _ = lemmahop_core::mic::stop(true);
    #[cfg(target_os = "linux")]
    voice::hush();
    lemmahop_core::tutor::stop();
    lemmahop_core::python::stop();
    lemmahop_core::live::stop();
    lemmahop_core::records::stop();
    lemmahop_core::identity::stop()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(desktop)]
    if std::env::args().nth(1).as_deref() == Some("--remind") {
        return remind::show();
    }
    #[cfg(desktop)]
    moved::data();
    let app = tauri::Builder::default();
    // The icon clicked again shows the window that is open. A second one could not open the
    // same account. macOS does this by itself.
    #[cfg(windows)]
    let app = app.plugin(tauri_plugin_single_instance::init(|app, _, _| {
        for window in tauri::Manager::webview_windows(app).values() {
            let _ = window.unminimize();
            let _ = window.set_focus();
        }
    }));
    #[cfg(desktop)]
    let app = update::add(app);
    app.invoke_handler(tauri::generate_handler![
        workspace,
        watch,
        watch_lesson,
        leave_lesson,
        export_notebook,
        export_certificate,
        identity,
        link_any,
        protect_any,
        extract,
        fetch_link,
        feedback,
        feedback_direct,
        feedback_draft,
        studio,
        tutor,
        tutor_cancel,
        tutor_tools,
        tutor_connect,
        open_link,
        python_local,
        #[cfg(desktop)]
        print_page,
        #[cfg(desktop)]
        remind::reminder,
        #[cfg(desktop)]
        remind::reminder_possible,
        #[cfg(desktop)]
        remind::reminder_try,
        #[cfg(desktop)]
        update::app_version,
        #[cfg(desktop)]
        update::update_check,
        #[cfg(desktop)]
        update::update_install,
        #[cfg(target_os = "linux")]
        voice::voices,
        #[cfg(target_os = "linux")]
        voice::say,
        #[cfg(target_os = "linux")]
        voice::hush
    ])
    .setup(|_app| {
        #[cfg(target_os = "ios")]
        page::set_up(_app.handle());
        Ok(())
    })
    .build(tauri::generate_context!())
    .expect("launch failed")
    .run(|_, event| {
        // iOS closes connections while the app is not on the screen.
        #[cfg(target_os = "ios")]
        if let tauri::RunEvent::WindowEvent { event, .. } = &event {
            let front = match event {
                tauri::WindowEvent::Focused(front) => Some(*front),
                tauri::WindowEvent::Resumed => Some(true),
                _ => None,
            };
            if let Some(front) = front {
                lemmahop_core::identity::front(front)
            }
        }
        if matches!(event, tauri::RunEvent::Exit) {
            stop_all()
        }
    });
}
