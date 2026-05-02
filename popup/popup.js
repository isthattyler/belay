/**
 * BELAY - Popup Script
 * Handles UI updates, user interactions, and settings management
 */

// ── DOM Elements ─────────────────────────────────────────────────────────────
const statusIndicator = document.getElementById('status-indicator');
const statusText = document.getElementById('status-text');
const refreshBtn = document.getElementById('refresh-btn');
const refreshDebug = document.getElementById('refresh-debug');
const statusBadge = document.getElementById('status-badge');
const badgeText = document.getElementById('badge-text');
const streakCurrent = document.getElementById('streak-current');
const streakThreshold = document.getElementById('streak-threshold');
const streakBarFill = document.getElementById('streak-bar-fill');
const countdownSection = document.getElementById('countdown-section');
const countdownValue = document.getElementById('countdown-value');
const countdownBarFill = document.getElementById('countdown-bar-fill');
const unlockSection = document.getElementById('unlock-section');
const unlockBtn = document.getElementById('unlock-btn');
const unlockNote = document.getElementById('unlock-note');
const thresholdInput = document.getElementById('threshold-input');
const durationButtons = document.querySelectorAll('.duration-btn');
const customDurationBtn = document.getElementById('duration-custom-btn');
const customDurationRow = document.getElementById('custom-duration-row');
const customDurationInput = document.getElementById('custom-duration-input');
const autoLockToggle = document.getElementById('auto-lock-toggle');
const lastSync = document.getElementById('last-sync');
const accountId = document.getElementById('account-id');
const modalOverlay = document.getElementById('modal-overlay');
const modalCancel = document.getElementById('modal-cancel');
const modalConfirm = document.getElementById('modal-confirm');

// ── Template DOM Elements ─────────────────────────────────────────────────────
const templatesList = document.getElementById('templates-list');
const addTemplateBtn = document.getElementById('add-template-btn');
const templateForm = document.getElementById('template-form');
const templateNameInput = document.getElementById('template-name');
const templateStartInput = document.getElementById('template-start');
const templateEndInput = document.getElementById('template-end');
const templateDaysContainer = document.getElementById('template-days');
const templateFormCancel = document.getElementById('template-form-cancel');
const templateFormSave = document.getElementById('template-form-save');

// ── State ────────────────────────────────────────────────────────────────────
let currentState = {
  isLocked: false,
  lockType: null,
  streak: 0,
  threshold: 5,
  lockDurationMin: 30,
  autoLockEnabled: true,
  lockedAt: null,
  unlockAt: null,
  manualUnlockCooldown: null,
  scheduledTemplateId: null,
};

let templates = [];

let countdownInterval = null;

// ── Initialization ───────────────────────────────────────────────────────────
async function init() {
  // Load saved settings
  await loadSettings();

  // Get current state from background
  await loadState();

  // Update UI
  updateUI();

  // Start countdown if locked
  if (currentState.isLocked) {
    startCountdown();
  }

  // Update every second
  setInterval(async () => {
    await refreshPopupState();
    if (currentState.isLocked) {
      updateCountdown();
    }
    updateUnlockButton();
    updateLastSync();
  }, 1000);

  // Check token availability
  checkTokenStatus();
}

async function loadSettings() {
  const settings = await chrome.storage.local.get([
    'threshold',
    'lockDurationMin',
    'autoLockEnabled',
  ]);

  thresholdInput.value = settings.threshold ?? 5;
  autoLockToggle.checked = settings.autoLockEnabled ?? true;

  currentState.threshold = settings.threshold ?? 5;
  currentState.lockDurationMin = settings.lockDurationMin ?? 30;
  currentState.autoLockEnabled = settings.autoLockEnabled ?? true;

  await loadTemplates();

  const savedDuration = settings.lockDurationMin ?? 30;
  const matchingBtn = Array.from(durationButtons).find(
    (btn) => btn.dataset.min && parseInt(btn.dataset.min) === savedDuration
  );

  if (matchingBtn) {
    durationButtons.forEach((b) => b.classList.remove('active'));
    matchingBtn.classList.add('active');
    customDurationRow.classList.add('hidden');
  } else {
    durationButtons.forEach((b) => b.classList.remove('active'));
    customDurationBtn.classList.add('active');
    customDurationRow.classList.remove('hidden');
    customDurationInput.value = savedDuration;
  }
}

