/**
 * ═══════════════════════════════════════════════════
 *  Desktop Manager Service (Backend)
 * ═══════════════════════════════════════════════════
 * 
 * Handles OS-level desktop automation in the Main Process.
 * Uses @jitsi/robotjs for mouse/keyboard and screenshot-desktop
 * for screen capture. Pattern mirrors browser-manager.js.
 * 
 * CRITICAL: Screenshots are compressed (resized + JPEG) before
 * sending to AI to avoid token limit overflow. Raw PNGs can be
 * 2-5MB which translates to millions of text tokens. Compressed
 * JPEG at 1280px max width = ~50-100KB = safe for Gemini API.
 */

const { ipcMain, nativeImage, desktopCapturer, screen } = require('electron');
const { execFile } = require('child_process');
const path = require('path');
const { isMac, macOpenApplication, macGetActiveWindow, macListWindows } = require('./platform-utils');
const { getWindowsPowerShellPath } = require('./command-safety');

// Lazy-load robotjs to handle environments where native modules may fail
let robot = null;
function getRobot() {
    if (!robot) {
        try {
            robot = require('@jitsi/robotjs');
        } catch (err) {
            console.error('[DesktopManager] Failed to load @jitsi/robotjs:', err.message);
            throw new Error('RobotJS module not available. Mouse/keyboard control requires @jitsi/robotjs.');
        }
    }
    return robot;
}

// Lazy-load screenshot-desktop
let screenshot = null;
function getScreenshot() {
    if (!screenshot) {
        try {
            screenshot = require('screenshot-desktop');
        } catch (err) {
            console.error('[DesktopManager] Failed to load screenshot-desktop:', err.message);
            throw new Error('screenshot-desktop module not available.');
        }
    }
    return screenshot;
}

// Helper: promisified execFile for Windows PowerShell (no shell interpolation)
function execPsPromise(psCommand, timeout = 15000) {
    return new Promise((resolve, reject) => {
        execFile(
            getWindowsPowerShellPath(),
            ['-NoProfile', '-NonInteractive', '-Command', psCommand],
            { windowsHide: true, timeout },
            (error, stdout) => {
                if (error) reject(error);
                else resolve(String(stdout || '').trim());
            },
        );
    });
}

// Helper: sleep (non-blocking)
function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}


/**
 * Register all Desktop Control IPC handlers
 */
