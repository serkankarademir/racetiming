// dashboard.js - Race page timing & live board management

const slidersSvg = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/></svg>`;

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

function showFeedback(message, isError) {
    const panel = document.getElementById('athleteInfoPanel');
    const el = document.getElementById('entryFeedback');
    if (!el || !panel) return;

    el.textContent = message;
    if (isError) {
        panel.classList.add('is-error');
    } else {
        panel.classList.remove('is-error');
    }
    panel.classList.add('visible');

    clearTimeout(window._feedbackTimer);
    window._feedbackTimer = setTimeout(() => {
        if (!window._feedbackKeepAlive) {
            panel.classList.remove('visible');
        }
    }, 3500);
}

// Live Athlete Preview on typing bib number
function updateLiveBibPreview() {
    const bibInput = document.getElementById('bibQuickInput');
    if (!bibInput) return;
    const bibNumber = bibInput.value.trim();

    if (!bibNumber) {
        window._feedbackKeepAlive = false;
        const panel = document.getElementById('athleteInfoPanel');
        if (panel) panel.classList.remove('visible');
        return;
    }

    let matchedAthlete = null;
    let matchedCategory = null;

    for (const catName of Object.keys(latestBoard || {})) {
        const cat = latestBoard[catName];
        const all = [...(cat.active || []), ...(cat.not_started || []), ...(cat.dnf || []), ...(cat.dns || []), ...(cat.dq || [])];
        const found = all.find(a => String(a.bib_number) === bibNumber);
        if (found) {
            matchedAthlete = found;
            matchedCategory = catName;
            break;
        }
    }

    if (matchedAthlete) {
        showFeedback(`#${matchedAthlete.bib_number} - ${matchedAthlete.first_name} ${matchedAthlete.last_name} (${matchedCategory}) | Tur: ${matchedAthlete.lap_count}`, false);
        window._feedbackKeepAlive = true;
    } else {
        showFeedback(`#${bibNumber} - Bilinmeyen Sporcu (Bilinmeyen Kategoriye Eklenecek)`, false);
        window._feedbackKeepAlive = true;
    }
}

// --- Stopwatch: server-backed with smooth real-time animation ---
let latestClockState = null;
let clockAnimFrame = null;

function formatRaceTimeClient(totalSeconds, includeMs = true) {
    if (totalSeconds === null || totalSeconds === undefined) return "00'00\".000";
    totalSeconds = Math.max(0.0, totalSeconds);

    const pad = (n, len = 2) => String(n).padStart(len, '0');

    if (includeMs) {
        const totalMs = Math.floor(Math.round(totalSeconds * 1000));
        const ms = totalMs % 1000;
        const totalSecs = Math.floor(totalMs / 1000);
        const hours = Math.floor(totalSecs / 3600);
        const minutes = Math.floor((totalSecs % 3600) / 60);
        const seconds = totalSecs % 60;

        if (hours > 0) {
            return `${hours}h${pad(minutes)}'${pad(seconds)}".${pad(ms, 3)}`;
        } else {
            return `${pad(minutes)}'${pad(seconds)}".${pad(ms, 3)}`;
        }
    } else {
        const wholeSeconds = Math.floor(totalSeconds);
        const hours = Math.floor(wholeSeconds / 3600);
        const remainder = wholeSeconds % 3600;
        const minutes = Math.floor(remainder / 60);
        const seconds = remainder % 60;

        if (hours > 0) {
            return `${hours}h${pad(minutes)}'${pad(seconds)}"`;
        } else {
            return `${pad(minutes)}'${pad(seconds)}"`;
        }
    }
}

function updateClockTick() {
    const el = document.getElementById('stopwatchDisplay');
    if (el && latestClockState) {
        let elapsed = 0;
        const nowMs = Date.now();
        if (latestClockState.running && latestClockState.start_timestamp) {
            const startMs = new Date(latestClockState.start_timestamp).getTime();
            if (nowMs < startMs) {
                elapsed = 0.0;
            } else {
                elapsed = (nowMs - startMs) / 1000.0;
            }
        } else {
            elapsed = latestClockState.elapsed_seconds || latestClockState.frozen_elapsed_seconds || 0.0;
        }

        el.textContent = formatRaceTimeClient(elapsed, true);
    }

    if (latestClockState && latestClockState.running) {
        clockAnimFrame = requestAnimationFrame(updateClockTick);
    } else {
        clockAnimFrame = null;
    }
}

async function refreshClock() {
    try {
        const state = await api('/api/timing/clock');
        latestClockState = state;
        const startBtn = document.getElementById('startBtn');
        const stopBtn = document.getElementById('stopBtn');
        if (startBtn) startBtn.disabled = Boolean(state.running);
        if (stopBtn) stopBtn.disabled = !state.running;

        if (state.running) {
            if (!clockAnimFrame) {
                clockAnimFrame = requestAnimationFrame(updateClockTick);
            }
        } else {
            if (clockAnimFrame) {
                cancelAnimationFrame(clockAnimFrame);
                clockAnimFrame = null;
            }
            updateClockTick();
        }
    } catch (e) { /* no active project */ }
}

// --- Race Start Dialog with Keyboard Shortcuts & Session Storage ---
function updateStartModalState(mode) {
    const isCustom = mode === 'custom';
    const customInput = document.getElementById('customStartTimeInput');
    const cardNow = document.getElementById('optionCardNow');
    const cardCustom = document.getElementById('optionCardCustom');

    if (customInput) {
        customInput.disabled = !isCustom;
        if (isCustom) {
            if (!customInput.value) {
                const savedTime = sessionStorage.getItem('startRace_lastCustomTime');
                if (savedTime) {
                    customInput.value = savedTime;
                } else {
                    const now = new Date();
                    const hh = String(now.getHours()).padStart(2, '0');
                    const mm = String(now.getMinutes()).padStart(2, '0');
                    const ss = String(now.getSeconds()).padStart(2, '0');
                    customInput.value = `${hh}:${mm}:${ss}`;
                }
            }
            setTimeout(() => customInput.focus(), 50);
        }
    }

    if (cardNow) cardNow.classList.toggle('selected', !isCustom);
    if (cardCustom) cardCustom.classList.toggle('selected', isCustom);
}