async function loadState() {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: 'GET_STATE' }, (response) => {
      if (response) {
        currentState = { ...currentState, ...response };
        streakCurrent.textContent = currentState.streak;
        streakThreshold.textContent = currentState.threshold;
      }
      resolve();
    });
  });
}

async function checkTokenStatus() {
  chrome.runtime.sendMessage({ type: 'GET_CREDENTIALS' }, (response) => {
    if (response && response.connected) {
      statusIndicator.classList.add('connected');
      statusIndicator.classList.remove('disconnected');
      statusText.textContent = 'Connected';
      accountId.textContent = `#${response.tradingAccountId}`;
    } else {
      statusIndicator.classList.add('disconnected');
      statusIndicator.classList.remove('connected');
      statusText.textContent = 'Waiting for login...';
      accountId.textContent = 'Not connected';
    }
  });
}

// ── Template Management ──────────────────────────────────────────────────────
async function loadTemplates() {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: 'GET_TEMPLATES' }, (response) => {
      if (response && response.templates) {
        templates = response.templates;
        renderTemplates();
      }
      resolve();
    });
  });
}

function renderTemplates() {
  templatesList.innerHTML = '';
  if (templates.length === 0) {
    templatesList.innerHTML = '<div class="templates-empty">No templates yet</div>';
    return;
  }

  for (const t of templates) {
    const item = document.createElement('div');
    item.className = 'template-item';
    item.innerHTML = `
      <div class="template-item-header">
        <div class="template-item-info">
          <div class="template-item-name">${escHtml(t.name)}</div>
          <div class="template-item-time">${t.startTime} → ${t.endTime} EST</div>
          <div class="template-item-days">${renderDays(t.daysOfWeek)}</div>
        </div>
        <div class="template-item-controls">
          <label class="toggle-switch template-toggle">
            <input type="checkbox" ${t.enabled ? 'checked' : ''} data-id="${escHtml(t.id)}" />
            <span class="toggle-slider"></span>
          </label>
          <button class="template-edit-btn" data-id="${escHtml(t.id)}">✎</button>
          ${t.isDefault ? '' : `<button class="template-delete-btn" data-id="${escHtml(t.id)}">&times;</button>`}
        </div>
      </div>
    `;
    templatesList.appendChild(item);

    const editBtn = item.querySelector('.template-edit-btn');
    if (editBtn) {
      editBtn.addEventListener('click', () => startEditTemplate(t.id));
    }

    const toggle = item.querySelector('.template-toggle input');
    toggle.addEventListener('change', () => {
      chrome.runtime.sendMessage({
        type: 'TOGGLE_TEMPLATE',
        templateId: t.id,
        enabled: toggle.checked,
      }, () => {
        t.enabled = toggle.checked;
      });
    });

    const deleteBtn = item.querySelector('.template-delete-btn');
    if (deleteBtn) {
      deleteBtn.addEventListener('click', () => {
        chrome.runtime.sendMessage({
          type: 'DELETE_TEMPLATE',
          templateId: t.id,
        }, () => {
          templates = templates.filter((x) => x.id !== t.id);
          renderTemplates();
          chrome.runtime.sendMessage({ type: 'SAVE_TEMPLATES', templates });
        });
      });
    }
  }
}

function renderDays(days) {
  const labels = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  return days.map((d, i) => `<span class="template-day ${d ? 'active' : ''}">${labels[i]}</span>`).join('');
}

function escHtml(s) {
  const div = document.createElement('div');
  div.textContent = s;
  return div.innerHTML;
}

let editingTemplateId = null;

const templateFormHeader = document.getElementById('template-form-header');

function startEditTemplate(templateId) {
  const t = templates.find((x) => x.id === templateId);
  if (!t) return;

  editingTemplateId = templateId;

  templateNameInput.value = t.name;
  templateNameInput.disabled = t.isDefault;
  templateNameInput.style.opacity = t.isDefault ? '0.5' : '';

  templateStartInput.value = t.startTime;
  templateEndInput.value = t.endTime;

  const dayCbs = templateDaysContainer.querySelectorAll('input[type="checkbox"]');
  dayCbs.forEach((cb, i) => { cb.checked = t.daysOfWeek[i]; });

  templateFormHeader.textContent = `Editing: ${t.name}`;
  templateFormSave.textContent = 'Save Changes';

  templateForm.classList.remove('hidden');
  addTemplateBtn.classList.add('hidden');
}

