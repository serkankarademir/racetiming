// sonuclar.js - Results page with Permanent Single State Filter Architecture

let isLapRace = true;
let activeProjectConfig = null;
let activeCategories = [];

// Single Source of Truth for Results Filter State
const resultsFilterState = {
    viewMode: 'category', // 'category', 'overall', 'team', 'fastest'
    categoryName: '',     // Category name (or '' for all)
    team: ''              // Team name (or '' for all)
};

window.clientTZ = window.clientTZ || ((typeof Intl !== 'undefined' && Intl.DateTimeFormat) ? Intl.DateTimeFormat().resolvedOptions().timeZone : 'UTC');
var clientTZ = window.clientTZ;
if (typeof document !== 'undefined') {
    document.cookie = `app_timezone=${encodeURIComponent(clientTZ)}; path=/; max-age=31536000`;
}

async function api(path, options = {}) {
    const res = await fetch(path, {
        headers: {
            'X-Timezone': clientTZ,
            ...(options.headers || {})
        },
        ...options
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
    if (status === 'dnf') return ' <span class="badge badge-dnf">DNF</span>';
    if (status === 'dq') return ' <span class="badge badge-dq">DQ</span>';
    if (status === 'dns') return ' <span class="badge badge-dns">DNS</span>';
    return '';
}

function lapsHeader() {
    return isLapRace ? '<th>Tur</th>' : '';
}

function renderResultsHeaderBox(categoryObj, rawRows) {
    const dateStr = activeProjectConfig?.race_date || '-';
    const timeStr = categoryObj?.start_time || '--:--:--';

    let distStr = '-';
    if (categoryObj && categoryObj.total_distance_km) {
        distStr = `${parseFloat(categoryObj.total_distance_km).toFixed(2)} km`;
    } else if (activeCategories && activeCategories.length > 0) {
        const dists = activeCategories.map(c => parseFloat(c.total_distance_km || 0)).filter(d => d > 0);
        if (dists.length > 0) {
            const min = Math.min(...dists);
            const max = Math.max(...dists);
            distStr = min === max ? `${min.toFixed(2)} km` : `${min.toFixed(2)} - ${max.toFixed(2)} km`;
        }
    }

    // Calculate winner avg speed
    const winner = (rawRows || []).find(r => r.status === 'finished' && r.adjusted_seconds > 0);
    let winnerSpeedStr = '-';
    if (winner && winner.adjusted_seconds > 0) {
        let winDist = winner.completed_distance_km || winner.category_total_distance_km || 0;
        if (!winDist && categoryObj && categoryObj.total_distance_km) {
            winDist = categoryObj.total_distance_km;
        }
        if (winDist > 0) {
            const spd = winDist / (winner.adjusted_seconds / 3600);
            winnerSpeedStr = `${spd.toFixed(2)} km/h`;
        }
    }

    const lapsStr = isLapRace ? (categoryObj?.number_of_laps || categoryObj?.laps || '-') : null;

    let html = `<div class="results-header-info" style="display:flex; flex-wrap:wrap; gap:16px 24px; background:#f8fafc; border:1px solid #cbd5e1; border-radius:8px; padding:12px 18px; margin-bottom:16px; font-size:14px; color:#1e293b; align-items:center;">`;
    html += `<div><span style="color:#64748b; font-weight:500;">Tarih:</span> <strong>${dateStr}</strong></div>`;
    html += `<div><span style="color:#64748b; font-weight:500;">Saat:</span> <strong>${timeStr}</strong></div>`;
    html += `<div><span style="color:#64748b; font-weight:500;">Mesafe:</span> <strong>${distStr}</strong></div>`;
    if (isLapRace) {
        html += `<div><span style="color:#64748b; font-weight:500;">Tur Sayısı:</span> <strong>${lapsStr}</strong></div>`;
    }
    html += `<div><span style="color:#64748b; font-weight:500;">Ort. Hız:</span> <strong style="color:#2563eb;">${(winnerSpeedStr && winnerSpeedStr !== '-') ? winnerSpeedStr : '—'}</strong></div>`;
    html += `</div>`;

    return html;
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
    if (catSelect) catSelect.value = resultsFilterState.categoryName;

    const teamSelect = document.getElementById('results-filter-team');
    if (teamSelect) teamSelect.value = resultsFilterState.team;

    // Show or hide Category Tabs Bar depending on view mode
    const tabsBar = document.getElementById('resultsCategoryTabsBar');
    if (tabsBar) {
        tabsBar.style.display = (resultsFilterState.viewMode === 'category') ? 'block' : 'none';
    }

    // Sync active class on Category Tabs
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
}

let lastCategoriesJson = '';
function updateCategoryDropdown(categories) {
    const catSelect = document.getElementById('results-filter-category');
    if (!catSelect) return;

    const sortedCategories = Array.from(new Set(categories)).filter(Boolean);
    const currentJson = JSON.stringify(sortedCategories);

    if (currentJson !== lastCategoriesJson) {
        lastCategoriesJson = currentJson;
        let html = '<option value="">Genel Sıralama</option>';
        sortedCategories.forEach(c => {
            html += `<option value="${c}">${c}</option>`;
        });
        catSelect.innerHTML = html;
    }
    catSelect.value = resultsFilterState.categoryName;
}

let lastTabsJson = '';
function updateCategoryTabsNav(categories) {
    const wrapper = document.getElementById('resultsCategoryTabsWrapper');
    if (!wrapper) return;

    const sortedCategories = Array.from(new Set(categories)).filter(Boolean);
    const currentJson = JSON.stringify(sortedCategories);

    if (currentJson !== lastTabsJson) {
        lastTabsJson = currentJson;

        let html = `<button type="button" class="category-tab ${!resultsFilterState.categoryName ? 'active' : ''}" data-category="">
            <span class="tab-name">Genel Sıralama</span>
        </button>`;

        sortedCategories.forEach(catName => {
            const isActive = catName === resultsFilterState.categoryName;
            html += `<button type="button" class="category-tab ${isActive ? 'active' : ''}" data-category="${catName}">
                <span class="tab-name">${catName}</span>
            </button>`;
        });

        wrapper.innerHTML = html;
    } else {
        // Sync active state without recreating HTML
        wrapper.querySelectorAll('.category-tab').forEach(btn => {
            const catName = btn.dataset.category || '';
            if (catName === resultsFilterState.categoryName) {
                btn.classList.add('active');
            } else {
                btn.classList.remove('active');
            }
        });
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
        if (resultsFilterState.team && (r.team || '').trim().toLowerCase() !== resultsFilterState.team.toLowerCase()) {
            return false;
        }
        return true;
    });
}

function renderOverallTable(data) {
    const rows = filterRows(data);
    let html = renderResultsHeaderBox(null, rows);

    html += `<table class="tablo"><thead><tr>
        <th>Sıra</th><th>Numara</th><th>Ad</th><th>Soyad</th><th>Lisans</th><th>Takım</th>
        <th>Doğum Yılı</th><th>Kategori</th>${lapsHeader()}<th style="text-align:right;">Süre</th><th style="text-align:right;">Fark</th>
    </tr></thead><tbody>`;

    if (!rows || rows.length === 0) {
        html += `<tr><td colspan="${isLapRace ? 11 : 10}" style="text-align:center;">Sonuç bulunamadı.</td></tr>`;
    } else {
        let startersCount = 0;
        let finishersCount = 0;
        let dnfCount = 0;
        let dnsCount = 0;
        let dqCount = 0;

        rows.forEach(r => {
            if (r.status === 'dns') dnsCount++;
            else {
                startersCount++;
                if (r.status === 'dnf') dnfCount++;
                else if (r.status === 'dq') dqCount++;
                else if (r.status === 'finished') finishersCount++;
            }

            const isNonFinisher = ['dnf', 'dns', 'dq'].includes(r.status);
            const isUnknown = r.is_unknown || r.first_name === 'Unknown' || r.last_name === 'Unknown' || r.category_name === 'Unknown';
            const rowClass = `${isNonFinisher ? `row-${r.status}` : ''} ${isUnknown ? 'row-unknown' : ''}`.trim();
            const timeDisplay = isNonFinisher ? '-' : (r.adjusted_time || '-');
            const gapDisplay = isNonFinisher ? '-' : (r.gap || '-');
            const lapsDisplay = isNonFinisher ? '-' : (r.laps_completed != null ? r.laps_completed : '-');

            html += `<tr class="${rowClass}">
                <td class="sira"><strong>${r.position}</strong></td>
                <td>${r.bib_number}</td>
                <td>${r.first_name}</td>
                <td>${r.last_name}${statusBadge(r.status)}</td>
                <td>${r.license_number || '-'}</td>
                <td>${r.team || '-'}</td>
                <td>${r.birth_year || '-'}</td>
                <td>${r.category_name || '-'}</td>
                ${isLapRace ? `<td>${lapsDisplay}</td>` : ''}
                <td class="saga-yasla">${timeDisplay}</td>
                <td class="saga-yasla">${gapDisplay}</td>
            </tr>`;
        });

        html += '</tbody></table>';

        if (!resultsFilterState.team) {
            html += `<div class="results-summary-footer">
                Toplam: <strong>${startersCount}</strong>&nbsp;&nbsp;•&nbsp;&nbsp;Bitiren: <strong>${finishersCount}</strong>&nbsp;&nbsp;•&nbsp;&nbsp;DNF: <strong>${dnfCount}</strong>&nbsp;&nbsp;•&nbsp;&nbsp;DQ: <strong>${dqCount}</strong>&nbsp;&nbsp;•&nbsp;&nbsp;DNS: <strong>${dnsCount}</strong>
            </div>`;
        }

        return html;
    }

    html += '</tbody></table>';
    return html;
}

function renderSingleCategoryTable(categoryName, rawRows, counts) {
    const rows = filterRows(rawRows);
    const categoryObj = activeCategories.find(c => c.name.toLowerCase() === categoryName.toLowerCase());

    let html = renderResultsHeaderBox(categoryObj, rows);

    html += `<table class="tablo"><thead><tr>
        <th>Sıra</th><th>Numara</th><th>Ad</th><th>Soyad</th><th>Lisans</th><th>Takım</th>
        <th>Doğum Yılı</th>${lapsHeader()}<th style="text-align:right;">Süre</th><th style="text-align:right;">Fark</th>
    </tr></thead><tbody>`;

    if (!rows || rows.length === 0) {
        html += `<tr><td colspan="${isLapRace ? 10 : 9}" style="text-align:center;">Bu kategoride seçilen filtrelere uygun sonuç yok.</td></tr>`;
    } else {
        rows.forEach(r => {
            const isNonFinisher = ['dnf', 'dns', 'dq'].includes(r.status);
            const isUnknown = r.is_unknown || r.first_name === 'Unknown' || r.last_name === 'Unknown' || categoryName === 'Unknown';
            const rowClass = `${isNonFinisher ? `row-${r.status}` : ''} ${isUnknown ? 'row-unknown' : ''}`.trim();
            const timeDisplay = isNonFinisher ? '-' : (r.adjusted_time || '-');
            const gapDisplay = isNonFinisher ? '-' : (r.gap || '-');
            const lapsDisplay = isNonFinisher ? '-' : (r.laps_completed != null ? r.laps_completed : '-');

            html += `<tr class="${rowClass}">
                <td class="sira"><strong>${r.position}</strong></td>
                <td>${r.bib_number}</td>
                <td>${r.first_name}</td>
                <td>${r.last_name}${statusBadge(r.status)}</td>
                <td>${r.license_number || '-'}</td>
                <td>${r.team || '-'}</td>
                <td>${r.birth_year || '-'}</td>
                ${isLapRace ? `<td>${lapsDisplay}</td>` : ''}
                <td class="saga-yasla">${timeDisplay}</td>
                <td class="saga-yasla">${gapDisplay}</td>
            </tr>`;
        });
    }

    html += '</tbody></table>';

    if (counts && !resultsFilterState.team) {
        html += `<div class="results-summary-footer">
            Toplam: <strong>${counts.starters}</strong>&nbsp;&nbsp;•&nbsp;&nbsp;Bitiren: <strong>${counts.finishers}</strong>&nbsp;&nbsp;•&nbsp;&nbsp;DNF: <strong>${counts.dnf}</strong>&nbsp;&nbsp;•&nbsp;&nbsp;DQ: <strong>${counts.dq}</strong>&nbsp;&nbsp;•&nbsp;&nbsp;DNS: <strong>${counts.dns}</strong>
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
        <th>Numara</th><th>Ad Soyad</th><th>Kategori</th><th>Tur</th><th style="text-align:right;">Ara Zaman</th>
    </tr></thead><tbody>`;

    if (!rows || rows.length === 0) {
        html += '<tr><td colspan="5" style="text-align:center;">Henüz tur verisi yok.</td></tr>';
    } else {
        rows.forEach(s => {
            html += `<tr>
                <td>${s.bib_number}</td><td>${s.full_name}</td><td>${s.category_name || '-'}</td>
                <td>${s.lap_number}</td><td class="saga-yasla">${s.split_time}</td>
            </tr>`;
        });
    }

    html += '</tbody></table>';
    return html;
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

    const qs = params.toString();
    const suffix = qs ? `?${qs}&format=` : '?format=';

    if (linkXlsx) linkXlsx.href = `/api/results/export${suffix}xlsx`;
    if (linkPdf) linkPdf.href = `/api/results/export${suffix}pdf`;
}

async function loadAndRenderResults() {
    const container = document.getElementById('results-container');
    const view = resultsFilterState.viewMode;

    if (view === 'category') {
        const data = await api('/api/results/by-category');
        const counts = await api('/api/results/category-counts');

        if (!data || Object.keys(data).length === 0) {
            if (container) container.innerHTML = '<p class="text-muted" style="padding:16px;">Henüz sonuç yok veya açık bir yarış yok.</p>';
            updateExportLinks();
            return;
        }

        const categories = Object.keys(data);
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

    syncResultsUI();
    updateExportLinks();
}

function setupFilterEventListeners() {
    // Permanent single event listeners attached ONCE on initialization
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
            resultsFilterState.categoryName = e.target.value;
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

            resultsFilterState.categoryName = tabBtn.dataset.category || '';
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
