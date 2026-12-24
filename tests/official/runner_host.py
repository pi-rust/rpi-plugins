"""Compile the tested desktop's own task runner into a disposable, offline regression test."""
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent
HOST = Path(os.environ.get("RPI_WORK", HERE.parents[2] / "rpi-work")).resolve()
DATA = HOST / "apps/work-desktop/src/data"
MANIFEST = """[package]
name="panel-runner-test"
version="0.1.0"
edition="2024"
[dependencies]
serde_json="1"
serde={version="1",features=["derive"]}
tokio={version="1",features=["process","io-util","macros","sync","rt","time"]}
uuid={version="1",features=["v4"]}
libc="0.2"
"""


def verify():
    with tempfile.TemporaryDirectory() as directory:
        root = Path(directory)
        modules = root / "src/data"
        modules.mkdir(parents=True)
        (root / "Cargo.toml").write_text(MANIFEST)
        shutil.copyfile(HERE / "runner_host.rs", root / "src/main.rs")
        shutil.copyfile(DATA / "project_task.rs", modules / "project_task.rs")
        shutil.copyfile(DATA / "plugin_project/jobs.rs", modules / "jobs.rs")
        sample = root / "sample"
        (sample / "src").mkdir(parents=True)
        (sample / "Cargo.toml").write_text('[package]\nname="sample"\nversion="0.1.0"\nedition="2021"\n')
        (sample / "src/lib.rs").write_text("#[test] fn sum(){assert_eq!(99+5,104);}\n")
        (sample / "package.json").write_text('{"scripts":{"test":"node -e \\"if (99+5!==104) process.exit(1)\\""}}')
        (sample / "orders.py").write_text("def total(x, fee): return x\n")
        (sample / "test_orders.py").write_text(
            "import unittest\nfrom orders import total\nclass TestOrders(unittest.TestCase):\n"
            "    def test_fee(self): self.assertEqual(total(99, 5), 104)\n")
        subprocess.run(["git", "init", "-q"], cwd=sample, check=True)
        subprocess.run(["git", "add", "."], cwd=sample, check=True)
        subprocess.run(["cargo", "generate-lockfile", "--offline"], cwd=sample, check=True)
        subprocess.run(["cargo", "run", "--offline", "--quiet"], cwd=root, timeout=240, check=True)


if __name__ == "__main__":
    verify()
