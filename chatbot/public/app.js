const STORAGE_KEYS = {
  SESSION_ID: 'dh_chat_session_id',
  LANG_PREF: 'dh_chat_language',
  STAFF_TOKEN: 'dh_staff_token'
};

const state = {
  sessionId: null,
  languagePreference: 'auto',
  activeLanguage: 'en',
  sending: false,
  lastAssistantReply: '',
  lastAgentReply: '',
  lastAgentLanguage: 'en',
  recognition: null,
  agentRecognition: null,
  isListening: false,
  isAgentListening: false,
  staffUser: null,
  staffToken: null,
  activeTab: 'leads',
  cachedLeads: [],
  cachedPartners: [],
  selectedLeadId: null
};

let errorDismissTimer = null;

const els = {
  loadingScreen: document.getElementById('loadingScreen'),
  workspace: document.querySelector('.workspace'),
  viewSwitchBtns: document.querySelectorAll('.view-switch-btn'),
  globalErrorBanner: document.getElementById('globalErrorBanner'),
  globalErrorText: document.getElementById('globalErrorText'),
  dismissErrorBtn: document.getElementById('dismissErrorBtn'),
  chatMessages: document.getElementById('chatMessages'),
  chatTyping: document.getElementById('chatTyping'),
  quickReplies: document.getElementById('quickReplies'),
  chatForm: document.getElementById('chatForm'),
  chatInput: document.getElementById('chatInput'),
  sendBtn: document.getElementById('sendBtn'),
  resetChatBtn: document.getElementById('resetChatBtn'),
  chatFlowStatus: document.getElementById('chatFlowStatus'),
  stepProgress: document.getElementById('stepProgress'),
  syncBadge: document.getElementById('syncBadge'),
  syncBadgeText: document.getElementById('syncBadgeText'),
  sidebarDbMode: document.getElementById('sidebarDbMode'),
  leadsCount: document.getElementById('leadsCount'),
  partnersCount: document.getElementById('partnersCount'),
  alertsCount: document.getElementById('alertsCount'),
  kpiLeads: document.getElementById('kpiLeads'),
  kpiNewLeads: document.getElementById('kpiNewLeads'),
  kpiPartners: document.getElementById('kpiPartners'),
  kpiOpenAlerts: document.getElementById('kpiOpenAlerts'),
  leadsTableWrap: document.getElementById('leadsTableWrap'),
  leadsEmptyState: document.getElementById('leadsEmptyState'),
  leadsTableBody: document.getElementById('leadsTableBody'),
  partnersTableWrap: document.getElementById('partnersTableWrap'),
  partnersEmptyState: document.getElementById('partnersEmptyState'),
  partnersTableBody: document.getElementById('partnersTableBody'),
  alertsList: document.getElementById('alertsList'),
  refreshTriggers: document.querySelectorAll('.refresh-trigger'),
  integrationForm: document.getElementById('integrationForm'),
  integrationFeedback: document.getElementById('integrationFeedback'),
  appsScriptUrl: document.getElementById('appsScriptUrl'),
  appsScriptSecret: document.getElementById('appsScriptSecret'),
  managementWebhookUrl: document.getElementById('managementWebhookUrl'),
  loginModal: document.getElementById('loginModal'),
  openLoginBtn: document.getElementById('openLoginBtn'),
  sidebarLoginBtn: document.getElementById('sidebarLoginBtn'),
  closeLoginBtn: document.getElementById('closeLoginBtn'),
  loginForm: document.getElementById('loginForm'),
  loginEmail: document.getElementById('loginEmail'),
  loginPassword: document.getElementById('loginPassword'),
  loginNotice: document.getElementById('loginNotice'),
  avatarStage: document.getElementById('avatarStage'),
  avatarWaveformBars: document.getElementById('avatarWaveformBars'),
  avatarStateCode: document.getElementById('avatarStateCode'),
  avatarStateLabel: document.getElementById('avatarStateLabel'),
  avatarStateDesc: document.getElementById('avatarStateDesc'),
  voiceProviderBadge: document.getElementById('voiceProviderBadge'),
  voiceListenBtn: document.getElementById('voiceListenBtn'),
  voiceListenLabel: document.getElementById('voiceListenLabel'),
  speakLastBtn: document.getElementById('speakLastBtn'),
  speakLastLabel: document.getElementById('speakLastLabel'),
  voicePauseBtn: document.getElementById('voicePauseBtn'),
  voicePauseLabel: document.getElementById('voicePauseLabel'),
  voiceStopBtn: document.getElementById('voiceStopBtn'),
  voiceMuteBtn: document.getElementById('voiceMuteBtn'),
  voiceMuteLabel: document.getElementById('voiceMuteLabel'),
  voiceLocaleSelect: document.getElementById('voiceLocaleSelect'),
  voiceSelect: document.getElementById('voiceSelect'),
  voiceSpeedRange: document.getElementById('voiceSpeedRange'),
  voiceSpeedLabel: document.getElementById('voiceSpeedLabel'),
  voiceTranscriptNotice: document.getElementById('voiceTranscriptNotice'),
  clearTranscriptBtn: document.getElementById('clearTranscriptBtn'),
  languageSelect: document.getElementById('languageSelect'),
  detectedLangBadge: document.getElementById('detectedLangBadge'),
  agentAuthBadge: document.getElementById('agentAuthBadge'),
  agentAuthBtn: document.getElementById('agentAuthBtn'),
  agentSignOutBtn: document.getElementById('agentSignOutBtn'),
  agentQueryForm: document.getElementById('agentQueryForm'),
  agentQueryInput: document.getElementById('agentQueryInput'),
  agentMicBtn: document.getElementById('agentMicBtn'),
  agentMicLabel: document.getElementById('agentMicLabel'),
  agentResponseBody: document.getElementById('agentResponseBody'),
  agentSpeakBtn: document.getElementById('agentSpeakBtn'),
  agentStopSpeakBtn: document.getElementById('agentStopSpeakBtn'),
  adminAuthGate: document.getElementById('adminAuthGate'),
  adminGateLoginBtn: document.getElementById('adminGateLoginBtn'),
  leadSearchInput: document.getElementById('leadSearchInput'),
  leadStatusFilter: document.getElementById('leadStatusFilter'),
  leadVehicleFilter: document.getElementById('leadVehicleFilter'),
  exportLeadsBtn: document.getElementById('exportLeadsBtn'),
  partnerSearchInput: document.getElementById('partnerSearchInput'),
  partnerStatusFilter: document.getElementById('partnerStatusFilter'),
  exportPartnersBtn: document.getElementById('exportPartnersBtn'),
  leadDetailsModal: document.getElementById('leadDetailsModal'),
  closeLeadDetailsBtn: document.getElementById('closeLeadDetailsBtn'),
  leadDetailsTitle: document.getElementById('leadDetailsTitle'),
  leadDetailsGrid: document.getElementById('leadDetailsGrid'),
  leadNoteForm: document.getElementById('leadNoteForm'),
  leadNoteInput: document.getElementById('leadNoteInput'),
  leadNotesList: document.getElementById('leadNotesList'),
  welcomeShowcase: document.getElementById('welcomeShowcase'),
  welcomeVoiceCta: document.getElementById('welcomeVoiceCta'),
  welcomeActionCards: document.querySelectorAll('.welcome-action-card'),
  langPills: document.querySelectorAll('.lang-pill'),
  chatViewport: document.querySelector('.chat-viewport-wrap'),
  scrollBottomBtn: document.getElementById('scrollBottomBtn'),
  clearChatBtn: document.getElementById('clearChatBtn')
};

