# Desktop App Architecture

## Decision

MaxSocial uses an Electron desktop shell with a separately operable local
Runtime daemon. This follows the useful architectural split demonstrated by
Multica without copying its source code.

The server remains the control plane. Desktop and CLI are execution clients.

The [project file system specification](project-file-system.md) defines the target desktop
content root, device configuration, migration, and cloud sync. The local desktop launcher
uses `~/Documents/MaxSocial` when there is no configured path or existing legacy root.

```text
Electron Desktop
├── deployed MaxSocial Web UI
├── isolated preload IPC bridge
├── Electron main process
│   └── Runtime lifecycle, PATH repair, logs, native menu
└── bundled MaxSocial Runtime CLI / daemon
    └── Codex, Claude Code, OpenCode and media providers

MaxSocial API / Worker
└── identity, workspace, tasks, state, permissions and audit
```

## Security Boundary

- Renderer has no Node.js access.
- Context isolation and sandboxing stay enabled.
- Navigation and IPC are limited to the configured MaxSocial Web origin.
- Runtime commands use argument arrays rather than shell command strings.
- Session and runtime tokens are never written to desktop logs or returned in
  status responses.
- Local provider credentials remain in user-owned environment/configuration.
- Publishing and other high-risk operations still use server review gates.

## Runtime Ownership

The desktop app can register, start, stop, restart, inspect, and read logs from
the bundled Runtime. The same Runtime remains available as a standalone CLI for
headless and Web-only users.

The daemon uses pull-first communication:

```text
register -> heartbeat -> claim -> events/artifacts -> complete
```

Closing the desktop window does not silently cancel active runtime work. The
daemon has its own PID/config/log files under `~/.maxsocial` and can continue in
the background.

## Delivery Stages

### macOS MVP

- Electron shell loading the existing Web UI.
- Bundled Runtime CLI.
- One-click Runtime registration and start from Web settings.
- Runtime lifecycle menu, status, and log access.
- Apple Silicon unsigned DMG/ZIP development artifacts.

### Production Distribution

- Dedicated application icon and release branding.
- Developer ID signing and Apple notarization.
- Release update feed with staged rollout and rollback.
- Crash reporting and desktop/runtime version compatibility policy.
- Separate Intel build while supported by product demand.

### Later Platforms

- Windows NSIS packaging.
- Linux AppImage/deb packaging.
- Native notification and deep-link handling where product workflows require it.

## Google Drive storage authorization

Register a Google OAuth web application with Drive API enabled. Set
`MAXSOCIAL_DRIVE_CLIENT_ID`, `MAXSOCIAL_DRIVE_CLIENT_SECRET`, and
`MAXSOCIAL_DRIVE_REDIRECT_URI` in the API service environment. The registered
redirect URI must exactly match the API callback
`/storage-settings/drive/callback`; a local desktop deployment on the standard
ports uses `http://127.0.0.1:55576/storage-settings/drive/callback`. Use an HTTPS
API origin for hosted deployments. For a local desktop profile, the private
environment JSON referenced by `local-services.json` supplies these values.
Restart the API after configuration.

Workspace owners/admins can then authorize in their browser and select a
previously authorized folder ID or create a MaxSocial folder from Settings. The
app requests `drive.file`, stores a workspace-scoped encrypted refresh token,
and verifies the target folder's ability to accept children. Authorization
state expires after five minutes and is held in the API process that issued
it; route both authorization and callback to the same instance. Cloud storage
connection tests do not enable background backup or upload.

### Publishing browser handoff

The Mac client opens Google Chrome in a separate user-data directory for each workspace,
channel and platform. The IPC surface accepts account identifiers and the login or publishing
action. The main process selects a fixed platform URL. It accepts calls from the primary
MaxSocial frame and keeps browser cookies and the operator's login confirmation on the device.