function resetTemplateForm() {
  editingTemplateId = null;

  templateNameInput.value = '';
  templateNameInput.disabled = false;
  templateNameInput.style.opacity = '';

  templateStartInput.value = '08:30';
  templateEndInput.value = '08:35';

  const dayCbs = templateDaysContainer.querySelectorAll('input[type="checkbox"]');
  dayCbs.forEach((cb, i) => { cb.checked = i < 5; });

  templateFormHeader.textContent = 'Add New Template';
  templateFormSave.textContent = 'Save';

  templateForm.classList.add('hidden');
  addTemplateBtn.classList.remove('hidden');
}

function isOvernightWindow(start, end) {
  const [sH, sM] = start.split(':').map(Number);
  const [eH, eM] = end.split(':').map(Number);
  return (sH * 60 + sM) >= (eH * 60 + eM);
}

// ── UI Updates ───────────────────────────────────────────────────────────────
function updateUI() {
  // Update badge
  if (currentState.isLocked) {
    statusBadge.classList.add('locked');
    if (currentState.lockType === 'scheduled') {
      const tpl = templates.find((t) => t.id === currentState.scheduledTemplateId);
      badgeText.textContent = `LOCKED: ${tpl ? tpl.name : 'Scheduled'}`;
    } else {
      badgeText.textContent = 'LOCKED';
    }
    countdownSection.classList.remove('hidden');
    unlockSection.classList.remove('hidden');
  } else {
    statusBadge.classList.remove('locked');
    badgeText.textContent = 'MONITORING';
    countdownSection.classList.add('hidden');
    unlockSection.classList.add('hidden');
  }

  // Update streak bar
  const streakPercent = Math.min((currentState.streak / currentState.threshold) * 100, 100);
  streakBarFill.style.width = `${streakPercent}%`;

  if (currentState.streak >= currentState.threshold - 1) {
    streakBarFill.classList.add('danger');
  } else {
    streakBarFill.classList.remove('danger');
  }

  // Update unlock button state
  updateUnlockButton();

  // Update last sync time
  updateLastSync();
}

function updateUnlockButton() {
  const isScheduled = currentState.lockType === 'scheduled';

  if (isScheduled) {
    unlockBtn.disabled = false;
    unlockNote.textContent = 'No cooldown for scheduled lockouts';
    return;
  }

  if (!currentState.manualUnlockCooldown) {
    unlockBtn.disabled = false;
    unlockNote.textContent = '3-minute cooldown will apply';
  } else {
    const elapsed = Date.now() - currentState.manualUnlockCooldown;
    const cooldownMs = 3 * 60 * 1000;
    const remaining = Math.max(0, cooldownMs - elapsed);

    if (remaining > 0) {
      unlockBtn.disabled = true;
      const minutes = Math.floor(remaining / 60000);
      const seconds = Math.floor((remaining % 60000) / 1000);
      unlockNote.textContent = `Cooldown: ${minutes}m ${seconds}s remaining`;
    } else {
      unlockBtn.disabled = false;
      unlockNote.textContent = 'Ready to unlock';
    }
  }
}

function updateLastSync() {
  const now = new Date();
  lastSync.textContent = now.toLocaleTimeString();
}

// ── Countdown ────────────────────────────────────────────────────────────────
function startCountdown() {
  if (countdownInterval) {
    clearInterval(countdownInterval);
  }

  updateCountdown();
  countdownInterval = setInterval(updateCountdown, 1000);
}

async function updateCountdown() {
  if (!currentState.unlockAt) return;

  const now = Date.now();
  const remaining = currentState.unlockAt - now;

  if (remaining <= 0) {
    countdownValue.textContent = '00:00';
    countdownBarFill.style.width = '100%';
    return;
  }

  const minutes = Math.floor(remaining / 60000);
  const seconds = Math.floor((remaining % 60000) / 1000);
  countdownValue.textContent = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;

  // Update progress bar
  if (currentState.lockedAt) {
    const total = currentState.unlockAt - currentState.lockedAt;
    const elapsed = now - currentState.lockedAt;
    const progress = (elapsed / total) * 100;
    countdownBarFill.style.width = `${Math.min(progress, 100)}%`;
  }
}

