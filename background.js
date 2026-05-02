let currentTabId = null;

const INJECTED_TABS = new Set();

// ── Default Templates ─────────────────────────────────────────────────────────
const DEFAULT_TEMPLATES = [
  {
    id: 'news-default',
    name: 'News',
    startTime: '08:30',
    endTime: '08:35',
    daysOfWeek: [true, true, true, true, true, false, false],
    enabled: false,
    isDefault: true,
  },
];

// ── Content Script Injection ─────────────────────────────────────────────────
async function injectBELAY(tabId) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['main-world.js'],
      world: 'MAIN',
    });
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content.js'],
      world: 'ISOLATED',
    });
    await chrome.scripting.insertCSS({
      target: { tabId },
      files: ['content.css'],
    });
    INJECTED_TABS.add(tabId);
    console.log('[BELAY] Injected into tab:', tabId);
  } catch (e) {
    console.log('[BELAY] Injection failed for tab:', tabId, e.message);
  }
}

async function injectAllOpenTabs() {
  const tabs = await chrome.tabs.query({ url: 'https://topstepx.com/*' });
  for (const tab of tabs) {
    if (!INJECTED_TABS.has(tab.id)) {
      await injectBELAY(tab.id);
    }
  }
}

// ── Lock Icon ────────────────────────────────────────────────────────────────
const MONITORING_ICON = {
  16: 'icons/icon16.png',
  48: 'icons/icon48.png',
  128: 'icons/icon128.png',
};

const LOCKED_ICON = {
  16: 'icons/icon16-locked.png',
  48: 'icons/icon48-locked.png',
  128: 'icons/icon128-locked.png',
};

const SCHEDULED_ICON = {
  16: 'icons/icon16-scheduled.png',
  48: 'icons/icon48-scheduled.png',
  128: 'icons/icon128-scheduled.png',
};

function setLockIcon(type) {
  switch (type) {
    case 'tilt':
      chrome.action.setIcon({ path: LOCKED_ICON });
      break;
    case 'scheduled':
      chrome.action.setIcon({ path: SCHEDULED_ICON });
      break;
    default:
      chrome.action.setIcon({ path: MONITORING_ICON });
  }
}

// ── EST Time Helpers ─────────────────────────────────────────────────────────
function getESTNow() {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    weekday: 'short',
  }).formatToParts(now);

  let hour, minute, weekday;
  for (const { type, value } of parts) {
    if (type === 'hour') hour = value;
    if (type === 'minute') minute = value;
    if (type === 'weekday') weekday = value;
  }

  const dayMap = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };
  return {
    timeStr: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
    dayIndex: dayMap[weekday] ?? -1,
    hour: parseInt(hour, 10),
    minute: parseInt(minute, 10),
  };
}

function getESTDateComponents() {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', hourCycle: 'h23',
  }).formatToParts(now);
  let year, month, day, hour;
  for (const { type, value } of parts) {
    if (type === 'year') year = value;
    if (type === 'month') month = value;
    if (type === 'day') day = value;
    if (type === 'hour') hour = parseInt(value);
  }
  return { year, month, day, hour };
}

function getCurrentTradingDayKey() {
  const { year, month, day, hour } = getESTDateComponents();
  if (hour >= 17) {
    const tomorrow = new Date(Date.UTC(parseInt(year), parseInt(month) - 1, parseInt(day) + 1));
    return tomorrow.toISOString().slice(0, 10);
  }
  return `${year}-${month}-${day}`;
}

function isTimeInWindow(current, startTime, endTime) {
  const [sH, sM] = startTime.split(':').map(Number);
  const [eH, eM] = endTime.split(':').map(Number);
  const cur = current.hour * 60 + current.minute;
  const startMin = sH * 60 + sM;
  const endMin = eH * 60 + eM;

  if (startMin <= endMin) {
    return cur >= startMin && cur < endMin;
  }
  return cur >= startMin || cur < endMin;
}