const avatar = new window.DailyHaulageAvatar.AvatarController({
  onChange(meta) {
    if (!els.avatarStage) return;
    els.avatarStage.dataset.state = meta.state;
    els.avatarStateCode.textContent = meta.state;
    els.avatarStateLabel.textContent = meta.label;
    els.avatarStateDesc.textContent = meta.description;
  }
});
window.dailyHaulageAvatar = avatar;

function buildCircularWaveform(count = 24) {
  if (!els.avatarWaveformBars) return;
  const svgNs = 'http://www.w3.org/2000/svg';
  els.avatarWaveformBars.innerHTML = '';
  const cx = 90;
  const cy = 90;
  const innerR = 52;
  const outerR = 64;

  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 - Math.PI / 2;
    const x1 = cx + Math.cos(angle) * innerR;
    const y1 = cy + Math.sin(angle) * innerR;
    const len = outerR + (i % 3 === 0 ? 5 : i % 2 === 0 ? 2 : 0);
    const x2 = cx + Math.cos(angle) * len;
    const y2 = cy + Math.sin(angle) * len;

    const line = document.createElementNS(svgNs, 'line');
    line.setAttribute('x1', x1.toFixed(2));
    line.setAttribute('y1', y1.toFixed(2));
    line.setAttribute('x2', x2.toFixed(2));
    line.setAttribute('y2', y2.toFixed(2));
    line.setAttribute('class', 'wave-bar');
    line.style.setProperty('--bar-idx', String(i));
    els.avatarWaveformBars.appendChild(line);
  }
}

