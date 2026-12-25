use std::fs::{self, OpenOptions};
use std::io::Write;
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::webview::{NewWindowResponse, WebviewWindowBuilder};
use tauri::{Manager, RunEvent, Url, WebviewUrl};

const WINDOW_LABEL: &str = "main";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DesktopConfig {
    pub app_root: PathBuf,
    pub node_binary: PathBuf,
    pub api_entry: PathBuf,
    pub migrations_dir: PathBuf,
    pub data_dir: PathBuf,
    pub log_path: PathBuf,
    pub port: u16,
    pub api_base_url: String,
}

struct SidecarState(Mutex<Option<Sidecar>>);

struct Sidecar {
    child: Child,
}

impl Sidecar {
    fn spawn(config: &DesktopConfig) -> Result<Self, String> {
        fs::create_dir_all(&config.data_dir).map_err(|error| {
            format!(
                "Could not create RoleplayMCP data directory {}: {error}",
                config.data_dir.display()
            )
        })?;
        let mut log = OpenOptions::new()
            .create(true)
            .append(true)
            .open(&config.log_path)
            .map_err(|error| {
                format!(
                    "Could not open RoleplayMCP desktop log {}: {error}",
                    config.log_path.display()
                )
            })?;
        let _ = writeln!(
            log,
            "\n--- RoleplayMCP desktop backend starting on 127.0.0.1:{} ---",
            config.port
        );
        let log_err = log
            .try_clone()
            .map_err(|error| format!("Could not share RoleplayMCP desktop log handle: {error}"))?;
        let child = Command::new(&config.node_binary)
            .arg(&config.api_entry)
            .current_dir(&config.app_root)
            .env("ROLEPLAY_PACKAGED", "1")
            .env("ROLEPLAY_DESKTOP", "1")
            .env("ROLEPLAY_DATA_DIR", &config.data_dir)
            .env("ROLEPLAY_MIGRATIONS_DIR", &config.migrations_dir)
            .env("ROLEPLAY_WEB_HOST", "127.0.0.1")
            .env("ROLEPLAY_WEB_PORT", config.port.to_string())
            .env_remove("ROLEPLAY_API_TOKEN")
            .env_remove("ROLEPLAY_OPEN_BROWSER")
            .stdin(Stdio::null())
            .stdout(Stdio::from(log))
            .stderr(Stdio::from(log_err))
            .spawn()
            .map_err(|error| {
                format!(
                    "Could not start the bundled RoleplayMCP backend ({}): {error}",
                    config.node_binary.display()
                )
            })?;
        Ok(Self { child })
    }

    fn stop(&mut self) {
        if matches!(self.child.try_wait(), Ok(Some(_))) {
            return;
        }
        #[cfg(unix)]
        {
            // SAFETY: the pid belongs to the child process we spawned and have not reaped yet.
            unsafe {
                libc::kill(self.child.id() as libc::pid_t, libc::SIGTERM);
            }
        }
        #[cfg(not(unix))]
        {
            let _ = self.child.kill();
        }
        let deadline = Instant::now() + Duration::from_secs(3);
        loop {
            match self.child.try_wait() {
                Ok(Some(_)) => return,
                Ok(None) if Instant::now() < deadline => {
                    std::thread::sleep(Duration::from_millis(50));
                }
                _ => break,
            }
        }
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

impl Drop for Sidecar {
    fn drop(&mut self) {
        self.stop();
    }
}

fn env_value(env: &impl Fn(&str) -> Option<String>, key: &str) -> Option<String> {
    env(key).filter(|value| !value.trim().is_empty())
}

fn has_backend(root: &Path) -> bool {
    let node = root
        .join("node")
        .join("bin")
        .join(if cfg!(windows) { "node.exe" } else { "node" });
    node.is_file()
        && root.join("packages/web/dist/index.js").is_file()
        && root
            .join("packages/core/drizzle/meta/_journal.json")
            .is_file()
}

fn find_app_root(executable: &Path) -> Option<PathBuf> {
    let mut current = executable.parent()?;
    loop {
        if has_backend(current) {
            return Some(current.to_path_buf());
        }
        current = current.parent()?;
    }
}

fn default_data_dir(env: &impl Fn(&str) -> Option<String>) -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        let base = env_value(env, "LOCALAPPDATA")
            .map(PathBuf::from)
            .or_else(|| {
                env_value(env, "USERPROFILE")
                    .map(|home| PathBuf::from(home).join("AppData").join("Local"))
            })
            .unwrap_or_else(|| PathBuf::from("."));
        return base.join("RoleplayMCP").join("data");
    }
    #[cfg(target_os = "macos")]
    {
        let base = env_value(env, "HOME")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("."));
        return base
            .join("Library")
            .join("Application Support")
            .join("RoleplayMCP")
            .join("data");
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        let base = env_value(env, "XDG_DATA_HOME")
            .map(PathBuf::from)
            .or_else(|| {
                env_value(env, "HOME").map(|home| PathBuf::from(home).join(".local").join("share"))
            })
            .unwrap_or_else(|| PathBuf::from("."));
        base.join("roleplaymcp").join("data")
    }
}

