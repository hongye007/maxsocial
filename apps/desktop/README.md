# MaxSocial Desktop

The macOS desktop client is an Electron shell for the deployed MaxSocial Web
application. It also bundles the standalone MaxSocial Runtime CLI and owns its
local lifecycle through a narrow preload/IPC bridge.

## Architecture

```text
MaxSocial Web UI
-> preload bridge
-> Electron main process
-> bundled Runtime CLI / daemon
-> MaxSocial API task control plane
```

The desktop app does not embed the API, database, worker, or Next.js server.
In development it loads `http://localhost:3000`. An official release build
must set `MAXSOCIAL_DESKTOP_WEB_URL` to the deployed HTTPS Web URL; that value
is embedded as the release default while a runtime environment value can still
override it for self-hosted deployments.

## Development

Start the existing Web and API services first. The desktop command checks the
configured Web URL and does not start another server or claim another port.

```bash
pnpm dev
pnpm dev:desktop
```

Open Settings -> Advanced team settings -> Runtime settings -> Add computer,
then use **Connect this Mac**. The Web session token is passed directly through
IPC to the local Runtime registration command and is never rendered or logged
by the desktop process.

## Build

```bash
pnpm build:desktop
pnpm package:mac
```

`package:mac` creates unsigned Apple Silicon DMG and ZIP artifacts under
`apps/desktop/release`. Use `package:mac:all` inside the desktop workspace for
separate Apple Silicon and Intel artifacts.

Public distribution still requires an Apple Developer ID certificate,
notarization credentials, a real application icon, and release update hosting.

## This Mac: local candidate 0.1.1

Installed app: `/Users/admin/Applications/MaxSocial.app`. Launch it normally.
The private `~/Library/Application Support/MaxSocial/local-services.json`
profile points to this checkout, the isolated candidate PostgreSQL container,
Node executable and private environment file. The packaged launcher checks
ports, starts Docker/container when needed, then starts API `127.0.0.1:55576`
and Web `127.0.0.1:55577`. It does not start publishing workers. Existing healthy
services are reused; only services started by the launcher are stopped on exit.
The built-in Runtime uses a separate `userData/runtime` home; its recipe root
and real-render permission are explicitly granted by the local profile.

This local setup requires Docker, this checkout/build, Node, the candidate data
and configured absolute paths to remain available. The DMG alone does not
install the backend/database on another Mac. It is unsigned and unnotarized;
public distribution is a separate release step. No external delivery is enabled.
Private local login recovery: `~/Library/Application Support/MaxSocial/local-login.txt`.
Never commit or share that file, the local profile, or the environment file.

Rebuild the local Web client and desktop shell with the same addresses as the
desktop profile:

```sh
NEXT_PUBLIC_API_URL=http://127.0.0.1:55576 pnpm --filter @maxsocial/web build
MAXSOCIAL_DESKTOP_WEB_URL=http://127.0.0.1:55577 pnpm package:mac
```

The Web build embeds the API address in the login page scripts. After rebuilding,
restart the local services so the desktop serves the new build.
Native acceptance: `MAXSOCIAL_DESKTOP_APP=/Users/admin/Applications/MaxSocial.app/Contents/MacOS/MaxSocial pnpm --filter @maxsocial/runtime-cli exec tsx ../../scripts/smoke-desktop.mts`.
This acceptance uses the existing isolated two-work fixture and private login,
and performs native media/download/clipboard, sandbox and Runtime checks.
