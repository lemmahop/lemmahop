// One notification a day, when recalls are due. Nothing of the app runs in between: the
// scheduler of the system starts it with `--remind`, it looks at the calendar the page
// has left behind, says what is due today, if anything, and ends.
use serde::{Deserialize, Serialize};
use std::{
    path::{Path, PathBuf},
    process::Command,
    time::{SystemTime, UNIX_EPOCH},
};

const ID: &str = "com.devsaur.lemmahop";
#[cfg(target_os = "linux")]
const UNIT: &str = "lemmahop-reminder";

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Day {
    // From one midnight to the next, in milliseconds. Only the page knows the time zone.
    from: u64,
    to: u64,
    title: String,
    text: String,
}
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Plan {
    hour: u8,
    minute: u8,
    days: Vec<Day>,
}

fn folder() -> Result<PathBuf, String> {
    Ok(dirs::data_local_dir()
        .ok_or("Missing home directory")?
        .join(ID))
}
fn day(plan: &Plan, now: u64) -> Option<&Day> {
    plan.days.iter().find(|d| d.from <= now && now < d.to)
}
fn run(program: &str, args: &[&str]) -> Result<(), String> {
    let mut cmd = Command::new(program);
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(&mut cmd, 0x0800_0000);
    let out = cmd
        .args(args)
        .output()
        .map_err(|e| format!("{program}: {e}"))?;
    if out.status.success() {
        return Ok(());
    }
    Err(format!(
        "{program}: {}",
        String::from_utf8_lossy(&out.stderr).trim()
    ))
}
// An AppImage unpacks itself to another place each time. Its own file is what stays.
fn program() -> Result<PathBuf, String> {
    match std::env::var_os("APPIMAGE") {
        Some(file) => Ok(file.into()),
        None => std::env::current_exe().map_err(|e| e.to_string()),
    }
}
// Says whether something changed, so that the scheduler is only told what is new.
fn write(file: &Path, content: &[u8]) -> Result<bool, String> {
    if std::fs::read(file).is_ok_and(|old| old == content) {
        return Ok(false);
    }
    std::fs::create_dir_all(file.parent().unwrap())
        .and_then(|_| std::fs::write(file, content))
        .map(|_| true)
        .map_err(|e| format!("{}: {e}", file.display()))
}

// --- the scheduler of each system -------------------------------------------------------
#[cfg(target_os = "linux")]
mod system {
    use super::*;