// ── Event Listeners ──────────────────────────────────────────────────────────
thresholdInput.addEventListener('change', async () => {
  const value = parseInt(thresholdInput.value, 10);
  if (value >= 1 && value <= 20) {
    await chrome.storage.local.set({ threshold: value });
    currentState.threshold = value;
    streakThreshold.textContent = value;
    updateUI();

    // Notify content scripts
    chrome.runtime.sendMessage({
      type: 'CONFIG_UPDATED',
      config: currentState,
    });
  }
});

durationButtons.forEach((btn) => {
  btn.addEventListener('click', async () => {
    if (btn.id === 'duration-custom-btn') {
      durationButtons.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      customDurationRow.classList.remove('hidden');
      const value = parseInt(customDurationInput.value, 10);
      if (value >= 1 && value <= 240) {
        await chrome.storage.local.set({ lockDurationMin: value });
        currentState.lockDurationMin = value;
      }
    } else {
      const value = parseInt(btn.dataset.min, 10);
      durationButtons.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      customDurationRow.classList.add('hidden');
      await chrome.storage.local.set({ lockDurationMin: value });
      currentState.lockDurationMin = value;
    }

    chrome.runtime.sendMessage({
      type: 'CONFIG_UPDATED',
      config: currentState,
    });
  });
});

customDurationInput.addEventListener('change', async () => {
  const value = parseInt(customDurationInput.value, 10);
  if (value >= 1 && value <= 240) {
    await chrome.storage.local.set({ lockDurationMin: value });
    currentState.lockDurationMin = value;
    durationButtons.forEach((b) => {
      if (b.id !== 'duration-custom-btn') b.classList.remove('active');
    });
    customDurationBtn.classList.add('active');

    chrome.runtime.sendMessage({
      type: 'CONFIG_UPDATED',
      config: currentState,
    });
  }
});

autoLockToggle.addEventListener('change', async () => {
  await chrome.storage.local.set({ autoLockEnabled: autoLockToggle.checked });
  currentState.autoLockEnabled = autoLockToggle.checked;

  // Notify content scripts
  chrome.runtime.sendMessage({
    type: 'CONFIG_UPDATED',
    config: currentState,
  });
});

unlockBtn.addEventListener('click', () => {
  // Show confirmation modal
  modalOverlay.classList.remove('hidden');
});

modalCancel.addEventListener('click', () => {
  modalOverlay.classList.add('hidden');
});

modalConfirm.addEventListener('click', async () => {
  modalOverlay.classList.add('hidden');
  unlockBtn.disabled = true;
  unlockNote.textContent = 'Unlocking...';

  chrome.runtime.sendMessage({ type: 'MANUAL_UNLOCK' }, (response) => {
    if (response && response.success) {
      currentState.isLocked = false;
      currentState.lockType = null;
      currentState.streak = 0;
      currentState.manualUnlockCooldown = null;
      updateUI();
    } else if (response && response.error) {
      if (response.cooldownRemaining) {
        unlockNote.textContent = `Cooldown: ${response.cooldownRemaining}s remaining`;
      } else {
        unlockNote.textContent = `Error: ${response.error}`;
      }
      unlockBtn.disabled = false;
    }
  });
});

// Close modal on outside click
modalOverlay.addEventListener('click', (e) => {
  if (e.target === modalOverlay) {
    modalOverlay.classList.add('hidden');
  }
});

// Refresh Connection
refreshBtn.addEventListener('click', async () => {
  refreshBtn.disabled = true;
  refreshBtn.textContent = '...';
  refreshDebug.classList.remove('hidden');
  refreshDebug.textContent = 'Refreshing...';

  chrome.runtime.sendMessage({ type: 'FORCE_REFRESH' }, (response) => {
    refreshBtn.disabled = false;
    refreshBtn.textContent = '\u21bb';

    if (response && response.success) {
      refreshDebug.textContent = 'Connected \u2713';
      refreshDebug.className = 'refresh-debug success';
      loadState().then(() => { updateUI(); checkTokenStatus(); });
    } else {
      refreshDebug.textContent = response?.error || 'Failed';
      refreshDebug.className = 'refresh-debug error';
      checkTokenStatus();
    }
  });
});

