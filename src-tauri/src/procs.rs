//! Lifetime of the processes the shell starts (ADR 0022): core, voice and the shell's own Hermes gateway.
//!
//! Two layers, so nothing outlives the app however it ends:
//! - **`Group`**: one Windows Job Object per sidecar run, with `KILL_ON_JOB_CLOSE`. The child is created
//!   suspended, put in the job, then resumed, so every descendant (`uv` -> venv launcher -> Python) is in the
//!   job before it can spawn anything. When the shell dies (exit, crash, Task Manager, `tauri dev` rebuild)
//!   Windows closes the handle and kills the whole job. A restart terminates the job, which also reaches
//!   grandchildren whose parent already died (`taskkill /T` cannot, it walks parent pids).
//! - **`Registry`**: every pid of every job, with its creation time, written to `sidecars.json` in the app's
//!   local data folder. At startup the shell kills what a previous run left behind (only pids whose creation
//!   time still matches, so a reused pid of an unrelated process is never touched), and a restart kills what
//!   the registry holds for that sidecar.
//!
//! Elsewhere than Windows `Group` is inert and the callers fall back to `kill_tree`.

use std::collections::BTreeMap;
use std::fs;
use std::io;
use std::path::PathBuf;
use std::process::{Child, Command};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

/// `CREATE_NO_WINDOW`: child consoles stay hidden in the packaged app.
#[cfg(windows)]
pub(crate) const CREATE_NO_WINDOW: u32 = 0x0800_0000;

// ---------------------------------------------------------------------------------------------------------
// Group (Job Object)
// ---------------------------------------------------------------------------------------------------------

/// A Job Object holding one sidecar run and all its descendants. Dropping it kills whatever is still inside.
pub struct Group {
    #[cfg(windows)]
    job: isize,
}

impl std::fmt::Debug for Group {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Group")
    }
}

// The job handle is a kernel handle: usable from any thread, closed exactly once in `Drop`.
unsafe impl Send for Group {}
unsafe impl Sync for Group {}

#[cfg(windows)]
mod win {
    use std::ffi::c_void;

