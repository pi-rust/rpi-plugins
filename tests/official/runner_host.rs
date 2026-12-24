// Built by runner_host.py using unmodified project-task and job modules from the host.
mod data {
    mod jobs;
    pub mod project_task;
    use serde_json::json;
    use std::{fs, path::Path, time::Duration};

    pub async fn verify(root: &Path) {
        let path = root.to_str().unwrap().to_owned();
        let other = ("same-package".to_owned(), "other".to_owned(), path.clone());
        let owner = ("same-package".to_owned(), "demo".to_owned(), path.clone());
        let different = ("different-package".to_owned(), "demo".to_owned(), path);
        let suites = ["git", "cargo", "npm", "python", "python"];
        for (index, name) in suites.into_iter().enumerate() {
            if index == 4 {
                fs::write(root.join("orders.py"), "def total(x, fee): return x + fee\n").unwrap();
            }
            let suite: project_task::Suite = serde_json::from_value(json!(name)).unwrap();
            let started = jobs::start(owner.clone(), suite).unwrap();
            assert!(jobs::start(owner.clone(), suite).is_err());
            assert_eq!(jobs::status(&other).unwrap()["status"], "idle");
            assert_eq!(jobs::status(&different).unwrap()["status"], "idle");
            loop {
                tokio::time::sleep(Duration::from_millis(100)).await;
                let state = jobs::status(&owner).unwrap();
                assert_eq!(state["id"], started["id"]);
                if state["status"] == "running" {
                    continue;
                }
                let expected = if index == 3 { "failed" } else { "passed" };
                assert_eq!(state["status"], expected, "{state}");
                assert_eq!(state["code"], if index == 3 { 1 } else { 0 });
                if index == 3 {
                    assert!(state["log"].as_str().unwrap().contains("AssertionError"));
                }
                println!("{} => {}", suite.label(), expected);
                break;
            }
        }
        use project_task::{run, Suite};
        fs::remove_file(root.join("package.json")).unwrap();
        assert!(run(root, Suite::Npm, Duration::from_secs(10)).await.is_err());
        fs::remove_file(root.join("test_orders.py")).unwrap();
        let zero = run(root, Suite::Python, Duration::from_secs(10)).await.unwrap();
        assert_eq!(zero.0, "error");
        fs::write(root.join("test_sleep.py"), "import time\ntime.sleep(20)\n").unwrap();
        let timed = run(root, Suite::Python, Duration::from_millis(500)).await.unwrap();
        assert_eq!(timed.0, "timeout");
        println!("Verified isolation, duplicate guard, missing manifest, no tests and deadline");
    }
}

#[tokio::main(flavor = "current_thread")]
async fn main() {
    data::verify(&std::fs::canonicalize("sample").unwrap()).await;
}
