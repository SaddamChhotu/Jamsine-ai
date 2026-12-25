; Compile only in the Inno Setup 6 IDE. Never use Run on the owner's machine.
; This produces an isolated test candidate. The Node source comparison and
; Windows upgrade test remain separate release gates.
#define JasmineTestDir "candidates\IDE-TEST-" + GetDateTimeString("yyyymmdd-hhnnss")
#define ProjectRoot AddBackslash(SourcePath) + "..\"
#define ProjectHash(str RelativePath) LowerCase(GetSHA256OfFile(ProjectRoot + RelativePath))
#include "jasmine-320-pins.isi"
#if DirExists(AddBackslash(SourcePath) + JasmineTestDir)
  #error Existing output directory. Recompile with a new timestamp.
#endif
#if ProjectHash("installer\bundle-320\Jasmine AI.exe") != ExeHash
  #error Versioned launcher does not match the expected 3.2.0 launcher.
#endif
#if ProjectHash("Jasmine AI.exe") != ExeHash
  #error Project shortcut target does not match the versioned launcher.
#endif
#if ProjectHash("resources\app.asar") != AppHash
  #error Application archive does not match the reviewed checkpoint.
#endif
#if ProjectHash("resources\mobile\jasmine-mobile.apk") != MobileHash
  #error Mobile package differs from the existing distribution.
#endif
#if !FileExists(ProjectRoot + "resources\python-runtime\python\python.exe") || !FileExists(ProjectRoot + "resources\voice-runtime\venv\pyvenv.cfg") || !FileExists(ProjectRoot + "resources\computer-runtime\venv\pyvenv.cfg")
  #error Python runtime or environment configuration missing.
#endif
#include "jasmine-320.iss"