function registerDesktopHandlers() {
    console.log('[DesktopManager] Registering desktop control handlers...');

    // ═══════════════════════════════════════════════
    //  DESKTOP SCREENSHOT (Compressed for AI)
    // ═══════════════════════════════════════════════
    ipcMain.handle('desktop-screenshot', async (event, args = {}) => {
        try {
            if (!isMac) {
                try {
                    const { getActiveWindowSafety } = require('./windows-automation');
                    const safety = await getActiveWindowSafety();
                    if (safety?.blocked) {
                        return { success: false, error: safety.reason || 'Screenshot blocked while a password manager or private window is active.' };
                    }
                } catch {}
            }
            let rawBuffer = null;

            // ── METHOD 1: screenshot-desktop (preferred — full screen, multi-monitor) ──
            try {
                const screenshotFn = getScreenshot();
                const options = { format: 'png' };

                // Multi-monitor support
                const displayIdx = Number.isInteger(args.displayId) && args.displayId >= 0 ? args.displayId : null;
                if (displayIdx !== null) {
                    const displays = await screenshotFn.listDisplays();
                    if (displays && displays.length > displayIdx) {
                        options.screen = displays[displayIdx].id;
                    }
                }

                rawBuffer = await screenshotFn(options);
                console.log('[DesktopManager] Screenshot captured via screenshot-desktop');
            } catch (sdErr) {
                console.warn('[DesktopManager] screenshot-desktop failed, trying desktopCapturer fallback:', sdErr.message);
            }

            // ── METHOD 2: Electron desktopCapturer fallback ──
            if (!rawBuffer) {
                try {
                    const sources = await desktopCapturer.getSources({
                        types: ['screen'],
                        thumbnailSize: { width: 1920, height: 1080 }
                    });

                    if (sources && sources.length > 0) {
                        const displayIdx = Number.isInteger(args.displayId) && args.displayId >= 0 ? args.displayId : 0;
                        const sourceIndex = displayIdx < sources.length ? displayIdx : 0;
                        const thumbnail = sources[sourceIndex].thumbnail;
                        rawBuffer = thumbnail.toPNG();
                        console.log('[DesktopManager] Screenshot captured via desktopCapturer fallback');
                    } else {
                        throw new Error('No screen sources found from desktopCapturer');
                    }
                } catch (dcErr) {
                    console.error('[DesktopManager] desktopCapturer fallback also failed:', dcErr.message);
                    return { success: false, error: `Screenshot failed: All capture methods exhausted. Last error: ${dcErr.message}` };
                }
            }

            // ──────────────────────────────────────────────────────
            // CRITICAL: Compress screenshot using Electron's native
            // nativeImage API — no external deps like Jimp needed.
            // Raw PNG screenshot = 2-5MB = millions of text tokens
            // Compressed JPEG at 1280px = ~50-100KB = safe for AI
            // ──────────────────────────────────────────────────────
            const img = nativeImage.createFromBuffer(rawBuffer);
            const size = img.getSize();

            let finalImg = img;
            if (size.width > 1280) {
                const scaleFactor = 1280 / size.width;
                finalImg = img.resize({
                    width: 1280,
                    height: Math.round(size.height * scaleFactor)
                });
            }

            // Convert to JPEG with medium quality (0-100 scale)
            const compressedBuffer = finalImg.toJPEG(50);
            const finalSize = finalImg.getSize();

            console.log(`[DesktopManager] Screenshot compressed: ${(rawBuffer.length / 1024).toFixed(0)}KB PNG → ${(compressedBuffer.length / 1024).toFixed(0)}KB JPEG`);

            return {
                success: true,
                data: compressedBuffer.toString('base64'),
                mimeType: 'image/jpeg',
                resolution: { width: finalSize.width, height: finalSize.height },
                originalResolution: { width: size.width, height: size.height },
                scale: size.width > 0 ? finalSize.width / size.width : 1,
            };
        } catch (err) {
            console.error('[DesktopManager] Screenshot failed:', err.message);
            console.error('[DesktopManager] Stack:', err.stack);
            return { success: false, error: `Screenshot failed: ${err.message}` };
        }
    });

    // ═══════════════════════════════════════════════
    //  MOUSE MOVE
    // ═══════════════════════════════════════════════
    ipcMain.handle('desktop-mouse-move', async (event, { x, y, smooth }) => {
        try {
            const r = getRobot();
            const targetX = Math.round(x);
            const targetY = Math.round(y);

            if (smooth) {
                // Smooth animated movement
                r.moveMouseSmooth(targetX, targetY);
            } else {
                r.moveMouse(targetX, targetY);
            }

            const pos = r.getMousePos();
            return {
                success: true,
                result: `Mouse moved to (${pos.x}, ${pos.y})`,
                position: { x: pos.x, y: pos.y }
            };
        } catch (err) {
            console.error('[DesktopManager] Mouse move failed:', err.message);
            return { success: false, error: `Mouse move failed: ${err.message}` };
        }
    });

    // ═══════════════════════════════════════════════
    //  MOUSE CLICK
    // ═══════════════════════════════════════════════
    ipcMain.handle('desktop-mouse-click', async (event, { x, y, button, doubleClick }) => {
        try {
            const r = getRobot();

            // Move to coordinates if provided
            if (x !== undefined && y !== undefined && x !== null && y !== null) {
                r.moveMouse(Math.round(x), Math.round(y));
                // Small delay to ensure cursor has moved before clicking
                await sleep(50);
            }

            const mouseButton = button || 'left';

            if (doubleClick) {
                r.mouseClick(mouseButton, true); // true = double click
            } else {
                r.mouseClick(mouseButton);
            }

            const pos = r.getMousePos();
            return {
                success: true,
                result: `${doubleClick ? 'Double-clicked' : 'Clicked'} ${mouseButton} button at (${pos.x}, ${pos.y})`,
                position: { x: pos.x, y: pos.y }
            };
        } catch (err) {
            console.error('[DesktopManager] Mouse click failed:', err.message);
            return { success: false, error: `Mouse click failed: ${err.message}` };
        }
    });

    // ═══════════════════════════════════════════════
    //  MOUSE DRAG
    // ═══════════════════════════════════════════════
    ipcMain.handle('desktop-mouse-drag', async (event, { startX, startY, endX, endY, button }) => {
        try {
            const r = getRobot();
            const mouseButton = button || 'left';

            // Move to start position
            r.moveMouse(Math.round(startX), Math.round(startY));
            await sleep(100);

            // Press mouse button down
            r.mouseToggle('down', mouseButton);
            await sleep(100);

            // Move to end position (smooth for better drag behavior)
            r.moveMouseSmooth(Math.round(endX), Math.round(endY));
            await sleep(100);

            // Release mouse button
            r.mouseToggle('up', mouseButton);

            return {
                success: true,
                result: `Dragged from (${startX}, ${startY}) to (${endX}, ${endY}) using ${mouseButton} button`
            };
        } catch (err) {
            console.error('[DesktopManager] Mouse drag failed:', err.message);
            return { success: false, error: `Mouse drag failed: ${err.message}` };
        }
    });

    // ═══════════════════════════════════════════════
    //  MOUSE TOGGLE (press / release — for gesture drag)
    // ═══════════════════════════════════════════════
    ipcMain.handle('desktop-mouse-toggle', async (event, { down, button }) => {
        try {
            const r = getRobot();
            const mouseButton = button || 'left';
            r.mouseToggle(down ? 'down' : 'up', mouseButton);
            return { success: true, result: `Mouse ${down ? 'down' : 'up'} (${mouseButton})` };
        } catch (err) {
            console.error('[DesktopManager] Mouse toggle failed:', err.message);
            return { success: false, error: `Mouse toggle failed: ${err.message}` };
        }
    });

    // ═══════════════════════════════════════════════
    //  DESKTOP SCROLL
    // ═══════════════════════════════════════════════
    ipcMain.handle('desktop-scroll', async (event, { direction, amount, x, y }) => {
        try {
            const r = getRobot();
            const scrollAmount = amount || 5;

            // Move to position if coordinates provided
            if (x !== undefined && y !== undefined && x !== null && y !== null) {
                r.moveMouse(Math.round(x), Math.round(y));
                await sleep(50);
            }

            // RobotJS scrollMouse: positive = up, negative = down
            const scrollValue = direction === 'up' ? scrollAmount : -scrollAmount;
            r.scrollMouse(0, scrollValue);

            return {
                success: true,
                result: `Scrolled ${direction} by ${scrollAmount} clicks`
            };
        } catch (err) {
            console.error('[DesktopManager] Scroll failed:', err.message);
            return { success: false, error: `Scroll failed: ${err.message}` };
        }
    });

    // ═══════════════════════════════════════════════
    //  GET SCREEN SIZE (for gesture coord mapping)
    // ═══════════════════════════════════════════════
    // Returns the OS screen resolution in real pixels (NOT the Electron
    // window size). The gesture controller maps camera-normalized [0..1]
    // hand coordinates onto these dimensions to drive the cursor.
    ipcMain.handle('desktop-get-screen-size', async () => {
        try {
            const r = getRobot();
            const size = r.getScreenSize();
            return { success: true, width: size.width, height: size.height };
        } catch (err) {
            console.error('[DesktopManager] Get screen size failed:', err.message);
            return { success: false, error: `Get screen size failed: ${err.message}` };
        }
    });

    // ═══════════════════════════════════════════════
    //  GET ACTIVE WINDOW
    // ═══════════════════════════════════════════════
    ipcMain.handle('desktop-get-active-window', async () => {
        try {
            // macOS: AppleScript via platform-utils (needs Accessibility permission)
            if (isMac) {
                const windowInfo = await macGetActiveWindow();
                return {
                    success: true,
                    result: `Active window: "${windowInfo.title}" (${windowInfo.processName}) — Position: (${windowInfo.x}, ${windowInfo.y}), Size: ${windowInfo.width}x${windowInfo.height}`,
                    data: windowInfo
                };
            }

            // PowerShell command to get active window info
            const psCommand = `
        Add-Type @"
          using System;
          using System.Runtime.InteropServices;
          using System.Text;
          public class Win32 {
            [DllImport("user32.dll")]
            public static extern IntPtr GetForegroundWindow();
            [DllImport("user32.dll")]
            public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
            [DllImport("user32.dll")]
            public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
            [DllImport("user32.dll")]
            [return: MarshalAs(UnmanagedType.Bool)]
            public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
          }
          public struct RECT {
            public int Left, Top, Right, Bottom;
          }
"@
        $hwnd = [Win32]::GetForegroundWindow()
        $sb = New-Object System.Text.StringBuilder 256
        [Win32]::GetWindowText($hwnd, $sb, 256) | Out-Null
        $title = $sb.ToString()
        $wpid = 0
        [Win32]::GetWindowThreadProcessId($hwnd, [ref]$wpid) | Out-Null
        $proc = Get-Process -Id $wpid -ErrorAction SilentlyContinue
        $rect = New-Object RECT
        [Win32]::GetWindowRect($hwnd, [ref]$rect) | Out-Null
        @{
          title = $title
          processName = $proc.ProcessName
          pid = $wpid
          x = $rect.Left
          y = $rect.Top
          width = $rect.Right - $rect.Left
          height = $rect.Bottom - $rect.Top
        } | ConvertTo-Json
      `;

            const output = await execPsPromise(psCommand, 10000);
            const windowInfo = JSON.parse(output);

            return {
                success: true,
                result: `Active window: "${windowInfo.title}" (${windowInfo.processName}) — Position: (${windowInfo.x}, ${windowInfo.y}), Size: ${windowInfo.width}x${windowInfo.height}`,
                data: windowInfo
            };
        } catch (err) {
            console.error('[DesktopManager] Get active window failed:', err.message);
            return { success: false, error: `Failed to get active window: ${err.message}` };
        }
    });

    // ═══════════════════════════════════════════════
    //  LIST ALL WINDOWS
    // ═══════════════════════════════════════════════
    ipcMain.handle('desktop-list-windows', async () => {
        try {
            // macOS: AppleScript via platform-utils (needs Accessibility permission)
            if (isMac) {
                const windowList = await macListWindows();
                const summary = windowList.map((w, i) => `${i + 1}. [${w.processName}] ${w.title}`).join('\n');
                return {
                    success: true,
                    result: `Found ${windowList.length} open windows:\n${summary}`,
                    data: windowList
                };
            }

            const psCommand = `Get-Process | Where-Object { $_.MainWindowTitle -ne '' } | Select-Object ProcessName, Id, MainWindowTitle | ConvertTo-Json -Compress`;

            const output = await execPsPromise(psCommand, 10000);

            let windows = [];
            const trimmed = String(output || '').trim();
            if (trimmed) {
                try {
                    const parsed = JSON.parse(trimmed);
                    // PowerShell returns single object (not array) if only 1 window
                    windows = Array.isArray(parsed) ? parsed : [parsed];
                } catch (e) {
                    return { success: false, error: 'Failed to parse window list' };
                }
            }

            const windowList = windows.map(w => ({
                title: w.MainWindowTitle,
                processName: w.ProcessName,
                pid: w.Id
            }));

            const summary = windowList.map((w, i) => `${i + 1}. [${w.processName}] ${w.title}`).join('\n');

            return {
                success: true,
                result: `Found ${windowList.length} open windows:\n${summary}`,
                data: windowList
            };
        } catch (err) {
            console.error('[DesktopManager] List windows failed:', err.message);
            return { success: false, error: `Failed to list windows: ${err.message}` };
        }
    });

    // ═══════════════════════════════════════════════
    //  OPEN APPLICATION
    // ═══════════════════════════════════════════════
    ipcMain.handle('desktop-open-application', async (event, { appName }) => {
        try {
            // macOS: `open -a` via platform-utils (own app-name mapping)
            if (isMac) {
                await macOpenApplication(appName);
                await sleep(1000);
                return {
                    success: true,
                    result: `Application "${appName}" launched successfully`
                };
            }

            const name = String(appName || '').toLowerCase().trim();
            if (!name || /[\r\n&|><;`$]/.test(name)) {
                return { success: false, error: 'Invalid application name.' };
            }

            // Common app mapping: friendly name → executable or URI target
            const appMap = {
                'notepad': 'notepad.exe',
                'calculator': 'calc.exe',
                'calc': 'calc.exe',
                'paint': 'mspaint.exe',
                'mspaint': 'mspaint.exe',
                'chrome': 'chrome.exe',
                'google chrome': 'chrome.exe',
                'firefox': 'firefox.exe',
                'edge': 'msedge.exe',
                'microsoft edge': 'msedge.exe',
                'explorer': 'explorer.exe',
                'file explorer': 'explorer.exe',
                'cmd': 'cmd.exe',
                'command prompt': 'cmd.exe',
                'powershell': 'powershell.exe',
                'terminal': 'wt.exe',
                'windows terminal': 'wt.exe',
                'settings': 'ms-settings:',
                'task manager': 'taskmgr.exe',
                'control panel': 'control.exe',
                'word': 'winword.exe',
                'microsoft word': 'winword.exe',
                'excel': 'excel.exe',
                'microsoft excel': 'excel.exe',
                'powerpoint': 'powerpnt.exe',
                'microsoft powerpoint': 'powerpnt.exe',
                'outlook': 'outlook.exe',
                'onenote': 'onenote.exe',
                'teams': 'msteams:',
                'microsoft teams': 'msteams:',
                'vs code': 'code',
                'vscode': 'code',
                'visual studio code': 'code',
                'spotify': 'spotify:',
                'discord': 'discord:',
                'slack': 'slack:',
                'zoom': 'zoommtg:',
                'whatsapp': 'whatsapp:',
                'telegram': 'tg:',
                'snipping tool': 'snippingtool.exe',
                'snip & sketch': 'ms-screenclip:',
                'obs': 'obs64.exe',
                'obs studio': 'obs64.exe',
                'steam': 'steam:',
                'vlc': 'vlc.exe',
                'gimp': 'gimp.exe',
                'blender': 'blender.exe',
                'brave': 'brave.exe',
                'brave browser': 'brave.exe',
                'cursor': 'cursor',
                'audacity': 'audacity.exe',
                'notion': 'notion:',
                'figma': 'figma:',
                'postman': 'postman.exe',
            };

            const mapped = Object.prototype.hasOwnProperty.call(appMap, name) ? appMap[name] : null;
            const rawTrimmed = String(appName || '').trim();
            if (!mapped && !/^[a-z0-9][a-z0-9._-]{0,48}(?:\.exe)?$/i.test(rawTrimmed)) {
                return {
                    success: false,
                    error: `Blocked launch of unrecognized path or application "${rawTrimmed}". Use a standard application name.`,
                };
            }
            const target = mapped || rawTrimmed;
            const psEscaped = target.replace(/'/g, "''");
            await execPsPromise(`Start-Process -FilePath '${psEscaped}'`, 10000);

            // Give the app a moment to open
            await sleep(1000);

            return {
                success: true,
                result: `Application "${appName}" launched successfully`
            };
        } catch (err) {
            console.warn('[DesktopManager] Open application failed:', err.message);
            return {
                success: false,
                error: `Could not launch "${appName}": ${err.message}`
            };
        }
    });

    console.log('[DesktopManager] ✅ All 8 desktop control handlers registered successfully');
}

module.exports = { registerDesktopHandlers };
