import sys, os, time, json, subprocess
from pathlib import Path
import win32api

ROOT = Path(r"C:\Users\USERNAME\.gemini\antigravity\scratch\jasmine-app")
CODE = ROOT / "resources/jasmine-computer"

def run_demo():
    hud = subprocess.Popen(
        [sys.executable, "-B", "-u", str(CODE / "overlay_hud.py")],
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding="utf8"
    )

    # Wait for ready
    line = hud.stdout.readline()
    print("HUD ready:", line.strip())

    def send(**data):
        hud.stdin.write(json.dumps(data) + "\n")
        hud.stdin.flush()

    sw, sh = win32api.GetSystemMetrics(0), win32api.GetSystemMetrics(1)

    task_id = "live_demo"
    send(cmd="state", state={
        "id": task_id, "phase": "running", "step": 1,
        "task": "S3 Rounded Pointer Live Demo", "source": "voice",
        "thought": "Testing rounded pointer movement and click ripples",
        "startedAt": int(time.time()*1000)
    })

    time.sleep(0.6)

    points = [
        (sw // 2, sh // 2),
        (sw // 2 - 220, sh // 2 - 120),
        (sw // 2 + 220, sh // 2 - 120),
        (sw // 2 + 180, sh // 2 + 140),
        (sw // 2, sh // 2)
    ]

    step = 1
    for pt in points:
        # Move OS cursor
        win32api.SetCursorPos(pt)
        # Send cursor_move to HUD
        send(cmd="cursor_move", id=task_id, step=step, x=pt[0], y=pt[1], at=int(time.time()*1000))
        time.sleep(0.9)

        # Click ripple
        step += 1
        send(cmd="state", state={
            "id": task_id, "phase": "running", "step": step,
            "task": "S3 Rounded Pointer Live Demo", "source": "voice",
            "thought": f"Clicking at {pt[0]}, {pt[1]}",
            "startedAt": int(time.time()*1000)
        })
        send(cmd="cursor_click", id=task_id, step=step, x=pt[0], y=pt[1], at=int(time.time()*1000))
        time.sleep(1.0)
        step += 1
        send(cmd="state", state={
            "id": task_id, "phase": "running", "step": step,
            "task": "S3 Rounded Pointer Live Demo", "source": "voice",
            "thought": "Moving to next target",
            "startedAt": int(time.time()*1000)
        })
        time.sleep(0.3)

    send(cmd="state", state={
        "id": task_id, "phase": "done", "step": step, "status": "done",
        "summary": "Live pointer demo completed successfully!",
        "finishedAt": int(time.time()*1000)
    })
    time.sleep(1.2)
    send(cmd="shutdown")
    try:
        hud.wait(timeout=3)
    except Exception:
        hud.kill()
    print("DEMO_FINISHED")

if __name__ == "__main__":
    run_demo()