    // What stands between quotation marks in a unit file.
    fn quoted(path: &Path) -> String {
        let text = path
            .to_string_lossy()
            .replace('\\', "\\\\")
            .replace('"', "\\\"")
            .replace('%', "%%")
            .replace('$', "$$");
        format!("\"{text}\"")
    }
    pub fn units(program: &Path, hour: u8, minute: u8) -> [(String, String); 2] {
        let about = "[Unit]\nDescription=Lemmahop says when recalls are due\n";
        [
            (
                format!("{UNIT}.service"),
                // The app that a click opens must outlive the reminder.
                format!(
                    "{about}\n[Service]\nType=oneshot\nKillMode=process\nTimeoutStartSec=1h\nExecStart={} --remind\n",
                    quoted(program)
                ),
            ),
            (
                format!("{UNIT}.timer"),
                format!(
                    "{about}\n[Timer]\nOnCalendar=*-*-* {hour:02}:{minute:02}:00\nPersistent=true\n\n[Install]\nWantedBy=timers.target\n"
                ),
            ),
        ]
    }
    fn place() -> Result<PathBuf, String> {
        Ok(dirs::config_dir()
            .ok_or("Missing home directory")?
            .join("systemd/user"))
    }
    pub fn possible() -> bool {
        run("systemctl", &["--user", "show-environment"]).is_ok()
    }
    pub fn on(hour: u8, minute: u8) -> Result<(), String> {
        let mut new = false;
        for (name, text) in units(&program()?, hour, minute) {
            new |= write(&place()?.join(name), text.as_bytes())?;
        }
        if !new {
            return Ok(());
        }
        let timer = format!("{UNIT}.timer");
        let told = run("systemctl", &["--user", "daemon-reload"])
            .and_then(|_| run("systemctl", &["--user", "enable", &timer]))
            .and_then(|_| run("systemctl", &["--user", "restart", &timer]));
        if told.is_err() {
            // The next start tries it again.
            let _ = std::fs::remove_file(place()?.join(timer));
        }
        told
    }
    pub fn off() -> Result<(), String> {
        let place = place()?;
        if !place.join(format!("{UNIT}.timer")).exists() {
            return Ok(());
        }
        run(
            "systemctl",
            &["--user", "disable", "--now", &format!("{UNIT}.timer")],
        )?;
        for end in ["timer", "service"] {
            let _ = std::fs::remove_file(place.join(format!("{UNIT}.{end}")));
        }
        run("systemctl", &["--user", "daemon-reload"])
    }
    // Another window of the app could not open the same account.
    fn running() -> bool {
        let Ok(own) = std::env::current_exe() else {
            return false;
        };
        let own_id = std::process::id().to_string();
        std::fs::read_dir("/proc").is_ok_and(|all| {
            all.flatten().any(|p| {
                let id = p.file_name().to_string_lossy().into_owned();
                // Also there: “self”, which is this very process.
                id != own_id
                    && id.bytes().all(|b| b.is_ascii_digit())
                    && std::fs::read_link(p.path().join("exe"))
                        .is_ok_and(|exe| exe.file_name() == own.file_name())
            })
        })
    }
    pub fn show(title: &str, text: &str, wait: bool) -> Result<(), String> {
        use gio::{glib, prelude::*};
        const NAME: &str = "org.freedesktop.Notifications";
        const PATH: &str = "/org/freedesktop/Notifications";
        let to = |e: glib::Error| e.message().to_string();
        let bus =
            gio::bus_get_sync(gio::BusType::Session, None::<&gio::Cancellable>).map_err(to)?;
        let open = wait && !running();
        let actions: Vec<&str> = if open {
            vec!["default", "Lemmahop"]
        } else {
            vec![]
        };
        // The text may hold a name like “a < b”, and the system reads it as markup.
        let text = text
            .replace('&', "&amp;")
            .replace('<', "&lt;")
            .replace('>', "&gt;");
        let hints = glib::VariantDict::new(None);
        hints.insert("desktop-entry", "Lemmahop");
        let body = (
            "Lemmahop",
            0u32,
            "lemmahop",
            title,
            text.as_str(),
            actions,
            hints.end(),
            -1i32,
        )
            .to_variant();
        let reply = bus
            .call_sync(
                Some(NAME),
                PATH,
                NAME,
                "Notify",
                Some(&body),
                None,
                gio::DBusCallFlags::NONE,
                5000,
                None::<&gio::Cancellable>,
            )
            .map_err(to)?;
        if !open {
            return Ok(());
        }
        let id: u32 = reply.child_value(0).get().unwrap_or(0);
        let main = glib::MainLoop::new(None, false);
        let _heard = ["ActionInvoked", "NotificationClosed"].map(|signal| {
            let end = main.clone();
            bus.subscribe_to_signal(
                Some(NAME),
                Some(NAME),
                Some(signal),
                Some(PATH),
                None,
                gio::DBusSignalFlags::NONE,
                move |heard| {
                    if heard.parameters.child_value(0).get::<u32>() != Some(id) {
                        return;
                    }
                    if heard.signal_name == "ActionInvoked" {
                        let _ = program().map(|p| Command::new(p).spawn());
                    }
                    end.quit();
                },
            )
        });
        let end = main.clone();
        glib::timeout_add_seconds_local_once(1800, move || end.quit());
        main.run();
        Ok(())
    }
}
#[cfg(target_os = "macos")]
mod system {
    use super::*;

