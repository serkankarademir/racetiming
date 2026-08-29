// log.js - Passage Log page

let logRows = [];
let logTable, athleteLogTable;
let currentAthlete = null;

window.clientTZ = window.clientTZ || ((typeof Intl !== 'undefined' && Intl.DateTimeFormat) ? Intl.DateTimeFormat().resolvedOptions().timeZone : 'UTC');
var clientTZ = window.clientTZ;
if (typeof document !== 'undefined') {
    document.cookie = `app_timezone=${encodeURIComponent(clientTZ)}; path=/; max-age=31536000`;
}

async function api(path, options = {}) {
    const headers = {
        'Content-Type': 'application/json',
        'X-Timezone': clientTZ,
        ...(options.headers || {})
    };
    const res = await fetch(path, {
        ...options,
        headers
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request to ${path} failed`);
    return data;
}

async function loadCategories() {
    const categories = await api('/api/categories');
    const select = document.getElementById('filter-category');
    select.innerHTML = '<option value="">Tüm Kategoriler</option>';
    categories.forEach(cat => select.insertAdjacentHTML('beforeend', `<option value="${cat.id}">${cat.name}</option>`));
}

async function loadAthleteOptions() {
    const athletes = await api('/api/athletes');
    const select = document.getElementById('athlete-select');
    select.innerHTML = '<option value="">Tüm Sporcular</option>';
    athletes.forEach(a => select.insertAdjacentHTML(
        'beforeend',
        `<option value="${a.id}">#${a.bib_number} - ${a.first_name} ${a.last_name}</option>`,
    ));
}

function logRowClass(row) {
    const classes = [];
    if (row.pending) {
        classes.push('row-pending');
    } else if (row.is_unknown || row.first_name === 'Unknown' || row.first_name === 'Bilinmeyen' || row.category_name === 'Unknown' || row.category_name === 'Bilinmeyen') {
        classes.push('row-unknown');
    }
    if (row.removed) classes.push('log-removed');
    else if (row.edited) classes.push('log-edited');
    else if (row.manual_entry) classes.push('log-manual');
    return classes.join(' ');
}

function setupLogTable() {
    const tableEl = document.getElementById('log-table');
    if (!tableEl) return;
    logTable = createDataTable(tableEl, {
        pageKey: 'log',
        columns: [
            { key: 'log_no', label: 'Sıra No', width: 60 },
            { key: 'passage_time', label: 'Geçiş Zamanı', width: 110 },
            {
                key: 'bib_number',
                label: 'Numara',
                width: 110,
                render: (row) => {
                    if (row.pending) {
                        return `<div class="pending-input-wrap" style="display:flex; align-items:center; gap:4px;">
                            <input type="text" inputmode="numeric" pattern="[0-9]*" class="pending-bib-input" data-log-id="${row.id}" placeholder="Sırt No" title="Sırt No" value="${row.bib_number || ''}" autocomplete="off" style="width: 70px; height: 26px; font-size: 0.85rem; padding: 2px 4px; text-align: center; font-weight: bold; font-family: var(--font-mono); border: 1px solid #f59e0b; border-radius: 4px; background: #ffffff; color: #000000;" />
                            <button type="button" class="btn-assign-bib" data-log-id="${row.id}" title="Kaydet" style="padding: 1px 6px; font-size: 0.8rem; height: 26px; cursor: pointer; border-radius: 4px; border: 1px solid #d97706; background: #f59e0b; color: #ffffff; font-weight: bold;">✓</button>
                        </div>`;
                    }
                    return row.bib_number ?? '-';
                }
            },
            { key: 'first_name', label: 'Ad', width: 120 },
            { key: 'last_name', label: 'Soyad', width: 120 },
            { key: 'category_name', label: 'Kategori', width: 120 },
            { key: 'athlete_start_time', label: 'Çıkış Saati', width: 100, render: (row) => row.athlete_start_time || '-' },
            { key: 'lap_number', label: 'Tur', width: 60 },
            { key: 'raw_time', label: 'Ham Zaman', width: 110 },
            {
                key: 'corrected_time',
                label: 'Düzeltilmiş / Net Zaman',
                width: 140,
                render: (row) => {
                    if (row.edited && row.original_corrected_time) {
                        return `<span style="text-decoration: line-through; color: #94a3b8; font-size: 0.85em;">${row.original_corrected_time}</span> <span style="color: #0284c7; font-weight: bold;">${row.corrected_time}</span>`;
                    }
                    return row.corrected_time || row.net_time || '-';
                }
            },
            {
                key: 'status_label',
                label: 'Durum',
                width: 100,
                render: (row) => `<span class="status-pill status-${String(row.status_label || '').toLowerCase().replace(/\s+/g, '-')}">${row.status_label || '-'}</span>`
            },
            { key: 'source', label: 'Kaynak', width: 110 },
        ],
        getRows: () => logRows,
        rowClass: logRowClass,
    });
    if (logTable && typeof logTable.render === 'function') {
        logTable.render();
    }
}

