// sonuclar.js - Results page with Permanent Single State Filter Architecture

const slidersSvg = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/></svg>`;

let isLapRace = true;
let activeProjectConfig = null;
let activeCategories = [];

// Single Source of Truth for Results Filter State
const resultsFilterState = {
    viewMode: 'category', // 'category', 'overall', 'team', 'fastest'
    categoryName: null,   // null = uninitialized (picks first category on load), '' = Genel Sıralama, 'Name' = specific category
    subcategoryName: null,// null = all subcategories in category, 'Name' = specific subcategory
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
    const projectData = await api('/api/project');
    if (projectData && projectData.active) {
        activeProjectConfig = projectData.active;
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

function formatGapSecs(gapSeconds) {
    if (gapSeconds == null || isNaN(gapSeconds) || gapSeconds <= 0.0001) return '-';
    const hrs = Math.floor(gapSeconds / 3600);
    const mins = Math.floor((gapSeconds % 3600) / 60);
    const secs = Math.floor(gapSeconds % 60);
    const ms = Math.round((gapSeconds - Math.floor(gapSeconds)) * 1000);
    const pad = (num, size = 2) => String(num).padStart(size, '0');
    let str = '+';
    if (hrs > 0) {
        str += `${hrs}h${pad(mins)}'${pad(secs)}"`;
    } else {
        str += `${pad(mins)}'${pad(secs)}"`;
    }
    if (ms > 0 || isLapRace === false || activeProjectConfig?.is_time_trial) {
        str += `.${pad(ms, 3)}`;
    }
    return str;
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

    let html = hasSubcats ? '' : '<option value="">Genel Sıralama</option>';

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
            catSelect.value = sortedCategories.length > 0 ? `cat_${sortedCategories[0]}` : '';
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

    if (hasSubcats) {
        // ROW 1: Main Categories
        const currentJson = JSON.stringify({ mode: 'hierarchical', tabs: tabsWithColors, active: resultsFilterState.categoryName });
        if (currentJson !== lastTabsJson) {
            lastTabsJson = currentJson;
            let html = '';
            tabsWithColors.forEach(item => {
                const isActive = item.name === resultsFilterState.categoryName;
                const colorBarHtml = `<span class="category-tab-color-bar" style="background-color: ${item.color};"></span>`;
                html += `<button type="button" class="category-tab ${isActive ? 'active' : ''}" data-category="${item.name}">
                    <span class="tab-name">${item.name}</span>
                    ${colorBarHtml}
                </button>`;
            });
            wrapper.innerHTML = html;
        } else {
            wrapper.querySelectorAll('.category-tab').forEach(btn => {
                const catName = btn.dataset.category || '';
                if (catName === resultsFilterState.categoryName) {
                    btn.classList.add('active');
                } else {
                    btn.classList.remove('active');
                }
            });
        }

        // ROW 2: [Tüm Sporcular] + subcategories of currently selected main category
        if (subtabsBar && subWrapper) {
            subtabsBar.style.display = (resultsFilterState.viewMode === 'category') ? 'block' : 'none';
            const currentCatObj = (activeCategories || []).find(c => c.name === resultsFilterState.categoryName);
            const subList = (currentCatObj && Array.isArray(currentCatObj.subcategories)) ? currentCatObj.subcategories : [];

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
        // Flat mode
        if (subtabsBar) subtabsBar.style.display = 'none';

        const currentJson = JSON.stringify({ mode: 'flat', tabs: tabsWithColors, active: resultsFilterState.categoryName });
        if (currentJson !== lastTabsJson) {
            lastTabsJson = currentJson;

            let html = `<button type="button" class="category-tab ${!resultsFilterState.categoryName && !resultsFilterState.subcategoryName ? 'active' : ''}" data-category="">
                <span class="tab-name">Genel Sıralama</span>
            </button>`;

            tabsWithColors.forEach(item => {
                const isActive = item.name === resultsFilterState.categoryName && !resultsFilterState.subcategoryName;
                const colorBarHtml = `<span class="category-tab-color-bar" style="background-color: ${item.color};"></span>`;
                html += `<button type="button" class="category-tab ${isActive ? 'active' : ''}" data-category="${item.name}">
                    <span class="tab-name">${item.name}</span>
                    ${colorBarHtml}
                </button>`;
            });

            wrapper.innerHTML = html;
        } else {
            wrapper.querySelectorAll('.category-tab').forEach(btn => {
                const catName = btn.dataset.category || '';
                if (catName === resultsFilterState.categoryName && !resultsFilterState.subcategoryName) {
                    btn.classList.add('active');
                } else if (!catName && !resultsFilterState.categoryName && !resultsFilterState.subcategoryName) {
                    btn.classList.add('active');
                } else {
                    btn.classList.remove('active');
                }
            });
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
            html += `<option value="${t}">${t}</option>`;
        });
        teamSelect.innerHTML = html;
    }
    teamSelect.value = resultsFilterState.team;
}