function openStartModal() {
    const modal = document.getElementById('raceStartOverlay');
    if (!modal) return;

    const lastMode = sessionStorage.getItem('startRace_lastMode') || 'now';
    const radioToSelect = document.querySelector(`input[name="startMode"][value="${lastMode}"]`) || document.querySelector('input[name="startMode"][value="now"]');
    if (radioToSelect) {
        radioToSelect.checked = true;
    }

    updateStartModalState(radioToSelect ? radioToSelect.value : 'now');

    modal.classList.add('active');
    modal.style.display = 'flex';
    setTimeout(() => {
        document.addEventListener('keydown', handleStartModalKeydown);
    }, 150);

    if (lastMode !== 'custom') {
        const startNowRadio = document.getElementById('startModeNow');
        if (startNowRadio) setTimeout(() => startNowRadio.focus(), 50);
    }
}

function closeStartModal() {
    const modal = document.getElementById('raceStartOverlay');
    if (modal) {
        modal.classList.remove('active');
        modal.style.display = 'none';
    }
    document.removeEventListener('keydown', handleStartModalKeydown);
}

function handleStartModalKeydown(e) {
    if (e.target && (e.target.id === 'startBtn' || e.target.closest('#startBtn'))) return;
    if (e.key === 'Enter') {
        e.preventDefault();
        confirmStartRace();
    } else if (e.key === 'Escape') {
        e.preventDefault();
        closeStartModal();
    }
}

let isStartingRace = false;
async function confirmStartRace() {
    if (isStartingRace) return;
    isStartingRace = true;
    try {
        const checkedRadio = document.querySelector('input[name="startMode"]:checked');
        const mode = checkedRadio ? checkedRadio.value : 'now';
        const payload = {
            client_timezone: clientTZ
        };

        sessionStorage.setItem('startRace_lastMode', mode);

        if (mode === 'custom') {
            const value = document.getElementById('customStartTimeInput')?.value;
            if (!value) { 
                if (typeof dialogs !== 'undefined' && dialogs.alert) {
                    await dialogs.alert('Bir başlangıç saati girin.');
                } else {
                    alert('Bir başlangıç saati girin.');
                }
                return; 
            }
            payload.custom_start_time = value;
            sessionStorage.setItem('startRace_lastCustomTime', value);
        }

        const state = await api('/api/timing/clock/start', { method: 'POST', body: JSON.stringify(payload) });
        latestClockState = state;
        closeStartModal();
        
        if (clockAnimFrame) {
            cancelAnimationFrame(clockAnimFrame);
            clockAnimFrame = null;
        }
        if (state.running) {
            clockAnimFrame = requestAnimationFrame(updateClockTick);
        } else {
            updateClockTick();
        }

        await refreshClock();
        if (typeof loadBoard === 'function') await loadBoard();
        if (window.ApplicationState) await window.ApplicationState.refresh();
    } catch (e) {
        if (typeof dialogs !== 'undefined' && dialogs.alert) {
            await dialogs.alert(e.message || 'Yarış başlatılamadı.');
        } else {
            alert(e.message || 'Yarış başlatılamadı.');
        }
    } finally {
        isStartingRace = false;
    }
}

document.getElementById('startBtn')?.addEventListener('click', openStartModal);
document.getElementById('btnCancelStart')?.addEventListener('click', closeStartModal);
const btnCloseStartModal = document.getElementById('btnCloseStartModal');
if (btnCloseStartModal) btnCloseStartModal.addEventListener('click', closeStartModal);
document.getElementById('btnConfirmStart')?.addEventListener('click', confirmStartRace);

document.querySelectorAll('input[name="startMode"]').forEach(radio => {
    radio.addEventListener('change', (e) => {
        updateStartModalState(e.target.value);
    });
});

document.getElementById('optionCardNow')?.addEventListener('click', (e) => {
    if (e.target.id !== 'customStartTimeInput' && e.target.tagName !== 'INPUT' && e.target.tagName !== 'LABEL') {
        const radio = document.getElementById('startModeNow');
        if (radio) {
            radio.checked = true;
            updateStartModalState('now');
        }
    }
});

document.getElementById('optionCardCustom')?.addEventListener('click', (e) => {
    if (e.target.id !== 'customStartTimeInput' && e.target.tagName !== 'INPUT' && e.target.tagName !== 'LABEL') {
        const radio = document.getElementById('startModeCustom');
        if (radio) {
            radio.checked = true;
            updateStartModalState('custom');
        }
    }
});

document.getElementById('stopBtn')?.addEventListener('click', async () => {
    if (!await dialogs.confirm('Yarış kronometresi durdurulsun mu? Start tekrar basılana kadar tur kayıtları bu zamanda donacak.')) return;
    try {
        await api('/api/timing/clock/stop', { method: 'POST' });
        await refreshClock();
        await loadBoard();
        if (window.ApplicationState) await window.ApplicationState.refresh();
    } catch (e) {
        if (typeof dialogs !== 'undefined' && dialogs.alert) {
            await dialogs.alert('Yarış durdurulurken hata oluştu: ' + e.message);
        } else {
            alert('Yarış durdurulurken hata oluştu: ' + e.message);
        }
    }
});

