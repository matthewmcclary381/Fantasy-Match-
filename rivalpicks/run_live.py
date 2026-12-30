"""Run the two independent processes with one command. Ctrl+C stops both."""
import os
import subprocess
import sys
import time
from pathlib import Path


def main():
    os.chdir(Path(__file__).resolve().parent)
    processes = []
    try:
        for cmd in (["node", "--env-file-if-exists=.env", "server.js"],
                    [sys.executable, "-u", "live_nba_worker.py"]):
            processes.append(subprocess.Popen(cmd))
        while all(p.poll() is None for p in processes):
            time.sleep(0.5)
        return next((p.returncode for p in processes if p.returncode), 0)
    except KeyboardInterrupt:
        return 0
    finally:
        for p in processes:
            if p.poll() is None:
                p.terminate()
        for p in processes:
            try:
                p.wait(5)
            except subprocess.TimeoutExpired:
                p.kill()
                p.wait()


if __name__ == "__main__":
    sys.exit(main())
