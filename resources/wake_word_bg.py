"""
Jasmine Wake Word Detector — Background Process
Listens for the character's own name (and for "Jasmine") and emits JSON events
to stdout. Spawned by Electron main.js as a child process.

Usage: wake_word_bg.py [--name "Ayesha"] [--device-index N] [--offline]

--name          is the name the user gave their character. It arrives on argv so this
                script needs no settings file of its own; main.js restarts the process
                when the name changes.
--device-index  optional PyAudio microphone device index.
--offline       use local Windows System.Speech offline keyword spotting first.
"""

from __future__ import annotations

import os
import re
import subprocess
import sys
import json
import threading
import time

# ── Dependency Guard (Lazy so --offline Windows System.Speech works without PyAudio) ──
sr = None


def _ensure_online_deps():
    global sr
    if sr is not None:
        return sr
    try:
        import speech_recognition as _sr
    except ImportError:
        print(json.dumps({
            "type": "ERROR",
            "msg": "DEPENDENCY_MISSING: 'speech_recognition' is not installed. Run: pip install SpeechRecognition"
        }))
        sys.stdout.flush()
        sys.exit(1)

    try:
        import pyaudio  # noqa: F401
    except ImportError:
        print(json.dumps({
            "type": "ERROR",
            "msg": "DEPENDENCY_MISSING: 'pyaudio' is not installed. Run: pip install pyaudio"
        }))
        sys.stdout.flush()
        sys.exit(1)

    sr = _sr
    return sr


# ── Fuzzy Wake Word Matching ─────────────────────────────────────────────────
# Google Speech API sometimes mis-hears "Jasmine" as similar phonetic variants.
WAKE_WORD_VARIANTS = {
    "jasmine", "jasmin", "jasmeen", "jazmin", "jazmine", "jasminn",
    "yasmin", "yasmine", "jasmyn", "jasmynn", "jasmijn",
}


def _custom_names(argv) -> set:
    names = set()
    for index, arg in enumerate(argv):
        if arg != "--name" or index + 1 >= len(argv):
            continue
        parts = argv[index + 1].strip().split()
        first = parts[0].lower() if parts else ""
        if len(first) >= 3:
            names.add(first)
    return names


def _device_index(argv) -> int | None:
    for index, arg in enumerate(argv):
        if arg == "--device-index" and index + 1 < len(argv):
            try:
                val = int(argv[index + 1])
                return val if val >= 0 else None
            except ValueError:
                return None
    return None


CUSTOM_NAMES = _custom_names(sys.argv[1:])
DEVICE_INDEX = _device_index(sys.argv[1:])
ONLINE_REQUESTED = "--online" in sys.argv[1:] or os.environ.get("JASMINE_WAKE_ONLINE") == "1"
OFFLINE_REQUESTED = not ONLINE_REQUESTED


def _is_custom_name(w: str) -> bool:
    for name in CUSTOM_NAMES:
        if w == name:
            return True
        if len(name) >= 4 and len(w) >= 4 and abs(len(w) - len(name)) <= 1 and w.startswith(name[:4]):
            return True
    return False


# Primary check: the character's own name, then "Jasmine" and its phonetic variants.
def is_wake_word(word: str) -> bool:
    w = re.sub(r"^[^\w]+|[^\w]+$", "", word.lower().strip())
    if not w:
        return False
    if _is_custom_name(w):
        return True
    if w in WAKE_WORD_VARIANTS:
        return True
    if len(w) >= 5 and (w.startswith("jasm") or w.startswith("jazm")):
        return True
    return False


def find_trigger_word(words: list) -> str | None:
    """Find the trigger word from a list of words. Returns the word or None."""
    for word in words:
        if is_wake_word(word):
            return word
    return None


def _close_mic_safely(mic: sr.Microphone | None) -> None:
    """Safely close a SpeechRecognition microphone even when stream initialization failed."""
    if mic is None:
        return
    try:
        if getattr(mic, "stream", None) is not None:
            mic.__exit__(None, None, None)
    except Exception:
        pass