// ── Daily Streak Reset ────────────────────────────────────────────────────────
function getNextDailyResetTime() {
  const now = new Date();
  const { year, month, day, hour } = getESTDateComponents();
  const y = parseInt(year), m = parseInt(month), d = parseInt(day);

  let estOffset = hour - now.getUTCHours();
  if (estOffset > 12) estOffset -= 24;
  if (estOffset < -12) estOffset += 24;

  let target = Date.UTC(y, m - 1, d, 17 - estOffset, 0, 0, 0);

  if (target <= now.getTime()) {
    const tomorrowEST = new Date(Date.UTC(y, m - 1, d + 1, 12, 0, 0, 0));
    const tomParts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(tomorrowEST);
    const ty = parseInt(tomParts.find(p => p.type === 'year').value);
    const tm = parseInt(tomParts.find(p => p.type === 'month').value);
    const td = parseInt(tomParts.find(p => p.type === 'day').value);

    const tomHour = parseInt(tomParts.find(p => p.type === 'hour')?.value ?? '12');
    let tomOffset = tomHour - tomorrowEST.getUTCHours();
    if (tomOffset > 12) tomOffset -= 24;
    if (tomOffset < -12) tomOffset += 24;

    target = Date.UTC(ty, tm - 1, td, 17 - tomOffset, 0, 0, 0);
  }

  return target;
}

function scheduleDailyResetAlarm() {
  const nextTime = getNextDailyResetTime();
  chrome.alarms.create('daily-streak-reset', { when: nextTime });
}

async function handleDailyStreakReset() {
  try {
    const todayKey = getCurrentTradingDayKey();
    const { streak, lastTradeDay } = await chrome.storage.local.get(['streak', 'lastTradeDay']);

    if (lastTradeDay !== null && lastTradeDay !== todayKey) {
      console.log('[BELAY] Daily reset. Streak:', streak, '→ 0');
      await chrome.storage.local.set({ streak: 0, lastTradeDay: null, lastStreakResetDate: todayKey });
    } else {
      await chrome.storage.local.set({ lastStreakResetDate: todayKey });
    }

    scheduleDailyResetAlarm();
  } catch (error) {
    console.error('[BELAY] Daily streak reset error:', error);
    scheduleDailyResetAlarm();
  }
}

async function initializeDailyReset() {
  try {
    const todayKey = getCurrentTradingDayKey();
    const { lastTradeDay, streak } = await chrome.storage.local.get(['lastTradeDay', 'streak']);

    if (lastTradeDay !== null && lastTradeDay !== todayKey) {
      console.log('[BELAY] Startup reset. Stale lastTradeDay:', lastTradeDay, 'today:', todayKey, 'streak:', streak, '→ 0');
      await chrome.storage.local.set({ streak: 0, lastTradeDay: null, lastStreakResetDate: todayKey });
    } else {
      await chrome.storage.local.set({ lastStreakResetDate: todayKey });
    }

    scheduleDailyResetAlarm();
  } catch (error) {
    console.error('[BELAY] Daily reset init error:', error);
    scheduleDailyResetAlarm();
  }
}

// ── Scheduled Lockout Check ──────────────────────────────────────────────────
async function initializeTemplates() {
  const { scheduledLockoutTemplates } = await chrome.storage.local.get('scheduledLockoutTemplates');
  if (!scheduledLockoutTemplates || scheduledLockoutTemplates.length === 0) {
    await chrome.storage.local.set({ scheduledLockoutTemplates: DEFAULT_TEMPLATES });
  }
}

async function checkScheduledLockouts() {
  try {
    const now = getESTNow();
    const state = await chrome.storage.local.get([
      'isLocked',
      'lockType',
      'scheduledTemplateId',
      'scheduledLockoutTemplates',
      'skipScheduledReLock',
      'skipScheduledTemplateId',
    ]);

    const templates = state.scheduledLockoutTemplates || [];
    let matched = null;

    for (const t of templates) {
      if (!t.enabled) continue;
      if (!t.daysOfWeek[now.dayIndex]) continue;
      if (isTimeInWindow(now, t.startTime, t.endTime)) {
        matched = t;
        break;
      }
    }

    if (matched) {
      if (!state.isLocked && matched.enabled) {
        if (state.skipScheduledReLock && state.skipScheduledTemplateId === matched.id) {
          return;
        }
        await triggerScheduledLockout(matched);
      } else if (state.lockType !== 'scheduled' && matched.enabled) {
        if (state.skipScheduledReLock && state.skipScheduledTemplateId === matched.id) {
          return;
        }
        await triggerScheduledLockout(matched);
      }
    } else {
      if (state.isLocked && state.lockType === 'scheduled') {
        await handleScheduledAutoUnlock(state.scheduledTemplateId);
      }
      if (state.skipScheduledReLock) {
        await chrome.storage.local.set({ skipScheduledReLock: false, skipScheduledTemplateId: null });
      }
    }
  } catch (error) {
    console.error('[BELAY] Scheduled lockout check error:', error);
  }
}

