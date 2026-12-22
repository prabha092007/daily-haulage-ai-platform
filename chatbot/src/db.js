const fs = require('node:fs');
const path = require('node:path');
const { validateIndianMobile, validateOptionalEmail, LEAD_STATUSES } = require('./validation');

const APPLICATION_ROOT = path.resolve(__dirname, '..');
const DEFAULT_DATA_DIR = path.join(APPLICATION_ROOT, 'data');

function isWithinDirectory(parent, candidate) {
  const relative = path.relative(parent, candidate);
  return relative === '' ||
    (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

function resolveDataDir(configuredPath) {
  if (configuredPath === undefined || configuredPath === null || configuredPath === '') {
    return DEFAULT_DATA_DIR;
  }
  if (typeof configuredPath !== 'string' || configuredPath !== configuredPath.trim()) {
    throw new Error('DATA_DIR must be an absolute path without leading or trailing whitespace.');
  }
  if (!path.isAbsolute(configuredPath)) {
    throw new Error('DATA_DIR must be an absolute path.');
  }

  const resolvedPath = path.resolve(configuredPath);
  if (resolvedPath === path.parse(resolvedPath).root) {
    throw new Error('DATA_DIR must not point to a filesystem root.');
  }
  if (isWithinDirectory(APPLICATION_ROOT, resolvedPath)) {
    throw new Error('DATA_DIR must be outside the application directory to keep persistent storage separate from bundled files.');
  }
  return resolvedPath;
}

const CUSTOMER_LEAD_COLUMNS = [
  'Lead ID',
  'Enquiry Date',
  'Customer Name',
  'Mobile Number',
  'Email Address',
  'Company Name',
  'Pickup Location',
  'Delivery Location',
  'Goods Type',
  'Approximate Weight',
  'Vehicle Requirement',
  'Trip Frequency',
  'Required Date',
  'Remarks',
  'Lead Source',
  'Lead Status',
  'Assigned Staff',
  'Follow-up Date',
  'Created At'
];

const FLEET_PARTNER_COLUMNS = [
  'Fleet Partner ID',
  'Partner Name',
  'Mobile Number',
  'Email Address',
  'Company Name',
  'Vehicle Type',
  'Number of Vehicles',
  'Vehicle Registration Details',
  'City',
  'Preferred Routes',
  'Availability',
  'Additional Details',
  'Verification Status',
  'Created At'
];

const PARTNER_VERIFICATION_STATUSES = [
  'Pending Verification (Test)',
  'Under Review',
  'Approved',
  'Rejected'
];

const PARTNER_STATUS_TRANSITIONS = {
  'Pending Verification (Test)': ['Under Review', 'Approved', 'Rejected'],
  'Under Review': ['Pending Verification (Test)', 'Approved', 'Rejected'],
  Approved: ['Pending Verification (Test)'],
  Rejected: ['Pending Verification (Test)']
};

function isAllowedPartnerStatusTransition(currentStatus, nextStatus) {
  if (!PARTNER_VERIFICATION_STATUSES.includes(nextStatus)) return false;
  if (currentStatus === nextStatus) return true;

  const allowedNextStatuses = PARTNER_STATUS_TRANSITIONS[currentStatus];
  if (allowedNextStatuses) return allowedNextStatuses.includes(nextStatus);

  // Preserve explicit status updates for records carrying legacy status labels.
  return true;
}

class LeadDatabase {
  constructor(options = {}) {
    const configuredDataDir = options.dataDir === undefined ? process.env.DATA_DIR : options.dataDir;
    this._usesCustomDataDir = typeof configuredDataDir === 'string' && configuredDataDir.length > 0;
    this.dataDir = resolveDataDir(configuredDataDir);
    this._prepareDataDirectory();
    this.leadsFile = path.join(this.dataDir, 'customer_leads.json');
    this.partnersFile = path.join(this.dataDir, 'fleet_partner_enquiries.json');
    this.alertsFile = path.join(this.dataDir, 'management_alerts.json');
    this.conversationsFile = path.join(this.dataDir, 'conversations.json');
    this.syncQueueFile = path.join(this.dataDir, 'sync_queue.json');
    this.auditLogsFile = path.join(this.dataDir, 'audit_logs.json');
    this.integrationFile = path.join(this.dataDir, 'integration_settings.json');
    this.appsScriptUrl = options.appsScriptUrl ?? process.env.GOOGLE_APPS_SCRIPT_URL ?? '';
    this.appsScriptSecret = options.appsScriptSecret ?? process.env.APPS_SCRIPT_SECRET ?? '';
    this.managementWebhookUrl = options.managementWebhookUrl ?? process.env.MANAGEMENT_WEBHOOK_URL ?? '';
    this.fetchImpl = options.fetchImpl || globalThis.fetch;

    this._ensureDataFiles();
    this._loadPersistedIntegration();
  }

  _prepareDataDirectory() {
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
      if (this._usesCustomDataDir) {
        this.dataDir = fs.realpathSync(this.dataDir);
        resolveDataDir(this.dataDir);
      }
      fs.accessSync(this.dataDir, fs.constants.R_OK | fs.constants.W_OK);
    } catch (err) {
      if (err.message && err.message.startsWith('DATA_DIR ')) {
        throw err;
      }
      const location = this._usesCustomDataDir ? 'DATA_DIR' : 'the local data directory';
      throw new Error(
        `Unable to prepare ${location} (${err.code || 'filesystem error'}). ` +
        'Ensure it is a directory with read and write permissions.'
      );
    }
  }

  _ensureDataFiles() {
    for (const file of [
      this.leadsFile,
      this.partnersFile,
      this.alertsFile,
      this.conversationsFile,
      this.syncQueueFile,
      this.auditLogsFile
    ]) {
      try {
        fs.writeFileSync(file, '[]\n', { encoding: 'utf8', flag: 'wx' });
      } catch (err) {
        if (err.code === 'EEXIST') continue;
        throw new Error(
          `Unable to create missing storage file "${path.basename(file)}" ` +
          `(${err.code || 'filesystem error'}). Check DATA_DIR permissions.`
        );
      }
    }
  }

  _loadPersistedIntegration() {
    if (!fs.existsSync(this.integrationFile)) return;
    try {
      const cfg = JSON.parse(fs.readFileSync(this.integrationFile, 'utf8'));
      if (!this.appsScriptUrl && typeof cfg.appsScriptUrl === 'string') {
        this.appsScriptUrl = cfg.appsScriptUrl;
      }
      if (!this.managementWebhookUrl && typeof cfg.managementWebhookUrl === 'string') {
        this.managementWebhookUrl = cfg.managementWebhookUrl;
      }
    } catch {
      // ignore corrupted file
    }
  }

  _readJson(filePath) {
    try {
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  _writeJson(filePath, data) {
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf8');
  }

  _normalizeLeadRecord(row) {
    return {
      'Lead ID': row['Lead ID'] || '',
      'Enquiry Date': row['Enquiry Date'] || '',
      'Customer Name': row['Customer Name'] || '',
      'Mobile Number': row['Mobile Number'] || '',
      'Email Address': row['Email Address'] || 'Not Provided',
      'Company Name': row['Company Name'] || 'Individual / Not Specified',
      'Pickup Location': row['Pickup Location'] || '',
      'Delivery Location': row['Delivery Location'] || '',
      'Goods Type': row['Goods Type'] || '',
      'Approximate Weight': row['Approximate Weight'] || '',
      'Vehicle Requirement': row['Vehicle Requirement'] || '',
      'Trip Frequency': row['Trip Frequency'] || 'One-time',
      'Required Date': row['Required Date'] || '',
      'Remarks': row['Remarks'] || '',
      'Lead Source': row['Lead Source'] || 'AI Web Chatbot (Test)',
      'Lead Status': row['Lead Status'] || 'New',
      'Assigned Staff': row['Assigned Staff'] || 'Pending Assignment',
      'Follow-up Date': row['Follow-up Date'] || '',
      'Created At': row['Created At'] || (row['Enquiry Date'] ? `${row['Enquiry Date']}T00:00:00.000Z` : ''),
      'Sync Status': row['Sync Status'] || 'Local Only',
      'Capacity Review Required': Boolean(row['Capacity Review Required']),
      'Internal Notes': Array.isArray(row['Internal Notes']) ? row['Internal Notes'] : []
    };
  }

  _normalizePartnerRecord(row, index = 0) {
    return {
      'Fleet Partner ID': row['Fleet Partner ID'] || `FP-LEGACY-${String(index + 1).padStart(3, '0')}`,
      'Partner Name': row['Partner Name'] || '',
      'Mobile Number': row['Mobile Number'] || '',
      'Email Address': row['Email Address'] || 'Not Provided',
      'Company Name': row['Company Name'] || 'Individual Operator',
      'Vehicle Type': row['Vehicle Type'] || '',
      'Number of Vehicles': row['Number of Vehicles'] || '',
      'Vehicle Registration Details': row['Vehicle Registration Details'] || 'Pending RC Details',
      'City': row['City'] || '',
      'Preferred Routes': row['Preferred Routes'] || '',
      'Availability': row['Availability'] || '',
      'Additional Details': row['Additional Details'] || 'None',
      'Verification Status': row['Verification Status'] || 'Pending Verification (Test)',
      'Created At': row['Created At'] || '',
      'Sync Status': row['Sync Status'] || 'Local Only'
    };
  }

  _normalizeAlert(alert) {
    return {
      ...alert,
      read: Boolean(alert.read)
    };
  }

  getCustomerLeads() {
    return this._readJson(this.leadsFile).map((row) => this._normalizeLeadRecord(row));
  }

  getFleetPartners() {
    return this._readJson(this.partnersFile).map((row, idx) => this._normalizePartnerRecord(row, idx));
  }

  getManagementAlerts() {
    return this._readJson(this.alertsFile).map((a) => this._normalizeAlert(a));
  }

  getSyncQueue() {
    return this._readJson(this.syncQueueFile);
  }

  getAuditLogs(limit = 50) {
    const logs = this._readJson(this.auditLogsFile);
    return logs.slice(0, Math.max(1, limit));
  }

  recordAudit({ actor = 'system', role = 'system', action, targetId = '', summary = '' }) {
    const logs = this._readJson(this.auditLogsFile);
    const entry = {
      id: `AUD-${Date.now()}-${logs.length + 1}`,
      timestamp: new Date().toISOString(),
      actor: String(actor),
      role: String(role),
      action: String(action),
      targetId: String(targetId),
      summary: String(summary)
    };
    logs.unshift(entry);
    if (logs.length > 500) logs.length = 500;
    this._writeJson(this.auditLogsFile, logs);
    return entry;
  }

  getConversations() {
    return this._readJson(this.conversationsFile);
  }

  getConversation(sessionId) {
    if (!sessionId) return null;
    const all = this.getConversations();
    return all.find((c) => c.id === sessionId) || null;
  }

  saveConversation(session) {
    if (!session || !session.id) return null;
    const all = this.getConversations();
    const idx = all.findIndex((c) => c.id === session.id);
    const snapshot = {
      id: session.id,
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
      mode: session.mode,
      stepIndex: session.stepIndex,
      ownerId: session.ownerId || null,
      guestCapabilityHash: session.guestCapabilityHash || null,
      guestCapabilityCreatedAt: session.guestCapabilityCreatedAt || null,
      guestCapabilityExpiresAt: session.guestCapabilityExpiresAt || null,
      guestCapabilityRevokedAt: session.guestCapabilityRevokedAt || null,
      languagePreference: session.languagePreference || 'auto',
      language: session.language || 'en',
      draft: { ...(session.draft || {}) },
      editingField: session.editingField || null,
      history: Array.isArray(session.history) ? session.history : [],
      lastQuickReplies: Array.isArray(session.lastQuickReplies) ? session.lastQuickReplies : [],
      lastSavedLeadId: session.lastSavedLeadId || null,
      lastSavedPartnerId: session.lastSavedPartnerId || null,
      incompleteLog: session.incompleteLog || null
    };
    if (idx === -1) {
      all.push(snapshot);
    } else {
      all[idx] = snapshot;
    }
    this._writeJson(this.conversationsFile, all);
    return snapshot;
  }

  generateSequentialId(prefixBase, existingIds, dateObj = new Date()) {
    const yyyy = dateObj.getFullYear();
    const mm = String(dateObj.getMonth() + 1).padStart(2, '0');
    const dd = String(dateObj.getDate()).padStart(2, '0');
    const prefix = `${prefixBase}-${yyyy}${mm}${dd}-`;
    let maxSeq = 0;
    for (const rawId of existingIds) {
      const id = String(rawId || '');
      if (id.startsWith(prefix)) {
        const seq = Number.parseInt(id.slice(prefix.length), 10);
        if (!Number.isNaN(seq) && seq > maxSeq) maxSeq = seq;
      }
    }
    return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
  }

  generateLeadId(dateObj = new Date()) {
    const leads = this._readJson(this.leadsFile);
    return this.generateSequentialId('DH', leads.map((r) => r['Lead ID']), dateObj);
  }

  generateFleetPartnerId(dateObj = new Date()) {
    const partners = this._readJson(this.partnersFile);
    return this.generateSequentialId('FP', partners.map((r) => r['Fleet Partner ID']), dateObj);
  }

  formatDateISO(dateObj = new Date()) {
    const yyyy = dateObj.getFullYear();
    const mm = String(dateObj.getMonth() + 1).padStart(2, '0');
    const dd = String(dateObj.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }

  addDaysISO(dateObj, days) {
    const copy = new Date(dateObj.getTime());
    copy.setDate(copy.getDate() + days);
    return this.formatDateISO(copy);
  }

  _normalizeMobileDigits(mobile) {
    return String(mobile || '').replace(/\D/g, '').slice(-10);
  }

  async saveCustomerLead(input) {
    const mobileCheck = validateIndianMobile(input['Mobile Number']);
    if (!mobileCheck.valid) {
      throw new Error('Invalid Indian mobile number.');
    }
    const emailCheck = validateOptionalEmail(input['Email Address'] || '');
    if (!emailCheck.valid) {
      throw new Error('Invalid email address.');
    }
    if (!String(input['Customer Name'] || '').trim() || !String(input['Pickup Location'] || '').trim() || !String(input['Delivery Location'] || '').trim()) {
      throw new Error('Customer name, pickup location, and delivery location are required.');
    }

    const rawLeads = this._readJson(this.leadsFile);
    const pickupNorm = String(input['Pickup Location']).trim().toLowerCase();
    const deliveryNorm = String(input['Delivery Location']).trim().toLowerCase();
    const reqDateNorm = String(input['Required Date'] || '').trim().toLowerCase();

    const duplicate = rawLeads.find((existing) => {
      const samePhone = this._normalizeMobileDigits(existing['Mobile Number']) === mobileCheck.digits10;
      const samePickup = String(existing['Pickup Location'] || '').trim().toLowerCase() === pickupNorm;
      const sameDelivery = String(existing['Delivery Location'] || '').trim().toLowerCase() === deliveryNorm;
      const sameDate = String(existing['Required Date'] || '').trim().toLowerCase() === reqDateNorm;
      const isOpen = existing['Lead Status'] !== 'Closed';
      return samePhone && samePickup && sameDelivery && sameDate && isOpen;
    });

    if (duplicate) {
      const normalizedDup = this._normalizeLeadRecord(duplicate);
      return {
        duplicate: true,
        record: normalizedDup,
        syncResult: {
          synced: false,
          mode: 'duplicate-prevented',
          message: `Duplicate enquiry prevented (existing Lead ID: ${normalizedDup['Lead ID']}).`
        }
      };
    }

    const now = new Date();
    const leadId = input['Lead ID'] || this.generateLeadId(now);
    const enquiryDate = input['Enquiry Date'] || this.formatDateISO(now);
    const followUpDate = input['Follow-up Date'] || this.addDaysISO(now, 1);

    const record = {
      'Lead ID': leadId,
      'Enquiry Date': enquiryDate,
      'Customer Name': String(input['Customer Name']).trim(),
      'Mobile Number': mobileCheck.normalized,
      'Email Address': emailCheck.value,
      'Company Name': input['Company Name'] || 'Individual / Not Specified',
      'Pickup Location': String(input['Pickup Location']).trim(),
      'Delivery Location': String(input['Delivery Location']).trim(),
      'Goods Type': String(input['Goods Type'] || '').trim(),
      'Approximate Weight': String(input['Approximate Weight'] || '').trim(),
      'Vehicle Requirement': String(input['Vehicle Requirement'] || '').trim(),
      'Trip Frequency': String(input['Trip Frequency'] || 'One-time').trim(),
      'Required Date': String(input['Required Date'] || '').trim(),
      'Remarks': String(input['Remarks'] || 'None').trim(),
      'Lead Source': input['Lead Source'] || 'AI Web Chatbot (Test)',
      'Lead Status': input['Lead Status'] || 'New',
      'Assigned Staff': input['Assigned Staff'] || 'Pending Assignment',
      'Follow-up Date': followUpDate,
      'Created At': now.toISOString(),
      'Sync Status': this.appsScriptUrl ? 'Pending Sync' : 'Local Only',
      'Capacity Review Required': Boolean(input['Capacity Review Required']),
      'Internal Notes': []
    };

    rawLeads.push(record);
    this._writeJson(this.leadsFile, rawLeads);

    const syncResult = await this._syncToGoogleSheets('customer_lead', record);
    this._setRecordSyncStatus(this.leadsFile, 'Lead ID', leadId, syncResult);
    record['Sync Status'] = syncResult.synced ? 'Synced' : (syncResult.mode === 'google-sheets-error' ? 'Pending Retry' : 'Local Only');
    this.recordAudit({ actor: 'chatbot', role: 'system', action: 'lead_created', targetId: leadId, summary: `Lead created for ${record['Customer Name']} (${record['Pickup Location']} -> ${record['Delivery Location']})` });

    return { duplicate: false, record, syncResult };
  }

  async saveFleetPartner(input) {
    const mobileCheck = validateIndianMobile(input['Mobile Number']);
    if (!mobileCheck.valid) {
      throw new Error('Invalid Indian mobile number.');
    }
    const emailCheck = validateOptionalEmail(input['Email Address'] || '');
    if (!emailCheck.valid) {
      throw new Error('Invalid email address.');
    }
    if (!String(input['Partner Name'] || '').trim() || !String(input['City'] || '').trim() || !String(input['Vehicle Type'] || '').trim()) {
      throw new Error('Partner name, city, and vehicle type are required.');
    }

    const rawPartners = this._readJson(this.partnersFile);
    const regNorm = String(input['Vehicle Registration Details'] || '').trim().toUpperCase();

    const duplicate = rawPartners.find((existing, idx) => {
      const norm = this._normalizePartnerRecord(existing, idx);
      const samePhone = this._normalizeMobileDigits(norm['Mobile Number']) === mobileCheck.digits10;
      const sameReg = regNorm && norm['Vehicle Registration Details'].trim().toUpperCase() === regNorm;
      return samePhone && sameReg;
    });

    if (duplicate) {
      const normalizedDup = this._normalizePartnerRecord(duplicate);
      return {
        duplicate: true,
        record: normalizedDup,
        syncResult: {
          synced: false,
          mode: 'duplicate-prevented',
          message: `Duplicate fleet partner registration prevented (existing ID: ${normalizedDup['Fleet Partner ID']}).`
        }
      };
    }

    const now = new Date();
    const partnerId = input['Fleet Partner ID'] || this.generateFleetPartnerId(now);
    const record = {
      'Fleet Partner ID': partnerId,
      'Partner Name': String(input['Partner Name']).trim(),
      'Mobile Number': mobileCheck.normalized,
      'Email Address': emailCheck.value,
      'Company Name': String(input['Company Name'] || 'Individual Operator').trim(),
      'Vehicle Type': String(input['Vehicle Type']).trim(),
      'Number of Vehicles': String(input['Number of Vehicles'] || '1').trim(),
      'Vehicle Registration Details': String(input['Vehicle Registration Details'] || 'Pending RC Details').trim(),
      'City': String(input['City']).trim(),
      'Preferred Routes': String(input['Preferred Routes'] || '').trim(),
      'Availability': String(input['Availability'] || '').trim(),
      'Additional Details': String(input['Additional Details'] || 'None').trim(),
      'Verification Status': input['Verification Status'] || 'Pending Verification (Test)',
      'Created At': now.toISOString(),
      'Sync Status': this.appsScriptUrl ? 'Pending Sync' : 'Local Only'
    };

    rawPartners.push(record);
    this._writeJson(this.partnersFile, rawPartners);

    const syncResult = await this._syncToGoogleSheets('fleet_partner', record);
    this._setRecordSyncStatus(this.partnersFile, 'Fleet Partner ID', partnerId, syncResult);
    record['Sync Status'] = syncResult.synced ? 'Synced' : (syncResult.mode === 'google-sheets-error' ? 'Pending Retry' : 'Local Only');
    this.recordAudit({ actor: 'chatbot', role: 'system', action: 'partner_registered', targetId: partnerId, summary: `Fleet partner registered: ${record['Partner Name']} (${record['City']})` });

    return { duplicate: false, record, syncResult };
  }

  async createManagementAlert({ type, summary, severity = 'normal', leadId = '', conversationId = '', details = null, skipSheetSync = false }) {
    const now = new Date();
    const alerts = this._readJson(this.alertsFile);
    const dateStamp = this.formatDateISO(now).replaceAll('-', '');
    const id = `ALT-${dateStamp}-${String(alerts.length + 1).padStart(3, '0')}`;
    const alert = {
      id,
      timestamp: now.toISOString(),
      type,
      severity,
      summary,
      leadId,
      conversationId,
      details,
      status: 'Open',
      read: false
    };

    alerts.unshift(alert);
    this._writeJson(this.alertsFile, alerts);

    if (!skipSheetSync) {
      await this._syncToGoogleSheets('management_alert', alert);
    }
    await this._postWebhook(this.managementWebhookUrl, alert);

    return alert;
  }

  updateLeadStatus(leadId, updates) {
    const rawLeads = this._readJson(this.leadsFile);
    const idx = rawLeads.findIndex((r) => r['Lead ID'] === leadId);
    if (idx === -1) return null;

    let statusChangedTo = null;
    if (updates['Lead Status'] !== undefined) {
      const nextStatus = String(updates['Lead Status']).trim();
      if (!LEAD_STATUSES.includes(nextStatus)) {
        throw new Error(`Invalid lead status: ${nextStatus}`);
      }
      if (rawLeads[idx]['Lead Status'] !== nextStatus) {
        statusChangedTo = nextStatus;
      }
      rawLeads[idx]['Lead Status'] = nextStatus;
    }

    for (const key of ['Assigned Staff', 'Follow-up Date', 'Remarks']) {
      if (updates[key] !== undefined) {
        rawLeads[idx][key] = String(updates[key]).trim();
      }
    }

    this._writeJson(this.leadsFile, rawLeads);
    const normalized = this._normalizeLeadRecord(rawLeads[idx]);

    if (this.appsScriptUrl) {
      this._syncToGoogleSheets('update_lead_status', normalized).catch(() => {});
    }
    if (statusChangedTo && ['Qualified', 'Converted', 'Closed'].includes(statusChangedTo)) {
      this.createManagementAlert({
        type: 'Important Lead Status Change',
        severity: 'normal',
        leadId,
        summary: `Lead ${leadId} (${normalized['Customer Name']}) moved to status "${statusChangedTo}".`
      }).catch(() => {});
    }
    return normalized;
  }

  addLeadNote(leadId, { note, author }) {
    const cleanNote = String(note || '').trim();
    if (!cleanNote) {
      throw new Error('Note content cannot be empty.');
    }
    const rawLeads = this._readJson(this.leadsFile);
    const idx = rawLeads.findIndex((r) => r['Lead ID'] === leadId);
    if (idx === -1) return null;

    const existingNotes = Array.isArray(rawLeads[idx]['Internal Notes']) ? rawLeads[idx]['Internal Notes'] : [];
    existingNotes.unshift({
      id: `NOTE-${Date.now()}`,
      author: String(author || 'Staff'),
      text: cleanNote,
      createdAt: new Date().toISOString()
    });
    rawLeads[idx]['Internal Notes'] = existingNotes;
    this._writeJson(this.leadsFile, rawLeads);
    return this._normalizeLeadRecord(rawLeads[idx]);
  }

  updatePartnerStatus(partnerId, { verificationStatus }) {
    const rawPartners = this._readJson(this.partnersFile);
    const idx = rawPartners.findIndex((p, i) => this._normalizePartnerRecord(p, i)['Fleet Partner ID'] === partnerId);
    if (idx === -1) return null;

    if (!PARTNER_VERIFICATION_STATUSES.includes(verificationStatus)) {
      throw new Error(`Invalid verification status: ${verificationStatus}`);
    }
    const currentStatus = this._normalizePartnerRecord(rawPartners[idx], idx)['Verification Status'];
    if (!isAllowedPartnerStatusTransition(currentStatus, verificationStatus)) {
      throw new Error(`Invalid partner status transition: ${currentStatus} -> ${verificationStatus}`);
    }

    rawPartners[idx]['Fleet Partner ID'] = this._normalizePartnerRecord(rawPartners[idx], idx)['Fleet Partner ID'];
    rawPartners[idx]['Verification Status'] = verificationStatus;
    this._writeJson(this.partnersFile, rawPartners);
    const normalized = this._normalizePartnerRecord(rawPartners[idx], idx);

    if (this.appsScriptUrl) {
      this._syncToGoogleSheets('update_partner_status', normalized).catch(() => {});
    }
    if (['Approved', 'Rejected'].includes(verificationStatus)) {
      this.createManagementAlert({
        type: 'Fleet Partner Status Updated',
        severity: 'normal',
        summary: `Fleet Partner ${partnerId} (${normalized['Partner Name']}) marked "${verificationStatus}".`
      }).catch(() => {});
    }
    return normalized;
  }

  resolveAlert(alertId) {
    const alerts = this._readJson(this.alertsFile);
    const idx = alerts.findIndex((a) => a.id === alertId);
    if (idx === -1) return null;
    alerts[idx].status = 'Resolved';
    alerts[idx].read = true;
    this._writeJson(this.alertsFile, alerts);
    return this._normalizeAlert(alerts[idx]);
  }

  reopenAlert(alertId) {
    const alerts = this._readJson(this.alertsFile);
    const idx = alerts.findIndex((a) => a.id === alertId);
    if (idx === -1) return null;
    alerts[idx].status = 'Open';
    this._writeJson(this.alertsFile, alerts);
    return this._normalizeAlert(alerts[idx]);
  }

  markAlertRead(alertId, read = true) {
    const alerts = this._readJson(this.alertsFile);
    const idx = alerts.findIndex((a) => a.id === alertId);
    if (idx === -1) return null;
    alerts[idx].read = Boolean(read);
    this._writeJson(this.alertsFile, alerts);
    return this._normalizeAlert(alerts[idx]);
  }

  markAllAlertsRead() {
    const alerts = this._readJson(this.alertsFile).map((a) => ({ ...a, read: true }));
    this._writeJson(this.alertsFile, alerts);
    return alerts.length;
  }

  configureIntegration({ appsScriptUrl, appsScriptSecret, managementWebhookUrl }) {
    if (typeof appsScriptUrl === 'string') this.appsScriptUrl = appsScriptUrl.trim();
    if (typeof appsScriptSecret === 'string') this.appsScriptSecret = appsScriptSecret.trim();
    if (typeof managementWebhookUrl === 'string') this.managementWebhookUrl = managementWebhookUrl.trim();
    // Persist ONLY non-secret endpoint URLs locally (secrets stay in .env/memory)
    fs.writeFileSync(
      this.integrationFile,
      JSON.stringify(
        {
          appsScriptUrl: this.appsScriptUrl,
          managementWebhookUrl: this.managementWebhookUrl
        },
        null,
        2
      ) + '\n',
      'utf8'
    );
    return this.getIntegrationStatus();
  }

  getIntegrationStatus() {
    const queue = this.getSyncQueue();
    return {
      mode: this.appsScriptUrl ? 'google-sheets-connected' : 'local-test-database',
      googleSheetsConfigured: Boolean(this.appsScriptUrl),
      managementWebhookConfigured: Boolean(this.managementWebhookUrl),
      pendingSyncCount: queue.length,
      databaseName: 'Daily Haulage – Test Customer Lead Database'
    };
  }

  async verifyGoogleSheetsConnection() {
    if (!this.appsScriptUrl) {
      return {
        ok: false,
        connected: false,
        message: 'Google Apps Script URL is not configured.',
        checkedAt: new Date().toISOString()
      };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const res = await this.fetchImpl(this.appsScriptUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'health', secret: this.appsScriptSecret || undefined }),
        signal: controller.signal
      });
      const text = await res.text();
      if (!res.ok) {
        return { ok: false, connected: false, message: `HTTP ${res.status}: ${text.slice(0, 120)}`, checkedAt: new Date().toISOString() };
      }
      return { ok: true, connected: true, message: 'Google Apps Script endpoint reachable.', checkedAt: new Date().toISOString() };
    } catch (err) {
      return {
        ok: false,
        connected: false,
        message: err.name === 'AbortError' ? 'Connection check timed out.' : err.message,
        checkedAt: new Date().toISOString()
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async retryPendingSyncs() {
    const queue = this.getSyncQueue();
    if (!this.appsScriptUrl || queue.length === 0) {
      return { retried: 0, succeeded: 0, remaining: queue.length };
    }
    const remaining = [];
    let succeeded = 0;

    for (const item of queue) {
      const res = await this._syncToGoogleSheets(item.action, item.payload, { fromRetry: true });
      if (res.synced) {
        succeeded += 1;
        if (item.action === 'customer_lead' && item.payload['Lead ID']) {
          this._setRecordSyncStatus(this.leadsFile, 'Lead ID', item.payload['Lead ID'], res);
        }
        if (item.action === 'fleet_partner' && item.payload['Fleet Partner ID']) {
          this._setRecordSyncStatus(this.partnersFile, 'Fleet Partner ID', item.payload['Fleet Partner ID'], res);
        }
      } else {
        remaining.push({
          ...item,
          attempts: (item.attempts || 1) + 1,
          lastError: res.message,
          lastAttemptAt: new Date().toISOString()
        });
      }
    }

    this._writeJson(this.syncQueueFile, remaining);
    return { retried: queue.length, succeeded, remaining: remaining.length };
  }

  _setRecordSyncStatus(filePath, idKey, idValue, syncResult) {
    const rows = this._readJson(filePath);
    const idx = rows.findIndex((r) => r[idKey] === idValue);
    if (idx === -1) return;
    rows[idx]['Sync Status'] = syncResult.synced
      ? 'Synced'
      : syncResult.mode === 'google-sheets-error'
        ? 'Pending Retry'
        : 'Local Only';
    this._writeJson(filePath, rows);
  }

  _enqueueFailedSync(action, payload, errorMsg) {
    const queue = this._readJson(this.syncQueueFile);
    queue.push({
      id: `SYNC-${Date.now()}-${queue.length + 1}`,
      action,
      payload,
      attempts: 1,
      lastError: errorMsg,
      createdAt: new Date().toISOString()
    });
    this._writeJson(this.syncQueueFile, queue);
  }

  exportCsv(sheetType, options = {}) {
    const isPartner = sheetType === 'fleet_partner';
    const columns = isPartner ? FLEET_PARTNER_COLUMNS : CUSTOMER_LEAD_COLUMNS;
    const rows = isPartner ? this.getFleetPartners() : this.getCustomerLeads();
    const maskPii = Boolean(options.maskPii);

    const escapeCell = (val) => {
      let str = String(val ?? '');
      if (/^[=@\t\r]/.test(str) || /^[+-][^0-9\s]/.test(str)) {
        str = `'${str}`;
      }
      if (/[",\r\n]/.test(str)) {
        return `"${str.replaceAll('"', '""')}"`;
      }
      return str;
    };

    const sanitizeRow = (row) => {
      if (!maskPii) return row;
      const copy = { ...row };
      const digits = String(copy['Mobile Number'] || '').replace(/\D/g, '');
      copy['Mobile Number'] = digits.length >= 4 ? `******${digits.slice(-4)}` : '****';
      if (copy['Email Address'] && copy['Email Address'] !== 'Not Provided') {
        copy['Email Address'] = '***@***';
      }
      if (isPartner && copy['Vehicle Registration Details']) {
        copy['Vehicle Registration Details'] = '******';
      }
      return copy;
    };

    const lines = [columns.map(escapeCell).join(',')];
    for (const row of rows) {
      const safeRow = sanitizeRow(row);
      lines.push(columns.map((col) => escapeCell(safeRow[col])).join(','));
    }
    return lines.join('\r\n');
  }

  async _syncToGoogleSheets(action, payload, options = {}) {
    if (!this.appsScriptUrl) {
      return {
        synced: false,
        mode: 'local-test-database',
        message: 'Saved to local Test Lead Database (Google Apps Script URL not yet connected).'
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await this.fetchImpl(this.appsScriptUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          secret: this.appsScriptSecret || undefined,
          payload
        }),
        signal: controller.signal
      });
      const text = await res.text();
      if (!res.ok) {
        const msg = `Google Apps Script returned HTTP ${res.status}: ${text.slice(0, 200)}`;
        if (!options.fromRetry && action !== 'management_alert') {
          this._enqueueFailedSync(action, payload, msg);
          await this.createManagementAlert({
            type: 'Google Sheets Sync Failed',
            severity: 'high',
            leadId: payload['Lead ID'] || '',
            summary: `${action} failed (${msg}). Queued for retry; data preserved locally.`,
            skipSheetSync: true
          });
        }
        return { synced: false, mode: 'google-sheets-error', message: msg };
      }
      return {
        synced: true,
        mode: 'google-sheets-connected',
        message: 'Synced to Google Sheets via Apps Script.'
      };
    } catch (err) {
      const msg = `Google Sheets sync failed (saved locally): ${err.name === 'AbortError' ? 'Timeout' : err.message}`;
      if (!options.fromRetry && action !== 'management_alert') {
        this._enqueueFailedSync(action, payload, msg);
        await this.createManagementAlert({
          type: 'Google Sheets Sync Failed',
          severity: 'high',
          leadId: payload['Lead ID'] || '',
          summary: `${action} failed (${msg}). Queued for retry; data preserved locally.`,
          skipSheetSync: true
        });
      }
      return { synced: false, mode: 'google-sheets-error', message: msg };
    } finally {
      clearTimeout(timer);
    }
  }

  async _postWebhook(url, payload) {
    if (!url) return false;
    try {
      await this.fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      return true;
    } catch {
      return false;
    }
  }
}

module.exports = {
  LeadDatabase,
  resolveDataDir,
  CUSTOMER_LEAD_COLUMNS,
  FLEET_PARTNER_COLUMNS,
  PARTNER_VERIFICATION_STATUSES,
  isAllowedPartnerStatusTransition
};