function setupAthleteLogTable() {
    const el = document.getElementById('athlete-log-table');
    if (el) el.innerHTML = '';
}

function autoFocusPendingBibInput() {
    const pendingInputs = Array.from(document.querySelectorAll('.pending-bib-input'));
    if (pendingInputs.length > 0) {
        const target = pendingInputs.find(i => !i.value.trim()) || pendingInputs[0];
        target.focus();
        target.select();
    }
}

window.autoFocusPendingBibInput = autoFocusPendingBibInput;

async function loadLogs(shouldFocus = false) {
    if (!logTable) {
        setupLogTable();
    }

    const params = new URLSearchParams();
    const searchEl = document.getElementById('search-box');
    const categoryEl = document.getElementById('filter-category');
    const lapEl = document.getElementById('filter-lap');

    const search = searchEl ? searchEl.value.trim() : '';
    const categoryId = categoryEl ? categoryEl.value : '';
    const lapNumber = lapEl ? lapEl.value : '';

    if (search) params.append('search', search);
    if (categoryId) params.append('category_id', categoryId);
    if (lapNumber) params.append('lap_number', lapNumber);

    try {
        logRows = await api(`/api/logs?${params.toString()}`);
    } catch (err) {
        console.error('Failed to load logs:', err);
        logRows = [];
    }

    if (!logTable) {
        setupLogTable();
    }
    if (logTable && typeof logTable.render === 'function') {
        logTable.render();
    }

    const isPendingFocusRequested = window.location.search.includes('focus=pending') || shouldFocus;
    if (isPendingFocusRequested) {
        if (window.history && window.history.replaceState && window.location.search.includes('focus=pending')) {
            window.history.replaceState({}, document.title, window.location.pathname);
        }
        setTimeout(autoFocusPendingBibInput, 50);
    }
}

window.loadLogs = loadLogs;

