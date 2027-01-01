use portable_pty::CommandBuilder;
use serde::Deserialize;
#[cfg(windows)]
use std::env;

#[derive(Deserialize)]
pub struct Prompt {
    text: String,
    permission: Permission,
}

#[derive(Deserialize)]
enum Permission {
    Auto,
    Supervised,
    Edits,
    Bypass,
}

#[cfg(windows)]
fn codex() -> Result<CommandBuilder, String> {
    // Bypass the npm .cmd shim so prompt text never passes through cmd.exe.
    let paths: Vec<_> = env::split_paths(&env::var_os("PATH").unwrap_or_default())
        .filter(|p| p.is_absolute())
        .collect();
    for dir in &paths {
        let exe = dir.join("codex.exe");
        if exe.is_file() {
            return Ok(CommandBuilder::new(exe));
        }
        let script = dir.join("node_modules/@openai/codex/bin/codex.js");
        if script.is_file() {
            let node = paths
                .iter()
                .map(|p| p.join("node.exe"))
                .find(|p| p.is_file())
                .ok_or("Install Node.js to run Codex.")?;
            let mut command = CommandBuilder::new(node);
            command.arg(script);
            return Ok(command);
        }
    }
    Err("Install Codex CLI and restart the IDE.".into())
}

impl Prompt {
    pub fn command(self) -> Result<CommandBuilder, String> {
        #[cfg(windows)]
        let mut command = codex()?;
        #[cfg(not(windows))]
        let mut command = CommandBuilder::new("codex");
        self.configure(&mut command)?;
        Ok(command)
    }

    fn configure(self, command: &mut CommandBuilder) -> Result<(), String> {
        if self.text.trim().is_empty() || self.text.contains('\0') {
            return Err("Enter a valid prompt.".into());
        }
        match self.permission {
            Permission::Auto => command.arg("--approve-for-me"),
            Permission::Bypass => command.args(["-s", "danger-full-access", "-a", "never"]),
            Permission::Supervised => command.args(["-s", "read-only", "-a", "on-request"]),
            Permission::Edits => command.args(["-s", "workspace-write", "-a", "on-request"]),
        }
        command.args(["--", &self.text]);
        Ok(())
    }
}

#[tauri::command]
pub async fn dictate() -> Result<String, String> {
    #[cfg(not(windows))]
    return Err("Use system dictation in the prompt field.".into());
    #[cfg(windows)]
    tauri::async_runtime::spawn_blocking(|| {
        use std::os::windows::process::CommandExt;
        let result = std::process::Command::new("powershell.exe")
            .creation_flags(0x08000000)
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                r#"
                $ErrorActionPreference = 'Stop'
                Add-Type -AssemblyName System.Speech
                $speech = New-Object System.Speech.Recognition.SpeechRecognitionEngine
                try {
                    $speech.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))
                    $speech.SetInputToDefaultAudioDevice()
                    [Console]::OutputEncoding = [Text.Encoding]::UTF8
                    $speech.Recognize([TimeSpan]::FromSeconds(8)).Text
                } finally { $speech.Dispose() }
            "#,
            ])
            .output()
            .map_err(|e| e.to_string())?;
        if !result.status.success() {
            return Err("Check microphone access and Windows speech recognition language.".into());
        }
        let text = String::from_utf8_lossy(&result.stdout).trim().to_owned();
        if text.is_empty() {
            return Err("No speech detected. Try again.".into());
        }
        Ok(text)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[test]
fn prompt_is_one_literal_argument() {
    let mut command = CommandBuilder::new("codex");
    let text = "--approve-for-me\n$(echo test) & \"quoted\"";
    Prompt {
        text: text.into(),
        permission: Permission::Supervised,
    }
    .configure(&mut command)
    .unwrap();
    let args: Vec<_> = command
        .get_argv()
        .iter()
        .map(|arg| arg.to_str().unwrap())
        .collect();
    assert_eq!(
        args,
        ["codex", "-s", "read-only", "-a", "on-request", "--", text]
    );
}

#[test]
fn composer_permissions_select_expected_flags() {
    for (permission, flags) in [
        (Permission::Auto, &["--approve-for-me"][..]),
        (Permission::Edits, &["-s", "workspace-write", "-a", "on-request"]),
        (Permission::Bypass, &["-s", "danger-full-access", "-a", "never"]),
    ] {
        let mut command = CommandBuilder::new("codex");
        Prompt { text: "test".into(), permission }.configure(&mut command).unwrap();
        let args = command.get_argv();
        assert_eq!(&args[1..args.len() - 2], flags);
    }
}
