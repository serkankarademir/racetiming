import fs from 'fs';
import path from 'path';
import AdmZip from 'adm-zip';

/**
 * Creates a .umut zip package atomically.
 * @param {Object} params
 * @param {Object} params.config Project config object
 * @param {Object} params.data Project data object
 * @param {Object} [params.clock] Clock state object
 * @param {string} [params.projectDir] Directory containing assets or other files
 * @param {string} outputPath Target .umut file path
 */
export function createUmutPackage({ config, data, clock, projectDir }, outputPath) {
    if (!outputPath) throw new Error('Çıktı dosya yolu belirtilmedi.');

    // Ensure .umut extension
    if (!outputPath.toLowerCase().endsWith('.umut')) {
        outputPath = `${outputPath}.umut`;
    }

    // Ensure output parent directory exists
    const parentDir = path.dirname(outputPath);
    if (!fs.existsSync(parentDir)) {
        fs.mkdirSync(parentDir, { recursive: true });
    }

    const zip = new AdmZip();

    // 1. config.json
    const cleanConfig = { ...config };
    zip.addFile('config.json', Buffer.from(JSON.stringify(cleanConfig, null, 2), 'utf-8'));

    // 2. data.json
    zip.addFile('data.json', Buffer.from(JSON.stringify(data || {}, null, 2), 'utf-8'));

    // 3. clock.json
    if (clock) {
        zip.addFile('clock.json', Buffer.from(JSON.stringify(clock, null, 2), 'utf-8'));
    }

    // 4. manifest.json
    const manifest = {
        app: 'YarisProjesi',
        format: 'umut',
        version: '1.0',
        created_at: new Date().toISOString(),
        race_name: config.name || 'Unnamed Race'
    };
    zip.addFile('manifest.json', Buffer.from(JSON.stringify(manifest, null, 2), 'utf-8'));

    // 5. Assets (e.g. logos or images stored in projectDir)
    if (projectDir && fs.existsSync(projectDir)) {
        const assetsDir = path.join(projectDir, 'assets');
        if (fs.existsSync(assetsDir)) {
            const files = fs.readdirSync(assetsDir);
            files.forEach(file => {
                const filePath = path.join(assetsDir, file);
                if (fs.statSync(filePath).isFile()) {
                    zip.addLocalFile(filePath, 'assets');
                }
            });
        }
    }

    // Atomic write strategy:
    // Write to a temporary file first, verify zip, then rename/copy to target.
    const tmpPath = `${outputPath}.tmp_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;

    try {
        zip.writeZip(tmpPath);

        // Verify zip validity by reading back
        const testZip = new AdmZip(tmpPath);
        const entries = testZip.getEntries();
        const hasConfig = entries.some(e => e.entryName === 'config.json');
        const hasData = entries.some(e => e.entryName === 'data.json');
        if (!hasConfig || !hasData) {
            throw new Error('Oluşturulan .umut paketi doğrulanamadı.');
        }

        // Replace target destination atomically
        if (fs.existsSync(outputPath)) {
            fs.unlinkSync(outputPath);
        }
        fs.renameSync(tmpPath, outputPath);
    } catch (err) {
        if (fs.existsSync(tmpPath)) {
            try { fs.unlinkSync(tmpPath); } catch (e) {}
        }
        throw err;
    }

    return outputPath;
}

/**
 * Creates an in-memory .umut zip Buffer.
 */
export function buildUmutBuffer({ config, data, clock, projectDir }) {
    const zip = new AdmZip();

    zip.addFile('config.json', Buffer.from(JSON.stringify(config || {}, null, 2), 'utf-8'));
    zip.addFile('data.json', Buffer.from(JSON.stringify(data || {}, null, 2), 'utf-8'));
    if (clock) {
        zip.addFile('clock.json', Buffer.from(JSON.stringify(clock, null, 2), 'utf-8'));
    }

    const manifest = {
        app: 'YarisProjesi',
        format: 'umut',
        version: '1.0',
        created_at: new Date().toISOString(),
        race_name: config.name || 'Unnamed Race'
    };
    zip.addFile('manifest.json', Buffer.from(JSON.stringify(manifest, null, 2), 'utf-8'));

    if (projectDir && fs.existsSync(projectDir)) {
        const assetsDir = path.join(projectDir, 'assets');
        if (fs.existsSync(assetsDir)) {
            const files = fs.readdirSync(assetsDir);
            files.forEach(file => {
                const filePath = path.join(assetsDir, file);
                if (fs.statSync(filePath).isFile()) {
                    zip.addLocalFile(filePath, 'assets');
                }
            });
        }
    }

    return zip.toBuffer();
}

/**
 * Extracts a .umut package (from buffer or file path) into a project directory.
 * @param {Buffer|string} source Buffer or .umut file path
 * @param {string} targetProjectDir Target folder to unpack into
 * @returns {Object} Extracted config, data, clock, manifest
 */
export function extractUmutPackage(source, targetProjectDir) {
    let zip;
    if (Buffer.isBuffer(source)) {
        zip = new AdmZip(source);
    } else if (typeof source === 'string' && fs.existsSync(source)) {
        zip = new AdmZip(source);
    } else {
        throw new Error('.umut dosyası okunamadı veya bulunamadı.');
    }

    const entries = zip.getEntries();
    let config = null;
    let data = null;
    let clock = null;
    let manifest = null;

    if (!fs.existsSync(targetProjectDir)) {
        fs.mkdirSync(targetProjectDir, { recursive: true });
    }

    entries.forEach(entry => {
        const name = entry.entryName;
        if (name === 'config.json') {
            config = JSON.parse(entry.getData().toString('utf-8'));
        } else if (name === 'data.json') {
            data = JSON.parse(entry.getData().toString('utf-8'));
        } else if (name === 'clock.json') {
            clock = JSON.parse(entry.getData().toString('utf-8'));
        } else if (name === 'manifest.json') {
            manifest = JSON.parse(entry.getData().toString('utf-8'));
        } else if (name.startsWith('assets/')) {
            const relPath = name.substring('assets/'.length);
            if (relPath && !entry.isDirectory) {
                const targetAssetPath = path.join(targetProjectDir, 'assets', relPath);
                const assetFolder = path.dirname(targetAssetPath);
                if (!fs.existsSync(assetFolder)) fs.mkdirSync(assetFolder, { recursive: true });
                fs.writeFileSync(targetAssetPath, entry.getData());
            }
        }
    });

    if (!config || !data) {
        throw new Error('Geçersiz .umut paketi: config.json veya data.json eksik.');
    }

    // Write unpacked files to target project dir
    fs.writeFileSync(path.join(targetProjectDir, 'config.json'), JSON.stringify(config, null, 2), 'utf-8');
    fs.writeFileSync(path.join(targetProjectDir, 'data.json'), JSON.stringify(data, null, 2), 'utf-8');
    if (clock) {
        fs.writeFileSync(path.join(targetProjectDir, 'clock.json'), JSON.stringify(clock, null, 2), 'utf-8');
    }

    return { config, data, clock, manifest };
}