async function loadAthleteLaps(athleteId) {
    if (!athleteId) {
        document.getElementById('athleteLogActions').style.display = 'none';
        setupAthleteLogTable();
        return;
    }

    try {
        currentAthlete = await api(`/api/logs/athlete/${athleteId}`);
        document.getElementById('athleteLogActions').style.display = 'flex';

        athleteLogTable = createDataTable(document.getElementById('athlete-log-table'), {
            columns: [
                { key: 'log_no', label: 'Kayıt No', width: 65 },
                { key: 'lap_number', label: 'Tur', width: 60 },
                { key: 'passage_time', label: 'Geçiş Saati', width: 110 },
                { key: 'lap_time', label: 'Tur Süresi', width: 120 },
                {
                    key: 'total_time',
                    label: 'Toplam Süre',
                    width: 140,
                    render: (row) => {
                        if (row.edited && row.original_corrected_time) {
                            return `<span style="text-decoration: line-through; color: #94a3b8; font-size: 0.85em;">${row.original_corrected_time}</span> <span style="color: #0284c7; font-weight: bold;">${row.total_time}</span>`;
                        }
                        return row.total_time;
                    }
                },
                { key: 'source', label: 'Kaynak', width: 90 },
            ],
            getRows: () => currentAthlete.laps,
            rowClass: logRowClass,
            rowActions: (row) => `
                <div class="action-btn-group">
                    <button type="button" class="btn-icon btn-icon-edit btn-edit-lap" data-id="${row.log_no}" data-time="${row.raw_time}" title="Turu Düzenle" aria-label="Turu Düzenle">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
                            <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
                        </svg>
                    </button>
                    ${row.removed ?
                        `<button type="button" class="btn-icon btn-icon-success btn-restore-lap" data-id="${row.log_no}" title="Turu Geri Yükle" aria-label="Turu Geri Yükle">
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                <polyline points="1 4 1 10 7 10"></polyline>
                                <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"></path>
                            </svg>
                        </button>` :
                        `<button type="button" class="btn-icon btn-icon-danger btn-remove-lap" data-id="${row.log_no}" title="Turu Sil" aria-label="Turu Sil">
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                <polyline points="3 6 5 6 21 6"></polyline>
                                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                                <line x1="10" y1="11" x2="10" y2="17"></line>
                                <line x1="14" y1="11" x2="14" y2="17"></line>
                            </svg>
                        </button>`
                    }
                </div>
            `
        });
        athleteLogTable.render();
    } catch (e) {
        document.getElementById('athlete-log-table').innerHTML = `<p class="text-danger">${e.message}</p>`;
    }
}

document.getElementById('athlete-select')?.addEventListener('change', (e) => {
    loadAthleteLaps(e.target.value);
});

document.getElementById('athlete-log-table')?.addEventListener('click', async (e) => {
    const btnEdit = e.target.closest('.btn-edit-lap');
    const btnRemove = e.target.closest('.btn-remove-lap');
    const btnRestore = e.target.closest('.btn-restore-lap');

    if (btnEdit) {
        openEditLapModal(btnEdit.dataset.id, btnEdit.dataset.time);
    } else if (btnRemove) {
        if (!await dialogs.confirm('Bu tur silinsin mi? (Kayıt Defteri\'nde kırmızı üstü çizili kalacaktır)')) return;
        try {
            await api(`/api/laps/${btnRemove.dataset.id}`, { method: 'DELETE' });
            const sel = document.getElementById('athlete-select');
            if (sel) loadAthleteLaps(sel.value);
            loadLogs();
        } catch (err) { await dialogs.alert(err.message); }
    } else if (btnRestore) {
        if (!await dialogs.confirm('Bu tur tekrar aktif yapılsın mı?')) return;
        try {
            await api(`/api/laps/${btnRestore.dataset.id}/restore`, { method: 'POST' });
            const sel = document.getElementById('athlete-select');
            if (sel) loadAthleteLaps(sel.value);
            loadLogs();
        } catch (err) { await dialogs.alert(err.message); }
    }
});

// --- Edit Lap Modal ---
let targetEditLapId = null;

function openEditLapModal(lapId, rawTime) {
    targetEditLapId = lapId;
    const lbl = document.getElementById('lblOriginalLapTime');
    if (lbl) lbl.textContent = rawTime;
    const inp = document.getElementById('editLapTimeInput');
    if (inp) inp.value = rawTime;
    const ov = document.getElementById('editLapOverlay');
    if (ov) {
        ov.classList.add('active');
        ov.style.display = 'flex';
    }
}

function closeEditLapModal() {
    const ov = document.getElementById('editLapOverlay');
    if (ov) {
        ov.classList.remove('active');
        ov.style.display = 'none';
    }
}

document.getElementById('btnCloseEditLapModal')?.addEventListener('click', closeEditLapModal);
document.getElementById('btnCancelEditLap')?.addEventListener('click', closeEditLapModal);

