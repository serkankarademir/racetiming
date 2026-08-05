import PDFDocument from 'pdfkit';
import fs from 'fs';
import { TimeService } from './timeService.js';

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

    // Line 1 (largest, bold): Race Name
    doc.font(fonts.bold).fontSize(15).fillColor('#0f172a')
       .text(raceName || 'Yarış', centerStartX, currentY, { width: centerWidth, align: 'center', lineBreak: false });

    // Line 2 (medium, bold): Category Name – Race Type
    const raceType = config?.race_type || metadata?.race_type || 'Yol Yarışı';
    const line2Text = `${categoryName || 'Genel Klasman'} – ${raceType}`;
    doc.font(fonts.bold).fontSize(11).fillColor('#334155')
       .text(line2Text, centerStartX, currentY + 20, { width: centerWidth, align: 'center', lineBreak: false });

    // Line 3 (medium, bold): Report Title (Başlangıç Listesi / Sonuçlar)
    doc.font(fonts.bold).fontSize(11).fillColor('#2563eb')
       .text(reportTitle, centerStartX, currentY + 36, { width: centerWidth, align: 'center', lineBreak: false });

    currentY += 58;

    // Compact Information Row
    const infoHeight = 20;
    doc.rect(startX, currentY, availableWidth, infoHeight).fillAndStroke('#f8fafc', '#cbd5e1');

    doc.font(fonts.regular).fontSize(9).fillColor('#1e293b');
    const metaY = currentY + 5;

    const avgSpeedVal = metadata.avg_speed || metadata.winner_speed || '—';
    const finalAvgSpeed = (avgSpeedVal && avgSpeedVal !== '-') ? avgSpeedVal : '—';

    const metaItems = [
        `Tarih: ${metadata.date || '-'}`,
        `Saat: ${metadata.time || '-'}`,
        `Mesafe: ${metadata.distance || '-'}`,
        `Ort. Hız: ${finalAvgSpeed}`
    ];

    const colWidth = availableWidth / metaItems.length;
    metaItems.forEach((item, idx) => {
        doc.text(item, startX + (idx * colWidth), metaY, { width: colWidth, align: 'center', lineBreak: false });
    });

    currentY += 26;
    return currentY;
}