iconizeButton('startBtn', 'play');
iconizeButton('stopBtn', 'stop');

setInterval(refreshClock, 1000);
refreshClock();

// --- Bib Entry ---
const bibInput = document.getElementById('bibQuickInput');

if (bibInput) {
    bibInput.addEventListener('input', () => {
        window._feedbackKeepAlive = false;
        updateLiveBibPreview();
    });

    bibInput.addEventListener('keydown', async (e) => {
        const isPlus = e.key === '+' || e.code === 'NumpadAdd' || e.key === 'Add' || ((e.key === '=' || e.code === 'Equal') && e.shiftKey) || (e.code === 'BracketRight' && (e.shiftKey || e.key === '+'));
        if (isPlus) {
            e.preventDefault();
            e.stopPropagation();
            if (!e.repeat && typeof window.triggerGlobalPlusCapture === 'function') {
                window.triggerGlobalPlusCapture();
            }
            return;
        }
        if (e.key !== 'Enter') return;
        const bibNumber = bibInput.value.trim();
        if (!bibNumber) return;

        window._feedbackKeepAlive = false;
        try {
            const result = await api('/api/record-lap', { method: 'POST', body: JSON.stringify({ bib_number: bibNumber }) });
            showFeedback(`✓ #${result.bib_number} - ${result.first_name} ${result.last_name}: Tur ${result.lap} (${result.corrected_time})${result.finished ? ' - BİTİRDİ 🏁' : ''}`, false);
            loadBoard();
        } catch (err) {
            showFeedback(err.message, true);
        }

        bibInput.value = '';
        bibInput.focus({ preventScroll: true });
    });
}

// --- Manual Passage Instant Capture (+) ---
async function recordPendingPassage() {
    if (typeof window.triggerGlobalPlusCapture === 'function') {
        return window.triggerGlobalPlusCapture();
    }
}

document.getElementById('btnManualPlus')?.addEventListener('click', recordPendingPassage);

async function applyStatus(bibNumber, status) {
    if (!bibNumber) return;
    try {
        await api(`/api/athlete/${bibNumber}/status`, { method: 'PUT', body: JSON.stringify({ status }) });
        const labelMap = { registered: 'KAYITLI', dns: 'DNS', dnf: 'DNF', dq: 'DQ', finished: 'BİTİRDİ' };
        showFeedback(`Numara ${bibNumber} için durum ${labelMap[status] || status.toUpperCase()} olarak güncellendi.`, false);
        loadBoard();
    } catch (err) {
        showFeedback(err.message, true);
    }
}

// --- Live Board Table Render & Category Tab Management ---
let latestBoard = {};
let activeCategoryTab = null;

function statusRowClass(status, hasTouched, isUnknown) {
    const classes = [];
    if (isUnknown) classes.push('row-unknown');
    if (status === 'dnf') classes.push('row-dnf');
    else if (status === 'dns') classes.push('row-dns');
    else if (status === 'dq') classes.push('row-dq');
    else if (status === 'otl') classes.push('row-otl');
    else if (hasTouched) classes.push('row-touched');
    return classes.join(' ');
}