document.getElementById('btnConfirmEditLap')?.addEventListener('click', async () => {
    const inp = document.getElementById('editLapTimeInput');
    const newTime = inp ? inp.value.trim() : '';
    if (!newTime) { await dialogs.alert('Yeni zamanı girin.'); return; }
    try {
        await api(`/api/laps/${targetEditLapId}`, {
            method: 'PUT',
            body: JSON.stringify({ raw_time: newTime })
        });
        closeEditLapModal();
        const sel = document.getElementById('athlete-select');
        if (sel) loadAthleteLaps(sel.value);
        loadLogs();
    } catch (err) { await dialogs.alert(err.message); }
});

// --- Add Lap directly from Athlete details ---
document.getElementById('btnLogAddLap')?.addEventListener('click', async () => {
    if (!currentAthlete) return;
    const rawTime = await dialogs.prompt(`#${currentAthlete.bib_number} (${currentAthlete.first_name} ${currentAthlete.last_name}) için eklenecek tur zamanı (SS:DD:SS veya SS:DD:SS.mmm):`);
    if (!rawTime) return;

    try {
        await api('/api/timing/manual-lap', {
            method: 'POST',
            body: JSON.stringify({ bib_number: currentAthlete.bib_number, raw_time: rawTime })
        });
        const sel = document.getElementById('athlete-select');
        if (sel) loadAthleteLaps(sel.value);
        loadLogs();
    } catch (err) { await dialogs.alert(err.message); }
});

function getLocalComputerDateTimeStr(d = new Date()) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function getLocalTimestampCompact(d = new Date()) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

function getLogExportParams(format) {
    const exportMoment = new Date();
    const localPrintTime = getLocalComputerDateTimeStr(exportMoment);
    const clientTimestamp = getLocalTimestampCompact(exportMoment);
    const tz = window.clientTZ || ((typeof Intl !== 'undefined' && Intl.DateTimeFormat) ? Intl.DateTimeFormat().resolvedOptions().timeZone : 'UTC');

    const athleteSel = document.getElementById('athlete-select');
    const athleteId = athleteSel ? athleteSel.value : '';
    const catSel = document.getElementById('filter-category');
    const categoryId = catSel ? catSel.value : '';
    const lapInp = document.getElementById('filter-lap');
    const lapNumber = lapInp ? lapInp.value : '';
    const searchInp = document.getElementById('search-box');
    const search = searchInp ? searchInp.value.trim() : '';

    let subSegment = 'Tum_Sporcular';
    if (athleteId && currentAthlete) {
        const num = currentAthlete.bib_number || '';
        const name = (currentAthlete.name || `${currentAthlete.first_name || ''}_${currentAthlete.last_name || ''}`).replace(/\s+/g, '_');
        subSegment = `Sporcu_${num}_${name}`;
    } else if (categoryId && catSel && catSel.selectedOptions && catSel.selectedOptions[0]) {
        subSegment = (catSel.selectedOptions[0].text || '').replace(/\s+/g, '_');
    }

    const filename = `Kayit_Defteri_${subSegment}_${clientTimestamp}.${format}`;

    const params = new URLSearchParams();
    params.append('format', format);
    if (athleteId) params.append('athlete_id', athleteId);
    if (categoryId) params.append('category_id', categoryId);
    if (lapNumber) params.append('lap_number', lapNumber);
    if (search) params.append('search', search);
    if (tz) params.append('timezone', tz);
    params.append('client_time', localPrintTime);
    params.append('client_timestamp', clientTimestamp);
    params.append('filename', filename);

    return { params, filename, tz, localPrintTime, clientTimestamp, athleteId, categoryId, lapNumber, search };
}

function updateLogExportLinks() {
    const pdfBtn = document.getElementById('link-log-export-pdf');
    const xlsxBtn = document.getElementById('link-log-export-xlsx');
    if (pdfBtn) {
        const { params } = getLogExportParams('pdf');
        pdfBtn.href = `/api/logs/export?${params.toString()}`;
    }
    if (xlsxBtn) {
        const { params } = getLogExportParams('xlsx');
        xlsxBtn.href = `/api/logs/export?${params.toString()}`;
    }
}