function filterRows(rows) {
    if (!rows) return [];
    return rows.filter(r => {
        if (resultsFilterState.categoryName && r.category_name && r.category_name !== resultsFilterState.categoryName) {
            return false;
        }
        if (resultsFilterState.subcategoryName && (r.subcategory_name || '') !== resultsFilterState.subcategoryName) {
            return false;
        }
        if (resultsFilterState.team && (r.team || '').trim().toLowerCase() !== resultsFilterState.team.toLowerCase()) {
            return false;
        }
        return true;
    });
}

function renderOverallTable(data) {
    const rows = filterRows(data);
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
                        val = `<strong class="sira">${r.position}</strong>`;
                        break;
                    case 'bib_number':
                        val = r.bib_number;
                        break;
                    case 'first_name':
                        val = r.first_name || '-';
                        break;
                    case 'last_name':
                        val = r.last_name || '-';
                        break;
                    case 'license_number':
                        val = r.license_number || '-';
                        break;
                    case 'team':
                        val = r.team || '-';
                        break;
                    case 'birth_year':
                        val = r.birth_year || '-';
                        break;
                    case 'category_name':
                        val = r.category_name || '-';
                        break;
                    case 'subcategory_name':
                        val = r.subcategory_name || '-';
                        break;
                    case 'laps_completed':
                        val = lapsDisplay;
                        break;
                    case 'adjusted_time':
                        val = timeDisplay;
                        break;
                    case 'gap':
                        val = gapDisplay;
                        break;
                    case 'avg_speed':
                        if (!isNonFinisher && !isOtl && (r.status === 'finished' || (r.adjusted_seconds > 0 && (!isLapRace || r.laps_completed > 0)))) {
                            if (r.avg_speed_kmh != null && !isNaN(r.avg_speed_kmh) && Number(r.avg_speed_kmh) > 0) {
                                val = Number(r.avg_speed_kmh).toFixed(2);
                            } else if (r.avg_speed != null && r.avg_speed !== '' && r.avg_speed !== '-' && r.avg_speed !== '—') {
                                val = String(r.avg_speed).replace(/\s*km\/h/i, '').trim();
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
                        val = r[col.key] ?? '-';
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

function recalculateSubcategoryView(rows) {
    if (!rows || rows.length === 0) return [];
    if (!resultsFilterState.subcategoryName) return rows;

    const isLap = (window.currentRaceType === 'turlu' || isLapRace !== false);
    const finishers = rows.filter(r => !['dnf', 'dns', 'dq', 'otl', 'not_started'].includes(String(r.status || '').toLowerCase()));
    
    // Find leader in this subcategory
    const leader = finishers.find(r => (typeof r.adjusted_seconds === 'number' && r.adjusted_seconds > 0) || (r.adjusted_time && r.adjusted_time !== '-'));
    
    let currentRank = 1;
    return rows.map(r => {
        const s = String(r.status || '').toLowerCase();
        const isNonFinisher = ['dnf', 'dns', 'dq'].includes(s);
        const isOtl = (s === 'otl');
        const isNotStarted = (s === 'not_started' || (s === 'registered' && (!r.adjusted_seconds || r.adjusted_seconds <= 0) && (!r.laps_completed || r.laps_completed <= 0)));
        
        if (isNonFinisher || isNotStarted) {
            return {
                ...r,
                position: isNonFinisher ? s.toUpperCase() : '-',
                gap: '-',
                adjusted_time: '-',
                avg_speed: '',
                avg_speed_kmh: null,
                avg_speed_str: '-'
            };
        }
        if (isOtl) {
            return { ...r, position: 'OTL', gap: '-', adjusted_time: '-', avg_speed: '', avg_speed_kmh: null, avg_speed_str: '-' };
        }
        
        const myRank = currentRank++;
        let gap = '-';
        let adjTime = r.adjusted_time;
        let avgSpd = r.avg_speed;
        let avgSpdKmh = r.avg_speed_kmh;
        let avgSpdStr = r.avg_speed_str;

        if (leader) {
            const leaderLaps = Number(leader.laps_completed) || 0;
            const entryLaps = Number(r.laps_completed) || 0;

            if (isLap && leaderLaps > 0 && entryLaps > 0 && leaderLaps > entryLaps) {
                const deficit = leaderLaps - entryLaps;
                gap = deficit === 1 ? '-1 Lap' : `-${deficit} Laps`;
                adjTime = '-';
            } else if (typeof r.adjusted_seconds === 'number' && typeof leader.adjusted_seconds === 'number' && r.adjusted_seconds > 0 && leader.adjusted_seconds > 0) {
                const diff = r.adjusted_seconds - leader.adjusted_seconds;
                gap = diff <= 0.0001 ? '-' : formatGapSecs(diff);
            }
        }
        return {
            ...r,
            position: myRank,
            gap,
            adjusted_time: adjTime,
            avg_speed: avgSpd,
            avg_speed_kmh: avgSpdKmh,
            avg_speed_str: avgSpdStr
        };
    });
}

function renderSingleCategoryTable(categoryName, rawRows, counts) {
    let rows = filterRows(rawRows);
    if (resultsFilterState.subcategoryName) {
        rows = recalculateSubcategoryView(rows);
    }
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
                        val = `<strong class="sira">${r.position}</strong>`;
                        break;
                    case 'bib_number':
                        val = r.bib_number;
                        break;
                    case 'first_name':
                        val = r.first_name || '-';
                        break;
                    case 'last_name':
                        val = r.last_name || '-';
                        break;
                    case 'license_number':
                        val = r.license_number || '-';
                        break;
                    case 'team':
                        val = r.team || '-';
                        break;
                    case 'birth_year':
                        val = r.birth_year || '-';
                        break;
                    case 'category_name':
                        val = r.category_name || categoryName;
                        break;
                    case 'subcategory_name':
                        val = r.subcategory_name || '-';
                        break;
                    case 'laps_completed':
                        val = lapsDisplay;
                        break;
                    case 'adjusted_time':
                        val = timeDisplay;
                        break;
                    case 'gap':
                        val = gapDisplay;
                        break;
                    case 'avg_speed':
                        if (!isNonFinisher && !isOtl && (r.status === 'finished' || (r.adjusted_seconds > 0 && (!isLapRace || r.laps_completed > 0)))) {
                            if (r.avg_speed_kmh != null && !isNaN(r.avg_speed_kmh) && Number(r.avg_speed_kmh) > 0) {
                                val = Number(r.avg_speed_kmh).toFixed(2);
                            } else if (r.avg_speed != null && r.avg_speed !== '' && r.avg_speed !== '-' && r.avg_speed !== '—') {
                                val = String(r.avg_speed).replace(/\s*km\/h/i, '').trim();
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
                        val = r[col.key] ?? '-';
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
            html += `<tr><td>${t.team}</td><td>${t.athlete_count}</td><td>${t.finisher_count}</td></tr>`;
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
                <td class="col-center">${s.bib_number}</td><td class="col-left">${s.full_name}</td><td class="col-left">${s.category_name || '-'}</td>
                <td class="col-center">${s.lap_number}</td><td class="col-center">${s.split_time}</td>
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
            // First time opening Sonuçlar: select the first category.
            // Subsequent updates: preserve whatever category or Genel Sıralama ('') the user selected.
            if (resultsFilterState.categoryName === null || resultsFilterState.categoryName === undefined) {
                resultsFilterState.categoryName = categories.length > 0 ? categories[0] : '';
            } else if (resultsFilterState.categoryName === '') {
                // User selected Genel Sıralama: PRESERVED
                resultsFilterState.categoryName = '';
            } else if (categories.includes(resultsFilterState.categoryName)) {
                // User selected specific category: PRESERVED
            } else {
                // Previously selected category no longer exists: fallback
                resultsFilterState.categoryName = categories.length > 0 ? categories[0] : '';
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

        // First time opening Sonuçlar: select the first category.
        // Subsequent updates: preserve whatever category or Genel Sıralama ('') the user selected.
        if (resultsFilterState.categoryName === null || resultsFilterState.categoryName === undefined) {
            resultsFilterState.categoryName = categories.length > 0 ? categories[0] : '';
        } else if (resultsFilterState.categoryName === '') {
            // User selected Genel Sıralama: PRESERVED
            resultsFilterState.categoryName = '';
        } else if (categories.includes(resultsFilterState.categoryName)) {
            // User selected specific category: PRESERVED
        } else {
            // Previously selected category no longer exists: fallback
            resultsFilterState.categoryName = categories.length > 0 ? categories[0] : '';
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
                <h3 class="modal-title">Zaman Barajı - ${activeCatName}</h3>
                <button type="button" class="modal-close" id="btnCutoffClose" title="Kapat">&times;</button>
            </div>
            <div class="modal-body" style="padding:0;">
                <div class="cutoff-card">
                    <div class="cutoff-card-row">
                        <span class="cutoff-card-label">Kategori Lideri:</span>
                        <strong class="cutoff-card-value">${leader.first_name || ''} ${leader.last_name || ''} (#${leader.bib_number}) — ${leader.adjusted_time}</strong>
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
                    <td style="text-align:center;"><strong>${pos}</strong></td>
                    <td style="text-align:center;">${e.bib_number}</td>
                    <td>${fullName}</td>
                    <td style="text-align:right;">${e.adjusted_time || '-'}</td>
                    <td style="text-align:right;" class="gap-col">${gapStr}</td>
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

    // 3. Collect valid categories (preserving race defined order, excluding artificial "Genel")
    const definedCatNames = (activeCategories || []).map(c => c.name);
    const resultsCatNames = Object.keys(categoryResults || {});
    const validCategories = [
        ...definedCatNames,
        ...resultsCatNames.filter(k => !definedCatNames.includes(k))
    ].filter(Boolean);

    if (validCategories.length === 0) {
        if (window.dialogs) {
            await dialogs.alert('Podyum için tanımlı bir kategori bulunamadı.', 'Podyum');
        } else {
            alert('Podyum için tanımlı bir kategori bulunamadı.');
        }
        return;
    }

    // Currently selected category on Results page
    const currentSelectedCat = (resultsFilterState.categoryName && validCategories.includes(resultsFilterState.categoryName))
        ? resultsFilterState.categoryName
        : validCategories[0];

    // Remove any existing overlay
    const existing = document.getElementById('podiumModalOverlay');
    if (existing && existing.parentNode) {
        existing.parentNode.removeChild(existing);
    }

    // State for the podium view inside modal
    let selectedPodiumMode = (resultsFilterState.categoryName && validCategories.includes(resultsFilterState.categoryName))
        ? currentSelectedCat
        : '__all__'; // '__all__' = Tüm Kategoriler, '__selected__' = Seçili Kategori, or specific Category Name

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay dialog-overlay active';
    overlay.id = 'podiumModalOverlay';

    function renderPodiumCategoryBlock(catName) {
        const catRows = categoryResults[catName] || [];
        const top3 = getPodiumAthletesForCategory(catRows);
        const catObj = (activeCategories || []).find(c => c.name === catName);
        const catColor = catObj?.color || '#3b82f6';

        let html = `
        <div class="podium-category-block" data-category="${escapeHtml(catName)}">
            <div class="podium-category-header">
                <span class="podium-category-bar" style="background-color: ${catColor};"></span>
                <h3 class="podium-category-name">${escapeHtml(catName)}</h3>
            </div>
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
                const posNum = Number(r.position) || (idx + 1);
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

        let categoriesToRender = [];
        if (selectedPodiumMode === '__all__') {
            categoriesToRender = validCategories;
        } else if (selectedPodiumMode === '__selected__') {
            categoriesToRender = [currentSelectedCat];
        } else {
            categoriesToRender = [selectedPodiumMode];
        }

        let contentHtml = `
        <div class="podium-sheet">
            <div class="podium-main-heading">
                <h2 class="podium-race-name">${escapeHtml(raceName)}</h2>
                <div class="podium-banner-title">PODYUM</div>
            </div>
            <div class="podium-lists-container">
        `;

        categoriesToRender.forEach(catName => {
            contentHtml += renderPodiumCategoryBlock(catName);
        });

        contentHtml += `
            </div>
        </div>`;

        bodyEl.innerHTML = contentHtml;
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
                    <select id="podiumCategorySelect" class="podium-category-select" title="Kategori Seç">
                        <option value="__selected__">Seçili Kategori (${escapeHtml(currentSelectedCat)})</option>
                        <option value="__all__" ${selectedPodiumMode === '__all__' ? 'selected' : ''}>Tüm Kategoriler</option>
                        <optgroup label="Kategoriler">
                            ${validCategories.map(c => `<option value="${escapeHtml(c)}" ${selectedPodiumMode === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
                        </optgroup>
                    </select>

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

    const selectEl = overlay.querySelector('#podiumCategorySelect');
    if (selectEl) {
        selectEl.addEventListener('change', (e) => {
            selectedPodiumMode = e.target.value;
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
            let categoriesToExport = [];
            let catNameForFile = 'Tum_Kategoriler';
            let subtitle = 'Tüm Kategoriler';

            if (selectedPodiumMode === '__all__') {
                categoriesToExport = validCategories;
            } else if (selectedPodiumMode === '__selected__') {
                categoriesToExport = [currentSelectedCat];
                catNameForFile = currentSelectedCat;
                subtitle = currentSelectedCat;
            } else {
                categoriesToExport = [selectedPodiumMode];
                catNameForFile = selectedPodiumMode;
                subtitle = selectedPodiumMode;
            }

            const payloadCategoriesData = categoriesToExport.map(catName => {
                const catRows = categoryResults[catName] || [];
                const athletes = getPodiumAthletesForCategory(catRows);
                const catObj = (activeCategories || []).find(c => c.name === catName);
                return {
                    categoryName: catName,
                    color: catObj?.color || '#3b82f6',
                    athletes: athletes
                };
            });

            const d = new Date();
            const timestamp = (typeof window.getLocalTimestampCompact === 'function')
                ? window.getLocalTimestampCompact(d)
                : d.toISOString().replace(/\D/g, '').slice(0, 14);

            const filename = (typeof window.generateReportFilename === 'function')
                ? window.generateReportFilename('Podium', catNameForFile, 'pdf', timestamp)
                : `Podium_${catNameForFile}_${timestamp}.pdf`;

            try {
                const originalText = pdfBtn.innerHTML;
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
                        client_time: d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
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
            resultsFilterState.subcategoryName = null;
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
            if (!subName || subName === '__all__') {
                resultsFilterState.subcategoryName = null;
            } else {
                resultsFilterState.subcategoryName = subName;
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
