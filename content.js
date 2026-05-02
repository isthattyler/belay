let token = null;
let baseUrl = 'https://userapi.topstepx.com';
let userId = null;
let tradingAccountId = null;
let isLocked = false;
let lockType = 'tilt';
let scheduledTemplateName = null;
let streak = 0;
let lastTradeId = null;
let pollInterval = null;
let recheckInterval = null;
let mutationObserver = null;
let threshold = 5;
let lockDurationMin = 30;
let autoLockEnabled = true;
let credentialsResolve = null;
let lastUnlockTime = null;
let lastTradeDay = null;
let isContextValid = true;

function getTradingDayKey(isoString) {
  const d = new Date(isoString);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d);
  let year, month, day, hour;
  for (const { type, value } of parts) {
    if (type === 'year') year = value;
    if (type === 'month') month = value;
    if (type === 'day') day = value;
    if (type === 'hour') hour = parseInt(value);
  }
  if (hour >= 17) {
    const tomorrow = new Date(Date.UTC(parseInt(year), parseInt(month) - 1, parseInt(day) + 1));
    return tomorrow.toISOString().slice(0, 10);
  }
  return `${year}-${month}-${day}`;
}

const SELECTORS = {
  buyBtn: '[data-testid="dom-click-button-buy"]',
  sellBtn: '[data-testid="dom-click-button-sell"]',
  bidCell: '[data-testid^="dom-bid-display-cell"]',
  askCell: '[data-testid^="dom-ask-display-cell"]',
  flattenBtn: '[data-testid="flatten-button"], .flatten-button',
  orderTicket: '.order-ticket, [class*="orderTicket"]',
};

chrome.runtime.onMessage.addListener(handleMessage);

window.addEventListener('message', handlePageMessage);

(async () => {
  await init();
  window.postMessage({ source: 'belay-isolated', type: 'REQUEST_CREDENTIALS' }, '*');
  setupContextWatch();
})();

function setupContextWatch() {
  try {
    const port = chrome.runtime.connect();
    port.onDisconnect.addListener(() => {
      if (chrome.runtime.lastError) {
        cleanupOrphanedScript();
      }
    });
  } catch (e) {
    cleanupOrphanedScript();
  }
}

function cleanupOrphanedScript() {
  if (!isContextValid) return;
  isContextValid = false;

  if (pollInterval) clearInterval(pollInterval);
  if (recheckInterval) clearInterval(recheckInterval);
  if (mutationObserver) mutationObserver.disconnect();

  const overlay = document.getElementById('belay-overlay');
  if (overlay) overlay.remove();

  pollInterval = null;
  recheckInterval = null;
  mutationObserver = null;

  console.log('[BELAY] Context invalidated. Cleaned up orphaned script.');
}

function handlePageMessage(e) {
  if (e.data && e.data.source === 'belay-main' && e.data.type === 'CREDENTIALS') {
    handleCredentials(e.data);
  }
}

function handleCredentials(data) {
  if (!data.token || !data.accountId) return;
  if (data.token === token && data.accountId === tradingAccountId) return;

  token = data.token;
  tradingAccountId = data.accountId;
  baseUrl = 'https://userapi.topstepx.com';
  userId = data.userId;

  try {
    chrome.storage.local.set({ token, tradingAccountId, baseUrl, userId });
  } catch (e) {
    if (e.message?.includes('Extension context invalidated')) {
      cleanupOrphanedScript();
      return;
    }
  }

  if (pollInterval) {
    clearInterval(pollInterval);
    pollInterval = null;
  }
  if (!isLocked) {
    startTradePolling();
  }

  if (credentialsResolve) {
    credentialsResolve({ success: true });
    credentialsResolve = null;
  }
}

