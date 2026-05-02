(function () {
  var TOKEN_KEY = 'token';
  var ACCOUNT_KEY = 'activeAccount:sim';
  var lastToken = null;
  var lastAccountId = null;

  function getCredentials() {
    try {
      var token = window.localStorage.getItem(TOKEN_KEY);
      var accountId = window.localStorage.getItem(ACCOUNT_KEY);
      if (!token || !accountId) return null;
      var userId = null;
      try {
        var payload = JSON.parse(atob(token.split('.')[1]));
        userId = payload.sub || payload.nameid || payload.userId || null;
      } catch (e) {}
      return { token: token, accountId: accountId, userId: userId };
    } catch (e) {
      console.error('[BELAY] localStorage read failed:', e);
      return null;
    }
  }

  function sendCredentials(creds) {
    lastToken = creds.token;
    lastAccountId = creds.accountId;
    window.postMessage({
      source: 'belay-main',
      type: 'CREDENTIALS',
      token: creds.token,
      accountId: creds.accountId,
      userId: creds.userId,
    }, '*');
  }

  function checkForChanges() {
    var creds = getCredentials();
    if (creds && (creds.token !== lastToken || creds.accountId !== lastAccountId)) {
      sendCredentials(creds);
    }
  }

  // Initial read
  var initialCreds = getCredentials();
  if (initialCreds) {
    sendCredentials(initialCreds);
  } else {
    var attempts = 0;
    var rapidInterval = setInterval(function () {
      attempts++;
      var c = getCredentials();
      if (c || attempts >= 30) {
        clearInterval(rapidInterval);
        if (c) sendCredentials(c);
      }
    }, 1000);
  }

  // Poll every 2s for account switches or token changes
  setInterval(checkForChanges, 2000);

  window.addEventListener('message', function (e) {
    if (e.data && e.data.source === 'belay-isolated') {
      if (e.data.type === 'REFRESH' || e.data.type === 'REQUEST_CREDENTIALS') {
        var c = getCredentials();
        if (c) sendCredentials(c);
      }
    }
  });
})();
