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
    if (!isLapRace) return '';
    const lapsStr = categoryObj?.number_of_laps || categoryObj?.laps || '-';
    let html = `<div class="results-header-info" style="display:flex; flex-wrap:wrap; gap:16px 24px; background:#f8fafc; border:1px solid #cbd5e1; border-radius:8px; padding:12px 18px; margin-bottom:16px; font-size:14px; color:#1e293b; align-items:center;">`;
    html += `<div><span style="color:#64748b; font-weight:500;">Tur Sayısı:</span> <strong>${lapsStr}</strong></div>`;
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
    const tabsWithColors = sortedCategories.map(catName => {
        const catObj = (activeCategories || []).find(c => c.name === catName);
        return { name: catName, color: catObj?.color || '#4f46e5' };
    });
    const currentJson = JSON.stringify(tabsWithColors);

    if (currentJson !== lastTabsJson) {
        lastTabsJson = currentJson;

        let html = `<button type="button" class="category-tab ${!resultsFilterState.categoryName ? 'active' : ''}" data-category="">
            <span class="tab-name">Genel Sıralama</span>
        </button>`;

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

    const layout = window.ColumnManager ? window.ColumnManager.getLayout('results') : [];
    const visibleCols = layout.filter(col => col.visible !== false);

    const slidersSvg = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/></svg>`;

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
                        val = `${r.last_name || '-'}${statusBadge(r.status)}`;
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
                        if (!isNonFinisher && r.status === 'finished' && r.adjusted_seconds > 0) {
                            if (r.avg_speed_kmh != null && !isNaN(r.avg_speed_kmh)) {
                                val = Number(r.avg_speed_kmh).toFixed(2);
                            } else if (r.avg_speed != null && r.avg_speed !== '') {
                                val = r.avg_speed;
                            } else if (r.completed_distance_km > 0) {
                                val = (r.completed_distance_km / (r.adjusted_seconds / 3600)).toFixed(2);
                            } else if (r.category_total_distance_km > 0) {
                                val = (r.category_total_distance_km / (r.adjusted_seconds / 3600)).toFixed(2);
                            } else {
                                val = '';
                            }
                        } else {
                            val = '';
                        }
                        break;
                    case 'points':
                        val = (isNonFinisher || r.points == null) ? '' : r.points;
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
            const isUnknown = r.is_unknown || r.first_name === 'Unknown' || r.last_name === 'Unknown' || categoryName === 'Unknown';
            const rowClass = `${isNonFinisher ? `row-${r.status}` : ''} ${isUnknown ? 'row-unknown' : ''}`.trim();
            const timeDisplay = isNonFinisher ? '-' : (r.adjusted_time || '-');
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
                        val = `${r.last_name || '-'}${statusBadge(r.status)}`;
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
                        if (!isNonFinisher && r.status === 'finished' && r.adjusted_seconds > 0) {
                            if (r.avg_speed_kmh != null && !isNaN(r.avg_speed_kmh)) {
                                val = Number(r.avg_speed_kmh).toFixed(2);
                            } else if (r.avg_speed != null && r.avg_speed !== '') {
                                val = r.avg_speed;
                            } else if (r.completed_distance_km > 0) {
                                val = (r.completed_distance_km / (r.adjusted_seconds / 3600)).toFixed(2);
                            } else if (r.category_total_distance_km > 0) {
                                val = (r.category_total_distance_km / (r.adjusted_seconds / 3600)).toFixed(2);
                            } else {
                                val = '';
                            }
                        } else {
                            val = '';
                        }
                        break;
                    case 'points':
                        val = (isNonFinisher || r.points == null) ? '' : r.points;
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
        subtitle = resultsFilterState.categoryName;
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

    return { columns, rows, subtitle, summary };
}

async function triggerResultsExport(format) {
    const exportData = getExportDataForResults();

    const params = new URLSearchParams();
    if (resultsFilterState.categoryName) {
        params.append('category', resultsFilterState.categoryName);
    }
    if (resultsFilterState.team) {
        params.append('team', resultsFilterState.team);
    }
    params.append('format', format);

    try {
        const res = await fetch(`/api/results/export?${params.toString()}`, {
            method: exportData ? 'POST' : 'GET',
            headers: exportData ? { 'Content-Type': 'application/json' } : {},
            body: exportData ? JSON.stringify({ ...exportData, format }) : undefined
        });

        if (!res.ok) {
            console.error('Export request failed');
            return;
        }

        const blob = await res.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        const catFilename = resultsFilterState.categoryName ? resultsFilterState.categoryName.replace(/[^a-zA-Z0-9]/g, '_') : 'overall';
        a.download = format === 'pdf' ? `results_${catFilename}.pdf` : `results_${catFilename}.xlsx`;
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

    if (container && window.ColumnManager && (view === 'category' || view === 'overall')) {
        window.ColumnManager.attachTableListeners(container, 'results', () => loadAndRenderResults());
    }

    syncResultsUI();
    updateExportLinks();
}

function setupFilterEventListeners() {
    // Permanent single event listeners attached ONCE on initialization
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
