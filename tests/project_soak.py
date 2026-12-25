"""Four-hour synthetic Jasmine regression. Run from the project with Python on Windows."""
from pathlib import Path
from datetime import datetime
import hashlib
import json
import os
import runpy
import subprocess
import sys
import time
import traceback

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "output"
PROJECT = ROOT / "resources/app.asar"
DESKTOP = Path(os.environ["LOCALAPPDATA"]) / "Programs/Jasmine AI/resources/app.asar"
GUARD = ROOT / "tests/offline-only.cjs"
PY = [sys.executable, "-B", "-X", "utf8"]
VOICE = ROOT / "resources/voice-runtime/venv/Scripts/python.exe"
TASKS = {
    "ui": ("tests/interface_ui.py", "--packed"),
    "documents": ("tests/documents_ui.py",),
    "mobile": ("tests/mobile_notices_ui.py",),
    "plugins": ("tests/plugin_panel_ui.py",),
    "review": ("AI_HANDOVER/export_review.py",),
}

def deny_external(event, args):
    if event == "socket.connect":
        address = args[1]
        if isinstance(address, tuple) and address[0] not in {"127.0.0.1", "::1", "localhost"}:
            raise PermissionError("External socket blocked by Jasmine offline tests")

def child(key):
    sys.addaudithook(deny_external)
    if key == "voice":
        sys.argv = ["unittest", "discover", "-s", "tests", "-p", "*_test.py"]
        runpy.run_module("unittest", run_name="__main__")
    else:
        sys.argv = list(TASKS[key])
        sys.path.insert(0,str(ROOT / "tests"))
        runpy.run_path(str(ROOT / sys.argv[0]), run_name="__main__")

def now():
    return datetime.now().astimezone().isoformat(timespec="seconds")

def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()

def atomic(path, body):
    tmp = path.with_suffix(".new")
    tmp.write_text(body, encoding="utf-8")
    for attempt in range(6):
        try:
            tmp.replace(path)
            return
        except PermissionError:
            if attempt == 5:
                raise
            time.sleep(.2)