function getCombinedAllCategoriesGroup() {
    const combined = { active: [], not_started: [], otl: [], dnf: [], dns: [], dq: [] };

    Object.keys(latestBoard || {}).forEach(catName => {
        const catData = latestBoard[catName] || {};
        ['active', 'not_started', 'otl', 'dnf', 'dns', 'dq'].forEach(key => {
            (catData[key] || []).forEach(athlete => {
                combined[key].push({
                    ...athlete,
                    category_name: catName
                });
            });
        });
    });

    function timeToSeconds(timeStr) {
        if (!timeStr || timeStr === '-') return 99999999;
        let str = String(timeStr).trim();
        if (str.startsWith('+')) str = str.substring(1);
        let hours = 0;
        if (str.includes('h')) {
            const parts = str.split('h');
            hours = parseFloat(parts[0]) || 0;
            str = parts[1] || '';
        }
        if (str.includes("'") || str.includes('"')) {
            let minutes = 0, seconds = 0, ms = 0;
            if (str.includes("'")) {
                const mParts = str.split("'");
                minutes = parseFloat(mParts[0]) || 0;
                str = mParts[1] || '';
            }
            if (str.includes('"')) {
                const secParts = str.split('"');
                seconds = parseFloat(secParts[0]) || 0;
                if (secParts[1] && secParts[1].startsWith('.')) {
                    ms = parseFloat(secParts[1]) || 0;
                }
            } else if (str) {
                seconds = parseFloat(str) || 0;
            }
            return hours * 3600 + minutes * 60 + seconds + ms;
        }
        if (str.includes(':')) {
            const parts = str.split(':').map(Number);
            let secAcc = 0.0;
            for (const part of parts) {
                if (!isNaN(part)) secAcc = secAcc * 60 + part;
            }
            return hours * 3600 + secAcc;
        }
        return parseFloat(str) || 99999999;
    }

    function getClientRaceType() {
        if (window.ApplicationState && window.ApplicationState.state) {
            const ar = window.ApplicationState.state.activeRace;
            const sw = window.ApplicationState.state.stopwatchState;
            if (ar?.is_time_trial || sw?.is_time_trial) return 'zamana_karsi';
            const raceType = (ar?.race_type || '').toLowerCase();
            if (raceType.includes('zamana karşı') || raceType.includes('zamana karsi') || raceType.includes('time trial')) return 'zamana_karsi';
            if (raceType.includes('tek geçiş') || raceType.includes('tek gecis') || raceType.includes('point to point') || ar?.is_lap_race === false) return 'tek_gecis';
        }
        return 'turlu';
    }

    const clientRaceType = getClientRaceType();

    if (clientRaceType === 'zamana_karsi') {
        combined.active.sort((a, b) => {
            const aFin = a.status === 'finished' && a.elapsed_time && a.elapsed_time !== '-';
            const bFin = b.status === 'finished' && b.elapsed_time && b.elapsed_time !== '-';
            if (aFin && !bFin) return -1;
            if (!aFin && bFin) return 1;
            if (aFin && bFin) {
                return timeToSeconds(a.elapsed_time) - timeToSeconds(b.elapsed_time);
            }
            return (Number(a.bib_number) || 0) - (Number(b.bib_number) || 0);
        });

        let rankCount = 0;
        combined.active.forEach(e => {
            if (e.status === 'finished' && e.elapsed_time && e.elapsed_time !== '-') {
                rankCount++;
                e.category_position = rankCount;
            } else {
                e.category_position = '-';
            }
        });
    } else if (clientRaceType === 'tek_gecis') {
        combined.active.sort((a, b) => {
            const aFin = (a.status === 'finished' || (a.lap_count && a.lap_count >= 1)) && a.elapsed_time && a.elapsed_time !== '-';
            const bFin = (b.status === 'finished' || (b.lap_count && b.lap_count >= 1)) && b.elapsed_time && b.elapsed_time !== '-';
            if (aFin && !bFin) return -1;
            if (!aFin && bFin) return 1;
            if (aFin && bFin) {
                return timeToSeconds(a.elapsed_time) - timeToSeconds(b.elapsed_time);
            }
            return (Number(a.bib_number) || 0) - (Number(b.bib_number) || 0);
        });

        combined.active.forEach((e, idx) => {
            e.category_position = idx + 1;
        });
    } else {
        // Turlu Yarış: Sort active tier by lap_count DESC, elapsed_time ASC
        combined.active.sort((a, b) => {
            const lapsA = Number(a.lap_count) || 0;
            const lapsB = Number(b.lap_count) || 0;
            if (lapsB !== lapsA) {
                return lapsB - lapsA;
            }
            return timeToSeconds(a.elapsed_time) - timeToSeconds(b.elapsed_time);
        });

        // Assign overall rank 1..N for active tier
        combined.active.forEach((e, idx) => {
            e.category_position = idx + 1;
        });
    }

    // Sort OTL group: latest OTL first (otl_timestamp DESC)
    combined.otl.sort((a, b) => {
        const tsA = a.otl_timestamp || 0;
        const tsB = b.otl_timestamp || 0;
        if (tsA !== tsB) return tsB - tsA;
        return (Number(a.bib_number) || 0) - (Number(b.bib_number) || 0);
    });

    combined.not_started.sort((a, b) => (Number(a.bib_number) || 0) - (Number(b.bib_number) || 0));
    combined.dnf.sort((a, b) => (b.lap_count || 0) - (a.lap_count || 0));
    combined.dns.sort((a, b) => (Number(a.bib_number) || 0) - (Number(b.bib_number) || 0));
    combined.dq.sort((a, b) => (Number(a.bib_number) || 0) - (Number(b.bib_number) || 0));

    return combined;
}