    const LABEL: &str = "com.devsaur.lemmahop.reminder";
    fn place() -> Result<PathBuf, String> {
        Ok(dirs::home_dir()
            .ok_or("Missing home directory")?
            .join(format!("Library/LaunchAgents/{LABEL}.plist")))
    }
    // The session of whoever is signed in.
    fn session() -> Result<String, String> {
        let out = Command::new("/usr/bin/id")
            .arg("-u")
            .output()
            .map_err(|e| e.to_string())?;
        Ok(format!(
            "gui/{}",
            String::from_utf8_lossy(&out.stdout).trim()
        ))
    }
    pub fn possible() -> bool {
        true
    }
    pub fn on(hour: u8, minute: u8) -> Result<(), String> {
        let file = place()?;
        if write(&file, agent(&program()?, hour, minute).as_bytes())? {
            let session = session()?;
            let _ = run(
                "/bin/launchctl",
                &["bootout", &format!("{session}/{LABEL}")],
            );
            let told = run(
                "/bin/launchctl",
                &["bootstrap", &session, &file.to_string_lossy()],
            );
            if told.is_err() {
                // The next start tries it again.
                let _ = std::fs::remove_file(&file);
            }
            return told;
        }
        Ok(())
    }
    pub fn off() -> Result<(), String> {
        let file = place()?;
        if file.exists() {
            let _ = run(
                "/bin/launchctl",
                &["bootout", &format!("{}/{LABEL}", session()?)],
            );
            std::fs::remove_file(file).map_err(|e| e.to_string())?;
        }
        Ok(())
    }
    // A click opens the app, because the notification comes from it.
    pub fn show(title: &str, text: &str, _wait: bool) -> Result<(), String> {
        let _ = mac_notification_sys::set_application(ID);
        mac_notification_sys::Notification::new()
            .title(title)
            .message(text)
            .asynchronous(true)
            .send()
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
}
#[cfg(windows)]
mod system {
    use super::*;

    const TASK: &str = "Lemmahop reminder";
    pub fn possible() -> bool {
        true
    }
    pub fn on(hour: u8, minute: u8) -> Result<(), String> {
        let file = folder()?.join("reminder.xml");
        // The scheduler only reads UTF-16.
        let bytes: Vec<u8> = std::iter::once(0xfeff)
            .chain(task(&program()?, hour, minute).encode_utf16())
            .flat_map(u16::to_le_bytes)
            .collect();
        if write(&file, &bytes)? {
            let made = run(
                "schtasks",
                &[
                    "/Create",
                    "/F",
                    "/TN",
                    TASK,
                    "/XML",
                    &file.to_string_lossy(),
                ],
            );
            if made.is_err() {
                // The next start tries it again.
                let _ = std::fs::remove_file(&file);
            }
            return made;
        }
        Ok(())
    }
    pub fn off() -> Result<(), String> {
        let file = folder()?.join("reminder.xml");
        if file.exists() {
            run("schtasks", &["/Delete", "/F", "/TN", TASK])?;
            let _ = std::fs::remove_file(file);
        }
        Ok(())
    }
    pub fn show(title: &str, text: &str, wait: bool) -> Result<(), String> {
        use tauri_winrt_notification::Toast;
        let (send, clicked) = std::sync::mpsc::channel();
        Toast::new(ID)
            .title(title)
            .text1(text)
            .on_activated(move |_| {
                let _ = send.send(());
                Ok(())
            })
            .show()
            .map_err(|e| e.to_string())?;
        // A second start only brings the open window to the front.
        if wait
            && clicked
                .recv_timeout(std::time::Duration::from_secs(1800))
                .is_ok()
        {
            let _ = Command::new(program()?).spawn();
        }
        Ok(())
    }
}
#[cfg(any(windows, target_os = "macos", test))]
fn escaped(path: &Path) -> String {
    path.to_string_lossy()
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}
#[cfg(any(target_os = "macos", test))]
fn agent(program: &Path, hour: u8, minute: u8) -> String {
    format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>{ID}.reminder</string>
  <key>AssociatedBundleIdentifiers</key><string>{ID}</string>
  <key>ProgramArguments</key><array><string>{}</string><string>--remind</string></array>
  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>{hour}</integer><key>Minute</key><integer>{minute}</integer></dict>
</dict>
</plist>
"#,
        escaped(program)
    )
}
#[cfg(any(windows, test))]
fn task(program: &Path, hour: u8, minute: u8) -> String {
    format!(
        r#"<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Description>Says when recalls are due in Lemmahop</Description></RegistrationInfo>
  <Triggers><CalendarTrigger><StartBoundary>2026-01-01T{hour:02}:{minute:02}:00</StartBoundary><ScheduleByDay><DaysInterval>1</DaysInterval></ScheduleByDay></CalendarTrigger></Triggers>
  <Principals><Principal id="Author"><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
  <Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries><StartWhenAvailable>true</StartWhenAvailable><ExecutionTimeLimit>PT1H</ExecutionTimeLimit></Settings>
  <Actions Context="Author"><Exec><Command>{}</Command><Arguments>--remind</Arguments></Exec></Actions>
</Task>
"#,
        escaped(program)
    )
}