fn resolve_data_dir(app_root: &Path, env: &impl Fn(&str) -> Option<String>) -> PathBuf {
    if let Some(data_dir) = env_value(env, "ROLEPLAY_DATA_DIR") {
        return PathBuf::from(data_dir);
    }
    if app_root.file_name().and_then(|name| name.to_str()) == Some("app") {
        if let Some(parent) = app_root.parent() {
            return parent.join("data");
        }
    }
    default_data_dir(env)
}

fn resolve_config_from(
    executable: &Path,
    env: &impl Fn(&str) -> Option<String>,
) -> Result<DesktopConfig, String> {
    let app_root = env_value(env, "ROLEPLAY_DESKTOP_APP_ROOT")
        .map(PathBuf::from)
        .or_else(|| find_app_root(executable))
        .ok_or_else(|| {
            "Could not locate the bundled RoleplayMCP app files. Reinstall RoleplayMCP.".to_string()
        })?;
    let node_binary = env_value(env, "ROLEPLAY_DESKTOP_NODE")
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            app_root
                .join("node")
                .join("bin")
                .join(if cfg!(windows) { "node.exe" } else { "node" })
        });
    let api_entry = env_value(env, "ROLEPLAY_DESKTOP_API_ENTRY")
        .map(PathBuf::from)
        .unwrap_or_else(|| app_root.join("packages/web/dist/index.js"));
    let migrations_dir = env_value(env, "ROLEPLAY_MIGRATIONS_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|| app_root.join("packages/core/drizzle"));
    let data_dir = resolve_data_dir(&app_root, env);
    let log_path = data_dir.join("desktop.log");
    let port = reserve_loopback_port()
        .map_err(|error| format!("Could not reserve a local RoleplayMCP port: {error}"))?;
    Ok(DesktopConfig {
        app_root,
        node_binary,
        api_entry,
        migrations_dir,
        data_dir,
        log_path,
        port,
        api_base_url: format!("http://127.0.0.1:{port}"),
    })
}

impl DesktopConfig {
    fn resolve() -> Result<Self, String> {
        let executable = std::env::current_exe()
            .map_err(|error| format!("Could not resolve RoleplayMCP executable path: {error}"))?;
        resolve_config_from(&executable, &|key| std::env::var(key).ok())
    }
}

fn reserve_loopback_port() -> std::io::Result<u16> {
    let listener = TcpListener::bind(("127.0.0.1", 0))?;
    let port = listener.local_addr()?.port();
    drop(listener);
    Ok(port)
}

fn initialization_script(config: &DesktopConfig) -> String {
    let payload = serde_json::json!({
        "apiBaseUrl": config.api_base_url,
        "logPath": config.log_path.to_string_lossy(),
    });
    format!("window.__ROLEPLAY_DESKTOP__ = {payload};")
}

fn is_app_url(url: &Url) -> bool {
    match url.scheme() {
        "tauri" => url.host_str() == Some("localhost"),
        "http" | "https" => url.host_str() == Some("tauri.localhost"),
        "about" => url.as_str() == "about:blank",
        _ => false,
    }
}

fn external_http_url(url: &Url) -> Option<String> {
    if matches!(url.scheme(), "http" | "https") && !is_app_url(url) {
        Some(url.as_str().to_string())
    } else {
        None
    }
}

fn open_external_url(url: &str) -> bool {
    let mut command;
    #[cfg(target_os = "windows")]
    {
        command = Command::new("cmd");
        command.args(["/C", "start", ""]);
    }
    #[cfg(target_os = "macos")]
    {
        command = Command::new("open");
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        command = Command::new("xdg-open");
    }
    command
        .arg(url)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .is_ok()
}

fn handle_navigation(url: &Url) -> bool {
    if is_app_url(url) {
        return true;
    }
    if let Some(external) = external_http_url(url) {
        let _ = open_external_url(&external);
    }
    false
}

fn handle_new_window(url: &Url) -> NewWindowResponse<tauri::Wry> {
    if let Some(external) = external_http_url(url) {
        let _ = open_external_url(&external);
    }
    NewWindowResponse::Deny
}

pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window(WINDOW_LABEL) {
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .setup(|app| {
            let config = DesktopConfig::resolve().map_err(std::io::Error::other)?;
            let sidecar = Sidecar::spawn(&config).map_err(std::io::Error::other)?;
            let script = initialization_script(&config);
            let menu = tauri::menu::Menu::default(app.handle())?;
            WebviewWindowBuilder::new(app, WINDOW_LABEL, WebviewUrl::App("index.html".into()))
                .title("RoleplayMCP")
                .inner_size(1280.0, 840.0)
                .min_inner_size(960.0, 640.0)
                .center()
                .menu(menu)
                .initialization_script(script)
                .on_navigation(handle_navigation)
                .on_new_window(|url, _features| handle_new_window(&url))
                .build()?;
            app.manage(SidecarState(Mutex::new(Some(sidecar))));
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building RoleplayMCP desktop app");

    app.run(|app_handle, event| {
        if matches!(event, RunEvent::Exit) {
            if let Some(state) = app_handle.try_state::<SidecarState>() {
                if let Ok(mut guard) = state.0.lock() {
                    if let Some(mut sidecar) = guard.take() {
                        sidecar.stop();
                    }
                }
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU32, Ordering};

    static COUNTER: AtomicU32 = AtomicU32::new(0);

    struct TempDir(PathBuf);

    impl TempDir {
        fn new(label: &str) -> Self {
            let path = std::env::temp_dir().join(format!(
                "roleplaymcp-desktop-{label}-{}-{}",
                std::process::id(),
                COUNTER.fetch_add(1, Ordering::Relaxed)
            ));
            let _ = fs::remove_dir_all(&path);
            fs::create_dir_all(&path).unwrap();
            Self(path)
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn make_backend_tree(root: &Path) {
        let node_dir = root.join("node").join("bin");
        fs::create_dir_all(&node_dir).unwrap();
        fs::write(
            node_dir.join(if cfg!(windows) { "node.exe" } else { "node" }),
            "",
        )
        .unwrap();
        let web_dist = root.join("packages/web/dist");
        fs::create_dir_all(&web_dist).unwrap();
        fs::write(web_dist.join("index.js"), "").unwrap();
        let drizzle_meta = root.join("packages/core/drizzle/meta");
        fs::create_dir_all(&drizzle_meta).unwrap();
        fs::write(drizzle_meta.join("_journal.json"), "{}").unwrap();
    }

    fn empty_env(_: &str) -> Option<String> {
        None
    }

    #[test]
    fn validates_app_urls_and_external_links() {
        assert!(is_app_url(
            &Url::parse("tauri://localhost/index.html").unwrap()
        ));
        assert!(is_app_url(&Url::parse("http://tauri.localhost/").unwrap()));
        assert!(is_app_url(&Url::parse("https://tauri.localhost/").unwrap()));
        assert!(is_app_url(&Url::parse("about:blank").unwrap()));
        assert!(!is_app_url(&Url::parse("https://example.com").unwrap()));
        assert!(!is_app_url(&Url::parse("file:///etc/passwd").unwrap()));

        assert_eq!(
            external_http_url(&Url::parse("https://example.com/page").unwrap()),
            Some("https://example.com/page".to_string())
        );
        assert_eq!(
            external_http_url(&Url::parse("tauri://localhost/").unwrap()),
            None
        );
        assert_eq!(
            external_http_url(&Url::parse("http://tauri.localhost/").unwrap()),
            None
        );
        assert_eq!(
            external_http_url(&Url::parse("javascript:alert(1)").unwrap()),
            None
        );
    }

    #[test]
    fn locates_backend_roots_and_defaults() {
        let temp = TempDir::new("root");
        let install = temp.0.join("custom-install");
        let app_root = install.join("app");
        make_backend_tree(&app_root);
        let exe = app_root
            .join("desktop")
            .join("RoleplayMCP.app")
            .join("Contents/MacOS/RoleplayMCP");
        assert_eq!(find_app_root(&exe), Some(app_root.clone()));
        assert_eq!(find_app_root(&temp.0.join("missing")), None);

        assert_eq!(
            resolve_data_dir(&app_root, &empty_env),
            install.join("data")
        );
        assert_eq!(
            resolve_data_dir(&temp.0.join("repo"), &|key| (key == "ROLEPLAY_DATA_DIR")
                .then(|| "/tmp/custom-data".to_string())),
            PathBuf::from("/tmp/custom-data")
        );
        #[cfg(not(any(target_os = "windows", target_os = "macos")))]
        {
            assert_eq!(
                resolve_data_dir(&temp.0.join("repo"), &|key| (key == "XDG_DATA_HOME")
                    .then(|| "/tmp/xdg".to_string())),
                PathBuf::from("/tmp/xdg/roleplaymcp/data")
            );
            assert_eq!(
                resolve_data_dir(&temp.0.join("repo"), &|key| (key == "HOME")
                    .then(|| "/tmp/home".to_string())),
                PathBuf::from("/tmp/home/.local/share/roleplaymcp/data")
            );
            assert_eq!(
                resolve_data_dir(&temp.0.join("repo"), &empty_env),
                PathBuf::from("./roleplaymcp/data")
            );
        }
    }

    #[test]
    fn resolves_desktop_configuration_and_script() {
        let temp = TempDir::new("config");
        let app_root = temp.0.join("install").join("app");
        make_backend_tree(&app_root);
        let exe = app_root.join("desktop").join("RoleplayMCP");
        let config = resolve_config_from(&exe, &empty_env).unwrap();
        assert_eq!(config.app_root, app_root);
        assert_eq!(config.data_dir, temp.0.join("install").join("data"));
        assert_eq!(config.log_path, config.data_dir.join("desktop.log"));
        assert_eq!(
            config.api_entry,
            app_root.join("packages/web/dist/index.js")
        );
        assert_eq!(
            config.migrations_dir,
            app_root.join("packages/core/drizzle")
        );
        assert!(config.port > 0);
        assert_eq!(
            config.api_base_url,
            format!("http://127.0.0.1:{}", config.port)
        );
        let script = initialization_script(&config);
        assert!(script.starts_with("window.__ROLEPLAY_DESKTOP__ = {"));
        assert!(script.contains(&config.api_base_url));
        assert!(script.contains("logPath"));

        let overridden = resolve_config_from(&temp.0.join("missing"), &|key| match key {
            "ROLEPLAY_DESKTOP_APP_ROOT" => Some(app_root.to_string_lossy().to_string()),
            "ROLEPLAY_DESKTOP_NODE" => Some("/custom/node".to_string()),
            "ROLEPLAY_DESKTOP_API_ENTRY" => Some("/custom/api.js".to_string()),
            "ROLEPLAY_MIGRATIONS_DIR" => Some("/custom/drizzle".to_string()),
            "ROLEPLAY_DATA_DIR" => Some("/custom/data".to_string()),
            _ => None,
        })
        .unwrap();
        assert_eq!(overridden.node_binary, PathBuf::from("/custom/node"));
        assert_eq!(overridden.api_entry, PathBuf::from("/custom/api.js"));
        assert_eq!(overridden.migrations_dir, PathBuf::from("/custom/drizzle"));
        assert_eq!(overridden.data_dir, PathBuf::from("/custom/data"));
        assert!(resolve_config_from(&temp.0.join("missing"), &empty_env).is_err());
    }

    #[test]
    fn reserves_loopback_ports() {
        let first = reserve_loopback_port().unwrap();
        let second = reserve_loopback_port().unwrap();
        assert!(first > 0);
        assert!(second > 0);
    }

    #[cfg(unix)]
    #[test]
    fn spawns_and_stops_a_sidecar_with_logs_and_env() {
        use std::os::unix::fs::PermissionsExt;

        let temp = TempDir::new("sidecar");
        let node = temp.0.join("fake-node");
        fs::write(
            &node,
            "#!/bin/sh\nprintf '%s|%s|%s|%s\\n' \"$ROLEPLAY_DESKTOP\" \"$ROLEPLAY_WEB_PORT\" \"$ROLEPLAY_API_TOKEN\" \"$ROLEPLAY_OPEN_BROWSER\"\nsleep 5\n",
        )
        .unwrap();
        fs::set_permissions(&node, fs::Permissions::from_mode(0o755)).unwrap();
        let config = DesktopConfig {
            app_root: temp.0.clone(),
            node_binary: node,
            api_entry: temp.0.join("index.js"),
            migrations_dir: temp.0.join("drizzle"),
            data_dir: temp.0.join("data"),
            log_path: temp.0.join("data/desktop.log"),
            port: reserve_loopback_port().unwrap(),
            api_base_url: "http://127.0.0.1:1".to_string(),
        };
        let mut sidecar = Sidecar::spawn(&config).unwrap();
        let deadline = Instant::now() + Duration::from_secs(3);
        loop {
            if let Ok(log) = fs::read_to_string(&config.log_path) {
                if log.contains(&format!("1|{}||", config.port)) {
                    break;
                }
            }
            assert!(
                Instant::now() < deadline,
                "sidecar did not log expected env"
            );
            std::thread::sleep(Duration::from_millis(50));
        }
        let started = Instant::now();
        sidecar.stop();
        assert!(started.elapsed() < Duration::from_secs(4));
        sidecar.stop();

        let mut broken = config.clone();
        broken.node_binary = temp.0.join("missing-node");
        let error = match Sidecar::spawn(&broken) {
            Ok(_) => panic!("broken sidecar config should fail"),
            Err(error) => error,
        };
        assert!(error.contains("Could not start the bundled RoleplayMCP backend"));
    }
}