function handleMessage(msg, sender, sendResponse) {
  if (msg.type === 'LOCK_STATE_CHANGED') {
    isLocked = msg.isLocked;
    lockType = msg.lockType || 'tilt';
    scheduledTemplateName = msg.templateName || null;
    if (isLocked) {
      blockAll();
    } else {
      lastUnlockTime = Date.now();
      try {
        chrome.storage.local.set({ lastUnlockTime });
      } catch (e) {
        if (e.message?.includes('Extension context invalidated')) {
          cleanupOrphanedScript();
          return;
        }
      }
      unblockAll();
    }
    sendResponse({ success: true });
  } else if (msg.type === 'CONFIG_UPDATED') {
    threshold = msg.config.threshold ?? threshold;
    lockDurationMin = msg.config.lockDurationMin ?? lockDurationMin;
    autoLockEnabled = msg.config.autoLockEnabled ?? autoLockEnabled;
    sendResponse({ success: true });
  } else if (msg.type === 'FORCE_REFRESH') {
    window.postMessage({ source: 'belay-isolated', type: 'REFRESH' }, '*');

    new Promise((resolve) => {
      credentialsResolve = resolve;
      setTimeout(() => resolve({ success: false, error: 'timeout' }), 5000);
    }).then((result) => {
      sendResponse(result);
    });

    return true;
  }
  return true;
}

async function init() {
  try {
    const config = await chrome.storage.local.get([
      'threshold',
      'lockDurationMin',
      'autoLockEnabled',
      'isLocked',
      'lockedAt',
      'unlockAt',
      'tradingAccountId',
      'lastUnlockTime',
      'lastTradeDay',
      'lastTradeId',
    ]);

    threshold = config.threshold ?? 5;
    lockDurationMin = config.lockDurationMin ?? 30;
    autoLockEnabled = config.autoLockEnabled ?? true;
    isLocked = config.isLocked ?? false;
    lastUnlockTime = config.lastUnlockTime || null;
    lastTradeDay = config.lastTradeDay || null;
    lastTradeId = config.lastTradeId || null;

    if (config.tradingAccountId) {
      tradingAccountId = config.tradingAccountId;
    }

    try {
      chrome.runtime.sendMessage({ type: 'GET_STATE' }, (response) => {
        if (response && response.isLocked) {
          isLocked = true;
          blockAll();
        }
      });
    } catch (e) {
      if (e.message?.includes('Extension context invalidated')) {
        cleanupOrphanedScript();
        return;
      }
    }
  } catch (e) {
    console.error('[BELAY] init error:', e);
  }
}

function startTradePolling() {
  poll();
  pollInterval = setInterval(poll, 1000);
}

async function poll() {
  if (!token || !baseUrl || !tradingAccountId) return;

  try {
    console.log('[BELAY] Polling trades...');
    const response = await fetch(
      `${baseUrl}/Trade/v2/id/${tradingAccountId}?pageSize=200&sortBy=1&sortDirection=1`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }
    );

    if (response.status === 401) {
      window.postMessage({ source: 'belay-isolated', type: 'REFRESH' }, '*');
      return;
    }

    if (!response.ok) return;

    const body = await response.json();
    const trades = body.data || [];
    console.log('[BELAY] Trades returned:', trades.length, 'account:', tradingAccountId);

    analyzeTrades(trades);
  } catch (error) {
    console.error('[BELAY] Poll error:', error);
  }
}