def _listen_offline_windows() -> None:
    """Offline wake word spotting on Windows using built-in .NET System.Speech.Recognition."""
    phrases = sorted(WAKE_WORD_VARIANTS | CUSTOM_NAMES)
    expanded = []
    for p in phrases:
        expanded.append(p)
        expanded.append(f"hey {p}")
        expanded.append(f"ok {p}")
    env = os.environ.copy()
    env["JASMINE_WAKE_PHRASES"] = json.dumps(expanded, ensure_ascii=False)
    ps_script = r"""
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$phrases = $env:JASMINE_WAKE_PHRASES | ConvertFrom-Json
$choices = New-Object System.Speech.Recognition.Choices
foreach ($p in $phrases) { $choices.Add([string]$p) }
$gb = New-Object System.Speech.Recognition.GrammarBuilder
$gb.Append($choices)
$grammar = New-Object System.Speech.Recognition.Grammar($gb)
$engine = New-Object System.Speech.Recognition.SpeechRecognitionEngine
$engine.LoadGrammar($grammar)
$engine.SetInputToDefaultAudioDevice()
$engine.RecognizeAsync([System.Speech.Recognition.RecognizeMode]::Multiple)
[Console]::WriteLine('{"type":"INFO","msg":"Offline Windows wake-word listener ready."}')
[Console]::Out.Flush()
Register-ObjectEvent -InputObject $engine -EventName SpeechRecognized -Action {
    $res = $Event.SourceEventArgs.Result
    if ($res -and $res.Confidence -ge 0.55) {
        $obj = @{ type = 'MATCH'; text = $res.Text; confidence = [Math]::Round($res.Confidence, 3) }
        [Console]::WriteLine(($obj | ConvertTo-Json -Compress))
        [Console]::Out.Flush()
    }
} | Out-Null
while ($true) { Start-Sleep -Milliseconds 250 }
"""
    ps_exe = os.path.join(os.environ.get("SystemRoot") or r"C:\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe")
    if not os.path.isfile(ps_exe):
        ps_exe = "powershell.exe"
    proc = subprocess.Popen(
        [ps_exe, "-NoProfile", "-NonInteractive", "-Command", "-"],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        encoding="utf-8",
        errors="replace",
        env=env,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    assert proc.stdin is not None and proc.stdout is not None and proc.stderr is not None
    proc.stdin.write(ps_script)
    proc.stdin.close()
    stderr_lines: list[str] = []

    def _drain_stderr() -> None:
        try:
            assert proc.stderr is not None
            for err_line in proc.stderr:
                clean = err_line.strip()
                if clean and len(stderr_lines) < 12:
                    stderr_lines.append(clean)
        except Exception:
            pass

    threading.Thread(target=_drain_stderr, daemon=True).start()
    try:
        for line in proc.stdout:
            line = line.strip()
            if not line:
                continue
            try:
                msg = json.loads(line)
            except ValueError:
                continue
            if msg.get("type") == "INFO":
                print(json.dumps(msg))
                sys.stdout.flush()
            elif msg.get("type") == "MATCH":
                text = str(msg.get("text") or "").lower().strip()
                trigger_word = find_trigger_word(text.split())
                if trigger_word:
                    command = re.sub(rf"^(?:(?:hey|ok|okay)\s+)?{re.escape(trigger_word)}\b", "", text, count=1, flags=re.I).strip()
                    print(json.dumps({"type": "WAKE_WORD", "text": text, "command": command, "offline": True}))
                    sys.stdout.flush()
        try:
            rc = proc.wait(timeout=2)
        except Exception:
            rc = -1
        detail = "; ".join(stderr_lines)[:240] or f"exit code {rc}"
        raise RuntimeError(f"System.Speech recognizer exited ({detail})")
    finally:
        try:
            if proc.poll() is None:
                if os.name == "nt":
                    subprocess.run(
                        ["taskkill", "/PID", str(proc.pid), "/T", "/F"],
                        stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL,
                        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                    )
                else:
                    proc.terminate()
        except Exception:
            pass


def listen_for_jasmine():
    offline_failed = False
    if OFFLINE_REQUESTED and os.name == "nt":
        try:
            _listen_offline_windows()
            return
        except Exception as e:
            offline_failed = True
            print(json.dumps({"type": "INFO", "msg": f"Offline wake-word unavailable ({e}), falling back to SpeechRecognition."}))
            sys.stdout.flush()

    sr_mod = _ensure_online_deps()
    r = sr_mod.Recognizer()
    r.energy_threshold = 300
    r.dynamic_energy_threshold = True

    max_open_attempts = 4
    attempt = 0

    while attempt < max_open_attempts:
        mic = None
        stream_started_at = time.monotonic()
        consecutive_net_errors = 0
        try:
            mic = sr_mod.Microphone(device_index=DEVICE_INDEX) if DEVICE_INDEX is not None else sr_mod.Microphone()
            source = mic.__enter__()
            if getattr(source, "stream", None) is None:
                raise OSError("Microphone audio stream is None")

            stream_started_at = time.monotonic()
            print(json.dumps({"type": "INFO", "msg": "Microphone initialized. Tuning ambient noise..."}))
            sys.stdout.flush()

            if getattr(source, "stream", None) is None:
                raise OSError("Microphone audio stream unavailable before calibration")
            r.adjust_for_ambient_noise(source, duration=0.5)

            listening = " or ".join(sorted(CUSTOM_NAMES) + ["Jasmine"])
            print(json.dumps({"type": "INFO", "msg": f"Listening in background for {listening}."}))
            sys.stdout.flush()

            while True:
                try:
                    audio = r.listen(source, phrase_time_limit=10)

                    text = r.recognize_google(audio).lower()
                    consecutive_net_errors = 0
                    attempt = 0
                    words = text.split()
                    trigger_word = find_trigger_word(words)

                    if trigger_word:
                        command = text.replace(trigger_word, "", 1).strip()
                        result = {
                            "type": "WAKE_WORD",
                            "text": text,
                            "command": command
                        }
                        print(json.dumps(result))
                        sys.stdout.flush()

                except sr_mod.UnknownValueError:
                    consecutive_net_errors = 0
                    if time.monotonic() - stream_started_at >= 5.0:
                        attempt = 0
                except sr_mod.RequestError:
                    consecutive_net_errors += 1
                    print(json.dumps({"type": "ERROR", "msg": "Google Speech API Connection Issue"}))
                    sys.stdout.flush()
                    if consecutive_net_errors >= 3 and os.name == "nt" and not offline_failed:
                        print(json.dumps({"type": "INFO", "msg": "Switching to offline local Windows wake-word listener."}))
                        sys.stdout.flush()
                        _close_mic_safely(mic)
                        mic = None
                        try:
                            _listen_offline_windows()
                            return
                        except Exception as off_err:
                            offline_failed = True
                            print(json.dumps({"type": "ERROR", "msg": f"Offline wake-word fallback failed: {off_err}"}))
                            sys.stdout.flush()
                    time.sleep(min(15.0, 2.0 ** consecutive_net_errors))
                except (AssertionError, AttributeError, OSError) as e:
                    print(json.dumps({"type": "ERROR", "msg": f"Microphone stream interrupted: {e}"}))
                    sys.stdout.flush()
                    if time.monotonic() - stream_started_at >= 10.0:
                        attempt = 0
                    raise
                except Exception as e:
                    print(json.dumps({"type": "ERROR", "msg": str(e)}))
                    sys.stdout.flush()

        except (OSError, AssertionError, AttributeError, Exception) as e:
            attempt += 1
            print(json.dumps({
                "type": "ERROR",
                "msg": f"MICROPHONE_ERROR: {str(e)}. Retry {attempt}/{max_open_attempts}."
            }))
            sys.stdout.flush()
            _close_mic_safely(mic)
            mic = None
            if attempt >= 2 and os.name == "nt" and not offline_failed:
                print(json.dumps({"type": "INFO", "msg": "Microphone unavailable/busy — switching to offline Windows wake-word listener."}))
                sys.stdout.flush()
                try:
                    _listen_offline_windows()
                    return
                except Exception as off_err:
                    offline_failed = True
                    print(json.dumps({"type": "ERROR", "msg": f"Offline wake-word fallback failed: {off_err}"}))
                    sys.stdout.flush()
            if attempt >= max_open_attempts:
                sys.exit(1)
            time.sleep(min(30.0, 2.0 ** attempt))
        finally:
            _close_mic_safely(mic)


if __name__ == "__main__":
    if any(arg in ("-h", "--help") for arg in sys.argv[1:]):
        print('Usage: wake_word_bg.py [--name "Ayesha"] [--device-index N] [--offline]')
        sys.exit(0)
    try:
        listen_for_jasmine()
    except KeyboardInterrupt:
        sys.exit(0)