function renderCategoryTable(category, groups) {
    const isAllCategories = category === '__all__';
    const allRows = [
        ...(groups?.active || []),
        ...(groups?.not_started || []),
        ...(groups?.otl || []),
        ...(groups?.dnf || []),
        ...(groups?.dns || []),
        ...(groups?.dq || [])
    ];

    const layout = window.ColumnManager ? window.ColumnManager.getLayout('race') : [];
    const visibleCols = layout.filter(col => col.visible !== false);

    let html = `<div class="category-group">
        <div class="data-table-wrap no-scroll">
        <table class="data-table">
        <colgroup>`;

    visibleCols.forEach(col => {
        html += `<col data-key="${col.key}" style="width:${col.width}px;">`;
    });
    html += `<col class="col-settings" style="width:40px;"></colgroup><thead><tr>`;

    visibleCols.forEach(col => {
        const alignClass = window.ColumnManager ? window.ColumnManager.getColAlignClass(col.key) : 'col-left';
        html += `<th data-key="${col.key}" style="width:${col.width}px;" class="${alignClass}" draggable="true">
            <span class="th-label">${col.label}</span>
            <span class="col-resizer" data-key="${col.key}"></span>
        </th>`;
    });

    html += `<th class="th-col-settings col-center" style="width:40px;">
        <button type="button" class="btn-col-settings" title="Sütunları Düzenle" aria-label="Sütunları Düzenle">${slidersSvg}</button>
    </th>`;

    html += `</tr></thead><tbody>`;

    const colspanCount = visibleCols.length + 1;

    if (allRows.length === 0) {
        html += `<tr><td colspan="${colspanCount}" class="col-center">Henüz gösterilecek sporcu yok.</td></tr>`;
    }

    allRows.forEach(e => {
        const touched = e.lap_count > 0 || ['dnf', 'dns', 'dq'].includes(e.status) || e.status === 'started';
        const catNameForUnknown = e.category_name || category;
        const isUnknown = e.is_unknown || e.first_name === 'Unknown' || e.last_name === 'Unknown' || catNameForUnknown === 'Unknown';
        const rowClass = statusRowClass(e.status, touched, isUnknown);
        const isFinished = e.status === 'finished';
        const flagHtml = isFinished ? ' <span class="finish-flag" title="Bitirdi">🏁</span>' : '';

        let statusBadgeHtml = '<span class="status-pill status-registered">Kayıtlı</span>';
        if (e.status === 'finished') {
            statusBadgeHtml = '<span class="status-pill status-finished">Bitirdi 🏁</span>';
        } else if (e.status === 'started') {
            statusBadgeHtml = '<span class="status-pill status-active">Start Aldı</span>';
        } else if (e.status === 'dnf') {
            statusBadgeHtml = '<span class="status-pill status-dnf">DNF</span>';
        } else if (e.status === 'dns') {
            statusBadgeHtml = '<span class="status-pill status-dns">DNS</span>';
        } else if (e.status === 'dq') {
            statusBadgeHtml = '<span class="status-pill status-dq">DQ</span>';
        } else if (e.status === 'otl') {
            statusBadgeHtml = '<span class="status-pill status-otl">OTL</span>';
        } else if (e.lap_count > 0) {
            statusBadgeHtml = '<span class="status-pill status-active">Yarışta</span>';
        }

        html += `<tr class="${rowClass}" data-athlete-id="${e.athlete_id}" data-bib="${e.bib_number}" data-full-name="${e.first_name} ${e.last_name}" data-lap-id="${e.latest_lap_id || ''}" oncontextmenu="return false;">`;

        visibleCols.forEach(col => {
            const alignClass = window.ColumnManager ? window.ColumnManager.getColAlignClass(col.key) : 'col-left';
            let val = '-';
            switch (col.key) {
                case 'category_position':
                    val = e.status === 'otl' ? 'OTL' : (e.category_position ?? '-');
                    break;
                case 'bib_number':
                    val = `<strong>${e.bib_number}</strong>${flagHtml}`;
                    break;
                case 'first_name':
                    val = e.first_name || '-';
                    break;
                case 'last_name':
                    val = e.last_name || '-';
                    break;
                case 'license_number':
                    val = e.license_number || '-';
                    break;
                case 'team':
                    val = e.team || '-';
                    break;
                case 'category_name':
                    val = e.category_name || '-';
                    break;
                case 'lap_count':
                    val = e.lap_count != null && e.lap_count !== '' ? e.lap_count : (e.status === 'otl' ? '-' : 0);
                    break;
                case 'athlete_start_time':
                    val = e.athlete_start_time || '-';
                    break;
                case 'raw_time':
                    val = e.raw_time || '-';
                    break;
                case 'elapsed_time':
                    val = e.elapsed_time || '-';
                    break;
                case 'gap':
                    val = e.gap || '-';
                    break;
                case 'last_lap_time':
                    val = e.last_lap_time || '-';
                    break;
                case 'status':
                    val = statusBadgeHtml;
                    break;
                default:
                    val = e[col.key] ?? '-';
            }
            html += `<td class="${alignClass}">${val}</td>`;
        });

        html += `<td class="td-col-settings col-center"></td></tr>`;
    });

    html += '</tbody></table></div></div>';
    return html;
}

let hoveredCategoryTab = null;

function getCategoryStats(catName) {
    let allAthletes = [];
    if (catName === '__all__') {
        Object.keys(latestBoard || {}).forEach(k => {
            const catData = latestBoard[k] || {};
            allAthletes.push(
                ...(catData.active || []),
                ...(catData.not_started || []),
                ...(catData.dnf || []),
                ...(catData.dns || []),
                ...(catData.dq || [])
            );
        });
    } else {
        const catData = latestBoard[catName] || {};
        allAthletes = [
            ...(catData.active || []),
            ...(catData.not_started || []),
            ...(catData.dnf || []),
            ...(catData.dns || []),
            ...(catData.dq || [])
        ];
    }

    const total = allAthletes.length;
    const finished = allAthletes.filter(a => ['finished', 'dnf', 'dns', 'dq'].includes(a.status)).length;
    const missing = Math.max(0, total - finished);

    return { total, finished, missing };
}

function updateCategoryTooltipContent(catName) {
    const tooltipEl = document.getElementById('categoryTabTooltip');
    if (!tooltipEl || !catName) return;

    const stats = getCategoryStats(catName);
    const titleEl = document.getElementById('tt-cat-name');
    const totalEl = document.getElementById('tt-total');
    const finishedEl = document.getElementById('tt-finished');
    const missingEl = document.getElementById('tt-missing');

    if (titleEl) titleEl.textContent = (catName === '__all__') ? 'Tüm Sporcular' : catName;
    if (totalEl) totalEl.textContent = stats.total;
    if (finishedEl) finishedEl.textContent = stats.finished;
    if (missingEl) missingEl.textContent = stats.missing;
}

function positionTooltip(e) {
    const tooltipEl = document.getElementById('categoryTabTooltip');
    if (!tooltipEl) return;
    const padding = 12;
    let left = e.clientX + padding;
    let top = e.clientY + padding;

    const rect = tooltipEl.getBoundingClientRect();
    if (left + rect.width > window.innerWidth - 10) {
        left = e.clientX - rect.width - 10;
    }
    if (top + rect.height > window.innerHeight - 10) {
        top = e.clientY - rect.height - 10;
    }

    tooltipEl.style.left = `${Math.max(10, left)}px`;
    tooltipEl.style.top = `${Math.max(10, top)}px`;
}

let dashboardCategoriesList = [];
async function loadDashboardCategories() {
    try {
        const cats = await api('/api/categories');
        if (Array.isArray(cats)) dashboardCategoriesList = cats;
    } catch (e) {
        dashboardCategoriesList = [];
    }
}