async function triggerScheduledLockout(template) {
  const state = await chrome.storage.local.get([
    'token', 'baseUrl', 'tradingAccountId', 'userId',
  ]);

  const now = new Date();
  const estNow = getESTNow();
  const [eH, eM] = template.endTime.split(':').map(Number);
  const unlockDate = new Date(now);
  unlockDate.setHours(eH, eM, 0, 0);

  if (unlockDate <= now) {
    unlockDate.setDate(unlockDate.getDate() + 1);
  }

  const lockedAt = now.getTime();
  const unlockAt = unlockDate.getTime();

  const lockoutPayload = [{
    tradingAccountId: state.tradingAccountId,
    userId: state.userId,
    createdAt: now.toISOString(),
    startsAt: now.toISOString(),
    expiresAt: unlockDate.toISOString(),
  }];

  try {
    await fetch('https://userapi.topstepx.com/PersonalLockout/add', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${state.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(lockoutPayload),
    });
  } catch (error) {
    console.error('[BELAY] Failed to call native lockout API for scheduled:', error);
  }

  try {
    await fetch(`${state.baseUrl}/Position/close/${state.tradingAccountId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${state.token}` },
    });
  } catch (error) {
    console.error('[BELAY] Failed to flatten positions for scheduled:', error);
  }

  await chrome.storage.local.set({
    isLocked: true,
    lockType: 'scheduled',
    scheduledTemplateId: template.id,
    lockedAt,
    unlockAt,
    manualUnlockCooldown: null,
  });

  chrome.alarms.create('scheduled-unlock', { when: unlockAt });

  setLockIcon('scheduled');

  showNotification(
    '📅 Scheduled Lockout Active',
    `${template.name} lockout active until ${template.endTime} EST.`
  );

  syncLockStateToAllTabs(true, 'scheduled', template.name);
}

async function handleScheduledAutoUnlock(templateId) {
  await chrome.storage.local.set({
    isLocked: false,
    lockType: null,
    scheduledTemplateId: null,
    lockedAt: null,
    unlockAt: null,
    manualUnlockCooldown: null,
    lastUnlockTime: Date.now(),
    skipScheduledReLock: false,
    skipScheduledTemplateId: null,
  });

  chrome.alarms.clear('scheduled-unlock');

  setLockIcon('monitoring');

  showNotification('✅ Scheduled Lockout Ended', 'Your scheduled lock period has ended.');

  syncLockStateToAllTabs(false);

  const tiltState = await chrome.storage.local.get(['streak', 'threshold', 'autoLockEnabled']);
  if (tiltState.autoLockEnabled && tiltState.streak >= tiltState.threshold) {
    console.log('[BELAY] Tilt threshold still met after scheduled unlock — re-locking as tilt');
    chrome.runtime.sendMessage({ type: 'CHECK_TILT_AFTER_SCHEDULED' });
  }
}

// ── Initialization ───────────────────────────────────────────────────────────
chrome.runtime.onInstalled.addListener(async () => {
  await chrome.storage.local.set({
    threshold: 5,
    lockDurationMin: 30,
    autoLockEnabled: true,
    isLocked: false,
    lockType: null,
    lockedAt: null,
    unlockAt: null,
    streak: 0,
    manualUnlockCooldown: null,
    lastStreakResetDate: null,
  });

  await initializeTemplates();

  chrome.alarms.clearAll();

  chrome.alarms.create('check-scheduled-lockouts', { periodInMinutes: 1 });

  await initializeDailyReset();

  const iconState = await chrome.storage.local.get(['isLocked', 'lockType']);
  setLockIcon(iconState.lockType || (iconState.isLocked ? 'tilt' : 'monitoring'));

  await injectAllOpenTabs();
});

