// sonuclar.js - Results page with Permanent Single State Filter Architecture

const slidersSvg = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/></svg>`;

let isLapRace = true;
let activeProjectConfig = null;
let activeCategories = [];

// Single Source of Truth for Results Filter State
const resultsFilterState = {
    viewMode: 'category', // 'category', 'overall', 'team', 'fastest'
    categoryName: '',     // '' = Global Tüm Sporcular (Overall / all athletes), 'Name' = specific category
    categoryId: null,
    subcategoryName: null,// null = all subcategories in category, 'Name' = specific subcategory
    subcategoryId: null,
    team: ''              // Team name (or '' for all)
};

window.clientTZ = window.clientTZ || ((typeof Intl !== 'undefined' && Intl.DateTimeFormat) ? Intl.DateTimeFormat().resolvedOptions().timeZone : 'UTC');
var clientTZ = window.clientTZ;
if (typeof document !== 'undefined') {
    document.cookie = `app_timezone=${encodeURIComponent(clientTZ)}; path=/; max-age=31536000`;
}

function escapeHtml(str) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

async function api(path, options = {}) {
    const headers = {
        'X-Timezone': clientTZ,
        ...(options.headers || {})
    };
    const res = await fetch(path, {
        ...options,
        headers
    });
    if (!res.ok) return null;
    return res.json();
}

async function loadRaceType() {
    if (window.IS_PUBLIC_VIEW) {
        return;
    }
    const projectData = await api('/api/project');
    if (projectData && projectData.active) {
        activeProjectConfig = projectData.active;
        window.activeProjectConfig = projectData.active;
        isLapRace = activeProjectConfig.is_lap_race !== false;
    }
    const cats = await api('/api/categories');
    if (cats) activeCategories = cats;
}

function statusBadge(status) {
    return '';
}

function formatTimeSecs(totalSeconds) {
    if (totalSeconds == null || isNaN(totalSeconds) || totalSeconds < 0) return '-';
    const hrs = Math.floor(totalSeconds / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    const secs = Math.floor(totalSeconds % 60);
    const ms = Math.round((totalSeconds - Math.floor(totalSeconds)) * 1000);

    const pad = (num, size = 2) => String(num).padStart(size, '0');
    let str = '';
    if (hrs > 0) {
        str += `${hrs}h`;
    }
    str += `${pad(mins)}'${pad(secs)}"`;
    str += `.${pad(ms, 3)}`;
    return str;
}