function addFooters(doc, fonts) {
    const pages = doc.bufferedPageRange();
    const printTimeStr = `Yazdırma Tarihi: ${TimeService.formatDateTimeStr()}`;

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

function drawSignatures(doc, fonts, config, firstNameX, birthYearX, currentY) {
    const leftTitle = config?.official_left_title || 'Finiş Hakemi';
    const leftName = (config?.official_left_name || '').trim();
    const rightTitle = config?.official_right_title || 'Baş Hakem';
    const rightName = (config?.official_right_name || '').trim();

    if (!leftName && !rightName) return currentY;

    const requiredSpace = 45;
    const pageMaxY = doc.page.height - 35;
    let sigY = currentY + 25;

    if (sigY + requiredSpace > pageMaxY) {
        doc.addPage();
        sigY = 50;
    }

    if (leftName) {
        doc.font(fonts.bold).fontSize(9.5).fillColor('#0f172a')
           .text(leftTitle, firstNameX, sigY, { lineBreak: false });
        doc.font(fonts.regular).fontSize(9).fillColor('#334155')
           .text(leftName, firstNameX, sigY + 14, { lineBreak: false });
    }

    if (rightName) {
        doc.font(fonts.bold).fontSize(9.5).fillColor('#0f172a')
           .text(rightTitle, birthYearX, sigY, { lineBreak: false });
        doc.font(fonts.regular).fontSize(9).fillColor('#334155')
           .text(rightName, birthYearX, sigY + 14, { lineBreak: false });
    }

    return sigY + 35;
}

/**
 * Generate Start List PDF
 */
export function generateStartListPDF(res, data, config, categoryId, teamParam) {
    let category = null;
    let athletes = data.athletes || [];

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

    const metadata = {
        date: config?.race_date || '-',
        time: category?.start_time || '--:--:--',
        distance: distStr,
        avg_speed: '—',
        is_lap_race: isLapRace
    };

    const doc = new PDFDocument({ size: 'A4', layout: 'portrait', margin: 36, bufferPages: true });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="start_list_${category ? category.id : 'all'}.pdf"`);

    doc.pipe(res);
    const fonts = setupFonts(doc);

    let currentY = drawHeader(doc, fonts, 'Başlangıç Listesi', raceName, categoryName, metadata, config);

    // Columns configuration for Portrait
    const columns = [
        { key: 'bib', label: 'Sırt No', weight: 48, align: 'center' },
        { key: 'first_name', label: 'Ad', weight: 80, align: 'left' },
        { key: 'last_name', label: 'Soyad', weight: 80, align: 'left' },
        { key: 'license', label: 'Lisans No', weight: 70, align: 'left' },
        { key: 'team', label: 'Takım', weight: 105, align: 'left' },
        { key: 'birth_year', label: 'Doğum Yılı', weight: 45, align: 'center' },
        { key: 'chip_no', label: 'Çip No', weight: 48, align: 'center' },
        { key: 'chip_id', label: 'Çip ID', weight: 48, align: 'center' },
        { key: 'start_time', label: 'Start Saati', weight: 56, align: 'center' }
    ];

    const availableWidth = doc.page.width - 72;
    const totalWeight = columns.reduce((sum, c) => sum + c.weight, 0);
    const startX = 36;
    let colX = startX;
    columns.forEach(c => {
        c.width = (c.weight / totalWeight) * availableWidth;
        c.x = colX;
        colX += c.width;
    });

    const firstNameColX = columns.find(c => c.key === 'first_name')?.x || startX;
    const birthYearColX = columns.find(c => c.key === 'birth_year')?.x || startX;

    const rowHeight = 18;
    const pageMaxY = doc.page.height - 40;

    function drawTableHeader(y) {
        doc.rect(startX, y, doc.page.width - 72, 20).fillAndStroke('#1e293b', '#1e293b');
        doc.font(fonts.bold).fontSize(8.5).fillColor('#ffffff');

        columns.forEach(col => {
            doc.text(col.label, col.x + 4, y + 5, { width: col.width - 8, align: col.align, lineBreak: false });
        });
        return y + 20;
    }

    currentY = drawTableHeader(currentY);

    athletes.forEach((a, idx) => {
        if (currentY + rowHeight > pageMaxY) {
            doc.addPage();
            currentY = drawHeader(doc, fonts, 'Başlangıç Listesi', raceName, categoryName, metadata, config);
            currentY = drawTableHeader(currentY);
        }

        const cat = data.categories.find(c => c.id === a.category_id);
        const bgColor = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
        doc.rect(startX, currentY, doc.page.width - 72, rowHeight).fillAndStroke(bgColor, '#e2e8f0');

        doc.font(fonts.regular).fontSize(8.5).fillColor('#0f172a');

        const rowValues = {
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

        columns.forEach(col => {
            const val = rowValues[col.key] || '-';
            doc.text(val, col.x + 4, currentY + 4, { width: col.width - 8, align: col.align, lineBreak: false });
        });

        currentY += rowHeight;
    });

    if (athletes.length === 0) {
        doc.font(fonts.regular).fontSize(9.5).fillColor('#64748b')
           .text('Bu kategoride henüz sporcu bulunmuyor.', startX, currentY + 15, { align: 'center', width: doc.page.width - 72 });
        currentY += 25;
    }

    drawSignatures(doc, fonts, config, firstNameColX, birthYearColX, currentY);

    addFooters(doc, fonts);
    doc.end();
}

/**
 * Generate Results PDF
 */
export function generateResultsPDF(res, data, config, categoryName, rankedEntries) {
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
        date: config?.race_date || '-',
        time: category?.start_time || '--:--:--',
        distance: distStr,
        avg_speed: winnerSpeedStr,
        is_lap_race: isLapRace
    };

    const doc = new PDFDocument({ size: 'A4', layout: 'portrait', margin: 36, bufferPages: true });

    const catFilename = categoryName ? categoryName.replace(/[^a-zA-Z0-9]/g, '_') : 'overall';
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="results_${catFilename}.pdf"`);

    doc.pipe(res);
    const fonts = setupFonts(doc);

    let currentY = drawHeader(doc, fonts, 'Sonuçlar', raceName, categoryName || 'Genel Klasman', metadata, config);

    const isOverall = !categoryName;

    // Columns configuration for Portrait
    const columns = [
        { key: 'position', label: 'Sıra', weight: 32, align: 'center' },
        { key: 'bib', label: 'Sırt No', weight: 42, align: 'center' },
        { key: 'first_name', label: 'Ad', weight: isOverall ? 72 : 82, align: 'left' },
        { key: 'last_name', label: 'Soyad', weight: isOverall ? 72 : 82, align: 'left' },
        { key: 'license', label: 'Lisans No', weight: isOverall ? 62 : 72, align: 'left' },
        { key: 'team', label: 'Takım', weight: isOverall ? 82 : 105, align: 'left' },
        { key: 'birth_year', label: 'D.Yılı', weight: 42, align: 'center' },
    ];

    if (isOverall) {
        columns.push({ key: 'category', label: 'Kategori', weight: 68, align: 'left' });
    }

    if (isLapRace) {
        columns.push({ key: 'laps', label: 'Tur', weight: 32, align: 'center' });
    }

    columns.push(
        { key: 'time', label: 'Zaman', weight: 60, align: 'center' },
        { key: 'gap', label: 'Fark', weight: 60, align: 'center' }
    );

    const availableWidth = doc.page.width - 72;
    const totalWeight = columns.reduce((sum, c) => sum + c.weight, 0);
    const startX = 36;
    let colX = startX;
    columns.forEach(c => {
        c.width = (c.weight / totalWeight) * availableWidth;
        c.x = colX;
        colX += c.width;
    });

    const firstNameColX = columns.find(c => c.key === 'first_name')?.x || startX;
    const birthYearColX = columns.find(c => c.key === 'birth_year')?.x || startX;

    const rowHeight = 18;
    const pageMaxY = doc.page.height - 40;

    function drawTableHeader(y) {
        doc.rect(startX, y, doc.page.width - 72, 20).fillAndStroke('#1e293b', '#1e293b');
        doc.font(fonts.bold).fontSize(8.5).fillColor('#ffffff');

        columns.forEach(col => {
            doc.text(col.label, col.x + 4, y + 5, { width: col.width - 8, align: col.align, lineBreak: false });
        });
        return y + 20;
    }

    currentY = drawTableHeader(currentY);

    let finishedCount = 0;
    let dnfCount = 0;
    let dnsCount = 0;
    let dqCount = 0;

    rankedEntries.forEach((e, idx) => {
        if (e.status === 'dns') {
            dnsCount++;
        } else if (e.status === 'dnf') {
            dnfCount++;
        } else if (e.status === 'dq') {
            dqCount++;
        } else {
            finishedCount++;
        }

        if (currentY + rowHeight > pageMaxY) {
            doc.addPage();
            currentY = drawHeader(doc, fonts, 'Sonuçlar', raceName, categoryName || 'Genel Klasman', metadata, config);
            currentY = drawTableHeader(currentY);
        }

        const bgColor = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
        doc.rect(startX, currentY, doc.page.width - 72, rowHeight).fillAndStroke(bgColor, '#e2e8f0');

        doc.font(fonts.regular).fontSize(8.5).fillColor('#0f172a');

        const rowValues = {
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
            gap: e.gap || '-'
        };

        columns.forEach(col => {
            const val = rowValues[col.key] || '-';
            doc.text(val, col.x + 4, currentY + 4, { width: col.width - 8, align: col.align, lineBreak: false });
        });

        currentY += rowHeight;
    });

    if (rankedEntries.length === 0) {
        doc.font(fonts.regular).fontSize(9.5).fillColor('#64748b')
           .text('Bu kategoride henüz sonuç bulunmuyor.', startX, currentY + 15, { align: 'center', width: doc.page.width - 72 });
        currentY += 25;
    }

    // Single compact summary row (~0.5 cm lower than table)
    const totalCount = rankedEntries.length;
    currentY += 14;

    if (currentY + rowHeight > pageMaxY) {
        doc.addPage();
        currentY = drawHeader(doc, fonts, 'Sonuçlar', raceName, categoryName || 'Genel Klasman', metadata, config);
        currentY = drawTableHeader(currentY);
        currentY += 14;
    }

    const summaryText = `Total: ${totalCount}    Finished: ${finishedCount}    DNF: ${dnfCount}    DNS: ${dnsCount}    DQ: ${dqCount}`;
    doc.rect(startX, currentY, doc.page.width - 72, rowHeight).fillAndStroke('#f8fafc', '#cbd5e1');
    doc.font(fonts.regular).fontSize(8.5).fillColor('#0f172a');
    doc.text(summaryText, startX + 8, currentY + 4, { width: doc.page.width - 88, align: 'left', lineBreak: false });
    currentY += rowHeight;

    // Signatures
    drawSignatures(doc, fonts, config, firstNameColX, birthYearColX, currentY);

    addFooters(doc, fonts);
    doc.end();
}