// --- what the page asks for ---------------------------------------------------------------
#[tauri::command(async)]
pub fn reminder_possible() -> bool {
    system::possible()
}
// Without a plan there is no reminder.
#[tauri::command(async)]
pub fn reminder(plan: Option<Plan>) -> Result<(), String> {
    let file = folder()?.join("reminder.json");
    let Some(plan) = plan else {
        system::off()?;
        let _ = std::fs::remove_file(file);
        return Ok(());
    };
    if plan.hour > 23 || plan.minute > 59 {
        return Err("Not a time of day".into());
    }
    write(
        &file,
        &serde_json::to_vec(&plan).map_err(|e| e.to_string())?,
    )?;
    system::on(plan.hour, plan.minute)
}
// To see right away what it looks like, and whether the system lets it through.
#[tauri::command(async)]
pub fn reminder_try(title: String, text: String) -> Result<(), String> {
    system::show(&title, &text, false)
}
// The other life of the program, see main.rs.
pub fn show() {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |t| t.as_millis() as u64);
    let shown = || -> Result<(), String> {
        let folder = folder()?;
        let plan: Plan = std::fs::read(folder.join("reminder.json"))
            .map_err(|e| e.to_string())
            .and_then(|b| serde_json::from_slice(&b).map_err(|e| e.to_string()))?;
        let Some(today) = day(&plan, now) else {
            return Ok(());
        };
        // A changed time must not lead to a second one on the same day.
        let last = folder.join("reminder-shown");
        if std::fs::read_to_string(&last).is_ok_and(|t| t == today.from.to_string()) {
            return Ok(());
        }
        std::fs::write(last, today.from.to_string()).map_err(|e| e.to_string())?;
        system::show(&today.title, &today.text, true)
    };
    if let Err(e) = shown() {
        eprintln!("Reminder: {e}");
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_day_that_is_now() {
        let at = |from, title: &str| Day {
            from,
            to: from + 10,
            title: title.into(),
            text: String::new(),
        };
        let plan = Plan {
            hour: 18,
            minute: 0,
            days: vec![at(10, "a"), at(20, "b"), at(50, "c")],
        };
        let title = |now| day(&plan, now).map(|d| d.title.as_str());
        assert_eq!(
            [
                title(9),
                title(10),
                title(19),
                title(20),
                title(30),
                title(59)
            ],
            [None, Some("a"), Some("a"), Some("b"), None, Some("c")]
        );
    }
    #[test]
    fn a_path_cannot_break_out_of_the_schedule() {
        let odd = Path::new("/home/a & b/<x>/lemmahop");
        for text in [agent(odd, 7, 5), task(odd, 7, 5)] {
            assert!(
                text.contains("/home/a &amp; b/&lt;x&gt;/lemmahop"),
                "{text}"
            );
        }
        assert!(task(odd, 7, 5).contains("T07:05:00"));
    }
    #[cfg(target_os = "linux")]
    #[test]
    fn units_quote_the_program() {
        let [(_, service), (_, timer)] =
            system::units(Path::new("/opt/My \"100%\" $apps/lemmahop"), 7, 5);
        assert!(
            service.contains(r#"ExecStart="/opt/My \"100%%\" $$apps/lemmahop" --remind"#),
            "{service}"
        );
        assert!(timer.contains("OnCalendar=*-*-* 07:05:00"), "{timer}");
    }
}
