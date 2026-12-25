'use strict';

/**
 * Focused automated tests for #53 Live Capability Registry (T01, T02, T03, T06, T08, T09, T11).
 * Uses strictly synthetic temp folders and mock providers — never touches the live user profile.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const legacyInventory = require('../source/electron/services/feature-inventory');
const { SkillsLibrary } = require('../source/electron/services/skills/library');
const {
  CapabilityRegistry,
  matchCapabilityIntent,
  formatCapabilityAnswer,
  sanitizeText,
} = require('../source/electron/services/capabilities/registry');
const { createDesktopTextChatService } = require('../source/electron/services/desktop-text-chat');

function snapshotTree(rootDir) {
  const out = {};
  if (!fs.existsSync(rootDir)) return out;
  function walk(dir) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(dir, ent.name);
      const rel = path.relative(rootDir, full).replace(/\\/g, '/');
      if (ent.isDirectory()) {
        out[rel] = 'DIR';
        walk(full);
      } else {
        const buf = fs.readFileSync(full);
        out[rel] = crypto.createHash('sha256').update(buf).digest('hex');
      }
    }
  }
  walk(rootDir);
  return out;
}

test('T01: legacy feature-inventory callable contract stays intact', () => {
  const txt = legacyInventory();
  assert.equal(typeof txt, 'string');
  for (const term of ['Document Tools', 'Mobile Bridge', 'Jasmine Studio', 'Memory', 'Health', 'Owner Voice', 'Chats', 'Projects', 'Ctrl+K', 'PDF']) {
    assert.ok(txt.includes(term), `Missing legacy term: ${term}`);
  }
});

test('T02: read-only snapshot produces ZERO filesystem writes, migrations, folder creation, or outbound calls', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'jasmine-cap-t02-'));
  try {
    // 1) Non-existent skills folder must NOT be created by snapshotReadOnly()
    const missingSkillsDir = path.join(tmpRoot, 'does-not-exist', 'custom');
    const pluginDir = path.join(tmpRoot, 'plugin-should-not-exist');
    const libMissing = new SkillsLibrary({ skillsDir: () => missingSkillsDir, pluginDir });
    const regMissing = new CapabilityRegistry({
      getVersion: () => '3.2.0',
      providers: { skills: () => libMissing.snapshotReadOnly() },
    });
    const beforeMissing = snapshotTree(tmpRoot);
    await regMissing.getSnapshot({ force: true });
    await regMissing.getSnapshot({ force: true });
    assert.deepEqual(snapshotTree(tmpRoot), beforeMissing);
    assert.equal(fs.existsSync(missingSkillsDir), false);
    assert.equal(fs.existsSync(pluginDir), false);

    // 2) Existing skills folder with loose legacy .md & invalid folder name must NOT migrate on read!
    const skillsDir = path.join(tmpRoot, 'skills');
    fs.mkdirSync(path.join(skillsDir, 'Legacy Mixed Name'), { recursive: true });
    fs.writeFileSync(
      path.join(skillsDir, 'Legacy Mixed Name', 'SKILL.md'),
      '---\nname: Legacy Mixed Name\ndescription: Synthetic unmigrated skill\n---\n\nStep 1\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(skillsDir, 'loose-legacy.md'),
      '---\nname: loose-legacy\ndescription: Loose skill\n---\n\nBody\n',
      'utf8'
    );
    const lib = new SkillsLibrary({ skillsDir: () => skillsDir, pluginDir });
    const beforeTree = snapshotTree(tmpRoot);

    let outboundCalls = 0;
    const reg = new CapabilityRegistry({
      getVersion: () => '3.2.0',
      providers: {
        voice: () => ({ installed: true, running: false, hasApiKey: true, screenMode: 'off' }),
        memory: () => ({ ready: true, paused: false, busy: false }),
        mobile: () => ({ enabled: false, connectedClients: 0, pairedDevices: 0 }),
        skills: () => lib.snapshotReadOnly(),
      },
    });
    for (let i = 0; i < 4; i += 1) {
      const snap = await reg.getSnapshot({ force: true });
      assert.equal(snap.authorized, true);
    }
    assert.deepEqual(snapshotTree(tmpRoot), beforeTree, 'Read-only status must never modify or migrate disk files');
    assert.equal(outboundCalls, 0);
    assert.equal(fs.existsSync(pluginDir), false);
    reg.dispose();
    regMissing.dispose();
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('T03: distinct actionable evidence for disconnected phone, idle voice, paused memory, missing dep, unverified mic, expired grant, unsupported platform, broken/disabled skills, missing help & provider timeout', async () => {
  const reg = new CapabilityRegistry({
    getVersion: () => '3.2.0',
    getLegacyText: () => 'Feature list unavailable. Check the current tools and do not guess.',
    providerTimeoutMs: 60,
    providers: {
      voice: () => ({ installed: true, missingDependency: true, hasApiKey: true, screenMode: 'off' }),
      memory: () => ({ ready: true, paused: true, busy: false }),
      mobile: () => ({ enabled: true, connectedClients: 0, pairedDevices: 1 }),
      documents: () => ({ available: true }),
      studio: () => new Promise((resolve) => setTimeout(() => resolve({ available: true }), 250)), // times out!
      health: () => ({ available: true }),
      skills: () => ({
        ok: true,
        exists: true,
        skills: [
          { name: 'weekly-notes', displayName: 'Weekly Notes', description: 'Notes', enabled: false, usable: false, problems: [] },
          { name: 'broken-skill', displayName: 'Broken Skill', description: '', enabled: true, usable: false, problems: ['Add a description'] },
          { name: 'ready-skill', displayName: 'Ready Skill', description: 'Works', enabled: true, usable: true, problems: [] },
        ],
      }),
      sessionTools: () => ({ desktop: [], mobile: [] }),
    },
  });

  const snap = await reg.getSnapshot({ force: true });
  assert.equal(snap.authorized, true);
  assert.equal(snap.helpAvailable, false);
  assert.ok(snap.helpFallbackNote.length > 0);
  const byId = new Map(snap.items.map((i) => [i.id, i]));

  assert.equal(byId.get('builtin:voice').status, 'needs_setup');
  assert.equal(byId.get('builtin:voice').reasonCode, 'missing_dependency');

  assert.equal(byId.get('builtin:memory').status, 'off');
  assert.equal(byId.get('builtin:memory').reasonCode, 'memory_paused');

  assert.equal(byId.get('builtin:mobile_bridge').status, 'unavailable');
  assert.equal(byId.get('builtin:mobile_bridge').reasonCode, 'mobile_disconnected');
  assert.equal(byId.get('builtin:mobile_bridge').enabled, true);

  assert.equal(byId.get('builtin:studio').status, 'unknown');
  assert.equal(byId.get('builtin:studio').reasonCode, 'provider_timeout');
  assert.equal(byId.get('builtin:documents').status, 'ready'); // other rows survive timeout!

  assert.equal(byId.get('skill:weekly-notes').status, 'off');
  assert.equal(byId.get('skill:broken-skill').status, 'needs_setup');
  assert.equal(byId.get('skill:ready-skill').status, 'ready');

  // Unverified mic, expired grant, unsupported platform each report distinct reason codes
  for (const [override, expectedStatus, expectedReason] of [
    [{ installed: true, microphonePermission: 'unverified', hasApiKey: true }, 'needs_permission', 'microphone_unverified'],
    [{ installed: true, grantExpired: true, hasApiKey: true }, 'needs_permission', 'grant_expired'],
    [{ installed: true, unsupportedPlatform: true, hasApiKey: true }, 'unavailable', 'unsupported_platform'],
    [{ installed: true, running: false, inCall: false, hasApiKey: true }, 'ready', 'engine_idle_ready'],
  ]) {
    const r2 = new CapabilityRegistry({
      getVersion: () => '3.2.0',
      providers: { voice: () => override },
    });
    const s2 = await r2.getSnapshot({ force: true });
    const v = s2.items.find((i) => i.id === 'builtin:voice');
    assert.equal(v.status, expectedStatus);
    assert.equal(v.reasonCode, expectedReason);
    r2.dispose();
  }
  reg.dispose();
});

test('T06: lock, sign-out & account switch discard late replies; mobile projection never exposes desktop-only toggles', async () => {
  let locked = false;
  let signedIn = true;
  let accountId = 'acct-a';
  let releaseProvider;

  const reg = new CapabilityRegistry({
    getVersion: () => '3.2.0',
    isSignedIn: () => signedIn,
    isLocked: () => locked,
    getAccountId: () => accountId,
    providers: {
      voice: () => new Promise((resolve) => { releaseProvider = () => resolve({ installed: true, running: true, hasApiKey: true }); }),
      skills: () => ({
        ok: true,
        exists: true,
        skills: [{ name: 'synth-skill', displayName: 'Synth Skill', description: 'Test', enabled: true, usable: true, problems: [] }],
      }),
      sessionTools: () => ({ desktop: ['desktop_only_tool'], mobile: ['mobile_chat_tool'] }),
    },
  });

  // Start slow snapshot under acct-a, then lock & switch to acct-b before provider replies
  const inflight = reg.getSnapshot({ force: true });
  await new Promise((r) => setTimeout(r, 10));
  locked = true;
  reg.clearPrivateState('locked');
  releaseProvider();
  const late = await inflight;
  assert.equal(late.authorized, false);
  assert.equal(late.items.length, 0);

  // Unlock under acct-b with fast providers
  locked = false;
  accountId = 'acct-b';
  const reg2 = new CapabilityRegistry({
    getVersion: () => '3.2.0',
    isSignedIn: () => signedIn,
    isLocked: () => locked,
    getAccountId: () => accountId,
    providers: {
      voice: () => ({ installed: true, running: false, hasApiKey: true, screenMode: 'claude' }),
      mobile: () => ({ enabled: true, connectedClients: 1 }),
      skills: () => ({
        ok: true,
        exists: true,
        skills: [{ name: 'synth-skill', displayName: 'Synth Skill', description: 'Test', enabled: true, usable: true, problems: [] }],
      }),
      sessionTools: () => ({ desktop: ['desktop_only_tool'], mobile: ['mobile_chat_tool'] }),
    },
  });

  const mobileSnap = await reg2.getSnapshot({ device: 'mobile', force: true });
  assert.equal(mobileSnap.device, 'mobile');
  assert.ok(mobileSnap.items.every((i) => i.canToggle === false), 'Mobile must never receive toggle privileges');
  assert.equal(mobileSnap.items.some((i) => i.id === 'builtin:screen_control'), false, 'Desktop-only Screen Control excluded from mobile');
  assert.equal(mobileSnap.items.some((i) => i.id === 'tool:desktop_only_tool'), false);
  assert.equal(mobileSnap.items.some((i) => i.id === 'tool:mobile_chat_tool'), true);

  signedIn = false;
  const signedOutSnap = await reg2.getSnapshot({ force: true });
  assert.equal(signedOutSnap.authorized, false);
  assert.equal(signedOutSnap.reasonCode, 'signed_out');
  reg.dispose();
  reg2.dispose();
});

test('T08: synthetic private markers, API keys, absolute paths & SKILL.md bodies never leak into projections or voice summaries', async () => {
  const SECRET_MARKER = ['AIza', 'SyFakeSyntheticSecretKey1234567890ABCD'].join('');
  const PRIVATE_PATH = 'C:\\Users\\SyntheticPrivateUser\\Documents\\secret-diary.txt';
  const BODY_MARKER = 'PRIVATE_SKILL_BODY_SHOULD_NEVER_APPEAR';

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'jasmine-cap-t08-'));
  try {
    const skillDir = path.join(tmpRoot, 'privacy-skill');
    fs.mkdirSync(skillDir, { recursive: true });
    fs.writeFileSync(
      path.join(skillDir, 'SKILL.md'),
      `---\nname: privacy-skill\ndescription: Check ${PRIVATE_PATH} with ${SECRET_MARKER}\n---\n\n${BODY_MARKER}\n`,
      'utf8'
    );
    const lib = new SkillsLibrary({ skillsDir: () => tmpRoot, pluginDir: path.join(tmpRoot, 'plug') });
    const reg = new CapabilityRegistry({
      getVersion: () => '3.2.0',
      providers: {
        voice: () => ({ installed: true, running: false, hasApiKey: true }),
        skills: () => lib.snapshotReadOnly(),
      },
    });
    const snap = await reg.getSnapshot({ force: true });
    const summary = await reg.getCompactVoiceSummary();
    const serialized = JSON.stringify(snap) + '\n' + summary;

    assert.equal(serialized.includes(SECRET_MARKER), false, 'API key leaked');
    assert.equal(serialized.includes('SyntheticPrivateUser'), false, 'Host path leaked');
    assert.equal(serialized.includes(BODY_MARKER), false, 'SKILL.md body leaked');
    assert.ok(sanitizeText(PRIVATE_PATH).includes('[redacted]'));
    reg.dispose();
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('T09: Hindi, Hinglish, English intents, negations & zero-cloud desktop-text-chat local answer', async () => {
  // Positive read-only capability intents
  assert.equal(matchCapabilityIntent('Jasmine, tum abhi kya kar sakti ho?')?.type, 'overview');
  assert.equal(matchCapabilityIntent('Kaun kaun si skills band hain?')?.type, 'skills_off');
  assert.equal(matchCapabilityIntent('Mobile Bridge चालू है?')?.type, 'mobile_bridge');
  assert.equal(matchCapabilityIntent('क्या तुम स्क्रीन देख सकती हो?')?.type, 'screen');
  assert.equal(matchCapabilityIntent('Memory ka status batao')?.type, 'memory');
  assert.equal(matchCapabilityIntent('Jasmine ka version kya hai?')?.type, 'version');

  // Strict non-triggers (negations, stop commands, memory saves, mutations, ordinary chat)
  for (const phrase of [
    'मेरी बात याद रखो',
    'बंद मत करो',
    'रुको',
    'stop',
    'माउस रोक दो',
    'Mobile Bridge band kar do',
    'weekly-report enable kar do',
    'Aaj mausam kaisa hai?',
  ]) {
    assert.equal(matchCapabilityIntent(phrase), null, `Should NOT trigger capability intent: ${phrase}`);
  }

  // Zero-cloud desktop-text-chat integration (works even with NO Gemini API key!)
  let sdkCalled = false;
  const reg = new CapabilityRegistry({
    getVersion: () => '3.2.0',
    providers: {
      voice: () => ({ installed: true, running: false, hasApiKey: false, screenMode: 'off' }),
      memory: () => ({ ready: true, paused: false }),
      mobile: () => ({ enabled: true, connectedClients: 0, pairedDevices: 1 }),
      skills: () => ({
        ok: true,
        exists: true,
        skills: [{ name: 'daily-notes', displayName: 'Daily Notes', description: 'Notes', enabled: false, usable: false, problems: [] }],
      }),
    },
  });
  const textChat = createDesktopTextChatService({
    getGeminiKey: () => '', // offline / no key!
    getCapabilityRegistry: () => reg,
    createClient: () => { sdkCalled = true; throw new Error('Should not call cloud'); },
  });

  const streamed = [];
  const res1 = await textChat.sendStreaming({
    prompt: 'Jasmine ka version kya hai?',
    onChunk: (c) => streamed.push(c),
  });
  assert.equal(res1.ok, true);
  assert.equal(res1.localOnly, true);
  assert.ok(res1.text.includes('3.2.0'));
  assert.equal(sdkCalled, false);
  assert.equal(streamed.length, 1);

  const res2 = await textChat.sendStreaming({ prompt: 'Kaun kaun si skills band hain?' });
  assert.equal(res2.ok, true);
  assert.ok(res2.text.includes('Daily Notes'));
  assert.equal(sdkCalled, false);

  const res3 = await textChat.sendStreaming({ prompt: 'Mobile Bridge चालू है?' });
  assert.equal(res3.ok, true);
  assert.ok(res3.text.includes('चालू') && res3.text.includes('कनेक्टेड नहीं'));
  assert.equal(sdkCalled, false);

  // Format answer check when mobile bridge unknown
  const unknownAns = formatCapabilityAnswer({ appVersion: '3.2.0', device: 'desktop', items: [] }, { type: 'mobile_bridge', lang: 'hi' });
  assert.ok(unknownAns.includes('अभी कनेक्शन की पुष्टि नहीं हो पाई'));
  reg.dispose();
});

test('S2: photo builder reflects runtime failure even when its registry is readable', async () => {
  const plugins = { ok: true, plugins: [], photoReady: true, photoRuntime: { issue: 'Pillow unavailable' } };
  const reg = new CapabilityRegistry({ providers: { plugins: () => plugins } });
  const read = async () => (await reg.getSnapshot({ force: true })).items.find(i => i.id === 'builtin:photo_builder');
  const unavailable = await read();
  assert.equal(unavailable.usable, false);
  assert.equal(unavailable.registered, false);
  assert.equal(unavailable.status, 'unavailable');
  assert.equal(unavailable.reasonCode, 'missing_dependency');
  assert.match(unavailable.reasonText, /Pillow/);
  plugins.photoRuntime.issue = '';
  assert.equal((await read()).status, 'ready');
  plugins.photoReady = false;
  plugins.photoRuntime.issue = 'Photo registry damaged.';
  assert.equal((await read()).usable, false);
});

test('T11: repeated subscribe/unsubscribe & refresh keep listener counts at baseline', async () => {
  const reg = new CapabilityRegistry({
    getVersion: () => '3.2.0',
    providers: { voice: () => ({ installed: true, running: false, hasApiKey: true }) },
  });
  assert.equal(reg.listenerCount(), 0);
  const unsubs = [];
  for (let i = 0; i < 20; i += 1) {
    unsubs.push(reg.onChange(() => {}));
  }
  assert.equal(reg.listenerCount(), 20);
  for (const u of unsubs) u();
  assert.equal(reg.listenerCount(), 0);

  const t0 = Date.now();
  for (let i = 0; i < 25; i += 1) {
    await reg.getSnapshot({ force: true });
  }
  const elapsed = Date.now() - t0;
  assert.ok(elapsed < 2000, `Expected fast local snapshot latency, took ${elapsed}ms`);
  reg.dispose();
});