function analyzeTrades(trades) {
  const sorted = [...trades].sort(
    (a, b) =>
      new Date(b.exitedAt || 0) -
      new Date(a.exitedAt || 0)
  );

  const closedTrades = sorted.filter(
    (t) => t.exitedAt != null && !t.voided
  );

  console.log('[BELAY] Closed trades:', closedTrades.length, 'lastTradeId:', lastTradeId);

  const newTrades = closedTrades.filter((t) => t.id > (lastTradeId || 0));
  if (newTrades.length > 0) {
    lastTradeId = newTrades[0].id;
    console.log('[BELAY] New trades detected:', newTrades.length, 'newest:', lastTradeId);

    const newestTrade = newTrades[0];
    const tradeDayStr = getTradingDayKey(newestTrade.exitedAt);

    if (lastTradeDay !== null && lastTradeDay !== tradeDayStr) {
      console.log('[BELAY] New trade day detected. Resetting streak from', streak, 'to 0. Day:', tradeDayStr);
      streak = 0;
    }
    lastTradeDay = tradeDayStr;

    let consecutiveLosses = 0;
    for (const trade of closedTrades) {
      const pnl = trade.pnL || 0;
      if (pnl < 0) {
        consecutiveLosses++;
      } else {
        break;
      }
    }

    streak = consecutiveLosses;
    try {
      chrome.storage.local.set({ streak, lastTradeDay, lastTradeId });
    } catch (e) {
      if (e.message?.includes('Extension context invalidated')) {
        cleanupOrphanedScript();
        return;
      }
    }
    console.log('[BELAY] Streak:', streak, 'threshold:', threshold, 'locked:', isLocked, 'lastUnlockTime:', lastUnlockTime, 'lastTradeDay:', lastTradeDay);

    const recentOnly = closedTrades.filter(
      (t) => new Date(t.exitedAt).getTime() > (lastUnlockTime || 0)
    );
    let recentConsecutiveLosses = 0;
    for (const trade of recentOnly) {
      const pnl = trade.pnL || 0;
      if (pnl < 0) {
        recentConsecutiveLosses++;
      } else {
        break;
      }
    }
    console.log('[BELAY] Recent streak (since last unlock):', recentConsecutiveLosses);

    const unlockGracePeriod = lastUnlockTime && (Date.now() - lastUnlockTime < 10000);
    if (unlockGracePeriod) {
      console.log('[BELAY] Skipping lock check (grace period)');
      return;
    }

    if (
      autoLockEnabled &&
      recentConsecutiveLosses >= threshold &&
      !isLocked
    ) {
      console.log('[BELAY] Triggering lockout!');
      triggerLockout(streak, closedTrades[0], 'tilt');
    }
  }
}

async function triggerLockout(lossStreak, triggerTrade, type) {
  isLocked = true;
  lockType = type || 'tilt';

  if (!isContextValid) return;

  const now = new Date();
  let effectiveDuration = lockDurationMin;
  try {
    const { lockDurationMin: storedDuration } = await chrome.storage.local.get('lockDurationMin');
    effectiveDuration = storedDuration ?? lockDurationMin;
  } catch (e) {
    if (e.message?.includes('Extension context invalidated')) {
      cleanupOrphanedScript();
      return;
    }
  }
  const unlockAt = new Date(now.getTime() + effectiveDuration * 60 * 1000);

  const lockoutPayload = [
    {
      tradingAccountId: tradingAccountId,
      userId: userId,
      createdAt: now.toISOString(),
      startsAt: now.toISOString(),
      expiresAt: unlockAt.toISOString(),
    },
  ];

  try {
    await fetch('https://userapi.topstepx.com/PersonalLockout/add', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(lockoutPayload),
    });
  } catch (error) {
    console.error('[BELAY] Failed to call native lockout API:', error);
  }

  try {
    await fetch(`${baseUrl}/Position/close/${tradingAccountId}`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
  } catch (error) {
    console.error('[BELAY] Failed to flatten positions:', error);
  }

  const lockState = {
    isLocked: true,
    lockedAt: now.getTime(),
    unlockAt: unlockAt.getTime(),
    streak: lossStreak,
    triggerTradePnL: triggerTrade?.pnL || 0,
  };

  try {
    await chrome.storage.local.set(lockState);

    chrome.runtime.sendMessage({
      type: 'LOCK_TRIGGERED',
      lockState,
      lossStreak,
    });
  } catch (e) {
    if (e.message?.includes('Extension context invalidated')) {
      cleanupOrphanedScript();
      return;
    }
  }

  blockAll();

  if (chrome.notifications) {
    try {
      chrome.runtime.sendMessage({
        type: 'SHOW_NOTIFICATION',
        title: 'Account Locked',
        message: `${lossStreak} consecutive losses. Locked for ${lockDurationMin} minutes.`,
      });
    } catch (e) {
      if (e.message?.includes('Extension context invalidated')) {
        cleanupOrphanedScript();
        return;
      }
    }
  }
}