    use windows::Win32::Foundation::{CloseHandle, FILETIME, HANDLE};
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Thread32First, Thread32Next, TH32CS_SNAPTHREAD, THREADENTRY32,
    };
    use windows::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectBasicProcessIdList,
        JobObjectExtendedLimitInformation, QueryInformationJobObject, SetInformationJobObject,
        TerminateJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };
    use windows::Win32::System::Threading::{
        GetProcessTimes, OpenProcess, OpenThread, ResumeThread, TerminateProcess,
        PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_TERMINATE, THREAD_SUSPEND_RESUME,
    };

    pub const CREATE_SUSPENDED: u32 = 0x0000_0004;

    pub fn handle(raw: isize) -> HANDLE {
        HANDLE(raw as *mut c_void)
    }

    pub fn create_job() -> Option<isize> {
        unsafe {
            let job = CreateJobObjectW(None, None).ok()?;
            let mut info = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            let set = SetInformationJobObject(
                job,
                JobObjectExtendedLimitInformation,
                &info as *const _ as *const c_void,
                std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            );
            if set.is_err() {
                let _ = CloseHandle(job);
                return None;
            }
            Some(job.0 as isize)
        }
    }

    pub fn assign(job: isize, process: *mut c_void) -> bool {
        unsafe { AssignProcessToJobObject(handle(job), HANDLE(process)).is_ok() }
    }

    /// Resumes every thread of `pid` (a process created with `CREATE_SUSPENDED` has exactly one).
    pub fn resume(pid: u32) {
        unsafe {
            let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD, 0) else {
                return;
            };
            let mut entry = THREADENTRY32 {
                dwSize: std::mem::size_of::<THREADENTRY32>() as u32,
                ..Default::default()
            };
            let mut ok = Thread32First(snap, &mut entry).is_ok();
            while ok {
                if entry.th32OwnerProcessID == pid {
                    if let Ok(thread) = OpenThread(THREAD_SUSPEND_RESUME, false, entry.th32ThreadID)
                    {
                        ResumeThread(thread);
                        let _ = CloseHandle(thread);
                    }
                }
                ok = Thread32Next(snap, &mut entry).is_ok();
            }
            let _ = CloseHandle(snap);
        }
    }

    /// Pids currently in the job (up to 256, far more than a sidecar ever has).
    pub fn job_pids(job: isize) -> Vec<u32> {
        #[repr(C)]
        struct List {
            assigned: u32,
            listed: u32,
            ids: [usize; 256],
        }
        let mut list = List {
            assigned: 0,
            listed: 0,
            ids: [0; 256],
        };
        let ok = unsafe {
            QueryInformationJobObject(
                Some(handle(job)),
                JobObjectBasicProcessIdList,
                &mut list as *mut _ as *mut c_void,
                std::mem::size_of::<List>() as u32,
                None,
            )
            .is_ok()
        };
        if !ok {
            return Vec::new();
        }
        let n = (list.listed as usize).min(list.ids.len());
        list.ids[..n].iter().map(|&id| id as u32).collect()
    }

    pub fn terminate(job: isize) {
        unsafe {
            let _ = TerminateJobObject(handle(job), 1);
        }
    }

    pub fn close(job: isize) {
        unsafe {
            let _ = CloseHandle(handle(job));
        }
    }

    /// Creation time of a live process, in 100 ns units since 1601. None when it does not exist (or is not ours to open).
    pub fn created(pid: u32) -> Option<u64> {
        unsafe {
            let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
            let (mut c, mut e, mut k, mut u) = (
                FILETIME::default(),
                FILETIME::default(),
                FILETIME::default(),
                FILETIME::default(),
            );
            let res = GetProcessTimes(process, &mut c, &mut e, &mut k, &mut u);
            let _ = CloseHandle(process);
            res.ok()?;
            Some(((c.dwHighDateTime as u64) << 32) | c.dwLowDateTime as u64)
        }
    }

    /// True while `pid` runs. An exited process whose handle someone still holds is not running.
    #[cfg(test)]
    pub fn running(pid: u32) -> bool {
        use windows::Win32::System::Threading::GetExitCodeProcess;
        const STILL_ACTIVE: u32 = 259;
        unsafe {
            let Ok(process) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else {
                return false;
            };
            let mut code = 0u32;
            let ok = GetExitCodeProcess(process, &mut code).is_ok();
            let _ = CloseHandle(process);
            ok && code == STILL_ACTIVE
        }
    }

    /// Kills `pid` only if it is still the process created at `created`.
    pub fn kill_if(pid: u32, created: u64) -> bool {
        unsafe {
            let Ok(process) = OpenProcess(
                PROCESS_TERMINATE | PROCESS_QUERY_LIMITED_INFORMATION,
                false,
                pid,
            ) else {
                return false;
            };
            let (mut c, mut e, mut k, mut u) = (
                FILETIME::default(),
                FILETIME::default(),
                FILETIME::default(),
                FILETIME::default(),
            );
            let same = GetProcessTimes(process, &mut c, &mut e, &mut k, &mut u).is_ok()
                && (((c.dwHighDateTime as u64) << 32) | c.dwLowDateTime as u64) == created;
            let killed = same && TerminateProcess(process, 1).is_ok();
            let _ = CloseHandle(process);
            killed
        }
    }
}

impl Group {
    /// A new, empty job. None when the OS refuses one (or off Windows): the caller falls back to `kill_tree`.
    pub fn new() -> Option<Group> {
        #[cfg(windows)]
        {
            win::create_job().map(|job| Group { job })
        }
        #[cfg(not(windows))]
        {
            None
        }
    }

    /// Spawns `cmd` hidden and inside the job. `cmd` must not set creation flags itself.
    /// If the job cannot take the process it still runs (resumed), only without the job's guarantee.
    pub fn spawn(&self, cmd: &mut Command) -> io::Result<Child> {
        #[cfg(windows)]
        {
            use std::os::windows::io::AsRawHandle;
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(CREATE_NO_WINDOW | win::CREATE_SUSPENDED);
            let child = cmd.spawn()?;
            if !win::assign(self.job, child.as_raw_handle()) {
                println!(
                    "[procs] pid {}: no entró al Job Object, queda solo con kill_tree",
                    child.id()
                );
            }
            // Always resume: a process left suspended would hang forever.
            win::resume(child.id());
            Ok(child)
        }
        #[cfg(not(windows))]
        {
            cmd.spawn()
        }
    }