chrome.runtime.onStartup.addListener(async () => {
  await initializeTemplates();
  chrome.alarms.create('check-scheduled-lockouts', { periodInMinutes: 1 });
  await initializeDailyReset();
  injectAllOpenTabs();
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete' && tab.url && tab.url.startsWith('https://topstepx.com')) {
    if (!INJECTED_TABS.has(tabId)) {
      await injectBELAY(tabId);
    }
  }
});

// ── Message Handler ──────────────────────────────────────────────────────────
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  switch (message.type) {
    case 'GET_STATE':
      handleGetState(sendResponse);
      return true;

    case 'LOCK_TRIGGERED':
      handleLockTriggered(message.lockState, message.lossStreak);
      sendResponse({ success: true });
      break;

    case 'MANUAL_UNLOCK':
      handleManualUnlock(sendResponse);
      return true;

    case 'SHOW_NOTIFICATION':
      showNotification(message.title, message.message);
      sendResponse({ success: true });
      break;

    case 'TAB_ACTIVATED':
      currentTabId = sender.tab?.id;
      syncLockStateToTab(sender.tab?.id);
      sendResponse({ success: true });
      break;

    case 'GET_CREDENTIALS':
      handleGetCredentials(sendResponse);
      return true;

    case 'FORCE_REFRESH':
      handleForceRefresh(sendResponse);
      return true;

    case 'GET_TEMPLATES':
      handleGetTemplates(sendResponse);
      return true;

    case 'SAVE_TEMPLATES':
      handleSaveTemplates(message.templates, sendResponse);
      return true;

    case 'TOGGLE_TEMPLATE':
      handleToggleTemplate(message.templateId, message.enabled, sendResponse);
      return true;

    case 'DELETE_TEMPLATE':
      handleDeleteTemplate(message.templateId, sendResponse);
      return true;

    case 'CHECK_TILT_AFTER_SCHEDULED':
      handleCheckTiltAfterScheduled();
      sendResponse({ success: true });
      break;

    default:
      sendResponse({ error: 'Unknown message type' });
  }
});

async function handleGetState(sendResponse) {
  try {
    const state = await chrome.storage.local.get([
      'isLocked',
      'lockType',
      'lockedAt',
      'unlockAt',
      'streak',
      'threshold',
      'lockDurationMin',
      'autoLockEnabled',
      'manualUnlockCooldown',
      'tradingAccountId',
      'scheduledTemplateId',
    ]);
    sendResponse(state);
  } catch (error) {
    console.error('[BELAY] Error getting state:', error);
    sendResponse({ error: error.message });
  }
}

async function handleGetCredentials(sendResponse) {
  try {
    const { token, baseUrl, tradingAccountId, userId } = await chrome.storage.local.get([
      'token', 'baseUrl', 'tradingAccountId', 'userId'
    ]);

    sendResponse({
      token,
      baseUrl,
      tradingAccountId,
      userId,
      connected: !!(token && baseUrl && tradingAccountId),
    });
  } catch (error) {
    console.error('[BELAY] Error getting credentials:', error);
    sendResponse({ error: error.message, connected: false });
  }
}

async function handleForceRefresh(sendResponse) {
  try {
    const tabs = await chrome.tabs.query({ url: 'https://topstepx.com/*' });
    const tab = tabs[0];

    if (!tab) {
      sendResponse({ success: false, error: 'No trading tab open' });
      return;
    }

    try {
      const result = await chrome.tabs.sendMessage(tab.id, { type: 'FORCE_REFRESH' });
      sendResponse(result || { success: false, error: 'No response from content script' });
    } catch (e) {
      await injectBELAY(tab.id);
      setTimeout(async () => {
        try {
          const result = await chrome.tabs.sendMessage(tab.id, { type: 'FORCE_REFRESH' });
          sendResponse(result || { success: false, error: 'No response after injection' });
        } catch (retryError) {
          sendResponse({ success: false, error: 'Content script injection failed. Try refreshing the trading page.' });
        }
      }, 500);
      return true;
    }
  } catch (error) {
    sendResponse({ success: false, error: error.message });
  }
}