function blockAll() {
  document.querySelectorAll(`${SELECTORS.buyBtn}, ${SELECTORS.sellBtn}`).forEach((el) => {
    el.style.pointerEvents = 'none';
    el.style.opacity = '0.4';
    el.style.cursor = 'not-allowed';
    el.setAttribute('disabled', 'true');
    el.setAttribute('aria-disabled', 'true');
  });

  document.querySelectorAll(`${SELECTORS.bidCell}, ${SELECTORS.askCell}`).forEach((el) => {
    el.style.pointerEvents = 'none';
    el.style.cursor = 'not-allowed';
  });

  document.querySelectorAll(SELECTORS.flattenBtn).forEach((el) => {
    el.style.pointerEvents = 'none';
    el.style.opacity = '0.4';
  });

  showOverlay();
  setupKeyboardBlocking();
}

function unblockAll() {
  document.querySelectorAll(`${SELECTORS.buyBtn}, ${SELECTORS.sellBtn}`).forEach((el) => {
    el.style.pointerEvents = '';
    el.style.opacity = '';
    el.style.cursor = '';
    el.removeAttribute('disabled');
    el.removeAttribute('aria-disabled');
  });

  document.querySelectorAll(`${SELECTORS.bidCell}, ${SELECTORS.askCell}`).forEach((el) => {
    el.style.pointerEvents = '';
    el.style.cursor = '';
  });

  document.querySelectorAll(SELECTORS.flattenBtn).forEach((el) => {
    el.style.pointerEvents = '';
    el.style.opacity = '';
  });

  removeOverlay();
  removeKeyboardBlocking();
}

function startRecheckInterval() {
  if (recheckInterval) return;

  recheckInterval = setInterval(() => {
    if (isLocked) {
      blockAll();
    }
  }, 200);
}

function setupMutationObserver() {
  if (mutationObserver) return;

  mutationObserver = new MutationObserver((mutations) => {
    if (isLocked) {
      let needsReblock = false;

      for (const mutation of mutations) {
        if (mutation.addedNodes.length > 0) {
          needsReblock = true;
          break;
        }
      }

      if (needsReblock) {
        blockAll();
      }
    }
  });

  mutationObserver.observe(document.body, {
    childList: true,
    subtree: true,
  });
}

function setupKeyboardBlocking() {
  if (!isLocked) return;

  window.addEventListener('keydown', handleKeydown, true);
}

function removeKeyboardBlocking() {
  window.removeEventListener('keydown', handleKeydown, true);
}

function handleKeydown(e) {
  const blockedKeys = ['b', 's', 'B', 'S', 'Enter', ' '];
  if (blockedKeys.includes(e.key)) {
    e.preventDefault();
    e.stopPropagation();
  }
}

function showOverlay() {
  if (document.getElementById('belay-overlay')) return;

  const isScheduled = lockType === 'scheduled';
  const overlay = document.createElement('div');
  overlay.id = 'belay-overlay';
  overlay.innerHTML = isScheduled ? `
    <div class="belay-overlay-content">
      <div class="belay-overlay-header">
        <div class="belay-lock-icon">🔒</div>
        <h2 class="belay-overlay-title">SCHEDULED LOCKOUT — ${scheduledTemplateName || ''}</h2>
      </div>

      <div class="belay-overlay-stats">
        <div class="belay-stat-row">
          <span class="belay-stat-label">Status:</span>
          <span class="belay-stat-value">Locked until end of window</span>
        </div>
        <div class="belay-stat-row">
          <span class="belay-stat-label">Unlock In:</span>
          <span class="belay-stat-value belay-countdown" id="belay-countdown">--:--</span>
        </div>
      </div>

      <div class="belay-progress-container">
        <div class="belay-progress-bar">
          <div class="belay-progress-fill" id="belay-progress"></div>
        </div>
      </div>

      <p class="belay-overlay-footer">
        Scheduled lockout is active. Trading is temporarily disabled.
      </p>

      <button class="belay-dismiss-btn" id="belay-dismiss">
        Dismiss (Trading Still Blocked)
      </button>
    </div>
  ` : `
    <div class="belay-overlay-content">
      <div class="belay-overlay-header">
        <div class="belay-lock-icon">🚫</div>
        <h2 class="belay-overlay-title">ACCOUNT LOCKED</h2>
      </div>

      <div class="belay-overlay-stats">
        <div class="belay-stat-row">
          <span class="belay-stat-label">Loss Streak:</span>
          <span class="belay-stat-value belay-danger">${streak} / ${threshold}</span>
        </div>
        <div class="belay-stat-row">
          <span class="belay-stat-label">Today's PnL:</span>
          <span class="belay-stat-value" id="belay-pnl">--</span>
        </div>
        <div class="belay-stat-row">
          <span class="belay-stat-label">Unlock In:</span>
          <span class="belay-stat-value belay-countdown" id="belay-countdown">--:--</span>
        </div>
      </div>

      <div class="belay-progress-container">
        <div class="belay-progress-bar">
          <div class="belay-progress-fill" id="belay-progress"></div>
        </div>
      </div>

      <div class="belay-streak-dots" id="belay-streak-dots">
      </div>

      <p class="belay-overlay-footer">
        Trading disabled to prevent tilt. Stay disciplined.
      </p>

      <button class="belay-dismiss-btn" id="belay-dismiss">
        Dismiss (Trading Still Blocked)
      </button>
    </div>
  `;

  document.body.appendChild(overlay);

  document.getElementById('belay-dismiss').addEventListener('click', () => {
    const content = document.querySelector('.belay-overlay-content');
    if (content) {
      content.style.display = 'none';
    }
  });

  startRecheckInterval();
  setupMutationObserver();
  updateOverlay();
  setInterval(updateOverlay, 1000);
}