function escapeHtml(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatMessageHtml(text) {
  return escapeHtml(text)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
}

function showError(message) {
  window.clearTimeout(errorDismissTimer);
  els.globalErrorText.textContent = message;
  els.globalErrorBanner.hidden = false;
  avatar.setState('ERROR', message);
  errorDismissTimer = window.setTimeout(hideError, 8000);
}

function hideError() {
  window.clearTimeout(errorDismissTimer);
  errorDismissTimer = null;
  els.globalErrorBanner.hidden = true;
  if (avatar.getState() === 'ERROR') {
    avatar.reset();
  }
}

async function apiJson(url, options = {}) {
  let res;
  try {
    res = await fetch(url, { credentials: 'same-origin', ...options });
  } catch (error) {
    if (error instanceof TypeError) {
      throw new Error(
        `Cannot reach the Daily Haulage API at ${window.location.origin}. ` +
        'Open this page from the running application server and confirm it is available.'
      );
    }
    throw error;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed with status ${res.status}`);
  }
  hideError();
  return data;
}

function formatMessageTime(isoOrDate) {
  try {
    const dt = isoOrDate ? new Date(isoOrDate) : new Date();
    if (Number.isNaN(dt.getTime())) return '';
    return dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function updateWelcomeShowcaseVisibility() {
  if (!els.welcomeShowcase) return;
  const hasUserMessages = els.chatMessages.querySelectorAll('.msg-user').length > 0;
  const totalMessages = els.chatMessages.querySelectorAll('.msg').length;
  els.welcomeShowcase.hidden = hasUserMessages || totalMessages > 1;
}

function updateScrollBottomButton() {
  const scroller = els.chatViewport || els.chatMessages;
  if (!els.scrollBottomBtn || !scroller) return;
  const distanceFromBottom =
    scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
  els.scrollBottomBtn.hidden = distanceFromBottom < 80;
}

function appendMessage(role, content, timestamp = null) {
  const row = document.createElement('div');
  row.className = `msg-row msg-row-${role}`;

  const bubble = document.createElement('div');
  bubble.className = `msg msg-${role}`;
  bubble.innerHTML = role === 'assistant' ? formatMessageHtml(content) : escapeHtml(content);

  const meta = document.createElement('div');
  meta.className = 'msg-meta';
  const timeText = formatMessageTime(timestamp);
  const senderLabel = role === 'assistant' ? 'Daily Haulage AI' : 'You';
  const labelSpan = document.createElement('span');
  labelSpan.textContent = timeText ? `${senderLabel} · ${timeText}` : senderLabel;
  meta.appendChild(labelSpan);

  if (role === 'assistant') {
    const speakBtn = document.createElement('button');
    speakBtn.type = 'button';
    speakBtn.className = 'msg-speak-mini';
    speakBtn.title = 'Listen to this reply';
    speakBtn.setAttribute('aria-label', 'Listen to this reply');
    speakBtn.textContent = 'Listen';
    speakBtn.addEventListener('click', () => {
      speakTextWithAvatar(String(content || ''), state.activeLanguage);
    });
    meta.appendChild(speakBtn);
    state.lastAssistantReply = String(content || '');
  }

  row.append(bubble, meta);
  els.chatMessages.appendChild(row);
  updateWelcomeShowcaseVisibility();
  const scroller = els.chatViewport || els.chatMessages;
  if (els.welcomeShowcase && !els.welcomeShowcase.hidden) {
    scroller.scrollTop = 0;
  } else {
    scroller.scrollTop = scroller.scrollHeight;
  }
  updateScrollBottomButton();
}

function renderQuickReplies(items = []) {
  els.quickReplies.innerHTML = '';
  for (const label of items) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip';
    btn.textContent = label;
    btn.addEventListener('click', () => sendMessage(label));
    els.quickReplies.appendChild(btn);
  }
}

function setSendingState(isSending) {
  state.sending = isSending;
  els.sendBtn.disabled = isSending;
  els.chatInput.disabled = isSending;
  els.chatTyping.hidden = !isSending;
}

function updateProgressUI(payload) {
  const mode = payload.mode || 'idle';
  const labels = {
    idle: 'Ready · Approved company info & step-by-step capture',
    collecting_customer: 'Collecting Transport Enquiry (1 question at a time)',
    confirming_customer: 'Awaiting Customer Confirmation',
    collecting_partner: 'Collecting Fleet Partner Details',
    confirming_partner: 'Awaiting Fleet Partner Confirmation',
    completed: 'Enquiry Confirmed & Saved',
    incomplete: 'Incomplete Enquiry Paused'
  };
  els.chatFlowStatus.textContent = labels[mode] || mode;

  if (mode === 'collecting_customer') {
    els.stepProgress.hidden = false;
    els.stepProgress.textContent = `Question ${Math.min((payload.stepIndex || 0) + 1, 12)} of 12`;
  } else if (mode === 'collecting_partner') {
    els.stepProgress.hidden = false;
    els.stepProgress.textContent = `Question ${Math.min((payload.stepIndex || 0) + 1, 11)} of 11`;
  } else if (mode === 'confirming_customer' || mode === 'confirming_partner') {
    els.stepProgress.hidden = false;
    els.stepProgress.textContent = 'Review & Confirm';
  } else {
    els.stepProgress.hidden = true;
  }
}

function updateLanguageUI(language, preference) {
  if (language) {
    state.activeLanguage = language;
    const labels = {
      en: 'English · en-IN',
      ta: 'தமிழ் · ta-IN',
      tanglish: 'Tanglish · ta/en'
    };
    if (els.detectedLangBadge) {
      els.detectedLangBadge.textContent = labels[language] || language;
    }
  }
  if (preference) {
    state.languagePreference = preference;
    if (els.languageSelect) {
      els.languageSelect.value = preference;
    }
    if (els.langPills) {
      for (const pill of els.langPills) {
        const isActive = pill.dataset.langPref === preference;
        pill.classList.toggle('active', isActive);
        pill.setAttribute('aria-pressed', String(isActive));
      }
    }
    try {
      localStorage.setItem(STORAGE_KEYS.LANG_PREF, preference);
    } catch {
      // ignore storage errors
    }
  }
}

function persistSessionId(sessionId) {
  state.sessionId = sessionId || null;
  try {
    if (sessionId) {
      localStorage.setItem(STORAGE_KEYS.SESSION_ID, sessionId);
    } else {
      localStorage.removeItem(STORAGE_KEYS.SESSION_ID);
    }
  } catch {
    // ignore storage errors
  }
}

async function revokeGuestSessionById(sessionId) {
  if (!sessionId) return;
  try {
    await fetch(`/api/chat/session/${encodeURIComponent(sessionId)}/revoke`, {
      method: 'POST',
      credentials: 'same-origin'
    });
  } catch {
    // non-blocking
  }
}

async function restoreOrStartConversation() {
  let savedSessionId = null;
  try {
    localStorage.removeItem('dh_chat_guest_capability');
    const savedPref = localStorage.getItem(STORAGE_KEYS.LANG_PREF);
    if (savedPref && ['auto', 'en', 'ta'].includes(savedPref)) {
      updateLanguageUI(null, savedPref);
    }
    savedSessionId = localStorage.getItem(STORAGE_KEYS.SESSION_ID);
  } catch {
    savedSessionId = null;
  }

  if (savedSessionId) {
    try {
      const res = await fetch(`/api/chat/session/${encodeURIComponent(savedSessionId)}`, {
        credentials: 'same-origin',
        headers: chatHeaders()
      });
      if (res.ok) {
        const data = await res.json();
        hideError();
        state.sessionId = data.sessionId;
        els.chatMessages.innerHTML = '';
        for (const msg of data.history || []) {
          appendMessage(msg.role, msg.content, msg.timestamp);
        }
        renderQuickReplies(data.quickReplies || []);
        updateProgressUI(data);
        updateLanguageUI(data.language || 'en', data.languagePreference || state.languagePreference);
        updateWelcomeShowcaseVisibility();
        avatar.setState('IDLE');
        return;
      }
    } catch {
      // fall through to fresh conversation
    }
  }

  await startNewConversation();
}

async function startNewConversation() {
  const previousSessionId = state.sessionId;
  const wasGuest = !state.staffToken;
  try {
    stopSpeaking();
    persistSessionId(null);
    els.chatMessages.innerHTML = '';
    updateWelcomeShowcaseVisibility();
    setSendingState(true);
    avatar.setState('PROCESSING', 'Connecting to Daily Haulage AI Assistant...');
    if (wasGuest && previousSessionId) {
      await revokeGuestSessionById(previousSessionId);
    }
    const data = await apiJson('/api/chat/welcome', {
      method: 'POST',
      headers: chatHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ languagePreference: state.languagePreference })
    });
    persistSessionId(data.sessionId);
    appendMessage('assistant', data.reply);
    renderQuickReplies(data.quickReplies);
    updateProgressUI(data);
    updateLanguageUI(data.language, data.languagePreference);
    avatar.setState('IDLE');
  } catch (err) {
    showError(`Unable to start conversation: ${err.message}`);
  } finally {
    setSendingState(false);
    els.chatInput.focus();
  }
}

async function sendMessage(text) {
  const trimmed = text.trim();
  if (!trimmed || state.sending) return;
  stopSpeaking();
  appendMessage('user', trimmed);
  els.chatInput.value = '';
  renderQuickReplies([]);
  setSendingState(true);
  avatar.setState('PROCESSING');

  try {
    const data = await apiJson('/api/chat/message', {
      method: 'POST',
      headers: chatHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        sessionId: state.sessionId,
        message: trimmed,
        languagePreference: state.languagePreference
      })
    });
    persistSessionId(data.sessionId);
    appendMessage('assistant', data.reply);
    renderQuickReplies(data.quickReplies);
    updateProgressUI(data);
    updateLanguageUI(data.language, data.languagePreference);
    avatar.setState('IDLE');
    await refreshDashboard();
  } catch (err) {
    showError(`Message failed: ${err.message}`);
  } finally {
    setSendingState(false);
    els.chatInput.focus();
  }
}

function authHeaders(extra = {}) {
  const headers = { ...extra };
  if (state.staffToken) {
    headers.Authorization = `Bearer ${state.staffToken}`;
  }
  return headers;
}

function chatHeaders(extra = {}) {
  return authHeaders(extra);
}

function updateAdminGateVisibility() {
  const protectedTabs = ['leads', 'partners', 'alerts'];
  const needsAuth = !state.staffToken && protectedTabs.includes(state.activeTab);
  if (els.adminAuthGate) {
    els.adminAuthGate.hidden = !needsAuth;
  }
  for (const t of protectedTabs) {
    const el = document.getElementById(`tab-${t}`);
    if (el) {
      el.style.display = needsAuth ? 'none' : '';
    }
  }
}

async function refreshDashboard() {
  updateAdminGateVisibility();
  try {
    const statusData = await apiJson('/api/integrations');
    if (statusData.googleSheetsConfigured) {
      if (els.syncBadgeText) els.syncBadgeText.textContent = 'Google Sheets Connected';
      if (els.syncBadge) els.syncBadge.className = 'badge badge-connected';
      if (els.sidebarDbMode) els.sidebarDbMode.textContent = 'Google Sheets Live';
    } else {
      if (els.syncBadgeText) els.syncBadgeText.textContent = 'Local Test DB Mode';
      if (els.syncBadge) els.syncBadge.className = 'badge badge-local';
      if (els.sidebarDbMode) els.sidebarDbMode.textContent = 'Test Sample Data';
    }

    if (!state.staffToken) {
      state.cachedLeads = [];
      state.cachedPartners = [];
      if (els.leadsCount) els.leadsCount.textContent = '🔒';
      if (els.partnersCount) els.partnersCount.textContent = '🔒';
      if (els.alertsCount) els.alertsCount.textContent = '🔒';
      if (els.kpiLeads) els.kpiLeads.textContent = '—';
      if (els.kpiNewLeads) els.kpiNewLeads.textContent = '—';
      if (els.kpiPartners) els.kpiPartners.textContent = '—';
      if (els.kpiOpenAlerts) els.kpiOpenAlerts.textContent = '—';
      return;
    }

    const leadParams = new URLSearchParams();
    if (els.leadSearchInput?.value.trim()) leadParams.set('q', els.leadSearchInput.value.trim());
    if (els.leadStatusFilter?.value) leadParams.set('status', els.leadStatusFilter.value);
    if (els.leadVehicleFilter?.value) leadParams.set('vehicle', els.leadVehicleFilter.value);

    const partnerParams = new URLSearchParams();
    if (els.partnerSearchInput?.value.trim()) partnerParams.set('q', els.partnerSearchInput.value.trim());
    if (els.partnerStatusFilter?.value) partnerParams.set('status', els.partnerStatusFilter.value);

    const [leadsData, partnersData, alertsData] = await Promise.all([
      apiJson(`/api/leads?${leadParams.toString()}`, { headers: authHeaders() }),
      apiJson(`/api/partners?${partnerParams.toString()}`, { headers: authHeaders() }),
      apiJson('/api/alerts', { headers: authHeaders() })
    ]);

    const leads = leadsData.leads || [];
    const partners = partnersData.partners || [];
    const alerts = alertsData.alerts || [];
    state.cachedLeads = leads;
    state.cachedPartners = partners;

    renderLeads(leads);
    renderPartners(partners);
    renderAlerts(alerts);

    const newLeads = leads.filter((l) => l['Lead Status'] === 'New').length;
    const openAlerts = alerts.filter((a) => !String(a.status).startsWith('Resolved')).length;
    els.kpiLeads.textContent = String(leads.length);
    els.kpiNewLeads.textContent = String(newLeads);
    els.kpiPartners.textContent = String(partners.length);
    els.kpiOpenAlerts.textContent = String(openAlerts);
  } catch (err) {
    showError(`Unable to refresh dashboard data: ${err.message}`);
  }
}

function renderLeads(leads) {
  els.leadsCount.textContent = String(leads.length);
  els.leadsTableBody.innerHTML = '';

  const isEmpty = leads.length === 0;
  els.leadsEmptyState.hidden = !isEmpty;
  els.leadsTableWrap.hidden = isEmpty;
  if (isEmpty) return;

  const canWrite = state.staffUser && ['admin', 'staff'].includes(state.staffUser.role);
  const cols = [
    'Lead ID', 'Enquiry Date', 'Customer Name', 'Mobile Number', 'Email Address',
    'Company Name', 'Pickup Location', 'Delivery Location', 'Goods Type',
    'Approximate Weight', 'Vehicle Requirement', 'Trip Frequency', 'Required Date',
    'Remarks', 'Lead Status', 'Created At'
  ];

  for (const row of [...leads].reverse()) {
    const tr = document.createElement('tr');
    for (const col of cols) {
      const td = document.createElement('td');
      if (col === 'Lead Status') {
        const select = document.createElement('select');
        select.className = 'status-select';
        select.disabled = !canWrite;
        select.setAttribute('aria-label', `Lead status for ${row['Lead ID']}`);
        for (const opt of ['New', 'Contacted', 'Follow-up', 'Qualified', 'Converted', 'Closed']) {
          const o = document.createElement('option');
          o.value = opt;
          o.textContent = opt;
          if (row[col] === opt) o.selected = true;
          select.appendChild(o);
        }
        select.addEventListener('change', async () => {
          try {
            await apiJson(`/api/leads/${encodeURIComponent(row['Lead ID'])}`, {
              method: 'PATCH',
              headers: authHeaders({ 'Content-Type': 'application/json' }),
              body: JSON.stringify({ 'Lead Status': select.value })
            });
            await refreshDashboard();
          } catch (err) {
            showError(`Failed to update lead status: ${err.message}`);
          }
        });
        td.appendChild(select);
      } else if (col === 'Created At') {
        td.textContent = row[col] ? new Date(row[col]).toLocaleString() : '—';
      } else {
        td.textContent = row[col] ?? '';
      }
      tr.appendChild(td);
    }

    const actionTd = document.createElement('td');
    const viewBtn = document.createElement('button');
    viewBtn.type = 'button';
    viewBtn.className = 'btn btn-outline btn-mini';
    viewBtn.textContent = 'Details';
    viewBtn.addEventListener('click', () => openLeadDetailsModal(row));
    actionTd.appendChild(viewBtn);
    tr.appendChild(actionTd);

    els.leadsTableBody.appendChild(tr);
  }
}

function renderPartners(partners) {
  els.partnersCount.textContent = String(partners.length);
  els.partnersTableBody.innerHTML = '';

  const isEmpty = partners.length === 0;
  els.partnersEmptyState.hidden = !isEmpty;
  els.partnersTableWrap.hidden = isEmpty;
  if (isEmpty) return;

  const canWrite = state.staffUser && ['admin', 'staff'].includes(state.staffUser.role);
  const cols = [
    'Fleet Partner ID', 'Partner Name', 'Mobile Number', 'Email Address', 'Company Name',
    'Vehicle Type', 'Number of Vehicles', 'Vehicle Registration Details', 'City',
    'Preferred Routes', 'Availability', 'Additional Details', 'Verification Status', 'Created At'
  ];

  for (const row of [...partners].reverse()) {
    const tr = document.createElement('tr');
    for (const col of cols) {
      const td = document.createElement('td');
      td.textContent = col === 'Created At' && row[col] ? new Date(row[col]).toLocaleString() : (row[col] ?? '');
      tr.appendChild(td);
    }

    const actionTd = document.createElement('td');
    if (canWrite) {
      const status = String(row['Verification Status'] || '');
      const isLegacyStatus = ![
        'Pending Verification (Test)',
        'Under Review',
        'Approved',
        'Rejected'
      ].includes(status);
      const addStatusAction = (label, nextStatus) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn btn-outline btn-mini';
        button.textContent = label;
        button.style.marginLeft = actionTd.childElementCount ? '4px' : '0';
        button.addEventListener('click', () => updatePartnerVerification(row['Fleet Partner ID'], nextStatus));
        actionTd.appendChild(button);
      };

      if (status === 'Pending Verification (Test)' || isLegacyStatus) {
        addStatusAction('Start Review', 'Under Review');
      }
      if (
        status === 'Pending Verification (Test)' ||
        status === 'Under Review' ||
        isLegacyStatus
      ) {
        addStatusAction('Approve', 'Approved');
        addStatusAction('Reject', 'Rejected');
      }
      if (status !== 'Pending Verification (Test)') {
        addStatusAction('Reset to Pending', 'Pending Verification (Test)');
      }
    } else {
      actionTd.textContent = 'View Only';
    }
    tr.appendChild(actionTd);
    els.partnersTableBody.appendChild(tr);
  }
}

async function updatePartnerVerification(partnerId, verificationStatus) {
  try {
    await apiJson(`/api/partners/${encodeURIComponent(partnerId)}`, {
      method: 'PATCH',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ verificationStatus })
    });
    await refreshDashboard();
  } catch (err) {
    showError(`Failed to update partner status: ${err.message}`);
  }
}

function openLeadDetailsModal(lead) {
  state.selectedLeadId = lead['Lead ID'];
  els.leadDetailsTitle.textContent = `Enquiry ${lead['Lead ID']} — ${lead['Customer Name']}`;
  const displayFields = [
    'Customer Name', 'Mobile Number', 'Email Address', 'Company Name',
    'Pickup Location', 'Delivery Location', 'Goods Type', 'Approximate Weight',
    'Vehicle Requirement', 'Trip Frequency', 'Required Date', 'Lead Status',
    'Assigned Staff', 'Follow-up Date', 'Remarks'
  ];
  els.leadDetailsGrid.innerHTML = '';
  for (const key of displayFields) {
    const item = document.createElement('div');
    item.className = 'detail-item';
    const strong = document.createElement('strong');
    strong.textContent = key;
    const span = document.createElement('span');
    span.textContent = lead[key] || '—';
    item.append(strong, span);
    els.leadDetailsGrid.appendChild(item);
  }

  renderLeadNotes(lead['Internal Notes'] || []);
  const canWrite = state.staffUser && ['admin', 'staff'].includes(state.staffUser.role);
  els.leadNoteForm.hidden = !canWrite;
  els.leadDetailsModal.hidden = false;
}

function renderLeadNotes(notes) {
  els.leadNotesList.innerHTML = '';
  if (!Array.isArray(notes) || notes.length === 0) {
    els.leadNotesList.innerHTML = '<p class="subtext">No internal notes added yet.</p>';
    return;
  }
  for (const n of notes) {
    const div = document.createElement('div');
    div.className = 'note-item';
    const meta = document.createElement('div');
    meta.className = 'note-meta';
    meta.textContent = `${n.author || 'Staff'} · ${n.createdAt ? new Date(n.createdAt).toLocaleString() : ''}`;
    const body = document.createElement('div');
    body.textContent = n.text;
    div.append(meta, body);
    els.leadNotesList.appendChild(div);
  }
}

async function exportProtectedCsv(sheetType, filename) {
  if (!state.staffToken) {
    openLoginModal();
    return;
  }
  try {
    const res = await fetch(`/api/export/${encodeURIComponent(sheetType)}`, {
      headers: authHeaders()
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || `Export failed (${res.status})`);
    }
    const blob = await res.blob();
    hideError();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  } catch (err) {
    showError(`CSV export failed: ${err.message}`);
  }
}

function renderAlerts(alerts) {
  const openCount = alerts.filter((a) => !String(a.status).startsWith('Resolved')).length;
  els.alertsCount.textContent = String(openCount);
  els.alertsList.innerHTML = '';

  if (alerts.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.innerHTML = '<h4>No Management Alerts</h4><p>Pricing requests, complaints, and new leads will appear here.</p>';
    els.alertsList.appendChild(empty);
    return;
  }

  for (const alert of alerts) {
    const card = document.createElement('div');
    const isResolved = String(alert.status).startsWith('Resolved');
    card.className = `alert-card ${alert.severity === 'high' ? 'high' : ''} ${isResolved ? 'resolved' : ''}`;

    const left = document.createElement('div');
    const title = document.createElement('div');
    title.className = 'alert-title';
    title.textContent = `[${alert.id}] ${alert.type}`;
    const body = document.createElement('div');
    body.textContent = alert.summary;
    const meta = document.createElement('div');
    meta.className = 'alert-meta';
    meta.textContent = `${new Date(alert.timestamp).toLocaleString()} · Status: ${alert.status}`;
    left.append(title, body, meta);

    card.appendChild(left);

    if (!isResolved) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-outline';
      btn.textContent = 'Resolve';
      btn.addEventListener('click', async () => {
        try {
          await apiJson(`/api/alerts/${encodeURIComponent(alert.id)}/resolve`, {
            method: 'POST',
            headers: authHeaders()
          });
          await refreshDashboard();
        } catch (err) {
          showError(`Failed to resolve alert: ${err.message}`);
        }
      });
      card.appendChild(btn);
    }

    els.alertsList.appendChild(card);
  }
}

function openLoginModal() {
  els.loginModal.hidden = false;
  els.loginEmail.focus();
}

function closeLoginModal() {
  els.loginModal.hidden = true;
}

// Sidebar / Tab Navigation with keyboard accessibility
for (const tabBtn of document.querySelectorAll('.tab')) {
  tabBtn.addEventListener('click', () => {
    for (const b of document.querySelectorAll('.tab')) {
      b.classList.remove('active');
      b.setAttribute('aria-selected', 'false');
    }
    for (const c of document.querySelectorAll('.tab-content')) {
      c.classList.remove('active');
    }
    tabBtn.classList.add('active');
    tabBtn.setAttribute('aria-selected', 'true');
    state.activeTab = tabBtn.dataset.tab;
    document.getElementById(`tab-${tabBtn.dataset.tab}`).classList.add('active');
    updateAdminGateVisibility();
  });
}

// Mobile / Tablet View Switcher
for (const btn of els.viewSwitchBtns) {
  btn.addEventListener('click', () => {
    for (const b of els.viewSwitchBtns) {
      b.classList.remove('active');
      b.setAttribute('aria-selected', 'false');
    }
    btn.classList.add('active');
    btn.setAttribute('aria-selected', 'true');
    els.workspace.dataset.activeView = btn.dataset.view;
  });
}

els.chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  sendMessage(els.chatInput.value);
});

els.resetChatBtn.addEventListener('click', startNewConversation);
els.dismissErrorBtn.addEventListener('click', hideError);
for (const btn of els.refreshTriggers) {
  btn.addEventListener('click', refreshDashboard);
}

els.openLoginBtn?.addEventListener('click', openLoginModal);
els.sidebarLoginBtn?.addEventListener('click', openLoginModal);
els.closeLoginBtn?.addEventListener('click', closeLoginModal);
els.loginModal?.addEventListener('click', (e) => {
  if (e.target === els.loginModal) closeLoginModal();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (els.loginModal && !els.loginModal.hidden) closeLoginModal();
    if (els.leadDetailsModal && !els.leadDetailsModal.hidden) els.leadDetailsModal.hidden = true;
  }
});

els.loginForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const previousGuestSessionId = !state.staffToken ? state.sessionId : null;
  try {
    const res = await apiJson('/api/auth/login', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        email: els.loginEmail.value,
        password: els.loginPassword.value
      })
    });
    if (previousGuestSessionId) {
      await revokeGuestSessionById(previousGuestSessionId);
    }
    setStaffSession(res.token, res.user);
    els.loginPassword.value = '';
    els.loginNotice.textContent = `Signed in as ${res.user.email} (${res.user.role}).`;
    closeLoginModal();
    await Promise.all([startNewConversation(), refreshDashboard()]);
  } catch (err) {
    els.loginNotice.textContent = `Sign-in failed: ${err.message}`;
  }
});

if (els.adminGateLoginBtn) els.adminGateLoginBtn.addEventListener('click', openLoginModal);
if (els.exportLeadsBtn) els.exportLeadsBtn.addEventListener('click', () => exportProtectedCsv('customer_leads', 'daily-haulage-customer-leads.csv'));
if (els.exportPartnersBtn) els.exportPartnersBtn.addEventListener('click', () => exportProtectedCsv('fleet_partner', 'daily-haulage-fleet-partners.csv'));
for (const filterEl of [els.leadSearchInput, els.leadStatusFilter, els.leadVehicleFilter, els.partnerSearchInput, els.partnerStatusFilter]) {
  if (filterEl) {
    filterEl.addEventListener('input', refreshDashboard);
    filterEl.addEventListener('change', refreshDashboard);
  }
}
if (els.closeLeadDetailsBtn) {
  els.closeLeadDetailsBtn.addEventListener('click', () => { els.leadDetailsModal.hidden = true; });
}
if (els.leadNoteForm) {
  els.leadNoteForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.selectedLeadId) return;
    try {
      const res = await apiJson(`/api/leads/${encodeURIComponent(state.selectedLeadId)}/notes`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ note: els.leadNoteInput.value })
      });
      els.leadNoteInput.value = '';
      renderLeadNotes(res.lead['Internal Notes'] || []);
      await refreshDashboard();
    } catch (err) {
      showError(`Failed to add note: ${err.message}`);
    }
  });
}

els.integrationForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const data = await apiJson('/api/integrations', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        appsScriptUrl: els.appsScriptUrl.value,
        appsScriptSecret: els.appsScriptSecret.value,
        managementWebhookUrl: els.managementWebhookUrl.value
      })
    });
    els.integrationFeedback.textContent = data.googleSheetsConfigured
      ? 'Google Apps Script URL configured! New confirmed enquiries will sync live.'
      : 'Running in Local Test Database mode (sample data only).';
    await refreshDashboard();
  } catch (err) {
    showError(`Failed to save integration settings: ${err.message}`);
  }
});

// Phase 5: Advanced Voice Controller & Agent Voice Assistant
const voiceCtrl = new window.DailyHaulageVoice.VoiceAssistantController({
  onStateChange(vState) {
    if (els.voiceProviderBadge) {
      els.voiceProviderBadge.textContent = vState.providerLabel;
    }
    if (els.voicePauseBtn) {
      els.voicePauseBtn.disabled = vState.playbackState === 'idle';
      els.voicePauseLabel.textContent = vState.playbackState === 'paused' ? 'Resume' : 'Pause';
    }
    if (els.voiceStopBtn) {
      els.voiceStopBtn.disabled = vState.playbackState === 'idle';
    }
    if (els.speakLastBtn) {
      els.speakLastBtn.classList.toggle('is-active', vState.playbackState !== 'idle');
      els.speakLastLabel.textContent = vState.playbackState === 'idle' ? 'Play Reply' : 'Replay';
    }
    if (els.voiceMuteBtn) {
      els.voiceMuteBtn.setAttribute('aria-pressed', String(vState.muted));
      els.voiceMuteBtn.classList.toggle('is-active', vState.muted);
      els.voiceMuteLabel.textContent = vState.muted ? 'Muted' : 'Unmuted';
    }
    if (els.voiceSpeedLabel) {
      els.voiceSpeedLabel.textContent = `${vState.speed.toFixed(2).replace(/\.00$/, '.0')}x`;
    }
  }
});
window.dailyHaulageVoice = voiceCtrl;

function stopSpeaking() {
  voiceCtrl.stop();
  if (avatar.getState() === 'SPEAKING') {
    avatar.setState('IDLE');
  }
}

function populateVoiceSelector() {
  if (!els.voiceSelect) return;
  const previous = els.voiceSelect.value;
  els.voiceSelect.innerHTML = '';

  const defaultOpt = document.createElement('option');
  defaultOpt.value = '';
  defaultOpt.textContent = 'Default (Auto)';
  els.voiceSelect.appendChild(defaultOpt);

  for (const nv of voiceCtrl.neuralStatus.voices || []) {
    const opt = document.createElement('option');
    opt.value = nv.id;
    opt.textContent = nv.label;
    els.voiceSelect.appendChild(opt);
  }

  if ('speechSynthesis' in window) {
    const voices = window.speechSynthesis.getVoices() || [];
    const prioritized = [...voices].sort((a, b) => {
      const score = (v) => (/en-IN|ta-IN/i.test(v.lang) ? 0 : /en|ta/i.test(v.lang) ? 1 : 2);
      return score(a) - score(b);
    });
    for (const v of prioritized.slice(0, 25)) {
      const opt = document.createElement('option');
      opt.value = `browser:${v.name}`;
      opt.textContent = `${v.name} (${v.lang})`;
      els.voiceSelect.appendChild(opt);
    }
  }

  if (previous) els.voiceSelect.value = previous;
}

async function speakTextWithAvatar(text, language) {
  if (!text) return;
  await voiceCtrl.speak(text, language, {
    onStart(provider) {
      avatar.setState('SPEAKING', `Speaking via ${provider === 'browser-fallback' ? 'browser speech synthesis' : provider}.`);
    },
    onEnd() {
      if (avatar.getState() === 'SPEAKING') avatar.setState('IDLE');
    },
    onError(msg) {
      avatar.setState('ERROR', msg);
    }
  });
}

function setStaffSession(token, user) {
  state.staffToken = token || null;
  state.staffUser = user || null;
  try {
    if (token) {
      sessionStorage.setItem(STORAGE_KEYS.STAFF_TOKEN, token);
    } else {
      sessionStorage.removeItem(STORAGE_KEYS.STAFF_TOKEN);
    }
  } catch {
    // ignore
  }
  updateStaffAuthUI();
}

function updateStaffAuthUI() {
  const authed = Boolean(state.staffUser);
  if (els.agentAuthBadge) {
    els.agentAuthBadge.textContent = authed
      ? `${state.staffUser.role.toUpperCase()}: ${state.staffUser.email}`
      : 'Not Signed In';
    els.agentAuthBadge.className = authed ? 'badge badge-connected' : 'badge badge-local';
  }
  if (els.agentAuthBtn) els.agentAuthBtn.hidden = authed;
  if (els.agentSignOutBtn) els.agentSignOutBtn.hidden = !authed;
  if (els.openLoginBtn) {
    els.openLoginBtn.querySelector('span').textContent = authed ? `${state.staffUser.role}` : 'Staff Login';
  }
}

async function restoreStaffSession() {
  try {
    const saved = sessionStorage.getItem(STORAGE_KEYS.STAFF_TOKEN);
    if (!saved) {
      updateStaffAuthUI();
      return;
    }
    const res = await apiJson('/api/auth/session', {
      headers: { Authorization: `Bearer ${saved}` }
    });
    if (res.authenticated && res.user) {
      state.staffToken = saved;
      state.staffUser = res.user;
    } else {
      sessionStorage.removeItem(STORAGE_KEYS.STAFF_TOKEN);
    }
  } catch {
    // ignore
  }
  updateStaffAuthUI();
}

async function submitAgentQuery(queryText) {
  const trimmed = String(queryText || '').trim();
  if (!trimmed) return;
  try {
    const headers = { 'Content-Type': 'application/json' };
    if (state.staffToken) headers.Authorization = `Bearer ${state.staffToken}`;
    const res = await apiJson('/api/agent/query', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        query: trimmed,
        languagePreference: state.languagePreference
      })
    });
    state.lastAgentReply = res.reply;
    state.lastAgentLanguage = res.language || 'en';
    els.agentResponseBody.innerHTML = formatMessageHtml(res.reply);
    els.agentSpeakBtn.disabled = false;
    els.agentStopSpeakBtn.disabled = false;
    await speakTextWithAvatar(res.reply, state.lastAgentLanguage);
  } catch (err) {
    els.agentResponseBody.textContent = err.message;
    els.agentSpeakBtn.disabled = true;
  }
}

async function initAvatarInteractions() {
  buildCircularWaveform(24);

  // Fetch backend Neural TTS capability status (no secrets exposed)
  try {
    const ttsStatus = await apiJson('/api/voice/status');
    voiceCtrl.setNeuralStatus(ttsStatus);
  } catch {
    // defaults to browser-fallback
  }

  populateVoiceSelector();
  if ('speechSynthesis' in window) {
    window.speechSynthesis.addEventListener?.('voiceschanged', populateVoiceSelector);
  }

  // Subtle 3D tilt on desktop pointer hover
  if (els.avatarStage) {
    els.avatarStage.addEventListener('pointermove', (e) => {
      const rect = els.avatarStage.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
      const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
      els.avatarStage.style.setProperty('--tilt-y', `${(nx * 7).toFixed(2)}deg`);
      els.avatarStage.style.setProperty('--tilt-x', `${(-ny * 6).toFixed(2)}deg`);
    });
    els.avatarStage.addEventListener('pointerleave', () => {
      els.avatarStage.style.setProperty('--tilt-y', '0deg');
      els.avatarStage.style.setProperty('--tilt-x', '0deg');
    });
  }

  // Customer Playback Controls
  const hasAnyTts = voiceCtrl.neuralStatus.neuralTtsConfigured || 'speechSynthesis' in window;
  if (!hasAnyTts) {
    els.speakLastBtn.disabled = true;
    els.speakLastLabel.textContent = 'Audio Unavailable';
  } else {
    els.speakLastBtn.addEventListener('click', () => {
      speakTextWithAvatar(state.lastAssistantReply, state.activeLanguage);
    });
  }

  els.voicePauseBtn.addEventListener('click', () => {
    if (voiceCtrl.playbackState === 'speaking') {
      voiceCtrl.pause();
      if (avatar.getState() === 'SPEAKING') avatar.setState('IDLE', 'Audio paused.');
    } else if (voiceCtrl.playbackState === 'paused') {
      voiceCtrl.resume();
      avatar.setState('SPEAKING');
    }
  });

  els.voiceStopBtn.addEventListener('click', stopSpeaking);

  els.voiceMuteBtn.addEventListener('click', () => {
    const nextMuted = !voiceCtrl.muted;
    voiceCtrl.setMuted(nextMuted);
    if (nextMuted && avatar.getState() === 'SPEAKING') {
      avatar.setState('IDLE', 'Audio muted.');
    }
  });

  els.voiceSpeedRange.addEventListener('input', () => {
    voiceCtrl.setSpeed(els.voiceSpeedRange.value);
  });

  els.voiceSelect.addEventListener('change', () => {
    voiceCtrl.setVoiceId(els.voiceSelect.value);
  });

  els.voiceLocaleSelect.addEventListener('change', () => {
    voiceCtrl.setVoiceLocale(els.voiceLocaleSelect.value);
  });

  els.clearTranscriptBtn.addEventListener('click', () => {
    els.chatInput.value = '';
    els.voiceTranscriptNotice.hidden = true;
    els.chatInput.focus();
  });

  // Real SpeechRecognition binding for Customer & Agent (editable before sending; NEVER auto-submits)
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    els.voiceListenBtn.disabled = true;
    els.voiceListenLabel.textContent = 'Mic Unsupported';
    els.voiceListenBtn.title = window.DailyHaulageVoice.mapSpeechError('unsupported');
    if (els.agentMicBtn) {
      els.agentMicBtn.disabled = true;
      els.agentMicLabel.textContent = 'Mic Unsupported';
    }
  } else {
    const bindRecognition = ({ button, labelEl, idleLabel, targetInput, onCaptured }) => {
      let activeRec = null;
      let listening = false;
      button.addEventListener('click', () => {
        if (listening && activeRec) {
          activeRec.stop();
          return;
        }
        const rec = new SpeechRecognition();
        rec.lang = window.DailyHaulageVoice.resolveRecognitionLocale(
          els.voiceLocaleSelect ? els.voiceLocaleSelect.value : 'auto',
          state.activeLanguage
        );
        rec.interimResults = true;
        rec.continuous = false;
        activeRec = rec;

        rec.onstart = () => {
          listening = true;
          button.classList.add('is-active');
          labelEl.textContent = 'Stop Mic';
          avatar.setState('LISTENING', `Listening (${rec.lang}) — speak now.`);
        };
        rec.onresult = (event) => {
          let transcript = '';
          for (let i = 0; i < event.results.length; i++) {
            transcript += event.results[i][0].transcript;
          }
          targetInput.value = transcript.trim();
          if (onCaptured) onCaptured(transcript.trim());
        };
        rec.onerror = (event) => {
          listening = false;
          button.classList.remove('is-active');
          labelEl.textContent = idleLabel;
          avatar.setState('ERROR', window.DailyHaulageVoice.mapSpeechError(event.error));
        };
        rec.onend = () => {
          listening = false;
          button.classList.remove('is-active');
          labelEl.textContent = idleLabel;
          if (avatar.getState() === 'LISTENING') {
            avatar.setState('IDLE');
          }
          targetInput.focus();
        };

        try {
          rec.start();
        } catch (err) {
          avatar.setState('ERROR', `Unable to start microphone: ${err.message}`);
        }
      });
    };

    bindRecognition({
      button: els.voiceListenBtn,
      labelEl: els.voiceListenLabel,
      idleLabel: 'Mic Input',
      targetInput: els.chatInput,
      onCaptured(text) {
        if (text && els.voiceTranscriptNotice) {
          els.voiceTranscriptNotice.hidden = false;
        }
      }
    });

    if (els.agentMicBtn) {
      bindRecognition({
        button: els.agentMicBtn,
        labelEl: els.agentMicLabel,
        idleLabel: 'Voice',
        targetInput: els.agentQueryInput
      });
    }
  }

  // Agent Voice AI Tab Listeners
  if (els.agentAuthBtn) els.agentAuthBtn.addEventListener('click', openLoginModal);
  if (els.agentSignOutBtn) {
    els.agentSignOutBtn.addEventListener('click', async () => {
      if (state.staffToken) {
        await fetch('/api/auth/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${state.staffToken}` }
        }).catch(() => {});
      }
      setStaffSession(null, null);
      await Promise.all([startNewConversation(), refreshDashboard()]);
    });
  }
  if (els.agentQueryForm) {
    els.agentQueryForm.addEventListener('submit', (e) => {
      e.preventDefault();
      submitAgentQuery(els.agentQueryInput.value);
    });
  }
  for (const chip of document.querySelectorAll('.agent-chip')) {
    chip.addEventListener('click', () => {
      els.agentQueryInput.value = chip.dataset.query || '';
      submitAgentQuery(els.agentQueryInput.value);
    });
  }
  if (els.agentSpeakBtn) {
    els.agentSpeakBtn.addEventListener('click', () => {
      speakTextWithAvatar(state.lastAgentReply, state.lastAgentLanguage);
    });
  }
  if (els.agentStopSpeakBtn) {
    els.agentStopSpeakBtn.addEventListener('click', stopSpeaking);
  }
}