    /// Every pid in the job right now (root and descendants).
    pub fn pids(&self) -> Vec<u32> {
        #[cfg(windows)]
        {
            win::job_pids(self.job)
        }
        #[cfg(not(windows))]
        {
            Vec::new()
        }
    }

    /// Kills every process in the job, wherever it sits in the tree.
    pub fn terminate(&self) {
        #[cfg(windows)]
        win::terminate(self.job);
    }
}

impl Drop for Group {
    fn drop(&mut self) {
        // KILL_ON_JOB_CLOSE: closing the last handle kills whatever is still inside.
        #[cfg(windows)]
        win::close(self.job);
    }
}

// ---------------------------------------------------------------------------------------------------------
// Registry (orphans of earlier runs)
// ---------------------------------------------------------------------------------------------------------

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct Entry {
    pub pid: u32,
    /// Creation time (100 ns since 1601). Guards against killing a reused pid.
    pub created: u64,
}

/// Owner name (`core`, `voice`, `hermes`) -> its processes.
type Entries = BTreeMap<String, Vec<Entry>>;

/// Persistent record of the processes the shell started. Each write replaces the file whole.
pub struct Registry {
    path: Option<PathBuf>,
    entries: Mutex<Entries>,
}

impl Registry {
    /// `path` = `<app local data>/sidecars.json`. None keeps the registry in memory only.
    pub fn new(path: Option<PathBuf>) -> Registry {
        Registry {
            path,
            entries: Mutex::new(Entries::new()),
        }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Entries> {
        self.entries.lock().unwrap_or_else(|p| p.into_inner())
    }

    /// Kills what a previous run of the shell left behind and clears the file. Call before spawning anything.
    /// Returns how many processes were killed.
    pub fn reap_previous(&self) -> usize {
        let Some(path) = &self.path else { return 0 };
        let previous: Entries = fs::read_to_string(path)
            .ok()
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default();
        let killed = kill_entries(previous.values().flatten().copied());
        if killed > 0 {
            println!("[procs] {killed} procesos huérfanos de una ejecución anterior terminados");
        }
        self.lock().clear();
        self.save();
        killed
    }

    /// Kills the recorded processes of `owner` (still alive after its job was terminated) and forgets them.
    pub fn reap_owner(&self, owner: &str) -> usize {
        let entries = self.lock().remove(owner).unwrap_or_default();
        self.save();
        kill_entries(entries.into_iter())
    }

    /// Records the current pids of `owner`. Writes only when the set changed.
    pub fn record(&self, owner: &str, pids: &[u32]) {
        let mut guard = self.lock();
        let known = guard.get(owner).cloned().unwrap_or_default();
        let same_set =
            known.len() == pids.len() && pids.iter().all(|p| known.iter().any(|e| e.pid == *p));
        if same_set {
            return;
        }
        let me = std::process::id();
        let next: Vec<Entry> = pids
            .iter()
            .filter(|&&pid| pid != me)
            .filter_map(|&pid| {
                known
                    .iter()
                    .find(|e| e.pid == pid)
                    .copied()
                    .or_else(|| created(pid).map(|created| Entry { pid, created }))
            })
            .collect();
        guard.insert(owner.to_string(), next);
        drop(guard);
        self.save();
    }

    #[cfg(test)]
    fn get(&self, owner: &str) -> Vec<Entry> {
        self.lock().get(owner).cloned().unwrap_or_default()
    }

    fn save(&self) {
        let Some(path) = &self.path else { return };
        let text = serde_json::to_string(&*self.lock()).unwrap_or_else(|_| "{}".to_string());
        if let Some(dir) = path.parent() {
            let _ = fs::create_dir_all(dir);
        }
        // Write then rename: a crash mid-write never leaves a truncated file.
        let tmp = path.with_extension("json.tmp");
        if fs::write(&tmp, text).is_ok() {
            let _ = fs::rename(&tmp, path);
        }
    }
}

fn created(pid: u32) -> Option<u64> {
    #[cfg(windows)]
    {
        win::created(pid)
    }
    #[cfg(not(windows))]
    {
        let _ = pid;
        None
    }
}

/// Kills each entry whose pid still belongs to the same process. Never the shell itself.
fn kill_entries(entries: impl Iterator<Item = Entry>) -> usize {
    let me = std::process::id();
    entries
        .filter(|e| e.pid != me)
        .filter(|e| {
            #[cfg(windows)]
            {
                win::kill_if(e.pid, e.created)
            }
            #[cfg(not(windows))]
            {
                let _ = e;
                false
            }
        })
        .count()
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    use std::path::Path;
    use std::time::{Duration, Instant};

    /// A long-lived child that spawns a grandchild: `cmd /c` running `ping` for ~60 s.
    fn sleeper() -> Command {
        let system_root = std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into());
        let mut cmd = Command::new(Path::new(&system_root).join("System32").join("cmd.exe"));
        cmd.args(["/c", "ping -n 60 127.0.0.1 >NUL"]);
        cmd
    }