async function triggerLogExport(format) {
    const { params, filename, tz } = getLogExportParams(format);
    try {
        const headers = {};
        if (tz) headers['X-Timezone'] = tz;

        const res = await fetch(`/api/logs/export?${params.toString()}`, {
            method: 'GET',
            headers: headers
        });

        if (!res.ok) {
            console.error('Export request failed');
            return;
        }

        const blob = await res.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.URL.revokeObjectURL(url);
    } catch (err) {
        console.error('Export error:', err);
    }
}

document.getElementById('link-log-export-pdf')?.addEventListener('click', (e) => {
    e.preventDefault();
    triggerLogExport('pdf');
});

document.getElementById('link-log-export-xlsx')?.addEventListener('click', (e) => {
    e.preventDefault();
    triggerLogExport('xlsx');
});

document.getElementById('athlete-select')?.addEventListener('change', (e) => {
    loadAthleteLaps(e.target.value);
    updateLogExportLinks();
});

document.getElementById('search-box')?.addEventListener('input', () => {
    clearTimeout(window._searchTimer);
    window._searchTimer = setTimeout(() => {
        loadLogs();
        updateLogExportLinks();
    }, 250);
});
document.getElementById('filter-category')?.addEventListener('change', () => {
    loadLogs();
    updateLogExportLinks();
});
document.getElementById('filter-lap')?.addEventListener('input', () => {
    clearTimeout(window._lapTimer);
    window._lapTimer = setTimeout(() => {
        loadLogs();
        updateLogExportLinks();
    }, 250);
});
document.getElementById('btn-clear-filters')?.addEventListener('click', () => {
    const sb = document.getElementById('search-box'); if (sb) sb.value = '';
    const fc = document.getElementById('filter-category'); if (fc) fc.value = '';
    const fl = document.getElementById('filter-lap'); if (fl) fl.value = '';
    loadLogs();
    updateLogExportLinks();
});

// --- Inline Bib Assignment for Pending Log Entries ---
async function handleBibAssignment(logId, bibNumber) {
    if (!bibNumber) return;
    try {
        const result = await api(`/api/logs/${logId}/assign`, {
            method: 'POST',
            body: JSON.stringify({ bib_number: bibNumber })
        });
        if (result.rejected) {
            await dialogs.alert(result.error || `${result.first_name} ${result.last_name} zaten finiş yaptı.`);
        }
        await loadLogs(true);
        await loadAthleteOptions();
    } catch (err) {
        await dialogs.alert(err.message);
        await loadLogs(true);
    }
}

document.getElementById('log-table')?.addEventListener('keydown', async (e) => {
    if (e.target && e.target.classList.contains('pending-bib-input')) {
        const isPlus = e.key === '+' || e.code === 'NumpadAdd' || e.key === 'Add' || ((e.key === '=' || e.code === 'Equal') && e.shiftKey) || (e.code === 'BracketRight' && (e.shiftKey || e.key === '+'));
        if (isPlus) {
            e.preventDefault();
            e.stopPropagation();
            if (!e.repeat && typeof window.triggerGlobalPlusCapture === 'function') {
                window.triggerGlobalPlusCapture();
            }
            return;
        }
        if (e.key === 'Enter') {
            e.preventDefault();
            const logId = e.target.dataset.logId;
            const bibNumber = e.target.value.trim();
            await handleBibAssignment(logId, bibNumber);
        }
    }
});

document.getElementById('log-table')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('.btn-assign-bib');
    if (btn) {
        e.preventDefault();
        const logId = btn.dataset.logId;
        const input = btn.previousElementSibling;
        const bibNumber = input ? input.value.trim() : '';
        await handleBibAssignment(logId, bibNumber);
    }
});

(async function init() {
    setupLogTable();
    setupAthleteLogTable();
    await Promise.allSettled([loadCategories(), loadAthleteOptions()]);
    await loadLogs();
    updateLogExportLinks();
})();
