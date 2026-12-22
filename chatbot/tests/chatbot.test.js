const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { LeadDatabase, resolveDataDir, CUSTOMER_LEAD_COLUMNS, FLEET_PARTNER_COLUMNS } = require('../src/db');
const { ChatbotEngine } = require('../src/chatbot');
const { AgentAssistant } = require('../src/agent');
const { computeAnalytics, exportAnalyticsCsv } = require('../src/analytics');
const { AuthSessionStore, hashToken } = require('../src/auth');
const { createServer } = require('../server');

const TEST_PASSCODES = Object.freeze({
  admin: crypto.randomBytes(32).toString('hex'),
  staff: crypto.randomBytes(32).toString('hex'),
  viewer: crypto.randomBytes(32).toString('hex')
});

function createTestContext(options = {}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dh-test-'));
  const db = new LeadDatabase({ dataDir: tmpDir, ...options });
  const engine = new ChatbotEngine(db);
  return { tmpDir, db, engine };
}

function createTestAuth(db) {
  return new AuthSessionStore({
    dataDir: db.dataDir,
    adminPasscode: TEST_PASSCODES.admin,
    staffPasscode: TEST_PASSCODES.staff,
    viewerPasscode: TEST_PASSCODES.viewer
  });
}

function parseCsvRows(csv) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;

  for (let i = 0; i < csv.length; i += 1) {
    const char = csv[i];
    if (quoted) {
      if (char === '"' && csv[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"' && field.length === 0) {
      quoted = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\r' && csv[i + 1] === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i += 1;
    } else {
      field += char;
    }
  }

  row.push(field);
  rows.push(row);
  return rows;
}

test('1. Greets professionally as Daily Haulage AI Assistant and explains approved services', async () => {
  const { engine, tmpDir } = createTestContext();
  try {
    const welcome = engine.getWelcomePayload();
    assert.match(welcome.reply, /Daily Haulage AI Assistant/);
    assert.match(welcome.reply, /Daily Haulage Transport & Logistics/);

    const services = await engine.handleMessage(welcome.sessionId, 'Explain your transport services');
    assert.match(services.reply, /Full Truck Load \(FTL\)/);
    assert.match(services.reply, /Part Truck Load \(PTL\)/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('2. Strict guardrails never invent prices, availability, or timelines and alert management', async () => {
  const { db, engine, tmpDir } = createTestContext();
  try {
    const welcome = engine.getWelcomePayload();

    const priceRes = await engine.handleMessage(welcome.sessionId, 'How much price per km from Pune to Delhi?');
    assert.match(priceRes.reply, /cannot provide or estimate transport prices/i);
    assert.ok(priceRes.alert);

    const availRes = await engine.handleMessage(welcome.sessionId, 'Is a 20ft truck available right now?');
    assert.match(availRes.reply, /cannot confirm live vehicle availability/i);

    const etaRes = await engine.handleMessage(welcome.sessionId, 'How many days to deliver to Chennai?');
    assert.match(etaRes.reply, /cannot commit to or estimate exact delivery timelines/i);

    const complaintRes = await engine.handleMessage(welcome.sessionId, 'I have a complaint about a damaged shipment');
    assert.match(complaintRes.reply, /management team/i);
    assert.equal(complaintRes.alert.severity, 'high');

    assert.equal(db.getManagementAlerts().length, 4);
    assert.equal(db.getCustomerLeads().length, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('3. Collects customer enquiry one question at a time, allows mid-flow FAQ & edit, confirms and saves with unique Lead ID', async () => {
  const { db, engine, tmpDir } = createTestContext();
  try {
    const { sessionId } = engine.getWelcomePayload();

    let res = await engine.handleMessage(sessionId, 'Make a transport enquiry');
    assert.equal(res.mode, 'collecting_customer');
    assert.match(res.reply, /full name/i);

    // Invalid phone test
    res = await engine.handleMessage(sessionId, 'Anita Verma');
    assert.match(res.reply, /mobile number/i);
    res = await engine.handleMessage(sessionId, '123');
    assert.match(res.reply, /valid 10-digit Indian mobile number/i);

    res = await engine.handleMessage(sessionId, '+91 98200 11223');
    assert.match(res.reply, /email address/i);

    // Invalid email test then valid email
    res = await engine.handleMessage(sessionId, 'not-an-email');
    assert.match(res.reply, /valid email address/i);
    res = await engine.handleMessage(sessionId, 'anita@verma.example');
    assert.match(res.reply, /company or business name/i);

    res = await engine.handleMessage(sessionId, 'Verma Electricals');
    assert.match(res.reply, /pickup location/i);

    // Mid-flow FAQ interruption should answer AND re-ask pickup location
    res = await engine.handleMessage(sessionId, 'What vehicles do you support?');
    assert.match(res.reply, /Mini Trucks/i);
    assert.match(res.reply, /pickup location/i);

    res = await engine.handleMessage(sessionId, 'Pune, Maharashtra');
    assert.match(res.reply, /delivery location/i);

    res = await engine.handleMessage(sessionId, 'Ahmedabad, Gujarat');
    assert.match(res.reply, /goods or material/i);

    res = await engine.handleMessage(sessionId, 'Industrial Switchgear');
    assert.match(res.reply, /approximate load weight/i);

    res = await engine.handleMessage(sessionId, '4.5 Tons');
    assert.match(res.reply, /preferred vehicle type/i);

    // Reject generic "truck" and accept exact option
    res = await engine.handleMessage(sessionId, 'truck');
    assert.match(res.reply, /supported vehicle options/i);
    res = await engine.handleMessage(sessionId, '20 ft container');
    assert.match(res.reply, /trip frequency/i);

    res = await engine.handleMessage(sessionId, 'Weekly');
    assert.match(res.reply, /required pickup date/i);

    res = await engine.handleMessage(sessionId, '2026-12-18');
    assert.match(res.reply, /additional requirements/i);

    res = await engine.handleMessage(sessionId, 'Needs tail-lift loading');
    assert.equal(res.mode, 'confirming_customer');
    assert.match(res.reply, /Transport Enquiry Request Summary/i);
    assert.match(res.reply, /Pune, Maharashtra/);
    assert.match(res.reply, /not a confirmed booking/i);

    // Edit Delivery Location before confirming
    res = await engine.handleMessage(sessionId, 'Edit Delivery Location');
    assert.match(res.reply, /updated \*\*Delivery Location\*\*/i);
    res = await engine.handleMessage(sessionId, 'Surat, Gujarat');
    assert.equal(res.mode, 'confirming_customer');
    assert.match(res.reply, /Surat, Gujarat/);

    // Confirm and save
    res = await engine.handleMessage(sessionId, 'Confirm');
    assert.equal(res.mode, 'completed');
    assert.ok(res.savedLead);
    assert.match(res.savedLead['Lead ID'], /^DH-\d{8}-001$/);
    assert.equal(res.savedLead['Lead Status'], 'New');
    assert.equal(res.savedLead['Delivery Location'], 'Surat, Gujarat');

    const leads = db.getCustomerLeads();
    assert.equal(leads.length, 1);
    for (const col of CUSTOMER_LEAD_COLUMNS) {
      assert.ok(Object.hasOwn(leads[0], col), `Missing column ${col}`);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('4. Handles incomplete enquiries without polluting Customer Leads and notifies management if contact captured', async () => {
  const { db, engine, tmpDir } = createTestContext();
  try {
    const { sessionId } = engine.getWelcomePayload();
    await engine.handleMessage(sessionId, 'Make a transport enquiry');
    await engine.handleMessage(sessionId, 'Karan Malhotra');
    await engine.handleMessage(sessionId, '9811122233');
    const cancelRes = await engine.handleMessage(sessionId, 'cancel');

    assert.equal(cancelRes.mode, 'incomplete');
    assert.equal(db.getCustomerLeads().length, 0);
    assert.equal(db.getManagementAlerts().length, 1);
    assert.match(db.getManagementAlerts()[0].type, /Incomplete Enquiry/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('5. Fleet partner enquiry saves to Sheet 2 and syncs to Apps Script webhook when configured', async () => {
  const postedPayloads = [];
  const mockFetch = async (url, init) => {
    postedPayloads.push({ url, body: JSON.parse(init.body) });
    return { ok: true, status: 200, text: async () => '{"ok":true}' };
  };

  const { db, engine, tmpDir } = createTestContext({
    appsScriptUrl: 'https://script.google.com/macros/s/test-deployment/exec',
    fetchImpl: mockFetch
  });

  try {
    const { sessionId } = engine.getWelcomePayload();
    await engine.handleMessage(sessionId, 'Register as a fleet partner');
    await engine.handleMessage(sessionId, 'Suresh Logistics');
    await engine.handleMessage(sessionId, '9988776655');
    await engine.handleMessage(sessionId, 'suresh@fleet.example');
    await engine.handleMessage(sessionId, 'Suresh Fleet Pvt Ltd');
    await engine.handleMessage(sessionId, '20 ft container');
    await engine.handleMessage(sessionId, '4');
    await engine.handleMessage(sessionId, 'MH-31-AB-4455');
    await engine.handleMessage(sessionId, 'Nagpur');
    await engine.handleMessage(sessionId, 'Nagpur - Mumbai - Pune');
    await engine.handleMessage(sessionId, 'Immediate');
    const summary = await engine.handleMessage(sessionId, 'National permit');
    assert.equal(summary.mode, 'confirming_partner');

    const confirmed = await engine.handleMessage(sessionId, 'Confirm');
    assert.equal(confirmed.mode, 'completed');
    assert.equal(confirmed.syncResult.synced, true);
    assert.match(confirmed.savedPartner['Fleet Partner ID'], /^FP-\d{8}-001$/);
    assert.match(confirmed.reply, /does not guarantee business/i);

    const partners = db.getFleetPartners();
    assert.equal(partners.length, 1);
    for (const col of FLEET_PARTNER_COLUMNS) {
      assert.ok(Object.hasOwn(partners[0], col), `Missing column ${col}`);
    }
    assert.ok(postedPayloads.some((p) => p.body.action === 'fleet_partner'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('6. HTTP handler serves UI, API routes, and CSV exports cleanly', async () => {
  const { Readable } = require('node:stream');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dh-http-'));
  const db = new LeadDatabase({ dataDir: tmpDir });
  const { handler, auth } = createServer({ db, auth: createTestAuth(db) });

  function invoke(method, url, bodyObj = null, extraHeaders = {}) {
    return new Promise((resolve, reject) => {
      const payload = bodyObj ? JSON.stringify(bodyObj) : '';
      const req = Readable.from(payload ? [payload] : []);
      req.method = method;
      req.url = url;
      const defaultHeaders = { host: 'localhost:3000' };
      if (method === 'POST' && url.startsWith('/api/chat/')) {
        defaultHeaders.origin = 'http://localhost:3000';
      }
      req.headers = { ...defaultHeaders, ...extraHeaders };

      const chunks = [];
      let statusCode = 200;
      let headers = {};
      const res = {
        writeHead(code, hdrs = {}) {
          statusCode = code;
          headers = hdrs;
        },
        end(data) {
          if (data) chunks.push(Buffer.isBuffer(data) ? data : Buffer.from(String(data)));
          resolve({ statusCode, headers, body: Buffer.concat(chunks).toString('utf8') });
        }
      };
      Promise.resolve(handler(req, res)).catch(reject);
    });
  }

  try {
    const healthRes = await invoke('GET', '/api/health');
    assert.equal(healthRes.statusCode, 200);
    assert.equal(JSON.parse(healthRes.body).ok, true);

    const htmlRes = await invoke('GET', '/');
    assert.equal(htmlRes.statusCode, 200);
    assert.match(htmlRes.body, /Daily Haulage AI Assistant/);

    const welcomeRes = await invoke('POST', '/api/chat/welcome', {});
    assert.equal(welcomeRes.statusCode, 200);
    const welcome = JSON.parse(welcomeRes.body);
    assert.ok(welcome.sessionId);

    // Unauthenticated export must be blocked (401); authenticated staff export succeeds (200)
    const unauthCsvRes = await invoke('GET', '/api/export/customer_leads');
    assert.equal(unauthCsvRes.statusCode, 401);

    const staffAuth = auth.login('admin@dailyhaulage.example', TEST_PASSCODES.admin);
    const csvRes = await invoke('GET', '/api/export/customer_leads', null, {
      authorization: `Bearer ${staffAuth.token}`
    });
    assert.equal(csvRes.statusCode, 200);
    assert.match(csvRes.body, /Lead ID,Enquiry Date,Customer Name,Mobile Number,Email Address/);

    // Phase 2: Official Daily Haulage logo & UI assets
    const logoRes = await invoke('GET', '/images/daily-haulage-logo.png');
    assert.equal(logoRes.statusCode, 200);
    assert.equal(logoRes.headers['Content-Type'], 'image/png');

    const logoMatches = htmlRes.body.match(/\/images\/daily-haulage-logo\.png/g) || [];
    assert.ok(logoMatches.length >= 5, 'Expected official logo in loading, header, welcome, sidebar, and login');
    assert.match(htmlRes.body, /id="loadingScreen"/);
    assert.match(htmlRes.body, /id="loginModal"/);
    assert.match(htmlRes.body, /class="admin-sidebar"/);

    const cssRes = await invoke('GET', '/styles.css');
    assert.equal(cssRes.statusCode, 200);
    assert.match(cssRes.body, /#082B4C/i);
    assert.match(cssRes.body, /#061D38/i);
    assert.match(cssRes.body, /#F5A000/i);
    assert.match(cssRes.body, /prefers-reduced-motion:\s*reduce/);

    // Phase 3: 3D AI Avatar UI & CSS states
    const avatarJsRes = await invoke('GET', '/avatar.js');
    assert.equal(avatarJsRes.statusCode, 200);
    assert.match(htmlRes.body, /id="avatarStage"/);
    assert.match(htmlRes.body, /id="avatarWaveformBars"/);
    assert.match(htmlRes.body, /id="voiceListenBtn"/);
    assert.match(htmlRes.body, /id="speakLastBtn"/);
    assert.match(htmlRes.body, /src="\/avatar\.js"/);

    for (const s of ['IDLE', 'LISTENING', 'PROCESSING', 'SPEAKING', 'ERROR']) {
      assert.match(cssRes.body, new RegExp(`data-state="${s}"`));
    }

    // Phase 4: Language selector UI & session restore endpoint
    assert.match(htmlRes.body, /id="languageSelect"/);
    assert.match(htmlRes.body, /value="auto"/);
    assert.match(htmlRes.body, /value="en"/);
    assert.match(htmlRes.body, /value="ta"/);

    const setCookieHeader = String(welcomeRes.headers['Set-Cookie'] || '');
    const guestCookiePair = setCookieHeader.split(';')[0];
    assert.match(guestCookiePair, /^dh_guest=/);

    const guestHeaders = { cookie: guestCookiePair };
    const sessionRes = await invoke('GET', `/api/chat/session/${encodeURIComponent(welcome.sessionId)}`, null, guestHeaders);
    assert.equal(sessionRes.statusCode, 200);
    const sessionData = JSON.parse(sessionRes.body);
    assert.equal(sessionData.sessionId, welcome.sessionId);
    assert.ok(Array.isArray(sessionData.history) && sessionData.history.length >= 1);

    const langRes = await invoke('POST', '/api/chat/language', {
      sessionId: welcome.sessionId,
      languagePreference: 'ta'
    }, guestHeaders);
    assert.equal(langRes.statusCode, 200);
    assert.equal(JSON.parse(langRes.body).language, 'ta');

    // Step 4F: Frontend must rely on HttpOnly cookies rather than localStorage guest capabilities
    const appJsRes = await invoke('GET', '/app.js');
    assert.equal(appJsRes.statusCode, 200);
    assert.equal(appJsRes.body.includes('X-Guest-Capability'), false);
    assert.match(appJsRes.body, /credentials:\s*'same-origin'/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('6a. Chat sessions use HttpOnly SameSite cookies, hashed storage, and strict owner/guest isolation', async () => {
  const { Readable } = require('node:stream');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dh-chat-auth-'));
  const db = new LeadDatabase({ dataDir: tmpDir });
  const chatbot = new ChatbotEngine(db);
  const auth = createTestAuth(db);
  const { handler } = createServer({ db, chatbot, auth });

  function invoke(method, url, bodyObj = null, extraHeaders = {}, options = {}) {
    return new Promise((resolve, reject) => {
      const payload = bodyObj ? JSON.stringify(bodyObj) : '';
      const req = Readable.from(payload ? [payload] : []);
      req.method = method;
      req.url = url;
      const defaultHeaders = { host: 'localhost:3000' };
      if (method === 'POST' && url.startsWith('/api/chat/') && !options.omitOrigin) {
        defaultHeaders.origin = options.https ? 'https://localhost:3000' : 'http://localhost:3000';
      }
      if (options.https) {
        defaultHeaders['x-forwarded-proto'] = 'https';
      }
      req.headers = { ...defaultHeaders, ...extraHeaders };
      const chunks = [];
      let statusCode = 200;
      let headers = {};
      const res = {
        writeHead(code, hdrs = {}) {
          statusCode = code;
          headers = hdrs;
        },
        end(data) {
          if (data) chunks.push(Buffer.isBuffer(data) ? data : Buffer.from(String(data)));
          resolve({ statusCode, headers, body: Buffer.concat(chunks).toString('utf8') });
        }
      };
      Promise.resolve(handler(req, res)).catch(reject);
    });
  }

  try {
    const guestWelcomeRes = await invoke('POST', '/api/chat/welcome', { languagePreference: 'en' });
    assert.equal(guestWelcomeRes.statusCode, 200);
    const guestWelcome = JSON.parse(guestWelcomeRes.body);
    assert.ok(guestWelcome.sessionId);
    assert.equal(guestWelcome.guestCapability, undefined);

    const setCookie = String(guestWelcomeRes.headers['Set-Cookie'] || '');
    assert.match(setCookie, /^dh_guest=[^;]+\.[a-f0-9]{64}; HttpOnly; SameSite=Strict; Path=\/api\/chat; Max-Age=86400$/i);
    assert.equal(setCookie.includes('; Secure'), false);
    const guestCookiePair = setCookie.split(';')[0];
    const rawCap = guestCookiePair.split('.')[1];

    // HTTPS requests must include Secure cookie flag
    const httpsWelcomeRes = await invoke('POST', '/api/chat/welcome', { languagePreference: 'en' }, {}, { https: true });
    assert.equal(httpsWelcomeRes.statusCode, 200);
    assert.match(String(httpsWelcomeRes.headers['Set-Cookie'] || ''), /; Secure$/);

    const savedGuestSession = db.getConversation(guestWelcome.sessionId);
    assert.equal(savedGuestSession.guestCapabilityHash, hashToken(rawCap));
    assert.ok(savedGuestSession.guestCapabilityCreatedAt);
    assert.ok(savedGuestSession.guestCapabilityExpiresAt);
    assert.equal(Object.hasOwn(savedGuestSession, 'guestCapability'), false);

    // Anonymous requests without dh_guest cookie must fail closed without leaking data
    const anonymousHistory = await invoke('GET', `/api/chat/session/${guestWelcome.sessionId}`);
    const anonymousMessage = await invoke('POST', '/api/chat/message', {
      sessionId: guestWelcome.sessionId,
      message: 'What services does the company provide?',
      languagePreference: 'en'
    });
    const anonymousLanguage = await invoke('POST', '/api/chat/language', {
      sessionId: guestWelcome.sessionId,
      languagePreference: 'ta'
    });
    const anonymousWelcome = await invoke('POST', '/api/chat/welcome', {
      sessionId: guestWelcome.sessionId
    });
    for (const response of [anonymousHistory, anonymousMessage, anonymousLanguage, anonymousWelcome]) {
      assert.equal(response.statusCode, 404);
      assert.equal(response.body.includes('draft'), false);
      assert.equal(response.body.includes('history'), false);
    }
    assert.equal(chatbot.getSession(guestWelcome.sessionId).languagePreference, 'en');

    // Cross-user / forged cookie attempts rejected
    const otherUserToken = auth.login('other@dailyhaulage.example', TEST_PASSCODES.admin).token;
    const otherUserHeaders = { authorization: `Bearer ${otherUserToken}` };
    const authenticatedGuestAccess = await invoke(
      'GET',
      `/api/chat/session/${guestWelcome.sessionId}`,
      null,
      { ...otherUserHeaders, cookie: guestCookiePair }
    );
    assert.equal(authenticatedGuestAccess.statusCode, 404);
    const invalidCapabilityAccess = await invoke(
      'GET',
      `/api/chat/session/${guestWelcome.sessionId}`,
      null,
      { cookie: `dh_guest=${guestWelcome.sessionId}.${'0'.repeat(64)}` }
    );
    assert.equal(invalidCapabilityAccess.statusCode, 404);

    // Valid guest cookie allows session restore, reload after memory clear, language update, and bilingual chat
    const guestHeaders = { cookie: guestCookiePair };
    const guestHistory = await invoke(
      'GET',
      `/api/chat/session/${guestWelcome.sessionId}`,
      null,
      guestHeaders
    );
    assert.equal(guestHistory.statusCode, 200);
    assert.equal(Object.hasOwn(JSON.parse(guestHistory.body), 'guestCapabilityHash'), false);
    const authorizedGuestWelcome = await invoke('POST', '/api/chat/welcome', {
      sessionId: guestWelcome.sessionId
    }, guestHeaders);
    assert.equal(authorizedGuestWelcome.statusCode, 200);
    assert.equal(JSON.parse(authorizedGuestWelcome.body).guestCapability, undefined);

    chatbot.sessions.clear();
    const persistedGuestHistory = await invoke(
      'GET',
      `/api/chat/session/${guestWelcome.sessionId}`,
      null,
      guestHeaders
    );
    assert.equal(persistedGuestHistory.statusCode, 200);

    const guestLanguage = await invoke('POST', '/api/chat/language', {
      sessionId: guestWelcome.sessionId,
      languagePreference: 'ta'
    }, guestHeaders);
    assert.equal(guestLanguage.statusCode, 200);
    assert.equal(JSON.parse(guestLanguage.body).language, 'ta');

    const faqCases = [
      ['What services does the company provide?', 'en', 'en'],
      ['நிறுவனம் என்ன சேவைகளை வழங்குகிறது?', 'ta', 'ta'],
      ['Company enna services provide pannudhu?', 'auto', 'tanglish']
    ];
    for (const [message, languagePreference, expectedLanguage] of faqCases) {
      const response = await invoke('POST', '/api/chat/message', {
        sessionId: guestWelcome.sessionId,
        message,
        languagePreference
      }, guestHeaders);
      assert.equal(response.statusCode, 200);
      const result = JSON.parse(response.body);
      assert.ok(result.reply);
      assert.equal(result.language, expectedLanguage);
    }

    // Authenticated owner session clears guest cookie and enforces cross-owner isolation
    const ownerToken = auth.login('owner@dailyhaulage.example', TEST_PASSCODES.admin).token;
    const ownerHeaders = { authorization: `Bearer ${ownerToken}` };
    const ownerWelcomeRes = await invoke('POST', '/api/chat/welcome', {}, ownerHeaders);
    assert.equal(ownerWelcomeRes.statusCode, 200);
    assert.match(String(ownerWelcomeRes.headers['Set-Cookie'] || ''), /^dh_guest=;.*Max-Age=0/);
    const ownerWelcome = JSON.parse(ownerWelcomeRes.body);
    assert.equal(ownerWelcome.guestCapability, undefined);
    const ownerRead = await invoke(
      'GET',
      `/api/chat/session/${ownerWelcome.sessionId}`,
      null,
      ownerHeaders
    );
    assert.equal(ownerRead.statusCode, 200);
    const ownerMessage = await invoke('POST', '/api/chat/message', {
      sessionId: ownerWelcome.sessionId,
      message: 'What services does the company provide?',
      languagePreference: 'en'
    }, ownerHeaders);
    assert.equal(ownerMessage.statusCode, 200);

    const crossOwnerRead = await invoke(
      'GET',
      `/api/chat/session/${ownerWelcome.sessionId}`,
      null,
      otherUserHeaders
    );
    const crossOwnerWelcome = await invoke('POST', '/api/chat/welcome', {
      sessionId: ownerWelcome.sessionId
    }, otherUserHeaders);
    const crossOwnerMessage = await invoke('POST', '/api/chat/message', {
      sessionId: ownerWelcome.sessionId,
      message: 'Continue',
      languagePreference: 'en'
    }, otherUserHeaders);
    const crossOwnerLanguage = await invoke('POST', '/api/chat/language', {
      sessionId: ownerWelcome.sessionId,
      languagePreference: 'ta'
    }, otherUserHeaders);
    for (const response of [crossOwnerRead, crossOwnerWelcome, crossOwnerMessage, crossOwnerLanguage]) {
      assert.equal(response.statusCode, 404);
    }

    const invalidId = 'not-a-session';
    const invalidHistory = await invoke('GET', `/api/chat/session/${invalidId}`, null, guestHeaders);
    const invalidMessage = await invoke('POST', '/api/chat/message', {
      sessionId: invalidId,
      message: 'hello'
    }, guestHeaders);
    const invalidLanguage = await invoke('POST', '/api/chat/language', {
      sessionId: invalidId,
      languagePreference: 'en'
    }, guestHeaders);
    const invalidWelcome = await invoke('POST', '/api/chat/welcome', {
      sessionId: invalidId
    }, guestHeaders);
    assert.equal(invalidHistory.statusCode, 404);
    assert.equal(invalidMessage.statusCode, 404);
    assert.equal(invalidLanguage.statusCode, 404);
    assert.equal(invalidWelcome.statusCode, 404);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('6b. Guest capability TTL is configurable and rejects expired capabilities and invalid TTLs', async () => {
  const { Readable } = require('node:stream');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dh-chat-ttl-'));
  const db = new LeadDatabase({ dataDir: tmpDir });
  const auth = createTestAuth(db);

  assert.throws(
    () => createServer({ db, auth, guestCapabilityTtlMs: 0 }),
    /GUEST_CAPABILITY_TTL_MS must be a positive safe integer/
  );
  assert.throws(
    () => createServer({ db, auth, guestCapabilityTtlMs: -500 }),
    /GUEST_CAPABILITY_TTL_MS must be a positive safe integer/
  );
  assert.throws(
    () => createServer({ db, auth, guestCapabilityTtlMs: 'not-a-number' }),
    /GUEST_CAPABILITY_TTL_MS must be a positive safe integer/
  );

  const { handler } = createServer({ db, auth, guestCapabilityTtlMs: 50 });

  function invoke(method, url, bodyObj = null, extraHeaders = {}) {
    return new Promise((resolve, reject) => {
      const payload = bodyObj ? JSON.stringify(bodyObj) : '';
      const req = Readable.from(payload ? [payload] : []);
      req.method = method;
      req.url = url;
      req.headers = {
        host: 'localhost:3000',
        ...(method === 'POST' ? { origin: 'http://localhost:3000' } : {}),
        ...extraHeaders
      };
      const chunks = [];
      let statusCode = 200;
      let headers = {};
      const res = {
        writeHead(code, hdrs = {}) { statusCode = code; headers = hdrs; },
        end(data) {
          if (data) chunks.push(Buffer.isBuffer(data) ? data : Buffer.from(String(data)));
          resolve({ statusCode, headers, body: Buffer.concat(chunks).toString('utf8') });
        }
      };
      Promise.resolve(handler(req, res)).catch(reject);
    });
  }

  try {
    const res = await invoke('POST', '/api/chat/welcome', {});
    assert.equal(res.statusCode, 200);
    const { sessionId } = JSON.parse(res.body);
    const cookie = String(res.headers['Set-Cookie']).split(';')[0];

    // Valid immediately
    const okRead = await invoke('GET', `/api/chat/session/${sessionId}`, null, { cookie });
    assert.equal(okRead.statusCode, 200);

    // Wait past 50ms TTL -> capability expires
    await new Promise((r) => setTimeout(r, 80));
    const expiredRead = await invoke('GET', `/api/chat/session/${sessionId}`, null, { cookie });
    const expiredMsg = await invoke('POST', '/api/chat/message', { sessionId, message: 'hi' }, { cookie });
    assert.equal(expiredRead.statusCode, 404);
    assert.equal(expiredMsg.statusCode, 404);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('6c. Guest capability revocation and CSRF origin protection work across requests and restarts', async () => {
  const { Readable } = require('node:stream');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dh-chat-csrf-'));
  const db = new LeadDatabase({ dataDir: tmpDir });
  const chatbot = new ChatbotEngine(db);
  const auth = createTestAuth(db);
  const { handler } = createServer({ db, chatbot, auth });

  function invoke(method, url, bodyObj = null, extraHeaders = {}, options = {}) {
    return new Promise((resolve, reject) => {
      const payload = bodyObj ? JSON.stringify(bodyObj) : '';
      const req = Readable.from(payload ? [payload] : []);
      req.method = method;
      req.url = url;
      const defaultHeaders = { host: 'localhost:3000' };
      if (method === 'POST' && !options.omitOrigin) {
        defaultHeaders.origin = 'http://localhost:3000';
      }
      req.headers = { ...defaultHeaders, ...extraHeaders };
      const chunks = [];
      let statusCode = 200;
      let headers = {};
      const res = {
        writeHead(code, hdrs = {}) { statusCode = code; headers = hdrs; },
        end(data) {
          if (data) chunks.push(Buffer.isBuffer(data) ? data : Buffer.from(String(data)));
          resolve({ statusCode, headers, body: Buffer.concat(chunks).toString('utf8') });
        }
      };
      Promise.resolve(handler(req, res)).catch(reject);
    });
  }

  try {
    // 1. CSRF blocks POST /api/chat/* with missing origin, cross-site origin, or protocol mismatch
    const missingOrigin = await invoke('POST', '/api/chat/welcome', {}, {}, { omitOrigin: true });
    const crossOrigin = await invoke('POST', '/api/chat/welcome', {}, { origin: 'https://evil.example' });
    const protoMismatch = await invoke('POST', '/api/chat/welcome', {}, { origin: 'https://localhost:3000' });
    assert.equal(missingOrigin.statusCode, 403);
    assert.equal(crossOrigin.statusCode, 403);
    assert.equal(protoMismatch.statusCode, 403);

    // Proxied HTTPS origin matches x-forwarded-host + x-forwarded-proto
    const proxiedRes = await invoke(
      'POST',
      '/api/chat/welcome',
      {},
      { host: 'internal:10000', 'x-forwarded-host': 'daily-haulage.onrender.com', 'x-forwarded-proto': 'https', origin: 'https://daily-haulage.onrender.com' }
    );
    assert.equal(proxiedRes.statusCode, 200);
    assert.match(String(proxiedRes.headers['Set-Cookie']), /; Secure$/);

    // 2. Explicit guest capability revocation persists and blocks old cookie
    const w1 = await invoke('POST', '/api/chat/welcome', {});
    const s1 = JSON.parse(w1.body).sessionId;
    const c1 = String(w1.headers['Set-Cookie']).split(';')[0];

    const revokeRes = await invoke('POST', `/api/chat/session/${s1}/revoke`, {}, { cookie: c1 });
    assert.equal(revokeRes.statusCode, 200);
    assert.match(String(revokeRes.headers['Set-Cookie']), /^dh_guest=;.*Max-Age=0/);

    const persistedRevoked = db.getConversation(s1);
    assert.equal(persistedRevoked.guestCapabilityHash, null);
    assert.ok(persistedRevoked.guestCapabilityRevokedAt);

    // Clear in-memory cache to verify persistence across server restarts
    chatbot.sessions.clear();
    const afterRevokeRead = await invoke('GET', `/api/chat/session/${s1}`, null, { cookie: c1 });
    const afterRevokeMsg = await invoke('POST', '/api/chat/message', { sessionId: s1, message: 'hi' }, { cookie: c1 });
    assert.equal(afterRevokeRead.statusCode, 404);
    assert.equal(afterRevokeMsg.statusCode, 404);

    // 3. Starting a new guest chat automatically revokes the prior guest session
    const w2 = await invoke('POST', '/api/chat/welcome', {});
    const s2 = JSON.parse(w2.body).sessionId;
    const c2 = String(w2.headers['Set-Cookie']).split(';')[0];
    const w3 = await invoke('POST', '/api/chat/welcome', {}, { cookie: c2 });
    assert.equal(w3.statusCode, 200);
    const s3 = JSON.parse(w3.body).sessionId;
    assert.notEqual(s3, s2);
    assert.ok(db.getConversation(s2).guestCapabilityRevokedAt);
    assert.equal((await invoke('GET', `/api/chat/session/${s2}`, null, { cookie: c2 })).statusCode, 404);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('7. Phase 3 AvatarController manages all 5 states, notifications, and validation', () => {
  const { AVATAR_STATES, AvatarController } = require('../public/avatar');
  const observed = [];
  const controller = new AvatarController({
    onChange: (meta) => observed.push(meta)
  });

  assert.equal(controller.getState(), AVATAR_STATES.IDLE);

  controller.setState('LISTENING');
  controller.setState('PROCESSING');
  controller.setState('SPEAKING');
  controller.setState('ERROR', 'Network timeout');

  assert.deepEqual(
    observed.map((m) => m.state),
    ['LISTENING', 'PROCESSING', 'SPEAKING', 'ERROR']
  );
  assert.equal(controller.getMeta().description, 'Network timeout');

  controller.reset();
  assert.equal(controller.getState(), 'IDLE');

  assert.throws(() => controller.setState('UNKNOWN_STATE'), /Invalid avatar state/);
});

test('8. Phase 4 automatic language detection covers English, Tamil script, Tanglish, and neutral preservation', () => {
  const { detectLanguage } = require('../src/language');

  assert.equal(detectLanguage('I need a truck from Chennai to Pune', 'auto', 'en'), 'en');
  assert.equal(detectLanguage('எனக்கு ஒரு லாரி வேண்டும்', 'auto', 'en'), 'ta');
  assert.equal(detectLanguage('Enakku truck venum', 'auto', 'en'), 'tanglish');

  // Neutral digits/city preserve prior session language in auto mode
  assert.equal(detectLanguage('9876543210', 'auto', 'ta'), 'ta');
  assert.equal(detectLanguage('Madurai', 'auto', 'tanglish'), 'tanglish');

  // Explicit language selector overrides detection
  assert.equal(detectLanguage('I need a truck', 'ta', 'en'), 'ta');
  assert.equal(detectLanguage('எனக்கு லாரி வேண்டும்', 'en', 'ta'), 'en');
});

test('9. Phase 4 Tamil & Tanglish conversations, guardrails, confirmations, and persistent history', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dh-bilingual-'));
  try {
    const db1 = new LeadDatabase({ dataDir: tmpDir });
    const engine1 = new ChatbotEngine(db1);

    // Tamil script flow + guardrail + Tamil confirmation
    const { sessionId: taSession } = engine1.getWelcomePayload();
    let res = await engine1.handleMessage(taSession, 'எனக்கு ஒரு லாரி வேண்டும்');
    assert.equal(res.language, 'ta');
    assert.equal(res.mode, 'collecting_customer');
    assert.match(res.reply, /முழு பெயர்/);

    res = await engine1.handleMessage(taSession, 'கார்த்திக்');
    assert.equal(res.language, 'ta');
    assert.match(res.reply, /கைபேசி எண்/);

    // Tamil pricing guardrail mid-flow
    res = await engine1.handleMessage(taSession, 'வாடகை விலை எவ்வளவு?');
    assert.equal(res.language, 'ta');
    assert.match(res.reply, /மதிப்பிடவோ கூறவோ முடியாது/);
    assert.ok(res.alert);

    // Complete 12-step Tamil enquiry & confirm with Tamil keyword 'உறுதி'
    await engine1.handleMessage(taSession, '9840011223');
    await engine1.handleMessage(taSession, 'தவிர்');
    await engine1.handleMessage(taSession, 'தவிர்');
    await engine1.handleMessage(taSession, 'சென்னை');
    await engine1.handleMessage(taSession, 'கோயம்புத்தூர்');
    await engine1.handleMessage(taSession, 'இயந்திரங்கள்');
    await engine1.handleMessage(taSession, '5 Tons');
    await engine1.handleMessage(taSession, '20 ft container');
    await engine1.handleMessage(taSession, 'ஒருமுறை');
    await engine1.handleMessage(taSession, 'நாளை');
    res = await engine1.handleMessage(taSession, 'இல்லை');
    assert.equal(res.mode, 'confirming_customer');
    res = await engine1.handleMessage(taSession, 'உறுதி');
    assert.equal(res.mode, 'completed');
    assert.ok(res.savedLead);
    assert.match(res.reply, /உறுதிப்படுத்தப்பட்டு சேமிக்கப்பட்டது/);

    // Tanglish flow + cancel with 'Vendam'
    const { sessionId: tgSession } = engine1.getWelcomePayload();
    res = await engine1.handleMessage(tgSession, 'Enakku truck venum');
    assert.equal(res.language, 'tanglish');
    assert.equal(res.mode, 'collecting_customer');
    res = await engine1.handleMessage(tgSession, 'Vendam');
    assert.equal(res.mode, 'incomplete');
    assert.equal(res.language, 'tanglish');

    // Simulate server restart: new ChatbotEngine loads persisted history from disk
    const db2 = new LeadDatabase({ dataDir: tmpDir });
    const engine2 = new ChatbotEngine(db2);
    const restored = engine2.getSession(taSession);
    assert.ok(restored);
    assert.equal(restored.mode, 'completed');
    assert.equal(restored.language, 'ta');
    assert.ok(restored.history.length >= 10);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('10. Phase 4 LlmService uses backend credentials securely and falls back cleanly on absence/error', async () => {
  const { LlmService } = require('../src/llm');
  const kb = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'company-kb.json'), 'utf8'));

  // Without credentials -> rule-based fallback
  const unconfigured = new LlmService({ provider: 'none' });
  assert.equal(unconfigured.isConfigured(), false);
  assert.deepEqual(unconfigured.getStatus(), { llmConfigured: false, llmProvider: 'none' });
  const fallback = await unconfigured.polishApprovedReply({
    userMessage: 'Tell me about services',
    baseReply: 'Approved services summary',
    language: 'en',
    kb
  });
  assert.equal(fallback.providerUsed, 'rule-based-fallback');
  assert.equal(fallback.text, 'Approved services summary');

  // With valid OpenAI config -> uses backend fetch; key never leaks in status
  const configured = new LlmService({
    provider: 'openai',
    openaiKey: 'sk-test-secret-do-not-expose',
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: 'Polished Tamil/English KB reply' } }] })
    })
  });
  assert.equal(configured.isConfigured(), true);
  assert.equal(JSON.stringify(configured.getStatus()).includes('sk-test'), false);
  const polished = await configured.polishApprovedReply({
    userMessage: 'Services?',
    baseReply: 'Approved services summary',
    language: 'tanglish',
    kb
  });
  assert.equal(polished.providerUsed, 'openai');
  assert.equal(polished.text, 'Polished Tamil/English KB reply');

  // On upstream API failure -> seamless fallback
  const failing = new LlmService({
    provider: 'gemini',
    geminiKey: 'gm-test-secret',
    fetchImpl: async () => ({ ok: false, status: 503 })
  });
  const recovered = await failing.polishApprovedReply({
    userMessage: 'Services?',
    baseReply: 'Safe fallback text',
    language: 'ta',
    kb
  });
  assert.equal(recovered.providerUsed, 'rule-based-fallback');
  assert.equal(recovered.text, 'Safe fallback text');
});

test('11. Phase 5 NeuralTtsService handles missing credentials, provider synthesis, and fallback on error', async () => {
  const { NeuralTtsService } = require('../src/tts');

  const unconfigured = new NeuralTtsService({ provider: 'none' });
  assert.equal(unconfigured.isConfigured(), false);
  assert.equal(unconfigured.getStatus().fallbackActive, true);
  assert.equal(unconfigured.getStatus().ttsProvider, 'browser-fallback');

  const fb = await unconfigured.synthesize({ text: '**Hello** customer', language: 'en', speed: 1.2 });
  assert.equal(fb.ok, true);
  assert.equal(fb.fallback, true);
  assert.equal(fb.provider, 'browser-fallback');

  const configured = new NeuralTtsService({
    provider: 'elevenlabs',
    elevenLabsKey: 'el-secret-do-not-expose',
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => Buffer.from('FAKE_MP3_BYTES')
    })
  });
  assert.equal(configured.isConfigured(), true);
  assert.equal(JSON.stringify(configured.getStatus()).includes('el-secret'), false);
  const neural = await configured.synthesize({ text: 'வணக்கம்', language: 'ta', speed: 1.1 });
  assert.equal(neural.fallback, false);
  assert.equal(neural.provider, 'elevenlabs');
  assert.equal(neural.mimeType, 'audio/mpeg');
  assert.ok(neural.audioBase64);

  const failing = new NeuralTtsService({
    provider: 'openai',
    openaiKey: 'sk-test-secret',
    fetchImpl: async () => ({ ok: false, status: 500 })
  });
  const recovered = await failing.synthesize({ text: 'Test reply', language: 'en' });
  assert.equal(recovered.fallback, true);
  assert.equal(recovered.provider, 'browser-fallback');
});

test('12. Phase 5 VoiceAssistantController validates speed, mute, locale, and error mapping', () => {
  const { VoiceAssistantController, resolveRecognitionLocale, mapSpeechError } = require('../public/voice');
  const events = [];
  const ctrl = new VoiceAssistantController({
    onStateChange: (s) => events.push(s)
  });

  assert.equal(ctrl.setSpeed(2.5), 1.5);
  assert.equal(ctrl.setSpeed(0.2), 0.75);
  assert.equal(ctrl.setSpeed(1.15), 1.15);

  assert.equal(ctrl.getProviderDisplayLabel(), 'Browser Fallback Voice');
  ctrl.setNeuralStatus({ neuralTtsConfigured: true, ttsProvider: 'elevenlabs', fallbackActive: false });
  assert.equal(ctrl.getProviderDisplayLabel(), 'Neural TTS (elevenlabs)');

  assert.equal(resolveRecognitionLocale('auto', 'ta'), 'ta-IN');
  assert.equal(resolveRecognitionLocale('auto', 'en'), 'en-IN');
  assert.equal(resolveRecognitionLocale('ta-IN', 'en'), 'ta-IN');

  assert.match(mapSpeechError('not-allowed'), /permission denied/i);
  assert.match(mapSpeechError('unsupported'), /not supported/i);

  ctrl.setMuted(true);
  assert.equal(ctrl.muted, true);
  assert.ok(events.length >= 4);
});

test('13. Phase 5 AgentAssistant & Auth enforce role permissions, protect customer data, and support HTTP voice endpoints', async () => {
  const { Readable } = require('node:stream');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dh-agent-'));
  const db = new LeadDatabase({ dataDir: tmpDir });
  await db.saveCustomerLead({
    'Customer Name': 'Arun Kumar',
    'Mobile Number': '+91 98400 77889',
    'Pickup Location': 'Chennai',
    'Delivery Location': 'Madurai',
    'Goods Type': 'Auto Parts',
    'Approximate Weight': '3 Tons',
    'Vehicle Requirement': '19ft Closed Container',
    'Required Date': '2026-12-20'
  });
  const leads = db.getCustomerLeads();
  const leadId = leads[0]['Lead ID'];

  const { handler, auth } = createServer({ db, auth: createTestAuth(db) });

  function invoke(method, url, bodyObj = null, extraHeaders = {}) {
    return new Promise((resolve, reject) => {
      const payload = bodyObj ? JSON.stringify(bodyObj) : '';
      const req = Readable.from(payload ? [payload] : []);
      req.method = method;
      req.url = url;
      req.headers = { host: 'localhost:3000', ...extraHeaders };
      const chunks = [];
      let statusCode = 200;
      let headers = {};
      const res = {
        writeHead(code, hdrs = {}) {
          statusCode = code;
          headers = hdrs;
        },
        end(data) {
          if (data) chunks.push(Buffer.isBuffer(data) ? data : Buffer.from(String(data)));
          resolve({ statusCode, headers, body: Buffer.concat(chunks).toString('utf8') });
        }
      };
      Promise.resolve(handler(req, res)).catch(reject);
    });
  }

  try {
    // 1. Voice endpoints & Phase 5 UI elements
    const voiceStatus = await invoke('GET', '/api/voice/status');
    assert.equal(voiceStatus.statusCode, 200);
    assert.equal(JSON.parse(voiceStatus.body).ttsProvider, 'browser-fallback');

    const ttsRes = await invoke('POST', '/api/voice/tts', { text: 'Hello Daily Haulage', language: 'en', speed: 1.1 });
    assert.equal(ttsRes.statusCode, 200);
    assert.equal(JSON.parse(ttsRes.body).fallback, true);

    const html = (await invoke('GET', '/')).body;
    for (const id of ['voicePauseBtn', 'voiceStopBtn', 'voiceMuteBtn', 'voiceSelect', 'voiceSpeedRange', 'voiceTranscriptNotice', 'tab-agent', 'agentQueryInput']) {
      assert.match(html, new RegExp(`id="${id}"`), `Missing Phase 5 element #${id}`);
    }

    // 2. Unauthorized agent query must be rejected (403)
    const unauth = await invoke('POST', '/api/agent/query', { query: `Find ${leadId}` });
    assert.equal(unauth.statusCode, 403);

    // 3. Viewer role sees masked mobile number (customer data protection)
    const viewerLogin = auth.login('viewer@dailyhaulage.example', TEST_PASSCODES.viewer);
    assert.equal(viewerLogin.ok, true);
    const viewerRes = await invoke(
      'POST',
      '/api/agent/query',
      { query: `Find ${leadId}` },
      { authorization: `Bearer ${viewerLogin.token}` }
    );
    assert.equal(viewerRes.statusCode, 200);
    const viewerBody = JSON.parse(viewerRes.body);
    assert.equal(viewerBody.restrictedFieldsMasked, true);
    assert.equal(viewerBody.reply.includes('98400'), false);
    assert.match(viewerBody.reply, /\*\*\*\*\*\*7889/);

    // 4. Staff / Admin role sees full lead details & supports Tamil queries
    const staffLogin = await invoke('POST', '/api/auth/login', {
      email: 'ops@dailyhaulage.example',
      password: TEST_PASSCODES.staff
    });
    assert.equal(staffLogin.statusCode, 200);
    const staffToken = JSON.parse(staffLogin.body).token;

    const staffRes = await invoke(
      'POST',
      '/api/agent/query',
      { query: `Find ${leadId}` },
      { authorization: `Bearer ${staffToken}` }
    );
    assert.equal(staffRes.statusCode, 200);
    assert.match(JSON.parse(staffRes.body).reply, /\+91 98400 77889/);

    const tamilAgentRes = await invoke(
      'POST',
      '/api/agent/query',
      { query: 'இன்றைய புதிய விசாரணைகள்' },
      { authorization: `Bearer ${staffToken}` }
    );
    assert.equal(tamilAgentRes.statusCode, 200);
    assert.equal(JSON.parse(tamilAgentRes.body).language, 'ta');
    assert.match(JSON.parse(tamilAgentRes.body).reply, /வாடிக்கையாளர் விசாரணைகள்/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('14. Phase 6 natural route extraction (EN/TA/Tanglish), weight conversion, capacity flag, and back navigation', async () => {
  const { parseAndNormalizeWeight, extractRouteFromMessage } = require('../src/validation');

  // Weight conversions & guardrails
  assert.equal(parseAndNormalizeWeight('500').reason, 'missing_unit');
  assert.equal(parseAndNormalizeWeight('-5 tons').reason, 'non_positive');
  const kgRes = parseAndNormalizeWeight('500 kg');
  assert.equal(kgRes.valid, true);
  assert.equal(kgRes.tons, 0.5);
  assert.equal(kgRes.requiresCapacityReview, false);
  const heavyRes = parseAndNormalizeWeight('30 tons');
  assert.equal(heavyRes.valid, true);
  assert.equal(heavyRes.requiresCapacityReview, true);

  // Route extraction across EN / TA / Tanglish
  assert.deepEqual(extractRouteFromMessage('I need a truck from Coimbatore to Chennai.'), {
    pickup: 'Coimbatore',
    delivery: 'Chennai'
  });
  assert.deepEqual(extractRouteFromMessage('எனக்கு கோயம்புத்தூரிலிருந்து சென்னைக்கு லாரி வேண்டும்.'), {
    pickup: 'கோயம்புத்தூர்',
    delivery: 'சென்னை'
  });
  assert.deepEqual(extractRouteFromMessage('Enakku Coimbatore la irundhu Chennai ku truck venum.'), {
    pickup: 'Coimbatore',
    delivery: 'Chennai'
  });

  // End-to-end route pre-fill + back navigation + heavy capacity alert
  const { db, engine, tmpDir } = createTestContext();
  try {
    const { sessionId } = engine.getWelcomePayload();
    let res = await engine.handleMessage(sessionId, 'I need a truck from Coimbatore to Chennai.');
    assert.equal(res.mode, 'collecting_customer');
    assert.equal(res.draft['Pickup Location'], 'Coimbatore');
    assert.equal(res.draft['Delivery Location'], 'Chennai');

    await engine.handleMessage(sessionId, 'Priya S');
    res = await engine.handleMessage(sessionId, 'back');
    assert.match(res.reply, /full name/i);
    await engine.handleMessage(sessionId, 'Priya Subramanian');
    await engine.handleMessage(sessionId, '9842211000');
    await engine.handleMessage(sessionId, 'skip');
    res = await engine.handleMessage(sessionId, 'skip');
    // Pickup & Delivery already filled -> advances straight to Goods Type!
    assert.match(res.reply, /goods or material/i);

    await engine.handleMessage(sessionId, 'Steel Coils');
    // Unit-less weight rejected then valid heavy weight accepted
    res = await engine.handleMessage(sessionId, '28');
    assert.match(res.reply, /unit/i);
    await engine.handleMessage(sessionId, '28 tons');
    await engine.handleMessage(sessionId, '40 ft container');
    await engine.handleMessage(sessionId, 'Monthly');
    await engine.handleMessage(sessionId, '2026-12-25');
    res = await engine.handleMessage(sessionId, 'none');
    assert.equal(res.mode, 'confirming_customer');

    res = await engine.handleMessage(sessionId, 'Confirm');
    assert.equal(res.mode, 'completed');
    assert.equal(res.savedLead['Capacity Review Required'], true);
    assert.ok(db.getManagementAlerts().some((a) => a.type === 'Capacity Review Required'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('15. Phase 6 prevents duplicate lead & fleet partner submissions and preserves legacy records', async () => {
  const { db, tmpDir } = createTestContext();
  try {
    // Seed a legacy record missing newer Phase 6 columns
    fs.writeFileSync(
      path.join(tmpDir, 'customer_leads.json'),
      JSON.stringify([{ 'Lead ID': 'DH-20261201-001', 'Customer Name': 'Legacy User', 'Mobile Number': '+91 98000 00001' }]),
      'utf8'
    );
    const normalized = db.getCustomerLeads();
    assert.equal(normalized[0]['Lead ID'], 'DH-20261201-001');
    assert.equal(normalized[0]['Email Address'], 'Not Provided');
    assert.equal(normalized[0]['Trip Frequency'], 'One-time');

    const leadInput = {
      'Customer Name': 'Deepak Raj',
      'Mobile Number': '9845012345',
      'Pickup Location': 'Salem',
      'Delivery Location': 'Bengaluru',
      'Goods Type': 'Textiles',
      'Approximate Weight': '2 Tons',
      'Vehicle Requirement': '1–7 ton LCV',
      'Trip Frequency': 'One-time',
      'Required Date': '2026-12-22'
    };
    const first = await db.saveCustomerLead(leadInput);
    assert.equal(first.duplicate, false);
    const second = await db.saveCustomerLead(leadInput);
    assert.equal(second.duplicate, true);
    assert.equal(second.record['Lead ID'], first.record['Lead ID']);
    assert.equal(db.getCustomerLeads().length, 2); // 1 legacy + 1 new, no duplicate!

    const partnerInput = {
      'Partner Name': 'Murugan Transport',
      'Mobile Number': '9894011223',
      'Vehicle Type': 'Tipper',
      'Number of Vehicles': '2',
      'Vehicle Registration Details': 'TN-30-AA-9090',
      'City': 'Salem',
      'Preferred Routes': 'Salem - Hosur',
      'Availability': 'Immediate'
    };
    const p1 = await db.saveFleetPartner(partnerInput);
    assert.equal(p1.duplicate, false);
    const p2 = await db.saveFleetPartner(partnerInput);
    assert.equal(p2.duplicate, true);
    assert.equal(db.getFleetPartners().length, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('16. Phase 6 secures admin endpoints, filters leads/partners, updates statuses, adds internal notes, and exports CSV', async () => {
  const { Readable } = require('node:stream');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dh-admin-'));
  const db = new LeadDatabase({ dataDir: tmpDir });
  const { record: lead } = await db.saveCustomerLead({
    'Customer Name': 'Kavitha Nair',
    'Mobile Number': '9847055667',
    'Email Address': 'kavitha@nair.example',
    'Pickup Location': 'Kochi',
    'Delivery Location': 'Coimbatore',
    'Goods Type': 'Spices',
    'Approximate Weight': '3 Tons',
    'Vehicle Requirement': '20 ft container',
    'Trip Frequency': 'Weekly',
    'Required Date': '2026-12-28'
  });
  const { record: partner } = await db.saveFleetPartner({
    'Partner Name': 'Kovai Carriers',
    'Mobile Number': '9843011223',
    'Vehicle Type': '20 ft container',
    'Number of Vehicles': '3',
    'Vehicle Registration Details': 'TN-37-CC-7788',
    'City': 'Coimbatore',
    'Preferred Routes': 'Coimbatore - Kochi',
    'Availability': 'Weekdays'
  });

  const { handler, auth } = createServer({ db, auth: createTestAuth(db) });

  function invoke(method, url, bodyObj = null, extraHeaders = {}) {
    return new Promise((resolve, reject) => {
      const payload = bodyObj ? JSON.stringify(bodyObj) : '';
      const req = Readable.from(payload ? [payload] : []);
      req.method = method;
      req.url = url;
      req.headers = { host: 'localhost:3000', ...extraHeaders };
      const chunks = [];
      let statusCode = 200;
      let headers = {};
      const res = {
        writeHead(code, hdrs = {}) {
          statusCode = code;
          headers = hdrs;
        },
        end(data) {
          if (data) chunks.push(Buffer.isBuffer(data) ? data : Buffer.from(String(data)));
          resolve({ statusCode, headers, body: Buffer.concat(chunks).toString('utf8') });
        }
      };
      Promise.resolve(handler(req, res)).catch(reject);
    });
  }

  try {
    // Unauthenticated admin reads & writes rejected (401)
    assert.equal((await invoke('GET', '/api/leads')).statusCode, 401);
    assert.equal((await invoke('GET', '/api/partners')).statusCode, 401);
    assert.equal((await invoke('PATCH', `/api/leads/${lead['Lead ID']}`, { 'Lead Status': 'Qualified' })).statusCode, 401);

    // Viewer can read masked PII only and cannot write (403)
    const viewerToken = auth.login('v@dh.example', TEST_PASSCODES.viewer).token;
    const viewerLeads = await invoke('GET', '/api/leads', null, { authorization: `Bearer ${viewerToken}` });
    assert.equal(viewerLeads.statusCode, 200);
    const vLead = JSON.parse(viewerLeads.body).leads[0];
    assert.equal(vLead['Mobile Number'], '******5667');
    assert.equal(vLead['Email Address'], '***@***');
    assert.equal(Object.hasOwn(vLead, 'Internal Notes'), false);
    assert.equal(
      (await invoke('PATCH', `/api/leads/${lead['Lead ID']}`, { 'Lead Status': 'Qualified' }, { authorization: `Bearer ${viewerToken}` })).statusCode,
      403
    );

    // Staff/Admin can search, filter, update status, add internal notes, approve partner, and export CSV
    const adminToken = auth.login('admin@dh.example', TEST_PASSCODES.admin).token;
    const searchRes = await invoke('GET', '/api/leads?q=Kochi&status=New', null, { authorization: `Bearer ${adminToken}` });
    assert.equal(searchRes.statusCode, 200);
    assert.equal(JSON.parse(searchRes.body).leads.length, 1);

    const statusUpdate = await invoke(
      'PATCH',
      `/api/leads/${lead['Lead ID']}`,
      { 'Lead Status': 'Qualified' },
      { authorization: `Bearer ${adminToken}` }
    );
    assert.equal(statusUpdate.statusCode, 200);
    assert.equal(JSON.parse(statusUpdate.body).lead['Lead Status'], 'Qualified');

    const noteRes = await invoke(
      'POST',
      `/api/leads/${lead['Lead ID']}/notes`,
      { note: 'Called customer; quote pending operations approval.' },
      { authorization: `Bearer ${adminToken}` }
    );
    assert.equal(noteRes.statusCode, 200);
    assert.equal(JSON.parse(noteRes.body).lead['Internal Notes'].length, 1);

    const approvePartner = await invoke(
      'PATCH',
      `/api/partners/${partner['Fleet Partner ID']}`,
      { verificationStatus: 'Approved' },
      { authorization: `Bearer ${adminToken}` }
    );
    assert.equal(approvePartner.statusCode, 200);
    assert.equal(JSON.parse(approvePartner.body).partner['Verification Status'], 'Approved');

    const partnerCsv = await invoke('GET', '/api/export/fleet_partner', null, { authorization: `Bearer ${adminToken}` });
    assert.equal(partnerCsv.statusCode, 200);
    assert.match(partnerCsv.body, /Fleet Partner ID,Partner Name,Mobile Number/);

    // Phase 6 Admin UI controls present in HTML
    const uiHtml = (await invoke('GET', '/')).body;
    for (const id of [
      'adminAuthGate',
      'leadSearchInput',
      'leadStatusFilter',
      'leadVehicleFilter',
      'partnerSearchInput',
      'partnerStatusFilter',
      'leadDetailsModal',
      'leadNoteForm',
      'exportLeadsBtn',
      'exportPartnersBtn'
    ]) {
      assert.match(uiHtml, new RegExp(`id="${id}"`), `Missing Phase 6 UI element #${id}`);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('17. Phase 6 Tanglish enquiry flow (route pre-fill + Sari confirmation) and Fleet Partner validation/edit', async () => {
  const { db, engine, tmpDir } = createTestContext();
  try {
    // 1. Tanglish end-to-end flow
    const { sessionId: tgId } = engine.getWelcomePayload();
    let res = await engine.handleMessage(tgId, 'Enakku Coimbatore la irundhu Chennai ku truck venum.');
    assert.equal(res.language, 'tanglish');
    assert.equal(res.mode, 'collecting_customer');
    assert.equal(res.draft['Pickup Location'], 'Coimbatore');
    assert.equal(res.draft['Delivery Location'], 'Chennai');

    await engine.handleMessage(tgId, 'Senthil Kumar');
    await engine.handleMessage(tgId, '9843012345');
    await engine.handleMessage(tgId, 'skip');
    res = await engine.handleMessage(tgId, 'skip');
    assert.match(res.reply, /goods \/ material/i);
    await engine.handleMessage(tgId, 'Cotton Bales');
    await engine.handleMessage(tgId, '6 tons');
    await engine.handleMessage(tgId, '20 ft container');
    await engine.handleMessage(tgId, 'Weekly');
    await engine.handleMessage(tgId, '2026-12-30');
    res = await engine.handleMessage(tgId, 'none');
    assert.equal(res.mode, 'confirming_customer');
    res = await engine.handleMessage(tgId, 'Sari');
    assert.equal(res.mode, 'completed');
    assert.ok(res.savedLead);
    assert.equal(res.savedLead['Pickup Location'], 'Coimbatore');
    assert.equal(res.savedLead['Delivery Location'], 'Chennai');

    // 2. Fleet Partner validation & pre-confirm edit
    const { sessionId: fpId } = engine.getWelcomePayload();
    await engine.handleMessage(fpId, 'I want to register my vehicle as a fleet partner.');
    await engine.handleMessage(fpId, 'Ramesh Transport');
    res = await engine.handleMessage(fpId, '12345'); // invalid mobile
    assert.match(res.reply, /10-digit Indian mobile/i);
    await engine.handleMessage(fpId, '9894455667');
    await engine.handleMessage(fpId, 'skip');
    await engine.handleMessage(fpId, 'skip');
    await engine.handleMessage(fpId, 'Tipper');
    res = await engine.handleMessage(fpId, '0'); // invalid vehicle count
    assert.match(res.reply, /positive number/i);
    await engine.handleMessage(fpId, '3');
    await engine.handleMessage(fpId, 'TN-38-XY-1111');
    await engine.handleMessage(fpId, 'Coimbatore');
    await engine.handleMessage(fpId, 'Coimbatore - Erode');
    await engine.handleMessage(fpId, 'Immediate');
    res = await engine.handleMessage(fpId, 'none');
    assert.equal(res.mode, 'confirming_partner');

    res = await engine.handleMessage(fpId, 'Edit City');
    await engine.handleMessage(fpId, 'Tiruppur');
    res = await engine.handleMessage(fpId, 'Confirm');
    assert.equal(res.mode, 'completed');
    assert.equal(res.savedPartner['City'], 'Tiruppur');
    assert.equal(db.getFleetPartners().length, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('18. Phase 7 validates fleet partner transitions, preserves legacy statuses, and masks viewer registration details', async () => {
  const { Readable } = require('node:stream');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dh-phase7-'));
  const db = new LeadDatabase({ dataDir: tmpDir, appsScriptUrl: '', managementWebhookUrl: '' });
  const makePartner = (id, status) => ({
    'Fleet Partner ID': id,
    'Partner Name': id,
    'Mobile Number': '9876543210',
    'Email Address': 'partner@example.test',
    'Company Name': 'Test Fleet',
    'Vehicle Type': '20 ft container',
    'Number of Vehicles': '1',
    'Vehicle Registration Details': `TN-00-${id.slice(-2)}-1234`,
    City: 'Chennai',
    'Preferred Routes': 'Chennai - Madurai',
    Availability: 'Weekdays',
    'Additional Details': 'Test record',
    'Verification Status': status
  });
  const records = [
    makePartner('FP-PENDING-01', 'Pending Verification (Test)'),
    makePartner('FP-PENDING-02', 'Pending Verification (Test)'),
    makePartner('FP-PENDING-03', 'Pending Verification (Test)'),
    makePartner('FP-PENDING-04', 'Pending Verification (Test)'),
    makePartner('FP-REVIEW-01', 'Under Review'),
    makePartner('FP-REVIEW-02', 'Under Review'),
    makePartner('FP-REVIEW-03', 'Under Review'),
    makePartner('FP-APPROVED-01', 'Approved'),
    makePartner('FP-APPROVED-02', 'Approved'),
    makePartner('FP-REJECTED-01', 'Rejected'),
    makePartner('FP-REJECTED-02', 'Rejected'),
    makePartner('FP-LEGACY-PENDING', 'Pending Verification (Sample)'),
    makePartner('FP-LEGACY-VERIFIED', 'Sample Verified'),
    makePartner('FP-LEGACY-APPROVE', 'Pending Verification (Sample)'),
    makePartner('FP-LEGACY-REJECT', 'Sample Verified')
  ];
  fs.writeFileSync(path.join(tmpDir, 'fleet_partner_enquiries.json'), `${JSON.stringify(records, null, 2)}\n`, 'utf8');

  const { handler, auth } = createServer({ db, auth: createTestAuth(db) });
  function invoke(method, url, bodyObj = null, extraHeaders = {}) {
    return new Promise((resolve, reject) => {
      const payload = bodyObj ? JSON.stringify(bodyObj) : '';
      const req = Readable.from(payload ? [payload] : []);
      req.method = method;
      req.url = url;
      req.headers = { host: 'localhost:3000', ...extraHeaders };
      const chunks = [];
      let statusCode = 200;
      const res = {
        writeHead(code) {
          statusCode = code;
        },
        end(data) {
          if (data) chunks.push(Buffer.isBuffer(data) ? data : Buffer.from(String(data)));
          resolve({ statusCode, body: Buffer.concat(chunks).toString('utf8') });
        }
      };
      Promise.resolve(handler(req, res)).catch(reject);
    });
  }

  try {
    const rawBeforeRead = fs.readFileSync(path.join(tmpDir, 'fleet_partner_enquiries.json'), 'utf8');
    const partnersRead = await invoke('GET', '/api/partners');
    assert.equal(partnersRead.statusCode, 401);
    assert.equal((await invoke('PATCH', '/api/partners/FP-PENDING-01', { verificationStatus: 'Under Review' })).statusCode, 401);
    assert.equal(fs.readFileSync(path.join(tmpDir, 'fleet_partner_enquiries.json'), 'utf8'), rawBeforeRead);

    const viewerToken = auth.login('viewer@dh.example', TEST_PASSCODES.viewer).token;
    const staffToken = auth.login('staff@dh.example', TEST_PASSCODES.staff).token;
    const adminToken = auth.login('admin@dh.example', TEST_PASSCODES.admin).token;
    const viewerHeaders = { authorization: `Bearer ${viewerToken}` };
    const staffHeaders = { authorization: `Bearer ${staffToken}` };
    const adminHeaders = { authorization: `Bearer ${adminToken}` };

    const viewerList = await invoke('GET', '/api/partners', null, viewerHeaders);
    assert.equal(viewerList.statusCode, 200);
    const viewerPartner = JSON.parse(viewerList.body).partners.find((p) => p['Fleet Partner ID'] === 'FP-PENDING-01');
    assert.equal(viewerPartner['Mobile Number'], '******3210');
    assert.equal(viewerPartner['Email Address'], '***@***');
    assert.equal(viewerPartner['Vehicle Registration Details'], '******');
    assert.equal((await invoke('GET', '/api/partners?q=TN-00-01-1234', null, viewerHeaders)).body.includes('FP-PENDING-01'), false);

    const staffList = await invoke('GET', '/api/partners', null, staffHeaders);
    const adminList = await invoke('GET', '/api/partners', null, adminHeaders);
    assert.equal(JSON.parse(staffList.body).partners[0]['Vehicle Registration Details'].startsWith('TN-00-'), true);
    assert.equal(JSON.parse(adminList.body).partners[0]['Vehicle Registration Details'].startsWith('TN-00-'), true);

    const viewerCsv = await invoke('GET', '/api/export/fleet_partner', null, viewerHeaders);
    const staffCsv = await invoke('GET', '/api/export/fleet_partner', null, staffHeaders);
    const adminCsv = await invoke('GET', '/api/export/fleet_partner', null, adminHeaders);
    assert.equal(viewerCsv.statusCode, 200);
    assert.equal(viewerCsv.body.includes('TN-00-01-1234'), false);
    assert.equal(viewerCsv.body.includes('9876543210'), false);
    assert.equal(viewerCsv.body.includes('partner@example.test'), false);
    assert.equal(viewerCsv.body.includes('******3210'), true);
    assert.equal(viewerCsv.body.includes('***@***'), true);
    assert.equal(staffCsv.body.includes('TN-00-01-1234'), true);
    assert.equal(adminCsv.body.includes('TN-00-01-1234'), true);

    const patch = async (id, verificationStatus, headers = adminHeaders) =>
      invoke('PATCH', `/api/partners/${id}`, { verificationStatus }, headers);
    assert.equal((await patch('FP-PENDING-01', 'Under Review')).statusCode, 200);
    assert.equal((await patch('FP-PENDING-01', 'Under Review')).statusCode, 200);
    assert.equal((await patch('FP-REVIEW-01', 'Approved')).statusCode, 200);
    assert.equal((await patch('FP-REVIEW-02', 'Rejected')).statusCode, 200);
    assert.equal((await patch('FP-REVIEW-03', 'Pending Verification (Test)')).statusCode, 200);
    assert.equal((await patch('FP-PENDING-02', 'Approved')).statusCode, 200);
    assert.equal((await patch('FP-PENDING-03', 'Rejected')).statusCode, 200);
    assert.equal((await patch('FP-APPROVED-01', 'Pending Verification (Test)')).statusCode, 200);
    assert.equal((await patch('FP-REJECTED-01', 'Pending Verification (Test)')).statusCode, 200);
    assert.equal((await patch('FP-LEGACY-PENDING', 'Under Review', staffHeaders)).statusCode, 200);
    assert.equal((await patch('FP-LEGACY-APPROVE', 'Approved', staffHeaders)).statusCode, 200);
    assert.equal((await patch('FP-LEGACY-REJECT', 'Rejected', staffHeaders)).statusCode, 200);

    assert.equal((await patch('FP-PENDING-04', 'Under Review')).statusCode, 200);
    assert.equal((await patch('FP-PENDING-04', 'Rejected')).statusCode, 200);
    assert.equal((await patch('FP-APPROVED-02', 'Rejected')).statusCode, 400);
    assert.equal((await patch('FP-REJECTED-02', 'Approved')).statusCode, 400);
    assert.equal((await patch('FP-PENDING-04', 'Not a status')).statusCode, 400);
    assert.equal((await patch('FP-PENDING-01', 'Approved', viewerHeaders)).statusCode, 403);

    const reviewFilter = await invoke('GET', '/api/partners?status=Under%20Review', null, adminHeaders);
    assert.equal(JSON.parse(reviewFilter.body).partners.some((p) => p['Fleet Partner ID'] === 'FP-LEGACY-PENDING'), true);
    const legacyFilter = await invoke('GET', '/api/partners?status=Sample%20Verified', null, adminHeaders);
    assert.equal(JSON.parse(legacyFilter.body).partners.some((p) => p['Fleet Partner ID'] === 'FP-LEGACY-VERIFIED'), true);
    assert.equal((await patch('FP-LEGACY-VERIFIED', 'Pending Verification (Test)')).statusCode, 200);
    const afterUpdates = JSON.parse(fs.readFileSync(path.join(tmpDir, 'fleet_partner_enquiries.json'), 'utf8'));
    assert.equal(afterUpdates.find((p) => p['Fleet Partner ID'] === 'FP-LEGACY-PENDING')['Verification Status'], 'Under Review');
    assert.equal(afterUpdates.find((p) => p['Fleet Partner ID'] === 'FP-LEGACY-VERIFIED')['Verification Status'], 'Pending Verification (Test)');
    assert.equal(afterUpdates.find((p) => p['Fleet Partner ID'] === 'FP-APPROVED-02')['Verification Status'], 'Approved');
    assert.ok(db.getAuditLogs(50).some((entry) => entry.action === 'partner_status_updated' && entry.actor === 'admin@dh.example'));

    const statusCounts = computeAnalytics(db).summary;
    const expectedPending = db.getFleetPartners().filter((p) =>
      String(p['Verification Status']).startsWith('Pending') || p['Verification Status'] === 'Under Review'
    ).length;
    assert.equal(statusCounts.pendingFleetPartners, expectedPending);

    const uiHtml = (await invoke('GET', '/')).body;
    assert.match(uiHtml, /<option value="Under Review">Under Review<\/option>/);
    assert.match(uiHtml, /<option value="Pending Verification \(Sample\)">/);
    assert.match(uiHtml, /<option value="Sample Verified">/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('19. Auth requires unique strong passcodes and preserves role-specific authentication', () => {
  let missingError;
  try {
    new AuthSessionStore({ env: {} });
  } catch (error) {
    missingError = error;
  }
  assert.ok(missingError);
  assert.match(missingError.message, /ADMIN_PASSCODE, STAFF_PASSCODE, VIEWER_PASSCODE/);
  assert.equal(missingError.message.includes(TEST_PASSCODES.admin), false);

  const baseEnv = {
    ADMIN_PASSCODE: TEST_PASSCODES.admin,
    STAFF_PASSCODE: TEST_PASSCODES.staff,
    VIEWER_PASSCODE: TEST_PASSCODES.viewer
  };
  assert.throws(
    () => new AuthSessionStore({
      env: {
        ADMIN_PASSCODE: TEST_PASSCODES.admin,
        STAFF_PASSCODE: TEST_PASSCODES.staff,
        VIEWER_PASSCODE: ''
      }
    }),
    /at least 32 characters/
  );
  assert.throws(
    () => new AuthSessionStore({ env: { ...baseEnv, VIEWER_PASSCODE: 'short' } }),
    /at least 32 characters/
  );
  assert.throws(
    () => new AuthSessionStore({ env: { ...baseEnv, VIEWER_PASSCODE: ' '.repeat(32) } }),
    /at least 32 characters/
  );
  assert.throws(
    () => new AuthSessionStore({
      env: {
        ADMIN_PASSCODE: TEST_PASSCODES.admin,
        STAFF_PASSCODE: TEST_PASSCODES.admin,
        VIEWER_PASSCODE: TEST_PASSCODES.viewer
      }
    }),
    /distinct passcodes/
  );

  const auth = new AuthSessionStore({ env: baseEnv });
  for (const [role, passcode] of Object.entries(TEST_PASSCODES)) {
    const result = auth.login(`${role}@dailyhaulage.example`, passcode);
    assert.equal(result.ok, true);
    assert.equal(result.user.role, role);
    assert.equal(JSON.stringify(result).includes(passcode), false);
  }
  assert.equal(auth.login('unknown@dailyhaulage.example', 'not-the-configured-passcode').statusCode, 401);
});

test('20. Analytics CSV neutralizes formula/control prefixes and preserves ordinary cells and CSV quoting', () => {
  const labels = [
    '=1+1',
    '+SUM(1,1)',
    '-1+1',
    '@SUM(A1:A2)',
    ' =1+1',
    '\t=1+1',
    '\r=1+1',
    '\n=1+1',
    '\u0000=1+1',
    '\u007F=1+1',
    '\u0085=1+1',
    '\uFEFF=1+1',
    'Safe =1+1'
  ];
  const csv = exportAnalyticsCsv({
    summary: {
      totalEnquiries: -7,
      pendingEnquiries: 0,
      approvedEnquiries: 0,
      rejectedEnquiries: 0,
      conversionRate: 0,
      totalFleetPartners: 0,
      activeFleetPartners: 0,
      openAlerts: 0,
      resolvedAlerts: 0
    },
    statusDistribution: labels.map((label) => ({ label, count: 1 })),
    vehicleTypeDistribution: [{ label: '=HYPERLINK("https://example.test","open"),safe', count: 1 }],
    monthlyEnquiryTrends: [{ month: '2026-12', count: 1 }],
    weeklyRegistrationTrends: []
  });
  const rows = parseCsvRows(csv);
  const statusLabels = rows.filter((row) => row[0] === 'Status Distribution').map((row) => row[1]);

  assert.deepEqual(statusLabels, [
    "'=1+1",
    "'+SUM(1,1)",
    "'-1+1",
    "'@SUM(A1:A2)",
    "' =1+1",
    "'\t=1+1",
    "'\r=1+1",
    "'\n=1+1",
    "'\u0000=1+1",
    "'\u007F=1+1",
    "'\u0085=1+1",
    "'\uFEFF=1+1",
    'Safe =1+1'
  ]);
  assert.deepEqual(
    rows.find((row) => row[0] === 'Vehicle Distribution'),
    ['Vehicle Distribution', `'=HYPERLINK("https://example.test","open"),safe`, '1']
  );
  assert.deepEqual(rows.find((row) => row[1] === 'Total Customer Enquiries'), [
    'Summary',
    'Total Customer Enquiries',
    '-7'
  ]);
  assert.deepEqual(rows.find((row) => row[0] === 'Monthly Trend'), ['Monthly Trend', '2026-12', '1']);
});

test('21. Company workflow FAQs answer in English, Tamil, and Tanglish without exposing internal credentials', async () => {
  const { engine, tmpDir } = createTestContext();
  const faqCases = {
    en: [
      ['What does Daily Haulage do?', /B2B road transport/i],
      ['What services does the company provide?', /Full Truck Load \(FTL\)/i],
      ['How can customers submit transport enquiries?', /one question at a time/i],
      ['How are customer enquiries handled?', /saved as a lead/i],
      ['How can fleet partners register?', /fleet partner enquiry option/i],
      ['What is the role of staff?', /Internal staff workflow/i],
      ['What does the admin manage?', /Internal administrator workflow/i]
    ],
    ta: [
      ['டெய்லி ஹாலேஜ் நிறுவனம் என்ன செய்கிறது?', /[\u0B80-\u0BFF]/],
      ['நிறுவனம் என்ன சேவைகளை வழங்குகிறது?', /[\u0B80-\u0BFF]/],
      ['போக்குவரத்து விசாரணையை எப்படி சமர்ப்பிப்பது?', /[\u0B80-\u0BFF]/],
      ['வாடிக்கையாளர் விசாரணைகள் எவ்வாறு கையாளப்படுகின்றன?', /[\u0B80-\u0BFF]/],
      ['வாகன கூட்டாளியாக எப்படி பதிவு செய்வது?', /[\u0B80-\u0BFF]/],
      ['பணியாளர்களின் பங்கு என்ன?', /[\u0B80-\u0BFF]/],
      ['நிர்வாகி என்ன நிர்வகிக்கிறார்?', /[\u0B80-\u0BFF]/]
    ],
    tanglish: [
      ['Daily Haulage enna pannum?', /B2B road transport/i],
      ['Company enna services provide pannudhu?', /Full Truck Load \(FTL\)/i],
      ['Customers transport enquiry eppadi submit pannalaam?', /one question at a time/i],
      ['Customer enquiry eppadi handle pannuvanga?', /internal-a track/i],
      ['Fleet partners eppadi register pannalaam?', /fleet partner enquiry option/i],
      ['Staff-oda role enna?', /Internal staff workflow/i],
      ['Admin enna manage pannuvanga?', /Internal admin workflow/i]
    ]
  };

  try {
    for (const [language, cases] of Object.entries(faqCases)) {
      for (const [question, expected] of cases) {
        const { sessionId } = engine.createSession(undefined, language);
        const response = await engine.handleMessage(sessionId, question, { languagePreference: language });
        assert.match(response.reply, expected, `${language} FAQ failed for: ${question}`);
        assert.equal(response.mode, 'idle');
        assert.doesNotMatch(response.reply, /github|supabase|service[_ -]?role|api key/i);
      }
    }

    const kb = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'company-kb.json'), 'utf8'));
    for (const item of kb.faq.filter((entry) => [
      'company-services',
      'company-about',
      'customer-enquiry-submission',
      'customer-enquiry-handling',
      'fleet-partner-registration',
      'staff-role',
      'admin-role'
    ].includes(entry.id))) {
      assert.ok(item.answer);
      assert.ok(item.answerTa);
      assert.ok(item.answerTanglish);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('22. DATA_DIR defaults to local storage and creates missing custom storage outside the app directory', () => {
  const expectedDefault = path.resolve(__dirname, '..', 'data');
  assert.equal(resolveDataDir(undefined), expectedDefault);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dh-data-dir-'));
  const customDir = path.join(tmpDir, 'persistent', 'runtime');
  const previousDataDir = process.env.DATA_DIR;
  try {
    process.env.DATA_DIR = customDir;
    const db = new LeadDatabase();
    assert.equal(db.dataDir, fs.realpathSync(customDir));
    for (const filename of [
      'customer_leads.json',
      'fleet_partner_enquiries.json',
      'management_alerts.json',
      'conversations.json',
      'sync_queue.json',
      'audit_logs.json'
    ]) {
      assert.equal(fs.readFileSync(path.join(customDir, filename), 'utf8'), '[]\n');
    }
    assert.equal(fs.existsSync(path.join(customDir, 'company-kb.json')), false);
  } finally {
    if (previousDataDir === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = previousDataDir;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('23. DATA_DIR rejects relative, root, application-local, and unavailable storage paths', () => {
  assert.throws(() => resolveDataDir('relative-storage'), /DATA_DIR must be an absolute path/);
  assert.throws(
    () => resolveDataDir(path.parse(path.resolve(os.tmpdir())).root),
    /DATA_DIR must not point to a filesystem root/
  );
  assert.throws(
    () => resolveDataDir(path.join(__dirname, '..', 'local-storage')),
    /DATA_DIR must be outside the application directory/
  );

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dh-data-dir-error-'));
  try {
    const blockerFile = path.join(tmpDir, 'not-a-directory');
    fs.writeFileSync(blockerFile, 'test fixture\n', 'utf8');
    assert.throws(
      () => new LeadDatabase({ dataDir: path.join(blockerFile, 'runtime') }),
      /Unable to prepare DATA_DIR/
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('24. Startup preserves existing custom-store files and keeps the bundled knowledge base available', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dh-data-dir-preserve-'));
  const customDir = path.join(tmpDir, 'runtime');
  fs.mkdirSync(customDir);
  const existingFiles = {
    'customer_leads.json': '[{"testMarker":"preserve-this-record"}]\n',
    'fleet_partner_enquiries.json': '[]\n',
    'management_alerts.json': '[]\n',
    'conversations.json': '[]\n',
    'sync_queue.json': '[]\n',
    'audit_logs.json': '[]\n',
    'auth_sessions.json': '[]\n',
    'integration_settings.json': '{}\n'
  };

  try {
    for (const [filename, contents] of Object.entries(existingFiles)) {
      fs.writeFileSync(path.join(customDir, filename), contents, 'utf8');
    }
    const originalHashes = Object.keys(existingFiles).map((filename) => [
      filename,
      crypto.createHash('sha256').update(fs.readFileSync(path.join(customDir, filename))).digest('hex')
    ]);

    const db = new LeadDatabase({ dataDir: customDir });
    const auth = createTestAuth(db);
    const chatbot = new ChatbotEngine(db);
    const agent = new AgentAssistant(db);
    assert.equal(auth.dataDir, db.dataDir);
    assert.equal(chatbot.kb.companyName, agent.kb.companyName);
    assert.ok(chatbot.kb.faq.length > 0);
    assert.equal(fs.existsSync(path.join(customDir, 'company-kb.json')), false);

    const updatedHashes = Object.keys(existingFiles).map((filename) => [
      filename,
      crypto.createHash('sha256').update(fs.readFileSync(path.join(customDir, filename))).digest('hex')
    ]);
    assert.deepEqual(updatedHashes, originalHashes);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