if (els.languageSelect) {
  els.languageSelect.addEventListener('change', async () => {
    const nextPref = els.languageSelect.value;
    updateLanguageUI(nextPref === 'ta' ? 'ta' : 'en', nextPref);
    if (nextPref === 'auto' && els.detectedLangBadge) {
      els.detectedLangBadge.textContent = 'Auto · EN / தமிழ்';
    }
    if (state.sessionId) {
      try {
        const res = await apiJson('/api/chat/language', {
          method: 'POST',
          headers: chatHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ sessionId: state.sessionId, languagePreference: nextPref })
        });
        updateLanguageUI(res.languagePreference === 'auto' ? null : res.language, res.languagePreference);
        if (res.languagePreference === 'auto' && els.detectedLangBadge) {
          els.detectedLangBadge.textContent = 'Auto · EN / தமிழ்';
        }
      } catch {
        // non-blocking
      }
    }
  });
}

// Hide transcript safety bar once the user sends their message
els.chatForm.addEventListener('submit', () => {
  if (els.voiceTranscriptNotice) els.voiceTranscriptNotice.hidden = true;
});

// Welcome showcase quick-start cards & voice CTA
for (const card of els.welcomeActionCards || []) {
  card.addEventListener('click', () => {
    const promptText = card.dataset.prompt;
    if (promptText) sendMessage(promptText);
  });
}

