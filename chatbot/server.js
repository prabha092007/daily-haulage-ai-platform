const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { LeadDatabase } = require('./src/db');
const { ChatbotEngine } = require('./src/chatbot');
const { NeuralTtsService } = require('./src/tts');
const { AgentAssistant } = require('./src/agent');
const { AuthSessionStore, hashToken } = require('./src/auth');
const { computeAnalytics, exportAnalyticsCsv } = require('./src/analytics');

const GUEST_CAPABILITY_COOKIE = 'dh_guest';
const DEFAULT_GUEST_CAPABILITY_TTL_MS = 24 * 60 * 60 * 1000;

function loadEnvFile(envPath) {
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim();
    if (key && process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.csv': 'text/csv; charset=utf-8'
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; media-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'self' https://www.dailyhaulage.in https://dailyhaulage.in https://staging.dailyhaulage.in https://dailyhaulage-landing-page.vercel.app http://localhost:5173 http://localhost:4173;"
};

function sendJson(res, statusCode, data, headers = {}) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    ...SECURITY_HEADERS,
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    ...headers
  });
  res.end(body);
}

function getGuestCookie(req) {
  const entry = String(req.headers.cookie || '')
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${GUEST_CAPABILITY_COOKIE}=`));
  if (!entry) return null;

  const value = entry.slice(GUEST_CAPABILITY_COOKIE.length + 1);
  const separator = value.indexOf('.');
  if (separator <= 0) return null;
  const sessionId = value.slice(0, separator);
  const capability = value.slice(separator + 1);
  if (!/^[a-f0-9]{64}$/i.test(capability)) return null;
  return { sessionId, capability };
}

function isSecureRequest(req) {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  return Boolean(req.socket && req.socket.encrypted) || forwardedProto === 'https';
}

function isSameOriginRequest(req) {
  if (!req.headers.origin) return false;
  const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (!hostHeader) return false;
  try {
    const origin = new URL(req.headers.origin);
    const protocol = isSecureRequest(req) ? 'https:' : 'http:';
    return origin.protocol === protocol &&
      origin.host.toLowerCase() === hostHeader;
  } catch {
    return false;
  }
}

function guestCookieHeader(req, value, maxAgeSeconds) {
  const secure = isSecureRequest(req) ? '; Secure' : '';
  return `${GUEST_CAPABILITY_COOKIE}=${value}; HttpOnly; SameSite=Strict; Path=/api/chat; Max-Age=${maxAgeSeconds}${secure}`;
}

function clearGuestCookieHeader(req) {
  return guestCookieHeader(req, '', 0);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1024 * 1024) {
        reject(new Error('Request body too large'));
      }
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function createServer(options = {}) {
  const rootDir = __dirname;
  loadEnvFile(path.join(rootDir, '.env'));

  const db = options.db || new LeadDatabase({ dataDir: options.dataDir });
  const chatbot = options.chatbot || new ChatbotEngine(db);
  const tts = options.tts || new NeuralTtsService();
  const agent = options.agent || new AgentAssistant(db);
  const auth = options.auth || new AuthSessionStore({ dataDir: db.dataDir });
  const publicDir = path.join(rootDir, 'public');
  const configuredGuestTtl = options.guestCapabilityTtlMs ?? process.env.GUEST_CAPABILITY_TTL_MS;
  const guestCapabilityTtlMs = configuredGuestTtl === undefined || configuredGuestTtl === ''
    ? DEFAULT_GUEST_CAPABILITY_TTL_MS
    : Number(configuredGuestTtl);
  if (!Number.isSafeInteger(guestCapabilityTtlMs) || guestCapabilityTtlMs <= 0) {
    throw new Error('GUEST_CAPABILITY_TTL_MS must be a positive safe integer.');
  }

  const handler = async (req, res) => {
    try {
      const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      const pathname = url.pathname;
      if (pathname.startsWith('/api/chat/') && req.method === 'POST' && !isSameOriginRequest(req)) {
        return sendJson(res, 403, { error: 'Request origin rejected.' });
      }

      // API Routes
      if (pathname === '/api/health' && req.method === 'GET') {
        return sendJson(res, 200, {
          ok: true,
          service: 'Daily Haulage AI Assistant',
          integration: {
            ...db.getIntegrationStatus(),
            ...chatbot.llm.getStatus(),
            ...tts.getStatus()
          },
          timestamp: new Date().toISOString()
        });
      }

      if (pathname === '/api/auth/login' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const result = auth.login(body.email, body.password);
        if (!result.ok) {
          db.recordAudit({ actor: body.email || 'unknown', role: 'anonymous', action: 'login_failed', summary: result.error });
          return sendJson(res, result.statusCode, { error: result.error });
        }
        db.recordAudit({ actor: result.user.email, role: result.user.role, action: 'login_success', summary: `Signed in as ${result.user.role}` });
        return sendJson(res, 200, { ok: true, token: result.token, user: result.user });
      }

      if (pathname === '/api/auth/session' && req.method === 'GET') {
        const user = auth.authenticateHeader(req.headers.authorization);
        return sendJson(res, 200, { authenticated: Boolean(user), user });
      }

      if (pathname === '/api/auth/logout' && req.method === 'POST') {
        const user = auth.authenticateHeader(req.headers.authorization);
        auth.logoutHeader(req.headers.authorization);
        if (user) {
          db.recordAudit({ actor: user.email, role: user.role, action: 'logout', summary: 'Signed out' });
        }
        return sendJson(res, 200, { ok: true });
      }

      if (pathname === '/api/voice/status' && req.method === 'GET') {
        return sendJson(res, 200, tts.getStatus());
      }

      if (pathname === '/api/voice/tts' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const result = await tts.synthesize({
          text: body.text,
          language: body.language,
          voiceId: body.voiceId,
          speed: body.speed
        });
        return sendJson(res, 200, result);
      }

      if (pathname === '/api/agent/query' && req.method === 'POST') {
        const user = auth.authenticateHeader(req.headers.authorization);
        const body = await readJsonBody(req);
        const result = agent.handleQuery({
          query: body.query,
          role: user ? user.role : 'unauthorized',
          languagePreference: body.languagePreference
        });
        if (!result.authorized) {
          return sendJson(res, result.statusCode || 403, { error: result.error });
        }
        return sendJson(res, 200, result);
      }

      const getChatSessionOwnerId = () => auth.getSessionIdentity(req.headers.authorization);
      const authorizeChatSession = (session) => {
        const ownerId = getChatSessionOwnerId();
        if (session.ownerId) {
          return ownerId && session.ownerId === ownerId;
        }

        if (ownerId) return false;
        const guestCookie = getGuestCookie(req);
        if (!guestCookie || guestCookie.sessionId !== session.id ||
            !session.guestCapabilityHash || session.guestCapabilityRevokedAt) return false;
        const createdAt = Date.parse(session.guestCapabilityCreatedAt);
        const expiresAt = Date.parse(session.guestCapabilityExpiresAt);
        if (!Number.isFinite(createdAt) || !Number.isFinite(expiresAt) ||
            createdAt > Date.now() || expiresAt <= Date.now() || expiresAt <= createdAt) return false;
        const capabilityHash = Buffer.from(hashToken(guestCookie.capability), 'hex');
        const expectedHash = Buffer.from(session.guestCapabilityHash, 'hex');
        if (capabilityHash.length !== expectedHash.length ||
            !crypto.timingSafeEqual(capabilityHash, expectedHash)) return false;
        return true;
      };

      if (pathname === '/api/chat/welcome' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const ownerId = getChatSessionOwnerId();
        const existing = body.sessionId ? chatbot.getSession(body.sessionId) : null;
        if (body.sessionId && (!existing || !authorizeChatSession(existing))) {
          return sendJson(res, 404, { error: 'Conversation unavailable.' });
        }

        const priorGuestCookie = getGuestCookie(req);
        if (!existing && priorGuestCookie && !ownerId) {
          const priorSession = chatbot.getSession(priorGuestCookie.sessionId);
          if (priorSession && authorizeChatSession(priorSession)) {
            chatbot.revokeGuestCapability(priorSession);
          }
        }

        const guestCapability = !existing && !ownerId ? crypto.randomBytes(32).toString('hex') : null;
        const createdAt = guestCapability ? new Date() : null;
        const expiresAt = createdAt ? new Date(createdAt.getTime() + guestCapabilityTtlMs) : null;
        const payload = chatbot.getWelcomePayload(
          existing ? existing.id : undefined,
          body.languagePreference,
          ownerId,
          guestCapability ? {
            hash: hashToken(guestCapability),
            createdAt: createdAt.toISOString(),
            expiresAt: expiresAt.toISOString()
          } : null
        );
        const responseHeaders = {};
        if (guestCapability) {
          responseHeaders['Set-Cookie'] = guestCookieHeader(
            req,
            `${payload.sessionId}.${guestCapability}`,
            Math.ceil(guestCapabilityTtlMs / 1000)
          );
        } else if (!existing || existing.ownerId) {
          responseHeaders['Set-Cookie'] = clearGuestCookieHeader(req);
        }
        return sendJson(res, 200, payload, responseHeaders);
      }

      const revokeMatch = pathname.match(/^\/api\/chat\/session\/([^/]+)\/revoke$/);
      if (revokeMatch && req.method === 'POST') {
        const sessionId = decodeURIComponent(revokeMatch[1]);
        const session = chatbot.getSession(sessionId);
        if (!session || !authorizeChatSession(session) || !chatbot.revokeGuestCapability(session)) {
          return sendJson(res, 404, { error: 'Conversation unavailable.' });
        }
        return sendJson(res, 200, { ok: true }, { 'Set-Cookie': clearGuestCookieHeader(req) });
      }

      if (pathname.startsWith('/api/chat/session/') && req.method === 'GET') {
        const sessionId = decodeURIComponent(pathname.slice('/api/chat/session/'.length));
        const session = chatbot.getSession(sessionId);
        if (!session || !authorizeChatSession(session)) {
          return sendJson(res, 404, { error: 'Conversation unavailable.' });
        }
        return sendJson(res, 200, {
          sessionId: session.id,
          mode: session.mode,
          stepIndex: session.stepIndex,
          language: session.language || 'en',
          languagePreference: session.languagePreference || 'auto',
          history: session.history || [],
          quickReplies: session.lastQuickReplies || []
        });
      }

      if (pathname === '/api/chat/language' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const session = body.sessionId ? chatbot.getSession(body.sessionId) : null;
        if (!session || !authorizeChatSession(session)) {
          return sendJson(res, 404, { error: 'Conversation unavailable.' });
        }
        const result = chatbot.setSessionLanguage(
          body.sessionId,
          body.languagePreference,
          getChatSessionOwnerId()
        );
        return sendJson(res, 200, result);
      }

      if (pathname === '/api/chat/message' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const session = body.sessionId ? chatbot.getSession(body.sessionId) : null;
        if (!session || !authorizeChatSession(session)) {
          return sendJson(res, 404, { error: 'Conversation unavailable.' });
        }
        const result = await chatbot.handleMessage(body.sessionId, body.message, {
          languagePreference: body.languagePreference,
          ownerId: getChatSessionOwnerId()
        });
        return sendJson(res, 200, result);
      }

      const requireAdmin = (write = false) => {
        const user = auth.authenticateHeader(req.headers.authorization);
        if (!user) {
          sendJson(res, 401, { error: 'Authentication required. Please sign in to the Staff Portal.' });
          return null;
        }
        if (write && user.role === 'viewer') {
          sendJson(res, 403, { error: 'Insufficient permissions. Staff or Admin role required.' });
          return null;
        }
        return user;
      };

      const sanitizeLeadForRole = (row, role) => {
        if (role !== 'viewer') return row;
        const copy = { ...row };
        const digits = String(copy['Mobile Number'] || '').replace(/\D/g, '');
        copy['Mobile Number'] = digits.length >= 4 ? `******${digits.slice(-4)}` : '****';
        if (copy['Email Address'] && copy['Email Address'] !== 'Not Provided') {
          copy['Email Address'] = '***@***';
        }
        delete copy['Internal Notes'];
        return copy;
      };

      const sanitizePartnerForRole = (row, role) => {
        if (role !== 'viewer') return row;
        const copy = { ...row };
        const digits = String(copy['Mobile Number'] || '').replace(/\D/g, '');
        copy['Mobile Number'] = digits.length >= 4 ? `******${digits.slice(-4)}` : '****';
        if (copy['Email Address'] && copy['Email Address'] !== 'Not Provided') {
          copy['Email Address'] = '***@***';
        }
        if (copy['Vehicle Registration Details']) {
          copy['Vehicle Registration Details'] = '******';
        }
        return copy;
      };

      if (pathname === '/api/leads' && req.method === 'GET') {
        const user = requireAdmin(false);
        if (!user) return;
        const q = (url.searchParams.get('q') || '').trim().toLowerCase();
        const statusFilter = (url.searchParams.get('status') || '').trim();
        const vehicleFilter = (url.searchParams.get('vehicle') || '').trim();
        const sortBy = (url.searchParams.get('sortBy') || 'createdAt').trim();
        const sortDir = (url.searchParams.get('sortDir') || 'desc').trim().toLowerCase() === 'asc' ? 1 : -1;
        const page = Math.max(1, Number.parseInt(url.searchParams.get('page') || '1', 10) || 1);
        const limitRaw = url.searchParams.get('limit');
        const limit = limitRaw ? Math.max(1, Number.parseInt(limitRaw, 10) || 25) : 0;

        let leads = db.getCustomerLeads();
        if (q) {
          leads = leads.filter((l) =>
            [l['Lead ID'], l['Customer Name'], l['Mobile Number'], l['Pickup Location'], l['Delivery Location'], l['Company Name']]
              .some((v) => String(v || '').toLowerCase().includes(q))
          );
        }
        if (statusFilter) {
          leads = leads.filter((l) => l['Lead Status'] === statusFilter);
        }
        if (vehicleFilter) {
          leads = leads.filter((l) => l['Vehicle Requirement'] === vehicleFilter);
        }

        const sortFieldMap = {
          createdAt: 'Created At',
          leadId: 'Lead ID',
          customerName: 'Customer Name',
          status: 'Lead Status',
          enquiryDate: 'Enquiry Date'
        };
        const sortCol = sortFieldMap[sortBy] || 'Created At';
        leads.sort((a, b) => String(a[sortCol] || '').localeCompare(String(b[sortCol] || '')) * sortDir);

        const total = leads.length;
        const totalPages = limit > 0 ? Math.max(1, Math.ceil(total / limit)) : 1;
        const paged = limit > 0 ? leads.slice((page - 1) * limit, page * limit) : leads;

        return sendJson(res, 200, {
          sheetName: 'Customer Leads',
          total,
          page,
          totalPages,
          leads: paged.map((l) => sanitizeLeadForRole(l, user.role))
        });
      }

      if (pathname.startsWith('/api/leads/') && pathname.endsWith('/notes') && req.method === 'POST') {
        const user = requireAdmin(true);
        if (!user) return;
        const leadId = decodeURIComponent(pathname.slice('/api/leads/'.length, -'/notes'.length));
        const body = await readJsonBody(req);
        try {
          const updated = db.addLeadNote(leadId, { note: body.note, author: user.email });
          if (!updated) return sendJson(res, 404, { error: 'Lead not found' });
          db.recordAudit({ actor: user.email, role: user.role, action: 'lead_note_added', targetId: leadId, summary: 'Added internal note' });
          return sendJson(res, 200, { lead: updated });
        } catch (err) {
          return sendJson(res, 400, { error: err.message });
        }
      }

      if (pathname.startsWith('/api/leads/') && req.method === 'PATCH') {
        const user = requireAdmin(true);
        if (!user) return;
        const leadId = decodeURIComponent(pathname.slice('/api/leads/'.length));
        const body = await readJsonBody(req);
        try {
          const updated = db.updateLeadStatus(leadId, body);
          if (!updated) return sendJson(res, 404, { error: 'Lead not found' });
          db.recordAudit({
            actor: user.email,
            role: user.role,
            action: 'lead_updated',
            targetId: leadId,
            summary: `Updated status/fields: ${Object.keys(body).join(', ')}`
          });
          return sendJson(res, 200, { lead: updated });
        } catch (err) {
          return sendJson(res, 400, { error: err.message });
        }
      }

      if (pathname === '/api/partners' && req.method === 'GET') {
        const user = requireAdmin(false);
        if (!user) return;
        const q = (url.searchParams.get('q') || '').trim().toLowerCase();
        const statusFilter = (url.searchParams.get('status') || '').trim();
        const sortDir = (url.searchParams.get('sortDir') || 'desc').trim().toLowerCase() === 'asc' ? 1 : -1;
        let partners = db.getFleetPartners();
        if (q) {
          partners = partners.filter((p) => {
            const searchableFields = [
              p['Fleet Partner ID'],
              p['Partner Name'],
              p['Mobile Number'],
              p['City'],
              p['Vehicle Type']
            ];
            if (user.role !== 'viewer') searchableFields.push(p['Vehicle Registration Details']);
            return searchableFields.some((value) => String(value || '').toLowerCase().includes(q));
          });
        }
        if (statusFilter) {
          partners = partners.filter((p) => p['Verification Status'] === statusFilter);
        }
        partners.sort((a, b) => String(a['Created At'] || a['Fleet Partner ID']).localeCompare(String(b['Created At'] || b['Fleet Partner ID'])) * sortDir);
        return sendJson(res, 200, {
          sheetName: 'Fleet Partner Enquiries',
          total: partners.length,
          partners: partners.map((p) => sanitizePartnerForRole(p, user.role))
        });
      }

      if (pathname.startsWith('/api/partners/') && req.method === 'PATCH') {
        const user = requireAdmin(true);
        if (!user) return;
        const partnerId = decodeURIComponent(pathname.slice('/api/partners/'.length));
        const body = await readJsonBody(req);
        try {
          const updated = db.updatePartnerStatus(partnerId, { verificationStatus: body.verificationStatus });
          if (!updated) return sendJson(res, 404, { error: 'Fleet partner not found' });
          db.recordAudit({
            actor: user.email,
            role: user.role,
            action: 'partner_status_updated',
            targetId: partnerId,
            summary: `Verification status -> ${body.verificationStatus}`
          });
          return sendJson(res, 200, { partner: updated });
        } catch (err) {
          return sendJson(res, 400, { error: err.message });
        }
      }

      if (pathname === '/api/alerts' && req.method === 'GET') {
        const user = requireAdmin(false);
        if (!user) return;
        return sendJson(res, 200, { alerts: db.getManagementAlerts() });
      }

      if (pathname === '/api/alerts/read-all' && req.method === 'POST') {
        const user = requireAdmin(true);
        if (!user) return;
        const count = db.markAllAlertsRead();
        return sendJson(res, 200, { ok: true, count });
      }

      if (pathname.startsWith('/api/alerts/') && pathname.endsWith('/resolve') && req.method === 'POST') {
        const user = requireAdmin(true);
        if (!user) return;
        const alertId = decodeURIComponent(pathname.slice('/api/alerts/'.length, -'/resolve'.length));
        const alert = db.resolveAlert(alertId);
        if (!alert) return sendJson(res, 404, { error: 'Alert not found' });
        db.recordAudit({ actor: user.email, role: user.role, action: 'alert_resolved', targetId: alertId, summary: alert.type });
        return sendJson(res, 200, { alert });
      }

      if (pathname.startsWith('/api/alerts/') && pathname.endsWith('/reopen') && req.method === 'POST') {
        const user = requireAdmin(true);
        if (!user) return;
        const alertId = decodeURIComponent(pathname.slice('/api/alerts/'.length, -'/reopen'.length));
        const alert = db.reopenAlert(alertId);
        if (!alert) return sendJson(res, 404, { error: 'Alert not found' });
        db.recordAudit({ actor: user.email, role: user.role, action: 'alert_reopened', targetId: alertId, summary: alert.type });
        return sendJson(res, 200, { alert });
      }

      if (pathname.startsWith('/api/alerts/') && pathname.endsWith('/read') && req.method === 'POST') {
        const user = requireAdmin(true);
        if (!user) return;
        const alertId = decodeURIComponent(pathname.slice('/api/alerts/'.length, -'/read'.length));
        const body = await readJsonBody(req);
        const alert = db.markAlertRead(alertId, body.read !== false);
        if (!alert) return sendJson(res, 404, { error: 'Alert not found' });
        return sendJson(res, 200, { alert });
      }

      if (pathname === '/api/analytics' && req.method === 'GET') {
        const user = requireAdmin(false);
        if (!user) return;
        const startDate = url.searchParams.get('startDate') || '';
        const endDate = url.searchParams.get('endDate') || '';
        return sendJson(res, 200, computeAnalytics(db, { startDate, endDate }));
      }

      if (pathname === '/api/activity' && req.method === 'GET') {
        const user = requireAdmin(false);
        if (!user) return;
        return sendJson(res, 200, { activities: db.getAuditLogs(50) });
      }

      if (pathname === '/api/sessions' && req.method === 'GET') {
        const user = requireAdmin(false);
        if (!user) return;
        return sendJson(res, 200, { sessions: chatbot.getAllSessionsSummary() });
      }

      if (pathname === '/api/integrations' && req.method === 'GET') {
        return sendJson(res, 200, {
          ...db.getIntegrationStatus(),
          ...chatbot.llm.getStatus()
        });
      }

      if (pathname === '/api/integrations' && req.method === 'POST') {
        const user = requireAdmin(true);
        if (!user) return;
        const body = await readJsonBody(req);
        const status = db.configureIntegration(body);
        db.recordAudit({ actor: user.email, role: user.role, action: 'integration_updated', summary: `Sheets configured: ${status.googleSheetsConfigured}` });
        return sendJson(res, 200, {
          ...status,
          ...chatbot.llm.getStatus()
        });
      }

      if (pathname === '/api/integrations/verify' && req.method === 'POST') {
        const user = requireAdmin(true);
        if (!user) return;
        const result = await db.verifyGoogleSheetsConnection();
        return sendJson(res, 200, result);
      }

      if (pathname === '/api/integrations/retry' && req.method === 'POST') {
        const user = requireAdmin(true);
        if (!user) return;
        const result = await db.retryPendingSyncs();
        db.recordAudit({ actor: user.email, role: user.role, action: 'sheets_sync_retry', summary: `Retried ${result.retried}, succeeded ${result.succeeded}` });
        return sendJson(res, 200, result);
      }

      if (pathname === '/api/export/analytics' && req.method === 'GET') {
        const user = requireAdmin(false);
        if (!user) return;
        const startDate = url.searchParams.get('startDate') || '';
        const endDate = url.searchParams.get('endDate') || '';
        const analytics = computeAnalytics(db, { startDate, endDate });
        const csv = exportAnalyticsCsv(analytics);
        db.recordAudit({ actor: user.email, role: user.role, action: 'export_analytics_csv', summary: 'Exported analytics CSV' });
        res.writeHead(200, {
          ...SECURITY_HEADERS,
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="daily-haulage-analytics-report.csv"',
          'Content-Length': Buffer.byteLength(csv)
        });
        return res.end(csv);
      }

      if (pathname.startsWith('/api/export/') && req.method === 'GET') {
        const user = requireAdmin(false);
        if (!user) return;
        const sheetType = pathname.slice('/api/export/'.length);
        if (!['customer_leads', 'fleet_partner'].includes(sheetType)) {
          return sendJson(res, 400, { error: 'Invalid export sheet type' });
        }
        const csv = db.exportCsv(sheetType, { maskPii: user.role === 'viewer' });
        const filename = sheetType === 'fleet_partner'
          ? 'daily-haulage-fleet-partners-test.csv'
          : 'daily-haulage-customer-leads-test.csv';
        db.recordAudit({ actor: user.email, role: user.role, action: `export_${sheetType}_csv`, summary: `Exported ${sheetType} CSV` });
        res.writeHead(200, {
          ...SECURITY_HEADERS,
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'Content-Length': Buffer.byteLength(csv)
        });
        return res.end(csv);
      }

      // Static Assets
      const requestedPath = pathname === '/' ? '/index.html' : pathname;
      const safePath = path.normalize(requestedPath).replace(/^(\.\.[/\\])+/, '');
      const filePath = path.join(publicDir, safePath);

      if (!filePath.startsWith(publicDir) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('Not Found');
      }

      const ext = path.extname(filePath).toLowerCase();
      const content = fs.readFileSync(filePath);
      res.writeHead(200, {
        ...SECURITY_HEADERS,
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream'
      });
      return res.end(content);
    } catch (err) {
      return sendJson(res, 500, { error: err.message || 'Internal Server Error' });
    }
  };

  const server = http.createServer(handler);

  return { server, handler, db, chatbot, tts, agent, auth };
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  const { server } = createServer();
  server.listen(port, () => {
    console.log(`Daily Haulage AI Assistant running at http://localhost:${port}`);
  });
}

module.exports = { createServer };