function renderCategoryTabs(categoryNames) {
    const tabsBar = document.getElementById('categoryTabsBar');
    const tabsActions = document.getElementById('categoryTabsActions');
    const tabsNav = document.getElementById('categoryTabsNav');

    if (!tabsBar || !tabsNav) return;

    if (categoryNames.length === 0) {
        tabsBar.style.display = 'none';
        if (tabsActions) tabsActions.style.display = 'none';
        return;
    }

    tabsBar.style.display = 'block';
    if (tabsActions) tabsActions.style.display = 'flex';

    const allTabKeys = ['__all__', ...categoryNames];

    // Initial page load: select the first category.
    // Subsequent data updates / timer ticks: preserve whatever the user has chosen.
    if (activeCategoryTab === null || activeCategoryTab === undefined) {
        activeCategoryTab = categoryNames.length > 0 ? categoryNames[0] : '__all__';
    } else if (activeCategoryTab === '__all__') {
        // User selected "Tüm Sporcular" / Genel Sıralama: PRESERVED
        activeCategoryTab = '__all__';
    } else if (categoryNames.includes(activeCategoryTab)) {
        // User selected category: PRESERVED
    } else {
        // Only if category is deleted/invalid, fall back to first category
        activeCategoryTab = categoryNames.length > 0 ? categoryNames[0] : '__all__';
    }

    let tabsHtml = `<button type="button" class="category-tab ${activeCategoryTab === '__all__' ? 'active' : ''}" data-category="__all__">
        <span class="tab-name">Tüm Sporcular</span>
    </button>`;

    categoryNames.forEach(catName => {
        const isActive = catName === activeCategoryTab;
        const catObj = dashboardCategoriesList.find(c => c.name === catName);
        const color = catObj?.color || '#4f46e5';
        const colorBarHtml = `<span class="category-tab-color-bar" style="background-color: ${color};"></span>`;
        tabsHtml += `<button type="button" class="category-tab ${isActive ? 'active' : ''}" data-category="${catName}">
            <span class="tab-name">${catName}</span>
            ${colorBarHtml}
        </button>`;
    });

    tabsNav.innerHTML = tabsHtml;

    const tooltipEl = document.getElementById('categoryTabTooltip');

    tabsNav.querySelectorAll('.category-tab').forEach(btn => {
        const cat = btn.dataset.category;
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            selectCategoryTab(cat);
        });

        btn.addEventListener('mouseenter', (e) => {
            hoveredCategoryTab = cat;
            updateCategoryTooltipContent(cat);
            if (tooltipEl) tooltipEl.style.display = 'block';
            positionTooltip(e);
        });

        btn.addEventListener('mousemove', (e) => {
            positionTooltip(e);
        });

        btn.addEventListener('mouseleave', () => {
            hoveredCategoryTab = null;
            if (tooltipEl) tooltipEl.style.display = 'none';
        });
    });

    if (hoveredCategoryTab && allTabKeys.includes(hoveredCategoryTab)) {
        updateCategoryTooltipContent(hoveredCategoryTab);
    }

    const currentIndex = allTabKeys.indexOf(activeCategoryTab);
    const prevBtn = document.getElementById('btnPrevCategory');
    const nextBtn = document.getElementById('btnNextCategory');

    if (prevBtn) prevBtn.disabled = (currentIndex <= 0);
    if (nextBtn) nextBtn.disabled = (currentIndex >= allTabKeys.length - 1 || currentIndex === -1);
}

function selectCategoryTab(catName) {
    if (activeCategoryTab === catName) return;
    activeCategoryTab = catName;

    const container = document.getElementById('categoryBreakdownsContainer');
    if (container) {
        container.classList.add('switching');
        setTimeout(() => {
            renderDashboardView(true);
            container.classList.remove('switching');
        }, 60);
    } else {
        renderDashboardView(true);
    }
}

function navigateCategory(direction) {
    const definedCatNames = (dashboardCategoriesList || []).map(c => c.name);
    const boardKeys = Object.keys(latestBoard || {});
    const extraCatNames = boardKeys.filter(k => !definedCatNames.includes(k));
    const categoryNames = [...definedCatNames, ...extraCatNames];
    const allTabKeys = ['__all__', ...categoryNames];
    if (allTabKeys.length <= 1) return;

    let currentIndex = allTabKeys.indexOf(activeCategoryTab);
    if (currentIndex === -1) currentIndex = 0;

    const newIndex = currentIndex + direction;
    if (newIndex >= 0 && newIndex < allTabKeys.length) {
        const nextCat = allTabKeys[newIndex];
        selectCategoryTab(nextCat);

        setTimeout(() => {
            const activeTabBtn = Array.from(document.querySelectorAll('.category-tab')).find(btn => btn.dataset.category === nextCat);
            if (activeTabBtn) {
                activeTabBtn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
            }
        }, 70);
    }
}

