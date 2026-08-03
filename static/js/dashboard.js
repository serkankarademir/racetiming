// dashboard.js - Race page timing & live board management

async function api(path, options = {}) {
    const res = await fetch(path, {
        headers: { 'Content-Type': 'application/json' },
        ...options,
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
        showFeedback(`Numara #${bibNumber} için kayıtlı sporcu yok`, true);
        window._feedbackKeepAlive = true;
    }
}

// --- Stopwatch: server-backed ---
async function refreshClock() {
    try {
        const state = await api('/api/timing/clock');
        document.getElementById('stopwatchDisplay').textContent = state.elapsed_time;
        document.getElementById('startBtn').disabled = state.running;
        document.getElementById('stopBtn').disabled = !state.running;
    } catch (e) { /* no active project */ }
}

// --- Race Start Dialog with Keyboard Shortcuts ---
function openStartModal() {
    const modal = document.getElementById('raceStartOverlay');
    modal.style.display = 'flex';
    document.addEventListener('keydown', handleStartModalKeydown);
}

function closeStartModal() {
    const modal = document.getElementById('raceStartOverlay');
    modal.style.display = 'none';
    document.removeEventListener('keydown', handleStartModalKeydown);
}

function handleStartModalKeydown(e) {
    if (e.key === 'Enter') {
        e.preventDefault();
        confirmStartRace();
    } else if (e.key === 'Escape') {
        e.preventDefault();
        closeStartModal();
    }
}

async function confirmStartRace() {
    const mode = document.querySelector('input[name="startMode"]:checked').value;
    const payload = {};
    if (mode === 'custom') {
        const value = document.getElementById('customStartTimeInput').value;
        if (!value) { await dialogs.alert('Bir başlangıç saati girin.'); return; }
        payload.custom_start_time = value;
    }
    try {
        await api('/api/timing/clock/start', { method: 'POST', body: JSON.stringify(payload) });
        closeStartModal();
        refreshClock();
    } catch (e) {
        await dialogs.alert(e.message);
    }
}

document.getElementById('startBtn')?.addEventListener('click', openStartModal);
document.getElementById('btnCancelStart')?.addEventListener('click', closeStartModal);
const btnCloseStartModal = document.getElementById('btnCloseStartModal');
if (btnCloseStartModal) btnCloseStartModal.addEventListener('click', closeStartModal);
document.getElementById('btnConfirmStart')?.addEventListener('click', confirmStartRace);

document.querySelectorAll('input[name="startMode"]').forEach(radio => {
    radio.addEventListener('change', () => {
        const checkedRadio = document.querySelector('input[name="startMode"]:checked');
        const isCustom = checkedRadio && checkedRadio.value === 'custom';
        const customGroup = document.getElementById('customStartTimeGroup');
        if (customGroup) customGroup.style.display = isCustom ? '' : 'none';
    });
});

document.getElementById('stopBtn')?.addEventListener('click', async () => {
    if (!await dialogs.confirm('Yarış kronometresi durdurulsun mu? Start tekrar basılana kadar tur kayıtları bu zamanda donacak.')) return;
    await api('/api/timing/clock/stop', { method: 'POST' });
    refreshClock();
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
        bibInput.focus();
    });
}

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
let activeCategoryTab = localStorage.getItem('race_active_category_tab') || null;

function statusRowClass(status, hasTouched) {
    if (status === 'dnf') return 'row-dnf';
    if (status === 'dns') return 'row-dns';
    if (status === 'dq') return 'row-dq';
    if (hasTouched) return 'row-touched';
    return '';
}

