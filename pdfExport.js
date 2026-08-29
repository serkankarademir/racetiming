import PDFDocument from 'pdfkit';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import * as XLSX from 'xlsx';
import { TimeService } from './timeService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function displayValue(val) {
    if (val === null || val === undefined) return '-';
    const s = String(val).trim();
    if (s === '' || s.toLowerCase() === 'null' || s.toLowerCase() === 'undefined') return '-';
    return String(val);
}

export function setAttachmentHeader(res, filename) {
    if (!filename) filename = 'export.pdf';
    const encoded = encodeURIComponent(filename).replace(/['()]/g, escape).replace(/\*/g, '%2A');
    const safeAscii = filename.replace(/[^\x20-\x7E]/g, '_');
    res.setHeader('Content-Disposition', `attachment; filename="${safeAscii}"; filename*=UTF-8''${encoded}`);
}

function findFontFile(candidateNames) {
    const searchDirs = [
        path.join(__dirname, 'fonts'),
        path.join(process.cwd(), 'fonts'),
        process.resourcesPath ? path.join(process.resourcesPath, 'fonts') : null,
        process.resourcesPath ? path.join(process.resourcesPath, 'app.asar.unpacked', 'fonts') : null,
        '/usr/share/fonts/truetype/dejavu',
        '/usr/share/fonts/truetype/liberation',
        '/usr/share/fonts/truetype/freefont',
        '/Library/Fonts',
        '/System/Library/Fonts',
        'C:\\Windows\\Fonts'
    ].filter(Boolean);

    for (const name of candidateNames) {
        for (const dir of searchDirs) {
            try {
                const fullPath = path.join(dir, name);
                if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
                    return fullPath;
                }
            } catch (e) {
                // Ignore inaccessible paths
            }
        }
    }
    return null;
}

let cachedFonts = null;

export function getFontPaths() {
    if (cachedFonts && fs.existsSync(cachedFonts.regular) && fs.existsSync(cachedFonts.bold)) {
        return cachedFonts;
    }

    const regularCandidates = [
        'DejaVuSans.ttf',
        'LiberationSans-Regular.ttf',
        'FreeSans.ttf',
        'arial.ttf',
        'Arial.ttf'
    ];

    const boldCandidates = [
        'DejaVuSans-Bold.ttf',
        'LiberationSans-Bold.ttf',
        'FreeSansBold.ttf',
        'arialbd.ttf',
        'Arial Bold.ttf',
        'Arial-Bold.ttf'
    ];

    const regularPath = findFontFile(regularCandidates);
    const boldPath = findFontFile(boldCandidates);

    if (regularPath && boldPath) {
        cachedFonts = { regular: regularPath, bold: boldPath };
    } else if (regularPath) {
        cachedFonts = { regular: regularPath, bold: regularPath };
    } else {
        cachedFonts = null;
    }

    return cachedFonts;
}

export function setupFonts(doc) {
    const fonts = getFontPaths();
    if (fonts && fonts.regular && fonts.bold) {
        try {
            doc.registerFont('AppFont', fonts.regular);
            doc.registerFont('AppFontBold', fonts.bold);
            return { regular: 'AppFont', bold: 'AppFontBold' };
        } catch (e) {
            console.error('Failed to register TrueType fonts in PDFDocument:', e);
        }
    }
    console.warn('WARNING: TrueType font not found. Falling back to standard Helvetica (Turkish characters may not render properly).');
    return { regular: 'Helvetica', bold: 'Helvetica-Bold' };
}

function getLogoBuffer(dataUrl) {
    if (!dataUrl || typeof dataUrl !== 'string') return null;
    const base64Str = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
    if (!base64Str) return null;
    try {
        return Buffer.from(base64Str, 'base64');
    } catch (e) {
        return null;
    }
}

function formatCategoryDistance(cat, isLap) {
    if (!cat) return null;
    if (cat.total_distance_km && parseFloat(cat.total_distance_km) > 0) {
        return `${parseFloat(cat.total_distance_km).toFixed(2)} km`;
    }
    if (isLap && (cat.laps || cat.number_of_laps) && cat.lap_distance_km) {
        const laps = parseInt(cat.number_of_laps || cat.laps, 10) || 1;
        const lapDist = parseFloat(cat.lap_distance_km) || 0;
        let tot = 0;
        if (cat.first_lap_different && cat.first_lap_distance_km) {
            tot = parseFloat(cat.first_lap_distance_km) + Math.max(0, laps - 1) * lapDist;
        } else {
            tot = laps * lapDist;
        }
        if (tot > 0) return `${tot.toFixed(2)} km`;
    }
    return null;
}

function getDistanceText(category, allCategories, isLap) {
    if (category) {
        return formatCategoryDistance(category, isLap) || '-';
    }
    if (allCategories && allCategories.length > 0) {
        const dists = allCategories.map(c => {
            const dStr = formatCategoryDistance(c, isLap);
            return dStr ? parseFloat(dStr) : 0;
        }).filter(d => d > 0);
        if (dists.length > 0) {
            const min = Math.min(...dists);
            const max = Math.max(...dists);
            return min === max ? `${min.toFixed(2)} km` : `${min.toFixed(2)} - ${max.toFixed(2)} km`;
        }
    }
    return '-';
}

function toHeaderUppercase(str) {
    if (!str) return '';
    return String(str).toLocaleUpperCase('tr-TR').trim();
}

/**
 * Intelligent Turkish abbreviations for sports organizations, clubs, and federations.
 */
function applySmartAbbreviations(str, level = 1) {
    if (!str || typeof str !== 'string') return str;
    let s = str.trim();

    if (level >= 1) {
        s = s.replace(/Türkiye Bisiklet Federasyonu/gi, 'TBF')
             .replace(/Gençlik ve Spor Kulübü/gi, 'GSK')
             .replace(/Gençlik ve Spor İl Müdürlüğü/gi, 'GSİM')
             .replace(/Büyükşehir Belediye Spor Kulübü/gi, 'BŞB SK')
             .replace(/Büyükşehir Belediyesi/gi, 'B.Şehir Bel.')
             .replace(/Belediyesi Spor Kulübü/gi, 'Bel. Spor Kul.')
             .replace(/Belediye Spor Kulübü/gi, 'Bel. Spor Kul.')
             .replace(/Spor Kulübü/gi, 'Spor Kul.')
             .replace(/Federasyonu/gi, 'Fed.')
             .replace(/Belediyesi/gi, 'Bel.')
             .replace(/Belediye/gi, 'Bel.')
             .replace(/Derneği/gi, 'Der.')
             .replace(/İhtisas/gi, 'İht.')
             .replace(/Üniversitesi/gi, 'Üniv.')
             .replace(/Fakültesi/gi, 'Fak.');
    }

    if (level >= 2) {
        s = s.replace(/Spor Kul\./gi, 'SK')
             .replace(/B\.Şehir Bel\./gi, 'BŞB')
             .replace(/Bel\. Spor Kul\./gi, 'Bel. SK')
             .replace(/Gençlik Spor/gi, 'GS')
             .replace(/Doğa Sporları/gi, 'DS');
    }

    return s;
}

/**
 * Fits a text strictly into maxWidth without wrapping to a second line.
 * 1. Returns unchanged if it already fits.
 * 2. Tries level 1 smart abbreviation.
 * 3. Tries level 2 smart abbreviation.
 * 4. Truncates cleanly with '...' using exact font glyph width measurement.
 */
export function fitTextToWidth(doc, text, maxWidth, fontName, fontSize) {
    if (text == null || text === '') return '';
    let str = String(text).trim();
    if (!str) return '';
    if (maxWidth <= 4) return '';

    doc.font(fontName).fontSize(fontSize);
    if (doc.widthOfString(str) <= maxWidth) {
        return str;
    }

    // Try level 1 abbreviation
    let shortened = applySmartAbbreviations(str, 1);
    if (doc.widthOfString(shortened) <= maxWidth) {
        return shortened;
    }

    // Try level 2 abbreviation
    shortened = applySmartAbbreviations(shortened, 2);
    if (doc.widthOfString(shortened) <= maxWidth) {
        return shortened;
    }

    // Truncate with '...'
    const ellipsis = '...';
    const ellipsisWidth = doc.widthOfString(ellipsis);
    if (maxWidth <= ellipsisWidth) {
        return '.';
    }

    const targetWidth = maxWidth - ellipsisWidth;
    const chars = Array.from(shortened);
    let low = 1;
    let high = chars.length;
    let bestFit = '';

    while (low <= high) {
        const mid = Math.floor((low + high) / 2);
        const substr = chars.slice(0, mid).join('');
        if (doc.widthOfString(substr) <= targetWidth) {
            bestFit = substr;
            low = mid + 1;
        } else {
            high = mid - 1;
        }
    }

    return (bestFit || chars.slice(0, 1).join('')) + ellipsis;
}

/**
 * Centralized result export formatter for both PDF and Excel exports.
 * 
 * Rules:
 * 1. OTL Athletes:
 *    - Position / Status = "OTL"
 *    - Tur / Laps = "" (blank)
 *    - Zaman / Time = "" (blank)
 *    - Fark / Gap = "" (blank)
 *    - Ort. Hız / Speed = "" (blank)
 *    - Suppresses all timing, net time, elapsed time, and lap deficit data in reports.
 * 
 * 2. Incomplete Lap Athletes (Turlu Yarış, completed laps < required laps, status not OTL/DNF/DNS/DQ):
 *    - Position = normal position rank
 *    - Tur / Laps = missing lap info (e.g. "-1 Lap", "-2 Lap", "-3 Lap")
 *    - Zaman / Time = "" (blank)
 *    - Fark / Gap = "" (blank)
 *    - Ort. Hız / Speed = "" (blank)
 * 
 * 3. Non-Finishers (DNF, DNS, DQ, NOT_STARTED):
 *    - Position / Status = "DNF" / "DNS" / "DQ" / "DNS"
 *    - Tur / Laps = "" (blank)
 *    - Zaman / Time = "" (blank)
 *    - Fark / Gap = "" (blank)
 *    - Ort. Hız / Speed = "" (blank)
 * 
 * 4. Normal Finished Athletes:
 *    - Position = entry.position
 *    - Tur / Laps = completed lap count
 *    - Zaman / Time = entry.adjusted_time
 *    - Fark / Gap = entry.gap
 *    - Ort. Hız / Speed = formatted average speed
 */
export function formatResultForExport(entry, config, category, allCategories = [], isOverall = false) {
    if (!entry) return {};

    const status = String(entry.status || '').toLowerCase().trim();
    const isLapRace = config?.is_lap_race !== false && (
        config?.race_type === 'turlu' ||
        config?.race_type === 'Yol Yarışı' ||
        config?.is_lap_race === true ||
        (!config?.race_type && config?.is_lap_race !== false) ||
        (config?.race_type !== 'zamana_karsi' && config?.race_type !== 'tek_gecis' && config?.is_lap_race !== false)
    );

    const cat = category || (allCategories || []).find(c => 
        (c.name && entry.category_name && c.name.toLowerCase() === entry.category_name.toLowerCase()) ||
        (c.id != null && entry.category_id != null && c.id === entry.category_id)
    );

    let reqLaps = cat ? parseInt(cat.number_of_laps || cat.laps, 10) : 0;
    if ((!reqLaps || isNaN(reqLaps) || reqLaps <= 0) && entry.category_total_laps) {
        reqLaps = parseInt(entry.category_total_laps, 10) || 0;
    }

    const isOtl = (status === 'otl');
    const isDnf = (status === 'dnf');
    const isDns = (status === 'dns');
    const isDq = (status === 'dq');
    const isNotStarted = (status === 'not_started');
    const isNonFinisher = isDnf || isDns || isDq || isNotStarted;

    let isIncompleteLap = false;
    let missingLapCount = 0;

    if (!isOtl && !isNonFinisher && isLapRace) {
        if (entry.gap && typeof entry.gap === 'string' && /-\s*(\d+)\s*Lap/i.test(entry.gap)) {
            isIncompleteLap = true;
            const match = entry.gap.match(/(\d+)/);
            missingLapCount = match ? parseInt(match[1], 10) : 1;
        } else if (entry.is_incomplete_lap) {
            isIncompleteLap = true;
            missingLapCount = entry.missing_laps || 1;
        }
    }

    let posStr = '';
    let lapDisplay = '';
    let timeDisplay = '';
    let gapDisplay = '';
    let speedDisplay = '';

    if (isOtl) {
        posStr = 'OTL';
        lapDisplay = '';
        timeDisplay = '';
        gapDisplay = '';
        speedDisplay = '';
    } else if (isDnf) {
        posStr = 'DNF';
        lapDisplay = '';
        timeDisplay = '';
        gapDisplay = '';
        speedDisplay = '';
    } else if (isDns || isNotStarted) {
        posStr = 'DNS';
        lapDisplay = '';
        timeDisplay = '';
        gapDisplay = '';
        speedDisplay = '';
    } else if (isDq) {
        posStr = 'DQ';
        lapDisplay = '';
        timeDisplay = '';
        gapDisplay = '';
        speedDisplay = '';
    } else if (isIncompleteLap) {
        posStr = String(entry.position != null ? entry.position : '-');
        lapDisplay = isLapRace ? String((entry.laps_completed != null && entry.laps_completed > 0) ? entry.laps_completed : '-') : '';
        timeDisplay = '-';
        gapDisplay = missingLapCount === 1 ? '-1 Lap' : `-${missingLapCount} Laps`;
        speedDisplay = '';
    } else {
        const hasLaps = typeof entry.laps_completed === 'number' && entry.laps_completed > 0;
        const hasTime = (typeof entry.adjusted_seconds === 'number' && entry.adjusted_seconds > 0) || (entry.adjusted_time && entry.adjusted_time !== '-' && entry.adjusted_time !== '');
        
        if (!hasLaps && !hasTime && status !== 'finished') {
            // Athlete with no lap data / not started
            posStr = '-';
            lapDisplay = isLapRace ? '-' : '';
            timeDisplay = '-';
            gapDisplay = '-';
            speedDisplay = '';
        } else {
            // Normal finished athlete
            posStr = String(entry.position != null ? entry.position : '-');
            lapDisplay = isLapRace ? String(hasLaps ? entry.laps_completed : (reqLaps || '-')) : '';
            timeDisplay = entry.adjusted_time || '-';
            gapDisplay = entry.gap || '-';
            let spdVal = '';
            if (entry.adjusted_seconds > 0) {
                if (entry.avg_speed_kmh != null && !isNaN(entry.avg_speed_kmh) && Number(entry.avg_speed_kmh) > 0) {
                    spdVal = `${Number(entry.avg_speed_kmh).toFixed(2)} km/h`;
                } else if (entry.avg_speed && entry.avg_speed !== '-' && entry.avg_speed !== '—') {
                    spdVal = String(entry.avg_speed).includes('km/h') ? entry.avg_speed : `${entry.avg_speed} km/h`;
                } else {
                    const dist = entry.completed_distance_km || entry.category_total_distance_km || (cat ? (cat.total_distance_km || cat.distance_km) : 0);
                    const spd = TimeService.formatAverageSpeed(dist, entry.adjusted_seconds, true);
                    if (spd !== '-') spdVal = spd;
                }
            }
            speedDisplay = spdVal;
        }
    }

    const bibStr = String(entry.bib_number != null ? entry.bib_number : '');
    const firstName = entry.first_name || '';
    const lastName = entry.last_name || '';
    const fullName = `${firstName} ${lastName}`.trim();
    const licenseNo = entry.license_number || '';
    const teamName = entry.team || '';
    const birthYear = String(entry.birth_year != null ? entry.birth_year : '');
    const categoryName = entry.category_name || (cat ? cat.name : '');
    const subcategoryName = entry.subcategory_name || entry.subcategory || '';
    const chipNo = String(entry.chip_number || entry.chip_id || '');

    return {
        // Standard position keys
        position: posStr,
        pos: posStr,
        sira: posStr,
        _row: posStr,

        // Bib keys
        bib: bibStr,
        bib_number: bibStr,
        sirt_no: bibStr,
        numara: bibStr,

        // Name keys
        first_name: firstName,
        ad: firstName,
        last_name: lastName,
        soyad: lastName,
        full_name: fullName,
        ad_soyad: fullName,
        athlete_name: fullName,

        // License, Team, Birth year
        license: licenseNo,
        license_number: licenseNo,
        lisans: licenseNo,
        lisans_no: licenseNo,
        team: teamName,
        takim: teamName,
        birth_year: birthYear,
        d_yili: birthYear,
        dogum_yili: birthYear,

        // Category & Subcategory
        category: categoryName,
        category_name: categoryName,
        kategori: categoryName,
        subcategory: subcategoryName,
        subcategory_name: subcategoryName,
        alt_kategori: subcategoryName,
        chip_number: chipNo,
        chip_id: chipNo,

        // Lap keys
        laps: lapDisplay,
        laps_completed: lapDisplay,
        lap_count: lapDisplay,
        tur: lapDisplay,
        tur_sayisi: lapDisplay,

        // Time keys
        time: timeDisplay,
        adjusted_time: timeDisplay,
        elapsed_time: timeDisplay,
        zaman: timeDisplay,
        net_zaman: timeDisplay,

        // Gap keys
        gap: gapDisplay,
        fark: gapDisplay,

        // Speed keys
        avg_speed: speedDisplay,
        avg_speed_kmh: speedDisplay,
        ort_hiz: speedDisplay,
        hiz: speedDisplay,

        // Metadata flags
        status: status,
        is_otl: isOtl,
        is_incomplete_lap: isIncompleteLap,
        missing_laps: missingLapCount
    };
}

/**
 * Determines optimal portrait layout, margins, font size, and dynamic column widths.
 * Guarantees priority columns (Sıra, Numara, Ad, Soyad, Lisans, Tur, Zaman, Fark) never wrap or truncate.
 * Team (Takım) is the flexible column sacrificed if space is tight.
 */
export function computeTableLayout(doc, fonts, rawColumns, rows) {
    const layout = 'portrait';
    const pageWidth = 595.28;
    const pageHeight = 841.89;

    const isTeamCol = (key) => {
        const k = String(key || '').toLowerCase();
        return ['team', 'takim', 'kulup'].includes(k);
    };

    // Base font size and margin calculation for Portrait
    let margin = 24;
    let fontSize = 8.0;
    if (rawColumns.length >= 10) {
        margin = 20;
        fontSize = 7.2;
    } else if (rawColumns.length >= 8) {
        margin = 22;
        fontSize = 7.8;
    } else if (rawColumns.length <= 5) {
        margin = 32;
        fontSize = 8.5;
    } else {
        margin = 26;
        fontSize = 8.0;
    }

    let availableWidth = pageWidth - (margin * 2);
    let paddingPerCol = 6;

    function measureColumns(fSize, pad) {
        return rawColumns.map(col => {
            const labelStr = String(col.label || col.key || '');
            let maxHeaderW = doc.font(fonts.bold).fontSize(fSize).widthOfString(labelStr);
            let maxDataW = 0;
            if (rows && rows.length > 0) {
                rows.forEach(r => {
                    const val = r[col.key];
                    if (val != null && val !== '') {
                        const str = String(val).trim();
                        const isBold = ['last_name', 'adjusted_time', 'time', 'position', 'pos'].includes(col.key);
                        const fontToUse = isBold ? fonts.bold : fonts.regular;
                        const w = doc.font(fontToUse).fontSize(fSize).widthOfString(str);
                        if (w > maxDataW) maxDataW = w;
                    }
                });
            }

            let minBaseline = col.minWidth || 0;
            const k = String(col.key || '').toLowerCase();
            if (!minBaseline) {
                if (['no', '_row', 'position', 'pos', 'sira', 'log_no'].includes(k)) minBaseline = 24;
                else if (['bib', 'bib_number'].includes(k)) minBaseline = 32;
                else if (['birth_year', 'd_yili', 'laps', 'laps_completed', 'tur', 'lap_number'].includes(k)) minBaseline = 24;
                else if (['chip_number', 'chip_id', 'chip_no'].includes(k)) minBaseline = 34;
                else if (['start_time', 'saat', 'passage_time', 'athlete_start_time'].includes(k)) minBaseline = 44;
                else if (['time', 'elapsed_time', 'adjusted_time', 'zaman', 'raw_time', 'corrected_time', 'net_time', 'lap_time', 'total_time'].includes(k)) minBaseline = 48;
                else if (['gap', 'fark'].includes(k)) minBaseline = 44;
                else if (['avg_speed', 'ort_hiz'].includes(k)) minBaseline = 38;
                else if (['status_label', 'durum', 'source', 'kaynak'].includes(k)) minBaseline = 36;
                else if (['first_name', 'ad'].includes(k)) minBaseline = 45;
                else if (['last_name', 'soyad'].includes(k)) minBaseline = 48;
                else if (['license', 'license_number', 'lisans'].includes(k)) minBaseline = 48;
                else if (['category', 'category_name', 'subcategory', 'subcategory_name'].includes(k)) minBaseline = 50;
                else if (['team', 'takim'].includes(k)) minBaseline = 40;
                else minBaseline = 35;
            }

            const neededContentW = Math.max(maxHeaderW, maxDataW) + pad;
            const effectiveMinW = Math.max(minBaseline, neededContentW);

            return {
                ...col,
                maxHeaderW,
                maxDataW,
                neededContentW,
                minW: effectiveMinW,
                isTeam: isTeamCol(col.key)
            };
        });
    }

    let measuredCols = measureColumns(fontSize, paddingPerCol);
    let totalNeeded = measuredCols.reduce((sum, c) => sum + c.minW, 0);

    // If totalNeeded exceeds availableWidth, reduce Team column first
    if (totalNeeded > availableWidth) {
        const teamCol = measuredCols.find(c => c.isTeam);
        if (teamCol) {
            const excess = totalNeeded - availableWidth;
            const reducible = Math.max(0, teamCol.minW - 35);
            const reduction = Math.min(excess, reducible);
            teamCol.minW -= reduction;
            totalNeeded -= reduction;
        }

        if (totalNeeded > availableWidth && fontSize > 7.0) {
            fontSize = Math.max(6.8, fontSize - 0.6);
            paddingPerCol = 5;
            margin = 20;
            availableWidth = pageWidth - (margin * 2);
            measuredCols = measureColumns(fontSize, paddingPerCol);
            totalNeeded = measuredCols.reduce((sum, c) => sum + c.minW, 0);

            if (totalNeeded > availableWidth) {
                const tc = measuredCols.find(c => c.isTeam);
                if (tc) {
                    const excess = totalNeeded - availableWidth;
                    const reducible = Math.max(0, tc.minW - 30);
                    const reduction = Math.min(excess, reducible);
                    tc.minW -= reduction;
                    totalNeeded -= reduction;
                }
            }
        }
    }

    // Allocate final column widths: priority columns keep their full content width
    const extraSpace = Math.max(0, availableWidth - totalNeeded);
    let totalExtraWeight = 0;
    measuredCols.forEach(c => {
        if (c.isTeam) c.weight = 3.0;
        else if (['first_name', 'last_name', 'license', 'category', 'category_name', 'subcategory'].includes(c.key)) c.weight = 1.0;
        else c.weight = 0.2;
        totalExtraWeight += c.weight;
    });

    let currentX = margin;
    const finalColumns = measuredCols.map((c, idx) => {
        let width = c.minW + (totalExtraWeight > 0 ? (c.weight / totalExtraWeight) * extraSpace : 0);
        if (idx === measuredCols.length - 1) {
            width = availableWidth - (currentX - margin);
        }
        const colObj = {
            ...c,
            width,
            x: currentX
        };
        currentX += width;
        return colObj;
    });

    return {
        layout,
        margin,
        pageWidth,
        pageHeight,
        availableWidth,
        startX: margin,
        fontSize,
        columns: finalColumns
    };
}

function drawHeader(doc, fonts, reportTitle, raceName, categoryName, metadata, config) {
    const margin = (doc.page.margins && doc.page.margins.left) || 36;
    const startX = margin;
    const availableWidth = doc.page.width - (margin * 2);
    let currentY = (doc.page.margins && doc.page.margins.top) || 25;

    const logoMaxW = 120;
    const logoMaxH = 50;

    // Left Logo
    const leftLogoData = config?.logo_left || metadata?.logo_left;
    const leftLogoBuf = getLogoBuffer(leftLogoData);
    if (leftLogoBuf) {
        try {
            doc.image(leftLogoBuf, startX, currentY, {
                fit: [logoMaxW, logoMaxH],
                align: 'left',
                valign: 'center'
            });
        } catch (e) {
            console.error('Error drawing left logo:', e);
        }
    }

    // Right Logo
    const rightLogoData = config?.logo_right || metadata?.logo_right;
    const rightLogoBuf = getLogoBuffer(rightLogoData);
    if (rightLogoBuf) {
        try {
            doc.image(rightLogoBuf, startX + availableWidth - logoMaxW, currentY, {
                fit: [logoMaxW, logoMaxH],
                align: 'right',
                valign: 'center'
            });
        } catch (e) {
            console.error('Error drawing right logo:', e);
        }
    }

    // Center Title Block
    const centerStartX = startX + logoMaxW;
    const centerWidth = availableWidth - (logoMaxW * 2);

    const effectiveRaceName = (raceName && raceName !== 'Yarış') ? raceName : (config?.name || config?.race_name || raceName || 'Yarış');
    const raceNameUpper = toHeaderUppercase(effectiveRaceName);
    const catUpper = toHeaderUppercase(categoryName || 'Genel Klasman');
    const raceTypeRaw = (config?.race_type || metadata?.race_type || '').trim();
    const raceTypeUpper = toHeaderUppercase(raceTypeRaw);

    const line2Text = raceTypeUpper ? `${catUpper} - ${raceTypeUpper}` : catUpper;
    const reportTitleUpper = toHeaderUppercase(reportTitle || 'Rapor');

    const headerLines = [
        raceNameUpper,
        line2Text,
        reportTitleUpper
    ].filter(Boolean);

    const lineHeight = 15;
    headerLines.forEach((lineText, idx) => {
        doc.font(fonts.bold).fontSize(11).fillColor('#000000')
           .text(lineText, centerStartX, currentY + (idx * lineHeight), { width: centerWidth, align: 'center', lineBreak: false });
    });

    currentY += (headerLines.length * lineHeight) + 8;

    // Compact Information Row
    const infoHeight = 20;
    doc.rect(startX, currentY, availableWidth, infoHeight).fillAndStroke('#f8fafc', '#cbd5e1');

    doc.font(fonts.regular).fontSize(9).fillColor('#1e293b');
    const metaY = currentY + 5;

    const metaSpeed = (metadata.avg_speed && metadata.avg_speed !== '-' && metadata.avg_speed !== '—') ? metadata.avg_speed : '-';
    const metaItems = [
        `Tarih: ${metadata.date || '-'}`,
        `Saat: ${metadata.time || '-'}`,
        `Mesafe: ${metadata.distance || '-'}`,
        `Ort.Hız: ${metaSpeed}`
    ];

    const colWidth = availableWidth / metaItems.length;
    metaItems.forEach((item, idx) => {
        doc.text(item, startX + (idx * colWidth), metaY, { width: colWidth, align: 'center', lineBreak: false });
    });

    currentY += 26;
    return currentY;
}

function addFooters(doc, fonts, timeZone = null, printTime = null, forceDotDateFormat = false) {
    const pages = doc.bufferedPageRange();
    let printTimeStr = '';
    
    if (printTime && typeof printTime === 'string' && printTime.trim()) {
        printTimeStr = printTime.trim();
        if (forceDotDateFormat) {
            if (/^\d{2}:\d{2}(:\d{2})?$/.test(printTimeStr)) {
                const todayDot = TimeService.formatDateDotStr(null, timeZone);
                printTimeStr = `${todayDot} ${printTimeStr}`;
            } else if (/^\d{2}\/\d{2}\/\d{4}/.test(printTimeStr)) {
                printTimeStr = printTimeStr.replace(/^(\d{2})\/(\d{2})\/(\d{4})/, '$1.$2.$3');
            }
        }
    } else {
        printTimeStr = forceDotDateFormat 
            ? TimeService.formatDateTimeDotStr(null, timeZone) 
            : TimeService.formatDateTimeStr(null, timeZone);
    }

    for (let i = 0; i < pages.count; i++) {
        doc.switchToPage(i);
        const margin = (doc.page.margins && doc.page.margins.left) || 36;
        const oldBottomMargin = doc.page.margins.bottom;
        doc.page.margins.bottom = 0;
        const footerY = doc.page.height - 25;

        doc.font(fonts.regular).fontSize(8).fillColor('#64748b');
        doc.text(printTimeStr, margin, footerY, { align: 'left', lineBreak: false });
        doc.text(`Sayfa ${i + 1} / ${pages.count}`, doc.page.width - 200 - margin, footerY, { width: 200, align: 'right', lineBreak: false });
        doc.page.margins.bottom = oldBottomMargin;
    }
}

function drawSignatures(doc, fonts, config, currentY) {
    const leftTitle = config?.official_left_title || 'Finiş Hakemi';
    const leftName = (config?.official_left_name || '').trim();
    let rightTitle = config?.official_right_title;
    if (!rightTitle || rightTitle === 'Baş Hakem' || rightTitle === 'Finish Hakemi') {
        rightTitle = 'Yarış Komiseri';
    }
    const rightName = (config?.official_right_name || '').trim();

    if (!leftName && !rightName) return currentY;

    const blockWidth = 180;
    const pageMargin = (doc.page.margins && doc.page.margins.left) || 36;
    const cmInPt = 42.5; // ~1.5 cm in PDF points

    const leftX = pageMargin + cmInPt;
    const rightX = doc.page.width - pageMargin - cmInPt - blockWidth;

    let sigY = doc.page.height - 62;
    if (currentY > sigY - 20) {
        doc.addPage();
        sigY = doc.page.height - 62;
    }

    if (leftName) {
        doc.font(fonts.bold).fontSize(9.5).fillColor('#0f172a')
           .text(leftTitle, leftX, sigY, { width: blockWidth, align: 'center', lineBreak: false });
        doc.font(fonts.regular).fontSize(9).fillColor('#334155')
           .text(leftName, leftX, sigY + 14, { width: blockWidth, align: 'center', lineBreak: false });
    }

    if (rightName) {
        doc.font(fonts.bold).fontSize(9.5).fillColor('#0f172a')
           .text(rightTitle, rightX, sigY, { width: blockWidth, align: 'center', lineBreak: false });
        doc.font(fonts.regular).fontSize(9).fillColor('#334155')
           .text(rightName, rightX, sigY + 14, { width: blockWidth, align: 'center', lineBreak: false });
    }

    return sigY + 30;
}

/**
 * Generate Start List PDF (Fixed & Single-Line Guaranteed)
 */
export function generateStartListPDF(res, data, config, categoryId, teamParam, timeZone = null, printTime = null, filename = null) {
    if (data && !config && (data.athletes || data.config)) {
        const opts = data;
        data = { athletes: opts.athletes || [], categories: opts.categories || (opts.category ? [opts.category] : []) };
        config = opts.config;
        timeZone = opts.timeZone || timeZone;
        printTime = opts.printTime || opts.client_time || opts.print_time || printTime;
        filename = opts.filename || filename;
        if (opts.category) categoryId = opts.category.id;
    }

    let category = null;
    let athletes = (data && data.athletes) ? [...data.athletes] : [];

    if (categoryId) {
        const cId = Number(categoryId);
        category = data.categories.find(c => c.id === cId);
        if (category) {
            athletes = athletes.filter(a => a.category_id === cId);
        }
    }

    if (teamParam) {
        athletes = athletes.filter(a => (a.team || '').trim().toLowerCase() === teamParam.trim().toLowerCase());
    }

    athletes.sort((a, b) => (Number(a.bib_number) || 0) - (Number(b.bib_number) || 0));

    const raceName = config?.name || 'Yarış';
    const categoryName = category ? category.name : 'Tüm Kategoriler';

    const isLapRace = config?.is_lap_race !== false;
    const distStr = getDistanceText(category, data.categories, isLapRace);

    let lapsVal = category ? (category.number_of_laps || category.laps) : null;
    if (!lapsVal && data.categories && data.categories.length > 0) {
        const lapsArr = data.categories.map(c => parseInt(c.number_of_laps || c.laps, 10)).filter(n => n > 0);
        if (lapsArr.length > 0) {
            const minL = Math.min(...lapsArr);
            const maxL = Math.max(...lapsArr);
            lapsVal = minL === maxL ? String(minL) : `${minL} - ${maxL}`;
        }
    }

    const metadata = {
        date: TimeService.formatDisplayDate(config?.race_date, timeZone),
        time: category?.start_time || '--:--:--',
        distance: distStr,
        is_lap_race: isLapRace,
        laps: lapsVal,
        show_avg_speed: false
    };

    const hasSubcats = Boolean(config?.has_subcategories);
    const isOverall = !category;

    const rawCols = [
        { key: 'no', label: 'No.', minWidth: 24, align: 'center' },
        { key: 'bib', label: 'Sırt No', minWidth: 36, align: 'center' },
        { key: 'first_name', label: 'Ad', minWidth: 55, align: 'left' },
        { key: 'last_name', label: 'Soyad', minWidth: 55, align: 'left' },
        { key: 'license', label: 'Lisans No', minWidth: 55, align: 'left' },
        { key: 'team', label: 'Takım', minWidth: 70, align: 'left' },
        { key: 'birth_year', label: 'D.Yılı', minWidth: 32, align: 'center' }
    ];

    if (isOverall) {
        rawCols.push({ key: 'category', label: 'Kategori', minWidth: 48, align: 'left' });
    }

    if (hasSubcats) {
        rawCols.push({ key: 'subcategory', label: 'Alt Kategori', minWidth: 48, align: 'left' });
    }

    rawCols.push(
        { key: 'chip_no', label: 'Çip No', minWidth: 36, align: 'center' },
        { key: 'chip_id', label: 'Çip ID', minWidth: 44, align: 'center' },
        { key: 'start_time', label: 'Start Saati', minWidth: 52, align: 'center' }
    );

    const athleteRowObjs = athletes.map((a, idx) => {
        const cat = data?.categories ? data.categories.find(c => c.id === a.category_id) : null;
        const sub = (cat && Array.isArray(cat.subcategories)) ? cat.subcategories.find(s => s.id === a.subcategory_id) : null;
        return {
            no: String(idx + 1),
            bib: displayValue(a.bib_number),
            first_name: displayValue(a.first_name),
            last_name: displayValue(a.last_name),
            license: displayValue(a.license_number),
            team: displayValue(a.team),
            birth_year: displayValue(a.birth_year),
            category: displayValue(a.category_name || (cat ? cat.name : null)),
            subcategory: displayValue(a.subcategory_name || (sub ? sub.name : null)),
            chip_no: displayValue(a.chip_number),
            chip_id: displayValue(a.chip_id),
            start_time: displayValue(a.print_start_time || a.athlete_start_time || a.start_time || (cat ? cat.start_time : null))
        };
    });

    // Dummy doc for text measurements
    const measureDoc = new PDFDocument({ size: 'A4', bufferPages: false });
    const fonts = setupFonts(measureDoc);

    const layoutPlan = computeTableLayout(measureDoc, fonts, rawCols, athleteRowObjs);

    const doc = new PDFDocument({
        size: 'A4',
        layout: layoutPlan.layout,
        margin: layoutPlan.margin,
        bufferPages: true
    });

    res.setHeader('Content-Type', 'application/pdf');
    const finalFilename = filename || TimeService.generateReportFilename('StartList', category ? category.name : '', 'pdf', null, timeZone);
    setAttachmentHeader(res, finalFilename);
    doc.pipe(res);

    setupFonts(doc);

    let currentY = drawHeader(doc, fonts, 'Start Listesi', raceName, categoryName, metadata, config);

    const availableWidth = layoutPlan.availableWidth;
    const startX = layoutPlan.startX;
    const columns = layoutPlan.columns;
    const fontSize = layoutPlan.fontSize;

    const rowHeight = 19;
    const pageMaxY = doc.page.height - 40;

    function drawTableHeader(y) {
        doc.rect(startX, y, availableWidth, 20).fillAndStroke('#1e293b', '#1e293b');
        doc.font(fonts.bold).fontSize(fontSize).fillColor('#ffffff');

        columns.forEach(col => {
            const cellText = fitTextToWidth(doc, col.label, col.width - 6, fonts.bold, fontSize);
            doc.text(cellText, col.x + 3, y + 5, {
                width: col.width - 6,
                align: col.align,
                lineBreak: false,
                height: 20
            });
        });
        return y + 20;
    }

    currentY = drawTableHeader(currentY);

    athleteRowObjs.forEach((rowValues, idx) => {
        if (currentY + rowHeight > pageMaxY) {
            doc.addPage();
            currentY = drawHeader(doc, fonts, 'Start Listesi', raceName, categoryName, metadata, config);
            currentY = drawTableHeader(currentY);
        }

        const bgColor = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
        doc.rect(startX, currentY, availableWidth, rowHeight).fillAndStroke(bgColor, '#e2e8f0');

        doc.font(fonts.regular).fontSize(fontSize).fillColor('#0f172a');

        columns.forEach(col => {
            const rawVal = rowValues[col.key] || '-';
            const cellText = fitTextToWidth(doc, rawVal, col.width - 6, fonts.regular, fontSize);
            doc.text(cellText, col.x + 3, currentY + 5, {
                width: col.width - 6,
                align: col.align,
                lineBreak: false,
                height: rowHeight
            });
        });

        currentY += rowHeight;
    });

    if (athletes.length === 0) {
        doc.font(fonts.regular).fontSize(9.5).fillColor('#64748b')
           .text('Bu kategoride henüz sporcu bulunmuyor.', startX, currentY + 15, { align: 'center', width: availableWidth });
        currentY += 25;
    }

    drawSignatures(doc, fonts, config, currentY);
    addFooters(doc, fonts, timeZone, printTime);
    doc.end();
}

/**
 * Generate Dynamic PDF using client-configured columns and rows (Sporcular page export)
 */
export function generateDynamicPDF(res, { reportTitle, raceName, subtitle, metadata, config, columns: rawCols, rows, summary, categoryNote, filename, timeZone = null, printTime = null }) {
    const inputCols = (rawCols && rawCols.length > 0) ? rawCols : [
        { key: 'bib_number', label: 'Sırt No', minWidth: 34, align: 'center' },
        { key: 'first_name', label: 'Ad', minWidth: 60, align: 'left' },
        { key: 'last_name', label: 'Soyad', minWidth: 60, align: 'left' }
    ];

    const mappedCols = inputCols.map(c => {
        let align = c.align;
        if (!align) {
            if (['position', 'bib', 'bib_number', '_row', 'no', 'lap_count', 'laps_completed', 'laps', 'birth_year', 'chip_number', 'chip_id', 'lap_number', 'athlete_count', 'finisher_count'].includes(c.key)) {
                align = 'center';
            } else if (['elapsed_time', 'adjusted_time', 'time', 'gap', 'last_lap_time', 'split_time'].includes(c.key)) {
                align = 'right';
            } else {
                align = 'left';
            }
        }
        let minWidth = c.minWidth;
        if (!minWidth) {
            if (['no', '_row', 'position'].includes(c.key)) minWidth = 24;
            else if (['bib', 'bib_number'].includes(c.key)) minWidth = 34;
            else if (['birth_year', 'laps', 'laps_completed'].includes(c.key)) minWidth = 30;
            else if (['chip_number', 'chip_id'].includes(c.key)) minWidth = 38;
            else if (['start_time', 'time', 'elapsed_time', 'adjusted_time'].includes(c.key)) minWidth = 48;
            else if (['first_name', 'last_name', 'license', 'license_number'].includes(c.key)) minWidth = 55;
            else if (['team', 'category', 'category_name'].includes(c.key)) minWidth = 70;
            else minWidth = Math.max(30, (Number(c.width) || 60) * 0.45);
        }
        return {
            key: c.key,
            label: c.label || c.key,
            minWidth,
            align
        };
    });

    const measureDoc = new PDFDocument({ size: 'A4', bufferPages: false });
    const fonts = setupFonts(measureDoc);

    const layoutPlan = computeTableLayout(measureDoc, fonts, mappedCols, rows);

    const doc = new PDFDocument({
        size: 'A4',
        layout: layoutPlan.layout,
        margin: layoutPlan.margin,
        bufferPages: true
    });

    res.setHeader('Content-Type', 'application/pdf');
    setAttachmentHeader(res, filename || 'export.pdf');
    doc.pipe(res);

    setupFonts(doc);

    let currentY = drawHeader(doc, fonts, reportTitle || 'Rapor', raceName || 'Yarış', subtitle || '', metadata || {}, config);

    const availableWidth = layoutPlan.availableWidth;
    const startX = layoutPlan.startX;
    const columns = layoutPlan.columns;
    const fontSize = layoutPlan.fontSize;

    const rowHeight = 18;
    const pageMaxY = doc.page.height - 40;

    function drawTableHeader(y) {
        doc.rect(startX, y, availableWidth, 20).fillAndStroke('#1e293b', '#1e293b');
        doc.font(fonts.bold).fontSize(fontSize).fillColor('#ffffff');

        columns.forEach(col => {
            const headerText = fitTextToWidth(doc, col.label, col.width - 6, fonts.bold, fontSize);
            doc.text(headerText, col.x + 3, y + 5, {
                width: col.width - 6,
                align: col.align,
                lineBreak: false,
                height: 20
            });
        });
        return y + 20;
    }

    currentY = drawTableHeader(currentY);

    if (!rows || rows.length === 0) {
        doc.font(fonts.regular).fontSize(9.5).fillColor('#64748b')
           .text('Gösterilecek veri bulunmuyor.', startX, currentY + 15, { align: 'center', width: availableWidth });
        currentY += 25;
    } else {
        rows.forEach((r, idx) => {
            if (currentY + rowHeight > pageMaxY) {
                doc.addPage();
                currentY = drawHeader(doc, fonts, reportTitle || 'Rapor', raceName || 'Yarış', subtitle || '', metadata || {}, config);
                currentY = drawTableHeader(currentY);
            }

            const bgColor = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
            doc.rect(startX, currentY, availableWidth, rowHeight).fillAndStroke(bgColor, '#e2e8f0');

            doc.font(fonts.regular).fontSize(fontSize).fillColor('#0f172a');

            columns.forEach(col => {
                let val = displayValue(r[col.key]);
                const cellText = fitTextToWidth(doc, val, col.width - 6, fonts.regular, fontSize);
                if (cellText) {
                    doc.text(cellText, col.x + 3, currentY + 5, {
                        width: col.width - 6,
                        align: col.align,
                        lineBreak: false,
                        height: rowHeight
                    });
                }
            });

            currentY += rowHeight;
        });
    }

    if (summary) {
        currentY += 10;
        if (currentY + rowHeight > pageMaxY) {
            doc.addPage();
            currentY = drawHeader(doc, fonts, reportTitle || 'Rapor', raceName || 'Yarış', subtitle || '', metadata || {}, config);
            currentY = drawTableHeader(currentY);
            currentY += 10;
        }
        doc.rect(startX, currentY, availableWidth, rowHeight).fillAndStroke('#f8fafc', '#cbd5e1');
        doc.font(fonts.regular).fontSize(8.5).fillColor('#0f172a');
        doc.text(summary, startX + 8, currentY + 4, { width: availableWidth - 16, align: 'left', lineBreak: false });
        currentY += rowHeight;
    }

    if (categoryNote && categoryNote.trim()) {
        const noteText = categoryNote.trim();
        currentY += 12;
        if (currentY + 30 > pageMaxY) {
            doc.addPage();
            currentY = drawHeader(doc, fonts, reportTitle || 'Rapor', raceName || 'Yarış', subtitle || '', metadata || {}, config);
            currentY += 10;
        }
        doc.font(fonts.bold).fontSize(9).fillColor('#0f172a').text('Not:', startX, currentY);
        currentY = doc.y + 2;
        doc.font(fonts.regular).fontSize(8.5).fillColor('#334155').text(noteText, startX, currentY, { width: availableWidth, align: 'left' });
        currentY = doc.y + 10;
    }

    drawSignatures(doc, fonts, config, currentY);
    addFooters(doc, fonts, timeZone, printTime);
    doc.end();
}

/**
 * Generate Results PDF
 */
export function generateResultsPDF(res, data, config, categoryName, rankedEntries, timeZone = null, printTime = null, filename = null) {
    const raceName = config?.name || 'Yarış';
    let category = null;

    if (categoryName) {
        category = data.categories.find(c => c.name.toLowerCase() === categoryName.toLowerCase());
    }

    const isLapRace = config?.is_lap_race !== false;

    const leader = rankedEntries.find(e => (!e.status || e.status === 'finished' || !['dnf', 'dns', 'dq', 'otl', 'not_started'].includes(String(e.status).toLowerCase())) && e.adjusted_seconds > 0);
    let leaderSpeedStr = '-';
    if (leader && leader.adjusted_seconds > 0) {
        if (leader.avg_speed_str && leader.avg_speed_str !== '-' && leader.avg_speed_str !== '—') {
            leaderSpeedStr = leader.avg_speed_str;
        } else if (leader.avg_speed && leader.avg_speed !== '-' && leader.avg_speed !== '—') {
            leaderSpeedStr = String(leader.avg_speed).includes('km/h') ? leader.avg_speed : `${leader.avg_speed} km/h`;
        } else if (leader.avg_speed_kmh != null && !isNaN(leader.avg_speed_kmh) && Number(leader.avg_speed_kmh) > 0) {
            leaderSpeedStr = `${Number(leader.avg_speed_kmh).toFixed(2)} km/h`;
        }
    }

    const formatDistanceKm = (distKm) => {
        if (distKm == null || isNaN(distKm) || distKm <= 0) return '-';
        const num = Number(distKm);
        if (Number.isInteger(num)) return `${num} km`;
        const fixed = num.toFixed(2);
        return `${fixed.replace(/\.?0+$/, '')} km`;
    };

    let distStr = '-';
    if (isLapRace) {
        if (leader && (leader.completed_distance_km > 0 || leader.laps_completed > 0)) {
            let leaderDist = 0;
            if (leader.completed_distance_km > 0) {
                leaderDist = leader.completed_distance_km;
            } else if (category) {
                const lapDist = parseFloat(category.lap_distance_km || 0);
                if (category.first_lap_different && category.first_lap_distance_km) {
                    leaderDist = parseFloat(category.first_lap_distance_km) + Math.max(0, (leader.laps_completed || 1) - 1) * lapDist;
                } else {
                    leaderDist = (leader.laps_completed || 1) * lapDist;
                }
            }
            distStr = formatDistanceKm(leaderDist);
        } else if (category && (category.total_distance_km || category.distance_km)) {
            distStr = formatDistanceKm(parseFloat(category.total_distance_km || category.distance_km));
        } else if (config && (config.total_distance_km || config.race_distance_km)) {
            distStr = formatDistanceKm(parseFloat(config.total_distance_km || config.race_distance_km));
        }
    } else {
        const d = category ? parseFloat(category.total_distance_km || category.distance_km || 0) : parseFloat(config?.total_distance_km || config?.race_distance_km || 0);
        distStr = formatDistanceKm(d);
    }

    const metadata = {
        date: TimeService.formatDisplayDate(config?.race_date, timeZone),
        time: category?.start_time || config?.start_time || '--:--:--',
        distance: distStr,
        avg_speed: leaderSpeedStr || '-',
        is_lap_race: isLapRace
    };

    const isOverall = !categoryName;

    const rawCols = [
        { key: 'position', label: 'Sıra', minWidth: 26, align: 'center' },
        { key: 'bib', label: 'Sırt No', minWidth: 34, align: 'center' },
        { key: 'first_name', label: 'Ad', minWidth: isOverall ? 45 : 55, align: 'left' },
        { key: 'last_name', label: 'Soyad', minWidth: isOverall ? 45 : 55, align: 'left' },
        { key: 'license', label: 'Lisans No', minWidth: isOverall ? 45 : 55, align: 'left' },
        { key: 'team', label: 'Takım', minWidth: isOverall ? 55 : 70, align: 'left' },
        { key: 'birth_year', label: 'D.Yılı', minWidth: 28, align: 'center' }
    ];

    if (isOverall) {
        rawCols.push({ key: 'category', label: 'Kategori', minWidth: 48, align: 'left' });
    }

    if (config?.has_subcategories) {
        rawCols.push({ key: 'subcategory', label: 'Alt Kategori', minWidth: 45, align: 'left' });
    }

    if (isLapRace) {
        rawCols.push({ key: 'laps', label: 'Tur', minWidth: 24, align: 'center' });
    }

    rawCols.push(
        { key: 'time', label: 'Zaman', minWidth: 50, align: 'center' },
        { key: 'gap', label: 'Fark', minWidth: 45, align: 'center' },
        { key: 'avg_speed', label: 'Ort. Hız', minWidth: 42, align: 'center' }
    );

    const resultRowObjs = rankedEntries.map(e => formatResultForExport(e, config, category, data?.categories || [], isOverall));

    const measureDoc = new PDFDocument({ size: 'A4', bufferPages: false });
    const fonts = setupFonts(measureDoc);

    const layoutPlan = computeTableLayout(measureDoc, fonts, rawCols, resultRowObjs);

    const doc = new PDFDocument({
        size: 'A4',
        layout: layoutPlan.layout,
        margin: layoutPlan.margin,
        bufferPages: true
    });

    res.setHeader('Content-Type', 'application/pdf');
    const finalFilename = filename || TimeService.generateReportFilename('Results', categoryName, 'pdf', null, timeZone);
    setAttachmentHeader(res, finalFilename);
    doc.pipe(res);

    setupFonts(doc);

    let currentY = drawHeader(doc, fonts, 'Sonuçlar', raceName, categoryName || 'Genel Klasman', metadata, config);

    const availableWidth = layoutPlan.availableWidth;
    const startX = layoutPlan.startX;
    const columns = layoutPlan.columns;
    const fontSize = layoutPlan.fontSize;

    const rowHeight = 18;
    const pageMaxY = doc.page.height - 40;

    function drawTableHeader(y) {
        doc.rect(startX, y, availableWidth, 20).fillAndStroke('#1e293b', '#1e293b');
        doc.font(fonts.bold).fontSize(fontSize).fillColor('#ffffff');

        columns.forEach(col => {
            const headerText = fitTextToWidth(doc, col.label, col.width - 6, fonts.bold, fontSize);
            doc.text(headerText, col.x + 3, y + 5, {
                width: col.width - 6,
                align: col.align,
                lineBreak: false,
                height: 20
            });
        });
        return y + 20;
    }

    currentY = drawTableHeader(currentY);

    let finishedCount = 0;
    let dnfCount = 0;
    let dnsCount = 0;
    let dqCount = 0;
    let otlCount = 0;

    rankedEntries.forEach((e, idx) => {
        const s = String(e.status || '').toLowerCase();
        if (s === 'dns' || s === 'not_started') {
            dnsCount++;
        } else if (s === 'dnf') {
            dnfCount++;
        } else if (s === 'dq') {
            dqCount++;
        } else if (s === 'otl') {
            otlCount++;
        } else {
            const hasValidRank = (typeof e.position === 'number' && e.position > 0) || (typeof e.position === 'string' && !isNaN(parseInt(e.position, 10)) && parseInt(e.position, 10) > 0);
            const hasValidFinishTime = (typeof e.adjusted_seconds === 'number' && e.adjusted_seconds > 0) || (e.adjusted_time && e.adjusted_time !== '-' && e.adjusted_time !== '');
            const isIncompleteLap = (e.gap && typeof e.gap === 'string' && /-\s*\d+\s*Lap/i.test(e.gap)) || (typeof e.laps_completed === 'number' && e.laps_completed > 0 && isLapRace);

            if (hasValidRank && (hasValidFinishTime || isIncompleteLap)) {
                finishedCount++;
            }
        }

        if (currentY + rowHeight > pageMaxY) {
            doc.addPage();
            currentY = drawHeader(doc, fonts, 'Sonuçlar', raceName, categoryName || 'Genel Klasman', metadata, config);
            currentY = drawTableHeader(currentY);
        }

        const bgColor = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
        doc.rect(startX, currentY, availableWidth, rowHeight).fillAndStroke(bgColor, '#e2e8f0');

        doc.font(fonts.regular).fontSize(fontSize).fillColor('#0f172a');

        const rowValues = resultRowObjs[idx];

        columns.forEach(col => {
            const rawVal = rowValues ? rowValues[col.key] : '';
            const cellText = fitTextToWidth(doc, rawVal, col.width - 6, fonts.regular, fontSize);
            if (cellText) {
                doc.text(cellText, col.x + 3, currentY + 5, {
                    width: col.width - 6,
                    align: col.align,
                    lineBreak: false,
                    height: rowHeight
                });
            }
        });

        currentY += rowHeight;
    });

    if (rankedEntries.length === 0) {
        doc.font(fonts.regular).fontSize(9.5).fillColor('#64748b')
           .text('Bu kategoride henüz sonuç bulunmuyor.', startX, currentY + 15, { align: 'center', width: availableWidth });
        currentY += 25;
    }

    // Single compact summary row
    const totalCount = rankedEntries.length;
    currentY += 14;

    if (currentY + rowHeight > pageMaxY) {
        doc.addPage();
        currentY = drawHeader(doc, fonts, 'Sonuçlar', raceName, categoryName || 'Genel Klasman', metadata, config);
        currentY = drawTableHeader(currentY);
        currentY += 14;
    }

    let summaryText = `Toplam: ${totalCount}    Bitiren: ${finishedCount}    DNF: ${dnfCount}    DNS: ${dnsCount}    DQ: ${dqCount}`;
    if (otlCount > 0) summaryText += `    OTL: ${otlCount}`;
    doc.rect(startX, currentY, availableWidth, rowHeight).fillAndStroke('#f8fafc', '#cbd5e1');
    doc.font(fonts.regular).fontSize(8.5).fillColor('#0f172a');
    doc.text(summaryText, startX + 8, currentY + 4, { width: availableWidth - 16, align: 'left', lineBreak: false });
    currentY += rowHeight;

    if (category && category.notes && category.notes.trim()) {
        const noteText = category.notes.trim();
        currentY += 12;
        if (currentY + 30 > pageMaxY) {
            doc.addPage();
            currentY = drawHeader(doc, fonts, 'Sonuçlar', raceName, categoryName || 'Genel Klasman', metadata, config);
            currentY += 10;
        }
        doc.font(fonts.bold).fontSize(9).fillColor('#0f172a').text('Not:', startX, currentY);
        currentY = doc.y + 2;
        doc.font(fonts.regular).fontSize(8.5).fillColor('#334155').text(noteText, startX, currentY, { width: availableWidth, align: 'left' });
        currentY = doc.y + 10;
    }

    drawSignatures(doc, fonts, config, currentY);
    addFooters(doc, fonts, timeZone, printTime);
    doc.end();
}

/**
 * Generate Dynamic Excel using client-configured or dynamic columns and rows
 */
export function generateDynamicExcel(res, { reportTitle, raceName, subtitle, metadata, config, columns: rawCols, rows, summary, categoryNote, filename }) {
    const inputCols = (rawCols && rawCols.length > 0) ? rawCols : [
        { key: 'bib_number', label: 'Sırt No' },
        { key: 'first_name', label: 'Ad' },
        { key: 'last_name', label: 'Soyad' }
    ];

    const effectiveRaceName = (raceName && raceName !== 'Yarış') ? raceName : (config?.name || config?.race_name || raceName || 'Yarış');
    const titleRow1 = [effectiveRaceName];
    const titleRow2 = [subtitle ? `${subtitle} – ${config?.race_type || 'Yol Yarışı'}` : (config?.race_type || 'Yol Yarışı')];
    const titleRow3 = [reportTitle || 'Rapor'];

    const speedVal = (metadata?.avg_speed && metadata.avg_speed !== '—' && metadata.avg_speed !== '-') ? metadata.avg_speed : '-';
    const infoRow = [
        'Tarih:', metadata?.date || '-',
        'Saat:', metadata?.time || '--:--:--',
        'Mesafe:', metadata?.distance || '-',
        'Ort.Hız:', speedVal
    ];

    const tableHeaders = inputCols.map(c => c.label || c.key);

    const sheetRows = [
        titleRow1,
        titleRow2,
        titleRow3,
        infoRow,
        [],
        tableHeaders
    ];

    if (rows && rows.length > 0) {
        rows.forEach(r => {
            const rowData = inputCols.map(c => {
                const val = r[c.key];
                return displayValue(val);
            });
            sheetRows.push(rowData);
        });
    }

    if (summary) {
        sheetRows.push([]);
        sheetRows.push([summary]);
    }

    if (categoryNote && categoryNote.trim()) {
        sheetRows.push([]);
        sheetRows.push(['Not:']);
        sheetRows.push([categoryNote.trim()]);
    }

    const ws = XLSX.utils.aoa_to_sheet(sheetRows);

    ws['!cols'] = inputCols.map(col => {
        let maxLen = String(col.label || col.key || '').length;
        if (rows && rows.length > 0) {
            rows.forEach(r => {
                const val = r[col.key];
                if (val != null && val !== '') {
                    const l = String(val).length;
                    if (l > maxLen) maxLen = l;
                }
            });
        }
        let minW = 12;
        const k = String(col.key || '').toLowerCase();
        if (['pos', 'position', 'sira', '_row', 'no', 'log_no'].includes(k)) minW = 8;
        else if (['bib', 'bib_number', 'no'].includes(k)) minW = 10;
        else if (['tur', 'laps', 'laps_completed', 'lap_count', 'lap_number'].includes(k)) minW = 8;
        else if (['birth_year', 'd_yili'].includes(k)) minW = 8;
        else if (['zaman', 'time', 'adjusted_time', 'elapsed_time', 'start_time', 'passage_time', 'athlete_start_time', 'raw_time', 'corrected_time', 'net_time', 'lap_time', 'total_time'].includes(k)) minW = 14;
        else if (['fark', 'gap'].includes(k)) minW = 14;
        else if (['ort_hiz', 'avg_speed', 'speed'].includes(k)) minW = 12;
        else if (['status_label', 'durum', 'source', 'kaynak'].includes(k)) minW = 12;
        else if (['team', 'takim'].includes(k)) minW = 18;
        else if (['license', 'license_number', 'lisans'].includes(k)) minW = 15;
        else if (['first_name', 'ad', 'last_name', 'soyad'].includes(k)) minW = 14;
        else if (['category', 'category_name', 'subcategory', 'subcategory_name'].includes(k)) minW = 16;
        return { wch: Math.max(minW, maxLen + 3) };
    });

    ws['!pageSetup'] = { orientation: 'portrait' };
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, (reportTitle || 'Rapor').slice(0, 31));
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    setAttachmentHeader(res, filename || 'export.xlsx');
    res.send(buf);
}

