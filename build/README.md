# Application Build Assets & Icons

This directory contains the desktop icon assets used by `electron-builder` when packaging **Yarış Takip** for Windows and macOS.

## Icon Files

- **`icon.ico`**: Windows application and installer icon (256x256 RGBA ICO format). Used by the NSIS installer, Windows executable, and desktop shortcuts.
- **`icon.icns`**: macOS application bundle icon (Apple ICNS format with `ic08` / `ic09` chunks).
- **`icon.png`**: High-resolution 512x512 PNG master icon used as a fallback and for Linux/macOS generation.

## Replacing with Custom Production Artwork

To use custom branding icons:

1. **Windows (.ico)**: Replace `build/icon.ico` with your production `.ico` file (recommended sizes: multi-resolution 16x16, 32x32, 48x48, 64x64, 128x128, 256x256).
2. **macOS (.icns)**: Replace `build/icon.icns` with your production `.icns` file (recommended sizes up to 512x512 or 1024x1024 for Retina displays).
3. **Master PNG (.png)**: Replace `build/icon.png` with your 512x512 or 1024x1024 square PNG.
