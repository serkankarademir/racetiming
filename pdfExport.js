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

function drawHeader(doc, fonts, title, raceName, categoryName, metadata) {
    const startX = 36;
    let currentY = 30;

    // Header Title
    doc.font(fonts.bold).fontSize(16).fillColor('#0f172a')
       .text(title.toUpperCase(), startX, currentY, { align: 'left', lineBreak: false });

    // Race Name
    doc.font(fonts.bold).fontSize(13).fillColor('#2563eb')
       .text(raceName || 'Yarış', startX + 250, currentY, { align: 'right', width: doc.page.width - startX - 250 - 36, lineBreak: false });

    currentY += 22;

    // Category Subtitle
    doc.font(fonts.bold).fontSize(11).fillColor('#334155')
       .text(`Kategori: ${categoryName || 'Tüm Kategoriler'}`, startX, currentY, { lineBreak: false });

    currentY += 18;

    // Metadata Bar
    const barWidth = doc.page.width - 72;
    doc.rect(startX, currentY, barWidth, 22).fillAndStroke('#f8fafc', '#cbd5e1');

    doc.font(fonts.regular).fontSize(9).fillColor('#1e293b');
    const metaY = currentY + 6;
    const metaItems = [
        `Tarih: ${metadata.date || '-'}`,
        `Saat: ${metadata.time || '-'}`,
        `Mesafe: ${metadata.distance || '-'}`,
        `Tur Sayısı: ${metadata.laps || '-'}`
    ];

    const colWidth = barWidth / metaItems.length;
    metaItems.forEach((item, idx) => {
        doc.text(item, startX + (idx * colWidth) + 8, metaY, { width: colWidth - 16, align: 'left', lineBreak: false });
    });

    currentY += 28;
    return currentY;
}