function renderDashboardView(resetScroll = false) {
    const container = document.getElementById('categoryBreakdownsContainer');
    const tabsNav = document.getElementById('categoryTabsNav');
    const appContentEl = document.querySelector('.app-content');
    const definedCatNames = (dashboardCategoriesList || []).map(c => c.name);
    const boardKeys = Object.keys(latestBoard || {});
    const extraCatNames = boardKeys.filter(k => !definedCatNames.includes(k));
    const categoryNames = [...definedCatNames, ...extraCatNames];

    let tableScrollTop = 0;
    let tableScrollLeft = 0;
    let tabsScrollLeft = 0;
    let appContentScrollTop = 0;
    let windowScrollX = window.scrollX || 0;
    let windowScrollY = window.scrollY || 0;

    if (!resetScroll) {
        const tableWrap = container ? container.querySelector('.data-table-wrap') : null;
        if (tableWrap) {
            tableScrollTop = tableWrap.scrollTop;
            tableScrollLeft = tableWrap.scrollLeft;
        }
        if (tabsNav) {
            tabsScrollLeft = tabsNav.scrollLeft;
        }
        if (appContentEl) {
            appContentScrollTop = appContentEl.scrollTop;
        }
    }

    if (categoryNames.length === 0) {
        if (container) container.innerHTML = '<p class="text-muted">Henüz kategori yok - Yarış Yöneticisi\'nden bir tane oluşturun.</p>';
        renderCategoryTabs([]);
        return;
    }

    renderCategoryTabs(categoryNames);

    if (container) {
        if (activeCategoryTab === '__all__') {
            container.innerHTML = renderCategoryTable('__all__', getCombinedAllCategoriesGroup());
        } else if (latestBoard[activeCategoryTab]) {
            container.innerHTML = renderCategoryTable(activeCategoryTab, latestBoard[activeCategoryTab]);
        } else {
            container.innerHTML = '<p class="text-muted">Bu kategoride gösterilecek veri yok.</p>';
        }
        if (window.ColumnManager) {
            window.ColumnManager.attachTableListeners(container, 'race', () => renderDashboardView(true));
        }
    }

    attachContextMenuHandlers();

    if (!resetScroll) {
        const newTableWrap = container ? container.querySelector('.data-table-wrap') : null;
        if (newTableWrap) {
            newTableWrap.scrollTop = tableScrollTop;
            newTableWrap.scrollLeft = tableScrollLeft;
        }
        if (tabsNav) {
            tabsNav.scrollLeft = tabsScrollLeft;
        }
        if (appContentEl) {
            appContentScrollTop = appContentScrollTop;
        }
        window.scrollTo(windowScrollX, windowScrollY);

        requestAnimationFrame(() => {
            const wrap = container ? container.querySelector('.data-table-wrap') : null;
            if (wrap) {
                wrap.scrollTop = tableScrollTop;
                wrap.scrollLeft = tableScrollLeft;
            }
            if (tabsNav) tabsNav.scrollLeft = tabsScrollLeft;
            if (appContentEl) appContentEl.scrollTop = appContentScrollTop;
            window.scrollTo(windowScrollX, windowScrollY);
        });
    }
}

async function loadBoard() {
    try {
        latestBoard = await api('/api/timing/board');
        await loadDashboardCategories();
    } catch (e) {
        const container = document.getElementById('categoryBreakdownsContainer');
        if (container) container.innerHTML = '<p class="text-muted">Açık bir yarış yok.</p>';
        renderCategoryTabs([]);
        return;
    }

    renderDashboardView();
}

document.getElementById('btnPrevCategory')?.addEventListener('click', () => navigateCategory(-1));
document.getElementById('btnNextCategory')?.addEventListener('click', () => navigateCategory(1));

document.addEventListener('keydown', (e) => {
    if (e.ctrlKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        const activeEl = document.activeElement;
        const isInput = activeEl && (
            ['INPUT', 'TEXTAREA', 'SELECT'].includes(activeEl.tagName) ||
            activeEl.isContentEditable
        );

        if (!isInput) {
            e.preventDefault();
            if (e.key === 'ArrowLeft') {
                navigateCategory(-1);
            } else if (e.key === 'ArrowRight') {
                navigateCategory(1);
            }
        }
    }
});

setInterval(loadBoard, 2000);
loadBoard();

// --- Right-click context menu ---
let contextTargetRow = null;

function attachContextMenuHandlers() {
    document.querySelectorAll('#categoryBreakdownsContainer tbody tr[data-athlete-id]').forEach(row => {
        row.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            e.stopPropagation();
            contextTargetRow = row;
            const menu = document.getElementById('athleteContextMenu');
            if (!menu) return;

            // Display initially hidden to calculate dimensions accurately
            menu.style.display = 'block';
            menu.style.visibility = 'hidden';

            const menuWidth = menu.offsetWidth || 190;
            const menuHeight = menu.offsetHeight || 280;

            const vpWidth = window.innerWidth;
            const vpHeight = window.innerHeight;

            const clientX = e.clientX;
            const clientY = e.clientY;

            // Position X (Horizontal)
            let posX = clientX;
            if (clientX + menuWidth > vpWidth - 10) {
                posX = Math.max(10, clientX - menuWidth);
            }

            // Position Y (Vertical)
            let posY = clientY;
            if (clientY + menuHeight > vpHeight - 10) {
                posY = Math.max(10, clientY - menuHeight);
            }

            menu.style.maxHeight = `calc(100vh - 20px)`;
            menu.style.left = `${posX}px`;
            menu.style.top = `${posY}px`;
            menu.style.visibility = 'visible';
        });
    });
}

document.addEventListener('click', () => {
    const menu = document.getElementById('athleteContextMenu');
    if (menu) menu.style.display = 'none';
});

window.addEventListener('resize', () => {
    const menu = document.getElementById('athleteContextMenu');
    if (menu) menu.style.display = 'none';
});

window.addEventListener('scroll', () => {
    const menu = document.getElementById('athleteContextMenu');
    if (menu) menu.style.display = 'none';
}, true);

document.getElementById('ctxAddLap')?.addEventListener('click', () => {
    if (!contextTargetRow) return;
    document.getElementById('manualLapTitle').textContent = `Tur Ekle - Numara ${contextTargetRow.dataset.bib}`;
    document.getElementById('manualLapTimeInput').value = '';
    const ov = document.getElementById('manualLapOverlay');
    if (ov) {
        ov.dataset.bib = contextTargetRow.dataset.bib;
        ov.classList.add('active');
        ov.style.display = 'flex';
    }
});

document.getElementById('ctxRemoveLap')?.addEventListener('click', async () => {
    if (!contextTargetRow) return;
    const lapId = contextTargetRow.dataset.lapId;
    if (!lapId) {
        await dialogs.alert('Bu sporcunun silinecek bir turu yok.');
        return;
    }
    if (!await dialogs.confirm(`${contextTargetRow.dataset.bib} numaralı sporcunun son turu silinsin mi? Kayıt Defteri sayfasında kalmaya devam edecek.`)) return;
    try {
        await api(`/api/laps/${lapId}`, { method: 'DELETE' });
        loadBoard();
    } catch (e) { await dialogs.alert(e.message); }
});

