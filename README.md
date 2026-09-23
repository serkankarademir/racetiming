# Yarış Takip - Race Management System

A desktop and web race timing and results application built with Node.js, Express, EJS, Electron, and EJS/JS frontends. Each race is an independent **project** with its own configuration and data stored on disk.

## Architecture & Technology Stack

- **Backend**: Node.js + Express (`server.js`)
- **Desktop Shell**: Electron (`electron-main.js`)
- **PDF Generation**: PDFKit (`pdfExport.js`)
- **Excel Handling**: SheetJS / `xlsx`
- **Time Service**: `timeService.js` (request-safe IANA timezone handling)
- **UI**: Vanilla HTML5, CSS3 (`static/css/app.css`), and JavaScript (`static/js/`)

### Project Structure

```
server.js              # Express backend server (REST API & page rendering)
electron-main.js       # Electron desktop shell entry point
pdfExport.js           # PDF & Excel report generation helpers
timeService.js         # Timezone and timestamp formatting utilities
package.json           # Application manifest, dependencies, and build scripts
static/                # CSS, JS modules, icon set
  favicon.ico          # Application icon
  css/app.css          # Main stylesheet
  js/
    data-table.js      # Reusable data table component with XSS protection
    dialogs.js         # Themed modal dialogs
    dashboard.js       # Live race timing interface
    sonuclar.js        # Results and rankings interface
    race_manager.js    # Race & category management
    kayit.js           # Athlete registration & management
    log.js             # Audit passage log
    column-manager.js  # Table column customization
views/                 # EJS view templates
projects/              # Data directory for race projects
  <Race Name>/
    config.json        # Race configuration
    data.json          # Categories, athletes, laps
    clock.json         # Server-side race stopwatch state
    backups/           # Database backup JSON files
instance/
  recent_projects.json # App-wide recent projects list
```

## Running the Application

### Installation

Ensure Node.js (v18 or higher) is installed.

```bash
npm install
```

### Running in Web / Development Mode

To start the Express server:

```bash
npm start
```

Or for development with automatic restart on file changes:

```bash
npm run dev
```

The application will be accessible at `http://127.0.0.1:3000`.

### Running Desktop Application (Electron)

```bash
npm run electron
```

### Running Tests

To run the automated server, security, and timing integrity test suite:

```bash
npm test
```

### Packaging & Distribution

To package the application for desktop distribution locally:

```bash
# Package for Windows (.exe NSIS installer)
npm run dist:win

# Package for macOS (.dmg installer)
npm run dist:mac

# Package both or auto-detect host platform
npm run dist
```

Generated packages will be output to the `dist/` directory:
- Windows: `dist/Yaris-Takip-Setup-1.0.0.exe` (x64 NSIS installer)
- macOS (macOS 13.0 Ventura & newer):
  - Intel Macs: `dist/Yaris-Takip-macOS-x64.dmg`
  - Apple Silicon Macs: `dist/Yaris-Takip-macOS-arm64.dmg`

### Automated Builds with GitHub Actions

The repository includes GitHub Actions workflows under `.github/workflows/`:

- **`.github/workflows/build-windows.yml`**: Builds the Windows x64 NSIS installer on `windows-latest` and uploads the `Yaris-Takip-Windows` artifact.
- **`.github/workflows/build-macos.yml`**: Builds the macOS DMG installers for macOS 13+ (Ventura, Sonoma, Sequoia, and later) with `MACOSX_DEPLOYMENT_TARGET=13.0` on `macos-latest` and uploads the `Yaris-Takip-macOS` artifact containing both x64 and arm64 DMGs.
- **`.github/workflows/release.yml`**: Unified release workflow triggered on version tags (`v*.*.*`) or manual dispatch to build both Windows and macOS installers and draft a GitHub Release.

Workflows trigger automatically on:
- Manual execution via **GitHub → Actions → Run workflow** (`workflow_dispatch`)
- Pushes to `main` or `master` branches
- Version tags (`v*`)

## Key Features & Security Architecture

1. **Path Traversal Protection**: Project names and backup filenames are strictly validated against directory traversal, control characters, path separators, and Windows reserved names.
2. **XSS Prevention**: Dynamic user input rendered into the DOM is HTML-escaped across tables, selects, dialogs, and summaries.
3. **Request-Safe Timezone Sync**: Client timezones sent via headers/cookies are validated as valid IANA timezones and handled safely per request without mutating global state.
4. **Timing Integrity & Lap Restoration**:
   - Soft-deleted laps can be restored via `POST /api/laps/:id/restore`.
   - Active lap numbers are automatically resequenced to prevent duplicate active lap numbers.
   - Athlete statuses (`registered` vs. `finished`) dynamically update upon lap addition, deletion, restoration, or edit.
5. **Atomic Data Storage**: All project JSON writes use atomic file replacements (`.tmp` file creation + rename) to protect against corruption during power loss or abrupt shutdowns.