function removeOverlay() {
  const overlay = document.getElementById('belay-overlay');
  if (overlay) {
    overlay.remove();
  }
  if (recheckInterval) {
    clearInterval(recheckInterval);
    recheckInterval = null;
  }
  if (mutationObserver) {
    mutationObserver.disconnect();
    mutationObserver = null;
  }
  removeKeyboardBlocking();
}

async function updateOverlay() {
  let lockState;
  try {
    lockState = await chrome.storage.local.get(['lockedAt', 'unlockAt', 'streak']);
  } catch (e) {
    if (e.message?.includes('Extension context invalidated')) {
      cleanupOrphanedScript();
      return;
    }
    return;
  }

  if (!lockState.unlockAt) return;

  const now = Date.now();
  const remaining = lockState.unlockAt - now;

  if (remaining <= 0) {
    document.getElementById('belay-countdown').textContent = '00:00';
    document.getElementById('belay-progress').style.width = '100%';
    return;
  }

  const minutes = Math.floor(remaining / 60000);
  const seconds = Math.floor((remaining % 60000) / 1000);
  document.getElementById('belay-countdown').textContent = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;

  const total = lockState.unlockAt - lockState.lockedAt;
  const elapsed = now - lockState.lockedAt;
  const progress = (elapsed / total) * 100;
  document.getElementById('belay-progress').style.width = `${Math.min(progress, 100)}%`;

  updateStreakDots(lockState.streak);

  const pnlEl = document.querySelector('[data-testid="realized-pnl-display-value-amount"]');
  const pnlSpan = pnlEl?.querySelectorAll('span')[1];
  const pnlText = pnlSpan?.textContent?.trim();
  const pnlNum = parseFloat(pnlText?.replace(/[^0-9.-]/g, '') || '0');
  const pnlDisplay = pnlText || '--';

  const pnlElement = document.getElementById('belay-pnl');
  if (pnlElement) {
    pnlElement.textContent = pnlDisplay;
    pnlElement.classList.remove('belay-danger', 'belay-profit');
    if (pnlText) {
      pnlElement.classList.add(pnlNum < 0 ? 'belay-danger' : 'belay-profit');
    }
  }
}

function updateStreakDots(streakCount) {
  const container = document.getElementById('belay-streak-dots');
  if (!container) return;

  const dots = [];
  const maxDots = 10;

  for (let i = 0; i < maxDots; i++) {
    const isLoss = i < streakCount;
    dots.push(
      `<div class="belay-dot ${isLoss ? 'belay-loss' : 'belay-neutral'}">${isLoss ? 'L' : '?'}</div>`
    );
  }

  container.innerHTML = dots.join('');
}