async function handleLockTriggered(lockState, lossStreak) {
  try {
    await chrome.storage.local.set({
      isLocked: true,
      lockType: 'tilt',
      lockedAt: lockState.lockedAt,
      unlockAt: lockState.unlockAt,
      streak: lossStreak,
      manualUnlockCooldown: Date.now(),
    });

    chrome.alarms.create('tilt-unlock', {
      when: lockState.unlockAt,
    });

    showNotification(
      '🚫 Account Locked',
      `${lossStreak} consecutive losses detected. Your account is locked for ${Math.round((lockState.unlockAt - lockState.lockedAt) / 60000)} minutes.`
    );

    setLockIcon('tilt');

    syncLockStateToAllTabs(true, 'tilt');
  } catch (error) {
    console.error('[BELAY] Error handling lock triggered:', error);
  }
}

async function handleManualUnlock(sendResponse) {
  try {
    const state = await chrome.storage.local.get([
      'isLocked',
      'lockType',
      'lockedAt',
      'manualUnlockCooldown',
      'lockDurationMin',
      'scheduledTemplateId',
    ]);

    if (!state.isLocked) {
      sendResponse({ success: false, error: 'Not locked' });
      return;
    }

    if (state.lockType !== 'scheduled') {
      const now = Date.now();
      const cooldownMs = 3 * 60 * 1000;

      if (state.manualUnlockCooldown) {
        const elapsed = now - state.manualUnlockCooldown;
        if (elapsed < cooldownMs) {
          const remaining = Math.ceil((cooldownMs - elapsed) / 1000);
          sendResponse({
            success: false,
            error: `Cooldown active. Wait ${remaining} seconds.`,
            cooldownRemaining: remaining,
          });
          return;
        }
      }
    }

    const updates = {
      isLocked: false,
      lockType: null,
      lockedAt: null,
      unlockAt: null,
      scheduledTemplateId: null,
      manualUnlockCooldown: null,
      lastUnlockTime: Date.now(),
    };

    if (state.lockType === 'scheduled' && state.scheduledTemplateId) {
      updates.skipScheduledReLock = true;
      updates.skipScheduledTemplateId = state.scheduledTemplateId;
    }

    await chrome.storage.local.set(updates);

    setLockIcon('monitoring');

    chrome.alarms.clear('tilt-unlock');
    chrome.alarms.clear('scheduled-unlock');

    showNotification('✅ Account Unlocked', 'Your lock period has ended. You can now resume trading.');

    syncLockStateToAllTabs(false);

    sendResponse({ success: true });
  } catch (error) {
    console.error('[BELAY] Error handling manual unlock:', error);
    sendResponse({ error: error.message });
  }
}

// ── Scheduled Lockout Template Handlers ───────────────────────────────────────
async function handleGetTemplates(sendResponse) {
  try {
    let { scheduledLockoutTemplates } = await chrome.storage.local.get('scheduledLockoutTemplates');
    if (!scheduledLockoutTemplates) {
      await initializeTemplates();
      const result = await chrome.storage.local.get('scheduledLockoutTemplates');
      scheduledLockoutTemplates = result.scheduledLockoutTemplates;
    }
    sendResponse({ templates: scheduledLockoutTemplates || [] });
  } catch (error) {
    sendResponse({ error: error.message });
  }
}

async function handleSaveTemplates(templates, sendResponse) {
  try {
    await chrome.storage.local.set({ scheduledLockoutTemplates: templates });
    if (!templates.some((t) => t.enabled)) {
      await chrome.storage.local.set({ skipScheduledReLock: false, skipScheduledTemplateId: null });
    }
    checkScheduledLockouts();
    sendResponse({ success: true });
  } catch (error) {
    sendResponse({ error: error.message });
  }
}

async function handleToggleTemplate(templateId, enabled, sendResponse) {
  try {
    const { scheduledLockoutTemplates } = await chrome.storage.local.get('scheduledLockoutTemplates');
    const updated = (scheduledLockoutTemplates || []).map((t) =>
      t.id === templateId ? { ...t, enabled } : t
    );
    await chrome.storage.local.set({ scheduledLockoutTemplates: updated });
    if (!updated.some((t) => t.enabled)) {
      await chrome.storage.local.set({ skipScheduledReLock: false, skipScheduledTemplateId: null });
    }
    checkScheduledLockouts();
    sendResponse({ success: true });
  } catch (error) {
    sendResponse({ error: error.message });
  }
}