function renderCategoryTable(category, groups) {
    const allRows = [
        ...(groups?.active || []),
        ...(groups?.not_started || []),
        ...(groups?.dnf || []),
        ...(groups?.dns || []),
        ...(groups?.dq || [])
    ];

    let html = `<div class="category-group">
        <div class="data-table-wrap no-scroll">
        <table class="data-table" style="table-layout:auto;">
        <thead><tr>
            <th style="width:60px;">Sıra</th>
            <th style="width:75px;">Numara</th>
            <th>Ad</th>
            <th>Soyad</th>
            <th>Lisans No</th>
            <th>Takım</th>
            <th style="width:60px;">Tur</th>
            <th style="width:110px;" class="saga-yasla">Zaman</th>
            <th style="width:100px;" class="saga-yasla">Fark</th>
            <th style="width:110px;" class="saga-yasla">Son Tur</th>
            <th style="width:100px;" class="saga-yasla">Durum</th>
        </tr></thead>
        <tbody>`;

    if (allRows.length === 0) {
        html += '<tr><td colspan="11" style="text-align:center;">Bu kategoride henüz sporcu yok.</td></tr>';
    }

    allRows.forEach(e => {
        const touched = e.lap_count > 0 || ['dnf', 'dns', 'dq'].includes(e.status);
        const rowClass = statusRowClass(e.status, touched);
        const isFinished = e.status === 'finished';
        const flagHtml = isFinished ? ' <span class="finish-flag" title="Bitirdi">🏁</span>' : '';

        let statusBadgeHtml = '<span class="status-pill status-registered">Kayıtlı</span>';
        if (e.status === 'finished') {
            statusBadgeHtml = '<span class="status-pill status-finished">Bitirdi 🏁</span>';
        } else if (e.status === 'dnf') {
            statusBadgeHtml = '<span class="status-pill status-dnf">DNF</span>';
        } else if (e.status === 'dns') {
            statusBadgeHtml = '<span class="status-pill status-dns">DNS</span>';
        } else if (e.status === 'dq') {
            statusBadgeHtml = '<span class="status-pill status-dq">DQ</span>';
        } else if (e.lap_count > 0) {
            statusBadgeHtml = '<span class="status-pill status-active">Yarışta</span>';
        }

        html += `<tr class="${rowClass}" data-athlete-id="${e.athlete_id}" data-bib="${e.bib_number}" data-full-name="${e.first_name} ${e.last_name}" data-lap-id="${e.latest_lap_id || ''}" oncontextmenu="return false;">
            <td>${e.category_position}</td>
            <td><strong>${e.bib_number}</strong>${flagHtml}</td>
            <td>${e.first_name}</td>
            <td>${e.last_name}</td>
            <td>${e.license_number || '-'}</td>
            <td>${e.team || '-'}</td>
            <td>${e.lap_count}</td>
            <td class="saga-yasla">${e.elapsed_time}</td>
            <td class="saga-yasla">${e.gap || '-'}</td>
            <td class="saga-yasla">${e.last_lap_time}</td>
            <td class="saga-yasla">${statusBadgeHtml}</td>
        </tr>`;
    });

    html += '</tbody></table></div></div>';
    return html;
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

    if (!activeCategoryTab || !categoryNames.includes(activeCategoryTab)) {
        activeCategoryTab = categoryNames[0];
        localStorage.setItem('race_active_category_tab', activeCategoryTab);
    }

    let tabsHtml = '';
    categoryNames.forEach(catName => {
        const catData = latestBoard[catName] || {};
        const allAthletes = [
            ...(catData.active || []),
            ...(catData.not_started || []),
            ...(catData.dnf || []),
            ...(catData.dns || []),
            ...(catData.dq || [])
        ];

        const totalAthletes = allAthletes.length;
        const finishedAthletes = allAthletes.filter(a => a.status === 'finished').length;

        let badgeStr = `${totalAthletes}`;
        if (finishedAthletes > 0) {
            badgeStr = `${totalAthletes} • ${finishedAthletes} Bitirdi`;
        }

        const isActive = catName === activeCategoryTab;

        tabsHtml += `<button type="button" class="category-tab ${isActive ? 'active' : ''}" data-category="${catName}">
            <span class="tab-name">${catName}</span>
            <span class="tab-badge">${badgeStr}</span>
        </button>`;
    });

    tabsNav.innerHTML = tabsHtml;

    tabsNav.querySelectorAll('.category-tab').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            const cat = btn.dataset.category;
            selectCategoryTab(cat);
        });
    });

    const currentIndex = categoryNames.indexOf(activeCategoryTab);
    const prevBtn = document.getElementById('btnPrevCategory');
    const nextBtn = document.getElementById('btnNextCategory');

    if (prevBtn) prevBtn.disabled = (currentIndex <= 0);
    if (nextBtn) nextBtn.disabled = (currentIndex >= categoryNames.length - 1 || currentIndex === -1);
}

