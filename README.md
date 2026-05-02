# BELAY

A Chrome extension that automatically locks your TopstepX trading account after consecutive losses to prevent tilt trading.

## Features

- **Native TopstepX Lockout** — Calls TopstepX's own `PersonalLockout/add` API for enforced platform-level blocking
- **Auto-Flatten** — Closes all open positions when lock triggers
- **Loss Streak Tracking** — Monitors consecutive losing trades via the ProjectX API
- **DOM Blocking** — Disables buy/sell buttons and DOM/ladder cells
- **Keyboard Hotkey Blocking** — Prevents trading via keyboard shortcuts
- **Lock Overlay** — Shows stats, streak, PnL, and countdown timer
- **Manual Unlock** — With 3-minute cooldown to prevent impulse decisions
- **Cross-Tab Sync** — Lock state syncs across all open TopstepX tabs
- **Notifications** — Desktop notifications on lock/unlock events

## Installation

### Development (Unpacked)

1. Clone or download this repository
2. Open Chrome and go to `chrome://extensions`
3. Enable "Developer mode" (toggle in top right)
4. Click "Load unpacked"
5. Select the `tilt-prevention-chrome-ext` directory

### Production (Chrome Web Store)

Coming soon.

## Usage

1. **Login to TopstepX** — Navigate to `https://topstepx.com/trade` and log in normally
2. **Extension Activates** — The extension automatically captures your session token
3. **Monitor** — The popup shows current streak and monitoring status
4. **Lock Triggered** — After N consecutive losses (default: 5), account locks
5. **Wait** — Lock persists for the configured duration (default: 30 min)
6. **Unlock** — Either wait for auto-unlock or use "Unlock Now" (3-min cooldown)

## Configuration

Access settings via the extension popup:

| Setting | Default | Description |
|---------|---------|-------------|
| Loss Threshold | 5 | Consecutive losses before lock triggers |
| Lock Duration | 30 min | How long the lock lasts |
| Auto-Lock | ON | Enable/disable automatic locking |

## Architecture

```
┌─────────────────────────────────────────────────────┐
│ Chrome Extension                                    │
│                                                     │
│ main-world.js (MAIN world) ──▶ Intercepts fetch    │
│                                 Captures token +    │
│                                 API base URL        │
│                                                     │
│ content.js (ISOLATED world) ──▶ Polls Trade API    │
│                                 Calculates streak   │
│                                 Calls Lockout API   │
│                                 Blocks DOM          │
│                                 Shows overlay       │
│                                                     │
│ background.js (Service Worker) ──▶ Lock state      │
│                                    Alarms           │
│                                    Notifications    │
│                                                     │
│ popup/ ──▶ Status display, settings, manual unlock │
└─────────────────────────────────────────────────────┘
```

## API Endpoints Used

| Endpoint | Purpose |
|----------|---------|
| `POST /api/Trade/search` | Poll for trade history |
| `DELETE /api/Position/closeAll` | Flatten positions on lock |
| `POST /PersonalLockout/add` | Native TopstepX lockout |
| `POST /PersonalLockout/delete` | Remove lockout |

## Privacy

- **No API keys stored** — Uses the session token already active in your browser
- **Session-only storage** — Token lives in `chrome.storage.session` (cleared on browser close)
- **Open source** — Code can be audited for security

## Browser Requirements

- Chrome 88+ (Manifest V3)
- Access to `topstepx.com` and `userapi.topstepx.com`

## License

Private - For personal use only.

## Disclaimer

This extension is a tool to aid trading discipline. It cannot guarantee preventing all trading during the lock period. Use responsibly. The developer is not responsible for financial losses incurred while using this extension.