document.getElementById('ctxSetDnf')?.addEventListener('click', () => {
    if (!contextTargetRow) return;
    applyStatus(contextTargetRow.dataset.bib, 'dnf');
});

document.getElementById('ctxSetDns')?.addEventListener('click', () => {
    if (!contextTargetRow) return;
    applyStatus(contextTargetRow.dataset.bib, 'dns');
});

document.getElementById('ctxSetDq')?.addEventListener('click', () => {
    if (!contextTargetRow) return;
    applyStatus(contextTargetRow.dataset.bib, 'dq');
});

document.getElementById('ctxSetOtl')?.addEventListener('click', () => {
    if (!contextTargetRow) return;
    applyStatus(contextTargetRow.dataset.bib, 'otl');
});

document.getElementById('ctxResetStatus')?.addEventListener('click', () => {
    if (!contextTargetRow) return;
    applyStatus(contextTargetRow.dataset.bib, 'registered');
});

document.getElementById('ctxSwapIdentity')?.addEventListener('click', () => {
    if (!contextTargetRow) return;
    const bib = contextTargetRow.dataset.bib;
    const fullName = contextTargetRow.dataset.fullName;
    document.getElementById('swapSourceAthleteText').value = `#${bib} - ${fullName}`;
    document.getElementById('swapTargetBibInput').value = '';
    const ov = document.getElementById('swapIdentityOverlay');
    if (ov) {
        ov.dataset.sourceBib = bib;
        ov.classList.add('active');
        ov.style.display = 'flex';
    }
});

// --- Manual Lap Entry Tabs & Confirm ---
let manualLapMode = 'clock'; // 'clock' or 'elapsed'

const tabOptionClock = document.getElementById('tabOptionClock');
const tabOptionElapsed = document.getElementById('tabOptionElapsed');

if (tabOptionClock && tabOptionElapsed) {
    tabOptionClock.addEventListener('click', () => {
        manualLapMode = 'clock';
        tabOptionClock.className = 'btn btn-sm btn-primary active';
        tabOptionElapsed.className = 'btn btn-sm btn-secondary';
        document.getElementById('lblManualTimeInput').textContent = 'Gerçek Geçiş Saati (Örn: 09:15:30):';
        document.getElementById('manualLapHint').textContent = 'Geçiş anındaki bilgisayar saatini girin.';
    });

    tabOptionElapsed.addEventListener('click', () => {
        manualLapMode = 'elapsed';
        tabOptionElapsed.className = 'btn btn-sm btn-primary active';
        tabOptionClock.className = 'btn btn-sm btn-secondary';
        document.getElementById('lblManualTimeInput').textContent = 'Geçen Süre (Örn: 00:15:30 veya 15\'30"):';
        document.getElementById('manualLapHint').textContent = 'Sporcunun başlangıçtan itibaren geçen süresini girin.';
    });
}

function closeManualLapModal() {
    const ov = document.getElementById('manualLapOverlay');
    if (ov) {
        ov.classList.remove('active');
        ov.style.display = 'none';
    }
}

document.getElementById('btnCancelManualLap')?.addEventListener('click', closeManualLapModal);
const btnCloseManualLap = document.getElementById('btnCloseManualLap');
if (btnCloseManualLap) btnCloseManualLap.addEventListener('click', closeManualLapModal);

document.getElementById('btnConfirmManualLap')?.addEventListener('click', async () => {
    const overlay = document.getElementById('manualLapOverlay');
    if (!overlay) return;
    const bib = overlay.dataset.bib;
    const inputEl = document.getElementById('manualLapTimeInput');
    const rawTime = inputEl ? inputEl.value.trim() : '';
    if (!rawTime) { await dialogs.alert('Bir zaman değeri girin.'); return; }

    try {
        await api('/api/timing/manual-lap', {
            method: 'POST',
            body: JSON.stringify({ bib_number: bib, raw_time: rawTime, mode: manualLapMode })
        });
        closeManualLapModal();
        loadBoard();
    } catch (e) { await dialogs.alert(e.message); }
});

// --- Swap Athlete Identity Modal ---
function closeSwapIdentityModal() {
    const overlay = document.getElementById('swapIdentityOverlay');
    if (overlay) {
        overlay.classList.remove('active');
        overlay.style.display = 'none';
    }
}

document.getElementById('btnCancelSwapIdentity')?.addEventListener('click', closeSwapIdentityModal);
const btnCloseSwapIdentity = document.getElementById('btnCloseSwapIdentity');
if (btnCloseSwapIdentity) btnCloseSwapIdentity.addEventListener('click', closeSwapIdentityModal);

document.getElementById('btnConfirmSwapIdentity')?.addEventListener('click', async () => {
    const overlay = document.getElementById('swapIdentityOverlay');
    if (!overlay) return;
    const sourceBib = overlay.dataset.sourceBib;
    const targetInput = document.getElementById('swapTargetBibInput');
    const targetBib = targetInput ? targetInput.value.trim() : '';

    if (!targetBib) {
        await dialogs.alert('Lütfen hedef sırt numarasını girin.');
        return;
    }

    try {
        const res = await api('/api/athletes/swap-identity', {
            method: 'POST',
            body: JSON.stringify({ source_bib: sourceBib, target_bib: targetBib })
        });
        await dialogs.alert(res.message);
        closeSwapIdentityModal();
        loadBoard();
    } catch (e) {
        await dialogs.alert(e.message);
    }
});