function selectCategoryTab(catName) {
    if (activeCategoryTab === catName) return;
    activeCategoryTab = catName;
    localStorage.setItem('race_active_category_tab', activeCategoryTab);

    const container = document.getElementById('categoryBreakdownsContainer');
    if (container) {
        container.classList.add('switching');
        setTimeout(() => {
            renderDashboardView();
            container.classList.remove('switching');
        }, 60);
    } else {
        renderDashboardView();
    }
}

function navigateCategory(direction) {
    const categoryNames = Object.keys(latestBoard || {});
    if (categoryNames.length <= 1) return;

    let currentIndex = categoryNames.indexOf(activeCategoryTab);
    if (currentIndex === -1) currentIndex = 0;

    const newIndex = currentIndex + direction;
    if (newIndex >= 0 && newIndex < categoryNames.length) {
        const nextCat = categoryNames[newIndex];
        selectCategoryTab(nextCat);

        setTimeout(() => {
            const activeTabBtn = Array.from(document.querySelectorAll('.category-tab')).find(btn => btn.dataset.category === nextCat);
            if (activeTabBtn) {
                activeTabBtn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
            }
        }, 70);
    }
}

function renderDashboardView() {
    const container = document.getElementById('categoryBreakdownsContainer');
    const categoryNames = Object.keys(latestBoard || {});

    if (categoryNames.length === 0) {
        if (container) container.innerHTML = '<p class="text-muted">Henüz kategori yok - Yarış Yöneticisi\'nden bir tane oluşturun.</p>';
        renderCategoryTabs([]);
        return;
    }

    renderCategoryTabs(categoryNames);

    if (container) {
        if (latestBoard[activeCategoryTab]) {
            container.innerHTML = renderCategoryTable(activeCategoryTab, latestBoard[activeCategoryTab]);
        } else {
            container.innerHTML = '<p class="text-muted">Bu kategoride gösterilecek veri yok.</p>';
        }
    }

    attachContextMenuHandlers();
}

async function loadBoard() {
    try {
        latestBoard = await api('/api/timing/board');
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
            contextTargetRow = row;
            const menu = document.getElementById('athleteContextMenu');
            menu.style.left = `${e.pageX}px`;
            menu.style.top = `${e.pageY}px`;
            menu.style.display = 'block';
        });
    });
}

document.addEventListener('click', () => {
    const menu = document.getElementById('athleteContextMenu');
    if (menu) menu.style.display = 'none';
});

document.getElementById('ctxAddLap')?.addEventListener('click', () => {
    if (!contextTargetRow) return;
    document.getElementById('manualLapTitle').textContent = `Tur Ekle - Numara ${contextTargetRow.dataset.bib}`;
    document.getElementById('manualLapTimeInput').value = '';
    document.getElementById('manualLapOverlay').dataset.bib = contextTargetRow.dataset.bib;
    document.getElementById('manualLapOverlay').style.display = 'flex';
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
    document.getElementById('swapIdentityOverlay').dataset.sourceBib = bib;
    document.getElementById('swapIdentityOverlay').style.display = 'flex';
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
    document.getElementById('manualLapOverlay').style.display = 'none';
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
    if (overlay) overlay.style.display = 'none';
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
        await dialogs.alert('Lütfen hedef göğüs numarasını girin.');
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