    /// A long-lived single process (no grandchild), for the registry tests.
    fn pinger() -> Command {
        let system_root = std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into());
        let mut cmd = Command::new(Path::new(&system_root).join("System32").join("PING.EXE"));
        cmd.args(["-n", "60", "127.0.0.1"])
            .stdout(std::process::Stdio::null());
        cmd
    }

    fn wait_until(mut f: impl FnMut() -> bool) -> bool {
        let start = Instant::now();
        while start.elapsed() < Duration::from_secs(10) {
            if f() {
                return true;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        false
    }

    fn alive(pid: u32) -> bool {
        win::running(pid)
    }

    #[test]
    fn job_holds_grandchildren_and_terminate_kills_them() {
        let group = Group::new().expect("job");
        let mut child = group.spawn(&mut sleeper()).expect("spawn");
        assert!(
            wait_until(|| group.pids().len() >= 2),
            "cmd and ping both in the job"
        );
        let pids = group.pids();
        group.terminate();
        assert!(
            wait_until(|| pids.iter().all(|&p| !alive(p))),
            "every pid of the job died"
        );
        let _ = child.wait();
    }

    #[test]
    fn dropping_the_group_kills_the_tree() {
        let group = Group::new().expect("job");
        let mut child = group.spawn(&mut sleeper()).expect("spawn");
        assert!(wait_until(|| group.pids().len() >= 2));
        let pids = group.pids();
        drop(group);
        assert!(
            wait_until(|| pids.iter().all(|&p| !alive(p))),
            "KILL_ON_JOB_CLOSE"
        );
        let _ = child.wait();
    }

    #[test]
    fn registry_reaps_previous_run_and_skips_reused_pids() {
        let dir = std::env::temp_dir().join(format!("vt-procs-{}", std::process::id()));
        let path = dir.join("sidecars.json");
        let _ = fs::remove_file(&path);

        // "Previous run": a process outside any job, recorded, then the shell "crashed".
        let mut orphan = pinger().spawn().expect("spawn");
        let first = Registry::new(Some(path.clone()));
        first.record("voice", &[orphan.id()]);
        assert_eq!(first.get("voice").len(), 1);
        // A pid with a wrong creation time must survive the reap.
        let mut bystander = pinger().spawn().expect("spawn");
        let mut entries: Entries =
            serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
        entries.insert(
            "core".into(),
            vec![Entry {
                pid: bystander.id(),
                created: 1,
            }],
        );
        fs::write(&path, serde_json::to_string(&entries).unwrap()).unwrap();
        drop(first);

        let next = Registry::new(Some(path.clone()));
        assert_eq!(next.reap_previous(), 1);
        assert!(wait_until(|| !alive(orphan.id())), "recorded orphan killed");
        assert!(alive(bystander.id()), "reused pid left alone");
        assert_eq!(fs::read_to_string(&path).unwrap(), "{}");

        let _ = bystander.kill();
        let _ = bystander.wait();
        let _ = orphan.wait();
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn reap_owner_kills_only_that_owner() {
        let reg = Registry::new(None);
        let mut a = pinger().spawn().unwrap();
        let mut b = pinger().spawn().unwrap();
        reg.record("voice", &[a.id()]);
        reg.record("core", &[b.id()]);
        assert_eq!(reg.reap_owner("voice"), 1);
        assert!(wait_until(|| !alive(a.id())));
        assert!(alive(b.id()));
        assert!(reg.get("voice").is_empty());
        let _ = b.kill();
        let _ = b.wait();
        let _ = a.wait();
    }
}