if (els.welcomeVoiceCta) {
  els.welcomeVoiceCta.addEventListener('click', () => {
    if (els.voiceListenBtn && !els.voiceListenBtn.disabled) {
      els.voiceListenBtn.click();
    } else if (els.chatInput) {
      els.chatInput.focus();
    }
  });
}

// Header quick language pills synced with languageSelect
for (const pill of els.langPills || []) {
  pill.addEventListener('click', () => {
    const nextPref = pill.dataset.langPref;
    if (!nextPref || !els.languageSelect) return;
    els.languageSelect.value = nextPref;
    els.languageSelect.dispatchEvent(new Event('change'));
  });
}

// Scroll-to-latest pill for long conversations
const chatScroller = els.chatViewport || els.chatMessages;
if (chatScroller) {
  chatScroller.addEventListener('scroll', updateScrollBottomButton, { passive: true });
}
if (els.scrollBottomBtn && chatScroller) {
  els.scrollBottomBtn.addEventListener('click', () => {
    chatScroller.scrollTo({ top: chatScroller.scrollHeight, behavior: 'smooth' });
  });
}

// Clear conversation action with confirmation when messages exist
if (els.clearChatBtn) {
  els.clearChatBtn.addEventListener('click', async () => {
    const hasUserTurns = els.chatMessages.querySelectorAll('.msg-user').length > 0;
    if (hasUserTurns && !window.confirm('Clear this conversation and start a fresh Daily Haulage chat?')) {
      return;
    }
    await startNewConversation();
  });
}

// Boot Application & Dismiss Loading Screen
(async () => {
  await initAvatarInteractions();
  try {
    await restoreStaffSession();
    await Promise.all([restoreOrStartConversation(), refreshDashboard()]);
  } finally {
    els.loadingScreen.classList.add('is-hidden');
  }
})();