/**
 * Generate Podium PDF
 */
export function generatePodiumPDF(res, { raceName, subtitle, config, categoriesData, filename, timeZone = null, printTime = null }) {
    const measureDoc = new PDFDocument({ size: 'A4', bufferPages: false });
    const fonts = setupFonts(measureDoc);

    const rawPodiumCols = [
        { key: 'pos', label: 'Sıra', minWidth: 30, align: 'center' },
        { key: 'bib', label: 'Sırt No', minWidth: 38, align: 'center' },
        { key: 'first_name', label: 'Ad', minWidth: 65, align: 'left' },
        { key: 'last_name', label: 'Soyad', minWidth: 65, align: 'left' },
        { key: 'license', label: 'Lisans No', minWidth: 60, align: 'left' },
        { key: 'team', label: 'Takım', minWidth: 80, align: 'left' },
        { key: 'time', label: 'Zaman', minWidth: 45, align: 'right' },
        { key: 'gap', label: 'Fark', minWidth: 38, align: 'right' }
    ];

    const allPodiumAthletes = (categoriesData || []).flatMap(c => (c.athletes || []).map((r, idx) => ({
        pos: String(r.position || (idx + 1)),
        bib: String(r.bib_number != null ? r.bib_number : '-'),
        first_name: r.first_name || '-',
        last_name: r.last_name || '-',
        license: r.license_number || '-',
        team: r.team || '-',
        time: r.adjusted_time || '-',
        gap: r.gap || '-'
    })));

    const layoutPlan = computeTableLayout(measureDoc, fonts, rawPodiumCols, allPodiumAthletes);

    const doc = new PDFDocument({
        size: 'A4',
        layout: layoutPlan.layout,
        margin: layoutPlan.margin,
        bufferPages: true
    });

    res.setHeader('Content-Type', 'application/pdf');
    setAttachmentHeader(res, filename || 'podium.pdf');
    doc.pipe(res);

    setupFonts(doc);

    const startX = layoutPlan.startX;
    const availableWidth = layoutPlan.availableWidth;
    const pageMaxY = doc.page.height - 45;
    const cols = layoutPlan.columns;
    const fontSize = layoutPlan.fontSize;

    function drawPodiumHeader() {
        let currentY = 25;
        const logoMaxW = 120;
        const logoMaxH = 50;

        // Left Logo
        const leftLogoData = config?.logo_left;
        const leftLogoBuf = getLogoBuffer(leftLogoData);
        if (leftLogoBuf) {
            try {
                doc.image(leftLogoBuf, startX, currentY, {
                    fit: [logoMaxW, logoMaxH],
                    align: 'left',
                    valign: 'center'
                });
            } catch (e) {}
        }

        // Right Logo
        const rightLogoData = config?.logo_right;
        const rightLogoBuf = getLogoBuffer(rightLogoData);
        if (rightLogoBuf) {
            try {
                doc.image(rightLogoBuf, startX + availableWidth - logoMaxW, currentY, {
                    fit: [logoMaxW, logoMaxH],
                    align: 'right',
                    valign: 'center'
                });
            } catch (e) {}
        }

        // Center Title Block
        const centerStartX = startX + logoMaxW;
        const centerWidth = availableWidth - (logoMaxW * 2);

        const effectiveRaceName = (raceName && raceName !== 'Yarış') ? raceName : (config?.name || config?.race_name || 'YARIŞ');
        const raceNameUpper = toHeaderUppercase(effectiveRaceName);

        doc.font(fonts.bold).fontSize(14).fillColor('#000000')
           .text(raceNameUpper, centerStartX, currentY + 2, { width: centerWidth, align: 'center', lineBreak: false });

        doc.font(fonts.bold).fontSize(14).fillColor('#000000')
           .text('PODYUM', centerStartX, currentY + 20, { width: centerWidth, align: 'center', lineBreak: false });

        currentY = Math.max(currentY + 44, 76);
        doc.moveTo(startX, currentY).lineTo(startX + availableWidth, currentY).strokeColor('#e2e8f0').lineWidth(1).stroke();
        return currentY + 16;
    }

    let currentY = drawPodiumHeader();
    const rowHeight = 18;

    (categoriesData || []).forEach((catData, catIdx) => {
        const subcatName = catData.subcategoryName || null;
        const mainCatName = catData.mainCategoryName || catData.categoryName || 'Kategori';
        const athletes = catData.athletes || [];
        const hasSub = Boolean(subcatName);
        const headerHeight = hasSub ? 34 : 20;
        const blockHeight = 24 + headerHeight + 18 + Math.max(1, athletes.length) * rowHeight + 16;

        if (currentY + blockHeight > pageMaxY && catIdx > 0) {
            doc.addPage();
            currentY = drawPodiumHeader();
        }

        // Category Name (and Subcategory if present)
        // Main Category must use EXACT same font size (14), font weight (bold), text color (#000000) as Race Title
        if (hasSub) {
            doc.font(fonts.bold).fontSize(14).fillColor('#000000');
            doc.text(toHeaderUppercase(mainCatName), startX, currentY, { width: availableWidth, align: 'left', lineBreak: false });
            currentY += 18;
            doc.font(fonts.bold).fontSize(10).fillColor('#1d4ed8');
            doc.text(subcatName, startX, currentY, { width: availableWidth, align: 'left', lineBreak: false });
            currentY += 16;
        } else {
            doc.font(fonts.bold).fontSize(14).fillColor('#000000');
            doc.text(toHeaderUppercase(mainCatName), startX, currentY, { width: availableWidth, align: 'left', lineBreak: false });
            currentY += 20;
        }

        // Table Header
        doc.rect(startX, currentY, availableWidth, 18).fillAndStroke('#1e293b', '#1e293b');
        doc.font(fonts.bold).fontSize(fontSize).fillColor('#ffffff');
        cols.forEach(col => {
            const headerText = fitTextToWidth(doc, col.label, col.width - 6, fonts.bold, fontSize);
            doc.text(headerText, col.x + 3, currentY + 5, { width: col.width - 6, align: col.align, lineBreak: false, height: 18 });
        });
        currentY += 18;

        if (athletes.length === 0) {
            doc.rect(startX, currentY, availableWidth, 22).fillAndStroke('#f8fafc', '#e2e8f0');
            doc.font(fonts.regular).fontSize(8.5).fillColor('#64748b')
               .text('Podium için sonuç bulunamadı.', startX + 10, currentY + 6, { width: availableWidth - 20, align: 'left', lineBreak: false });
            currentY += 22 + 16;
        } else {
            athletes.forEach((r, idx) => {
                const posNum = idx + 1;
                const bgColor = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
                doc.rect(startX, currentY, availableWidth, rowHeight).fillAndStroke(bgColor, '#e2e8f0');

                // Rank badge / text
                doc.font(fonts.bold).fontSize(fontSize + 0.5);
                if (posNum === 1) doc.fillColor('#ca8a04');
                else if (posNum === 2) doc.fillColor('#475569');
                else if (posNum === 3) doc.fillColor('#b45309');
                else doc.fillColor('#0f172a');
                doc.text(String(posNum), cols[0].x, currentY + 5, { width: cols[0].width, align: 'center', lineBreak: false });

                doc.font(fonts.regular).fontSize(fontSize).fillColor('#0f172a');
                doc.text(String(r.bib_number != null ? r.bib_number : '-'), cols[1].x, currentY + 5, { width: cols[1].width, align: 'center', lineBreak: false });
                
                const fnText = fitTextToWidth(doc, r.first_name || '-', cols[2].width - 6, fonts.regular, fontSize);
                doc.text(fnText, cols[2].x + 3, currentY + 5, { width: cols[2].width - 6, align: 'left', lineBreak: false });
                
                doc.font(fonts.bold).fontSize(fontSize).fillColor('#0f172a');
                const lnText = fitTextToWidth(doc, r.last_name || '-', cols[3].width - 6, fonts.bold, fontSize);
                doc.text(lnText, cols[3].x + 3, currentY + 5, { width: cols[3].width - 6, align: 'left', lineBreak: false });
                
                doc.font(fonts.regular).fontSize(fontSize - 0.5).fillColor('#64748b');
                const licText = fitTextToWidth(doc, r.license_number || '-', cols[4].width - 6, fonts.regular, fontSize - 0.5);
                doc.text(licText, cols[4].x + 3, currentY + 5, { width: cols[4].width - 6, align: 'left', lineBreak: false });
                
                doc.font(fonts.regular).fontSize(fontSize).fillColor('#0f172a');
                const teamText = fitTextToWidth(doc, r.team || '-', cols[5].width - 6, fonts.regular, fontSize);
                doc.text(teamText, cols[5].x + 3, currentY + 5, { width: cols[5].width - 6, align: 'left', lineBreak: false });
                
                doc.font(fonts.bold).fontSize(fontSize).fillColor('#0f172a');
                const timeText = fitTextToWidth(doc, r.adjusted_time || '-', cols[6].width - 4, fonts.bold, fontSize);
                doc.text(timeText, cols[6].x + 2, currentY + 5, { width: cols[6].width - 4, align: 'right', lineBreak: false });
                
                doc.font(fonts.regular).fontSize(fontSize - 0.5).fillColor('#64748b');
                const gapText = fitTextToWidth(doc, r.gap || '-', cols[7].width - 4, fonts.regular, fontSize - 0.5);
                doc.text(gapText, cols[7].x + 2, currentY + 5, { width: cols[7].width - 4, align: 'right', lineBreak: false });

                currentY += rowHeight;
            });
            currentY += 16;
        }
    });

    addFooters(doc, fonts, timeZone, printTime, true);
    doc.end();
}

