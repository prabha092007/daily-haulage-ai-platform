const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const MIN_PASSCODE_LENGTH = 32;
const ROLE_PASSCODE_ENV = {
  admin: 'ADMIN_PASSCODE',
  staff: 'STAFF_PASSCODE',
  viewer: 'VIEWER_PASSCODE'
};

function hashPasscode(passcode, salt) {
  return crypto.scryptSync(String(passcode), salt, 32).toString('hex');
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

class AuthSessionStore {
  constructor(options = {}) {
    this.dataDir = options.dataDir || null;
    this.sessionsFile = this.dataDir ? path.join(this.dataDir, 'auth_sessions.json') : null;
    this.ttlMs = Number(options.ttlMs || 12 * 60 * 60 * 1000); // 12 hours
    this.salt = options.salt || crypto.randomBytes(16).toString('hex');
    const env = options.env || process.env;
    const configuredPasscodes = {};

    for (const [role, envName] of Object.entries(ROLE_PASSCODE_ENV)) {
      const optionName = `${role}Passcode`;
      const passcode = options[optionName] ?? env[envName];
      if (typeof passcode !== 'string' || passcode.length < MIN_PASSCODE_LENGTH || passcode !== passcode.trim()) {
        throw new Error(
          `Configure ${Object.values(ROLE_PASSCODE_ENV).join(', ')} with distinct passcodes of at least ${MIN_PASSCODE_LENGTH} characters.`
        );
      }
      configuredPasscodes[role] = passcode;
    }

    if (new Set(Object.values(configuredPasscodes)).size !== Object.keys(ROLE_PASSCODE_ENV).length) {
      throw new Error(
        `Configure ${Object.values(ROLE_PASSCODE_ENV).join(', ')} with distinct passcodes of at least ${MIN_PASSCODE_LENGTH} characters.`
      );
    }

    this.passcodes = Object.fromEntries(
      Object.entries(configuredPasscodes).map(([role, passcode]) => [role, hashPasscode(passcode, this.salt)])
    );

    // Map<hashedToken, { email, role, authenticatedAt, expiresAt }>
    this.tokens = new Map();
    this._loadSessions();
  }

  _loadSessions() {
    if (!this.sessionsFile || !fs.existsSync(this.sessionsFile)) return;
    try {
      const raw = JSON.parse(fs.readFileSync(this.sessionsFile, 'utf8'));
      const now = Date.now();
      for (const entry of Array.isArray(raw) ? raw : []) {
        if (entry.tokenHash && entry.user && entry.expiresAt > now) {
          this.tokens.set(entry.tokenHash, { ...entry.user, expiresAt: entry.expiresAt });
        }
      }
    } catch {
      // ignore corrupted session cache safely
    }
  }

  _persistSessions() {
    if (!this.sessionsFile) return;
    if (!fs.existsSync(this.dataDir)) {
      fs.mkdirSync(this.dataDir, { recursive: true });
    }
    const now = Date.now();
    const list = [];
    for (const [tokenHash, data] of this.tokens.entries()) {
      if (data.expiresAt > now) {
        list.push({ tokenHash, user: { email: data.email, role: data.role, authenticatedAt: data.authenticatedAt }, expiresAt: data.expiresAt });
      }
    }
    fs.writeFileSync(this.sessionsFile, JSON.stringify(list, null, 2) + '\n', 'utf8');
  }

  login(email, password) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const rawPass = String(password || '');
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail) || !rawPass) {
      return { ok: false, statusCode: 400, error: 'Valid staff email and password are required.' };
    }

    const candidateHash = Buffer.from(hashPasscode(rawPass, this.salt), 'hex');
    let matchedRole = null;
    for (const [role, expectedHex] of Object.entries(this.passcodes)) {
      const expectedBuf = Buffer.from(expectedHex, 'hex');
      if (candidateHash.length === expectedBuf.length && crypto.timingSafeEqual(candidateHash, expectedBuf)) {
        matchedRole = role;
        break;
      }
    }

    if (!matchedRole) {
      return { ok: false, statusCode: 401, error: 'Invalid staff credentials.' };
    }

    const token = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashToken(token);
    const expiresAt = Date.now() + this.ttlMs;
    const user = {
      email: cleanEmail,
      role: matchedRole,
      authenticatedAt: new Date().toISOString()
    };
    this.tokens.set(tokenHash, { ...user, expiresAt });
    this._persistSessions();
    return { ok: true, statusCode: 200, token, user, expiresAt };
  }

  _getAuthenticatedToken(authHeader) {
    const raw = String(authHeader || '').trim();
    if (!raw.toLowerCase().startsWith('bearer ')) return null;
    const token = raw.slice(7).trim();
    if (!token) return null;
    const tokenHash = hashToken(token);
    const entry = this.tokens.get(tokenHash);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.tokens.delete(tokenHash);
      this._persistSessions();
      return null;
    }
    return { tokenHash, entry };
  }

  getSessionIdentity(authHeader) {
    return this._getAuthenticatedToken(authHeader)?.tokenHash || null;
  }

  authenticateHeader(authHeader) {
    const authenticated = this._getAuthenticatedToken(authHeader);
    if (!authenticated) return null;
    const { entry } = authenticated;
    return { email: entry.email, role: entry.role, authenticatedAt: entry.authenticatedAt };
  }

  logoutHeader(authHeader) {
    const raw = String(authHeader || '').trim();
    if (!raw.toLowerCase().startsWith('bearer ')) return false;
    const token = raw.slice(7).trim();
    const deleted = this.tokens.delete(hashToken(token));
    if (deleted) this._persistSessions();
    return deleted;
  }
}

module.exports = { AuthSessionStore, hashToken };
