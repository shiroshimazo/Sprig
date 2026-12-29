mod browser;
#[cfg(windows)]
mod context_menu;
mod files;
mod git;
mod prompt;
mod terminal;
mod watcher;
mod window;
mod workspace;
use tauri::{Emitter, Manager};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default();
    #[cfg(windows)]
    let app = app.plugin(
        tauri::plugin::Builder::<_, ()>::new("ide-shortcuts")
            .on_webview_ready(window::disable_ide_browser_shortcuts)
            .build(),
    );

    app
        .manage(terminal::Terminals::default())
        .manage(watcher::Watchers::default())
        .on_page_load(|webview, _| {
            if !browser::owns_webview(webview.label()) && let Err(error) = webview.set_zoom(1.1) {
                eprintln!("Cannot set app zoom: {error}");
            }
        })
        .on_window_event(|window, event| {
            if window.label() == browser::WINDOW_LABEL {
                if matches!(event, tauri::WindowEvent::Resized(_) | tauri::WindowEvent::ScaleFactorChanged { .. })
                    && let Err(error) = browser::resize(window)
                {
                    eprintln!("Cannot resize browser: {error}");
                }
                return;
            }
            if matches!(event, tauri::WindowEvent::Destroyed) {
                #[cfg(windows)]
                context_menu::remove(window.label());

                // A closed window leaves no watcher behind, but the other
                // windows keep the ones they started.
                watcher::stop_owner(window.app_handle(), window.label());
                if window.label() == "main" {
                    terminal::stop_all(window.app_handle());
                    if let Some(detached) = window.app_handle().get_webview_window(terminal::DETACHED_LABEL) {
                        let _ = detached.destroy();
                    }
                    window::close_all(window.app_handle());
                } else if window.label() == terminal::DETACHED_LABEL {
                    // Every IDE window owns a share of the detached terminals,
                    // so they all have to dock them again.
                    let _ = window.app_handle().emit("terminal-window-closed", ());
                } else {
                    // A closed IDE window leaves no shells and no detached
                    // terminals behind.
                    terminal::stop_owner(window.app_handle(), window.label());
                    let _ = window.app_handle().emit("detached-owner-closed", window.label());
                }
            }
        })
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            #[cfg(windows)]
            context_menu::register_context_menu,
            #[cfg(windows)]
            context_menu::complete_context_menu,
            prompt::codex_models,
            prompt::dictate,
            git::git_branches,
            git::git_snapshot,
            git::git_action,
            git::git_status,
            files::read_file,
            files::read_image,
            files::create_file,
            files::create_folder,
            files::save_file,
            terminal::terminal_start,
            terminal::terminal_write,
            terminal::terminal_resize,
            terminal::terminal_stop,
            terminal::terminal_popout,
            terminal::terminal_open_external,
            window::window_new,
            browser::browser_open,
            browser::browser_control,
            files::list_directory,
            files::list_workspace_files,
            files::file_tree_action,
            watcher::watch_folder,
            watcher::unwatch_folder,
            workspace::restore_workspace,
            workspace::save_workspace
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
