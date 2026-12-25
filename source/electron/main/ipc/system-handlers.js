const { app, BrowserWindow, clipboard, dialog, ipcMain, nativeImage, Notification, shell } = require('electron');
const { exec, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const {
  validateShellCommand,
  isSensitiveOrSystemPath,
  isDangerousExecutablePath,
  resolveAndVerifyPublicUrl,
  escapeRegex,
  deleteToRecycleBin,
} = require('../../services/command-safety');
const { windowControl, uiAutomate } = require('../../services/windows-automation');
// mime-types, systeminformation aur axios pehli zaroorat par load hote hain —
// ye file boot par register hoti hai, aur teeno mil kar window se pehle
// ~0.3–1 s le rahe the (dekho electron/main.js ka upar wala note).
const mime = { lookup: (file) => require('mime-types').lookup(file) };
const si = {
  cpu: () => require('systeminformation').cpu(),
  mem: () => require('systeminformation').mem(),
  graphics: () => require('systeminformation').graphics(),
  osInfo: () => require('systeminformation').osInfo(),
  networkInterfaces: () => require('systeminformation').networkInterfaces(),
  battery: () => require('systeminformation').battery(),
  processes: () => require('systeminformation').processes(),
};
const axios = Object.assign((...args) => require('axios')(...args), {
  get: (...args) => require('axios').get(...args),
});

// Heavy, rarely-used libraries load on first use, not at boot: together they
// cost several seconds of main-process time before the window could appear
// (@google/genai ~2 s, mammoth ~2 s, pdf-parse ~1 s on a warm disk).
let _GoogleGenAI = null;
const loadGoogleGenAI = () => (_GoogleGenAI || (_GoogleGenAI = require('@google/genai').GoogleGenAI));
const loadPdfParse = () => require('pdf-parse').PDFParse;
const loadMammoth = () => require('mammoth');

const { createPaths } = require('../shared/paths');
// Provider keys DPAPI se encrypted hain — seedha JSON.parse ab kaam nahi karta.
const keyStore = require('../../services/key-store');
const { createWindowsShellRun, toExecResult } = require('../../services/shell-runner');
const {
  getSelectedGeminiModel,
  buildGeminiModelOrder,
  generateContentWithFallback,
} = require('../../services/gemini-models');

function registerSystemHandlers({ getFaceLockManager, getVoiceBetaManager, getReminderService, onCommandDone } = {}) {
  const paths = createPaths(app);
  const activeExecCommands = new Map();
  const appDataGuardDirs = [app.getPath('userData'), path.join(app.getPath('appData'), 'Jasmine AI')];
  const isLocked = () => Boolean(getFaceLockManager?.()?.isLocked?.());
  const lockError = () => ({ success: false, error: 'Jasmine is locked right now.', locked: true });
  const killProcessTree = async (child) => {
    if (!child || !child.pid) return false;

    if (process.platform === 'win32') {
      await new Promise((resolve) => {
        const killer = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
        killer.once('close', resolve);
        killer.once('error', () => resolve());
      });
      return true;
    }

    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch (_error) {
      try {
        child.kill('SIGKILL');
      } catch (_innerError) {
        return false;
      }
    }

    return true;
  };

  ipcMain.handle('get-openrouter-models', async () => {
    try {
      const stored = keyStore.readKey(paths.getOpenRouterKeyPath(), ['openrouterKey', 'OPENROUTER_API_KEY', 'apiKey', 'openrouter']);
      const apiKey = stored.saved ? stored.value : process.env.OPENROUTER_API_KEY;

      if (!apiKey) return { error: 'OpenRouter Key missing' };

      const response = await axios.get('https://openrouter.ai/api/v1/models', {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'HTTP-Referer': 'https://jasmine.local',
          'X-Title': 'Jasmine AI',
        },
      });

      return response.data;
    } catch (error) {
      console.error('[Electron] Error fetching models:', error.message);
      return { error: error.message };
    }
  });

  ipcMain.handle('system-fs-op', async (_event, { operation, path: targetPath, content, dest, permanent }) => {
    try {
      if (isLocked()) return lockError();
      let resolvedPath = targetPath;

      if (targetPath && (targetPath.includes('${resolvedNotesPath}') || targetPath.includes('$resolvedNotesPath'))) {
        console.warn(`[FS-OP] WARNING: AI used literal template variable "${targetPath}". Fixing...`);
        resolvedPath = targetPath.replace(/\$\{?resolvedNotesPath\}?[\\/]?/g, '');
        if (!resolvedPath || resolvedPath === targetPath) {
          resolvedPath = app.getPath('documents') + path.sep + 'Jasmine Data';
        } else {
          resolvedPath = path.join(app.getPath('documents'), 'Jasmine Data', resolvedPath);
        }
        console.log(`[FS-OP] Fixed literal variable: ${targetPath} -> ${resolvedPath}`);
      } else if (targetPath && !path.isAbsolute(targetPath)) {
        if (targetPath.startsWith('Documents\\') || targetPath.startsWith('Documents/')) {
          resolvedPath = path.join(app.getPath('documents'), targetPath.substring('Documents\\'.length));
        } else if (targetPath.startsWith('Jasmine Data\\') || targetPath.startsWith('Jasmine Data/')) {
          resolvedPath = path.join(app.getPath('documents'), targetPath);
        } else {
          resolvedPath = path.join(app.getPath('documents'), 'Jasmine Data', targetPath);
        }
        console.log(`[FS-OP] Resolved relative path: ${targetPath} -> ${resolvedPath}`);
      }

      let resolvedDest = dest;
      if (dest) {
        if (dest.includes('${resolvedNotesPath}') || dest.includes('$resolvedNotesPath')) {
          console.warn(`[FS-OP] WARNING: AI used literal template variable in dest "${dest}". Fixing...`);
          resolvedDest = dest.replace(/\$\{?resolvedNotesPath\}?[\\/]?/g, '');
          if (!resolvedDest || resolvedDest === dest) {
            resolvedDest = app.getPath('documents') + path.sep + 'Jasmine Data';
          } else {
            resolvedDest = path.join(app.getPath('documents'), 'Jasmine Data', resolvedDest);
          }
          console.log(`[FS-OP] Fixed literal variable in dest: ${dest} -> ${resolvedDest}`);
        } else if (!path.isAbsolute(dest)) {
          if (dest.startsWith('Documents\\') || dest.startsWith('Documents/')) {
            resolvedDest = path.join(app.getPath('documents'), dest.substring('Documents\\'.length));
          } else if (dest.startsWith('Jasmine Data\\') || dest.startsWith('Jasmine Data/')) {
            resolvedDest = path.join(app.getPath('documents'), dest);
          } else {
            resolvedDest = path.join(app.getPath('documents'), 'Jasmine Data', dest);
          }
        }
      }

      const isDestructiveOp = ['delete', 'rename', 'write-file', 'create-dir'].includes(operation);
      const pathErr = resolvedPath ? isSensitiveOrSystemPath(resolvedPath, appDataGuardDirs, { destructive: isDestructiveOp }) : null;
      if (pathErr) throw new Error(pathErr);
      const destErr = resolvedDest ? isSensitiveOrSystemPath(resolvedDest, appDataGuardDirs, { destructive: true }) : null;
      if (destErr) throw new Error(destErr);

      switch (operation) {
        case 'read-dir':
          return fs.readdirSync(resolvedPath);
        case 'create-dir':
          if (!fs.existsSync(resolvedPath)) fs.mkdirSync(resolvedPath, { recursive: true });
          return true;
        case 'write-file': {
          const dir = path.dirname(resolvedPath);
          if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
          fs.writeFileSync(resolvedPath, content || '');
          return true;
        }
        case 'read-file':
          return fs.readFileSync(resolvedPath, 'utf8');
        case 'delete':
          if (permanent === true) {
            fs.rmSync(resolvedPath, { recursive: true, force: true });
          } else {
            await deleteToRecycleBin(resolvedPath);
          }
          return true;
        case 'exists':
          return fs.existsSync(resolvedPath);
        case 'rename':
          fs.renameSync(resolvedPath, resolvedDest);
          return true;
        case 'copy-file':
          fs.copyFileSync(resolvedPath, resolvedDest);
          return true;
        default:
          return null;
      }
    } catch (error) {
      throw error;
    }
  });

  ipcMain.handle('system-open', async (_event, { target }) => {
    if (isLocked()) return lockError();
    const raw = String(target || '').trim();
    if (!raw || /^[/\\]{2}/.test(raw) || /^file:|^ms-msdt:|^javascript:|^vbscript:/i.test(raw)) {
      return { success: false, error: 'Blocked unsafe open target.' };
    }
    if (/^https?:/i.test(raw)) {
      const check = await resolveAndVerifyPublicUrl(raw);
      if (!check.ok) return { success: false, error: check.error };
      await shell.openExternal(check.url);
      return true;
    }
    const pathErr = isSensitiveOrSystemPath(raw, appDataGuardDirs);
    if (pathErr) return { success: false, error: pathErr };
    if (isDangerousExecutablePath(raw)) {
      return { success: false, error: 'Direct execution of script, executable, or shortcut files via system-open is blocked.' };
    }
    if (!fs.existsSync(raw)) {
      return { success: false, error: 'Target path does not exist.' };
    }
    const openErr = await shell.openPath(raw);
    return openErr ? { success: false, error: openErr } : true;
  });

  ipcMain.handle('system-exec-command', async (_event, { commandId, command, workingDir, timeout }) => {
    if (isLocked()) return lockError();
    const guard = validateShellCommand(command);
    if (!guard.ok) {
      return { success: false, error: guard.error, blocked: true };
    }
    const effectiveTimeout = Math.max(5000, Math.min(timeout || 30000, 300000));
    const resolvedCommandId = commandId || `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const startedAt = Date.now();

    // Windows: asli PowerShell (cmd syntax ka khud fallback) — tafseel
    // services/shell-runner.js mein. Mac ka raasta neeche bilkul pehle jaisa.
    if (process.platform === 'win32') {
      const { promise, control } = createWindowsShellRun({
        command,
        cwd: workingDir || os.homedir(),
        timeoutMs: effectiveTimeout,
      });
      activeExecCommands.set(resolvedCommandId, control);
      try {
        const result = toExecResult(await promise);
        if (!result.success) {
          console.warn(`[os_exec] ${result.shell}${result.fellBack ? ' (fallback)' : ''} exit=${result.exitCode}: ${result.error}`);
        }
        try {
          onCommandDone?.({ command, result, durationMs: Date.now() - startedAt });
        } catch {}
        return { ...result, commandId: resolvedCommandId };
      } finally {
        activeExecCommands.delete(resolvedCommandId);
      }
    }

    return runPosixCommand({ resolvedCommandId, command, workingDir, effectiveTimeout });
  });

  const runPosixCommand = ({ resolvedCommandId, command, workingDir, effectiveTimeout }) => new Promise((resolve) => {
    const options = {
      maxBuffer: 10 * 1024 * 1024,
      timeout: effectiveTimeout,
      cwd: workingDir || os.homedir(),
      env: { ...process.env, PATH: process.env.PATH },
    };
    let settled = false;

    const child = exec(command, options, (error, stdout, stderr) => {
      if (settled) return;
      settled = true;
      activeExecCommands.delete(resolvedCommandId);
      resolve({
        success: !error && !child.__jasmineCancelled,
        commandId: resolvedCommandId,
        stdout: stdout ? stdout.toString().substring(0, 100000) : '',
        stderr: stderr ? stderr.toString().substring(0, 50000) : '',
        error: child.__jasmineCancelled ? 'Command cancelled by user.' : error?.message,
        cancelled: Boolean(child.__jasmineCancelled),
        exitCode: error?.code || 0,
      });
    });
    child.__jasmineCancelled = false;
    activeExecCommands.set(resolvedCommandId, {
      cancel: async () => {
        child.__jasmineCancelled = true;
        await killProcessTree(child);
      },
    });
  });

  ipcMain.handle('system-cancel-command', async (_event, { commandId }) => {
    const control = activeExecCommands.get(commandId);
    if (!control) {
      return { success: false, commandId, alreadyFinished: true };
    }

    await control.cancel();
    return { success: true, commandId };
  });

  ipcMain.handle('web-search', async (_event, { query }) => {
    try {
      const stored = keyStore.readKey(paths.getSecretKeyPath(), ['geminiKey', 'GEMINI_API_KEY', 'apiKey', 'gemini']);
      const apiKey = stored.saved ? stored.value : process.env.GEMINI_API_KEY;

      if (!apiKey) {
        return { error: 'Gemini API Key not configured. Please add it in Settings.' };
      }

      const GoogleGenAI = loadGoogleGenAI();
      const ai = new GoogleGenAI({ apiKey });
      const activeModel = getSelectedGeminiModel({
        userDataDir: app.getPath('userData'),
        voiceBetaManager: getVoiceBetaManager?.(),
      });
      const result = await generateContentWithFallback(ai, {
        models: buildGeminiModelOrder(activeModel),
        contents: [{
          role: 'user',
          parts: [{ text: `Search the internet and provide comprehensive, detailed results for: "${query}". Include specific facts, data, URLs/sources where possible. Format the response clearly.` }],
        }],
        config: {
          tools: [{ googleSearch: {} }],
        },
      });

      let text = '';
      try {
        if (typeof result.text === 'string') {
          text = result.text;
        } else if (result.candidates?.[0]?.content?.parts?.[0]?.text) {
          text = result.candidates[0].content.parts[0].text;
        } else if (result.response && typeof result.response.text === 'function') {
          text = result.response.text();
        } else {
          console.warn('[Web Search] Unexpected response structure:', JSON.stringify(result).slice(0, 500));
          text = JSON.stringify(result);
        }
      } catch (textErr) {
        console.error('[Web Search] Text extraction error:', textErr.message);
        text = 'Search completed but could not parse result.';
      }

      const sources = [];
      try {
        const metadata = result.candidates?.[0]?.groundingMetadata;
        if (metadata?.groundingChunks) {
          for (const chunk of metadata.groundingChunks) {
            if (chunk.web) {
              sources.push({ title: chunk.web.title || '', url: chunk.web.uri || '' });
            }
          }
        }
      } catch (_error) {
        return { success: true, content: text, sources: sources.slice(0, 10) };
      }

      return { success: true, content: text, sources: sources.slice(0, 10) };
    } catch (error) {
      console.error('[Web Search] Error:', error.message);
      return { error: `Web search failed: ${error.message}` };
    }
  });

  ipcMain.handle('search-files-content', async (_event, { query, searchPath, fileTypes }) => {
    try {
      if (isLocked()) return lockError();
      if (!query || typeof query !== 'string' || !query.trim()) {
        return { success: false, error: 'Search query is required' };
      }
      const MAX_RESULTS = 50;
      const MAX_DEPTH = 5;
      const MAX_FILE_SIZE = 5 * 1024 * 1024;
      const results = [];
      const basePath = path.resolve(searchPath || path.join(app.getPath('documents'), 'Jasmine Data'));

      if (!fs.existsSync(basePath)) {
        return { success: false, error: `Path does not exist: ${basePath}` };
      }
      const basePathErr = isSensitiveOrSystemPath(basePath, appDataGuardDirs);
      if (basePathErr) {
        return { success: false, error: basePathErr };
      }

      const defaultExts = ['.txt', '.md', '.json', '.js', '.ts', '.tsx', '.jsx', '.css', '.html', '.py', '.java', '.cpp', '.c', '.h', '.xml', '.yaml', '.yml', '.csv', '.log', '.sh', '.bat', '.ps1'];
      const searchExts = fileTypes
        ? fileTypes.split(',').map((ext) => ext.trim().startsWith('.') ? ext.trim() : `.${ext.trim()}`)
        : defaultExts;

      const searchRegex = new RegExp(escapeRegex(query), 'gi');

      function searchDir(dirPath, depth) {
        if (depth > MAX_DEPTH || results.length >= MAX_RESULTS) return;
        if (isSensitiveOrSystemPath(dirPath, appDataGuardDirs)) return;

        let entries;
        try {
          entries = fs.readdirSync(dirPath, { withFileTypes: true });
        } catch (_error) {
          return;
        }

        for (const entry of entries) {
          if (results.length >= MAX_RESULTS) break;
          if (entry.isSymbolicLink && entry.isSymbolicLink()) continue;
          const fullPath = path.join(dirPath, entry.name);
          if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name === '__pycache__') continue;
          if (isSensitiveOrSystemPath(fullPath, appDataGuardDirs)) continue;

          if (entry.isDirectory()) {
            searchDir(fullPath, depth + 1);
          } else if (entry.isFile()) {
            const ext = path.extname(entry.name).toLowerCase();
            if (!searchExts.includes(ext)) continue;

            try {
              const stats = fs.statSync(fullPath);
              if (stats.size > MAX_FILE_SIZE) continue;

              const content = fs.readFileSync(fullPath, 'utf8');
              const lines = content.split('\n');
              const matches = [];

              for (let i = 0; i < lines.length; i += 1) {
                if (searchRegex.test(lines[i])) {
                  matches.push({ line: i + 1, content: lines[i].trim().substring(0, 200) });
                  if (matches.length >= 5) break;
                }
                searchRegex.lastIndex = 0;
              }

              if (matches.length > 0) {
                results.push({ file: fullPath, fileName: entry.name, matchCount: matches.length, matches });
              }
            } catch (_error) {
              continue;
            }
          }
        }
      }

      searchDir(basePath, 0);
      return { success: true, query, searchPath: basePath, totalMatches: results.length, results };
    } catch (error) {
      return { error: `File search failed: ${error.message}` };
    }
  });

  ipcMain.handle('save-image', async (_event, { base64Data }) => {
    try {
      const filePath = path.join(app.getPath('downloads'), `jasmine_ai_${Date.now()}.png`);
      const buffer = Buffer.from(base64Data.replace(/^data:image\/\w+;base64,/, ''), 'base64');
      fs.writeFileSync(filePath, buffer);
      return filePath;
    } catch (error) {
      throw error;
    }
  });

  // Visual Hub: jo hissa screen par hai us ki PNG, Downloads mein.
  //
  // Renderer sirf dabbe ki jagah (CSS px) bhejta hai; tasveer main process
  // khud leta hai. Is se renderer ko DOM → image wali koi library nahi
  // chahiye, aur canvas (globe) bhi waise hi aata hai jaisa dikhta hai.
  ipcMain.handle('visual-hub-capture', async (event, rect) => {
    try {
      const contents = event.sender;
      // capturePage DIP mein naapta hai; app ka zoom (0.65–1.25) CSS px ko badal deta hai.
      const zoom = contents.getZoomFactor() || 1;
      const area = {
        x: Math.max(0, Math.round(Number(rect?.x) * zoom)),
        y: Math.max(0, Math.round(Number(rect?.y) * zoom)),
        width: Math.round(Number(rect?.width) * zoom),
        height: Math.round(Number(rect?.height) * zoom),
      };
      if (!(area.width > 0 && area.height > 0)) return { success: false, error: 'invalid_area' };
      const image = await contents.capturePage(area);
      if (image.isEmpty()) return { success: false, error: 'empty_capture' };
      const filePath = path.join(app.getPath('downloads'), `jasmine_visual_${Date.now()}.png`);
      fs.writeFileSync(filePath, image.toPNG());
      return { success: true, path: filePath };
    } catch (error) {
      return { success: false, error: error.message };
    }
  });

  // Visual Hub: designer ke page ki POORI tasveer (upar se neeche tak), Downloads mein.
  //
  // Upar wala handler sirf wohi leta hai jo screen par nazar aa raha ho; lamba
  // page us mein adhoora aata tha. Ye page ko ek chhupi hui window mein dobara
  // laga kar poora utaarta hai (services/visual-page-capture.js — hifazat ke
  // taale bhi wahin).
  ipcMain.handle('visual-hub-capture-page', async (_event, payload) => {
    try {
      const { captureVisualPage } = require('../../services/visual-page-capture');
      const shot = await captureVisualPage({ html: payload?.html, width: payload?.width, height: payload?.height });
      const slug = String(payload?.title || '').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').slice(0, 48).toLowerCase();
      const filePath = path.join(app.getPath('downloads'), `jasmine_visual_${slug ? `${slug}_` : ''}${Date.now()}.png`);
      await fs.promises.writeFile(filePath, shot.png);
      return { success: true, path: filePath, width: shot.width, height: shot.height };
    } catch (error) {
      console.error('[VisualHub] full-page capture failed:', error.message);
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('read-file-content', async (_event, { path: filePath }) => {
    try {
      if (isLocked()) return lockError();
      const pathErr = isSensitiveOrSystemPath(filePath, appDataGuardDirs, { allowUserAttachments: true });
      if (pathErr) return { error: pathErr };
      console.log(`[File-Reader] Reading file: ${filePath}`);
      if (!fs.existsSync(filePath)) {
        console.error(`[File-Reader] File not found: ${filePath}`);
        return { error: 'File not found' };
      }
      const stat = fs.statSync(filePath);
      if (!stat.isFile()) return { error: 'Target path is not a regular file' };
      const MAX_READ_FILE_BYTES = 25 * 1024 * 1024;
      if (stat.size > MAX_READ_FILE_BYTES) {
        return { error: `File is too large (${Math.round(stat.size / (1024 * 1024))} MB). Maximum supported size is 25 MB.` };
      }
      const mimeType = String(mime.lookup(filePath) || '');
      const ext = path.extname(filePath).toLowerCase();
      const buffer = fs.readFileSync(filePath);
      console.log(`[File-Reader] Detected Mime: ${mimeType}, Ext: ${ext}, Size: ${buffer.length} bytes`);

      if (mimeType === 'application/pdf' || ext === '.pdf') {
        console.log('[File-Reader] Parsing PDF...');
        // pdf-parse v2 is a class: `new PDFParse({ data }).getText()`. Calling
        // it as a function (the v1 API) threw "Class constructors cannot be
        // invoked without 'new'", so PDF reading always failed.
        const PDFParse = loadPdfParse();
        const parser = new PDFParse({ data: buffer });
        let data;
        try {
          data = await parser.getText();
        } finally {
          try { await parser.destroy(); } catch { /* already released */ }
        }
        console.log(`[File-Reader] PDF Parsed. Content length: ${data.text?.length || 0}`);
        return { content: data.text };
      }
      if (
        mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        || ext === '.docx'
      ) {
        console.log('[File-Reader] Parsing Docx...');
        const result = await loadMammoth().extractRawText({ buffer });
        console.log(`[File-Reader] Docx Parsed. Content length: ${result.value?.length || 0}`);
        return { content: result.value };
      }
      if (ext === '.xlsx') {
        // Excel → CSV jaisa matn (Visual Hub "is sheet ka chart banao" ke liye).
        // exceljs bhaari hai, is liye sirf zaroorat par load hoti hai. Pehli
        // teen sheets, har ek ki pehli 400 qatarein — model ke liye kaafi.
        console.log('[File-Reader] Parsing Xlsx...');
        const ExcelJS = require('exceljs');
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(buffer);
        const cellText = (cell) => {
          const v = cell.value;
          if (v === null || v === undefined) return '';
          if (v instanceof Date) return v.toISOString().slice(0, 10);
          // Formula: natija; rich text / hyperlink: sirf matn.
          const text = typeof v === 'object' ? (v.result ?? v.text ?? (Array.isArray(v.richText) ? v.richText.map((r) => r.text).join('') : cell.text)) : v;
          const flat = String(text ?? '').replace(/\s+/g, ' ').trim();
          return /[",]/.test(flat) ? `"${flat.replace(/"/g, '""')}"` : flat;
        };
        const sheets = [];
        for (const sheet of workbook.worksheets.slice(0, 3)) {
          const lines = [];
          sheet.eachRow({ includeEmpty: false }, (row) => {
            if (lines.length >= 400) return;
            const cells = [];
            row.eachCell({ includeEmpty: true }, (cell) => cells.push(cellText(cell)));
            lines.push(cells.join(','));
          });
          if (lines.length) sheets.push(`# Sheet: ${sheet.name} (${sheet.rowCount} rows)\n${lines.join('\n')}`);
        }
        return { content: sheets.join('\n\n') };
      }
      if (
        mimeType.startsWith('text/')
        || mimeType === 'application/json'
        || mimeType === 'application/javascript'
        || ['.txt', '.md', '.json', '.js', '.ts', '.tsx', '.css', '.log', '.yaml', '.yml', '.csv', '.xml'].includes(ext)
      ) {
        console.log('[File-Reader] Reading as Text...');
        return { content: buffer.toString('utf8') };
      }

      console.warn(`[File-Reader] Unsupported file type: ${mimeType}`);
      return { content: `[Binary/Image File: ${path.basename(filePath)}]. The content of this file is visual or binary.` };
    } catch (error) {
      console.error('[File-Reader] CRITICAL ERROR:', error);
      return { error: error.message };
    }
  });

  // `anyType`: Jasmine Voice (Claude Agent SDK) har file khud kholta hai — tasveer
  // aur PDF Read se, baqi PowerShell se — is liye wahan koi qaid nahi. Classic
  // (Gemini Live) sirf neeche wali qisam samajhta hai.
  ipcMain.handle('pick-and-read-files', async (_event, opts) => {
    if (isLocked()) return [];
    const multimodal = {
      name: 'Supported Files (Docs, Images, Audio, Code)',
      extensions: ['jpg', 'png', 'jpeg', 'webp', 'gif', 'bmp', 'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'md', 'csv', 'json', 'xml', 'html', 'css', 'js', 'ts', 'py', 'mp3', 'wav', 'mpeg', 'ogg', 'm4a'],
    };
    const imagesOnly = { name: 'Images & Screenshots', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'] };
    const allFiles = { name: 'All Files', extensions: ['*'] };
    const filters = opts?.imagesOnly
      ? [imagesOnly, allFiles]
      : (opts && opts.anyType ? [multimodal, allFiles] : [multimodal, allFiles]);
    const { canceled, filePaths } = await dialog.showOpenDialog({
      properties: ['openFile', 'multiSelections'],
      filters,
    });

    if (canceled) return [];

    const results = [];
    for (const filePath of filePaths) {
      if (isSensitiveOrSystemPath(filePath, appDataGuardDirs)) continue;
      let stats;
      try { stats = fs.statSync(filePath); } catch { continue; }
      if (!stats.isFile() || stats.size > 50 * 1024 * 1024) continue;

      const mimeType = mime.lookup(filePath) || 'application/octet-stream';
      const isImage = /^image\//i.test(mimeType);
      // Avoid serializing multi-MB non-image files into base64 over IPC/chats.json when beta agent can read by path.
      const inlineBase64 = (!opts?.anyType || isImage || stats.size <= 4 * 1024 * 1024);
      const data = inlineBase64 ? fs.readFileSync(filePath).toString('base64') : '';
      results.push({
        name: path.basename(filePath),
        data,
        mimeType,
        size: stats.size,
        path: filePath,
      });
    }
    return results;
  });

  ipcMain.handle('clipboard-read', async () => {
    try {
      if (isLocked()) return lockError();
      if (clipboard.has('ExcludeClipboardContentFromMonitorProcessing')) {
        return { error: 'Clipboard contains protected/sensitive content and cannot be read.' };
      }
      return {
        text: clipboard.readText(),
        html: clipboard.readHTML(),
        image: clipboard.readImage().isEmpty() ? null : clipboard.readImage().toDataURL(),
      };
    } catch (error) {
      return { error: error.message };
    }
  });

  ipcMain.handle('clipboard-write', async (_event, { text, html, image }) => {
    try {
      if (text) clipboard.writeText(text);
      if (html) clipboard.writeHTML(html);
      if (image) {
        const img = nativeImage.createFromDataURL(image);
        clipboard.writeImage(img);
      }
      return { success: true };
    } catch (error) {
      return { error: error.message };
    }
  });

  // Legacy uncompressed screenshot (Deprecated/Removed)
  // Use 'desktop-screenshot' from desktop-manager instead for AI-optimized capture.

  // 'get-screen-sources' jaan bujh kar hata diya gaya hai. Screen share
  // feature band hai, aur ye handler renderer ko poori screen/window ki
  // list dene ka wahid raasta tha. Computer-use agent ka screenshot
  // desktop-manager.js se aata hai — us par koi asar nahi.

  ipcMain.handle('send-notification', async (_event, { title, body, icon }) => {
    try {
      const notification = new Notification({
        title: title || 'Jasmine AI',
        body: body || '',
        icon: icon || undefined,
      });
      notification.show();
      return { success: true };
    } catch (error) {
      return { error: error.message };
    }
  });

  ipcMain.handle('http-fetch', async (_event, { url, method, headers, body }) => {
    try {
      if (isLocked()) return lockError();
      const check = await resolveAndVerifyPublicUrl(url);
      if (!check.ok) {
        return { error: check.error };
      }

      const pinnedAddress = check.address || (Array.isArray(check.addresses) ? check.addresses[0] : null);
      let httpAgent;
      let httpsAgent;
      if (pinnedAddress) {
        const family = pinnedAddress.includes(':') ? 6 : 4;
        const lookup = (_hostname, opts, cb) => {
          if (typeof opts === 'function') return opts(null, pinnedAddress, family);
          if (opts && opts.all) return cb(null, [{ address: pinnedAddress, family }]);
          return cb(null, pinnedAddress, family);
        };
        const servername = check.hostname && !require('net').isIP(check.hostname) ? check.hostname : undefined;
        httpAgent = new (require('http').Agent)({ lookup });
        httpsAgent = new (require('https').Agent)({ lookup, ...(servername ? { servername } : {}) });
      }

      const response = await axios({
        url: check.url,
        method: method || 'GET',
        headers: headers || {},
        data: body || undefined,
        timeout: 30000,
        maxRedirects: 0,
        maxContentLength: 10 * 1024 * 1024,
        maxBodyLength: 10 * 1024 * 1024,
        ...(httpAgent ? { httpAgent, httpsAgent } : {}),
      });
      return {
        success: true,
        status: response.status,
        data: response.data,
        headers: response.headers,
      };
    } catch (error) {
      return {
        error: error.message,
        status: error.response?.status,
        data: error.response?.data,
      };
    }
  });

  ipcMain.handle('get-detailed-system-info', async () => {
    try {
      const [cpu, mem, graphics, osInfo, network, battery] = await Promise.all([
        si.cpu(),
        si.mem(),
        si.graphics(),
        si.osInfo(),
        si.networkInterfaces(),
        si.battery(),
      ]);
      return { cpu, mem, graphics, os: osInfo, network, battery };
    } catch (error) {
      return { error: error.message };
    }
  });

  ipcMain.handle('window-control', async (_event, { action }) => {
    try {
      const win = BrowserWindow.getFocusedWindow();
      if (!win) return { error: 'No focused window' };

      switch (action) {
        case 'minimize':
          win.minimize();
          break;
        case 'maximize':
          if (win.isMaximized()) win.unmaximize();
          else win.maximize();
          break;
        case 'close':
          win.close();
          break;
        case 'fullscreen':
          win.setFullScreen(!win.isFullScreen());
          break;
        default:
          break;
      }
      return { success: true };
    } catch (error) {
      return { error: error.message };
    }
  });

  ipcMain.handle('get-processes', async () => {
    try {
      const processes = await si.processes();
      return processes.list
        .sort((a, b) => b.cpu - a.cpu)
        .slice(0, 20)
        .map((proc) => ({ name: proc.name, pid: proc.pid, cpu: proc.cpu, mem: proc.mem }));
    } catch (error) {
      return { error: error.message };
    }
  });

  ipcMain.handle('kill-process', async (_event, { pid }) => {
    try {
      if (isLocked()) return lockError();
      const numPid = Number(pid);
      if (!Number.isInteger(numPid) || numPid <= 4 || numPid === process.pid) {
        return { error: 'Invalid target PID' };
      }
      const blockedNames = new Set([
        'system', 'idle', 'registry', 'smss', 'csrss', 'wininit', 'services', 'lsass',
        'svchost', 'winlogon', 'dwm', 'fontdrvhost', 'sihost', 'taskhostw', 'explorer',
        'cloudflared', 'python', 'pythonw', 'claude', 'jasmine ai', 'jasmine-ai',
      ]);
      try {
        const procs = await si.processes();
        const hit = (procs?.list || []).find((proc) => Number(proc.pid) === numPid);
        const baseName = String(hit?.name || '').trim().toLowerCase().replace(/\.exe$/, '');
        if (baseName && blockedNames.has(baseName)) {
          return { error: `Refusing to terminate protected process: ${hit.name}` };
        }
      } catch (procErr) {
        return { error: `Refusing to terminate PID ${numPid}: could not verify process safety (${procErr.message}).` };
      }
      process.kill(numPid);
      return { success: true };
    } catch (error) {
      return { error: error.message };
    }
  });

  ipcMain.handle('automation:window-control', async (_event, args = {}) => {
    if (isLocked()) return lockError();
    return await windowControl(args);
  });

  ipcMain.handle('automation:ui', async (_event, args = {}) => {
    if (isLocked()) return lockError();
    return await uiAutomate(args);
  });

  ipcMain.handle('reminder:add', async (_event, args = {}) => {
    const svc = getReminderService?.();
    return svc ? svc.add(args) : { ok: false, error: 'Reminder service unavailable' };
  });
  ipcMain.handle('reminder:list', async (_event, args = {}) => {
    const svc = getReminderService?.();
    return svc ? svc.list(args) : { ok: false, reminders: [] };
  });
  ipcMain.handle('reminder:cancel', async (_event, { id } = {}) => {
    const svc = getReminderService?.();
    return svc ? svc.cancel(id) : { ok: false, error: 'Reminder service unavailable' };
  });
  ipcMain.handle('reminder:complete', async (_event, { id } = {}) => {
    const svc = getReminderService?.();
    return svc ? svc.complete(id) : { ok: false, error: 'Reminder service unavailable' };
  });
}

module.exports = { registerSystemHandlers };