// ── Template Form Handlers ────────────────────────────────────────────────────
addTemplateBtn.addEventListener('click', () => {
  resetTemplateForm();
  templateForm.classList.remove('hidden');
  addTemplateBtn.classList.add('hidden');
});

templateFormCancel.addEventListener('click', () => {
  resetTemplateForm();
});

templateFormSave.addEventListener('click', async () => {
  if (editingTemplateId) {
    const orig = templates.find((t) => t.id === editingTemplateId);
    if (!orig) return;

    const startTime = templateStartInput.value;
    const endTime = templateEndInput.value;
    if (startTime === endTime) {
      templateStartInput.style.borderColor = '#ef4444';
      templateEndInput.style.borderColor = '#ef4444';
      setTimeout(() => {
        templateStartInput.style.borderColor = '';
        templateEndInput.style.borderColor = '';
      }, 1500);
      return;
    }

    const dayCbs = templateDaysContainer.querySelectorAll('input[type="checkbox"]');
    const daysOfWeek = Array.from(dayCbs).map((cb) => cb.checked);
    if (daysOfWeek.every((d) => !d)) return;

    const idx = templates.findIndex((t) => t.id === editingTemplateId);
    templates[idx] = {
      ...templates[idx],
      startTime,
      endTime,
      daysOfWeek,
    };

    renderTemplates();
    resetTemplateForm();
    chrome.runtime.sendMessage({ type: 'SAVE_TEMPLATES', templates });
    return;
  }

  const name = templateNameInput.value.trim();
  if (!name) {
    templateNameInput.focus();
    templateNameInput.style.borderColor = '#ef4444';
    setTimeout(() => { templateNameInput.style.borderColor = ''; }, 1500);
    return;
  }

  const startTime = templateStartInput.value;
  const endTime = templateEndInput.value;
  if (startTime === endTime) {
    templateStartInput.style.borderColor = '#ef4444';
    templateEndInput.style.borderColor = '#ef4444';
    setTimeout(() => {
      templateStartInput.style.borderColor = '';
      templateEndInput.style.borderColor = '';
    }, 1500);
    return;
  }

  const dayCbs = templateDaysContainer.querySelectorAll('input[type="checkbox"]');
  const daysOfWeek = Array.from(dayCbs).map((cb) => cb.checked);
  if (daysOfWeek.every((d) => !d)) return;

  const newTemplate = {
    id: 'custom-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
    name,
    startTime,
    endTime,
    daysOfWeek,
    enabled: true,
    isDefault: false,
  };

  templates.push(newTemplate);
  renderTemplates();
  resetTemplateForm();
  chrome.runtime.sendMessage({ type: 'SAVE_TEMPLATES', templates });
});

// ── Real-time Refresh ────────────────────────────────────────────────────────
async function refreshPopupState() {
  const stored = await chrome.storage.local.get([
    'streak', 'isLocked', 'unlockAt', 'lockedAt', 'manualUnlockCooldown',
    'lockType', 'scheduledTemplateId',
  ]);
  if (stored.manualUnlockCooldown !== undefined) {
    currentState.manualUnlockCooldown = stored.manualUnlockCooldown;
  }

  if (stored.streak !== undefined && stored.streak !== currentState.streak) {
    currentState.streak = stored.streak;
    streakCurrent.textContent = stored.streak;
    const streakPercent = Math.min((stored.streak / currentState.threshold) * 100, 100);
    streakBarFill.style.width = `${streakPercent}%`;
    streakBarFill.classList.toggle('danger', stored.streak >= currentState.threshold - 1);
  }

  if (stored.isLocked !== currentState.isLocked ||
      stored.lockType !== currentState.lockType) {
    currentState.isLocked = stored.isLocked;
    currentState.unlockAt = stored.unlockAt;
    currentState.lockedAt = stored.lockedAt;
    currentState.lockType = stored.lockType || null;
    currentState.scheduledTemplateId = stored.scheduledTemplateId || null;
    updateUI();
  } else if (stored.unlockAt !== currentState.unlockAt) {
    currentState.unlockAt = stored.unlockAt;
    currentState.lockedAt = stored.lockedAt;
  }
}

// ── Start ────────────────────────────────────────────────────────────────────
init();