/**
 * Internal PDF Unicode Self-Test generator (Requirement #17)
 */
export function generateUnicodeTestPDF(res) {
    const doc = new PDFDocument({
        size: 'A4',
        margin: 36,
        bufferPages: true
    });

    const fonts = setupFonts(doc);

    if (res && typeof res.setHeader === 'function') {
        res.setHeader('Content-Type', 'application/pdf');
        setAttachmentHeader(res, 'unicode_test.pdf');
        doc.pipe(res);
    }

    const availableWidth = doc.page.width - 72;
    let currentY = 40;

    doc.font(fonts.bold).fontSize(16).fillColor('#0f172a')
       .text('Türkçe Karakter Testi', 36, currentY, { align: 'center', width: availableWidth });
    currentY += 28;

    doc.font(fonts.regular).fontSize(11).fillColor('#475569')
       .text('Unicode & TrueType Font Embedding Verification', 36, currentY, { align: 'center', width: availableWidth });
    currentY += 24;

    doc.moveTo(36, currentY).lineTo(36 + availableWidth, currentY).strokeColor('#cbd5e1').lineWidth(1).stroke();
    currentY += 16;

    const testItems = [
        { label: 'Tüm Büyük/Küçük Türkçe Harfler:', value: 'ÇĞİÖŞÜ çğıöşü' },
        { label: 'Örnek Yarış Başlığı (Büyük Harf):', value: 'DAĞ BİSİKLETİ TÜRKİYE ŞAMPİYONASI' },
        { label: 'Deneme Yarışı Test Metni:', value: 'DENEME YARIŞI' },
        { label: 'Kategori:', value: 'Elit Erkek / Elit Kadın / Genç Erkekler' },
        { label: 'Sporcu Ad Soyad:', value: 'Çağrı Çelik' },
        { label: 'Kulüp / Takım:', value: 'Muğla Büyükşehir Belediyesi Spor Kulübü' },
        { label: 'Resmi Görevli / Hakem:', value: 'Yarış Komiseri - Finiş Hakemi' },
        { label: 'Özel Karakterler & Noktalama:', value: 'İı Şş Ğğ Çç Öö Üü — – " " \' \' ( ) / % №' }
    ];

    testItems.forEach((item, idx) => {
        const rowBg = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
        doc.rect(36, currentY, availableWidth, 24).fillAndStroke(rowBg, '#e2e8f0');

        doc.font(fonts.bold).fontSize(9.5).fillColor('#1e293b')
           .text(item.label, 44, currentY + 6, { width: 200, align: 'left', lineBreak: false });

        doc.font(fonts.regular).fontSize(10).fillColor('#0f172a')
           .text(item.value, 250, currentY + 6, { width: availableWidth - 220, align: 'left', lineBreak: false });

        currentY += 24;
    });

    currentY += 20;
    const fontInfo = getFontPaths();
    doc.font(fonts.regular).fontSize(8.5).fillColor('#64748b')
       .text(`Kullanılan Fontlar: Regular: ${fontInfo?.regular || 'Helvetica'} | Bold: ${fontInfo?.bold || 'Helvetica-Bold'}`, 36, currentY, { width: availableWidth, align: 'center' });

    addFooters(doc, fonts, null, null, true);
    doc.end();
    return doc;
}

