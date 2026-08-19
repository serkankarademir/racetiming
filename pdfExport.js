import PDFDocument from 'pdfkit';
import fs from 'fs';
import * as XLSX from 'xlsx';
import { TimeService } from './timeService.js';

export function setAttachmentHeader(res, filename) {
    if (!filename) filename = 'export.pdf';
    const encoded = encodeURIComponent(filename).replace(/['()]/g, escape).replace(/\*/g, '%2A');
    const safeAscii = filename.replace(/[^\x20-\x7E]/g, '_');
    res.setHeader('Content-Disposition', `attachment; filename="${safeAscii}"; filename*=UTF-8''${encoded}`);
}

const regularFontPath = '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf';
const boldFontPath = '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf';

function setupFonts(doc) {
    if (fs.existsSync(regularFontPath) && fs.existsSync(boldFontPath)) {
        doc.registerFont('AppFont', regularFontPath);
        doc.registerFont('AppFontBold', boldFontPath);
        return { regular: 'AppFont', bold: 'AppFontBold' };
    }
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

function drawHeader(doc, fonts, reportTitle, raceName, categoryName, metadata, config) {
    const startX = 36;
    const availableWidth = doc.page.width - 72;
    let currentY = 25;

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

    const metaItems = [
        `Tarih: ${metadata.date || '-'}`,
        `Saat: ${metadata.time || '-'}`,
        `Mesafe: ${metadata.distance || '-'}`
    ];

    if (metadata.show_avg_speed !== false) {
        const avgSpeedVal = metadata.avg_speed || metadata.winner_speed || '—';
        const finalAvgSpeed = (avgSpeedVal && avgSpeedVal !== '-') ? avgSpeedVal : '—';
        metaItems.push(`Ort. Hız: ${finalAvgSpeed}`);
    } else if (metadata.is_lap_race && metadata.laps) {
        metaItems.push(`Tur: ${metadata.laps}`);
    }

    const colWidth = availableWidth / metaItems.length;
    metaItems.forEach((item, idx) => {
        doc.text(item, startX + (idx * colWidth), metaY, { width: colWidth, align: 'center', lineBreak: false });
    });

    currentY += 26;
    return currentY;
}

function addFooters(doc, fonts, timeZone = null, printTime = null) {
    const pages = doc.bufferedPageRange();
    const printTimeStr = (printTime && typeof printTime === 'string' && printTime.trim())
        ? printTime.trim()
        : TimeService.formatDateTimeStr(null, timeZone);

    for (let i = 0; i < pages.count; i++) {
        doc.switchToPage(i);
        const oldBottomMargin = doc.page.margins.bottom;
        doc.page.margins.bottom = 0;
        const footerY = doc.page.height - 25;

        doc.font(fonts.regular).fontSize(8).fillColor('#64748b');
        doc.text(printTimeStr, 36, footerY, { align: 'left', lineBreak: false });
        doc.text(`Sayfa ${i + 1} / ${pages.count}`, doc.page.width - 200 - 36, footerY, { width: 200, align: 'right', lineBreak: false });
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
    const pageMargin = 36;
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
 * Compute intelligent automatic column widths based on maximum content length
 * so that no cell content ever wraps to a second line.
 */
function computeDynamicColumnWidths(doc, fonts, rawColumns, rows, availableWidth, baseFontSize = 8) {
    const startX = 36;
    const colStats = rawColumns.map(col => {
        let maxTextW = doc.font(fonts.bold).fontSize(baseFontSize).widthOfString(String(col.label || col.key || ''));
        if (rows && rows.length > 0) {
            rows.forEach(r => {
                const val = r[col.key];
                if (val != null && val !== '') {
                    const textW = doc.font(fonts.regular).fontSize(baseFontSize).widthOfString(String(val));
                    if (textW > maxTextW) maxTextW = textW;
                }
            });
        }
        const minW = col.minWidth || 24;
        const desiredW = Math.max(minW, maxTextW + 8);
        return {
            ...col,
            desiredW
        };
    });

    const totalDesired = colStats.reduce((sum, c) => sum + c.desiredW, 0);

    let currentX = startX;
    const finalColumns = colStats.map(c => {
        const width = (c.desiredW / totalDesired) * availableWidth;
        const colObj = {
            ...c,
            width,
            x: currentX
        };
        currentX += width;
        return colObj;
    });

    return finalColumns;
}

/**
 * Generate Start List PDF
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

    const doc = new PDFDocument({ size: 'A4', layout: 'portrait', margin: 36, bufferPages: true });

    res.setHeader('Content-Type', 'application/pdf');
    const finalFilename = filename || TimeService.generateReportFilename('StartList', category ? category.name : '', 'pdf', null, timeZone);
    setAttachmentHeader(res, finalFilename);

    doc.pipe(res);
    const fonts = setupFonts(doc);

    let currentY = drawHeader(doc, fonts, 'Start Listesi', raceName, categoryName, metadata, config);

    const availableWidth = doc.page.width - 72;
    const startX = 36;

    const rawCols = [
        { key: 'no', label: 'No.', minWidth: 20, align: 'center' },
        { key: 'bib', label: 'Sırt No', minWidth: 32, align: 'center' },
        { key: 'first_name', label: 'Ad', minWidth: 50, align: 'left' },
        { key: 'last_name', label: 'Soyad', minWidth: 50, align: 'left' },
        { key: 'license', label: 'Lisans No', minWidth: 50, align: 'left' },
        { key: 'team', label: 'Takım', minWidth: 65, align: 'left' },
        { key: 'birth_year', label: 'D.Yılı', minWidth: 28, align: 'center' },
        { key: 'chip_no', label: 'Çip No', minWidth: 30, align: 'center' },
        { key: 'chip_id', label: 'Çip ID', minWidth: 40, align: 'center' },
        { key: 'start_time', label: 'Start Saati', minWidth: 45, align: 'center' }
    ];

    const athleteRowObjs = athletes.map((a, idx) => {
        const cat = data.categories.find(c => c.id === a.category_id);
        return {
            no: String(idx + 1),
            bib: String(a.bib_number || '-'),
            first_name: a.first_name || '-',
            last_name: a.last_name || '-',
            license: a.license_number || '-',
            team: a.team || '-',
            birth_year: String(a.birth_year || '-'),
            chip_no: a.chip_number || '-',
            chip_id: a.chip_id || '-',
            start_time: a.start_time || (cat ? cat.start_time : null) || '-'
        };
    });

    const columns = computeDynamicColumnWidths(doc, fonts, rawCols, athleteRowObjs, availableWidth, 8);

    const rowHeight = 20;
    const pageMaxY = doc.page.height - 40;

    function drawTableHeader(y) {
        doc.rect(startX, y, availableWidth, 20).fillAndStroke('#1e293b', '#1e293b');
        doc.font(fonts.bold).fontSize(8).fillColor('#ffffff');

        columns.forEach(col => {
            doc.text(col.label, col.x + 2, y + 5, { width: col.width - 4, align: col.align, lineBreak: false, ellipsis: true });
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

        doc.font(fonts.regular).fontSize(8).fillColor('#0f172a');

        columns.forEach(col => {
            const val = rowValues[col.key] || '-';
            doc.text(val, col.x + 2, currentY + 5, { width: col.width - 4, align: col.align, lineBreak: false, ellipsis: true });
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
 * Generate Results PDF
 */
export function generateResultsPDF(res, data, config, categoryName, rankedEntries, timeZone = null, printTime = null, filename = null) {
    const raceName = config?.name || 'Yarış';
    let category = null;

    if (categoryName) {
        category = data.categories.find(c => c.name.toLowerCase() === categoryName.toLowerCase());
    }

    const isLapRace = config?.is_lap_race !== false;

    const winner = rankedEntries.find(e => e.status === 'finished' && e.adjusted_seconds > 0);
    let winnerSpeedStr = '—';
    if (winner && winner.adjusted_seconds > 0) {
        let winDist = winner.completed_distance_km || winner.category_total_distance_km || 0;
        if (!winDist && category && category.total_distance_km) {
            winDist = category.total_distance_km;
        }
        if (winDist > 0) {
            const spd = winDist / (winner.adjusted_seconds / 3600);
            winnerSpeedStr = `${spd.toFixed(2)} km/h`;
        }
    }

    const distStr = getDistanceText(category, data.categories, isLapRace);

    const metadata = {
        date: TimeService.formatDisplayDate(config?.race_date, timeZone),
        time: category?.start_time || '--:--:--',
        distance: distStr,
        avg_speed: winnerSpeedStr,
        is_lap_race: isLapRace
    };

    const doc = new PDFDocument({ size: 'A4', layout: 'portrait', margin: 36, bufferPages: true });

    res.setHeader('Content-Type', 'application/pdf');
    const finalFilename = filename || TimeService.generateReportFilename('Results', categoryName, 'pdf', null, timeZone);
    setAttachmentHeader(res, finalFilename);

    doc.pipe(res);
    const fonts = setupFonts(doc);

    let currentY = drawHeader(doc, fonts, 'Sonuçlar', raceName, categoryName || 'Genel Klasman', metadata, config);

    const isOverall = !categoryName;
    const availableWidth = doc.page.width - 72;
    const startX = 36;

    const rawCols = [
        { key: 'position', label: 'Sıra', minWidth: 26, align: 'center' },
        { key: 'bib', label: 'Sırt No', minWidth: 32, align: 'center' },
        { key: 'first_name', label: 'Ad', minWidth: isOverall ? 45 : 55, align: 'left' },
        { key: 'last_name', label: 'Soyad', minWidth: isOverall ? 45 : 55, align: 'left' },
        { key: 'license', label: 'Lisans No', minWidth: isOverall ? 45 : 55, align: 'left' },
        { key: 'team', label: 'Takım', minWidth: isOverall ? 55 : 70, align: 'left' },
        { key: 'birth_year', label: 'D.Yılı', minWidth: 28, align: 'center' }
    ];

    if (isOverall) {
        rawCols.push({ key: 'category', label: 'Kategori', minWidth: 48, align: 'left' });
    }

    if (isLapRace) {
        rawCols.push({ key: 'laps', label: 'Tur', minWidth: 22, align: 'center' });
    }

    rawCols.push(
        { key: 'time', label: 'Zaman', minWidth: 50, align: 'center' },
        { key: 'gap', label: 'Fark', minWidth: 45, align: 'center' },
        { key: 'avg_speed', label: 'Ort. Hız', minWidth: 42, align: 'center' }
    );

    const resultRowObjs = rankedEntries.map(e => ({
        position: String(e.position || '-'),
        bib: String(e.bib_number || '-'),
        first_name: e.first_name || '-',
        last_name: e.last_name || '-',
        license: e.license_number || '-',
        team: e.team || '-',
        birth_year: String(e.birth_year || '-'),
        category: e.category_name || '-',
        laps: isLapRace ? String(e.laps_completed ?? '-') : '-',
        time: e.adjusted_time || '-',
        gap: e.gap || '-',
        avg_speed: (e.adjusted_seconds > 0 && e.avg_speed_kmh != null) ? Number(e.avg_speed_kmh).toFixed(2) : (e.avg_speed || '-')
    }));

    const columns = computeDynamicColumnWidths(doc, fonts, rawCols, resultRowObjs, availableWidth, 8);

    const rowHeight = 18;
    const pageMaxY = doc.page.height - 40;

    function drawTableHeader(y) {
        doc.rect(startX, y, availableWidth, 20).fillAndStroke('#1e293b', '#1e293b');
        doc.font(fonts.bold).fontSize(8).fillColor('#ffffff');

        columns.forEach(col => {
            doc.text(col.label, col.x + 2, y + 5, { width: col.width - 4, align: col.align, lineBreak: false, ellipsis: true });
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
        if (e.status === 'dns') {
            dnsCount++;
        } else if (e.status === 'dnf') {
            dnfCount++;
        } else if (e.status === 'dq') {
            dqCount++;
        } else if (e.status === 'otl') {
            otlCount++;
        } else {
            finishedCount++;
        }

        if (currentY + rowHeight > pageMaxY) {
            doc.addPage();
            currentY = drawHeader(doc, fonts, 'Sonuçlar', raceName, categoryName || 'Genel Klasman', metadata, config);
            currentY = drawTableHeader(currentY);
        }

        const bgColor = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
        doc.rect(startX, currentY, availableWidth, rowHeight).fillAndStroke(bgColor, '#e2e8f0');

        doc.font(fonts.regular).fontSize(8).fillColor('#0f172a');

        const rowValues = resultRowObjs[idx];

        columns.forEach(col => {
            const val = rowValues[col.key] || '-';
            doc.text(val, col.x + 2, currentY + 5, { width: col.width - 4, align: col.align, lineBreak: false, ellipsis: true });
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

    let summaryText = `Total: ${totalCount}    Finished: ${finishedCount}    DNF: ${dnfCount}    DNS: ${dnsCount}    DQ: ${dqCount}`;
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
 * Generate Dynamic PDF using client-configured or dynamic columns and rows
 */
export function generateDynamicPDF(res, { reportTitle, raceName, subtitle, metadata, config, columns: rawCols, rows, summary, categoryNote, filename, timeZone = null, printTime = null }) {
    const doc = new PDFDocument({ size: 'A4', layout: 'portrait', margin: 36, bufferPages: true });

    res.setHeader('Content-Type', 'application/pdf');
    setAttachmentHeader(res, filename || 'export.pdf');
    doc.pipe(res);

    const fonts = setupFonts(doc);
    let currentY = drawHeader(doc, fonts, reportTitle || 'Rapor', raceName || 'Yarış', subtitle || '', metadata || {}, config);

    const availableWidth = doc.page.width - 72;
    const startX = 36;

    const inputCols = (rawCols && rawCols.length > 0) ? rawCols : [
        { key: 'bib_number', label: 'Numara', minWidth: 32, align: 'center' },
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
        return {
            key: c.key,
            label: c.label || c.key,
            minWidth: c.minWidth || Math.max(24, (Number(c.width) || 60) * 0.4),
            align
        };
    });

    const columns = computeDynamicColumnWidths(doc, fonts, mappedCols, rows, availableWidth, 8);

    const rowHeight = 18;
    const pageMaxY = doc.page.height - 40;

    function drawTableHeader(y) {
        doc.rect(startX, y, availableWidth, 20).fillAndStroke('#1e293b', '#1e293b');
        doc.font(fonts.bold).fontSize(8).fillColor('#ffffff');

        columns.forEach(col => {
            doc.text(col.label, col.x + 2, y + 5, { width: col.width - 4, align: col.align, lineBreak: false, ellipsis: true });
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

            doc.font(fonts.regular).fontSize(8).fillColor('#0f172a');

            columns.forEach(col => {
                let val = r[col.key];
                if (val == null || val === '') val = '-';
                doc.text(String(val), col.x + 2, currentY + 5, { width: col.width - 4, align: col.align, lineBreak: false, ellipsis: true });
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
 * Generate Dynamic Excel using client-configured or dynamic columns and rows
 */
export function generateDynamicExcel(res, { reportTitle, raceName, subtitle, metadata, config, columns: rawCols, rows, summary, categoryNote, filename }) {
    const inputCols = (rawCols && rawCols.length > 0) ? rawCols : [
        { key: 'bib_number', label: 'Numara' },
        { key: 'first_name', label: 'Ad' },
        { key: 'last_name', label: 'Soyad' }
    ];

    const effectiveRaceName = (raceName && raceName !== 'Yarış') ? raceName : (config?.name || config?.race_name || raceName || 'Yarış');
    const titleRow1 = [effectiveRaceName];
    const titleRow2 = [subtitle ? `${subtitle} – ${config?.race_type || 'Yol Yarışı'}` : (config?.race_type || 'Yol Yarışı')];
    const titleRow3 = [reportTitle || 'Rapor'];

    const infoRow = ['Tarih:', metadata?.date || '-', 'Saat:', metadata?.time || '--:--:--'];
    if (metadata?.distance) {
        infoRow.push('Mesafe:', metadata.distance);
    }
    if (metadata?.avg_speed && metadata.avg_speed !== '—' && metadata.avg_speed !== '-') {
        infoRow.push('Ort. Hız:', metadata.avg_speed);
    }
    if (metadata?.laps) {
        infoRow.push('Tur:', String(metadata.laps));
    }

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
                return (val == null) ? '' : val;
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

    // Dynamic auto-calculated column widths (wrapText = false)
    ws['!cols'] = inputCols.map(col => {
        let maxLen = String(col.label || col.key || '').length;
        if (rows && rows.length > 0) {
            rows.forEach(r => {
                const val = r[col.key];
                if (val != null) {
                    const l = String(val).length;
                    if (l > maxLen) maxLen = l;
                }
            });
        }
        return { wch: Math.max(12, maxLen + 3) };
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
    const doc = new PDFDocument({ size: 'A4', layout: 'portrait', margin: 36, bufferPages: true });

    res.setHeader('Content-Type', 'application/pdf');
    setAttachmentHeader(res, filename || 'podium.pdf');
    doc.pipe(res);

    const fonts = setupFonts(doc);
    const startX = 36;
    const availableWidth = doc.page.width - 72;
    const pageMaxY = doc.page.height - 45;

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
           .text(raceNameUpper, centerStartX, currentY + 4, { width: centerWidth, align: 'center', lineBreak: false });

        doc.font(fonts.bold).fontSize(11).fillColor('#ca8a04')
           .text('PODYUM', centerStartX, currentY + 24, { width: centerWidth, align: 'center', lineBreak: false });

        if (subtitle && subtitle.trim()) {
            doc.font(fonts.regular).fontSize(9).fillColor('#64748b')
               .text(subtitle.trim(), centerStartX, currentY + 40, { width: centerWidth, align: 'center', lineBreak: false });
        }

        currentY = Math.max(currentY + 56, 85);
        doc.moveTo(startX, currentY).lineTo(startX + availableWidth, currentY).strokeColor('#e2e8f0').lineWidth(1).stroke();
        return currentY + 16;
    }

    let currentY = drawPodiumHeader();

    const rawPodiumCols = [
        { key: 'pos', label: 'Sıra', minWidth: 30, align: 'center' },
        { key: 'bib', label: 'Numara', minWidth: 38, align: 'center' },
        { key: 'first_name', label: 'Ad', minWidth: 65, align: 'left' },
        { key: 'last_name', label: 'Soyad', minWidth: 65, align: 'left' },
        { key: 'license', label: 'Lisans No', minWidth: 60, align: 'left' },
        { key: 'team', label: 'Takım', minWidth: 75, align: 'left' },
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

    const cols = computeDynamicColumnWidths(doc, fonts, rawPodiumCols, allPodiumAthletes, availableWidth, 8);

    const rowHeight = 18;

    (categoriesData || []).forEach((catData, catIdx) => {
        const catName = catData.categoryName || 'Kategori';
        const athletes = catData.athletes || [];
        const blockHeight = 24 + 18 + Math.max(1, athletes.length) * rowHeight + 16;

        if (currentY + blockHeight > pageMaxY && catIdx > 0) {
            doc.addPage();
            currentY = drawPodiumHeader();
        }

        // Category Name (Left-aligned, prominent above table)
        doc.font(fonts.bold).fontSize(10.5).fillColor('#0f172a');
        doc.text(toHeaderUppercase(catName), startX, currentY, { width: availableWidth, align: 'left', lineBreak: false });
        currentY += 16;

        // Table Header
        doc.rect(startX, currentY, availableWidth, 18).fillAndStroke('#1e293b', '#1e293b');
        doc.font(fonts.bold).fontSize(8).fillColor('#ffffff');
        cols.forEach(col => {
            doc.text(col.label, col.x + 2, currentY + 5, { width: col.width - 4, align: col.align, lineBreak: false, ellipsis: true });
        });
        currentY += 18;

        if (athletes.length === 0) {
            doc.rect(startX, currentY, availableWidth, 22).fillAndStroke('#f8fafc', '#e2e8f0');
            doc.font(fonts.regular).fontSize(8.5).fillColor('#64748b')
               .text('Podium için sonuç bulunamadı.', startX + 10, currentY + 6, { width: availableWidth - 20, align: 'left', lineBreak: false });
            currentY += 22 + 16;
        } else {
            athletes.forEach((r, idx) => {
                const posNum = Number(r.position) || (idx + 1);
                const bgColor = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
                doc.rect(startX, currentY, availableWidth, rowHeight).fillAndStroke(bgColor, '#e2e8f0');

                // Rank badge / text
                doc.font(fonts.bold).fontSize(8.5);
                if (posNum === 1) doc.fillColor('#ca8a04');
                else if (posNum === 2) doc.fillColor('#475569');
                else if (posNum === 3) doc.fillColor('#b45309');
                else doc.fillColor('#0f172a');
                doc.text(String(posNum), cols[0].x, currentY + 5, { width: cols[0].width, align: 'center', lineBreak: false });

                doc.font(fonts.regular).fontSize(8).fillColor('#0f172a');
                doc.text(String(r.bib_number != null ? r.bib_number : '-'), cols[1].x, currentY + 5, { width: cols[1].width, align: 'center', lineBreak: false });
                doc.text(String(r.first_name || '-'), cols[2].x + 2, currentY + 5, { width: cols[2].width - 4, align: 'left', lineBreak: false, ellipsis: true });
                doc.font(fonts.bold).fontSize(8).fillColor('#0f172a');
                doc.text(String(r.last_name || '-'), cols[3].x + 2, currentY + 5, { width: cols[3].width - 4, align: 'left', lineBreak: false, ellipsis: true });
                doc.font(fonts.regular).fontSize(7.5).fillColor('#64748b');
                doc.text(String(r.license_number || '-'), cols[4].x + 2, currentY + 5, { width: cols[4].width - 4, align: 'left', lineBreak: false, ellipsis: true });
                doc.font(fonts.regular).fontSize(8).fillColor('#0f172a');
                doc.text(String(r.team || '-'), cols[5].x + 2, currentY + 5, { width: cols[5].width - 4, align: 'left', lineBreak: false, ellipsis: true });
                doc.font(fonts.bold).fontSize(8).fillColor('#0f172a');
                doc.text(String(r.adjusted_time || '-'), cols[6].x, currentY + 5, { width: cols[6].width - 2, align: 'right', lineBreak: false });
                doc.font(fonts.regular).fontSize(7.5).fillColor('#64748b');
                doc.text(String(r.gap || '-'), cols[7].x, currentY + 5, { width: cols[7].width - 2, align: 'right', lineBreak: false });

                currentY += rowHeight;
            });
            currentY += 16;
        }
    });

    addFooters(doc, fonts, timeZone, printTime);
    doc.end();
}
