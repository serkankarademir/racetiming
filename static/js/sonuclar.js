// sonuclar.js - Results page: overall / by-category / by-team / fastest laps,
// auto-refreshing every 2 seconds, plus Excel/PDF export. ALL athletes are
// shown (finishers, DNF, DNS, DQ) - Position column shows their status label
// when they're not numerically ranked. The Laps column only appears for Lap
// Race projects (hidden entirely for Final Result Race projects).

let isLapRace = true;

async function api(path) {
    const res = await fetch(path);
    if (!res.ok) return null;
    return res.json();
}

async function loadRaceType() {
    const data = await api('/api/project');
    if (data && data.active) isLapRace = data.active.is_lap_race !== false;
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
function lapsCell(r) {
    return isLapRace ? `<td>${r.laps_completed != null ? r.laps_completed : '-'}</td>` : '';
}

function renderOverall(data) {
    let html = `<table class="tablo"><thead><tr>
        <th>Sıra</th><th>Numara</th><th>Ad</th><th>Soyad</th><th>Lisans</th><th>Takım</th>
        <th>Doğum Yılı</th>${lapsHeader()}<th style="text-align:right;">Süre</th><th style="text-align:right;">Fark</th>
    </tr></thead><tbody>`;

    if (data.length === 0) html += `<tr><td colspan="${isLapRace ? 10 : 9}" style="text-align:center;">Henüz sonuç yok.</td></tr>`;

    data.forEach(r => {
        const isNonFinisher = ['dnf', 'dns', 'dq'].includes(r.status);
        const timeDisplay = isNonFinisher ? '-' : (r.adjusted_time || '-');
        const gapDisplay = isNonFinisher ? '-' : (r.gap || '-');
        const lapsDisplay = isNonFinisher ? '-' : (r.laps_completed != null ? r.laps_completed : '-');

        html += `<tr class="${isNonFinisher ? `row-${r.status}` : ''}">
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

    html += '</tbody></table>';
    return html;
}

function renderByCategory(data, counts) {
    let html = '';
    const categories = Object.keys(data);

    if (categories.length === 0) return '<p class="text-muted">Henüz sonuç yok.</p>';

    categories.forEach(category => {
        html += `<div class="category-section"><h3>${category}</h3>
        <table class="tablo"><thead><tr>
            <th>Sıra</th><th>Numara</th><th>Ad</th><th>Soyad</th><th>Lisans</th><th>Takım</th>
            <th>Doğum Yılı</th>${lapsHeader()}<th style="text-align:right;">Süre</th><th style="text-align:right;">Fark</th>
        </tr></thead><tbody>`;

        data[category].forEach(r => {
            const isNonFinisher = ['dnf', 'dns', 'dq'].includes(r.status);
            const timeDisplay = isNonFinisher ? '-' : (r.adjusted_time || '-');
            const gapDisplay = isNonFinisher ? '-' : (r.gap || '-');
            const lapsDisplay = isNonFinisher ? '-' : (r.laps_completed != null ? r.laps_completed : '-');

            html += `<tr class="${isNonFinisher ? `row-${r.status}` : ''}">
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

        html += '</tbody></table>';

        const c = counts && counts[category];
        if (c) {
            html += `<p class="category-counts-footer">Başlayan: ${c.starters}&nbsp;&nbsp;&nbsp;Bitiren: ${c.finishers}&nbsp;&nbsp;&nbsp;DNF: ${c.dnf}&nbsp;&nbsp;&nbsp;DQ: ${c.dq}&nbsp;&nbsp;&nbsp;DNS: ${c.dns}</p>`;
        }
        html += '</div>';
    });

    return html;
}

function renderByTeam(data) {
    let html = `<table class="tablo"><thead><tr>
        <th>Takım</th><th>Sporcu Sayısı</th><th>Bitirenler</th>
    </tr></thead><tbody>`;

    if (data.length === 0) html += '<tr><td colspan="3" style="text-align:center;">Henüz sonuç yok.</td></tr>';

    data.forEach(t => {
        html += `<tr><td>${t.team}</td><td>${t.athlete_count}</td><td>${t.finisher_count}</td></tr>`;
    });

    html += '</tbody></table>';
    return html;
}

function renderFastest(data) {
    let html = `<table class="tablo"><thead><tr>
        <th>Numara</th><th>Ad Soyad</th><th>Kategori</th><th>Tur</th><th style="text-align:right;">Ara Zaman</th>
    </tr></thead><tbody>`;

    if (data.length === 0) html += '<tr><td colspan="5" style="text-align:center;">Henüz tur verisi yok.</td></tr>';

    data.forEach(s => {
        html += `<tr>
            <td>${s.bib_number}</td><td>${s.full_name}</td><td>${s.category_name || '-'}</td>
            <td>${s.lap_number}</td><td class="saga-yasla">${s.split_time}</td>
        </tr>`;
    });

    html += '</tbody></table>';
    return html;
}

function updateExportControls(view, categoryNames) {
    const exportGroup = document.getElementById('category-export-group');
    const select = document.getElementById('export-category-select');

    if (view === 'category' && categoryNames.length > 0) {
        exportGroup.style.display = '';

        const previousValue = select.value;
        const currentOptionValues = Array.from(select.options).map(o => o.value);
        const sameOptions = currentOptionValues.length === categoryNames.length &&
            currentOptionValues.every((v, i) => v === categoryNames[i]);

        if (!sameOptions) {
            select.innerHTML = categoryNames.map(c => `<option value="${c}">${c}</option>`).join('');
            // Restore the previous selection if it still exists, instead of
            // silently resetting to the first category on every auto-refresh.
            if (previousValue && categoryNames.includes(previousValue)) {
                select.value = previousValue;
            }
        }
    } else {
        exportGroup.style.display = 'none';
    }

    updateExportLinks();
}

function updateExportLinks() {
    const view = document.getElementById('view-select').value;
    const categoryName = view === 'category' ? document.getElementById('export-category-select').value : '';
    const suffix = categoryName ? `?category=${encodeURIComponent(categoryName)}&format=` : '?format=';
    document.getElementById('link-export-xlsx').href = `/api/results/export${suffix}xlsx`;
    document.getElementById('link-export-pdf').href = `/api/results/export${suffix}pdf`;
}

async function loadResults() {
    const view = document.getElementById('view-select').value;
    const container = document.getElementById('results-container');

    let data;
    if (view === 'overall') {
        data = await api('/api/results/overall');
        container.innerHTML = data ? renderOverall(data) : '<p>Açık bir yarış yok.</p>';
        updateExportControls(view, []);
    } else if (view === 'team') {
        data = await api('/api/results/by-team');
        container.innerHTML = data ? renderByTeam(data) : '<p>Açık bir yarış yok.</p>';
        updateExportControls(view, []);
    } else if (view === 'fastest') {
        data = await api('/api/results/fastest-laps');
        container.innerHTML = data ? renderFastest(data) : '<p>Açık bir yarış yok.</p>';
        updateExportControls(view, []);
    } else {
        data = await api('/api/results/by-category');
        const counts = await api('/api/results/category-counts');
        container.innerHTML = data ? renderByCategory(data, counts) : '<p>Açık bir yarış yok.</p>';
        updateExportControls(view, data ? Object.keys(data) : []);
    }
}

document.getElementById('view-select')?.addEventListener('change', loadResults);
document.getElementById('export-category-select')?.addEventListener('change', updateExportLinks);

(async function init() {
    await loadRaceType();
    await loadResults();
    setInterval(loadResults, 2000);
})();