function addFooters(doc, fonts) {
    const pages = doc.bufferedPageRange();
    const printTimeStr = `Yazdırma Tarihi: ${TimeService.formatLogTimestamp()}`;

    for (let i = 0; i < pages.count; i++) {
        doc.switchToPage(i);
        const footerY = doc.page.height - 25;

        doc.font(fonts.regular).fontSize(8).fillColor('#64748b');
        doc.text(printTimeStr, 36, footerY, { align: 'left', lineBreak: false });
        doc.text(`Sayfa ${i + 1} / ${pages.count}`, doc.page.width - 200 - 36, footerY, { width: 200, align: 'right', lineBreak: false });
    }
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

    const distStr = category
        ? (category.total_distance_km ? `${category.total_distance_km} km` : (category.lap_distance_km && category.laps ? `${(category.lap_distance_km * category.laps).toFixed(1)} km` : '-'))
        : '-';

    const metadata = {
        date: config?.race_date || '-',
        time: category?.start_time || '--:--:--',
        distance: distStr,
        laps: config?.is_lap_race !== false ? (category?.laps ? category.laps : '-') : 'N/A'
    };

    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 36, bufferPages: true });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="start_list_${category ? category.id : 'all'}.pdf"`);

    doc.pipe(res);
    const fonts = setupFonts(doc);

    let currentY = drawHeader(doc, fonts, 'START LİSTESİ', raceName, categoryName, metadata);

    // Columns configuration
    const columns = [
        { key: 'bib', label: 'Göğüs No', width: 60, align: 'center' },
        { key: 'first_name', label: 'Ad', width: 95, align: 'left' },
        { key: 'last_name', label: 'Soyad', width: 95, align: 'left' },
        { key: 'license', label: 'Lisans No', width: 85, align: 'left' },
        { key: 'team', label: 'Takım', width: 140, align: 'left' },
        { key: 'birth_year', label: 'Doğum Yılı', width: 65, align: 'center' },
        { key: 'chip_no', label: 'Çip No', width: 75, align: 'center' },
        { key: 'chip_id', label: 'Çip ID', width: 75, align: 'center' },
        { key: 'start_time', label: 'Start Saati', width: 80, align: 'center' }
    ];

    const startX = 36;
    const rowHeight = 20;
    const pageMaxY = doc.page.height - 45;

    function drawTableHeader(y) {
        doc.rect(startX, y, doc.page.width - 72, 22).fillAndStroke('#1e293b', '#1e293b');
        doc.font(fonts.bold).fontSize(9).fillColor('#ffffff');

        let colX = startX;
        columns.forEach(col => {
            doc.text(col.label, colX + 4, y + 6, { width: col.width - 8, align: col.align, lineBreak: false });
            colX += col.width;
        });
        return y + 22;
    }

    currentY = drawTableHeader(currentY);

    athletes.forEach((a, idx) => {
        if (currentY + rowHeight > pageMaxY) {
            doc.addPage();
            currentY = drawHeader(doc, fonts, 'START LİSTESİ', raceName, categoryName, metadata);
            currentY = drawTableHeader(currentY);
        }

        const cat = data.categories.find(c => c.id === a.category_id);
        const bgColor = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
        doc.rect(startX, currentY, doc.page.width - 72, rowHeight).fillAndStroke(bgColor, '#e2e8f0');

        doc.font(fonts.regular).fontSize(9).fillColor('#0f172a');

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

        let colX = startX;
        columns.forEach(col => {
            const val = rowValues[col.key] || '-';
            doc.text(val, colX + 4, currentY + 5, { width: col.width - 8, align: col.align, lineBreak: false });
            colX += col.width;
        });

        currentY += rowHeight;
    });

    if (athletes.length === 0) {
        doc.font(fonts.regular).fontSize(10).fillColor('#64748b')
           .text('Bu kategoride henüz sporcu bulunmuyor.', startX, currentY + 15, { align: 'center', width: doc.page.width - 72 });
    }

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

    const distStr = category
        ? (category.total_distance_km ? `${category.total_distance_km} km` : (category.lap_distance_km && category.laps ? `${(category.lap_distance_km * category.laps).toFixed(1)} km` : '-'))
        : '-';

    const isLapRace = config?.is_lap_race !== false;

    const metadata = {
        date: config?.race_date || '-',
        time: category?.start_time || '--:--:--',
        distance: distStr,
        laps: isLapRace ? (category?.laps ? category.laps : '-') : 'N/A'
    };

    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 36, bufferPages: true });

    const catFilename = categoryName ? categoryName.replace(/[^a-zA-Z0-9]/g, '_') : 'overall';
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="results_${catFilename}.pdf"`);

    doc.pipe(res);
    const fonts = setupFonts(doc);

    let currentY = drawHeader(doc, fonts, 'YARIŞ SONUÇLARI', raceName, categoryName || 'Genel Klasman', metadata);

    const isOverall = !categoryName;

    // Columns configuration
    const columns = [
        { key: 'position', label: 'Sıra', width: 40, align: 'center' },
        { key: 'bib', label: 'Göğüs No', width: 50, align: 'center' },
        { key: 'first_name', label: 'Ad', width: isOverall ? 80 : 95, align: 'left' },
        { key: 'last_name', label: 'Soyad', width: isOverall ? 80 : 95, align: 'left' },
        { key: 'license', label: 'Lisans No', width: isOverall ? 75 : 85, align: 'left' },
        { key: 'team', label: 'Takım', width: isOverall ? 105 : 140, align: 'left' },
        { key: 'birth_year', label: 'D.Yılı', width: 45, align: 'center' },
    ];

    if (isOverall) {
        columns.push({ key: 'category', label: 'Kategori', width: 85, align: 'left' });
    }

    columns.push(
        { key: 'laps', label: 'Tur', width: 40, align: 'center' },
        { key: 'time', label: 'Zaman', width: 75, align: 'center' },
        { key: 'gap', label: 'Fark', width: 75, align: 'center' }
    );

    const startX = 36;
    const rowHeight = 20;
    const pageMaxY = doc.page.height - 45;

    function drawTableHeader(y) {
        doc.rect(startX, y, doc.page.width - 72, 22).fillAndStroke('#1e293b', '#1e293b');
        doc.font(fonts.bold).fontSize(9).fillColor('#ffffff');

        let colX = startX;
        columns.forEach(col => {
            doc.text(col.label, colX + 4, y + 6, { width: col.width - 8, align: col.align, lineBreak: false });
            colX += col.width;
        });
        return y + 22;
    }

    currentY = drawTableHeader(currentY);

    let startersCount = 0;
    let finishersCount = 0;
    let dnfCount = 0;
    let dnsCount = 0;
    let dqCount = 0;

    rankedEntries.forEach((e, idx) => {
        if (e.status === 'dns') {
            dnsCount++;
        } else {
            startersCount++;
            if (e.status === 'dnf') dnfCount++;
            else if (e.status === 'dq') dqCount++;
            else finishersCount++;
        }

        if (currentY + rowHeight > pageMaxY) {
            doc.addPage();
            currentY = drawHeader(doc, fonts, 'YARIŞ SONUÇLARI', raceName, categoryName || 'Genel Klasman', metadata);
            currentY = drawTableHeader(currentY);
        }

        const bgColor = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
        doc.rect(startX, currentY, doc.page.width - 72, rowHeight).fillAndStroke(bgColor, '#e2e8f0');

        doc.font(fonts.regular).fontSize(9).fillColor('#0f172a');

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

        let colX = startX;
        columns.forEach(col => {
            const val = rowValues[col.key] || '-';
            doc.text(val, colX + 4, currentY + 5, { width: col.width - 8, align: col.align, lineBreak: false });
            colX += col.width;
        });

        currentY += rowHeight;
    });

    if (rankedEntries.length === 0) {
        doc.font(fonts.regular).fontSize(10).fillColor('#64748b')
           .text('Bu kategoride henüz sonuç bulunmuyor.', startX, currentY + 15, { align: 'center', width: doc.page.width - 72 });
        currentY += 30;
    }

    // Check if bottom summary & signature block fits on current page
    const requiredBottomSpace = 110;
    if (currentY + requiredBottomSpace > pageMaxY) {
        doc.addPage();
        currentY = drawHeader(doc, fonts, 'YARIŞ SONUÇLARI', raceName, categoryName || 'Genel Klasman', metadata);
    } else {
        currentY += 15;
    }

    // Bottom Summary & Official Signatures
    const summaryWidth = 320;
    const signatureWidth = 380;
    const summaryX = startX;
    const signatureX = doc.page.width - 36 - signatureWidth;

    // Summary Box
    doc.rect(summaryX, currentY, summaryWidth, 75).fillAndStroke('#f8fafc', '#cbd5e1');
    doc.font(fonts.bold).fontSize(10).fillColor('#1e293b')
       .text('ÖZET İSTATİSTİKLER', summaryX + 10, currentY + 8);

    doc.font(fonts.regular).fontSize(9).fillColor('#334155');
    doc.text(`Toplam (Total): ${startersCount}`, summaryX + 10, currentY + 26);
    doc.text(`Bitirenler (Finishers): ${finishersCount}`, summaryX + 10, currentY + 42);
    doc.text(`DNF: ${dnfCount}   |   DNS: ${dnsCount}   |   DQ: ${dqCount}`, summaryX + 10, currentY + 58);

    // Official Signatures
    const leftTitle = config?.official_left_title || 'Finiş Hakemi';
    const leftName = config?.official_left_name || '';
    const rightTitle = config?.official_right_title || 'Baş Hakem';
    const rightName = config?.official_right_name || '';

    const colWidth = (signatureWidth - 20) / 2;

    // Left Official (Finish Judge)
    let sigX = signatureX;
    doc.font(fonts.bold).fontSize(9).fillColor('#1e293b')
       .text(leftTitle, sigX, currentY + 8, { width: colWidth, align: 'center' });
    if (leftName) {
        doc.font(fonts.regular).fontSize(8).fillColor('#475569')
           .text(leftName, sigX, currentY + 22, { width: colWidth, align: 'center' });
    }
    doc.moveTo(sigX + 10, currentY + 55).lineTo(sigX + colWidth - 10, currentY + 55).stroke('#94a3b8');
    doc.font(fonts.regular).fontSize(8).fillColor('#64748b')
       .text('İmza / Signature', sigX, currentY + 60, { width: colWidth, align: 'center' });

    // Right Official (Chief Commissaire)
    sigX = signatureX + colWidth + 20;
    doc.font(fonts.bold).fontSize(9).fillColor('#1e293b')
       .text(rightTitle, sigX, currentY + 8, { width: colWidth, align: 'center' });
    if (rightName) {
        doc.font(fonts.regular).fontSize(8).fillColor('#475569')
           .text(rightName, sigX, currentY + 22, { width: colWidth, align: 'center' });
    }
    doc.moveTo(sigX + 10, currentY + 55).lineTo(sigX + colWidth - 10, currentY + 55).stroke('#94a3b8');
    doc.font(fonts.regular).fontSize(8).fillColor('#64748b')
       .text('İmza / Signature', sigX, currentY + 60, { width: colWidth, align: 'center' });

    addFooters(doc, fonts);
    doc.end();
}