async function handleDeleteTemplate(templateId, sendResponse) {
  try {
    const { scheduledLockoutTemplates } = await chrome.storage.local.get('scheduledLockoutTemplates');
    const updated = (scheduledLockoutTemplates || []).filter((t) => t.id !== templateId);
    await chrome.storage.local.set({ scheduledLockoutTemplates: updated });
    sendResponse({ success: true });
  } catch (error) {
    sendResponse({ error: error.message });
  }
}

async function handleCheckTiltAfterScheduled() {
  const config = await chrome.storage.local.get(['streak', 'threshold', 'autoLockEnabled', 'token', 'baseUrl', 'tradingAccountId', 'userId']);
  if (config.autoLockEnabled && config.streak >= config.threshold) {
    chrome.runtime.sendMessage({ type: 'TRIGGER_TILT_FROM_BG' });
  }
}

// ── Alarm Handler ────────────────────────────────────────────────────────────
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'tilt-unlock') {
    handleAutoUnlock();
  } else if (alarm.name === 'scheduled-unlock') {
    handleAutoUnlock();
  } else if (alarm.name === 'check-scheduled-lockouts') {
    checkScheduledLockouts();
  } else if (alarm.name === 'daily-streak-reset') {
    handleDailyStreakReset();
  }
});

async function handleAutoUnlock() {
  try {
    const state = await chrome.storage.local.get(['isLocked', 'lockType']);

    if (!state.isLocked) return;

    await chrome.storage.local.set({
      isLocked: false,
      lockType: null,
      lockedAt: null,
      unlockAt: null,
      scheduledTemplateId: null,
      manualUnlockCooldown: null,
      lastUnlockTime: Date.now(),
      skipScheduledReLock: false,
      skipScheduledTemplateId: null,
    });

    chrome.alarms.clear('tilt-unlock');
    chrome.alarms.clear('scheduled-unlock');

    setLockIcon('monitoring');

    showNotification('✅ Account Unlocked', 'Your lock period has ended. You can now resume trading.');

    syncLockStateToAllTabs(false);

    if (state.lockType === 'scheduled') {
      const tiltState = await chrome.storage.local.get(['streak', 'threshold', 'autoLockEnabled']);
      if (tiltState.autoLockEnabled && tiltState.streak >= tiltState.threshold) {
        console.log('[BELAY] Tilt threshold still met after scheduled unlock — re-locking as tilt');
        chrome.runtime.sendMessage({ type: 'CHECK_TILT_AFTER_SCHEDULED' });
      }
    }
  } catch (error) {
    console.error('[BELAY] Error handling auto unlock:', error);
  }
}

// ── Notifications ────────────────────────────────────────────────────────────
function showNotification(title, message) {
  if (!chrome.notifications) return;

  chrome.notifications.create({
    type: 'basic',
    iconUrl: 'icons/icon128.png',
    title: title,
    message: message,
    priority: 2,
    requireInteraction: false,
  });
}

// ── Tab Communication ────────────────────────────────────────────────────────
async function syncLockStateToAllTabs(isLocked, lockType, templateName) {
  const tabs = await chrome.tabs.query({ url: 'https://topstepx.com/*' });

  for (const tab of tabs) {
    try {
      await chrome.tabs.sendMessage(tab.id, {
        type: 'LOCK_STATE_CHANGED',
        isLocked,
        lockType: lockType || null,
        templateName: templateName || null,
      });
    } catch (error) {
      await injectBELAY(tab.id);
      setTimeout(async () => {
        try {
          await chrome.tabs.sendMessage(tab.id, {
            type: 'LOCK_STATE_CHANGED',
            isLocked,
            lockType: lockType || null,
            templateName: templateName || null,
          });
        } catch (retryError) {
          console.log('[BELAY] Could not sync to tab even after injection:', tab.id);
        }
      }, 500);
    }
  }
}

async function syncLockStateToTab(tabId) {
  if (!tabId) return;

  try {
    const state = await chrome.storage.local.get(['isLocked', 'lockType']);
    await chrome.tabs.sendMessage(tabId, {
      type: 'LOCK_STATE_CHANGED',
      isLocked: state.isLocked,
      lockType: state.lockType || null,
    });
  } catch (error) {
    console.log('[BELAY] Could not sync to tab:', tabId);
  }
}
