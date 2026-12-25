import sys, os, time, json, subprocess
from pathlib import Path

ROOT = Path(r"C:\Users\USERNAME\.gemini\antigravity\scratch\jasmine-app")
CODE = ROOT / "resources/jasmine-computer"

def point_target(x, y, duration=3.5):
    hud = subprocess.Popen(
        [sys.executable, "-B", "-u", str(CODE / "overlay_hud.py")],
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding="utf8"
    )

    line = hud.stdout.readline()

    def send(**data):
        hud.stdin.write(json.dumps(data) + "\n")
        hud.stdin.flush()

    task_id = "guide_point"
    send(cmd="state", state={
        "id": task_id, "phase": "running", "step": 1,
        "task": "Sirf Dekho: Calculator Seven", "source": "voice",
        "thought": "Pointing to Calculator button Seven without touching mouse",
        "startedAt": int(time.time()*1000)
    })
    time.sleep(0.3)

    send(cmd="cursor_move", id=task_id, step=1, x=x, y=y, at=int(time.time()*1000))
    time.sleep(duration)

    send(cmd="state", state={
        "id": task_id, "phase": "done", "step": 1, "status": "done",
        "summary": "Target indicated successfully",
        "finishedAt": int(time.time()*1000)
    })
    time.sleep(0.5)
    send(cmd="shutdown")
    try:
        hud.wait(timeout=2)
    except Exception:
        hud.kill()

if __name__ == "__main__":
    point_target(1550, 713, 4.0)
