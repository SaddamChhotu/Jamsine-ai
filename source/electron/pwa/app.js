(() => {
  'use strict';

  const STORAGE_KEY = 'jasmine_remote_cfg_v1';

  const els = {
    connDot: document.getElementById('conn-dot'),
    connLabel: document.getElementById('conn-label'),
    btnHeaderCall: document.getElementById('btn-header-call'),
    btnInstall: document.getElementById('btn-install'),
    btnReconnect: document.getElementById('btn-reconnect'),
    btnSettings: document.getElementById('btn-settings'),
    headerMenu: document.getElementById('header-menu'),
    connectView: document.getElementById('connect-view'),
    workspaceView: document.getElementById('workspace-view'),
    connectedSummary: document.getElementById('connected-summary'),
    pairPromptBox: document.getElementById('pair-prompt-box'),
    setupHostVal: document.getElementById('setup-host-val'),
    setupDeviceVal: document.getElementById('setup-device-val'),
    setupServerVal: document.getElementById('setup-server-val'),
    approvalBox: document.getElementById('approval-box'),
    pairingCodeDisplay: document.getElementById('pairing-code-display'),
    connectError: document.getElementById('connect-error'),
    btnPairConnect: document.getElementById('btn-pair-connect'),
    btnRegenCode: document.getElementById('btn-regen-code'),
    btnBackWorkspace: document.getElementById('btn-back-workspace'),
    manualDetails: document.getElementById('manual-setup-details'),
    manualForm: document.getElementById('manual-form'),
    inputPairLink: document.getElementById('input-pair-link'),
    inputServerUrl: document.getElementById('input-server-url'),
    inputToken: document.getElementById('input-token'),
    inputDeviceName: document.getElementById('input-device-name'),
    btnUnpair: document.getElementById('btn-unpair'),
    iosInstallTip: document.getElementById('ios-install-tip'),
    selectModel: document.getElementById('select-model'),
    selectVoice: document.getElementById('select-voice'),
    selectVoiceEngine: document.getElementById('select-voice-engine'),
    metaModelActive: document.getElementById('meta-model-active'),
    metaVoiceSync: document.getElementById('meta-voice-sync'),
    metaActivity: document.getElementById('meta-activity'),
    metaLock: document.getElementById('meta-lock'),
    btnSpeakToggle: document.getElementById('btn-speak-toggle'),
    btnStopAudio: document.getElementById('btn-stop-audio'),
    btnClearChat: document.getElementById('btn-clear-chat'),
    tabs: Array.from(document.querySelectorAll('[role="tab"]')),
    panels: Array.from(document.querySelectorAll('[role="tabpanel"]')),
    workspaceBar: document.getElementById('workspace-bar'),
    btnWorkspacePicker: document.getElementById('btn-workspace-picker'),
    workspaceDot: document.getElementById('workspace-dot'),
    workspaceLabel: document.getElementById('workspace-label'),
    btnMobileNewChat: document.getElementById('btn-mobile-new-chat'),
    workspaceDialog: document.getElementById('workspace-dialog'),
    btnWorkspaceRefresh: document.getElementById('btn-workspace-refresh'),
    btnWorkspaceClose: document.getElementById('btn-workspace-close'),
    btnWorkspaceNewGeneral: document.getElementById('btn-workspace-new-general'),
    workspaceProjectsList: document.getElementById('workspace-projects-list'),
    workspaceChatsList: document.getElementById('workspace-chats-list'),
    chatFeed: document.getElementById('chat-feed'),
    reminderNotices: document.getElementById('reminder-notices'),
    talkStatusBar: document.getElementById('talk-status-bar'),
    talkStatusText: document.getElementById('talk-status-text'),
    btnDismissTalkStatus: document.getElementById('btn-dismiss-talk-status'),
    chatForm: document.getElementById('chat-form'),
    pendingPhotoBar: document.getElementById('pending-photo-bar'),
    pendingPhotoPreview: document.getElementById('pending-photo-preview'),
    pendingPhotoLabel: document.getElementById('pending-photo-label'),
    btnClearPhoto: document.getElementById('btn-clear-photo'),
    inputGallery: document.getElementById('input-gallery'),
    inputCamera: document.getElementById('input-camera'),
    inputDocFile: document.getElementById('input-doc-file'),
    inputChatFile: document.getElementById('input-chat-file'),
    attachPopover: document.getElementById('attach-popover'),
    btnAttachGallery: document.getElementById('btn-attach-gallery'),
    btnAttachCamera: document.getElementById('btn-attach-camera'),
    btnAttachDoc: document.getElementById('btn-attach-doc'),
    btnAttachFile: document.getElementById('btn-attach-file'),
    btnMic: document.getElementById('btn-mic'),
    btnMicCancel: document.getElementById('btn-mic-cancel'),
    micLabel: document.getElementById('mic-label'),
    chatInput: document.getElementById('chat-input'),
    btnSend: document.getElementById('btn-send'),
    btnScreenStream: document.getElementById('btn-screen-stream'),
    btnScreenOnce: document.getElementById('btn-screen-once'),
    screenQuality: document.getElementById('screen-quality'),
    screenZoom: document.getElementById('screen-zoom'),
    screenClickMode: document.getElementById('screen-click-mode'),
    btnScreenFullscreen: document.getElementById('btn-screen-fullscreen'),
    btnScreenExitFs: document.getElementById('btn-screen-exit-fs'),
    screenFps: document.getElementById('screen-fps'),
    screenViewport: document.getElementById('screen-viewport'),
    screenStage: document.getElementById('screen-stage'),
    screenImg: document.getElementById('screen-img'),
    tapRipple: document.getElementById('tap-ripple'),
    screenPlaceholder: document.getElementById('screen-placeholder'),
    remoteTypeForm: document.getElementById('remote-type-form'),
    remoteTypeInput: document.getElementById('remote-type-input'),
    btnRefreshStats: document.getElementById('btn-refresh-stats'),
    statCpu: document.getElementById('stat-cpu'),
    statRam: document.getElementById('stat-ram'),
    statBat: document.getElementById('stat-bat'),
    statApp: document.getElementById('stat-app'),
    openUrlForm: document.getElementById('open-url-form'),
    inputOpenUrl: document.getElementById('input-open-url'),
    pcActionFeedback: document.getElementById('pc-action-feedback'),
    btnRefreshWindows: document.getElementById('btn-refresh-windows'),
    windowsList: document.getElementById('windows-list'),
    btnRefreshProcesses: document.getElementById('btn-refresh-processes'),
    processesCount: document.getElementById('processes-count'),
    processesList: document.getElementById('processes-list'),
    runCommandForm: document.getElementById('run-command-form'),
    inputRunCommand: document.getElementById('input-run-command'),
    commandOutput: document.getElementById('command-output'),
    btnClipRead: document.getElementById('btn-clip-read'),
    clipboardForm: document.getElementById('clipboard-form'),
    inputClipboard: document.getElementById('input-clipboard'),
    btnRefreshOrg: document.getElementById('btn-refresh-org'),
    orgError: document.getElementById('org-error'),
    noteError: document.getElementById('note-error'),
    taskError: document.getElementById('task-error'),
    reminderError: document.getElementById('reminder-error'),
    addNoteForm: document.getElementById('add-note-form'),
    inputNewNote: document.getElementById('input-new-note'),
    notesList: document.getElementById('notes-list'),
    addTaskForm: document.getElementById('add-task-form'),
    inputNewTask: document.getElementById('input-new-task'),
    tasksList: document.getElementById('tasks-list'),
    addReminderForm: document.getElementById('add-reminder-form'),
    inputRemTitle: document.getElementById('input-rem-title'),
    selectRemDelay: document.getElementById('select-rem-delay'),
    remindersList: document.getElementById('reminders-list'),
    btnRefreshFiles: document.getElementById('btn-refresh-files'),
    uploadForm: document.getElementById('upload-form'),
    inputFileUpload: document.getElementById('input-file-upload'),
    btnClearFilePick: document.getElementById('btn-clear-file-pick'),
    chkUploadQuiet: document.getElementById('chk-upload-quiet'),
    btnUploadFile: document.getElementById('btn-upload-file'),
    uploadProgressWrap: document.getElementById('upload-progress-wrap'),
    uploadProgress: document.getElementById('upload-progress'),
    uploadProgressLabel: document.getElementById('upload-progress-label'),
    filesStatusBar: document.getElementById('files-status-bar'),
    filesStatus: document.getElementById('files-status'),
    btnDismissFilesStatus: document.getElementById('btn-dismiss-files-status'),
    inputFilesSearch: document.getElementById('input-files-search'),
    btnAskPcFile: document.getElementById('btn-ask-pc-file'),
    filesList: document.getElementById('files-list'),
    callDialog: document.getElementById('call-dialog'),
    callHeading: document.getElementById('call-heading'),
    callHostLabel: document.getElementById('call-host-label'),
    callTimer: document.getElementById('call-timer'),
    btnCallLoop: document.getElementById('btn-call-loop'),
    btnCallPocket: document.getElementById('btn-call-pocket'),
    btnCallMinimize: document.getElementById('btn-call-minimize'),
    callOrb: document.getElementById('call-orb'),
    callOrbLetter: document.getElementById('call-orb-letter'),
    callWave: document.getElementById('call-wave'),
    callStateText: document.getElementById('call-state-text'),
    callHistoryList: document.getElementById('call-history-list'),
    callUserCaption: document.getElementById('call-user-caption'),
    callAiCaption: document.getElementById('call-ai-caption'),
    pocketShield: document.getElementById('pocket-shield'),
    pocketTimer: document.getElementById('pocket-timer'),
    pocketState: document.getElementById('pocket-state'),
    btnPocketUnlock: document.getElementById('btn-pocket-unlock'),
    btnCallMute: document.getElementById('btn-call-mute'),
    btnCallSendNow: document.getElementById('btn-call-send-now'),
    btnCallStopTts: document.getElementById('btn-call-stop-tts'),
    btnCallEnd: document.getElementById('btn-call-end'),
    confirmDialog: document.getElementById('confirm-dialog'),
    confirmTitle: document.getElementById('confirm-title'),
    confirmBody: document.getElementById('confirm-body'),
    confirmOk: document.getElementById('confirm-ok'),
  };

  function randomHex(byteLen) {
    const arr = new Uint8Array(byteLen);
    crypto.getRandomValues(arr);
    return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
  }

  function generatePairingCode() {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return String(100000 + (arr[0] % 900000));
  }

  function detectDeviceName() {
    const ua = navigator.userAgent || '';
    const osName = /iPhone|iPad|iPod/i.test(ua)
      ? 'iPhone'
      : (/Android/i.test(ua) ? 'Android' : (/Windows/i.test(ua) ? 'Windows' : 'Mobile'));
    const browserName = /Edg/i.test(ua)
      ? 'Edge'
      : (/CriOS|Chrome/i.test(ua) ? 'Chrome' : (/Safari/i.test(ua) ? 'Safari' : 'Browser'));
    return `${browserName} (${osName})`;
  }

  function loadConfig() {
    const defaults = {
      serverUrl: window.location.origin,
      token: '',
      hostName: '',
      deviceId: `pwa_${randomHex(10)}`,
      deviceName: detectDeviceName(),
      deviceSession: '',
      autoSpeak: true,
      preferredModel: '',
      voiceChoice: 'auto',
      voiceEngine: 'auto',
      uploadQuiet: false,
    };
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaults;
      const parsed = JSON.parse(raw);
      return {
        ...defaults,
        ...(parsed && typeof parsed === 'object' ? parsed : {}),
        token: typeof parsed?.token === 'string' ? parsed.token.trim().toLowerCase() : '',
        deviceId: parsed?.deviceId && /^[a-zA-Z0-9_-]{6,80}$/.test(parsed.deviceId) ? parsed.deviceId : defaults.deviceId,
        deviceName: parsed?.deviceName || defaults.deviceName,
        autoSpeak: parsed?.autoSpeak !== false,
        preferredModel: typeof parsed?.preferredModel === 'string' ? parsed.preferredModel : '',
        voiceChoice: ['auto', 'aoede', 'charon'].includes(parsed?.voiceChoice) ? parsed.voiceChoice : 'auto',
        voiceEngine: ['auto', 'live', 'tts'].includes(parsed?.voiceEngine) ? parsed.voiceEngine : 'auto',
        uploadQuiet: Boolean(parsed?.uploadQuiet),
      };
    } catch {
      return defaults;
    }
  }

  function saveConfig() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.cfg));
    } catch {}
  }

  const state = {
    cfg: loadConfig(),
    pairingCode: generatePairingCode(),
    ws: null,
    wsAuthed: false,
    connecting: false,
    reconnectAttempts: 0,
    reconnectTimer: null,
    heartbeatTimer: null,
    suppressAutoReconnect: false,
    streamingScreen: false,
    recorder: null,
    recChunks: [],
    recStartedAt: 0,
    recTimer: null,
    cancelMicRecord: false,
    pendingPhoto: null,
    pendingDoc: null,
    sharedFilesCache: [],
    localMessages: [],
    audioCache: new Map(),
    audioPlayer: new Audio(),
    deferredInstallPrompt: null,
    pendingActions: new Map(),
    trackpadActive: false,
    trackpadMoved: false,
    trackpadLastX: 0,
    trackpadLastY: 0,
    lastMoveSentAt: 0,
    talkStatusTimer: null,
    filesStatusTimer: null,
    voiceProfile: null,
    call: {
      active: false,
      muted: false,
      handsFreeLoop: true,
      phase: 'idle',
      stream: null,
      audioCtx: null,
      analyser: null,
      recorder: null,
      chunks: [],
      mime: 'audio/webm',
      vadRaf: null,
      startedAt: 0,
      callStartedAt: 0,
      durationTimer: null,
      lastSpeechAt: 0,
      hadSpeech: false,
      noiseFloor: 0.008,
      discardOnStop: false,
      wakeLock: null,
      resumeTimer: null,
      pocketMode: false,
      lastPocketTapAt: 0,
      lastUserHeard: '',
      lastAiReply: '',
      recentTurns: [],
    },
  };

  function decodePairString(rawInput) {
    const raw = String(rawInput || '').trim();
    if (!raw) return null;
    try {
      if (raw.startsWith('#pair=')) {
        const b64 = raw.slice('#pair='.length).replace(/-/g, '+').replace(/_/g, '/');
        const pad = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
        const obj = JSON.parse(atob(pad));
        return {
          token: String(obj.token || '').trim().toLowerCase(),
          hostName: String(obj.host || '').trim(),
          serverUrl: obj.cf
            ? `https://${obj.cf}`
            : (obj.lan && obj.lanTls ? `https://${obj.lan}:${obj.lanTls}` : (obj.lan ? `http://${obj.lan}:${obj.lanPort || 18765}` : window.location.origin)),
        };
      }
      const u = new URL(raw);
      if (u.hash && u.hash.startsWith('#pair=')) {
        const parsed = decodePairString(u.hash);
        if (parsed && (!parsed.serverUrl || u.origin !== 'null')) parsed.serverUrl = u.origin;
        return parsed;
      }
      if (u.protocol === 'jasmine:' && u.host === 'pair') {
        const token = String(u.searchParams.get('token') || '').trim().toLowerCase();
        const cf = String(u.searchParams.get('cf') || '').trim();
        const lan = String(u.searchParams.get('lan') || '').trim();
        const lanTls = String(u.searchParams.get('lanTls') || '').trim();
        const port = String(u.searchParams.get('port') || '18765').trim();
        const serverUrl = cf
          ? `https://${cf}`
          : (lan && lanTls ? `https://${lan}:${lanTls}` : (lan ? `http://${lan}:${port}` : window.location.origin));
        return { token, hostName: String(u.searchParams.get('host') || '').trim(), serverUrl };
      }
    } catch {}
    return null;
  }

  function applyHashPairIfPresent() {
    if (!window.location.hash || !window.location.hash.startsWith('#pair=')) return false;
    const parsed = decodePairString(window.location.hash);
    try { history.replaceState(null, '', window.location.pathname + window.location.search); } catch {}
    if (!parsed || !/^[0-9a-f]{48}$/i.test(parsed.token)) return false;
    const tokenChanged = state.cfg.token !== parsed.token;
    state.cfg.token = parsed.token;
    state.cfg.serverUrl = (window.location.protocol === 'https:' || window.location.protocol === 'http:')
      ? window.location.origin
      : (parsed.serverUrl || state.cfg.serverUrl);
    if (parsed.hostName) state.cfg.hostName = parsed.hostName;
    if (tokenChanged) {
      state.cfg.deviceSession = '';
      state.pairingCode = generatePairingCode();
    }
    saveConfig();
    return true;
  }

  function wsUrlFromServer(serverUrl) {
    try {
      const u = new URL(serverUrl || window.location.origin);
      return `${u.protocol === 'https:' ? 'wss:' : 'ws:'}//${u.host}/ws`;
    } catch {
      return `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}/ws`;
    }
  }

  function apiBaseUrl() {
    try { return new URL(state.cfg.serverUrl || window.location.origin).origin; }
    catch { return window.location.origin; }
  }

  function setStatus(connState, label) {
    els.connDot.dataset.state = connState;
    els.connLabel.textContent = state.cfg.hostName ? `${state.cfg.hostName} · ${label}` : label;
    els.btnReconnect.hidden = connState === 'online';
    els.btnHeaderCall.hidden = connState !== 'online';
  }

  function showConnectError(msg) {
    if (!msg) {
      els.connectError.hidden = true;
      els.connectError.textContent = '';
      return;
    }
    els.connectError.hidden = false;
    els.connectError.textContent = msg;
  }

  function showConnectView() {
    if (!state.cfg.deviceSession) clearWorkspaceNotices();
    els.connectView.hidden = false;
    els.workspaceView.hidden = true;
    syncSetupFields();
  }

  function showWorkspaceView() {
    els.connectView.hidden = true;
    els.workspaceView.hidden = false;
  }

  function syncSetupFields() {
    const isPaired = Boolean(state.cfg.deviceSession);
    els.connectedSummary.hidden = !isPaired;
    els.pairPromptBox.hidden = isPaired;
    els.setupHostVal.textContent = state.cfg.hostName || 'Laptop Jasmine';
    els.setupDeviceVal.textContent = state.cfg.deviceName || detectDeviceName();
    els.setupServerVal.textContent = state.cfg.serverUrl || window.location.origin;

    els.inputServerUrl.value = state.cfg.serverUrl || window.location.origin;
    els.inputToken.value = state.cfg.token || '';
    els.inputDeviceName.value = state.cfg.deviceName || detectDeviceName();
    els.selectModel.value = state.cfg.preferredModel || '';
    els.selectVoice.value = state.cfg.voiceChoice || 'auto';
    els.selectVoiceEngine.value = state.cfg.voiceEngine || 'auto';
    els.chkUploadQuiet.checked = Boolean(state.cfg.uploadQuiet);

    const hasToken = /^[0-9a-f]{48}$/i.test(state.cfg.token || '');
    els.approvalBox.hidden = !hasToken || isPaired;
    els.pairingCodeDisplay.textContent = state.pairingCode;
    els.btnPairConnect.disabled = !hasToken && !els.manualDetails.open;
    if (!hasToken && !isPaired) els.manualDetails.open = true;
    else if (isPaired) els.manualDetails.open = false;
  }

  function updateSpeakButton() {
    const on = state.cfg.autoSpeak !== false;
    els.btnSpeakToggle.setAttribute('aria-pressed', on ? 'true' : 'false');
    els.btnSpeakToggle.textContent = on ? 'Voice Reply: On' : 'Voice Reply: Off';
  }

  function sendWs(payload) {
    if (!state.ws || state.ws.readyState !== WebSocket.OPEN) return false;
    if (['chat','voice_audio'].includes(payload.type) && state.workspace) {
      payload.revision ??= state.workspace.revision;
      payload.organizationRevision ??= state.workspace.organizationRevision;
    }
    try { state.ws.send(JSON.stringify(payload)); return true; }
    catch { return false; }
  }

  function finishAction(id, result) {
    const pending = state.pendingActions.get(id);
    if (!pending) return false;
    state.pendingActions.delete(id);
    clearTimeout(pending.timer);
    pending.resolve(result);
    return true;
  }

  function disconnectActions() {
    for (const id of state.pendingActions.keys()) finishAction(id, {ok:false,error:'Connection lost. Check before retrying.'});
    if (state.call.active || state.call.starting) endVoiceCall();
  }

  function requestPcAction(action, payload = {}) {
    return new Promise((resolve) => {
      const id = `pa_${randomHex(6)}`;
      const timer = setTimeout(() => {
        state.pendingActions.delete(id);
        resolve({ ok: false, error: 'Request timed out' });
      }, 28000);
      state.pendingActions.set(id, { resolve, timer });
      if (!sendWs({ type: 'pc_action', id, action, payload })) {
        clearTimeout(timer);
        state.pendingActions.delete(id);
        resolve({ ok: false, error: 'Not connected to laptop' });
      }
    });
  }

  async function apiFetch(pathname, opts = {}) {
    const headers = new Headers(opts.headers || {});
    headers.set('X-Jasmine-Token', state.cfg.token || '');
    headers.set('X-Jasmine-Device', state.cfg.deviceId || '');
    headers.set('X-Jasmine-Session', state.cfg.deviceSession || '');
    return fetch(`${apiBaseUrl()}${pathname}`, { ...opts, headers, cache: 'no-store' });
  }

  function clearHeartbeat() {
    if (state.heartbeatTimer) {
      clearInterval(state.heartbeatTimer);
      state.heartbeatTimer = null;
    }
  }

  function scheduleReconnect() {
    if (state.suppressAutoReconnect) return;
    if (!state.cfg.token || !state.cfg.deviceSession) return;
    if (state.reconnectTimer) clearTimeout(state.reconnectTimer);
    const delay = Math.min(20000, 1000 * Math.pow(1.7, state.reconnectAttempts));
    state.reconnectAttempts += 1;
    setStatus('connecting', 'Reconnecting...');
    state.reconnectTimer = setTimeout(() => connectWebSocket(), delay);
  }

  function connectWebSocket() {
    if (!/^[0-9a-f]{48}$/i.test(state.cfg.token || '')) {
      showConnectError('Valid 48-character Pairing Token needed. Scan Desktop QR or paste Copy Pair Link.');
      syncSetupFields();
      return;
    }

    if (state.reconnectTimer) {
      clearTimeout(state.reconnectTimer);
      state.reconnectTimer = null;
    }
    clearHeartbeat();
    state.suppressAutoReconnect = false;

    if (state.ws) {
      try { state.ws.close(1000); } catch {}
      disconnectActions();
      state.ws = null;
    }

    state.wsAuthed = false;
    state.connecting = true;
    showConnectError('');
    setStatus(state.cfg.deviceSession ? 'connecting' : 'approving', state.cfg.deviceSession ? 'Connecting...' : 'Approve on Laptop...');

    let ws;
    try {
      ws = new WebSocket(wsUrlFromServer(state.cfg.serverUrl));
    } catch (err) {
      state.connecting = false;
      setStatus('offline', 'Invalid URL');
      showConnectError(err?.message || 'Could not open WebSocket connection.');
      return;
    }

    state.ws = ws;

    ws.addEventListener('open', () => {
      const authMsg = {
        type: 'auth',
        token: state.cfg.token,
        deviceId: state.cfg.deviceId,
        deviceName: state.cfg.deviceName || detectDeviceName(),
        platform: 'web',
      };
      if (state.cfg.deviceSession) authMsg.deviceSession = state.cfg.deviceSession;
      else authMsg.pairingCode = state.pairingCode;
      ws.send(JSON.stringify(authMsg));
    });

    ws.addEventListener('message', (event) => {
      if (state.ws !== ws) return;
      let msg;
      try { msg = JSON.parse(event.data); } catch { return; }
      handleServerMessage(msg);
    });

    ws.addEventListener('close', (ev) => {
      if (state.ws !== ws) return;
      state.connecting = false;
      state.wsAuthed = false;
      clearHeartbeat();
      if (state.streamingScreen) stopScreenStream(true);
      disconnectActions();
      if (ev.code === 4001 || ev.code === 4003 || ev.code === 4002 || ev.code === 1008) {
        setStatus('offline', ev.code === 4001 || ev.code === 4003 ? 'Auth Required' : 'Approval Needed');
        syncSetupFields();
        if (state.cfg.deviceSession && ev.code === 4002 && !state.suppressAutoReconnect) scheduleReconnect();
        return;
      }
      setStatus('offline', 'Offline');
      scheduleReconnect();
    });

    ws.addEventListener('error', () => {
      if (state.ws === ws) setStatus('offline', 'Offline');
    });
  }

  function handleServerMessage(msg) {
    if (msg.type === 'chat_history' && msg.revision < state.workspace?.revision) return;
    if (msg.chatId && msg.type !== 'chat_history' && msg.type !== 'pc_action_result' && state.workspace?.activeChatId &&
        (msg.chatId !== state.workspace.activeChatId || (msg.revision != null && msg.revision < state.workspace.revision))) return;
    switch (msg.type) {
      case 'authenticated': {
        state.connecting = false;
        if (!msg.success) {
          state.wsAuthed = false;
          if (['invalid_token', 'locked_out', 'account_mismatch', 'google_signin_required', 'phone_not_approved', 'desktop_signin_required'].includes(msg.code)) {
            state.suppressAutoReconnect = true;
          }
          if (msg.code === 'google_signin_required' || msg.code === 'phone_not_approved' || msg.code === 'desktop_signin_required' || msg.code === 'invalid_token' || msg.code === 'account_mismatch') {
            state.cfg.deviceSession = '';
            saveConfig();
            state.pairingCode = generatePairingCode();
            showConnectView();
          }
          showConnectError(msg.error || 'Could not authenticate with laptop.');
          setStatus('offline', 'Auth Required');
          return;
        }

        state.wsAuthed = true;
        state.reconnectAttempts = 0;
        if (msg.deviceSession) state.cfg.deviceSession = msg.deviceSession;
        if (msg.hostName) state.cfg.hostName = msg.hostName;
        saveConfig();
        showConnectError('');
        setStatus('online', 'Connected');
        els.callHostLabel.textContent = state.cfg.hostName ? `Connected to ${state.cfg.hostName}` : 'Hands-Free Earbuds & Voice Mode';
        els.metaModelActive.textContent = msg.model || 'gemini';
        els.metaLock.hidden = !msg.locked;
        if (msg.activity) renderActivity(msg.activity);
        state.workspace = null;
        if (msg.workspace) applyWorkspaceSnapshot(msg.workspace);
        if (Array.isArray(msg.history)) mergeSyncedHistory(msg.history);
        showWorkspaceView();
        syncSetupFields();
        syncVoicePrefs();
        refreshWorkspaceMeta();

        clearHeartbeat();
        state.heartbeatTimer = setInterval(() => sendWs({ type: 'ping', at: Date.now() }), 25000);
        break;
      }

      case 'device_revoked':
      case 'account_signed_out':
      case 'token_revoked':
        state.cfg.deviceSession = '';
        if (msg.type === 'token_revoked') state.cfg.token = '';
        saveConfig();
        state.suppressAutoReconnect = true;
        if (state.call.active || state.call.starting) endVoiceCall();
        clearAudioCache();
        showConnectView();
        showConnectError(msg.type === 'token_revoked'
          ? 'Pairing token was rotated on your laptop. Scan the new QR code to reconnect.'
          : 'This phone was removed or signed out on your laptop. Pair again.');
        setStatus('offline', 'Unpaired');
        break;

      case 'server_shutdown':
        if (state.call.active || state.call.starting) endVoiceCall();
        setStatus('offline', 'Laptop Offline');
        setTalkStatus('Jasmine AI closed on your laptop. Waiting to reconnect...');
        break;

      case 'pong':
        break;

      case 'chat_history':
        if (msg.workspace && !applyWorkspaceSnapshot(msg.workspace)) break;
        if (msg.chatId && msg.chatId !== state.workspace?.activeChatId) break;
        if (Array.isArray(msg.messages)) mergeSyncedHistory(msg.messages);
        break;

      case 'chat_thinking': {
        const who = state.voiceProfile?.characterName || 'Jasmine';
        setTalkStatus(msg.status ? `${who} is thinking on your laptop...` : '');
        if (state.call.active && msg.status) setCallPhase('thinking', `${who} is thinking...`);
        break;
      }

      case 'tool_event':
        setTalkStatus(`Running ${msg.tool || 'action'} on laptop...`);
        if (state.call.active) setCallPhase('thinking', `Running ${msg.tool || 'laptop action'}...`);
        break;

      case 'chat_reply':
        setTalkStatus('');
        handleChatReply(msg);
        break;

      case 'chat_error':
        setTalkStatus('');
        appendLocalMessage({ id: `err_${Date.now()}`, role: 'assistant', text: `Error: ${msg.error || 'Request failed'}`, at: Date.now() });
        if (state.call.active) {
          els.callAiCaption.textContent = msg.error || 'Voice error — try speaking again.';
          scheduleNextCallListen(900);
        }
        break;

      case 'laptop_activity':
        if (msg.activity) renderActivity(msg.activity);
        break;

      case 'laptop_screenshot':
        renderScreenFrame(msg);
        break;

      case 'pc_action_result':
        finishAction(msg.id,msg);
        break;

      case 'reminder': {
        const seen = state.seenReminders ||= new Set();
        const key = msg.item?.id;
        if (key && seen.has(key)) break;
        if (key) seen.add(key);
        if (seen.size > 100) seen.delete(seen.values().next().value);
        const line = msg.message || msg.item?.title || msg.title || 'Reminder';
        showReminder(msg.title && !msg.title.endsWith(line) ? msg.title + ' — ' + line : 'Reminder — ' + line);
        if (msg.speak && state.cfg.autoSpeak !== false && !state.call.active) speakTextFallback(line);
        break;
      }

      case 'file_from_desktop':
        setTalkStatus(msg.message || 'Laptop sent a file! Check Chat or Files.');
        sendWs({ type: 'get_history' });
        break;

      case 'task_notification':
        if (msg.message) {
          setTalkStatus(msg.title ? `${msg.title}: ${msg.message}` : msg.message);
          if (msg.kind === 'mobile_reply') sendWs({ type: 'get_history' });
          if (msg.speak && state.cfg.autoSpeak !== false) speakTextFallback(msg.message);
        }
        break;

      case 'error':
        finishAction(msg.id,{...msg,ok:false});
        setTalkStatus(msg.error || 'Error');
        break;
    }
  }

  function applyVoiceProfile(vp) {
    if (!vp || typeof vp !== 'object') return;
    state.voiceProfile = vp;
    const charName = vp.characterName || 'Jasmine';
    const engineLabel = vp.engine === 'tts' ? 'Classic' : 'Live';
    const voiceLabel = vp.voiceName || 'Aoede';
    els.metaVoiceSync.textContent = `Voice: ${charName} (${voiceLabel} · ${engineLabel})`;
    els.callHeading.textContent = `${charName} Live Call`;
    els.callOrbLetter.textContent = charName.charAt(0).toUpperCase() || 'J';
    const hostPart = state.cfg.hostName ? `${state.cfg.hostName} · ` : '';
    els.callHostLabel.textContent = `${hostPart}${voiceLabel} ${engineLabel} Voice`;
  }

  async function syncVoicePrefs() {
    if (!state.wsAuthed) return;
    const res = await requestPcAction('set_voice_pref', {
      voiceChoice: state.cfg.voiceChoice || 'auto',
      voiceEngine: state.cfg.voiceEngine || 'auto',
    });
    if (res?.ok && res.voiceProfile) applyVoiceProfile(res.voiceProfile);
  }

  function renderActivity(activity) {
    const label = activity?.label || activity?.state || 'Idle';
    els.metaActivity.textContent = activity?.detail ? `${label}: ${activity.detail}` : label;
  }

  function clearWorkspaceNotices() {
    els.reminderNotices.replaceChildren();
    state.seenReminders?.clear();
    for (const error of [els.orgError, els.noteError, els.taskError, els.reminderError]) {
      setControlError(error);
    }
  }

  function showReminder(text) {
    const list = els.reminderNotices;
    const notice = document.createElement('div');
    notice.className = 'talk-status-bar';
    const label = document.createElement('span');
    label.className = 'talk-status-text';
    label.textContent = text;
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'dismiss-chip';
    close.setAttribute('aria-label', 'Dismiss reminder');
    close.textContent = '×';
    close.addEventListener('click', () => notice.remove());
    notice.append(label, close);
    list.prepend(notice);
    if (list.childElementCount > 100) list.lastElementChild.remove();
    list.scrollTop = 0;
  }

  function setTalkStatus(text, { autoHideMs = 0 } = {}) {
    if (state.talkStatusTimer) {
      clearTimeout(state.talkStatusTimer);
      state.talkStatusTimer = null;
    }
    if (!text) {
      els.talkStatusBar.hidden = true;
      els.talkStatusText.textContent = '';
      return;
    }
    els.talkStatusBar.hidden = false;
    els.talkStatusText.textContent = text;
    if (autoHideMs > 0) {
      state.talkStatusTimer = setTimeout(() => setTalkStatus(''), autoHideMs);
    }
  }

  function setFilesStatus(text, { autoHideMs = 0 } = {}) {
    if (state.filesStatusTimer) {
      clearTimeout(state.filesStatusTimer);
      state.filesStatusTimer = null;
    }
    if (!text) {
      els.filesStatusBar.hidden = true;
      els.filesStatus.textContent = '';
      return;
    }
    els.filesStatusBar.hidden = false;
    els.filesStatus.textContent = text;
    if (autoHideMs > 0) {
      state.filesStatusTimer = setTimeout(() => setFilesStatus(''), autoHideMs);
    }
  }

  function clearAudioCache() {
    for (const url of state.audioCache.values()) {
      try { URL.revokeObjectURL(url); } catch {}
    }
    state.audioCache.clear();
  }

  function stopPlayback() {
    try { state.audioPlayer.pause(); } catch {}
    state.audioPlayer.currentTime = 0;
    try { window.speechSynthesis?.cancel?.(); } catch {}
    els.btnStopAudio.hidden = true;
    els.btnCallStopTts.hidden = true;
  }

  function playBase64Audio(base64, mimeType, messageId, onDone) {
    if (!base64) { onDone?.(); return; }
    try {
      const bin = atob(base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
      const blob = new Blob([bytes], { type: mimeType || 'audio/wav' });
      const url = URL.createObjectURL(blob);
      if (messageId) {
        const prev = state.audioCache.get(messageId);
        if (prev) URL.revokeObjectURL(prev);
        state.audioCache.set(messageId, url);
        if (state.audioCache.size > 15) {
          const oldestKey = state.audioCache.keys().next().value;
          const oldestUrl = state.audioCache.get(oldestKey);
          if (oldestUrl) URL.revokeObjectURL(oldestUrl);
          state.audioCache.delete(oldestKey);
        }
      }
      state.audioPlayer.pause();
      state.audioPlayer.src = url;
      els.btnStopAudio.hidden = false;
      els.btnCallStopTts.hidden = false;
      const finish = () => {
        state.audioPlayer.onended = null;
        state.audioPlayer.onerror = null;
        els.btnStopAudio.hidden = true;
        els.btnCallStopTts.hidden = true;
        onDone?.();
      };
      state.audioPlayer.onended = finish;
      state.audioPlayer.onerror = finish;
      state.audioPlayer.play().catch(finish);
    } catch {
      onDone?.();
    }
  }

  function speakTextFallback(text, onDone) {
    if (!('speechSynthesis' in window) || !text) { onDone?.(); return; }
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(String(text).slice(0, 500));
      els.btnStopAudio.hidden = false;
      els.btnCallStopTts.hidden = false;
      const finish = () => {
        els.btnStopAudio.hidden = true;
        els.btnCallStopTts.hidden = true;
        onDone?.();
      };
      utter.onend = finish;
      utter.onerror = finish;
      window.speechSynthesis.speak(utter);
    } catch {
      onDone?.();
    }
  }

  function handleChatReply(msg) {
    if (msg.model) els.metaModelActive.textContent = msg.model;
    const entry = {
      id: msg.messageId || msg.id || `reply_${Date.now()}`,
      role: 'assistant',
      text: msg.text || '',
      toolsUsed: Array.isArray(msg.toolsUsed) ? msg.toolsUsed : [],
      hasAudio: Boolean(msg.audioBase64),
      audioBase64: msg.audioBase64 || '',
      audioMimeType: msg.audioMimeType || 'audio/wav',
      at: Date.now(),
    };
    if (msg.transcript) {
      const opt = [...state.localMessages].reverse().find((m) => m.id === msg.id && m.role === 'user');
      if (opt) opt.text = msg.transcript;
      if (state.call.active) {
        els.callUserCaption.textContent = `You: ${msg.transcript}`;
        els.callUserCaption.hidden = false;
      }
    }
    appendLocalMessage(entry);

    if (state.call.active) {
      const who = state.voiceProfile?.characterName || 'Jasmine';
      if (state.call.lastAiReply || state.call.lastUserHeard) {
        state.call.recentTurns.push({ user: state.call.lastUserHeard || '', ai: state.call.lastAiReply || '' });
        if (state.call.recentTurns.length > 3) state.call.recentTurns = state.call.recentTurns.slice(-3);
        renderCallHistory();
      }
      state.call.lastUserHeard = msg.transcript || '';
      state.call.lastAiReply = msg.text || 'Done.';
      els.callAiCaption.textContent = state.call.lastAiReply;
      const box = document.getElementById('call-transcript-box');
      if (box) box.scrollTop = box.scrollHeight;
      const afterSpeak = () => { if (state.call.active) scheduleNextCallListen(260); };
      if (msg.audioBase64) {
        setCallPhase('speaking', `${who} is speaking...`);
        playBase64Audio(msg.audioBase64, msg.audioMimeType, entry.id, afterSpeak);
      } else if (msg.audioFallback && msg.text) {
        setCallPhase('speaking', `${who} is speaking...`);
        speakTextFallback(msg.text, afterSpeak);
      } else {
        scheduleNextCallListen(800);
      }
      return;
    }

    if (state.cfg.autoSpeak !== false && msg.text) {
      if (msg.audioBase64) playBase64Audio(msg.audioBase64, msg.audioMimeType, entry.id);
      else if (msg.audioFallback) speakTextFallback(msg.text);
    }
  }

  function mergeSyncedHistory(messages) {
    const preservedAudio = new Map();
    for (const m of state.localMessages) {
      if (m.id && m.hasAudio && m.audioBase64) preservedAudio.set(m.id, { audioBase64: m.audioBase64, audioMimeType: m.audioMimeType });
    }
    state.localMessages = messages.map((m, idx) => {
      const isAi = m.sender === 'ai' || m.role === 'model' || m.role === 'assistant';
      const role = isAi ? 'assistant' : 'user';
      const text = String(m.text || m.content || '');
      const audio = role === 'assistant' ? preservedAudio.get(m.id) : null;
      return {
        id: m.id || `h_${idx}`,
        role,
        text,
        chatTitle: String(m.chatTitle || ''),
        fileName: String(m.fileName || ''),
        filePath: String(m.filePath || ''),
        fileSize: Number(m.fileSize || 0),
        toolsUsed: Array.isArray(m.toolsUsed) ? m.toolsUsed : [],
        hasAudio: Boolean(audio),
        audioBase64: audio?.audioBase64 || '',
        audioMimeType: audio?.audioMimeType || 'audio/wav',
        at: m.ts || m.timestamp || m.at || 0,
      };
    });
    renderChatFeed();
  }

  function appendLocalMessage(msg) {
    const idx = state.localMessages.findIndex((m) => m.id === msg.id && m.role === msg.role);
    if (idx >= 0) state.localMessages[idx] = { ...state.localMessages[idx], ...msg };
    else state.localMessages.push(msg);
    if (state.localMessages.length > 100) state.localMessages = state.localMessages.slice(-100);
    renderChatFeed();
  }

  function renderChatFeed() {
    const frag = document.createDocumentFragment();
    if (!state.localMessages.length) {
      const empty = document.createElement('p');
      empty.className = 'muted-copy';
      empty.textContent = 'Connected! Tap Call above for hands-free earbuds voice, tap the Mic icon, or type anything below.';
      frag.appendChild(empty);
    } else {
      for (const m of state.localMessages) {
        const bubble = document.createElement('article');
        bubble.className = `msg-bubble ${m.role === 'user' ? 'msg-user' : 'msg-ai'}`;

        if (m.imagePreviewUrl) {
          const img = document.createElement('img');
          img.src = m.imagePreviewUrl;
          img.alt = 'Sent photo';
          img.className = 'msg-img';
          bubble.appendChild(img);
        }

        const textEl = document.createElement('div');
        textEl.className = 'msg-text';
        if (m.role === 'assistant') {
          renderRichMessageText(textEl, m.text);
        } else {
          textEl.textContent = m.text;
        }
        bubble.appendChild(textEl);

        if (m.filePath && m.fileName) {
          const dlBtn = document.createElement('button');
          dlBtn.type = 'button';
          dlBtn.className = 'btn-primary btn-compact';
          const kb = m.fileSize ? ` (${Math.max(1, Math.round(m.fileSize / 1024))} KB)` : '';
          dlBtn.textContent = `Download ${m.fileName}${kb}`;
          dlBtn.addEventListener('click', () => downloadSharedFile(m.filePath, m.fileName, dlBtn));
          bubble.appendChild(dlBtn);
        }

        const meta = document.createElement('div');
        meta.className = 'msg-meta';
        if (m.at) {
          const time = document.createElement('span');
          time.textContent = new Date(m.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          meta.appendChild(time);
        }
        if (m.chatTitle) {
          const ct = document.createElement('span');
          ct.textContent = `Desktop: ${m.chatTitle}`;
          meta.appendChild(ct);
        }
        if (Array.isArray(m.toolsUsed) && m.toolsUsed.length) {
          const tools = document.createElement('span');
          tools.textContent = `Tools: ${m.toolsUsed.join(', ')}`;
          meta.appendChild(tools);
        }
        if (m.hasAudio && m.audioBase64) {
          const playBtn = document.createElement('button');
          playBtn.type = 'button';
          playBtn.className = 'btn-secondary btn-compact';
          playBtn.textContent = 'Play';
          playBtn.addEventListener('click', () => playBase64Audio(m.audioBase64, m.audioMimeType, m.id));
          meta.appendChild(playBtn);
        }
        if (m.role === 'assistant' && m.text) {
          const copyBtn = document.createElement('button');
          copyBtn.type = 'button';
          copyBtn.className = 'btn-secondary btn-compact';
          copyBtn.textContent = 'Copy';
          copyBtn.addEventListener('click', async () => {
            try {
              await navigator.clipboard?.writeText?.(m.text);
              copyBtn.textContent = 'Copied';
              setTimeout(() => { copyBtn.textContent = 'Copy'; }, 1500);
            } catch {
              setTalkStatus('Copy unavailable on this browser.', { autoHideMs: 3000 });
            }
          });
          meta.appendChild(copyBtn);
        }
        if (meta.childNodes.length) bubble.appendChild(meta);
        frag.appendChild(bubble);
      }
    }
    els.chatFeed.replaceChildren(frag);
    requestAnimationFrame(() => {
      els.chatFeed.scrollTop = els.chatFeed.scrollHeight;
    });
  }

  function resizeImageToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Could not read photo'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Invalid image file'));
        img.onload = () => {
          const maxDim = 1280;
          const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          canvas.getContext('2d').drawImage(img, 0, 0, w, h);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
          resolve({ dataUrl, base64: dataUrl.split(',')[1] || '', mimeType: 'image/jpeg' });
        };
        img.src = String(reader.result || '');
      };
      reader.readAsDataURL(file);
    });
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Audio read error'));
      reader.onload = () => {
        const str = String(reader.result || '');
        const idx = str.indexOf(',');
        resolve(idx >= 0 ? str.slice(idx + 1) : str);
      };
      reader.readAsDataURL(blob);
    });
  }

  function bestRecorderMime() {
    if (!window.MediaRecorder || typeof MediaRecorder.isTypeSupported !== 'function') return '';
    for (const mime of ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']) {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    }
    return '';
  }

  async function toggleMicRecording() {
    if (state.recorder && state.recorder.state === 'recording') {
      state.recorder.stop();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setTalkStatus('Microphone recording requires HTTPS and a modern mobile browser.');
      return;
    }
    stopPlayback();
    const socket = state.ws, chatId = state.workspace?.activeChatId;
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      const mimeType = bestRecorderMime();
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      state.streamMime = recorder.mimeType || mimeType || 'audio/webm';
      state.recChunks = [];
      state.cancelMicRecord = false;
      state.recorder = recorder;
      state.recStartedAt = Date.now();

      els.btnMic.setAttribute('aria-pressed', 'true');
      els.btnMicCancel.hidden = false;
      els.micLabel.textContent = '0:00';
      state.recTimer = setInterval(() => {
        els.micLabel.textContent = formatCallElapsed(Date.now() - state.recStartedAt);
      }, 250);

      recorder.addEventListener('dataavailable', (ev) => {
        if (ev.data && ev.data.size > 0) state.recChunks.push(ev.data);
      });

      recorder.addEventListener('stop', async () => {
        clearInterval(state.recTimer);
        state.recTimer = null;
        els.btnMic.setAttribute('aria-pressed', 'false');
        els.btnMicCancel.hidden = true;
        els.micLabel.textContent = '';
        stream.getTracks().forEach((t) => t.stop());
        state.recorder = null;

        const cancelled = state.cancelMicRecord;
        state.cancelMicRecord = false;
        const blob = new Blob(state.recChunks, { type: state.streamMime });
        state.recChunks = [];
        if (cancelled) {
          setTalkStatus('Voice recording cancelled.', { autoHideMs: 2500 });
          return;
        }
        if (blob.size < 800) {
          setTalkStatus('Voice too short — tap Mic, speak at least 1 sec, then tap again.');
          return;
        }
        const turnId = `m_${randomHex(6)}`;
        appendLocalMessage({ id: turnId, role: 'user', text: '[Sending voice message...]', at: Date.now() });
        setTalkStatus('Sending voice to laptop Jasmine...');
        try {
          const base64 = await blobToBase64(blob);
          if (socket !== state.ws || !state.wsAuthed || chatId !== state.workspace?.activeChatId || state.cancelMicRecord) return;
          const sent = sendWs({
            type: 'voice_audio',
            chatId,
            id: turnId,
            audioBase64: base64,
            audioMimeType: state.streamMime,
            model: state.cfg.preferredModel || '',
            voiceChoice: state.cfg.voiceChoice || 'auto',
            voiceEngine: state.cfg.voiceEngine || 'auto',
            wantAudio: state.cfg.autoSpeak !== false,
          });
          if (!sent) setTalkStatus('Disconnected — reconnect to send voice.');
        } catch {
          setTalkStatus('Could not encode voice recording.');
        }
      });

      recorder.start();
      setTalkStatus('Listening... Tap Mic again to send.');
    } catch (err) {
      stream?.getTracks().forEach(t => t.stop());
      clearInterval(state.recTimer);
      state.recorder = null;
      setTalkStatus(`Mic unavailable: ${err?.message || 'Permission denied'}`);
    }
  }

  // ── Stonic-style Live Voice Call + Adaptive Bluetooth VAD ──────────────────
  function formatCallElapsed(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function updateCallHeaderBadge() {
    if (!state.call.active) {
      els.callTimer.textContent = '00:00';
      els.pocketTimer.textContent = '00:00';
      delete els.btnHeaderCall.dataset.inCall;
      els.btnHeaderCall.textContent = 'Call';
      return;
    }
    const mmss = formatCallElapsed(Date.now() - (state.call.callStartedAt || Date.now()));
    els.callTimer.textContent = mmss;
    els.pocketTimer.textContent = mmss;
    if (!els.callDialog.open) {
      els.btnHeaderCall.dataset.inCall = 'true';
      els.btnHeaderCall.textContent = `In Call · ${mmss}`;
    } else {
      delete els.btnHeaderCall.dataset.inCall;
      els.btnHeaderCall.textContent = 'Call';
    }
  }

  function renderCallHistory() {
    const frag = document.createDocumentFragment();
    for (const t of state.call.recentTurns) {
      const div = document.createElement('div');
      div.className = 'call-history-turn';
      const u = t.user ? `You: ${t.user} ` : '';
      const a = t.ai ? `-> ${t.ai}` : '';
      div.textContent = (u + a).slice(0, 180);
      frag.appendChild(div);
    }
    els.callHistoryList.replaceChildren(frag);
  }

  function setPocketMode(enabled) {
    state.call.pocketMode = Boolean(enabled) && state.call.active;
    els.pocketShield.hidden = !state.call.pocketMode;
    els.btnCallPocket.setAttribute('aria-pressed', state.call.pocketMode ? 'true' : 'false');
    if (state.call.pocketMode) {
      els.pocketState.textContent = els.callStateText.textContent || 'Listening — touch protected';
      els.btnPocketUnlock.textContent = 'Double-Tap to Unlock';
    }
  }

  function updateMediaSession(active) {
    if (!('mediaSession' in navigator)) return;
    try {
      if (!active) {
        navigator.mediaSession.playbackState = 'none';
        for (const a of ['play', 'pause', 'stop', 'nexttrack']) {
          try { navigator.mediaSession.setActionHandler(a, null); } catch {}
        }
        return;
      }
      const who = state.voiceProfile?.characterName || 'Jasmine';
      if ('MediaMetadata' in window) {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: `${who} Live Call`,
          artist: state.cfg.hostName || 'Laptop Jasmine',
          album: 'Jasmine Remote',
        });
      }
      navigator.mediaSession.playbackState = 'playing';
      const interruptOrListen = () => {
        if (!state.call.active) return;
        if (state.call.phase === 'speaking') {
          stopPlayback();
          scheduleNextCallListen(180);
        } else if (state.call.recorder?.state === 'recording') {
          stopCallRecorder(false);
        } else if (!state.call.muted) {
          startCallTurn();
        }
      };
      navigator.mediaSession.setActionHandler('play', interruptOrListen);
      navigator.mediaSession.setActionHandler('pause', interruptOrListen);
      navigator.mediaSession.setActionHandler('nexttrack', interruptOrListen);
      navigator.mediaSession.setActionHandler('stop', endVoiceCall);
    } catch {}
  }

  function setCallPhase(phase, text) {
    state.call.phase = phase;
    els.callOrb.dataset.phase = phase;
    els.callWave.dataset.phase = phase;
    if (text) {
      els.callStateText.textContent = text;
      if (state.call.pocketMode) els.pocketState.textContent = text;
    }
    if (phase !== 'listening') els.callOrb.style.setProperty('--orb-level', '0');
  }

  function stopCallRecorder(discard = true) {
    if (discard) state.call.turn = null;
    if (state.call.vadRaf) {
      cancelAnimationFrame(state.call.vadRaf);
      state.call.vadRaf = null;
    }
    if (state.call.vadInterval) {
      clearInterval(state.call.vadInterval);
      state.call.vadInterval = null;
    }
    if (state.call.recorder && state.call.recorder.state === 'recording') {
      const recorder = state.call.recorder;
      if (discard) state.call.recorder = null;
      try { recorder.stop(); } catch {}
    }
  }

  function scheduleNextCallListen(delayMs = 250) {
    if (state.call.resumeTimer) clearTimeout(state.call.resumeTimer);
    if (!state.call.active) return;
    if (state.call.muted) { setCallPhase('muted', 'Microphone muted'); return; }
    if (!state.call.handsFreeLoop) { setCallPhase('paused', 'Tap orb to speak again'); return; }
    const turn = state.call.turn;
    setCallPhase('paused', 'Waiting to listen...');
    state.call.resumeTimer = setTimeout(() => {
      if (state.call.active && !state.call.muted && state.wsAuthed && state.call.turn === turn && state.call.recorder?.state !== 'recording') startCallTurn();
    }, delayMs);
  }

  function startCallTurn() {
    const c = state.call;
    if (!c.active || c.muted || !c.stream || !window.MediaRecorder) return;
    if (c.recorder && c.recorder.state === 'recording') return;

    stopPlayback();
    const mime = bestRecorderMime();
    const recorder = mime ? new MediaRecorder(c.stream, { mimeType: mime }) : new MediaRecorder(c.stream);
    c.mime = recorder.mimeType || mime || 'audio/webm';
    const turn = c.turn = {};
    const socket = state.ws;
    const chatId = state.workspace?.activeChatId;
    const valid = () => c.turn === turn && c.active && !c.muted && state.wsAuthed && state.ws === socket && state.workspace?.activeChatId === chatId;
    const chunks = [];
    c.recorder = recorder;
    c.startedAt = Date.now();
    c.lastSpeechAt = Date.now();
    c.hadSpeech = false;
    c.noiseFloor = 0.008;

    setCallPhase('listening', 'Listening — speak naturally...');

    recorder.addEventListener('dataavailable', (ev) => {
      if (valid() && ev.data?.size) chunks.push(ev.data);
    });

    recorder.addEventListener('stop', async () => {
      if (!valid() || c.recorder !== recorder) return;
      if (c.vadRaf) {
        cancelAnimationFrame(c.vadRaf);
        c.vadRaf = null;
      }
      if (c.vadInterval) {
        clearInterval(c.vadInterval);
        c.vadInterval = null;
      }
      c.recorder = null;
      const blob = new Blob(chunks, { type: c.mime });
      if (blob.size < 900) {
        scheduleNextCallListen(200);
        return;
      }
      const turnId = `m_${randomHex(6)}`;
      setCallPhase('thinking', 'Sending to laptop Jasmine...');
      try {
        const base64 = await blobToBase64(blob);
        if (!valid()) return;
        const sent = sendWs({
          chatId,
          type: 'voice_audio',
          id: turnId,
          audioBase64: base64,
          audioMimeType: c.mime,
          model: state.cfg.preferredModel || '',
          voiceChoice: state.cfg.voiceChoice || 'auto',
          voiceEngine: state.cfg.voiceEngine || 'auto',
          wantAudio: true,
        });
        if (sent) appendLocalMessage({ id: turnId, role: 'user', text: '[Voice Call turn...]', at: Date.now() });
        if (!sent) setCallPhase('paused', 'Connection offline — reconnect and tap orb');
      } catch {
        if (valid()) setCallPhase('paused', 'Audio encode error — tap orb to retry');
      }
    });

    recorder.start(250);
    monitorCallAudio();
  }

  function monitorCallAudio() {
    const c = state.call;
    if (!c.active || !c.analyser || !c.recorder || c.recorder.state !== 'recording') return;
    const buf = new Float32Array(c.analyser.fftSize);
    // requestAnimationFrame supplies a numeric timestamp. Only the hidden-page
    // timer should mark a sample as interval-driven and skip frame scheduling.
    const onFrame = () => loop(false);
    const loop = (fromInterval = false) => {
      if (!c.active || !c.recorder || c.recorder.state !== 'recording') {
        if (c.vadInterval) { clearInterval(c.vadInterval); c.vadInterval = null; }
        return;
      }
      c.analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i += 1) sum += buf[i] * buf[i];
      const rms = Math.sqrt(sum / buf.length);
      const norm = Math.min(1, rms * 18);
      els.callOrb.style.setProperty('--orb-level', norm.toFixed(2));

      const now = Date.now();
      const elapsed = now - c.startedAt;
      if (elapsed < 400 && !c.hadSpeech) {
        c.noiseFloor = Math.min(0.03, (c.noiseFloor * 0.7) + (rms * 0.3));
      }
      const threshold = Math.max(0.009, Math.min(0.038, c.noiseFloor * 2.2));
      if (rms > threshold) {
        if (!c.hadSpeech) {
          c.hadSpeech = true;
          els.callStateText.textContent = 'Hearing you...';
        }
        c.lastSpeechAt = now;
      }

      if (c.hadSpeech && elapsed > 850 && (now - c.lastSpeechAt) > 1300) {
        stopCallRecorder(false);
        return;
      }
      if (elapsed > 25000) {
        stopCallRecorder(!c.hadSpeech);
        if (!c.hadSpeech && c.active) scheduleNextCallListen(200);
        return;
      }
      if (!fromInterval) c.vadRaf = requestAnimationFrame(onFrame);
    };
    c.vadRaf = requestAnimationFrame(onFrame);
    if (typeof setInterval === 'function') {
      if (c.vadInterval) clearInterval(c.vadInterval);
      c.vadInterval = setInterval(() => {
        if (typeof document !== 'undefined' && document.hidden) loop(true);
      }, 90);
    }
  }

  async function startVoiceCall() {
    const c = state.call;
    if (c.active || c.starting) return;
    if (!state.wsAuthed) { setTalkStatus('Connect to your laptop first.'); return; }
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setTalkStatus('Voice Call requires HTTPS and microphone support.');
      return;
    }
    try { els.headerMenu.hidePopover?.(); } catch {}
    stopPlayback();
    const session = c.starting = {};
    c.session = session;
    const socket = state.ws;
    const valid = () => c.session === session && state.wsAuthed && state.ws === socket;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (!valid()) { stream.getTracks().forEach(t => t.stop()); return; }
      c.stream = stream;
      const Ctx = window.AudioContext || window.webkitAudioContext;
      const audioCtx = c.audioCtx = Ctx ? new Ctx() : null;
      if (audioCtx && audioCtx.state === 'suspended') await audioCtx.resume();
      if (!valid()) return;
      const analyser = audioCtx ? audioCtx.createAnalyser() : null;
      if (audioCtx && analyser) {
        analyser.fftSize = 1024;
        audioCtx.createMediaStreamSource(stream).connect(analyser);
      }

      try {
        // Blob URL unlock complies with strict CSP (media-src 'self' blob:) without data: URIs
        const silentWav = new Uint8Array([
          82, 73, 70, 70, 38, 0, 0, 0, 87, 65, 86, 69, 102, 109, 116, 32,
          16, 0, 0, 0, 1, 0, 1, 0, 64, 31, 0, 0, 128, 62, 0, 0,
          2, 0, 16, 0, 100, 97, 116, 97, 2, 0, 0, 0, 0, 0,
        ]);
        const unlockUrl = URL.createObjectURL(new Blob([silentWav], { type: 'audio/wav' }));
        state.audioPlayer.src = unlockUrl;
        await state.audioPlayer.play().catch(() => {});
        if (valid()) state.audioPlayer.pause();
        URL.revokeObjectURL(unlockUrl);
      } catch {}
      if (!valid()) return;
      try {
        if ('wakeLock' in navigator) {
          const lock = await navigator.wakeLock.request('screen');
          if (!valid()) { await lock.release(); return; }
          c.wakeLock = lock;
        }
      } catch {}

      if (!valid()) return;
      state.call.active = true;
      state.call.muted = false;
      state.call.stream = stream;
      state.call.audioCtx = audioCtx;
      state.call.analyser = analyser;
      state.call.callStartedAt = Date.now();
      state.call.recentTurns = [];
      state.call.lastUserHeard = '';
      state.call.lastAiReply = '';
      renderCallHistory();
      setPocketMode(false);
      if (state.call.durationTimer) clearInterval(state.call.durationTimer);
      state.call.durationTimer = setInterval(updateCallHeaderBadge, 1000);
      if (state.voiceProfile) applyVoiceProfile(state.voiceProfile);
      els.btnCallMute.setAttribute('aria-pressed', 'false');
      els.btnCallMute.textContent = 'Mute Mic';
      els.callUserCaption.hidden = true;
      els.callDialog.showModal();
      updateCallHeaderBadge();
      updateMediaSession(true);
      startCallTurn();
    } catch (err) {
      if (c.session !== session) return;
      endVoiceCall();
      setTalkStatus(`Voice Call failed: ${err?.message || 'Microphone denied'}`);
    } finally {
      if (c.starting === session) {
        c.starting = null;
        if (!c.active) endVoiceCall();
      }
    }
  }

  function minimizeVoiceCall() {
    if (!state.call.active) return;
    setPocketMode(false);
    if (els.callDialog.open) els.callDialog.close();
    updateCallHeaderBadge();
  }

  function endVoiceCall() {
    const c = state.call;
    c.active = false;
    c.session = c.starting = null;
    setPocketMode(false);
    updateMediaSession(false);
    if (c.resumeTimer) clearTimeout(c.resumeTimer);
    if (c.durationTimer) {
      clearInterval(c.durationTimer);
      c.durationTimer = null;
    }
    stopCallRecorder(true);
    stopPlayback();
    if (c.stream) {
      c.stream.getTracks().forEach((t) => t.stop());
      c.stream = null;
    }
    if (c.audioCtx) {
      try { c.audioCtx.close()?.catch?.(()=>{}); } catch {}
      c.audioCtx = null;
      c.analyser = null;
    }
    if (c.wakeLock) {
      try { c.wakeLock.release()?.catch?.(()=>{}); } catch {}
      c.wakeLock = null;
    }
    if (els.callDialog.open) els.callDialog.close();
    updateCallHeaderBadge();
  }

  // ── Live Screen & Trackpad ─────────────────────────────────────────────────
  function renderScreenFrame(msg) {
    if (!msg?.base64) return;
    els.screenImg.src = `data:${msg.mimeType || 'image/jpeg'};base64,${msg.base64}`;
    els.screenImg.hidden = false;
    els.screenPlaceholder.hidden = true;
    els.screenFps.textContent = msg.fps
      ? `${msg.fps} FPS`
      : (msg.width && msg.height ? `${msg.width}x${msg.height}` : 'Ready');
  }

  function showTapRipple(clientX, clientY) {
    const stageRect = els.screenStage.getBoundingClientRect();
    els.tapRipple.style.left = `${clientX - stageRect.left}px`;
    els.tapRipple.style.top = `${clientY - stageRect.top}px`;
    els.tapRipple.hidden = false;
    els.tapRipple.classList.remove('tap-ripple');
    void els.tapRipple.offsetWidth;
    els.tapRipple.classList.add('tap-ripple');
  }

  function startScreenStream() {
    state.streamingScreen = true;
    els.btnScreenStream.setAttribute('aria-pressed', 'true');
    els.btnScreenStream.textContent = 'Pause Live';
    sendWs({ type: 'screen_stream_start', quality: els.screenQuality.value });
  }

  function stopScreenStream(silent = false) {
    state.streamingScreen = false;
    els.btnScreenStream.setAttribute('aria-pressed', 'false');
    els.btnScreenStream.textContent = 'Live Stream';
    if (!silent) sendWs({ type: 'screen_stream_stop' });
    els.screenFps.textContent = 'Paused';
  }

  // ── Full PC Control Tab Sync ───────────────────────────────────────────────
  function setPcFeedback(msg) { els.pcActionFeedback.textContent = msg || ''; }

  async function refreshStats() {
    const res = await requestPcAction('get_status', {});
    const s = res?.stats;
    if (!s) return;
    els.statCpu.textContent = `${s.cpuLoadPercent ?? '--'}%`;
    els.statRam.textContent = `${s.ramUsedGb ?? '--'} / ${s.ramTotalGb ?? '--'} GB`;
    els.statBat.textContent = s.batteryPercent != null ? `${s.batteryPercent}%${s.isCharging ? ' (Charging)' : ''}` : 'AC Power';
    els.statApp.textContent = s.activeApp || 'Desktop';
  }

  async function refreshWindows() {
    const res = await requestPcAction('list_windows', {});
    const frag = document.createDocumentFragment();
    const list = Array.isArray(res?.windows) ? res.windows.slice(0, 14) : [];
    if (!list.length) {
      const li = document.createElement('li');
      li.className = 'muted-copy';
      li.textContent = res?.error || 'No open windows found.';
      frag.appendChild(li);
    } else {
      for (const w of list) {
        const li = document.createElement('li');
        li.className = 'list-item';
        const info = document.createElement('div');
        info.className = 'list-item-main';
        const title = document.createElement('p');
        title.className = 'file-name';
        title.textContent = String(w.title || w.process || 'Window');
        const sub = document.createElement('p');
        sub.className = 'file-sub';
        sub.textContent = `${w.process || ''} · PID ${w.pid || ''}`;
        info.append(title, sub);

        const acts = document.createElement('div');
        acts.className = 'item-actions';
        for (const [label, action, cls] of [
          ['Focus', 'focus_window', 'btn-secondary btn-compact'],
          ['Min', 'minimize_window', 'btn-secondary btn-compact'],
          ['Left', 'snap_left', 'btn-secondary btn-compact'],
          ['Right', 'snap_right', 'btn-secondary btn-compact'],
          ['Close', 'close_window', 'btn-danger btn-compact'],
        ]) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = cls;
          btn.textContent = label;
          btn.addEventListener('click', async () => {
            const r = await requestPcAction(action, { pid: w.pid, query: w.title || '' });
            setPcFeedback(r?.ok ? `${label}: ${w.process || 'done'}` : (r?.error || 'Action failed'));
            if (action === 'close_window') refreshWindows();
          });
          acts.appendChild(btn);
        }
        li.append(info, acts);
        frag.appendChild(li);
      }
    }
    els.windowsList.replaceChildren(frag);
  }

  async function refreshProcesses() {
    const res = await requestPcAction('list_processes', {});
    const frag = document.createDocumentFragment();
    const list = Array.isArray(res?.processes) ? res.processes.slice(0, 15) : [];
    els.processesCount.textContent = String(list.length);
    if (!list.length) {
      const li = document.createElement('li');
      li.className = 'muted-copy';
      li.textContent = res?.error || 'No process data available.';
      frag.appendChild(li);
    } else {
      for (const p of list) {
        const li = document.createElement('li');
        li.className = 'list-item';
        const info = document.createElement('div');
        info.className = 'list-item-main';
        const name = document.createElement('p');
        name.className = 'file-name';
        name.textContent = String(p.ProcessName || 'process');
        const sub = document.createElement('p');
        sub.className = 'file-sub';
        sub.textContent = `PID ${p.Id || ''} · ${p.MemMB ?? 0} MB`;
        info.append(name, sub);

        const killBtn = document.createElement('button');
        killBtn.type = 'button';
        killBtn.className = 'btn-danger btn-compact';
        killBtn.textContent = 'End Task';
        killBtn.addEventListener('click', async () => {
          const ok = await askConfirm('End Laptop Process', `Force close ${p.ProcessName} (PID ${p.Id})? Unsaved work in that app may be lost.`, 'End Task');
          if (!ok) return;
          const r = await requestPcAction('kill_process', { pid: p.Id, name: p.ProcessName });
          setPcFeedback(r?.ok ? `Closed ${p.ProcessName}` : (r?.error || 'Could not stop process'));
          refreshProcesses();
        });
        li.append(info, killBtn);
        frag.appendChild(li);
      }
    }
    els.processesList.replaceChildren(frag);
  }

  function setControlError(target, text = '') {
    target.textContent = text;
    target.hidden = !text;
    if (text && target.getClientRects().length) target.scrollIntoView({ block: 'nearest' });
  }

  function bindDraftForm(form, input, error, action, payload) {
    const submit = form.querySelector('button[type="submit"]');
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const draft = input.value;
      if (!draft.trim() || submit.disabled) return;
      submit.disabled = true;
      setControlError(error);
      try {
        const result = await requestPcAction(action, payload(draft.trim()));
        if (!result?.ok) {
          setControlError(error, result?.error || 'Save failed. Draft retained.');
          return;
        }
        if (input.value === draft) input.value = '';
        refreshOrg();
      } finally {
        submit.disabled = false;
      }
    });
  }

  async function refreshOrg() {
    const [ntRes, remRes] = await Promise.all([
      requestPcAction('get_notes_tasks', {}),
      requestPcAction('get_reminders', {}),
    ]);

    if (!ntRes?.ok || !remRes?.ok) {
      setControlError(els.orgError, ntRes?.error || remRes?.error || 'Refresh failed. Showing previous items.');
      return;
    }
    setControlError(els.orgError);
    const nFrag = document.createDocumentFragment();
    const notes = Array.isArray(ntRes?.notes) ? ntRes.notes.slice(0, 15) : [];
    if (!notes.length) {
      const li = document.createElement('li');
      li.className = 'muted-copy';
      li.textContent = 'No notes yet.';
      nFrag.appendChild(li);
    } else {
      for (const note of notes) {
        const li = document.createElement('li');
        li.className = 'list-item';
        const span = document.createElement('span');
        span.className = 'list-item-main';
        span.textContent = note.body || note.content || note.title || '';
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'btn-secondary btn-compact';
        del.textContent = 'Delete';
        del.addEventListener('click', async () => {
          await requestPcAction('delete_note', { id: note.id });
          refreshOrg();
        });
        li.append(span, del);
        nFrag.appendChild(li);
      }
    }
    els.notesList.replaceChildren(nFrag);

    const tFrag = document.createDocumentFragment();
    const tasks = Array.isArray(ntRes?.tasks) ? ntRes.tasks.slice(0, 20) : [];
    if (!tasks.length) {
      const li = document.createElement('li');
      li.className = 'muted-copy';
      li.textContent = 'No tasks synced yet.';
      tFrag.appendChild(li);
    } else {
      for (const task of tasks) {
        const li = document.createElement('li');
        li.className = 'list-item';
        const span = document.createElement('span');
        span.className = 'list-item-main';
        const done = task.status === 'done' || task.completed === true;
        span.textContent = `${done ? '[Done] ' : ''}${task.title || task.text || ''}`;
        const acts = document.createElement('div');
        acts.className = 'item-actions';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn-secondary btn-compact';
        btn.textContent = done ? 'Reopen' : 'Done';
        btn.addEventListener('click', async () => {
          const result = await requestPcAction('toggle_task', { id: task.id, completed: !done });
          if (!result?.ok) { setControlError(els.orgError, result?.error || 'Task update failed'); return; }
          refreshOrg();
        });
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn-danger btn-compact';
        delBtn.textContent = 'Del';
        delBtn.addEventListener('click', async () => {
          await requestPcAction('delete_task', { id: task.id });
          refreshOrg();
        });
        acts.append(btn, delBtn);
        li.append(span, acts);
        tFrag.appendChild(li);
      }
    }
    els.tasksList.replaceChildren(tFrag);

    const rFrag = document.createDocumentFragment();
    const reminders = Array.isArray(remRes?.reminders) ? remRes.reminders.slice(0, 15) : [];
    if (!reminders.length) {
      const li = document.createElement('li');
      li.className = 'muted-copy';
      li.textContent = 'No active reminders.';
      rFrag.appendChild(li);
    } else {
      for (const rem of reminders) {
        const li = document.createElement('li');
        li.className = 'list-item';
        const span = document.createElement('span');
        span.className = 'list-item-main';
        const dueStr = rem.dueAt ? ` (${new Date(rem.dueAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})` : '';
        span.textContent = `${rem.title || rem.message || 'Reminder'}${dueStr}`;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn-secondary btn-compact';
        btn.textContent = 'Cancel';
        btn.addEventListener('click', async () => {
          await requestPcAction('cancel_reminder', { id: rem.id });
          refreshOrg();
        });
        li.append(span, btn);
        rFrag.appendChild(li);
      }
    }
    els.remindersList.replaceChildren(rFrag);
  }

  function renderFilesList() {
    const query = String(els.inputFilesSearch?.value || '').trim().toLowerCase();
    const allFiles = Array.isArray(state.sharedFilesCache) ? state.sharedFilesCache : [];
    const files = query
      ? allFiles.filter((f) => `${f.name || ''} ${f.folder || ''}`.toLowerCase().includes(query))
      : allFiles;
    const frag = document.createDocumentFragment();
    if (!files.length) {
      const li = document.createElement('li');
      li.className = 'muted-copy';
      li.textContent = query
        ? `No files matching "${query}".`
        : 'No shared files yet. Upload a file above to send it straight to your laptop.';
      frag.appendChild(li);
    } else {
      for (const f of files) {
        const li = document.createElement('li');
        li.className = 'file-item';
        const meta = document.createElement('div');
        meta.className = 'file-meta';
        const name = document.createElement('p');
        name.className = 'file-name';
        name.textContent = f.name;
        const sub = document.createElement('p');
        sub.className = 'file-sub';
        sub.textContent = `${Math.max(1, Math.round((f.size || 0) / 1024))} KB · ${f.folder || 'Shared'}`;
        meta.append(name, sub);

        const actions = document.createElement('div');
        actions.className = 'item-actions';

        const dlBtn = document.createElement('button');
        dlBtn.type = 'button';
        dlBtn.className = 'btn-secondary btn-compact';
        dlBtn.textContent = 'Download';
        dlBtn.addEventListener('click', () => downloadSharedFile(f.path, f.name, dlBtn));

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn-danger btn-compact';
        delBtn.textContent = 'Remove';
        delBtn.setAttribute('aria-label', `Remove ${f.name}`);
        delBtn.addEventListener('click', () => removeSharedFile(f.path, f.name, delBtn));

        actions.append(dlBtn, delBtn);
        li.append(meta, actions);
        frag.appendChild(li);
      }
    }
    els.filesList.replaceChildren(frag);
  }

  async function refreshFiles() {
    setFilesStatus('Loading laptop shared files...');
    const res = await requestPcAction('list_files', { folder: 'shared' });
    if (!res?.ok) {
      setFilesStatus(res?.error || 'Could not list shared files.');
      return;
    }
    setFilesStatus(res.sharedDir ? `Folder: ${res.sharedDir}` : 'Laptop shared folder ready.');
    state.sharedFilesCache = Array.isArray(res.files) ? res.files : [];
    renderFilesList();
  }

  async function removeSharedFile(filePath, fileName, btn) {
    const ok = await askConfirm('Remove File', `Remove "${fileName}" from shared laptop files?`, 'Remove');
    if (!ok) return;
    btn.disabled = true;
    btn.textContent = '...';
    const res = await requestPcAction('delete_file', { path: filePath });
    if (res?.ok) {
      setFilesStatus(res.unlinked ? `Removed ${fileName}.` : `Unshared ${fileName} from mobile list.`, { autoHideMs: 5000 });
      refreshFiles();
    } else {
      btn.disabled = false;
      btn.textContent = 'Remove';
      setFilesStatus(res?.error || 'Could not remove file.');
    }
  }

  async function downloadSharedFile(filePath, fileName, btn) {
    const prev = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Saving...';
    try {
      const res = await apiFetch(`/api/files/download?path=${encodeURIComponent(filePath)}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName || 'download';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch (err) {
      setFilesStatus(`Download failed: ${err?.message || 'Check session'}`);
    } finally {
      btn.disabled = false;
      btn.textContent = prev;
    }
  }

  function clearSelectedFileInput() {
    els.inputFileUpload.value = '';
    els.btnClearFilePick.hidden = true;
  }

  async function uploadFileToLaptop(file, { fromChat = false } = {}) {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setFilesStatus('File exceeds 10 MB upload limit.');
      if (fromChat) setTalkStatus('File exceeds 10 MB upload limit.', { autoHideMs: 5000 });
      return;
    }

    const quiet = Boolean(state.cfg.uploadQuiet);
    if (quiet && state.wsAuthed) {
      els.uploadProgressWrap.hidden = false;
      els.uploadProgress.value = 35;
      els.uploadProgressLabel.textContent = `Uploading ${file.name}...`;
      els.btnUploadFile.disabled = true;
      try {
        const base64 = await blobToBase64(file);
        els.uploadProgress.value = 75;
        const res = await requestPcAction('upload_file', { name: file.name, base64, silent: true });
        els.uploadProgress.value = 100;
        if (res?.ok) {
          clearSelectedFileInput();
          const note = `Sent silently to laptop: ${res.name} (${res.folder})`;
          setFilesStatus(note, { autoHideMs: 6000 });
          if (fromChat) setTalkStatus(note, { autoHideMs: 6000 });
          refreshFiles();
        } else {
          const errMsg = res?.error || 'Upload failed';
          setFilesStatus(errMsg);
          if (fromChat) setTalkStatus(errMsg, { autoHideMs: 6000 });
        }
      } catch (err) {
        const errMsg = err?.message || 'File upload failed.';
        setFilesStatus(errMsg);
        if (fromChat) setTalkStatus(errMsg, { autoHideMs: 6000 });
      } finally {
        els.btnUploadFile.disabled = false;
        els.uploadProgressWrap.hidden = true;
      }
      return;
    }

    els.uploadProgressWrap.hidden = false;
    els.uploadProgress.value = 0;
    els.uploadProgressLabel.textContent = `Uploading ${file.name}...`;
    els.btnUploadFile.disabled = true;

    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${apiBaseUrl()}/api/files/upload`);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name));
    xhr.setRequestHeader('X-Jasmine-Token', state.cfg.token || '');
    xhr.setRequestHeader('X-Jasmine-Device', state.cfg.deviceId || '');
    xhr.setRequestHeader('X-Jasmine-Session', state.cfg.deviceSession || '');

    xhr.upload.addEventListener('progress', (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        els.uploadProgress.value = Math.round((ev.loaded / ev.total) * 100);
      }
    });

    xhr.addEventListener('load', () => {
      els.btnUploadFile.disabled = false;
      els.uploadProgressWrap.hidden = true;
      try {
        const res = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300 && res.ok) {
          const okMsg = `Sent to laptop: ${res.name} (${res.folder})`;
          setFilesStatus(okMsg, { autoHideMs: 6000 });
          if (fromChat) setTalkStatus(okMsg, { autoHideMs: 6000 });
          clearSelectedFileInput();
          refreshFiles();
        } else {
          const errMsg = res.error || `Upload failed (${xhr.status})`;
          setFilesStatus(errMsg);
          if (fromChat) setTalkStatus(errMsg, { autoHideMs: 6000 });
        }
      } catch {
        setFilesStatus(`Upload failed (${xhr.status})`);
      }
    });

    xhr.addEventListener('error', () => {
      els.btnUploadFile.disabled = false;
      els.uploadProgressWrap.hidden = true;
      setFilesStatus('Network error during file upload.');
      if (fromChat) setTalkStatus('Network error during file upload.', { autoHideMs: 5000 });
    });

    xhr.send(file);
  }

  function askConfirm(title, body, okLabel = 'Confirm') {
    return new Promise((resolve) => {
      els.confirmTitle.textContent = title;
      els.confirmBody.textContent = body;
      els.confirmOk.textContent = okLabel;
      els.confirmDialog.returnValue = '';
      const onClose = () => {
        els.confirmDialog.removeEventListener('close', onClose);
        const val = els.confirmDialog.returnValue;
        els.confirmDialog.returnValue = '';
        resolve(val === 'confirm');
      };
      els.confirmDialog.addEventListener('close', onClose);
      els.confirmDialog.showModal();
    });
  }

  function activateTab(tabBtn) {
    const targetId = tabBtn.getAttribute('aria-controls');
    for (const t of els.tabs) {
      const selected = t === tabBtn;
      t.setAttribute('aria-selected', selected ? 'true' : 'false');
      t.tabIndex = selected ? 0 : -1;
    }
    for (const p of els.panels) p.hidden = p.id !== targetId;
    if (targetId !== 'panel-screen' && state.streamingScreen) stopScreenStream();
    if (targetId === 'panel-screen' && state.wsAuthed && els.screenImg.hidden && !state.streamingScreen) {
      requestPcAction('screenshot', { quality: els.screenQuality.value }).then((res) => {
        if (res?.base64) renderScreenFrame(res);
      });
    }
    if (targetId === 'panel-control' && state.wsAuthed) {
      refreshStats();
      refreshWindows();
      refreshProcesses();
      refreshOrg();
    }
    if (targetId === 'panel-files' && state.wsAuthed) refreshFiles();
  }

  function initTabs() {
    els.tabs.forEach((tab, index) => {
      tab.addEventListener('click', () => activateTab(tab));
      tab.addEventListener('keydown', (e) => {
        let next = -1;
        if (e.key === 'ArrowRight') next = (index + 1) % els.tabs.length;
        else if (e.key === 'ArrowLeft') next = (index - 1 + els.tabs.length) % els.tabs.length;
        else if (e.key === 'Home') next = 0;
        else if (e.key === 'End') next = els.tabs.length - 1;
        if (next >= 0) {
          e.preventDefault();
          els.tabs[next].focus();
          activateTab(els.tabs[next]);
        }
      });
    });
  }

  function initClosedByFallback() {
    if ('closedBy' in HTMLDialogElement.prototype) return;
    const outside = (e, d) => {
      const r = d.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    for (const dlg of [els.confirmDialog, els.workspaceDialog].filter(Boolean)) {
      let pressedOutside = false;
      dlg.addEventListener('pointerdown', (e) => { pressedOutside = outside(e, dlg); });
      dlg.addEventListener('pointerup', (e) => {
        if (pressedOutside && outside(e, dlg)) dlg.close();
      });
    }
  }

  async function handlePhotoSelected(fileInput) {
    try { els.attachPopover.hidePopover?.(); } catch {}
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      state.pendingDoc = null;
      state.pendingPhoto = await resizeImageToBase64(file);
      els.pendingPhotoPreview.hidden = false;
      els.pendingPhotoPreview.src = state.pendingPhoto.dataUrl;
      els.pendingPhotoLabel.textContent = file.name || 'Photo ready';
      els.pendingPhotoBar.hidden = false;
    } catch (err) {
      setTalkStatus(err?.message || 'Could not process image.');
    } finally {
      fileInput.value = '';
    }
  }

  async function handleDocSelected(fileInput) {
    try { els.attachPopover.hidePopover?.(); } catch {}
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setTalkStatus('Please pick a PDF or text file under 5 MB to read in chat.', { autoHideMs: 5000 });
      return;
    }
    try {
      const base64 = await blobToBase64(file);
      state.pendingPhoto = null;
      state.pendingDoc = {
        name: file.name || 'document.txt',
        mimeType: file.type || 'application/octet-stream',
        base64,
        size: file.size,
      };
      els.pendingPhotoPreview.hidden = true;
      const kb = Math.max(1, Math.round(file.size / 1024));
      els.pendingPhotoLabel.textContent = `📄 ${state.pendingDoc.name} (${kb} KB)`;
      els.pendingPhotoBar.hidden = false;
      els.chatInput.placeholder = `Ask Jasmine about ${state.pendingDoc.name}...`;
      els.chatInput.focus();
    } catch (err) {
      setTalkStatus(err?.message || 'Could not attach document.');
    }
  }

  function autoSizeChatInput() {
    els.chatInput.style.height = 'auto';
    els.chatInput.style.height = `${Math.min(110, Math.max(40, els.chatInput.scrollHeight))}px`;
  }

  function setScreenFullscreenUi(active) {
    els.btnScreenFullscreen.setAttribute('aria-pressed', active ? 'true' : 'false');
    els.btnScreenFullscreen.textContent = active ? 'Exit FS' : 'Fullscreen';
    els.btnScreenExitFs.hidden = !active;
    if (!active) els.screenViewport.classList.remove('screen-fullscreen-fallback');
  }

  async function toggleScreenFullscreen() {
    const isNativeFs = document.fullscreenElement === els.screenViewport;
    const isFallbackFs = els.screenViewport.classList.contains('screen-fullscreen-fallback');
    if (isNativeFs) {
      try { await document.exitFullscreen(); } catch {}
      setScreenFullscreenUi(false);
      return;
    }
    if (isFallbackFs) {
      setScreenFullscreenUi(false);
      return;
    }
    if (els.screenViewport.requestFullscreen) {
      try {
        await els.screenViewport.requestFullscreen();
        setScreenFullscreenUi(true);
        return;
      } catch {}
    }
    els.screenViewport.classList.add('screen-fullscreen-fallback');
    setScreenFullscreenUi(true);
  }

  function sendChatText(rawText) {
    const text = String(rawText || '').trim();
    const photo = state.pendingPhoto;
    const doc = state.pendingDoc;
    if (!text && !photo && !doc) return;
    const turnId = `m_${randomHex(6)}`;
    const msgPayload = {
      type: 'chat',
      chatId: state.workspace?.activeChatId,
      id: turnId,
      text,
      model: state.cfg.preferredModel || '',
      wantAudio: state.cfg.autoSpeak !== false,
    };
    if (photo) {
      msgPayload.imageBase64 = photo.base64;
      msgPayload.imageMimeType = photo.mimeType;
    }
    if (doc) {
      msgPayload.documentBase64 = doc.base64;
      msgPayload.documentName = doc.name;
      msgPayload.documentMimeType = doc.mimeType;
    }
    if (!sendWs(msgPayload)) {
      setTalkStatus('Offline — wait for reconnection and try again.');
      return;
    }
    appendLocalMessage({
      id: turnId,
      role: 'user',
      text: doc
        ? `📄 [${doc.name}] ${text || 'Summarize this file'}`
        : (text || 'Sent a photo'),
      imagePreviewUrl: photo?.dataUrl || '',
      at: Date.now(),
    });
    els.chatInput.value = '';
    els.chatInput.placeholder = 'Ask Jasmine...';
    autoSizeChatInput();
    state.pendingPhoto = null;
    state.pendingDoc = null;
    els.pendingPhotoPreview.hidden = false;
    els.pendingPhotoBar.hidden = true;
    setTalkStatus('Sent to laptop Jasmine...');
  }

  const PROJECT_COLOR_HEX = {
    cyan: '#56dbea',
    violet: '#b393ff',
    amber: '#ffc266',
    green: '#69e9a2',
    rose: '#f69dbf',
  };

  function appendInlineRich(parent, line) {
    const tokenRe = /(\*\*[^*]+\*\*|`[^`]+`)/g;
    let last = 0;
    let match;
    while ((match = tokenRe.exec(line)) !== null) {
      if (match.index > last) parent.appendChild(document.createTextNode(line.slice(last, match.index)));
      const tok = match[0];
      if (tok.startsWith('**') && tok.endsWith('**')) {
        const strong = document.createElement('strong');
        strong.textContent = tok.slice(2, -2);
        parent.appendChild(strong);
      } else if (tok.startsWith('`') && tok.endsWith('`')) {
        const code = document.createElement('code');
        code.className = 'msg-inline-code';
        code.textContent = tok.slice(1, -1);
        parent.appendChild(code);
      }
      last = match.index + tok.length;
    }
    if (last < line.length) parent.appendChild(document.createTextNode(line.slice(last)));
  }

  function renderRichMessageText(container, raw) {
    const text = String(raw || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const wrap = document.createElement('div');
    wrap.className = 'msg-rich';
    const parts = text.split(/(```[\s\S]*?```)/g);
    for (const part of parts) {
      if (!part) continue;
      if (part.startsWith('```') && part.endsWith('```')) {
        const inner = part.slice(3, -3);
        const nl = inner.indexOf('\n');
        const lang = nl >= 0 ? inner.slice(0, nl).trim().slice(0, 24) : '';
        const codeText = (nl >= 0 ? inner.slice(nl + 1) : inner).replace(/\n$/, '');
        const box = document.createElement('div');
        box.className = 'msg-code-block';
        const head = document.createElement('div');
        head.className = 'msg-code-head';
        const langSpan = document.createElement('span');
        langSpan.textContent = lang || 'code';
        const copyCodeBtn = document.createElement('button');
        copyCodeBtn.type = 'button';
        copyCodeBtn.className = 'btn-secondary btn-compact';
        copyCodeBtn.textContent = 'Copy';
        copyCodeBtn.addEventListener('click', async () => {
          try {
            await navigator.clipboard?.writeText?.(codeText);
            copyCodeBtn.textContent = 'Copied';
            setTimeout(() => { copyCodeBtn.textContent = 'Copy'; }, 1500);
          } catch {}
        });
        head.append(langSpan, copyCodeBtn);
        const pre = document.createElement('pre');
        pre.className = 'msg-code-pre';
        pre.textContent = codeText;
        box.append(head, pre);
        wrap.appendChild(box);
        continue;
      }
      const lines = part.split('\n');
      let ul = null;
      const flushList = () => { if (ul) { wrap.appendChild(ul); ul = null; } };
      for (const line of lines) {
        const bullet = line.match(/^\s*[-*•]\s+(.*)$/);
        if (bullet) {
          if (!ul) ul = document.createElement('ul');
          const li = document.createElement('li');
          appendInlineRich(li, bullet[1]);
          ul.appendChild(li);
        } else {
          flushList();
          if (line.trim()) {
            const p = document.createElement('p');
            appendInlineRich(p, line);
            wrap.appendChild(p);
          }
        }
      }
      flushList();
    }
    if (!wrap.childNodes.length) {
      container.textContent = text;
    } else {
      container.replaceChildren(wrap);
    }
  }

  function applyWorkspaceSnapshot(wsData) {
    if (!wsData?.ok || wsData.revision < state.workspace?.revision) return false;
    if (state.workspace?.activeChatId !== wsData.activeChatId || state.workspace?.revision !== wsData.revision) {
      if (state.call.active || state.call.starting) endVoiceCall();
      stopPlayback();
      clearAudioCache();
      state.localMessages = [];
      renderChatFeed();
    }
    state.workspace = wsData;
    const proj = wsData.activeProject;
    const title = wsData.activeChatTitle || 'Synced Chat';
    if (els.workspaceDot) {
      els.workspaceDot.style.background = proj ? (PROJECT_COLOR_HEX[proj.color] || PROJECT_COLOR_HEX.cyan) : PROJECT_COLOR_HEX.cyan;
    }
    if (els.workspaceLabel) {
      els.workspaceLabel.textContent = proj ? `${proj.name} · ${title}` : title;
    }
    renderWorkspaceDialog();
    return true;
  }

  async function refreshWorkspaceMeta() {
    if (!state.wsAuthed) return;
    const res = await requestPcAction('list_workspace', {});
    if (res?.ok) {
      if (state.workspace?.activeChatId !== res.activeChatId) sendWs({type:'get_history'});
      applyWorkspaceSnapshot(res);
    }
  }

  async function switchMobileWorkspaceChat(chatId) {
    if (!chatId) return;
    setTalkStatus('Switching chat…');
    const res = await requestPcAction('switch_chat', { chatId });
    if (!res?.ok) {
      setTalkStatus(res?.error || 'Could not switch chat.', { autoHideMs: 3000 });
      return;
    }
    if (res.workspace && !applyWorkspaceSnapshot(res.workspace)) return;
    state.localMessages = [];
    if (Array.isArray(res.messages)) mergeSyncedHistory(res.messages);
    els.workspaceDialog?.close?.();
    const label = res.workspace?.activeProject
      ? `Switched to ${res.workspace.activeProject.name} · ${res.workspace.activeChatTitle}`
      : `Switched to ${res.workspace?.activeChatTitle || 'chat'}`;
    setTalkStatus(label, { autoHideMs: 2600 });
  }

  async function startMobileNewChat(projectId = '') {
    setTalkStatus('Creating new chat…');
    const res = await requestPcAction('new_chat', projectId ? { projectId } : {});
    if (!res?.ok) {
      setTalkStatus(res?.error || 'Could not create new chat.', { autoHideMs: 3000 });
      return;
    }
    if (res.workspace && !applyWorkspaceSnapshot(res.workspace)) return;
    state.localMessages = [];
    mergeSyncedHistory([]);
    els.workspaceDialog?.close?.();
    setTalkStatus(
      res.workspace?.activeProject
        ? `New chat ready in ${res.workspace.activeProject.name}`
        : 'New chat ready on laptop',
      { autoHideMs: 2600 },
    );
  }

  function renderWorkspaceDialog() {
    if (!els.workspaceProjectsList || !els.workspaceChatsList) return;
    const ws = state.workspace;
    const projects = Array.isArray(ws?.projects) ? ws.projects : [];
    const chats = Array.isArray(ws?.chats) ? ws.chats : [];

    const pFrag = document.createDocumentFragment();
    if (!projects.length) {
      const empty = document.createElement('p');
      empty.className = 'ws-empty';
      empty.textContent = 'No Desktop projects yet — create one in Jasmine Desktop sidebar.';
      pFrag.appendChild(empty);
    } else {
      for (const proj of projects) {
        const row = document.createElement('div');
        row.className = 'ws-row' + (ws?.activeProject?.id === proj.id ? ' active' : '');
        const main = document.createElement('div');
        main.className = 'ws-row-main';
        const title = document.createElement('div');
        title.className = 'ws-row-title';
        const dot = document.createElement('span');
        dot.className = 'ws-dot';
        dot.style.background = PROJECT_COLOR_HEX[proj.color] || PROJECT_COLOR_HEX.cyan;
        const nameSpan = document.createElement('span');
        nameSpan.textContent = proj.name;
        title.append(dot, nameSpan);
        const sub = document.createElement('div');
        sub.className = 'ws-row-sub';
        const metaBits = [`${proj.chatCount || 0} chats`];
        if (proj.hasInstructions) metaBits.push('✦ Instructions');
        if (proj.fileCount) metaBits.push(`${proj.fileCount} files`);
        sub.textContent = metaBits.join(' · ');
        main.append(title, sub);
        const addBtn = document.createElement('button');
        addBtn.type = 'button';
        addBtn.className = 'btn-secondary btn-compact';
        addBtn.textContent = '+ Chat';
        addBtn.addEventListener('click', () => startMobileNewChat(proj.id));
        row.append(main, addBtn);
        pFrag.appendChild(row);
      }
    }
    els.workspaceProjectsList.replaceChildren(pFrag);

    const cFrag = document.createDocumentFragment();
    if (!chats.length) {
      const empty = document.createElement('p');
      empty.className = 'ws-empty';
      empty.textContent = 'No synced chats found.';
      cFrag.appendChild(empty);
    } else {
      for (const chat of chats) {
        const row = document.createElement('div');
        row.className = 'ws-row' + (ws?.activeChatId === chat.id ? ' active' : '');
        const main = document.createElement('button');
        main.type = 'button';
        main.className = 'ws-row-main';
        const title = document.createElement('div');
        title.className = 'ws-row-title';
        if (chat.projectColor) {
          const dot = document.createElement('span');
          dot.className = 'ws-dot';
          dot.style.background = PROJECT_COLOR_HEX[chat.projectColor] || PROJECT_COLOR_HEX.cyan;
          title.appendChild(dot);
        }
        const nameSpan = document.createElement('span');
        nameSpan.textContent = (chat.pinned ? '◆ ' : '') + chat.title;
        title.appendChild(nameSpan);
        const sub = document.createElement('div');
        sub.className = 'ws-row-sub';
        const parts = [];
        if (chat.projectName) parts.push(chat.projectName);
        parts.push(`${chat.messageCount || 0} msgs`);
        if (chat.updatedAt) parts.push(new Date(chat.updatedAt).toLocaleDateString([], { month: 'short', day: 'numeric' }));
        sub.textContent = parts.join(' · ');
        main.append(title, sub);
        main.addEventListener('click', () => switchMobileWorkspaceChat(chat.id));
        row.appendChild(main);
        cFrag.appendChild(row);
      }
    }
    els.workspaceChatsList.replaceChildren(cFrag);
  }

  function bindEvents() {
    initTabs();
    initClosedByFallback();

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      state.deferredInstallPrompt = e;
      els.btnInstall.hidden = false;
    });

    els.btnInstall.addEventListener('click', async () => {
      try { els.headerMenu.hidePopover?.(); } catch {}
      if (!state.deferredInstallPrompt) return;
      state.deferredInstallPrompt.prompt();
      try { await state.deferredInstallPrompt.userChoice; } catch {}
      state.deferredInstallPrompt = null;
      els.btnInstall.hidden = true;
    });

    els.btnSettings.addEventListener('click', () => {
      try { els.headerMenu.hidePopover?.(); } catch {}
      showConnectView();
    });

    els.btnBackWorkspace.addEventListener('click', () => {
      if (state.wsAuthed) showWorkspaceView();
    });

    els.btnReconnect.addEventListener('click', () => {
      state.reconnectAttempts = 0;
      connectWebSocket();
    });

    els.btnPairConnect.addEventListener('click', connectWebSocket);

    els.btnRegenCode.addEventListener('click', () => {
      state.pairingCode = generatePairingCode();
      els.pairingCodeDisplay.textContent = state.pairingCode;
      showConnectError('');
    });

    els.inputPairLink.addEventListener('input', () => {
      const parsed = decodePairString(els.inputPairLink.value);
      if (!parsed) return;
      if (parsed.serverUrl) els.inputServerUrl.value = parsed.serverUrl;
      if (parsed.token) els.inputToken.value = parsed.token;
      if (parsed.hostName) state.cfg.hostName = parsed.hostName;
      els.inputPairLink.value = '';
    });

    els.manualForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const token = els.inputToken.value.trim().toLowerCase();
      const serverUrl = els.inputServerUrl.value.trim() || window.location.origin;
      const deviceName = els.inputDeviceName.value.trim() || detectDeviceName();
      if (!/^[0-9a-f]{48}$/i.test(token)) {
        showConnectError('Token must be the 48-character hex code from Laptop Jasmine Remote.');
        return;
      }
      if (token !== state.cfg.token) {
        clearWorkspaceNotices();
        state.cfg.deviceSession = '';
        state.pairingCode = generatePairingCode();
      }
      state.cfg.token = token;
      state.cfg.serverUrl = serverUrl.replace(/\/+$/, '');
      state.cfg.deviceName = deviceName;
      saveConfig();
      syncSetupFields();
      connectWebSocket();
    });

    els.btnUnpair.addEventListener('click', async () => {
      const ok = await askConfirm('Forget This Phone', 'Remove saved pairing credentials from this browser? You will need to scan QR or enter the token to reconnect.', 'Forget');
      if (!ok) return;
      state.suppressAutoReconnect = true;
      if (state.call.active || state.call.starting) endVoiceCall();
      if (state.ws) { try { state.ws.close(1000); } catch {} }
      localStorage.removeItem(STORAGE_KEY);
      state.cfg = loadConfig();
      state.pairingCode = generatePairingCode();
      state.wsAuthed = false;
      clearAudioCache();
      state.localMessages = [];
      showConnectView();
      setStatus('offline', 'Unpaired');
    });

    els.selectModel.addEventListener('change', () => {
      state.cfg.preferredModel = els.selectModel.value;
      saveConfig();
    });

    els.selectVoice.addEventListener('change', () => {
      state.cfg.voiceChoice = els.selectVoice.value || 'auto';
      saveConfig();
      syncVoicePrefs();
    });

    els.selectVoiceEngine.addEventListener('change', () => {
      state.cfg.voiceEngine = els.selectVoiceEngine.value || 'auto';
      saveConfig();
      syncVoicePrefs();
    });

    els.btnDismissTalkStatus.addEventListener('click', () => setTalkStatus(''));
    els.btnDismissFilesStatus.addEventListener('click', () => setFilesStatus(''));

    els.btnSpeakToggle.addEventListener('click', () => {
      state.cfg.autoSpeak = state.cfg.autoSpeak === false;
      saveConfig();
      updateSpeakButton();
    });

    els.btnStopAudio.addEventListener('click', () => {
      stopPlayback();
      if (state.call.active && state.call.phase === 'speaking') scheduleNextCallListen(200);
    });

    els.btnClearChat.addEventListener('click', async () => {
      try { els.headerMenu.hidePopover?.(); } catch {}
      if (state.workspace?.activeChatId !== 'jasmine-mobile-bridge') {
        setTalkStatus('Clear is available only in Mobile Shared Thread.');
        return;
      }
      const ok = await askConfirm('Clear Conversation', 'Clear the synced Jasmine Mobile Bridge conversation history on laptop and phone?', 'Clear');
      if (!ok) return;
      sendWs({ type: 'clear_history', chatId:state.workspace?.activeChatId });
    });

    // Call Modal bindings
    els.btnHeaderCall.addEventListener('click', () => {
      if (state.call.active) {
        if (!els.callDialog.open) els.callDialog.showModal();
        updateCallHeaderBadge();
        return;
      }
      startVoiceCall();
    });
    els.btnCallMinimize.addEventListener('click', minimizeVoiceCall);
    els.btnCallEnd.addEventListener('click', endVoiceCall);
    els.callDialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      minimizeVoiceCall();
    });
    window.addEventListener('pagehide', () => {
      if (state.call.active || state.call.starting) endVoiceCall();
    });
    els.btnCallSendNow.addEventListener('click', () => {
      if (state.call.recorder?.state === 'recording') stopCallRecorder(false);
      else startCallTurn();
    });
    els.callOrb.addEventListener('click', () => {
      if (state.call.phase === 'speaking') {
        stopPlayback();
        scheduleNextCallListen(200);
      } else if (state.call.recorder?.state === 'recording') {
        stopCallRecorder(false);
      } else if (!state.call.muted) {
        startCallTurn();
      }
    });
    els.btnCallStopTts.addEventListener('click', () => {
      stopPlayback();
      scheduleNextCallListen(200);
    });
    els.btnCallMute.addEventListener('click', () => {
      state.call.muted = !state.call.muted;
      els.btnCallMute.setAttribute('aria-pressed', state.call.muted ? 'true' : 'false');
      els.btnCallMute.textContent = state.call.muted ? 'Unmute Mic' : 'Mute Mic';
      if (state.call.muted) {
        stopCallRecorder(true);
        setCallPhase('muted', 'Microphone muted');
      } else {
        startCallTurn();
      }
    });
    els.btnCallLoop.addEventListener('click', () => {
      state.call.handsFreeLoop = !state.call.handsFreeLoop;
      els.btnCallLoop.setAttribute('aria-pressed', state.call.handsFreeLoop ? 'true' : 'false');
      els.btnCallLoop.textContent = state.call.handsFreeLoop ? 'Auto-Listen: On' : 'Auto-Listen: Off';
    });

    els.btnCallPocket.addEventListener('click', () => setPocketMode(!state.call.pocketMode));
    els.btnPocketUnlock.addEventListener('click', () => {
      const now = Date.now();
      if (now - state.call.lastPocketTapAt < 700) {
        state.call.lastPocketTapAt = 0;
        setPocketMode(false);
      } else {
        state.call.lastPocketTapAt = now;
        els.btnPocketUnlock.textContent = 'Tap Once More to Unlock';
        setTimeout(() => {
          if (state.call.pocketMode) els.btnPocketUnlock.textContent = 'Double-Tap to Unlock';
        }, 750);
      }
    });

    document.querySelector('.quick-prompts').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-prompt]');
      if (btn) sendChatText(btn.dataset.prompt);
    });

    els.btnAttachGallery.addEventListener('click', () => els.inputGallery.click());
    els.btnAttachCamera.addEventListener('click', () => els.inputCamera.click());
    els.btnAttachDoc.addEventListener('click', () => {
      try { els.attachPopover.hidePopover?.(); } catch {}
      els.inputDocFile.click();
    });
    els.btnAttachFile.addEventListener('click', () => {
      try { els.attachPopover.hidePopover?.(); } catch {}
      els.inputChatFile.click();
    });
    els.inputGallery.addEventListener('change', () => handlePhotoSelected(els.inputGallery));
    els.inputCamera.addEventListener('change', () => handlePhotoSelected(els.inputCamera));
    els.inputDocFile.addEventListener('change', () => handleDocSelected(els.inputDocFile));
    els.inputChatFile.addEventListener('change', () => {
      const file = els.inputChatFile.files?.[0];
      els.inputChatFile.value = '';
      if (file) uploadFileToLaptop(file, { fromChat: true });
    });

    els.btnClearPhoto.addEventListener('click', () => {
      state.pendingPhoto = null;
      state.pendingDoc = null;
      els.pendingPhotoPreview.hidden = false;
      els.pendingPhotoBar.hidden = true;
      els.chatInput.placeholder = 'Ask Jasmine...';
    });

    els.btnMic.addEventListener('click', toggleMicRecording);
    els.btnMicCancel.addEventListener('click', () => {
      if (state.recorder && state.recorder.state === 'recording') {
        state.cancelMicRecord = true;
        state.recorder.stop();
      }
    });

    els.chatInput.addEventListener('input', autoSizeChatInput);
    els.chatInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !window.matchMedia('(pointer: coarse)').matches) {
        e.preventDefault();
        els.chatForm.requestSubmit();
      }
    });

    els.chatForm.addEventListener('submit', (e) => {
      e.preventDefault();
      sendChatText(els.chatInput.value);
    });

    // Screen Stream, Fullscreen, Zoom & Trackpad
    els.btnScreenFullscreen.addEventListener('click', toggleScreenFullscreen);
    els.btnScreenExitFs.addEventListener('click', toggleScreenFullscreen);
    document.addEventListener('fullscreenchange', () => {
      if (!document.fullscreenElement && !els.screenViewport.classList.contains('screen-fullscreen-fallback')) {
        setScreenFullscreenUi(false);
      }
    });
    els.btnScreenStream.addEventListener('click', () => {
      if (state.streamingScreen) stopScreenStream();
      else startScreenStream();
    });

    els.btnScreenOnce.addEventListener('click', async () => {
      const res = await requestPcAction('screenshot', { quality: els.screenQuality.value });
      if (res?.base64) renderScreenFrame(res);
    });

    els.screenQuality.addEventListener('change', () => {
      if (state.streamingScreen) sendWs({ type: 'screen_stream_config', quality: els.screenQuality.value });
    });

    els.screenZoom.addEventListener('change', () => {
      els.screenStage.style.setProperty('--screen-zoom', els.screenZoom.value || '1');
    });

    els.screenClickMode.addEventListener('change', () => {
      els.screenStage.dataset.trackpad = els.screenClickMode.value === 'trackpad' ? 'true' : 'false';
    });

    els.screenStage.addEventListener('pointerdown', (e) => {
      if (els.screenClickMode.value !== 'trackpad' || els.screenImg.hidden) return;
      state.trackpadActive = true;
      state.trackpadMoved = false;
      state.trackpadLastX = e.clientX;
      state.trackpadLastY = e.clientY;
    });

    els.screenStage.addEventListener('pointermove', (e) => {
      if (!state.trackpadActive || els.screenClickMode.value !== 'trackpad') return;
      const dx = Math.round((e.clientX - state.trackpadLastX) * 1.9);
      const dy = Math.round((e.clientY - state.trackpadLastY) * 1.9);
      if (Math.abs(dx) < 2 && Math.abs(dy) < 2) return;
      state.trackpadMoved = true;
      state.trackpadLastX = e.clientX;
      state.trackpadLastY = e.clientY;
      const now = Date.now();
      if (now - state.lastMoveSentAt < 45) return;
      state.lastMoveSentAt = now;
      sendWs({ type: 'pc_action', noAck: true, action: 'screen_rel_move', payload: { dx, dy } });
    });

    els.screenStage.addEventListener('pointerup', () => {
      if (!state.trackpadActive) return;
      state.trackpadActive = false;
      if (!state.trackpadMoved) {
        sendWs({ type: 'pc_action', noAck: true, action: 'screen_click', payload: { returnShot: !state.streamingScreen, quality: els.screenQuality.value } });
      }
    });

    els.screenStage.addEventListener('pointercancel', () => {
      state.trackpadActive = false;
      state.trackpadMoved = false;
    });

    els.screenStage.addEventListener('click', (e) => {
      if (els.screenImg.hidden || els.screenClickMode.value === 'trackpad') return;
      const rect = els.screenImg.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const natW = els.screenImg.naturalWidth || rect.width;
      const natH = els.screenImg.naturalHeight || rect.height;
      const scale = Math.min(rect.width / natW, rect.height / natH);
      const drawW = natW * scale;
      const drawH = natH * scale;
      const offsetX = rect.left + (rect.width - drawW) / 2;
      const offsetY = rect.top + (rect.height - drawH) / 2;
      const xNorm = Math.max(0, Math.min(1, (e.clientX - offsetX) / drawW));
      const yNorm = Math.max(0, Math.min(1, (e.clientY - offsetY) / drawH));
      showTapRipple(e.clientX, e.clientY);
      const action = els.screenClickMode.value || 'screen_click';
      sendWs({
        type: 'pc_action',
        noAck: true,
        action,
        payload: { xNorm, yNorm, returnShot: !state.streamingScreen, quality: els.screenQuality.value },
      });
    });

    els.remoteTypeForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = els.remoteTypeInput.value;
      if (!text) return;
      sendWs({ type: 'pc_action', noAck: true, action: 'screen_type', payload: { text } });
      els.remoteTypeInput.value = '';
    });

    document.querySelector('.quick-keys-grid').addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      if (btn.dataset.key) sendWs({ type: 'pc_action', noAck: true, action: 'screen_key', payload: { key: btn.dataset.key } });
      else if (btn.dataset.scroll) sendWs({ type: 'pc_action', noAck: true, action: 'screen_scroll', payload: { delta: Number(btn.dataset.scroll), xNorm: 0.5, yNorm: 0.5 } });
    });

    els.btnRefreshStats.addEventListener('click', refreshStats);
    els.btnRefreshWindows.addEventListener('click', refreshWindows);
    els.btnRefreshProcesses.addEventListener('click', refreshProcesses);
    els.btnRefreshOrg.addEventListener('click', refreshOrg);
    els.btnRefreshFiles.addEventListener('click', refreshFiles);

    document.querySelector('.apps-grid').addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-open-app]');
      if (!btn) return;
      const app = btn.dataset.openApp;
      const r = await requestPcAction('open_app', { app });
      setPcFeedback(r?.ok ? `Opened ${app}` : (r?.error || `Failed to open ${app}`));
    });

    document.querySelector('.action-grid').addEventListener('click', async (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      if (btn.dataset.pcAction) {
        const r = await requestPcAction(btn.dataset.pcAction, {});
        setPcFeedback(r?.ok ? `Ran ${btn.dataset.pcAction}` : (r?.error || 'Action failed'));
      } else if (btn.dataset.confirmAction) {
        const act = btn.dataset.confirmAction;
        const label = act === 'sleep_pc' ? 'Put Laptop to Sleep' : (act === 'shutdown_pc' ? 'Shutdown Laptop in 30s' : 'Lock Laptop Screen');
        const ok = await askConfirm(label, 'Your remote session will disconnect while the laptop locks, sleeps, or shuts down.', label);
        if (ok) {
          const r = await requestPcAction(act, {});
          setPcFeedback(r?.ok ? `${label} triggered` : (r?.error || 'Failed'));
        }
      }
    });

    els.openUrlForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const url = els.inputOpenUrl.value.trim();
      if (!url) return;
      const r = await requestPcAction('open_url', { url });
      setPcFeedback(r?.ok ? `Opened ${r.opened || url}` : (r?.error || 'Invalid URL'));
      els.inputOpenUrl.value = '';
    });

    els.runCommandForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const command = els.inputRunCommand.value.trim();
      if (!command) return;
      els.commandOutput.hidden = false;
      els.commandOutput.firstElementChild.textContent = 'Running...';
      const r = await requestPcAction('run_command', { command });
      els.commandOutput.firstElementChild.textContent = r?.ok
        ? (String(r.stdout || '').trim() || '(no stdout)')
        : `Error: ${r?.error || r?.stderr || 'Command blocked or failed'}`;
    });

    els.btnClipRead.addEventListener('click', async () => {
      const res = await requestPcAction('clipboard_get', {});
      if (typeof res?.text === 'string') {
        els.inputClipboard.value = res.text;
        try { await navigator.clipboard?.writeText?.(res.text); } catch {}
        setPcFeedback('Pulled clipboard from laptop.');
      }
    });

    els.clipboardForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const r = await requestPcAction('clipboard_set', { text: els.inputClipboard.value });
      setPcFeedback(r?.ok ? 'Sent clipboard to laptop.' : (r?.error || 'Clipboard push failed'));
    });

    bindDraftForm(els.addNoteForm, els.inputNewNote, els.noteError, 'add_note', text => ({ text }));
    bindDraftForm(els.addTaskForm, els.inputNewTask, els.taskError, 'add_task', text => ({ text }));
    bindDraftForm(els.addReminderForm, els.inputRemTitle, els.reminderError, 'add_reminder', title => ({
      title, message: title, delaySeconds: Number(els.selectRemDelay.value) || 300,
    }));

    els.inputFileUpload.addEventListener('change', () => {
      els.btnClearFilePick.hidden = !(els.inputFileUpload.files && els.inputFileUpload.files.length > 0);
    });

    els.btnClearFilePick.addEventListener('click', clearSelectedFileInput);

    els.chkUploadQuiet.addEventListener('change', () => {
      state.cfg.uploadQuiet = Boolean(els.chkUploadQuiet.checked);
      saveConfig();
    });

    els.inputFilesSearch.addEventListener('input', renderFilesList);
    els.btnAskPcFile.addEventListener('click', () => {
      const talkTab = document.getElementById('tab-talk');
      if (talkTab) activateTab(talkTab);
      els.chatInput.value = 'Laptop ke Desktop ya Downloads se file bhejo: ';
      autoSizeChatInput();
      els.chatInput.focus();
    });

    els.btnWorkspacePicker?.addEventListener('click', async () => {
      renderWorkspaceDialog();
      els.workspaceDialog?.showModal?.();
      await refreshWorkspaceMeta();
    });
    els.btnWorkspaceClose?.addEventListener('click', () => els.workspaceDialog?.close?.());
    els.btnWorkspaceRefresh?.addEventListener('click', refreshWorkspaceMeta);
    els.btnWorkspaceNewGeneral?.addEventListener('click', () => startMobileNewChat(''));
    els.btnMobileNewChat?.addEventListener('click', () => startMobileNewChat(state.workspace?.activeProject?.id || ''));

    els.uploadForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const file = els.inputFileUpload.files?.[0];
      if (file) uploadFileToLaptop(file);
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        if (state.cfg.token && state.cfg.deviceSession && !state.wsAuthed && !state.connecting) {
          connectWebSocket();
        }
        if (state.call.active && 'wakeLock' in navigator) {
          const session = state.call.session;
          navigator.wakeLock.request('screen').then((wl) => {
            if (session !== state.call.session || !state.call.active) return wl.release();
            state.call.wakeLock = wl;
          }).catch(() => {});
        }
      }
    });

    window.addEventListener('online', () => {
      if (state.cfg.token && state.cfg.deviceSession && !state.wsAuthed && !state.connecting) {
        state.reconnectAttempts = 0;
        connectWebSocket();
      }
    });
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator && (window.location.protocol === 'https:' || window.location.hostname === 'localhost')) {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
    }
    const isIos = /iPhone|iPad|iPod/i.test(navigator.userAgent || '');
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    if (isIos && !isStandalone) els.iosInstallTip.hidden = false;
  }

  function boot() {
    bindEvents();
    updateSpeakButton();
    registerServiceWorker();
    const fromHash = applyHashPairIfPresent();
    syncSetupFields();

    if (state.cfg.token && state.cfg.deviceSession) {
      showWorkspaceView();
      connectWebSocket();
    } else if (fromHash && state.cfg.token) {
      showConnectView();
      connectWebSocket();
    } else {
      showConnectView();
    }
  }

  boot();
})();