def main(smoke, desktop_baseline=None):
    if desktop_baseline is not None:
        if not smoke or len(desktop_baseline)!=64 or any(c not in "0123456789abcdef" for c in desktop_baseline):
            raise SystemExit("Stage 1 requires the full expected installed SHA-256 from the last approved Desktop release.")
    import msvcrt
    OUT.mkdir(exist_ok=True)
    lock = (OUT / "project-soak.lock").open("a+b")
    try:
        msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
    except OSError:
        raise SystemExit("Another Jasmine soak supervisor is active.")
    kind = "stage1-smoke" if desktop_baseline else "smoke" if smoke else "4h"
    folder = OUT / (datetime.now().strftime("project-"+kind+"-%Y%m%d-%H%M%S-")+str(os.getpid()))
    folder.mkdir()
    # Pass system/runtime paths only. Never inherit API keys, cloud credentials or live flags.
    allowed = "SYSTEMROOT WINDIR PATH PATHEXT TEMP TMP COMSPEC PROGRAMFILES PROGRAMFILES(X86) PROGRAMW6432 USERPROFILE LOCALAPPDATA APPDATA SYSTEMDRIVE HOMEDRIVE HOMEPATH PROCESSOR_ARCHITECTURE NUMBER_OF_PROCESSORS"
    env = {k:v for k,v in os.environ.items() if k.upper() in allowed.split()}
    env.update(PYTHONUTF8="1", PYTHONDONTWRITEBYTECODE="1", CI="1",
               NO_PROXY="localhost,127.0.0.1,::1", HTTP_PROXY="http://127.0.0.1:1",
               HTTPS_PROXY="http://127.0.0.1:1", npm_config_offline="true")
    node = ["node","--require",str(GUARD)]
    cmds = {key: PY + [__file__,"--worker",key] for key in TASKS}
    cmds["voice"] = [str(VOICE),*PY[1:],__file__,"--worker","voice"]
    cmds["launcher"] = node + ["installer/start-project.cjs","--check"]
    cmds["setup"] = node + ["installer/build-full-320.cjs","--check"]
    cmds["node"] = node + ["--test","tests/*.test.cjs","remote/*.test.cjs",
                           "remote/jasmine-remote/*.test.mjs","installer/test-full-320.cjs",
                           "installer/incremental.test.mjs"]
    cmds["chat"] = node + ["--test","tests/chat-workspace.test.cjs","tests/model-selection.test.cjs",
                           "tests/workspace-integration.test.cjs","tests/chat-session-persistence.test.cjs",
                           "tests/interface-layout.test.cjs","tests/api-cost.test.cjs"]
    full = ["launcher","node","voice","review","documents","mobile","plugins","ui","setup"]
    schedule = [full,["chat"],["ui"],["voice"],["mobile","documents"],["chat"],["plugins"],
                ["ui"],full,["voice"],["chat"],["mobile","documents"],["ui"],["plugins"],["chat"],full]
    if smoke:
        schedule = [["launcher","chat","setup"]]
    ticks = folder / "health"
    events = folder / "events.jsonl"
    results = []
    problems = []
    plan = [(i*900, key) for i,jobs in enumerate(schedule) for key in jobs]
    active = None
    monitor = None
    current = ""
    sample = {}
    started = now()
    start = time.monotonic()
    length = 20 if smoke else 14400
    fingerprints = {}
    def status(state):
        elapsed = int(time.monotonic()-start)
        activity = (current or "स्वास्थ्य जाँच") if state == "RUNNING" else state
        checks = sum(x["result"]=="PASS" for x in results)
        failed = [x["log"] for x in results if x["result"]!="PASS"]
        data = dict(state=state,started=started,updated=now(),seconds=elapsed,target=length,
                    pid=os.getpid(),folder=folder.name,active=current,passed=checks,
                    planned=len(plan),failed=failed,issues=problems,health=sample,hashes=fingerprints)
        atomic(folder/"status.json",json.dumps(data,indent=2))
        lines = [f"# Jasmine AI · {kind} · {state}", "",
                 f"शुरू {started}  ", f"अंतिम जाँच {now()}  ", f"समय {elapsed} / {length} सेकंड  ",
                 f"पास {checks}/{len(plan)} समूह · असफल {len(failed)} · अभी {activity}  ",
                 f"सेवा चक्र {sample.get('turn',0)} · सबसे लंबा अंतर {sample.get('maxGapMs',0)} ms · अधिकतम RSS {sample.get('peakRss',0)//1048576} MiB  ",
                 f"PID {os.getpid()} · {folder.name}", "",
                 "## समस्याएँ", ""]
        if desktop_baseline:
            lines[2:2] = ["Stage 1 · Project की जाँच Setup pin से और Desktop की पिछले स्वीकृत SHA से।  ",
                          "Project `"+fingerprints.get("project","")+"`  ",
                          "Desktop `"+fingerprints.get("desktop","")+"`  ",
                          "अपेक्षित Desktop `"+desktop_baseline+"`",""]
        lines.extend("- "+issue for issue in problems)
        if not problems and not failed:
            lines.append("इस समय कोई दर्ज समस्या नहीं। केवल अंतिम PASS को पूरा मानें।")
        lines.extend(["", "## परीक्षण", "", "| जाँच | परिणाम | सेकंड | लॉग |","|---|---|---:|---|"])
        for e in results:
            lines.append(f"| {e['name']} | {e['result']} | {e['duration']} | [{e['log']}]({e['log']}) |")
        lines.extend(["", "नमूना डेटा। वास्तविक माइक्रोफ़ोन, बिलिंग और API की जाँच शामिल नहीं है।",
                      "अगर RUNNING की समय मुहर दो मिनट से पुरानी हो तो प्रक्रिया की स्थिति जाँचें।"])
        atomic(folder/"REPORT.md","\n".join(lines)+"\n")
        atomic(OUT/("Project-"+kind+"-Status.md"),"\n".join(lines).replace("](","]("+folder.name+"/")+"\n")
    def spawn(command, path):
        with path.open("xb") as stream:
            return subprocess.Popen(command,cwd=ROOT,env=env,stdin=subprocess.DEVNULL,
                stdout=stream,stderr=subprocess.STDOUT,creationflags=subprocess.CREATE_NO_WINDOW)
    def finish(code):
        nonlocal current,active
        item=dict(name=current,result="PASS" if code==0 else "FAIL",code=code,
                  duration=round(time.monotonic()-launched,2),log=log.name,at=now())
        results.append(item)
        with events.open("a",encoding="utf-8") as f:
            f.write(json.dumps(item)+"\n")
        current = ""
        active = None
    state="ERROR"
    try:
        fingerprints.update(project=digest(PROJECT),desktop=digest(DESKTOP))
        if desktop_baseline:
            pins=(ROOT/"installer/jasmine-320-pins.isi").read_text(encoding="utf8").splitlines()
            if '#define AppHash "'+fingerprints["project"]+'"' not in pins:
                problems.append("Project का SHA और Setup pin अलग हैं।")
            if fingerprints["desktop"]!=desktop_baseline:
                problems.append("Desktop पिछले स्वीकृत SHA से अलग है।")
        elif fingerprints["project"]!=fingerprints["desktop"]:
            problems.append("Project और Desktop के शुरुआती hash अलग हैं।")
        monitor=spawn(node+["tests/phase7-soak.cjs",str(ticks),"--smoke" if smoke else "--four-hours"],folder/"health.log")
        next_report = 0
        while True:
            elapsed=time.monotonic()-start
            service_exit=monitor.poll()
            samples=ticks/"samples.jsonl"
            if samples.exists():
                try:
                    sample=json.loads(samples.read_text("utf-8").splitlines()[-1])
                except (IndexError,json.JSONDecodeError):
                    pass
            if (folder/"STOP").exists():
                state="STOPPED"
                break
            if active:
                code=active.poll()
                if code is None and time.monotonic()-launched>420:
                    active.terminate()
                    active.wait(timeout=15)
                    code="TIMEOUT"
                if code is not None:
                    finish(code)
                    next_report=0
            if service_exit is not None and (service_exit or sample.get("status")!="complete"):
                problems.append("सेवा जाँच अधूरी रही। health.log और health/samples.jsonl देखें।")
                state="INTERRUPTED" if sample.get("status")=="interrupted" else "FAIL"
                break
            if elapsed>length+90 and monitor.poll() is None:
                problems.append("स्वास्थ्य जाँच समय पर समाप्त नहीं हुई।")
                state="INTERRUPTED"
                break
            if not active and len(results)<len(plan) and elapsed>=plan[len(results)][0]:
                current=plan[len(results)][1]
                log=folder/f"{len(results)+1:02d}-{current}.log"
                launched=time.monotonic()
                active=spawn(cmds[current],log)
                next_report=0
            if service_exit is not None and not active and len(results)==len(plan):
                if elapsed<length or sample.get("durationMs")!=length*1000 or sample.get("elapsedMs",0)<length*1000:
                    problems.append("सेवा जाँच की अवधि अधूरी है।")
                for key,path in (("project",PROJECT),("desktop",DESKTOP)):
                    if digest(path)!=fingerprints[key]:
                        problems.append(key+" का बिल्ड बदल गया।")
                state="FAIL" if problems or any(e["code"]!=0 for e in results) else "PASS"
                break
            if elapsed>=next_report:
                status("RUNNING")
                next_report=elapsed+15
            time.sleep(1)
    except KeyboardInterrupt:
        state="STOPPED"
    except Exception as exc:
        problems.append(type(exc).__name__+" · supervisor-error.log")
        (folder/"supervisor-error.log").write_text(traceback.format_exc(),encoding="utf-8")
    finally:
        if monitor and monitor.poll() is None:
            if ticks.exists():
                (ticks/"STOP").touch()
            try:
                monitor.wait(timeout=8)
            except subprocess.TimeoutExpired:
                monitor.terminate()
        if active:
            try:
                active.wait(timeout=20)
            except subprocess.TimeoutExpired:
                active.terminate()
                active.wait(timeout=15)
            finish("INTERRUPTED")
        status(state)
        lock.close()
    print(folder,state,flush=True)
    return 0 if state=="PASS" else 1

if __name__=="__main__":
    os.chdir(ROOT)
    if len(sys.argv)==3 and sys.argv[1]=="--worker":
        child(sys.argv[2])
    elif len(sys.argv)==3 and sys.argv[1]=="--stage1-smoke":
        sys.exit(main(True,sys.argv[2].lower()))
    elif sys.argv[1:] in ([],["--smoke"]):
        sys.exit(main("--smoke" in sys.argv))
    else:
        raise SystemExit("Use project_soak.py [--smoke | --stage1-smoke DESKTOP_SHA256]")