function formatWholeSecs(totalSeconds) {
    if (totalSeconds == null || isNaN(totalSeconds) || totalSeconds < 0) return '-';
    const hrs = Math.floor(totalSeconds / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    const secs = Math.floor(totalSeconds % 60);
    const pad = (num, size = 2) => String(num).padStart(size, '0');
    let str = '';
    if (hrs > 0) {
        str += `${hrs}h`;
    }
    str += `${pad(mins)}'${pad(secs)}"`;
    return str;
}

function parseTimeToSeconds(timeStr, adjustedSeconds = null) {
    if (typeof adjustedSeconds === 'number' && adjustedSeconds > 0) {
        return adjustedSeconds;
    }
    if (!timeStr || timeStr === '-' || timeStr === '') return 99999999;
    let str = String(timeStr).trim();
    if (str.startsWith('+')) str = str.substring(1).trim();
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
    const parsed = parseFloat(str);
    return isNaN(parsed) ? 99999999 : parsed;
}

function formatGapSecs(gapSeconds) {
    if (gapSeconds == null || isNaN(gapSeconds) || gapSeconds <= 0.0001) return '-';
    gapSeconds = Math.max(0.0, Number(gapSeconds) || 0.0);
    const isTT = Boolean(activeProjectConfig?.is_time_trial || window.currentRaceType === 'zamana_karsi');
    const pad = (num, size = 2) => String(num).padStart(size, '0');
    
    if (isTT) {
        let totalMs = Math.round(gapSeconds * 1000);
        let ms = totalMs % 1000;
        let totalSecs = Math.floor(totalMs / 1000);
        let hrs = Math.floor(totalSecs / 3600);
        let mins = Math.floor((totalSecs % 3600) / 60);
        let secs = totalSecs % 60;
        if (hrs > 0) {
            return `+${hrs}h${pad(mins)}'${pad(secs)}".${pad(ms, 3)}`;
        }
        return `+${pad(mins)}'${pad(secs)}".${pad(ms, 3)}`;
    } else {
        let wholeSeconds = Math.round(gapSeconds);
        let hrs = Math.floor(wholeSeconds / 3600);
        let rem = wholeSeconds % 3600;
        let mins = Math.floor(rem / 60);
        let secs = rem % 60;
        if (hrs > 0) {
            return `+${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
        }
        return `+${pad(mins)}:${pad(secs)}`;
    }
}

function lapsHeader() {
    return isLapRace ? '<th>Tur</th>' : '';
}

function renderResultsHeaderBox(categoryObj, rawRows) {
    return '';
}

function syncResultsUI() {
    const viewSelect = document.getElementById('view-select');
    if (viewSelect) {
        viewSelect.value = resultsFilterState.viewMode;
        // Hide fastest laps option if non-lap race
        const fastestOpt = viewSelect.querySelector('option[value="fastest"]');
        if (fastestOpt) {
            fastestOpt.style.display = isLapRace ? '' : 'none';
        }
    }

    const catSelect = document.getElementById('results-filter-category');
    if (catSelect) {
        const hasSubcats = Boolean(activeProjectConfig && activeProjectConfig.has_subcategories);
        if (hasSubcats) {
            if (resultsFilterState.subcategoryName) {
                catSelect.value = `sub_${resultsFilterState.categoryName}_${resultsFilterState.subcategoryName}`;
            } else if (resultsFilterState.categoryName) {
                catSelect.value = `cat_${resultsFilterState.categoryName}`;
            } else {
                catSelect.value = '';
            }
        } else {
            catSelect.value = resultsFilterState.categoryName || '';
        }
    }

    const teamSelect = document.getElementById('results-filter-team');
    if (teamSelect) teamSelect.value = resultsFilterState.team;

    // Show or hide Category Tabs Bar depending on view mode
    const tabsBar = document.getElementById('resultsCategoryTabsBar');
    const subtabsBar = document.getElementById('resultsSubcategoryTabsBar');
    const hasSubcats = Boolean(activeProjectConfig && activeProjectConfig.has_subcategories);

    if (tabsBar) {
        tabsBar.style.display = (resultsFilterState.viewMode === 'category') ? 'block' : 'none';
    }
    if (subtabsBar) {
        subtabsBar.style.display = (resultsFilterState.viewMode === 'category' && hasSubcats && resultsFilterState.categoryName) ? 'block' : 'none';
    }

    // Sync active class on Category Tabs (Row 1)
    const wrapper = document.getElementById('resultsCategoryTabsWrapper');
    if (wrapper) {
        wrapper.querySelectorAll('.category-tab').forEach(btn => {
            const catName = btn.dataset.category || '';
            if (catName === resultsFilterState.categoryName) {
                btn.classList.add('active');
            } else {
                btn.classList.remove('active');
            }
        });
    }

    // Sync active class on Subcategory Tabs (Row 2)
    const subWrapper = document.getElementById('resultsSubcategoryTabsWrapper');
    if (subWrapper) {
        subWrapper.querySelectorAll('.category-tab').forEach(btn => {
            const subName = btn.dataset.subcat;
            if (subName === '__all__' && !resultsFilterState.subcategoryName) {
                btn.classList.add('active');
            } else if (subName && subName === resultsFilterState.subcategoryName) {
                btn.classList.add('active');
            } else {
                btn.classList.remove('active');
            }
        });
    }
}

let lastCategoriesJson = '';
function updateCategoryDropdown(categories) {
    const catSelect = document.getElementById('results-filter-category');
    if (!catSelect) return;

    const hasSubcats = Boolean(activeProjectConfig && activeProjectConfig.has_subcategories);
    const sortedCategories = Array.from(new Set(categories)).filter(Boolean);

    let html = '<option value="">Tüm Sporcular</option>';

    sortedCategories.forEach(catName => {
        const catObj = (activeCategories || []).find(c => c.name === catName);
        if (hasSubcats) {
            html += `<option value="cat_${catName}" style="font-weight: 600;">▼ ${escapeHtml(catName)} (Tüm Sporcular)</option>`;
            if (catObj && Array.isArray(catObj.subcategories)) {
                catObj.subcategories.forEach(sub => {
                    html += `<option value="sub_${catName}_${sub.name}">&nbsp;&nbsp;&nbsp;&nbsp;↳ ${escapeHtml(sub.name)}</option>`;
                });
            }
        } else {
            html += `<option value="${catName}">${escapeHtml(catName)}</option>`;
        }
    });

    catSelect.innerHTML = html;

    if (hasSubcats) {
        if (resultsFilterState.subcategoryName) {
            catSelect.value = `sub_${resultsFilterState.categoryName}_${resultsFilterState.subcategoryName}`;
        } else if (resultsFilterState.categoryName) {
            catSelect.value = `cat_${resultsFilterState.categoryName}`;
        } else {
            catSelect.value = '';
        }
    } else {
        catSelect.value = resultsFilterState.categoryName || '';
    }
}

let lastTabsJson = '';
let lastSubtabsJson = '';
function updateCategoryTabsNav(categories) {
    const wrapper = document.getElementById('resultsCategoryTabsWrapper');
    const subtabsBar = document.getElementById('resultsSubcategoryTabsBar');
    const subWrapper = document.getElementById('resultsSubcategoryTabsWrapper');
    if (!wrapper) return;

    const hasSubcats = Boolean(activeProjectConfig && activeProjectConfig.has_subcategories);
    const sortedCategories = Array.from(new Set(categories)).filter(Boolean);
    const tabsWithColors = sortedCategories.map(catName => {
        const catObj = (activeCategories || []).find(c => c.name === catName);
        return { name: catName, color: catObj?.color || '#4f46e5' };
    });

    // ROW 1: [ Tüm Sporcular ] (Global) + [ Main Category 1 ] [ Main Category 2 ] ...
    const currentJson = JSON.stringify({ tabs: tabsWithColors, active: resultsFilterState.categoryName });
    if (currentJson !== lastTabsJson) {
        lastTabsJson = currentJson;
        let html = `<button type="button" class="category-tab ${!resultsFilterState.categoryName ? 'active' : ''}" data-category="">
            <span class="tab-name">Tüm Sporcular</span>
        </button>`;

        tabsWithColors.forEach(item => {
            const isActive = item.name === resultsFilterState.categoryName;
            const colorBarHtml = `<span class="category-tab-color-bar" style="background-color: ${escapeHtml(item.color)};"></span>`;
            html += `<button type="button" class="category-tab ${isActive ? 'active' : ''}" data-category="${escapeHtml(item.name)}">
                <span class="tab-name">${escapeHtml(item.name)}</span>
                ${colorBarHtml}
            </button>`;
        });
        wrapper.innerHTML = html;
    } else {
        wrapper.querySelectorAll('.category-tab').forEach(btn => {
            const catName = btn.dataset.category || '';
            if (catName === (resultsFilterState.categoryName || '')) {
                btn.classList.add('active');
            } else {
                btn.classList.remove('active');
            }
        });
    }

    // ROW 2: Displayed ONLY when subcategories enabled AND a specific Main Category is selected in category view
    if (subtabsBar && subWrapper) {
        if (hasSubcats && resultsFilterState.categoryName && resultsFilterState.viewMode === 'category') {
            const currentCatObj = (activeCategories || []).find(c => c.name === resultsFilterState.categoryName);
            const subList = (currentCatObj && Array.isArray(currentCatObj.subcategories)) ? currentCatObj.subcategories : [];

            if (subList.length === 0) {
                subtabsBar.style.display = 'none';
                resultsFilterState.subcategoryName = null;
            } else {
                subtabsBar.style.display = 'block';

                // If selected subcategory no longer exists in current category, reset to null (Tüm Sporcular)
                if (resultsFilterState.subcategoryName && !subList.some(s => s.name === resultsFilterState.subcategoryName)) {
                    resultsFilterState.subcategoryName = null;
                }

                const currentSubJson = JSON.stringify({ parent: resultsFilterState.categoryName, subs: subList, active: resultsFilterState.subcategoryName });
                if (currentSubJson !== lastSubtabsJson) {
                    lastSubtabsJson = currentSubJson;
                    let subHtml = `<button type="button" class="category-tab ${!resultsFilterState.subcategoryName ? 'active' : ''}" data-subcat="__all__">
                        <span class="tab-name">Tüm Sporcular</span>
                    </button>`;

                    subList.forEach(sub => {
                        const isSubActive = resultsFilterState.subcategoryName === sub.name;
                        subHtml += `<button type="button" class="category-tab ${isSubActive ? 'active' : ''}" data-subcat="${escapeHtml(sub.name)}" data-subcat-id="${sub.id}">
                            <span class="tab-name">${escapeHtml(sub.name)}</span>
                        </button>`;
                    });

                    subWrapper.innerHTML = subHtml;
                } else {
                    subWrapper.querySelectorAll('.category-tab').forEach(btn => {
                        const subName = btn.dataset.subcat;
                        if (subName === '__all__' && !resultsFilterState.subcategoryName) {
                            btn.classList.add('active');
                        } else if (subName && subName === resultsFilterState.subcategoryName) {
                            btn.classList.add('active');
                        } else {
                            btn.classList.remove('active');
                        }
                    });
                }
            }
        } else {
            subtabsBar.style.display = 'none';
        }
    }
}

let lastTeamsJson = '';
function updateTeamDropdown(teamsList) {
    const teamSelect = document.getElementById('results-filter-team');
    if (!teamSelect) return;

    const sortedTeams = Array.from(new Set(teamsList)).filter(Boolean).sort((a, b) => a.localeCompare(b, 'tr'));
    const currentJson = JSON.stringify(sortedTeams);

    if (currentJson !== lastTeamsJson) {
        lastTeamsJson = currentJson;
        let html = '<option value="">Tüm Takımlar</option>';
        sortedTeams.forEach(t => {
            html += `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`;
        });
        teamSelect.innerHTML = html;
    }
    teamSelect.value = resultsFilterState.team;
}

function filterRows(rows) {
    if (!rows) return [];
    return rows.filter(r => {
        if (resultsFilterState.categoryName) {
            const matchesCat = (resultsFilterState.categoryId && r.category_id && Number(r.category_id) === Number(resultsFilterState.categoryId)) ||
                (r.category_name && r.category_name.toLowerCase() === resultsFilterState.categoryName.toLowerCase());
            if (!matchesCat) return false;
        }
        if (resultsFilterState.subcategoryName) {
            const matchesSub = (resultsFilterState.subcategoryId && r.subcategory_id && Number(r.subcategory_id) === Number(resultsFilterState.subcategoryId)) ||
                (r.subcategory_name && r.subcategory_name.trim().toLowerCase() === resultsFilterState.subcategoryName.trim().toLowerCase());
            if (!matchesSub) return false;
        }
        if (resultsFilterState.team && (r.team || '').trim().toLowerCase() !== resultsFilterState.team.toLowerCase()) {
            return false;
        }
        return true;
    });
}

function recalculateScopeResults(rawRows, scope = 'category') {
    if (!rawRows || rawRows.length === 0) return [];

    const isTT = Boolean(activeProjectConfig?.is_time_trial || window.currentRaceType === 'zamana_karsi');
    const isLap = (window.currentRaceType === 'turlu' || isLapRace !== false) && !isTT;
    const isSinglePass = window.currentRaceType === 'tek_gecis' || activeProjectConfig?.race_type === 'tek_gecis';

    const activeList = [];
    const otlList = [];
    const dnfList = [];
    const dnsList = [];
    const dqList = [];
    const notStartedList = [];

    rawRows.forEach(r => {
        const s = String(r.status || '').toLowerCase();
        if (s === 'otl') {
            otlList.push(r);
        } else if (s === 'dnf') {
            dnfList.push(r);
        } else if (s === 'dns') {
            dnsList.push(r);
        } else if (s === 'dq') {
            dqList.push(r);
        } else if (s === 'not_started' || (s === 'registered' && (!r.adjusted_seconds || r.adjusted_seconds <= 0) && (!r.laps_completed || r.laps_completed <= 0) && (!r.adjusted_time || r.adjusted_time === '-'))) {
            notStartedList.push(r);
        } else {
            activeList.push(r);
        }
    });

    // 1. Sort active list according to race rules
    if (isTT) {
        activeList.sort((a, b) => {
            const aFin = a.status === 'finished' && a.adjusted_time && a.adjusted_time !== '-';
            const bFin = b.status === 'finished' && b.adjusted_time && b.adjusted_time !== '-';
            if (aFin && !bFin) return -1;
            if (!aFin && bFin) return 1;
            if (aFin && bFin) {
                return parseTimeToSeconds(a.adjusted_time, a.adjusted_seconds) - parseTimeToSeconds(b.adjusted_time, b.adjusted_seconds);
            }
            return (Number(a.bib_number) || 0) - (Number(b.bib_number) || 0);
        });
    } else if (isSinglePass) {
        activeList.sort((a, b) => {
            const aFin = (a.status === 'finished' || (a.laps_completed && a.laps_completed >= 1)) && a.adjusted_time && a.adjusted_time !== '-';
            const bFin = (b.status === 'finished' || (b.laps_completed && b.laps_completed >= 1)) && b.adjusted_time && b.adjusted_time !== '-';
            if (aFin && !bFin) return -1;
            if (!aFin && bFin) return 1;
            if (aFin && bFin) {
                return parseTimeToSeconds(a.adjusted_time, a.adjusted_seconds) - parseTimeToSeconds(b.adjusted_time, b.adjusted_seconds);
            }
            return (Number(a.bib_number) || 0) - (Number(b.bib_number) || 0);
        });
    } else {
        // Turlu Yarış
        activeList.sort((a, b) => {
            const lapsA = Number(a.laps_completed != null ? a.laps_completed : a.lap_count) || 0;
            const lapsB = Number(b.laps_completed != null ? b.laps_completed : b.lap_count) || 0;
            if (lapsB !== lapsA) {
                return lapsB - lapsA;
            }
            const timeA = parseTimeToSeconds(a.adjusted_time, a.adjusted_seconds);
            const timeB = parseTimeToSeconds(b.adjusted_time, b.adjusted_seconds);
            if (timeA !== timeB) {
                return timeA - timeB;
            }
            return (Number(a.bib_number) || 0) - (Number(b.bib_number) || 0);
        });
    }

    // 2. Find scope leader
    let leader = null;
    if (isTT) {
        leader = activeList.find(e => e.status === 'finished' && e.adjusted_time && e.adjusted_time !== '-');
    } else if (isSinglePass) {
        leader = activeList.find(e => (e.status === 'finished' || (e.laps_completed && e.laps_completed >= 1)) && e.adjusted_time && e.adjusted_time !== '-');
    } else {
        leader = activeList.find(e => (Number(e.laps_completed != null ? e.laps_completed : e.lap_count) || 0) > 0 && e.adjusted_time && e.adjusted_time !== '-');
    }

    const leaderSecs = leader ? parseTimeToSeconds(leader.adjusted_time, leader.adjusted_seconds) : null;
    const leaderLaps = leader ? (Number(leader.laps_completed != null ? leader.laps_completed : leader.lap_count) || 0) : 0;

    // 3. Assign Rank (Sıra) and Fark (Gap)
    let currentRank = 1;
    const processedActive = activeList.map(r => {
        let position = '-';
        let gap = '-';
        let adjTime = r.adjusted_time;

        if (isTT) {
            if (r.status === 'finished' && r.adjusted_time && r.adjusted_time !== '-') {
                position = currentRank++;
                if (leader && leaderSecs != null && (r.athlete_id !== leader.athlete_id && r.bib_number !== leader.bib_number)) {
                    const athleteSecs = parseTimeToSeconds(r.adjusted_time, r.adjusted_seconds);
                    const diff = athleteSecs - leaderSecs;
                    gap = (diff <= 0.0001) ? '-' : formatGapSecs(diff);
                }
            }
        } else if (isSinglePass) {
            position = currentRank++;
            if (leader && leaderSecs != null && (r.athlete_id !== leader.athlete_id && r.bib_number !== leader.bib_number)) {
                if ((r.status === 'finished' || (r.laps_completed && r.laps_completed >= 1)) && r.adjusted_time && r.adjusted_time !== '-') {
                    const athleteSecs = parseTimeToSeconds(r.adjusted_time, r.adjusted_seconds);
                    const diff = athleteSecs - leaderSecs;
                    gap = (diff <= 0.0001) ? '-' : formatGapSecs(diff);
                }
            }
        } else {
            // Turlu Yarış
            position = currentRank++;
            if (leader && leaderSecs != null && (r.athlete_id !== leader.athlete_id && r.bib_number !== leader.bib_number)) {
                const athleteLaps = Number(r.laps_completed != null ? r.laps_completed : r.lap_count) || 0;
                const lapDeficit = leaderLaps - athleteLaps;
                if (lapDeficit > 0) {
                    gap = (lapDeficit === 1) ? '-1 Lap' : `-${lapDeficit} Laps`;
                    adjTime = '-';
                } else {
                    const athleteSecs = parseTimeToSeconds(r.adjusted_time, r.adjusted_seconds);
                    if (athleteSecs < 99999990) {
                        const diff = athleteSecs - leaderSecs;
                        gap = (diff <= 0.0001) ? '-' : formatGapSecs(diff);
                    }
                }
            }
        }

        return {
            ...r,
            position,
            gap,
            adjusted_time: adjTime
        };
    });

    // 4. Non-active tiers
    const processedOtl = otlList.map(r => ({ ...r, position: 'OTL', gap: '-', adjusted_time: '-' }));
    processedOtl.sort((a, b) => (b.otl_timestamp || 0) - (a.otl_timestamp || 0));

    const processedDnf = dnfList.map(r => ({ ...r, position: 'DNF', gap: '-', adjusted_time: '-' }));
    processedDnf.sort((a, b) => (Number(b.laps_completed || b.lap_count) || 0) - (Number(a.laps_completed || a.lap_count) || 0));

    const processedDns = dnsList.map(r => ({ ...r, position: 'DNS', gap: '-', adjusted_time: '-' }));
    processedDns.sort((a, b) => (Number(a.bib_number) || 0) - (Number(b.bib_number) || 0));

    const processedDq = dqList.map(r => ({ ...r, position: 'DQ', gap: '-', adjusted_time: '-' }));
    processedDq.sort((a, b) => (Number(a.bib_number) || 0) - (Number(b.bib_number) || 0));

    const processedNotStarted = notStartedList.map(r => ({ ...r, position: '-', gap: '-', adjusted_time: '-' }));
    processedNotStarted.sort((a, b) => (Number(a.bib_number) || 0) - (Number(b.bib_number) || 0));

    return [
        ...processedActive,
        ...processedOtl,
        ...processedDnf,
        ...processedDq,
        ...processedDns,
        ...processedNotStarted
    ];
}

function renderOverallTable(data) {
    let rows = filterRows(data);
    rows = recalculateScopeResults(rows, 'global');
    let html = renderResultsHeaderBox(null, rows);

    const layout = window.ColumnManager ? window.ColumnManager.getLayout('results') : [];
    const visibleCols = layout.filter(col => col.visible !== false);

    html += `<table class="data-table">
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

    if (!rows || rows.length === 0) {
        html += `<tr><td colspan="${colspanCount}" class="col-center">Sonuç bulunamadı.</td></tr>`;
    } else {
        let startersCount = 0;
        let finishersCount = 0;
        let dnfCount = 0;
        let dnsCount = 0;
        let dqCount = 0;

        rows.forEach(r => {
            if (r.status === 'dns' || r.status === 'not_started') {
                dnsCount++;
            } else {
                startersCount++;
                if (r.status === 'dnf') dnfCount++;
                else if (r.status === 'dq') dqCount++;
                else if (r.status === 'otl') {
                    // OTL is not counted as finisher
                } else {
                    const hasValidRank = (typeof r.position === 'number' && r.position > 0) || (typeof r.position === 'string' && !isNaN(parseInt(r.position, 10)) && parseInt(r.position, 10) > 0);
                    const hasValidFinishTime = (typeof r.adjusted_seconds === 'number' && r.adjusted_seconds > 0) || (r.adjusted_time && r.adjusted_time !== '-' && r.adjusted_time !== '');
                    const isIncomplete = (r.gap && typeof r.gap === 'string' && /-\s*\d+\s*Lap/i.test(r.gap)) || (typeof r.laps_completed === 'number' && r.laps_completed > 0);
                    if (hasValidRank && (hasValidFinishTime || isIncomplete)) {
                        finishersCount++;
                    }
                }
            }

            const isNonFinisher = ['dnf', 'dns', 'dq'].includes(r.status);
            const isOtl = (r.status === 'otl');
            const isIncompleteLap = (r.gap && typeof r.gap === 'string' && /-\s*\d+\s*Lap/i.test(r.gap));
            const isUnknown = r.is_unknown || r.first_name === 'Unknown' || r.last_name === 'Unknown' || r.category_name === 'Unknown';
            const rowClass = `${isNonFinisher ? `row-${r.status}` : ''} ${isOtl ? 'row-otl' : ''} ${isUnknown ? 'row-unknown' : ''}`.trim();
            const timeDisplay = (isNonFinisher || isIncompleteLap) ? '-' : (r.adjusted_time || '-');
            const gapDisplay = isNonFinisher ? '-' : (r.gap || '-');
            const lapsDisplay = isNonFinisher ? '-' : (r.laps_completed != null ? r.laps_completed : '-');

            html += `<tr class="${rowClass}">`;

            visibleCols.forEach(col => {
                const alignClass = window.ColumnManager ? window.ColumnManager.getColAlignClass(col.key) : 'col-left';
                let val = '-';
                switch (col.key) {
                    case 'position':
                        val = `<strong class="sira">${escapeHtml(r.position)}</strong>`;
                        break;
                    case 'bib_number':
                        val = escapeHtml(r.bib_number);
                        break;
                    case 'first_name':
                        val = escapeHtml(r.first_name || '-');
                        break;
                    case 'last_name':
                        val = escapeHtml(r.last_name || '-');
                        break;
                    case 'gender':
                        val = escapeHtml(r.gender || '-');
                        break;
                    case 'license_number':
                        val = escapeHtml(r.license_number || '-');
                        break;
                    case 'team':
                        val = escapeHtml(r.team || '-');
                        break;
                    case 'birth_year':
                        val = escapeHtml(r.birth_year || '-');
                        break;
                    case 'category_name':
                        val = escapeHtml(r.category_name || '-');
                        break;
                    case 'subcategory_name':
                        val = escapeHtml(r.subcategory_name || '-');
                        break;
                    case 'laps_completed':
                        val = escapeHtml(lapsDisplay);
                        break;
                    case 'adjusted_time':
                        val = escapeHtml(timeDisplay);
                        break;
                    case 'gap':
                        val = escapeHtml(gapDisplay);
                        break;
                    case 'avg_speed':
                        if (!isNonFinisher && !isOtl && (r.status === 'finished' || (r.adjusted_seconds > 0 && (!isLapRace || r.laps_completed > 0)))) {
                            if (r.avg_speed_kmh != null && !isNaN(r.avg_speed_kmh) && Number(r.avg_speed_kmh) > 0) {
                                val = Number(r.avg_speed_kmh).toFixed(2);
                            } else if (r.avg_speed != null && r.avg_speed !== '' && r.avg_speed !== '-' && r.avg_speed !== '—') {
                                val = escapeHtml(String(r.avg_speed).replace(/\s*km\/h/i, '').trim());
                            } else if ((r.completed_distance_km > 0 || r.category_total_distance_km > 0) && r.adjusted_seconds > 0) {
                                const d = r.completed_distance_km > 0 ? r.completed_distance_km : r.category_total_distance_km;
                                val = (d / (r.adjusted_seconds / 3600)).toFixed(2);
                            } else {
                                val = '-';
                            }
                        } else {
                            val = '-';
                        }
                        break;
                    default:
                        val = escapeHtml(r[col.key] ?? '-');
                }
                html += `<td class="${alignClass}">${val}</td>`;
            });

            html += `<td class="td-col-settings col-center"></td></tr>`;
        });

        html += '</tbody></table>';

        if (!resultsFilterState.team) {
            const otlCount = rows.filter(r => r.status === 'otl').length;
            html += `<div class="results-summary-footer">
                Toplam: <strong>${startersCount}</strong>&nbsp;&nbsp;•&nbsp;&nbsp;Bitiren: <strong>${finishersCount}</strong>&nbsp;&nbsp;•&nbsp;&nbsp;DNF: <strong>${dnfCount}</strong>&nbsp;&nbsp;•&nbsp;&nbsp;DQ: <strong>${dqCount}</strong>&nbsp;&nbsp;•&nbsp;&nbsp;DNS: <strong>${dnsCount}</strong>${otlCount > 0 ? `&nbsp;&nbsp;•&nbsp;&nbsp;OTL: <strong>${otlCount}</strong>` : ''}
            </div>`;
        }

        return html;
    }

    html += '</tbody></table>';
    return html;
}

function renderSingleCategoryTable(categoryName, rawRows, counts) {
    let rows = filterRows(rawRows);
    const scope = resultsFilterState.subcategoryName ? 'subcategory' : 'category';
    rows = recalculateScopeResults(rows, scope);
    const categoryObj = activeCategories.find(c => c.name.toLowerCase() === categoryName.toLowerCase());

    let html = renderResultsHeaderBox(categoryObj, rows);

    const layout = window.ColumnManager ? window.ColumnManager.getLayout('results') : [];
    const visibleCols = layout.filter(col => col.visible !== false);

    html += `<table class="data-table">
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

    if (!rows || rows.length === 0) {
        html += `<tr><td colspan="${colspanCount}" class="col-center">Bu kategoride seçilen filtrelere uygun sonuç yok.</td></tr>`;
    } else {
        rows.forEach(r => {
            const isNonFinisher = ['dnf', 'dns', 'dq'].includes(r.status);
            const isOtl = (r.status === 'otl');
            const isIncompleteLap = (r.gap && typeof r.gap === 'string' && /-\s*\d+\s*Lap/i.test(r.gap));
            const isUnknown = r.is_unknown || r.first_name === 'Unknown' || r.last_name === 'Unknown' || categoryName === 'Unknown';
            const rowClass = `${isNonFinisher ? `row-${r.status}` : ''} ${isOtl ? 'row-otl' : ''} ${isUnknown ? 'row-unknown' : ''}`.trim();
            const timeDisplay = (isNonFinisher || isIncompleteLap) ? '-' : (r.adjusted_time || '-');
            const gapDisplay = isNonFinisher ? '-' : (r.gap || '-');
            const lapsDisplay = isNonFinisher ? '-' : (r.laps_completed != null ? r.laps_completed : '-');

            html += `<tr class="${rowClass}">`;

            visibleCols.forEach(col => {
                const alignClass = window.ColumnManager ? window.ColumnManager.getColAlignClass(col.key) : 'col-left';
                let val = '-';
                switch (col.key) {
                    case 'position':
                        val = `<strong class="sira">${escapeHtml(r.position)}</strong>`;
                        break;
                    case 'bib_number':
                        val = escapeHtml(r.bib_number);
                        break;
                    case 'first_name':
                        val = escapeHtml(r.first_name || '-');
                        break;
                    case 'last_name':
                        val = escapeHtml(r.last_name || '-');
                        break;
                    case 'gender':
                        val = escapeHtml(r.gender || '-');
                        break;
                    case 'license_number':
                        val = escapeHtml(r.license_number || '-');
                        break;
                    case 'team':
                        val = escapeHtml(r.team || '-');
                        break;
                    case 'birth_year':
                        val = escapeHtml(r.birth_year || '-');
                        break;
                    case 'category_name':
                        val = escapeHtml(r.category_name || categoryName);
                        break;
                    case 'subcategory_name':
                        val = escapeHtml(r.subcategory_name || '-');
                        break;
                    case 'laps_completed':
                        val = escapeHtml(lapsDisplay);
                        break;
                    case 'adjusted_time':
                        val = escapeHtml(timeDisplay);
                        break;
                    case 'gap':
                        val = escapeHtml(gapDisplay);
                        break;
                    case 'avg_speed':
                        if (!isNonFinisher && !isOtl && (r.status === 'finished' || (r.adjusted_seconds > 0 && (!isLapRace || r.laps_completed > 0)))) {
                            if (r.avg_speed_kmh != null && !isNaN(r.avg_speed_kmh) && Number(r.avg_speed_kmh) > 0) {
                                val = Number(r.avg_speed_kmh).toFixed(2);
                            } else if (r.avg_speed != null && r.avg_speed !== '' && r.avg_speed !== '-' && r.avg_speed !== '—') {
                                val = escapeHtml(String(r.avg_speed).replace(/\s*km\/h/i, '').trim());
                            } else if ((r.completed_distance_km > 0 || r.category_total_distance_km > 0) && r.adjusted_seconds > 0) {
                                const d = r.completed_distance_km > 0 ? r.completed_distance_km : r.category_total_distance_km;
                                val = (d / (r.adjusted_seconds / 3600)).toFixed(2);
                            } else {
                                val = '-';
                            }
                        } else {
                            val = '-';
                        }
                        break;
                    default:
                        val = escapeHtml(r[col.key] ?? '-');
                }
                html += `<td class="${alignClass}">${val}</td>`;
            });

            html += `<td class="td-col-settings col-center"></td></tr>`;
        });
    }

    html += '</tbody></table>';

    if (counts && !resultsFilterState.team) {
        html += `<div class="results-summary-footer">
            Toplam: <strong>${counts.starters}</strong>&nbsp;&nbsp;•&nbsp;&nbsp;Bitiren: <strong>${counts.finishers}</strong>&nbsp;&nbsp;•&nbsp;&nbsp;DNF: <strong>${counts.dnf}</strong>&nbsp;&nbsp;•&nbsp;&nbsp;DQ: <strong>${counts.dq}</strong>&nbsp;&nbsp;•&nbsp;&nbsp;DNS: <strong>${counts.dns}</strong>${counts.otl > 0 ? `&nbsp;&nbsp;•&nbsp;&nbsp;OTL: <strong>${counts.otl}</strong>` : ''}
        </div>`;
    }

    if (categoryObj && categoryObj.notes && categoryObj.notes.trim()) {
        html += `<div class="category-note-box" style="margin-top:16px; padding:12px 16px; background:var(--bg-surface-2); border:1px solid var(--border); border-radius:var(--radius-md); font-size:14px; color:var(--text);">
            <div style="font-weight:700; margin-bottom:6px; color:var(--text); font-size:0.95rem;">Not:</div>
            <div style="white-space:pre-wrap; line-height:1.5; color:var(--text); font-size:0.9rem;">${escapeHtml(categoryObj.notes.trim())}</div>
        </div>`;
    }

    return html;
}

function renderByTeam(data) {
    let rows = data || [];
    if (resultsFilterState.team) {
        rows = rows.filter(t => (t.team || '').trim().toLowerCase() === resultsFilterState.team.toLowerCase());
    }

    let html = `<table class="tablo"><thead><tr>
        <th>Takım</th><th>Sporcu Sayısı</th><th>Bitirenler</th>
    </tr></thead><tbody>`;

    if (!rows || rows.length === 0) {
        html += '<tr><td colspan="3" style="text-align:center;">Henüz sonuç yok.</td></tr>';
    } else {
        rows.forEach(t => {
            html += `<tr><td>${escapeHtml(t.team)}</td><td>${escapeHtml(t.athlete_count)}</td><td>${escapeHtml(t.finisher_count)}</td></tr>`;
        });
    }

    html += '</tbody></table>';
    return html;
}

function renderFastest(data) {
    const rows = filterRows(data);
    let html = `<table class="tablo"><thead><tr>
        <th class="col-center">Numara</th><th class="col-left">Ad Soyad</th><th class="col-left">Kategori</th><th class="col-center">Tur</th><th class="col-center">Ara Zaman</th>
    </tr></thead><tbody>`;

    if (!rows || rows.length === 0) {
        html += '<tr><td colspan="5" class="col-center">Henüz tur verisi yok.</td></tr>';
    } else {
        rows.forEach(s => {
            html += `<tr>
                <td class="col-center">${escapeHtml(s.bib_number)}</td><td class="col-left">${escapeHtml(s.full_name)}</td><td class="col-left">${escapeHtml(s.category_name || '-')}</td>
                <td class="col-center">${escapeHtml(s.lap_number)}</td><td class="col-center">${escapeHtml(s.split_time)}</td>
            </tr>`;
        });
    }

    html += '</tbody></table>';
    return html;
}

function getExportDataForResults() {
    const table = document.querySelector('#results-container table.data-table, #results-container table.tablo');
    if (!table) return null;

    let ths = table.querySelectorAll('thead th');
    const columns = [];
    ths.forEach((th, idx) => {
        if (th.classList.contains('th-actions') || th.classList.contains('th-col-settings') || th.querySelector('.btn-col-settings')) {
            return;
        }
        const key = th.dataset.key || `col_${idx}`;
        const labelEl = th.querySelector('.th-label');
        const label = labelEl ? labelEl.textContent.trim() : th.textContent.replace('⚙', '').trim();
        let width = parseInt(th.style.width, 10);
        if (!width || isNaN(width)) {
            width = th.offsetWidth || 100;
        }
        const align = th.classList.contains('col-right') ? 'right' : (th.classList.contains('col-center') ? 'center' : 'left');
        columns.push({ key, label, width, align });
    });

    const trs = table.querySelectorAll('tbody tr');
    const rows = [];
    trs.forEach((tr) => {
        if (tr.querySelector('.col-center') && tr.children.length <= 1 && (tr.textContent.includes('bulunamadı') || tr.textContent.includes('sonuç yok') || tr.textContent.includes('Henüz sonuç yok'))) return;

        const tds = tr.querySelectorAll('td');
        if (tds.length < columns.length) return;

        const rowData = {};
        columns.forEach((col, cIdx) => {
            if (tds[cIdx]) {
                rowData[col.key] = tds[cIdx].textContent.trim();
            }
        });
        rows.push(rowData);
    });

    const view = resultsFilterState.viewMode;
    let subtitle = 'Genel Klasman';
    if (view === 'category' && resultsFilterState.categoryName) {
        if (resultsFilterState.subcategoryName) {
            subtitle = `${resultsFilterState.categoryName} - ${resultsFilterState.subcategoryName}`;
        } else {
            subtitle = resultsFilterState.categoryName;
        }
    } else if (view === 'team') {
        subtitle = 'Takım Sıralaması';
    } else if (view === 'fastest') {
        subtitle = 'En Hızlı Turlar';
    }

    if (resultsFilterState.team) {
        subtitle += ` (Takım: ${resultsFilterState.team})`;
    }

    const summaryEl = document.querySelector('#results-container .results-summary-footer');
    const summary = summaryEl ? summaryEl.textContent.replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim() : '';

    const activeCatName = resultsFilterState.categoryName;
    const categoryObj = (resultsFilterState.viewMode === 'category' && activeCatName)
        ? (activeCategories || []).find(c => c.name.toLowerCase() === activeCatName.toLowerCase())
        : null;
    const categoryNote = (categoryObj && categoryObj.notes) ? categoryObj.notes.trim() : '';

    return { columns, rows, subtitle, summary, categoryNote };
}

function getLocalComputerDateTimeStr(d = new Date()) {
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    const hour = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    const sec = String(d.getSeconds()).padStart(2, '0');
    return `${day}/${month}/${year} ${hour}:${min}:${sec}`;
}

async function triggerResultsExport(format) {
    const exportData = getExportDataForResults();
    const exportMoment = new Date();
    const localPrintTime = getLocalComputerDateTimeStr(exportMoment);
    const clientTimestamp = (typeof getLocalTimestampCompact === 'function') 
        ? getLocalTimestampCompact(exportMoment) 
        : `${exportMoment.getFullYear()}${String(exportMoment.getMonth() + 1).padStart(2, '0')}${String(exportMoment.getDate()).padStart(2, '0')}${String(exportMoment.getHours()).padStart(2, '0')}${String(exportMoment.getMinutes()).padStart(2, '0')}${String(exportMoment.getSeconds()).padStart(2, '0')}`;
    
    const tz = (typeof Intl !== 'undefined' && Intl.DateTimeFormat) ? Intl.DateTimeFormat().resolvedOptions().timeZone : '';

    const filename = (typeof generateReportFilename === 'function')
        ? generateReportFilename('Results', resultsFilterState.categoryName, format, clientTimestamp)
        : `Results_${resultsFilterState.categoryName ? resultsFilterState.categoryName.replace(/\s+/g, '_') : 'Genel_Siralama'}_${clientTimestamp}.${format}`;

    const params = new URLSearchParams();
    if (resultsFilterState.categoryName) {
        params.append('category', resultsFilterState.categoryName);
    }
    if (resultsFilterState.subcategoryName) {
        params.append('subcategory', resultsFilterState.subcategoryName);
    }
    if (resultsFilterState.team) {
        params.append('team', resultsFilterState.team);
    }
    params.append('format', format);
    if (tz) params.append('timezone', tz);
    params.append('client_time', localPrintTime);
    params.append('client_timestamp', clientTimestamp);
    params.append('filename', filename);

    try {
        const headers = {
            ...(exportData ? { 'Content-Type': 'application/json' } : {})
        };
        if (tz) {
            headers['X-Timezone'] = tz;
        }

        const res = await fetch(`/api/results/export?${params.toString()}`, {
            method: exportData ? 'POST' : 'GET',
            headers: headers,
            body: exportData ? JSON.stringify({ 
                ...exportData, 
                subcategory: resultsFilterState.subcategoryName,
                format, 
                client_time: localPrintTime, 
                client_timestamp: clientTimestamp,
                filename: filename,
                timezone: tz 
            }) : undefined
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

function updateExportLinks() {
    const linkXlsx = document.getElementById('link-export-xlsx');
    const linkPdf = document.getElementById('link-export-pdf');

    const params = new URLSearchParams();
    if (resultsFilterState.categoryName) {
        params.append('category', resultsFilterState.categoryName);
    }
    if (resultsFilterState.team) {
        params.append('team', resultsFilterState.team);
    }
    const tz = (typeof Intl !== 'undefined' && Intl.DateTimeFormat) ? Intl.DateTimeFormat().resolvedOptions().timeZone : '';
    if (tz) params.append('timezone', tz);

    const qs = params.toString();
    const suffix = qs ? `?${qs}&format=` : '?format=';

    if (linkXlsx) linkXlsx.href = `/api/results/export${suffix}xlsx`;
    if (linkPdf) linkPdf.href = `/api/results/export${suffix}pdf`;
}

async function loadAndRenderResults() {
    const container = document.getElementById('results-container');
    const view = resultsFilterState.viewMode;

    if (window.IS_PUBLIC_VIEW) {
        const pubData = await api('/api/public/results-data');
        if (!pubData || !pubData.isPublished || !pubData.data) {
            if (container) {
                container.innerHTML = `
                    <div class="public-offline-card" style="text-align:center; padding:40px 20px;">
                        <svg class="public-offline-icon" style="width:48px; height:48px; color:var(--text-muted); margin-bottom:12px;" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                            <circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/>
                        </svg>
                        <h2 style="font-size:1.1rem; font-weight:600; margin:0 0 6px 0;">Yayın Aktif Değil</h2>
                        <p style="color:var(--text-muted); margin:0; font-size:0.85rem;">Yarış sonuçları yayını şu anda kapalıdır.</p>
                    </div>
                `;
            }
            updateExportLinks();
            return;
        }

        const payload = pubData.data;
        if (payload.categories) {
            activeCategories = payload.categories;
        }
        if (payload.race) {
            activeProjectConfig = {
                ...(activeProjectConfig || {}),
                ...payload.race
            };
            window.activeProjectConfig = activeProjectConfig;
            isLapRace = payload.race.is_lap_race !== false;

            const nameElem = document.getElementById('public-race-name');
            if (nameElem && payload.race.name) {
                nameElem.textContent = payload.race.name;
            }

            const structElem = document.getElementById('public-race-structure-val');
            if (structElem) {
                let structVal = 'Turlu';
                if (payload.race.is_time_trial) {
                    structVal = 'Zamana Karşı';
                } else if (payload.race.is_lap_race === false) {
                    structVal = 'Tek Geçişli';
                }
                structElem.textContent = structVal;
            }

            const dateElem = document.getElementById('public-race-date-val');
            if (dateElem && payload.race.date) {
                dateElem.textContent = payload.race.date;
            }
        }

        if (view === 'category') {
            const data = payload.category_results || {};
            const counts = payload.category_counts || {};
            if (Object.keys(data).length === 0) {
                if (container) container.innerHTML = '<p class="text-muted" style="padding:16px;">Henüz yayınlanmış sonuç yok.</p>';
                updateExportLinks();
                return;
            }
            const definedCatNames = (activeCategories || []).map(c => c.name);
            const dataCatNames = Object.keys(data || {});
            const categories = [
                ...definedCatNames,
                ...dataCatNames.filter(k => !definedCatNames.includes(k))
            ];
            // Initial load or invalid selection defaults to '' (Global Tüm Sporcular)
            if (!resultsFilterState.categoryName || !categories.includes(resultsFilterState.categoryName)) {
                resultsFilterState.categoryName = '';
                resultsFilterState.subcategoryName = null;
            }
            updateCategoryDropdown(categories);
            updateCategoryTabsNav(categories);

            const allTeams = [];
            categories.forEach(cat => {
                (data[cat] || []).forEach(r => {
                    if (r.team && r.team.trim()) allTeams.push(r.team.trim());
                });
            });
            updateTeamDropdown(allTeams);

            if (container) {
                if (resultsFilterState.categoryName && data[resultsFilterState.categoryName]) {
                    container.innerHTML = renderSingleCategoryTable(
                        resultsFilterState.categoryName,
                        data[resultsFilterState.categoryName] || [],
                        counts ? counts[resultsFilterState.categoryName] : null
                    );
                } else {
                    container.innerHTML = renderOverallTable(payload.overall_results || []);
                }
            }
        } else if (view === 'overall') {
            const data = payload.overall_results || [];
            if (data) {
                const cats = Array.from(new Set(data.map(r => r.category_name))).filter(Boolean);
                updateCategoryDropdown(cats);
                const teams = data.map(r => r.team);
                updateTeamDropdown(teams);
            }
            if (container) container.innerHTML = renderOverallTable(data);
        } else if (view === 'team') {
            const data = payload.team_results || [];
            if (data) {
                const teams = data.map(r => r.team);
                updateTeamDropdown(teams);
            }
            if (container) container.innerHTML = renderByTeam(data);
        } else if (view === 'fastest') {
            const data = payload.fastest_laps || [];
            if (data) {
                const cats = Array.from(new Set(data.map(r => r.category_name))).filter(Boolean);
                updateCategoryDropdown(cats);
                const teams = data.map(r => r.team);
                updateTeamDropdown(teams);
            }
            if (container) container.innerHTML = renderFastest(data);
        }

        if (container && window.ColumnManager && (view === 'category' || view === 'overall')) {
            window.ColumnManager.attachTableListeners(container, 'results', () => loadAndRenderResults());
        }

        syncResultsUI();
        updateExportLinks();
        return;
    }

    if (view === 'category') {
        const data = await api('/api/results/by-category');
        const counts = await api('/api/results/category-counts');

        if (!data || Object.keys(data).length === 0) {
            if (container) container.innerHTML = '<p class="text-muted" style="padding:16px;">Henüz sonuç yok veya açık bir yarış yok.</p>';
            updateExportLinks();
            return;
        }

        const definedCatNames = (activeCategories || []).map(c => c.name);
        const dataCatNames = Object.keys(data || {});
        const categories = [
            ...definedCatNames,
            ...dataCatNames.filter(k => !definedCatNames.includes(k))
        ];

        // Initial load or invalid selection defaults to '' (Global Tüm Sporcular)
        if (!resultsFilterState.categoryName || !categories.includes(resultsFilterState.categoryName)) {
            resultsFilterState.categoryName = '';
            resultsFilterState.subcategoryName = null;
        }

        updateCategoryDropdown(categories);
        updateCategoryTabsNav(categories);

        // Collect teams for team filter
        const allTeams = [];
        categories.forEach(cat => {
            (data[cat] || []).forEach(r => {
                if (r.team && r.team.trim()) allTeams.push(r.team.trim());
            });
        });
        updateTeamDropdown(allTeams);

        if (container) {
            if (resultsFilterState.categoryName && data[resultsFilterState.categoryName]) {
                container.innerHTML = renderSingleCategoryTable(
                    resultsFilterState.categoryName,
                    data[resultsFilterState.categoryName] || [],
                    counts ? counts[resultsFilterState.categoryName] : null
                );
            } else {
                // Genel Sıralama (all categories overall table)
                const overallData = await api('/api/results/overall');
                container.innerHTML = renderOverallTable(overallData || []);
            }
        }
    } else if (view === 'overall') {
        const data = await api('/api/results/overall');
        if (data) {
            const cats = Array.from(new Set(data.map(r => r.category_name))).filter(Boolean);
            updateCategoryDropdown(cats);
            const teams = data.map(r => r.team);
            updateTeamDropdown(teams);
        }
        if (container) container.innerHTML = renderOverallTable(data || []);
    } else if (view === 'team') {
        const data = await api('/api/results/by-team');
        if (data) {
            const teams = data.map(r => r.team);
            updateTeamDropdown(teams);
        }
        if (container) container.innerHTML = renderByTeam(data || []);
    } else if (view === 'fastest') {
        const data = await api('/api/results/fastest-laps');
        if (data) {
            const cats = Array.from(new Set(data.map(r => r.category_name))).filter(Boolean);
            updateCategoryDropdown(cats);
            const teams = data.map(r => r.team);
            updateTeamDropdown(teams);
        }
        if (container) container.innerHTML = renderFastest(data || []);
    }

    if (container && window.ColumnManager && (view === 'category' || view === 'overall')) {
        window.ColumnManager.attachTableListeners(container, 'results', () => loadAndRenderResults());
    }

    syncResultsUI();
    updateExportLinks();
}

async function openTimeCutoffModal() {
    const isCategoryView = resultsFilterState.viewMode === 'category';
    const activeCatName = resultsFilterState.categoryName;

    if (!isCategoryView || !activeCatName) {
        if (window.dialogs) {
            await dialogs.alert('Lütfen önce belirli bir kategori seçin.', 'Zaman Barajı');
        } else {
            alert('Lütfen önce belirli bir kategori seçin.');
        }
        return;
    }

    const data = await api('/api/results/by-category');
    if (!data || !data[activeCatName] || data[activeCatName].length === 0) {
        if (window.dialogs) {
            await dialogs.alert('Bu kategoride henüz sonuç bulunmuyor.', 'Zaman Barajı');
        } else {
            alert('Bu kategoride henüz sonuç bulunmuyor.');
        }
        return;
    }

    const catEntries = data[activeCatName];
    // Category leader must be the valid classified athlete with best official race time
    const validEntries = catEntries.filter(e => {
        const s = (e.status || '').toLowerCase();
        return s !== 'dnf' && s !== 'dns' && s !== 'dq' && s !== 'otl' && e.adjusted_seconds > 0;
    });

    validEntries.sort((a, b) => {
        if (b.laps_completed !== a.laps_completed) return b.laps_completed - a.laps_completed;
        return (a.adjusted_seconds || 0) - (b.adjusted_seconds || 0);
    });

    if (validEntries.length === 0) {
        if (window.dialogs) {
            await dialogs.alert('Bu kategoride geçerli zamanı olan lider sporcu bulunmuyor.', 'Zaman Barajı');
        } else {
            alert('Bu kategoride geçerli zamanı olan lider sporcu bulunmuyor.');
        }
        return;
    }

    const leader = validEntries[0];

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay dialog-overlay active';
    overlay.innerHTML = `
        <div class="cutoff-modal">
            <div class="modal-header">
                <h3 class="modal-title">Zaman Barajı - ${escapeHtml(activeCatName)}</h3>
                <button type="button" class="modal-close" id="btnCutoffClose" title="Kapat">&times;</button>
            </div>
            <div class="modal-body" style="padding:0;">
                <div class="cutoff-card">
                    <div class="cutoff-card-row">
                        <span class="cutoff-card-label">Kategori Lideri:</span>
                        <strong class="cutoff-card-value">${escapeHtml(leader.first_name || '')} ${escapeHtml(leader.last_name || '')} (#${escapeHtml(leader.bib_number)}) — ${escapeHtml(leader.adjusted_time)}</strong>
                    </div>
                    <div class="cutoff-card-row">
                        <label for="cutoffPctInput" class="cutoff-card-label" style="font-weight:600;">Zaman Barajı (%):</label>
                        <input type="number" id="cutoffPctInput" min="1" max="100" value="10" step="1" class="cutoff-input-control" />
                    </div>
                    <div class="cutoff-card-row divider">
                        <span class="cutoff-card-label">Exact Zaman Barajı:</span>
                        <span id="cutoffCalculatedDisplay" class="cutoff-card-value highlight">-</span>
                    </div>
                    <div class="cutoff-card-row">
                        <span class="cutoff-card-label">Effective Zaman Barajı:</span>
                        <span id="cutoffEffectiveDisplay" class="cutoff-card-value" style="font-weight:700; color:var(--text);">-</span>
                    </div>
                </div>

                <div>
                    <div class="cutoff-section-title">Etkilenen Sporcular (Baraj Süresini Aşanlar):</div>
                    <div class="cutoff-table-container">
                        <table class="cutoff-table">
                            <thead>
                                <tr>
                                    <th style="width:50px; text-align:center;">Sıra</th>
                                    <th style="width:70px; text-align:center;">Numara</th>
                                    <th>Sporcu</th>
                                    <th style="text-align:right;">Süre</th>
                                    <th style="text-align:right;">Fark</th>
                                </tr>
                            </thead>
                            <tbody id="cutoffPreviewTbody"></tbody>
                        </table>
                    </div>
                </div>
            </div>
            <div class="cutoff-modal-footer">
                <button type="button" class="btn" id="btnCutoffCancel">İptal</button>
                <button type="button" class="btn btn-primary" id="btnCutoffApply">Uygula</button>
            </div>
        </div>
    `;

    document.body.appendChild(overlay);

    const pctInput = overlay.querySelector('#cutoffPctInput');
    const displaySpan = overlay.querySelector('#cutoffCalculatedDisplay');
    const effectiveDisplaySpan = overlay.querySelector('#cutoffEffectiveDisplay');
    const tbody = overlay.querySelector('#cutoffPreviewTbody');
    const applyBtn = overlay.querySelector('#btnCutoffApply');
    const cancelBtn = overlay.querySelector('#btnCutoffCancel');
    const closeBtn = overlay.querySelector('#btnCutoffClose');

    function updatePreview() {
        const pct = parseFloat(pctInput.value);
        if (isNaN(pct) || pct < 1 || pct > 100) {
            displaySpan.textContent = '-';
            if (effectiveDisplaySpan) effectiveDisplaySpan.textContent = '-';
            tbody.innerHTML = '<tr><td colspan="5" class="error-row">Lütfen 1 ile 100 arasında bir yüzde değeri girin.</td></tr>';
            applyBtn.disabled = true;
            return [];
        }

        applyBtn.disabled = false;
        const leaderSecs = leader.adjusted_seconds;
        const cutoffSecs = leaderSecs * (1 + pct / 100);
        const effectiveCutoffSecs = Math.ceil(cutoffSecs);

        displaySpan.textContent = formatTimeSecs(cutoffSecs);
        if (effectiveDisplaySpan) effectiveDisplaySpan.textContent = formatWholeSecs(effectiveCutoffSecs);

        const affected = catEntries.filter(e => {
            const s = (e.status || '').toLowerCase();
            if (s === 'dnf' || s === 'dns' || s === 'dq' || s === 'otl') return false;
            return e.adjusted_seconds && (e.adjusted_seconds >= (effectiveCutoffSecs - 0.0001));
        });

        if (affected.length === 0) {
            tbody.innerHTML = '<tr><td colspan="5" class="empty-row">Bu baraj süresini aşan sporcu bulunmuyor.</td></tr>';
        } else {
            let html = '';
            affected.forEach(e => {
                const pos = e.category_position || e.position || '-';
                const fullName = e.full_name || `${e.first_name || ''} ${e.last_name || ''}`.trim();
                const gapSecs = e.adjusted_seconds - leaderSecs;
                const gapStr = formatGapSecs(gapSecs);
                html += `<tr>
                    <td style="text-align:center;"><strong>${escapeHtml(pos)}</strong></td>
                    <td style="text-align:center;">${escapeHtml(e.bib_number)}</td>
                    <td>${escapeHtml(fullName)}</td>
                    <td style="text-align:right;">${escapeHtml(e.adjusted_time || '-')}</td>
                    <td style="text-align:right;" class="gap-col">${escapeHtml(gapStr)}</td>
                </tr>`;
            });
            tbody.innerHTML = html;
        }

        return affected;
    }

    pctInput.addEventListener('input', updatePreview);
    pctInput.addEventListener('change', updatePreview);

    updatePreview();

    const closeModal = () => { overlay.remove(); };
    cancelBtn.addEventListener('click', closeModal);
    closeBtn.addEventListener('click', closeModal);
    overlay.addEventListener('click', (e) => {
        if (e.target === overlay) closeModal();
    });

    applyBtn.addEventListener('click', async () => {
        const pct = parseFloat(pctInput.value);
        if (isNaN(pct) || pct < 1 || pct > 100) return;

        const affected = updatePreview();
        const affectedBibs = affected.map(e => e.bib_number);

        try {
            const res = await api('/api/results/apply-time-cutoff', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    category_name: activeCatName,
                    percentage: pct,
                    affected_bibs: affectedBibs
                })
            });

            closeModal();

            if (res && res.success) {
                await loadAndRenderResults();
                if (window.dialogs) {
                    await dialogs.alert(`${res.affectedCount || 0} sporcu OTL durumuna geçirildi.`, 'Zaman Barajı');
                }
            } else {
                if (window.dialogs) {
                    await dialogs.alert(res?.error || 'Zaman barajı uygulanırken hata oluştu.', 'Hata');
                }
            }
        } catch (err) {
            closeModal();
            if (window.dialogs) {
                await dialogs.alert(err.message, 'Hata');
            }
        }
    });
}

async function openCategoryNoteModal() {
    const isCategoryView = resultsFilterState.viewMode === 'category';
    const activeCatName = resultsFilterState.categoryName;

    if (!isCategoryView || !activeCatName) {
        if (window.dialogs) {
            await dialogs.alert('Lütfen önce bir kategori seçin.', 'Not Ekle');
        } else {
            alert('Lütfen önce bir kategori seçin.');
        }
        return;
    }

    const cats = await api('/api/categories');
    if (cats) activeCategories = cats;

    const cat = (activeCategories || []).find(c => c.name.toLowerCase() === activeCatName.toLowerCase());
    if (!cat) {
        if (window.dialogs) {
            await dialogs.alert('Kategori bulunamadı.', 'Hata');
        } else {
            alert('Kategori bulunamadı.');
        }
        return;
    }

    const existingOverlay = document.getElementById('categoryNoteModalOverlay');
    if (existingOverlay && existingOverlay.parentNode) {
        existingOverlay.parentNode.removeChild(existingOverlay);
    }

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay dialog-overlay active';
    overlay.id = 'categoryNoteModalOverlay';
    overlay.innerHTML = `
        <div class="cutoff-modal" style="max-width: 520px;">
            <div class="modal-header">
                <h3 class="modal-title">Not Ekle - ${escapeHtml(cat.name)}</h3>
                <button type="button" class="modal-close" id="btnCategoryNoteClose" title="Kapat">&times;</button>
            </div>
            <div class="modal-body" style="padding: 12px 0;">
                <div style="margin-bottom: 8px; font-size: 0.88rem; color: var(--text-muted); font-weight: 500;">
                    Bu kategoriye ait sonuç notunu girin:
                </div>
                <textarea id="categoryNoteInput" rows="6" class="form-control" style="width: 100%; box-sizing: border-box; resize: vertical; padding: 10px 12px; font-size: 0.9rem; background: var(--bg-surface-2); color: var(--text); border: 1px solid var(--border); border-radius: var(--radius-sm); outline: none; font-family: inherit;" placeholder="Notunuzu buraya yazın...">${escapeHtml(cat.notes || '')}</textarea>
            </div>
            <div class="cutoff-modal-footer" style="margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--border-subtle); display: flex; justify-content: flex-end; gap: 8px;">
                <button type="button" class="btn" id="btnCategoryNoteCancel">İptal</button>
                <button type="button" class="btn btn-primary" id="btnCategoryNoteSave">Kaydet</button>
            </div>
        </div>
    `;

    document.body.appendChild(overlay);

    const close = () => {
        if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
    };

    overlay.querySelector('#btnCategoryNoteClose').addEventListener('click', close);
    overlay.querySelector('#btnCategoryNoteCancel').addEventListener('click', close);
    overlay.addEventListener('click', (e) => {
        if (e.target === overlay) close();
    });

    const textarea = overlay.querySelector('#categoryNoteInput');
    textarea.focus();

    overlay.querySelector('#btnCategoryNoteSave').addEventListener('click', async () => {
        const newNote = textarea.value.trim();
        try {
            const res = await fetch(`/api/categories/${cat.id}/note`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ notes: newNote })
            });
            if (!res.ok) {
                const errJson = await res.json().catch(() => ({}));
                throw new Error(errJson.error || 'Not kaydedilirken hata oluştu.');
            }
            cat.notes = newNote;
            close();
            await loadAndRenderResults();
        } catch (err) {
            if (window.dialogs) {
                await dialogs.alert(err.message, 'Hata');
            } else {
                alert(err.message);
            }
        }
    });
}

function getPodiumAthletesForCategory(categoryRows) {
    if (!categoryRows || !Array.isArray(categoryRows)) return [];

    const valid = categoryRows.filter(r => {
        const s = (r.status || '').toLowerCase();
        // Exclude invalid statuses
        if (['otl', 'dnf', 'dns', 'dq', 'not_started'].includes(s)) return false;

        // Position must be a valid positive integer
        const posStr = String(r.position || '').trim();
        if (!posStr || ['otl', 'dnf', 'dns', 'dq', '-', 'null', 'undefined'].includes(posStr.toLowerCase())) return false;
        const posNum = Number(posStr);
        if (isNaN(posNum) || posNum <= 0) return false;

        return true;
    });

    // Sort strictly by existing Results numerical rank (1, 2, 3...)
    valid.sort((a, b) => Number(a.position) - Number(b.position));

    // Return only top 3 ranked athletes
    return valid.slice(0, 3);
}

async function openPodiumModal() {
    // 1. Fetch latest live race config, categories, and results
    const projectData = await api('/api/project');
    if (projectData && projectData.active) {
        activeProjectConfig = projectData.active;
        isLapRace = activeProjectConfig.is_lap_race !== false;
    }
    const cats = await api('/api/categories');
    if (cats) {
        activeCategories = cats;
    }

    let categoryResults = {};
    const isPublished = window.location.pathname.startsWith('/public/');
    if (isPublished) {
        const pubData = await api('/api/public/results');
        if (pubData && pubData.data) {
            categoryResults = pubData.data.category_results || {};
        }
    } else {
        categoryResults = await api('/api/results/by-category') || {};
    }

    // 2. Determine race name (from Yarış Yönetimi config, preserving Turkish characters)
    const raceName = (activeProjectConfig && activeProjectConfig.name && activeProjectConfig.name.trim()) 
        ? activeProjectConfig.name.trim() 
        : 'YARIŞ';

    // 3. Collect valid categories & detect subcategories
    const hasSubcategories = Boolean(
        (activeProjectConfig && activeProjectConfig.has_subcategories) ||
        (window.activeProjectConfig && window.activeProjectConfig.has_subcategories) ||
        (activeCategories && activeCategories.some(c => Array.isArray(c.subcategories) && c.subcategories.length > 0))
    );

    const definedCats = Array.isArray(activeCategories) ? [...activeCategories] : [];
    const resultsCatNames = Object.keys(categoryResults || {});
    resultsCatNames.forEach(k => {
        if (!definedCats.some(c => c.name.toLowerCase() === k.toLowerCase())) {
            definedCats.push({
                id: 'cat_' + k,
                name: k,
                color: '#3b82f6',
                subcategories: []
            });
        }
    });

    const mainCategories = definedCats.filter(c => Boolean(c.name));

    if (mainCategories.length === 0) {
        if (window.dialogs) {
            await dialogs.alert('Podyum için tanımlı bir kategori bulunamadı.', 'Podyum');
        } else {
            alert('Podyum için tanımlı bir kategori bulunamadı.');
        }
        return;
    }

    // Remove any existing overlay
    const existing = document.getElementById('podiumModalOverlay');
    if (existing && existing.parentNode) {
        existing.parentNode.removeChild(existing);
    }

    // Determine initial selection based on Results page filter state
    let selectedMainCat = '__all__';
    let selectedSubcat = '__all_athletes__';

    if (resultsFilterState.categoryName) {
        const matchedCat = mainCategories.find(c => c.name.toLowerCase() === resultsFilterState.categoryName.toLowerCase());
        if (matchedCat) {
            selectedMainCat = matchedCat.name;
            if (hasSubcategories && resultsFilterState.subcategoryName) {
                const matchedSub = (matchedCat.subcategories || []).find(s => s.name.toLowerCase() === resultsFilterState.subcategoryName.toLowerCase());
                if (matchedSub) {
                    selectedSubcat = matchedSub.name;
                }
            }
        }
    }

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay dialog-overlay active';
    overlay.id = 'podiumModalOverlay';

    function getPodiumDataForBlock(mainCatObj, subcatObj = null) {
        const catRows = categoryResults[mainCatObj.name] || [];
        let targetRows = catRows;

        if (subcatObj) {
            targetRows = catRows.filter(r => {
                if (subcatObj.id != null && r.subcategory_id != null) {
                    return Number(r.subcategory_id) === Number(subcatObj.id);
                }
                if (r.subcategory_name && subcatObj.name) {
                    return r.subcategory_name.trim().toLowerCase() === subcatObj.name.trim().toLowerCase();
                }
                return false;
            });
            targetRows = recalculateScopeResults(targetRows, 'subcategory');
        } else {
            targetRows = recalculateScopeResults(targetRows, 'category');
        }

        const top3 = getPodiumAthletesForCategory(targetRows);
        return {
            mainCategoryName: mainCatObj.name,
            mainCategoryId: mainCatObj.id,
            subcategoryName: subcatObj ? subcatObj.name : null,
            subcategoryId: subcatObj ? subcatObj.id : null,
            color: mainCatObj.color || '#3b82f6',
            athletes: top3
        };
    }

    function getBlocksToRender() {
        const blocks = [];

        if (selectedMainCat === '__all__') {
            if (hasSubcategories && selectedSubcat === '__all_subcategories__') {
                mainCategories.forEach(mainCat => {
                    const subs = Array.isArray(mainCat.subcategories) ? mainCat.subcategories : [];
                    if (subs.length > 0) {
                        subs.forEach(sub => {
                            blocks.push(getPodiumDataForBlock(mainCat, sub));
                        });
                    } else {
                        blocks.push(getPodiumDataForBlock(mainCat, null));
                    }
                });
            } else {
                mainCategories.forEach(mainCat => {
                    blocks.push(getPodiumDataForBlock(mainCat, null));
                });
            }
        } else {
            const mainCat = mainCategories.find(c => 
                c.name.toLowerCase() === selectedMainCat.toLowerCase() || 
                String(c.id) === String(selectedMainCat)
            ) || mainCategories[0];

            if (!mainCat) return [];

            if (hasSubcategories) {
                if (selectedSubcat === '__all_subcategories__') {
                    const subs = Array.isArray(mainCat.subcategories) ? mainCat.subcategories : [];
                    if (subs.length > 0) {
                        subs.forEach(sub => {
                            blocks.push(getPodiumDataForBlock(mainCat, sub));
                        });
                    } else {
                        blocks.push(getPodiumDataForBlock(mainCat, null));
                    }
                } else if (selectedSubcat === '__all_athletes__' || !selectedSubcat) {
                    blocks.push(getPodiumDataForBlock(mainCat, null));
                } else {
                    const subs = Array.isArray(mainCat.subcategories) ? mainCat.subcategories : [];
                    const sub = subs.find(s => 
                        s.name.toLowerCase() === selectedSubcat.toLowerCase() || 
                        String(s.id) === String(selectedSubcat)
                    );
                    if (sub) {
                        blocks.push(getPodiumDataForBlock(mainCat, sub));
                    } else {
                        blocks.push(getPodiumDataForBlock(mainCat, null));
                    }
                }
            } else {
                blocks.push(getPodiumDataForBlock(mainCat, null));
            }
        }

        return blocks;
    }

    function renderPodiumBlockHtml(block) {
        const top3 = block.athletes || [];
        const catColor = escapeHtml(block.color || '#3b82f6');
        const hasSub = Boolean(block.subcategoryName);

        let headerHtml = '';
        if (hasSub) {
            headerHtml = `
            <div class="podium-category-header">
                <span class="podium-category-bar" style="background-color: ${catColor};"></span>
                <div class="podium-category-title-group">
                    <h3 class="podium-category-name">${escapeHtml(block.mainCategoryName)}</h3>
                    <span class="podium-subcategory-badge">${escapeHtml(block.subcategoryName)}</span>
                </div>
            </div>`;
        } else {
            headerHtml = `
            <div class="podium-category-header">
                <span class="podium-category-bar" style="background-color: ${catColor};"></span>
                <h3 class="podium-category-name">${escapeHtml(block.mainCategoryName)}</h3>
            </div>`;
        }

        let html = `
        <div class="podium-category-block" data-category="${escapeHtml(block.mainCategoryName)}" ${hasSub ? `data-subcategory="${escapeHtml(block.subcategoryName)}"` : ''}>
            ${headerHtml}
        `;

        if (!top3 || top3.length === 0) {
            html += `
            <div class="podium-empty-state">
                Podium için sonuç bulunamadı.
            </div>`;
        } else {
            html += `
            <table class="podium-table">
                <thead>
                    <tr>
                        <th style="width: 55px; text-align: center;">Sıra</th>
                        <th style="width: 75px; text-align: center;">Numara</th>
                        <th style="text-align: left;">Ad</th>
                        <th style="text-align: left;">Soyad</th>
                        <th style="text-align: left;">Lisans No</th>
                        <th style="text-align: left;">Takım</th>
                        <th style="text-align: right; width: 110px;">Zaman</th>
                        <th style="text-align: right; width: 95px;">Fark</th>
                    </tr>
                </thead>
                <tbody>`;

            top3.forEach((r, idx) => {
                const posNum = idx + 1;
                const badgeClass = posNum === 1 ? 'podium-rank-1' : (posNum === 2 ? 'podium-rank-2' : (posNum === 3 ? 'podium-rank-3' : ''));
                const badge = `<span class="podium-rank-badge ${badgeClass}">${posNum}</span>`;

                const bib = escapeHtml(r.bib_number != null ? r.bib_number : '-');
                const firstName = escapeHtml(r.first_name || '-');
                const lastName = escapeHtml(r.last_name || '-');
                const license = escapeHtml(r.license_number || '-');
                const team = escapeHtml(r.team || '-');
                const time = escapeHtml(r.adjusted_time || '-');
                const gap = escapeHtml(r.gap || '-');

                html += `
                    <tr>
                        <td style="text-align: center;">${badge}</td>
                        <td style="text-align: center; font-weight: 600;">${bib}</td>
                        <td style="text-align: left;">${firstName}</td>
                        <td style="text-align: left; font-weight: 600;">${lastName}</td>
                        <td style="text-align: left; font-size: 0.82rem; color: var(--text-muted);">${license}</td>
                        <td style="text-align: left;">${team}</td>
                        <td style="text-align: right; font-family: var(--font-mono); font-weight: 600;">${time}</td>
                        <td style="text-align: right; font-family: var(--font-mono); color: var(--text-muted);">${gap}</td>
                    </tr>`;
            });

            html += `
                </tbody>
            </table>`;
        }

        html += `</div>`;
        return html;
    }

    function renderModalContent() {
        const bodyEl = overlay.querySelector('#podiumModalBody');
        if (!bodyEl) return;

        const blocks = getBlocksToRender();

        let contentHtml = `
        <div class="podium-sheet">
            <div class="podium-main-heading">
                <h2 class="podium-race-name">${escapeHtml(raceName)}</h2>
                <div class="podium-banner-title">Podyum</div>
            </div>
            <div class="podium-lists-container">
        `;

        if (blocks.length === 0) {
            contentHtml += `<div class="podium-empty-state">Gösterilecek kategori bulunamadı.</div>`;
        } else {
            blocks.forEach(block => {
                contentHtml += renderPodiumBlockHtml(block);
            });
        }

        contentHtml += `
            </div>
        </div>`;

        bodyEl.innerHTML = contentHtml;
    }

    function populateSubcategoryDropdown() {
        const subSelect = overlay.querySelector('#podiumSubcategorySelect');
        if (!subSelect) return;

        if (!hasSubcategories) {
            subSelect.style.display = 'none';
            return;
        }

        subSelect.style.display = 'inline-block';
        let optionsHtml = '';

        if (selectedMainCat === '__all__') {
            optionsHtml = `
                <option value="__all_athletes__" ${selectedSubcat === '__all_athletes__' ? 'selected' : ''}>Tüm Sporcular</option>
                <option value="__all_subcategories__" ${selectedSubcat === '__all_subcategories__' ? 'selected' : ''}>Tüm Alt Kategoriler</option>
            `;
        } else {
            const mainCat = mainCategories.find(c => 
                c.name.toLowerCase() === selectedMainCat.toLowerCase() || 
                String(c.id) === String(selectedMainCat)
            );
            const subs = (mainCat && Array.isArray(mainCat.subcategories)) ? mainCat.subcategories : [];

            optionsHtml = `
                <option value="__all_athletes__" ${selectedSubcat === '__all_athletes__' ? 'selected' : ''}>Tüm Sporcular</option>
                <option value="__all_subcategories__" ${selectedSubcat === '__all_subcategories__' ? 'selected' : ''}>Tüm Alt Kategoriler</option>
            `;

            if (subs.length > 0) {
                optionsHtml += `<optgroup label="Alt Kategoriler">`;
                subs.forEach(sub => {
                    const isSelected = selectedSubcat.toLowerCase() === sub.name.toLowerCase() || String(selectedSubcat) === String(sub.id);
                    optionsHtml += `<option value="${escapeHtml(sub.name)}" ${isSelected ? 'selected' : ''}>${escapeHtml(sub.name)}</option>`;
                });
                optionsHtml += `</optgroup>`;
            }
        }

        subSelect.innerHTML = optionsHtml;
    }

    // Modal Template
    overlay.innerHTML = `
        <div class="podium-modal-container">
            <div class="podium-modal-header">
                <div class="podium-modal-title-group">
                    <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M8 21h8m-4-4v4M6 4h12v4a6 6 0 0 1-12 0V4z"/>
                        <path d="M6 6H3a2 2 0 0 0 0 4h3m12-4h3a2 2 0 0 1 0 4h-3"/>
                    </svg>
                    <span>Podyum</span>
                </div>

                <div class="podium-modal-controls">
                    <div class="podium-selects-wrapper" style="display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                        <select id="podiumMainCategorySelect" class="podium-category-select" title="Ana Kategori Seç">
                            <option value="__all__" ${selectedMainCat === '__all__' ? 'selected' : ''}>Tüm Kategoriler</option>
                            <optgroup label="Ana Kategoriler">
                                ${mainCategories.map(c => `<option value="${escapeHtml(c.name)}" ${selectedMainCat.toLowerCase() === c.name.toLowerCase() ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('')}
                            </optgroup>
                        </select>

                        <select id="podiumSubcategorySelect" class="podium-category-select" title="Alt Kategori Seç" style="${hasSubcategories ? 'display: inline-block;' : 'display: none;'}">
                        </select>
                    </div>

                    <button type="button" class="btn btn-sm btn-export" id="btnPodiumPrint" title="Yazdır">
                        <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                            <polyline points="6 9 6 2 18 2 18 9"></polyline>
                            <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path>
                            <rect x="6" y="14" width="12" height="8"></rect>
                        </svg>
                        <span>Yazdır</span>
                    </button>

                    <button type="button" class="btn btn-sm btn-export" id="btnPodiumPdf" title="PDF Dışa Aktar">
                        <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                            <polyline points="14 2 14 8 20 8"></polyline>
                            <line x1="16" y1="13" x2="8" y2="13"></line>
                            <line x1="16" y1="17" x2="8" y2="17"></line>
                            <polyline points="10 9 9 9 8 9"></polyline>
                        </svg>
                        <span>PDF</span>
                    </button>

                    <button type="button" class="modal-close" id="btnPodiumClose" title="Kapat" style="margin-left:4px;">&times;</button>
                </div>
            </div>

            <div class="podium-modal-body" id="podiumModalBody"></div>
        </div>
    `;

    document.body.appendChild(overlay);
    populateSubcategoryDropdown();
    renderModalContent();

    const closeModal = () => {
        if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
    };

    overlay.querySelector('#btnPodiumClose').addEventListener('click', closeModal);
    overlay.addEventListener('click', (e) => {
        if (e.target === overlay) closeModal();
    });

    const escHandler = (e) => {
        if (e.key === 'Escape') {
            closeModal();
            document.removeEventListener('keydown', escHandler);
        }
    };
    document.addEventListener('keydown', escHandler);

    const mainSelectEl = overlay.querySelector('#podiumMainCategorySelect');
    if (mainSelectEl) {
        mainSelectEl.addEventListener('change', (e) => {
            selectedMainCat = e.target.value;
            if (hasSubcategories) {
                if (selectedSubcat !== '__all_athletes__' && selectedSubcat !== '__all_subcategories__') {
                    const currentMainCat = mainCategories.find(c => c.name.toLowerCase() === selectedMainCat.toLowerCase());
                    const currentSubs = (currentMainCat && Array.isArray(currentMainCat.subcategories)) ? currentMainCat.subcategories : [];
                    if (!currentSubs.some(s => s.name.toLowerCase() === selectedSubcat.toLowerCase())) {
                        selectedSubcat = '__all_athletes__';
                    }
                }
                populateSubcategoryDropdown();
            }
            renderModalContent();
        });
    }

    const subSelectEl = overlay.querySelector('#podiumSubcategorySelect');
    if (subSelectEl) {
        subSelectEl.addEventListener('change', (e) => {
            selectedSubcat = e.target.value;
            renderModalContent();
        });
    }

    const printBtn = overlay.querySelector('#btnPodiumPrint');
    if (printBtn) {
        printBtn.addEventListener('click', (e) => {
            e.preventDefault();
            window.focus();
            setTimeout(() => {
                window.print();
            }, 50);
        });
    }

    const pdfBtn = overlay.querySelector('#btnPodiumPdf');
    if (pdfBtn) {
        pdfBtn.addEventListener('click', async (e) => {
            e.preventDefault();
            const blocks = getBlocksToRender();

            let catNameForFile = 'Tum_Kategoriler';
            let subtitle = 'Tüm Kategoriler';

            if (selectedMainCat === '__all__') {
                if (hasSubcategories && selectedSubcat === '__all_subcategories__') {
                    subtitle = 'Tüm Kategoriler - Tüm Alt Kategoriler';
                    catNameForFile = 'Tum_Kategoriler_Tum_Alt_Kategoriler';
                } else {
                    subtitle = 'Tüm Kategoriler';
                    catNameForFile = 'Tum_Kategoriler';
                }
            } else {
                const currentMainCat = mainCategories.find(c => c.name.toLowerCase() === selectedMainCat.toLowerCase()) || { name: selectedMainCat };
                if (hasSubcategories) {
                    if (selectedSubcat === '__all_subcategories__') {
                        subtitle = `${currentMainCat.name} - Tüm Alt Kategoriler`;
                        catNameForFile = `${currentMainCat.name}_Tum_Alt_Kategoriler`;
                    } else if (selectedSubcat === '__all_athletes__' || !selectedSubcat) {
                        subtitle = currentMainCat.name;
                        catNameForFile = currentMainCat.name;
                    } else {
                        subtitle = `${currentMainCat.name} - ${selectedSubcat}`;
                        catNameForFile = `${currentMainCat.name}_${selectedSubcat}`;
                    }
                } else {
                    subtitle = currentMainCat.name;
                    catNameForFile = currentMainCat.name;
                }
            }

            const payloadCategoriesData = blocks.map(b => ({
                categoryName: b.mainCategoryName,
                mainCategoryName: b.mainCategoryName,
                mainCategoryId: b.mainCategoryId,
                subcategoryName: b.subcategoryName,
                subcategoryId: b.subcategoryId,
                color: b.color || '#3b82f6',
                athletes: b.athletes
            }));

            const d = new Date();
            const day = String(d.getDate()).padStart(2, '0');
            const month = String(d.getMonth() + 1).padStart(2, '0');
            const year = d.getFullYear();
            const hour = String(d.getHours()).padStart(2, '0');
            const min = String(d.getMinutes()).padStart(2, '0');
            const sec = String(d.getSeconds()).padStart(2, '0');
            const localFormattedDateTime = `${day}.${month}.${year} ${hour}:${min}:${sec}`;

            const timestamp = (typeof window.getLocalTimestampCompact === 'function')
                ? window.getLocalTimestampCompact(d)
                : `${year}${month}${day}${hour}${min}${sec}`;

            const filename = (typeof window.generateReportFilename === 'function')
                ? window.generateReportFilename('Podium', catNameForFile, 'pdf', timestamp)
                : `Podium_${catNameForFile}_${timestamp}.pdf`;

            try {
                pdfBtn.disabled = true;

                const resp = await fetch('/api/podium/export', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        race_name: raceName,
                        subtitle: subtitle,
                        categoriesData: payloadCategoriesData,
                        filename: filename,
                        client_timestamp: timestamp,
                        client_time: localFormattedDateTime,
                        print_time: localFormattedDateTime
                    })
                });

                if (resp.ok) {
                    const blob = await resp.blob();
                    const url = window.URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = filename;
                    document.body.appendChild(a);
                    a.click();
                    setTimeout(() => {
                        if (a.parentNode) a.parentNode.removeChild(a);
                        window.URL.revokeObjectURL(url);
                    }, 500);
                } else {
                    console.error('PDF export failed:', resp.statusText);
                }
                pdfBtn.disabled = false;
            } catch (err) {
                console.error('Error exporting PDF:', err);
                pdfBtn.disabled = false;
            }
        });
    }
}

function setupFilterEventListeners() {
    // Permanent single event listeners attached ONCE on initialization
    const btnPodium = document.getElementById('btn-podium');
    if (btnPodium) {
        btnPodium.addEventListener('click', (e) => {
            e.preventDefault();
            openPodiumModal();
        });
    }

    const btnAddNote = document.getElementById('btn-add-note');
    if (btnAddNote) {
        btnAddNote.addEventListener('click', (e) => {
            e.preventDefault();
            openCategoryNoteModal();
        });
    }

    const btnTimeCutoff = document.getElementById('btn-time-cutoff');
    if (btnTimeCutoff) {
        btnTimeCutoff.addEventListener('click', (e) => {
            e.preventDefault();
            openTimeCutoffModal();
        });
    }

    const linkXlsx = document.getElementById('link-export-xlsx');
    if (linkXlsx) {
        linkXlsx.addEventListener('click', (e) => {
            e.preventDefault();
            triggerResultsExport('xlsx');
        });
    }

    const linkPdf = document.getElementById('link-export-pdf');
    if (linkPdf) {
        linkPdf.addEventListener('click', (e) => {
            e.preventDefault();
            triggerResultsExport('pdf');
        });
    }

    const viewSelect = document.getElementById('view-select');
    if (viewSelect) {
        viewSelect.addEventListener('change', (e) => {
            resultsFilterState.viewMode = e.target.value;
            syncResultsUI();
            loadAndRenderResults();
        });
    }

    const catSelect = document.getElementById('results-filter-category');
    if (catSelect) {
        catSelect.addEventListener('change', (e) => {
            const selVal = e.target.value;
            if (selVal.startsWith('sub_')) {
                const parts = selVal.split('_');
                resultsFilterState.categoryName = parts[1];
                resultsFilterState.subcategoryName = parts.slice(2).join('_');
            } else if (selVal.startsWith('cat_')) {
                const parts = selVal.split('_');
                resultsFilterState.categoryName = parts.slice(1).join('_');
                resultsFilterState.subcategoryName = null;
            } else if (selVal) {
                resultsFilterState.categoryName = selVal;
                resultsFilterState.subcategoryName = null;
            } else {
                resultsFilterState.categoryName = '';
                resultsFilterState.subcategoryName = null;
            }
            const catObj = (activeCategories || []).find(c => (c.name || '').toLowerCase() === (resultsFilterState.categoryName || '').toLowerCase());
            resultsFilterState.categoryId = catObj ? catObj.id : null;
            if (catObj && resultsFilterState.subcategoryName && Array.isArray(catObj.subcategories)) {
                const subObj = catObj.subcategories.find(s => (s.name || '').toLowerCase() === resultsFilterState.subcategoryName.toLowerCase());
                resultsFilterState.subcategoryId = subObj ? subObj.id : null;
            } else {
                resultsFilterState.subcategoryId = null;
            }
            syncResultsUI();
            loadAndRenderResults();
        });
    }

    const teamSelect = document.getElementById('results-filter-team');
    if (teamSelect) {
        teamSelect.addEventListener('change', (e) => {
            resultsFilterState.team = e.target.value;
            syncResultsUI();
            loadAndRenderResults();
        });
    }

    const tabsWrapper = document.getElementById('resultsCategoryTabsWrapper');
    if (tabsWrapper) {
        tabsWrapper.addEventListener('click', (e) => {
            const tabBtn = e.target.closest('.category-tab');
            if (!tabBtn) return;
            e.preventDefault();

            const catName = tabBtn.dataset.category || '';
            resultsFilterState.categoryName = catName;
            const catObj = (activeCategories || []).find(c => (c.name || '').toLowerCase() === (catName || '').toLowerCase());
            resultsFilterState.categoryId = catObj ? catObj.id : null;
            resultsFilterState.subcategoryName = null;
            resultsFilterState.subcategoryId = null;
            syncResultsUI();
            loadAndRenderResults();
        });
    }

    const subWrapper = document.getElementById('resultsSubcategoryTabsWrapper');
    if (subWrapper) {
        subWrapper.addEventListener('click', (e) => {
            const tabBtn = e.target.closest('.category-tab');
            if (!tabBtn) return;
            e.preventDefault();

            const subName = tabBtn.dataset.subcat;
            const subId = tabBtn.dataset.subcatId;
            if (!subName || subName === '__all__') {
                resultsFilterState.subcategoryName = null;
                resultsFilterState.subcategoryId = null;
            } else {
                resultsFilterState.subcategoryName = subName;
                resultsFilterState.subcategoryId = (subId != null && subId !== '') ? Number(subId) : null;
            }
            syncResultsUI();
            loadAndRenderResults();
        });
    }
}

(async function init() {
    setupFilterEventListeners();
    await loadRaceType();
    await loadAndRenderResults();
    setInterval(loadAndRenderResults, 3000);
})();
