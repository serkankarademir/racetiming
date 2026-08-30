// kayit.js - Robust Athlete Manager with Permanent Single State Filter Architecture

function escapeHtml(str) {
    if (str == null) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

let categories = [];
let allAthletes = [];
let currentAthletes = [];
let editingId = null;
let table = null;

// Single Source of Truth for Filter State
const filterState = {
    search: '',
    viewMode: 'all', // 'all', 'category', 'team'
    categoryId: '',  // '' = Global Tüm Sporcular (All athletes), 'id' = specific category
    subcategoryId: null, // null = all in category, 'id' = specific subcategory
    team: ''         // team name as string, '' for all
};

let activeProjectConfig = null;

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

function updateSubcategoryDropdown(selectedCatId, selectedSubId = null) {
    const subSelect = document.getElementById('subcategory_id');
    const subGroup = document.getElementById('subcat_form_group');
    if (!subSelect) return;

    const cat = categories.find(c => String(c.id) === String(selectedCatId));
    const subcategories = (cat && Array.isArray(cat.subcategories)) ? cat.subcategories : [];

    if (subcategories.length === 0) {
        subSelect.innerHTML = '<option value="">Alt Kategori Yok</option>';
        subSelect.value = '';
        if (subGroup) subGroup.style.display = 'none';
        return;
    }

    if (subGroup) subGroup.style.display = 'block';
    let html = '<option value="">Alt Kategori Seçiniz (Opsiyonel)</option>';
    subcategories.forEach(s => {
        html += `<option value="${s.id}">${escapeHtml(s.name)}</option>`;
    });
    subSelect.innerHTML = html;
    subSelect.value = selectedSubId ? String(selectedSubId) : '';
}

let lastCategoriesJson = '';
async function loadCategories() {
    const [cats, pData] = await Promise.all([
        api('/api/categories'),
        api('/api/project').catch(() => null)
    ]);
    categories = cats || [];
    if (pData && pData.active) {
        activeProjectConfig = pData.active;
        window.activeProjectConfig = pData.active;
    }

    // Initial state / fallback validation: default to '' (Global Tüm Sporcular)
    const hasSubcats = Boolean(activeProjectConfig && activeProjectConfig.has_subcategories);
    if (!filterState.categoryId || !categories.some(c => String(c.id) === String(filterState.categoryId))) {
        filterState.categoryId = '';
        filterState.subcategoryId = null;
    }

    // Populate modal form dropdown
    const formSelect = document.getElementById('category_id');
    if (formSelect) {
        let formHtml = categories.length === 0 ? '<option value="">Kategori Yok</option>' : '';
        categories.forEach(cat => {
            formHtml += `<option value="${cat.id}">${escapeHtml(cat.name)}</option>`;
        });
        formSelect.innerHTML = formHtml;
        if (!formSelect.dataset.listenerBound) {
            formSelect.addEventListener('change', () => {
                updateSubcategoryDropdown(formSelect.value);
            });
            formSelect.dataset.listenerBound = 'true';
        }
        updateSubcategoryDropdown(formSelect.value);
    }

    // Populate filter dropdown
    const filterSelect = document.getElementById('filter-category');
    if (filterSelect) {
        let filterHtml = '<option value="">Tüm Sporcular</option>';
        categories.forEach(cat => {
            if (hasSubcats) {
                filterHtml += `<option value="cat_${cat.id}" style="font-weight: 600;">▼ ${escapeHtml(cat.name)} (Tüm Sporcular)</option>`;
                if (Array.isArray(cat.subcategories)) {
                    cat.subcategories.forEach(sub => {
                        filterHtml += `<option value="sub_${cat.id}_${sub.id}">&nbsp;&nbsp;&nbsp;&nbsp;↳ ${escapeHtml(sub.name)}</option>`;
                    });
                }
            } else {
                filterHtml += `<option value="${cat.id}">${escapeHtml(cat.name)}</option>`;
            }
        });
        filterSelect.innerHTML = filterHtml;
        if (hasSubcats) {
            if (filterState.subcategoryId) {
                filterSelect.value = `sub_${filterState.categoryId}_${filterState.subcategoryId}`;
            } else if (filterState.categoryId) {
                filterSelect.value = `cat_${filterState.categoryId}`;
            } else {
                filterSelect.value = '';
            }
        } else {
            filterSelect.value = filterState.categoryId || '';
        }
    }

    renderCategoryTabsNav();
}

function renderCategoryTabsNav() {
    const tabsBar = document.getElementById('athletesCategoryTabsBar');
    const wrapper = document.getElementById('athletesCategoryTabsWrapper');
    const subtabsBar = document.getElementById('athletesSubcategoryTabsBar');
    const subWrapper = document.getElementById('athletesSubcategoryTabsWrapper');
    if (!tabsBar || !wrapper) return;

    if (!categories || categories.length === 0) {
        tabsBar.style.display = 'none';
        if (subtabsBar) subtabsBar.style.display = 'none';
        return;
    }

    tabsBar.style.display = 'block';
    const hasSubcats = Boolean(
        (activeProjectConfig && activeProjectConfig.has_subcategories) ||
        (window.activeProjectConfig && window.activeProjectConfig.has_subcategories) ||
        (categories && categories.some(c => Array.isArray(c.subcategories) && c.subcategories.length > 0))
    );

    // ROW 1: [ Tüm Sporcular ] (Global) + [ Main Category 1 ] [ Main Category 2 ] ...
    let html = `<button type="button" class="category-tab ${!filterState.categoryId ? 'active' : ''}" data-category-id="">
        <span class="tab-name">Tüm Sporcular</span>
    </button>`;

    categories.forEach(cat => {
        const isActive = String(cat.id) === String(filterState.categoryId) || String(cat.name).trim().toLowerCase() === String(filterState.categoryId).trim().toLowerCase();
        const color = escapeHtml(cat.color || '#4f46e5');
        const colorBarHtml = `<span class="category-tab-color-bar" style="background-color: ${color};"></span>`;
        html += `<button type="button" class="category-tab ${isActive ? 'active' : ''}" data-category-id="${cat.id}">
            <span class="tab-name">${escapeHtml(cat.name)}</span>
            ${colorBarHtml}
        </button>`;
    });
    wrapper.innerHTML = html;

    // ROW 2: Displayed ONLY when a specific Main Category is selected and has subcategories
    if (subtabsBar && subWrapper) {
        if (filterState.categoryId) {
            const currentCatObj = categories.find(c => String(c.id) === String(filterState.categoryId) || String(c.name).trim().toLowerCase() === String(filterState.categoryId).trim().toLowerCase());
            const subList = (currentCatObj && Array.isArray(currentCatObj.subcategories)) ? currentCatObj.subcategories : [];

            if (subList.length === 0) {
                subtabsBar.style.display = 'none';
                filterState.subcategoryId = null;
            } else {
                subtabsBar.style.display = 'block';

                if (filterState.subcategoryId && !subList.some(s => String(s.id) === String(filterState.subcategoryId) || String(s.name).trim().toLowerCase() === String(filterState.subcategoryId).trim().toLowerCase())) {
                    filterState.subcategoryId = null;
                }

                let subHtml = `<button type="button" class="category-tab ${!filterState.subcategoryId ? 'active' : ''}" data-subcat-id="__all__">
                    <span class="tab-name">Tüm Sporcular</span>
                </button>`;

                subList.forEach(sub => {
                    const isSubActive = String(filterState.subcategoryId) === String(sub.id) || String(filterState.subcategoryId).trim().toLowerCase() === String(sub.name).trim().toLowerCase();
                    subHtml += `<button type="button" class="category-tab ${isSubActive ? 'active' : ''}" data-subcat-id="${sub.id}" data-subcat-name="${escapeHtml(sub.name)}">
                        <span class="tab-name">${escapeHtml(sub.name)}</span>
                    </button>`;
                });

                subWrapper.innerHTML = subHtml;
            }
        } else {
            subtabsBar.style.display = 'none';
            filterState.subcategoryId = null;
        }
    }
}

function syncFilterUIDisplay() {
    // Synchronize DOM control values with filterState without replacing elements
    const searchBox = document.getElementById('search-box');
    if (searchBox && document.activeElement !== searchBox) {
        searchBox.value = filterState.search;
    }

    const viewSelect = document.getElementById('view-mode-select');
    if (viewSelect) viewSelect.value = filterState.viewMode;

    const filterCategory = document.getElementById('filter-category');
    const hasSubcats = Boolean(activeProjectConfig && activeProjectConfig.has_subcategories);

    if (filterCategory) {
        if (hasSubcats) {
            if (filterState.subcategoryId) {
                filterCategory.value = `sub_${filterState.categoryId}_${filterState.subcategoryId}`;
            } else if (filterState.categoryId) {
                filterCategory.value = `cat_${filterState.categoryId}`;
            } else {
                filterCategory.value = '';
            }
        } else {
            filterCategory.value = filterState.categoryId || '';
        }
    }

    const filterTeam = document.getElementById('filter-team');
    if (filterTeam) filterTeam.value = filterState.team || '';

    // Sync active tabs on Row 1
    const wrapper = document.getElementById('athletesCategoryTabsWrapper');
    if (wrapper) {
        wrapper.querySelectorAll('.category-tab').forEach(btn => {
            const catId = btn.dataset.categoryId || '';
            if (String(catId) === String(filterState.categoryId || '')) {
                btn.classList.add('active');
            } else {
                btn.classList.remove('active');
            }
        });
    }

    // Sync active tabs on Row 2
    const subWrapper = document.getElementById('athletesSubcategoryTabsWrapper');
    if (subWrapper) {
        subWrapper.querySelectorAll('.category-tab').forEach(btn => {
            const subId = btn.dataset.subcatId;
            if (subId === '__all__' && !filterState.subcategoryId) {
                btn.classList.add('active');
            } else if (subId && String(subId) === String(filterState.subcategoryId)) {
                btn.classList.add('active');
            } else {
                btn.classList.remove('active');
            }
        });
    }
}

let lastTeamsJson = '';
function populateTeamDropdown() {
    const teamSelect = document.getElementById('filter-team');
    if (!teamSelect) return;

    const teamsSet = new Set();
    allAthletes.forEach(a => {
        if (a.team && a.team.trim()) {
            teamsSet.add(a.team.trim());
        }
    });

    const sortedTeams = Array.from(teamsSet).sort((a, b) => a.localeCompare(b, 'tr'));
    const currentJson = JSON.stringify(sortedTeams);

    if (currentJson !== lastTeamsJson) {
        lastTeamsJson = currentJson;
        let html = '<option value="">Tüm Takımlar</option>';
        sortedTeams.forEach(t => {
            html += `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`;
        });
        teamSelect.innerHTML = html;
    }

    teamSelect.value = filterState.team;
}

function formInputValue(val) {
    if (val === null || val === undefined) return '';
    const s = String(val).trim();
    if (s === '' || s === '-' || s.toLowerCase() === 'null' || s.toLowerCase() === 'undefined') return '';
    return s;
}

function cleanPayloadField(val) {
    if (val === null || val === undefined) return null;
    const s = String(val).trim();
    if (s === '' || s === '-' || s.toLowerCase() === 'null' || s.toLowerCase() === 'undefined') return null;
    return s;
}

function setupTable() {
    const tableContainer = document.getElementById('athlete-table');
    if (!tableContainer) return;

    table = createDataTable(tableContainer, {
        pageKey: 'athletes',
        columns: [
            { key: '_row', label: '#', width: 45, render: (row, index) => index + 1 },
            { key: 'bib_number', label: 'Numara', width: 70 },
            { key: 'first_name', label: 'Ad', width: 130 },
            { key: 'last_name', label: 'Soyad', width: 130 },
            { key: 'gender', label: 'Cinsiyet', width: 90, render: (row) => row.gender || '-' },
            { key: 'license_number', label: 'Lisans No', width: 110 },
            { key: 'team', label: 'Takım', width: 130 },
            { key: 'birth_year', label: 'Doğum Yılı', width: 90 },
            { key: 'chip_number', label: 'Çip No', width: 90 },
            { key: 'chip_id', label: 'Çip ID', width: 100 },
            { key: 'category_name', label: 'Kategori', width: 120, render: (row) => row.category_name || row.category || '-' },
            { key: 'subcategory_name', label: 'Alt Kategori', width: 110, render: (row) => row.subcategory_name || row.subcategory || '-' },
            { key: 'athlete_start_time', label: 'Çıkış Saati', width: 100 },
            { key: 'print_start_time', label: 'Saat', width: 90 },
        ],
        getRows: () => currentAthletes,
        rowClass: (row) => (row.is_unknown || row.first_name === 'Unknown' || row.category_name === 'Unknown') ? 'row-unknown' : (row.has_activity ? 'row-touched' : ''),
        rowActions: (row) => `
            <div class="action-btn-group">
                <button type="button" class="btn-icon btn-icon-edit btn-edit" data-id="${row.id}" title="Sporcuyu Düzenle" aria-label="Sporcuyu Düzenle">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
                        <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
                    </svg>
                </button>
                <button type="button" class="btn-icon btn-icon-danger btn-sil" data-id="${row.id}" title="Sporcuyu Sil" aria-label="Sporcuyu Sil">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <polyline points="3 6 5 6 21 6"></polyline>
                        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                        <line x1="10" y1="11" x2="10" y2="17"></line>
                        <line x1="14" y1="11" x2="14" y2="17"></line>
                    </svg>
                </button>
            </div>
        `,
    });
    table.render();

    tableContainer.addEventListener('click', (e) => {
        const silBtn = e.target.closest('.btn-sil');
        const editBtn = e.target.closest('.btn-edit');
        if (silBtn) {
            deleteAthlete(silBtn.dataset.id);
        } else if (editBtn) {
            const athlete = allAthletes.find(a => String(a.id) === editBtn.dataset.id);
            if (athlete) startEdit(athlete);
        }
    });

    tableContainer.addEventListener('contextmenu', (e) => {
        const tr = e.target.closest('tbody tr');
        if (!tr) return;
        const athId = tr.dataset.id;
        if (!athId) return;
        const athlete = allAthletes.find(a => String(a.id) === String(athId));
        if (athlete) {
            openContextMenu(e, athlete);
        }
    });
}

// --- Sağ Tık Context Menu Mantığı ---
let contextTargetAthlete = null;

function closeContextMenu() {
    const menu = document.getElementById('athletesContextMenu');
    if (menu) {
        menu.style.display = 'none';
        menu.style.visibility = 'hidden';
    }
    contextTargetAthlete = null;
}

function openContextMenu(e, athlete) {
    e.preventDefault();
    e.stopPropagation();
    contextTargetAthlete = athlete;
    const menu = document.getElementById('athletesContextMenu');
    if (!menu) return;

    menu.style.display = 'block';
    menu.style.visibility = 'hidden';

    const menuWidth = menu.offsetWidth || 180;
    const menuHeight = menu.offsetHeight || 120;
    const vpWidth = window.innerWidth;
    const vpHeight = window.innerHeight;

    const clientX = e.clientX;
    const clientY = e.clientY;

    let posX = clientX;
    if (clientX + menuWidth > vpWidth - 10) {
        posX = Math.max(10, clientX - menuWidth);
    }

    let posY = clientY;
    if (clientY + menuHeight > vpHeight - 10) {
        posY = Math.max(10, clientY - menuHeight);
    }

    menu.style.left = `${posX}px`;
    menu.style.top = `${posY}px`;
    menu.style.visibility = 'visible';
}

document.addEventListener('click', (e) => {
    if (!e.target.closest('#athletesContextMenu')) {
        closeContextMenu();
    }
});

document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        closeContextMenu();
    }
});

window.addEventListener('resize', closeContextMenu);
window.addEventListener('scroll', closeContextMenu, true);

document.getElementById('ctxEditAthlete')?.addEventListener('click', () => {
    if (!contextTargetAthlete) return;
    const athlete = contextTargetAthlete;
    closeContextMenu();
    startEdit(athlete);
});

document.getElementById('ctxDeleteAthlete')?.addEventListener('click', () => {
    if (!contextTargetAthlete) return;
    const athlete = contextTargetAthlete;
    closeContextMenu();
    deleteAthlete(athlete.id);
});

document.getElementById('ctxDeleteAllAthletes')?.addEventListener('click', () => {
    closeContextMenu();
    deleteAllAthletes();
});

async function deleteAllAthletes() {
    // 1. Onay Adımı
    const firstConfirmed = await dialogs.confirm(
        'Bu yarıştaki tüm sporcular silinecek. Devam etmek istiyor musunuz?',
        'Tümünü Sil (1/2)',
        'Devam Et',
        'İptal',
        true
    );
    if (!firstConfirmed) return;

    // 2. Onay Adımı (Kritik İşlem Uyarısı)
    const secondConfirmed = await dialogs.confirm(
        'DİKKAT: Bu işlem yarıştaki TÜM sporcu kayıtlarını kalıcı olarak silecektir. Emin misiniz?',
        'DİKKAT: Tüm Sporcular Silinecek (2/2)',
        'Tümünü Sil',
        'İptal',
        true
    );
    if (!secondConfirmed) return;

    try {
        await api('/api/athletes/all', { method: 'DELETE' });
        await fetchAllAthletes();
        if (window.ApplicationState) await window.ApplicationState.refresh();
    } catch (err) {
        if (typeof dialogs !== 'undefined' && dialogs.alert) {
            await dialogs.alert('Sporcular silinirken hata oluştu: ' + err.message, 'Hata');
        }
    }
}

async function fetchAllAthletes() {
    allAthletes = await api('/api/athletes');
    populateTeamDropdown();
    applyFiltersAndRender();
}

function applyFiltersAndRender() {
    currentAthletes = allAthletes.filter(a => {
        // Category filter
        if (filterState.categoryId && String(a.category_id) !== String(filterState.categoryId)) {
            return false;
        }
        // Subcategory filter
        if (filterState.subcategoryId && String(a.subcategory_id) !== String(filterState.subcategoryId)) {
            return false;
        }
        // Team filter
        if (filterState.team && (a.team || '').trim().toLowerCase() !== filterState.team.toLowerCase()) {
            return false;
        }
        // Text search
        if (filterState.search) {
            const bib = String(a.bib_number || '');
            const fn = (a.first_name || '').toLowerCase();
            const ln = (a.last_name || '').toLowerCase();
            const full = `${fn} ${ln}`;
            const lic = (a.license_number || '').toLowerCase();
            const tm = (a.team || '').toLowerCase();
            const cat = (a.category_name || '').toLowerCase();
            const sub = (a.subcategory_name || '').toLowerCase();

            const match = bib.includes(filterState.search) || fn.includes(filterState.search) || ln.includes(filterState.search) ||
                          full.includes(filterState.search) || lic.includes(filterState.search) || tm.includes(filterState.search) || cat.includes(filterState.search) || sub.includes(filterState.search);
            if (!match) return false;
        }
        return true;
    });

    if (table) table.render();
    updateExportLinks();
}

function getExportDataForAthletes() {
    const table = document.querySelector('#athlete-table table.data-table, table.data-table');
    if (!table) return null;

    const ths = table.querySelectorAll('thead th');
    const columns = [];
    ths.forEach((th, idx) => {
        if (th.classList.contains('th-actions') || th.classList.contains('th-col-settings') || th.querySelector('.btn-col-settings')) {
            return;
        }
        const key = th.dataset.key || (idx === 0 ? '_row' : `col_${idx}`);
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
        if (tr.querySelector('.col-center') && tr.children.length <= 1 && tr.textContent.includes('Veri yok')) return;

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

    const catSelect = document.getElementById('filter-category');
    const teamSelect = document.getElementById('filter-team');
    let catText = 'Tüm Kategoriler';
    const hasSubcats = Boolean(activeProjectConfig && activeProjectConfig.has_subcategories);
    if (filterState.categoryId) {
        const cat = categories.find(c => String(c.id) === String(filterState.categoryId));
        if (cat) {
            if (filterState.subcategoryId) {
                const sub = (cat.subcategories || []).find(s => String(s.id) === String(filterState.subcategoryId));
                catText = sub ? `${cat.name} - ${sub.name}` : cat.name;
            } else {
                catText = hasSubcats ? `${cat.name} (Tüm Sporcular)` : cat.name;
            }
        }
    } else if (catSelect && catSelect.selectedIndex >= 0 && catSelect.options[catSelect.selectedIndex]) {
        catText = catSelect.options[catSelect.selectedIndex].text.replace(/^[▼↳\s]+/, '').trim();
    }
    const teamText = (teamSelect && teamSelect.value) ? `Takım: ${teamSelect.value}` : '';
    const subtitle = teamText ? `${catText} (${teamText})` : catText;

    return { columns, rows, subtitle };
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

async function triggerAthletesExport(format) {
    const exportData = getExportDataForAthletes();
    const exportMoment = new Date();
    const localPrintTime = getLocalComputerDateTimeStr(exportMoment);
    const clientTimestamp = (typeof getLocalTimestampCompact === 'function') 
        ? getLocalTimestampCompact(exportMoment) 
        : `${exportMoment.getFullYear()}${String(exportMoment.getMonth() + 1).padStart(2, '0')}${String(exportMoment.getDate()).padStart(2, '0')}${String(exportMoment.getHours()).padStart(2, '0')}${String(exportMoment.getMinutes()).padStart(2, '0')}${String(exportMoment.getSeconds()).padStart(2, '0')}`;
    
    const tz = (typeof Intl !== 'undefined' && Intl.DateTimeFormat) ? Intl.DateTimeFormat().resolvedOptions().timeZone : '';

    let selectedCatName = '';
    if (filterState.categoryId && categories && categories.length > 0) {
        const c = categories.find(cat => String(cat.id) === String(filterState.categoryId));
        if (c) {
            if (filterState.subcategoryId) {
                const sub = (c.subcategories || []).find(s => String(s.id) === String(filterState.subcategoryId));
                selectedCatName = sub ? `${c.name}_${sub.name}` : c.name;
            } else {
                selectedCatName = c.name;
            }
        }
    }

    const filename = (typeof generateReportFilename === 'function')
        ? generateReportFilename('StartList', selectedCatName, format, clientTimestamp)
        : `StartList_${selectedCatName ? selectedCatName.replace(/\s+/g, '_') : 'Tum_Sporcular'}_${clientTimestamp}.${format}`;

    const params = new URLSearchParams();
    if (filterState.categoryId) params.append('category_id', filterState.categoryId);
    if (filterState.subcategoryId) params.append('subcategory_id', filterState.subcategoryId);
    if (selectedCatName) params.append('category_name', selectedCatName);
    if (filterState.team) params.append('team', filterState.team);
    if (filterState.search) params.append('search', filterState.search);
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

        const res = await fetch(`/api/athletes/export?${params.toString()}`, {
            method: exportData ? 'POST' : 'GET',
            headers: headers,
            body: exportData ? JSON.stringify({ 
                ...exportData, 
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
    const params = new URLSearchParams();
    if (filterState.categoryId) params.append('category_id', filterState.categoryId);
    if (filterState.subcategoryId) params.append('subcategory_id', filterState.subcategoryId);
    if (filterState.team) params.append('team', filterState.team);
    if (filterState.search) params.append('search', filterState.search);
    const tz = (typeof Intl !== 'undefined' && Intl.DateTimeFormat) ? Intl.DateTimeFormat().resolvedOptions().timeZone : '';
    if (tz) params.append('timezone', tz);

    const qs = params.toString();
    const suffix = qs ? `?${qs}&format=` : '?format=';

    const linkXlsx = document.getElementById('link-export-xlsx');
    const linkPdf = document.getElementById('link-export-pdf');

    if (linkXlsx) linkXlsx.href = `/api/athletes/export${suffix}xlsx`;
    if (linkPdf) linkPdf.href = `/api/athletes/export${suffix}pdf`;
}

function setupFilterEventListeners() {
    // Attach listeners ONCE on permanent DOM elements
    const linkXlsx = document.getElementById('link-export-xlsx');
    if (linkXlsx) {
        linkXlsx.addEventListener('click', (e) => {
            e.preventDefault();
            triggerAthletesExport('xlsx');
        });
    }

    const linkPdf = document.getElementById('link-export-pdf');
    if (linkPdf) {
        linkPdf.addEventListener('click', (e) => {
            e.preventDefault();
            triggerAthletesExport('pdf');
        });
    }

    const searchBox = document.getElementById('search-box');
    if (searchBox) {
        searchBox.addEventListener('input', (e) => {
            filterState.search = e.target.value.toLowerCase().trim();
            applyFiltersAndRender();
        });
    }

    const viewModeSelect = document.getElementById('view-mode-select');
    if (viewModeSelect) {
        viewModeSelect.addEventListener('change', (e) => {
            filterState.viewMode = e.target.value;
            syncFilterUIDisplay();
            applyFiltersAndRender();
        });
    }

    const filterCategorySelect = document.getElementById('filter-category');
    if (filterCategorySelect) {
        filterCategorySelect.addEventListener('change', (e) => {
            const selVal = e.target.value;
            if (selVal.startsWith('sub_')) {
                const parts = selVal.split('_');
                filterState.categoryId = parts[1];
                filterState.subcategoryId = parts[2];
            } else if (selVal.startsWith('cat_')) {
                const parts = selVal.split('_');
                filterState.categoryId = parts[1];
                filterState.subcategoryId = null;
            } else if (selVal) {
                filterState.categoryId = selVal;
                filterState.subcategoryId = null;
            } else {
                filterState.categoryId = '';
                filterState.subcategoryId = null;
            }
            renderCategoryTabsNav();
            syncFilterUIDisplay();
            applyFiltersAndRender();
        });
    }

    const filterTeamSelect = document.getElementById('filter-team');
    if (filterTeamSelect) {
        filterTeamSelect.addEventListener('change', (e) => {
            filterState.team = e.target.value;
            syncFilterUIDisplay();
            applyFiltersAndRender();
        });
    }

    const tabsWrapper = document.getElementById('athletesCategoryTabsWrapper');
    if (tabsWrapper) {
        tabsWrapper.addEventListener('click', (e) => {
            const tabBtn = e.target.closest('.category-tab');
            if (!tabBtn) return;
            e.preventDefault();

            const catId = tabBtn.dataset.categoryId || '';
            filterState.categoryId = catId;
            filterState.subcategoryId = null;
            renderCategoryTabsNav();
            syncFilterUIDisplay();
            applyFiltersAndRender();
        });
    }

    const subtabsWrapper = document.getElementById('athletesSubcategoryTabsWrapper');
    if (subtabsWrapper) {
        subtabsWrapper.addEventListener('click', (e) => {
            const tabBtn = e.target.closest('.category-tab');
            if (!tabBtn) return;
            e.preventDefault();

            const subId = tabBtn.dataset.subcatId;
            filterState.subcategoryId = (subId === '__all__' || !subId) ? null : subId;
            renderCategoryTabsNav();
            syncFilterUIDisplay();
            applyFiltersAndRender();
        });
    }
}

async function deleteAthlete(id) {
    if (!await dialogs.confirm('Sporcuyu silmek istediğinizden emin misiniz?', 'Sporcu Sil', 'Sil', 'İptal', true)) return;
    try {
        await api(`/api/athletes/${id}`, { method: 'DELETE' });
        await fetchAllAthletes();
        if (window.ApplicationState) await window.ApplicationState.refresh();
    } catch (err) {
        if (typeof dialogs !== 'undefined' && dialogs.alert) {
            await dialogs.alert('Sporcu silinirken hata oluştu: ' + err.message, 'Hata');
        }
    }
}

function openAthleteModal(title = 'Yeni Sporcu Ekle') {
    document.getElementById('athleteModalTitle').textContent = title;
    document.getElementById('form-mesaj').textContent = '';
    const ov = document.getElementById('athleteModalOverlay');
    if (ov) {
        ov.classList.add('active');
        ov.style.display = 'flex';
    }
}

function closeAthleteModal() {
    const ov = document.getElementById('athleteModalOverlay');
    if (ov) {
        ov.classList.remove('active');
        ov.style.display = 'none';
    }
    resetForm();
}

function startEdit(athlete) {
    editingId = athlete.id;
    document.getElementById('bib_number').value = formInputValue(athlete.bib_number);
    document.getElementById('first_name').value = formInputValue(athlete.first_name);
    document.getElementById('last_name').value = formInputValue(athlete.last_name);
    document.getElementById('gender').value = formInputValue(athlete.gender);
    document.getElementById('license_number').value = formInputValue(athlete.license_number);
    document.getElementById('team').value = formInputValue(athlete.team);
    document.getElementById('birth_year').value = formInputValue(athlete.birth_year);
    document.getElementById('athlete_start_time').value = formInputValue(athlete.athlete_start_time);
    document.getElementById('print_start_time').value = formInputValue(athlete.print_start_time || athlete.saat);
    document.getElementById('chip_number').value = formInputValue(athlete.chip_number);
    document.getElementById('chip_id').value = formInputValue(athlete.chip_id);
    document.getElementById('category_id').value = athlete.category_id || '';
    updateSubcategoryDropdown(athlete.category_id, athlete.subcategory_id);
    document.getElementById('submit-btn').textContent = 'Değişiklikleri Kaydet';
    openAthleteModal(`Sporcu Düzenle: #${athlete.bib_number}`);
}

function resetForm() {
    editingId = null;
    document.getElementById('kayit-form').reset();
    updateSubcategoryDropdown(document.getElementById('category_id')?.value);
    document.getElementById('submit-btn').textContent = 'Kaydet';
}

document.getElementById('btn-open-add-modal')?.addEventListener('click', () => {
    resetForm();
    openAthleteModal('Yeni Sporcu Ekle');
});

document.getElementById('btnCloseAthleteModal')?.addEventListener('click', closeAthleteModal);
document.getElementById('cancel-edit')?.addEventListener('click', closeAthleteModal);

document.getElementById('kayit-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const messageEl = document.getElementById('form-mesaj');
    if (messageEl) messageEl.textContent = '';

    const payload = {
        bib_number: document.getElementById('bib_number')?.value,
        first_name: cleanPayloadField(document.getElementById('first_name')?.value),
        last_name: cleanPayloadField(document.getElementById('last_name')?.value),
        gender: cleanPayloadField(document.getElementById('gender')?.value),
        license_number: cleanPayloadField(document.getElementById('license_number')?.value),
        team: cleanPayloadField(document.getElementById('team')?.value),
        birth_year: cleanPayloadField(document.getElementById('birth_year')?.value),
        athlete_start_time: cleanPayloadField(document.getElementById('athlete_start_time')?.value),
        print_start_time: cleanPayloadField(document.getElementById('print_start_time')?.value),
        chip_number: cleanPayloadField(document.getElementById('chip_number')?.value),
        chip_id: cleanPayloadField(document.getElementById('chip_id')?.value),
        category_id: document.getElementById('category_id')?.value || null,
        subcategory_id: document.getElementById('subcategory_id')?.value || null,
    };

    try {
        if (editingId) {
            await api(`/api/athletes/${editingId}`, { method: 'PUT', body: JSON.stringify(payload) });
        } else {
            await api('/api/athletes', { method: 'POST', body: JSON.stringify(payload) });
        }
        closeAthleteModal();
        await fetchAllAthletes();
        if (window.ApplicationState) await window.ApplicationState.refresh();
    } catch (err) {
        if (messageEl) {
            messageEl.style.color = '#dc2626';
            messageEl.textContent = err.message;
        }
    }
});

const fileTriggerBtn = document.getElementById('btn-trigger-file');
const fileInput = document.getElementById('xlsx-file');
let pendingImportFile = null;

if (fileTriggerBtn && fileInput) {
    fileTriggerBtn.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', () => {
        if (fileInput.files.length) {
            fileTriggerBtn.textContent = fileInput.files[0].name;
            const messageEl = document.getElementById('import-message');
            if (messageEl) messageEl.style.display = 'none';
        }
    });
}

function openMissingCategoriesModal(missingCategories = [], missingSubcategories = [], file = null) {
    pendingImportFile = file;
    const overlay = document.getElementById('missingCategoriesModalOverlay');
    const listContainer = document.getElementById('missingCategoriesListContainer');
    const createBtn = document.getElementById('btnCreateMissingCategories');

    if (!overlay || !listContainer) return;

    if (createBtn) {
        createBtn.disabled = false;
        createBtn.textContent = 'OLUŞTUR';
    }

    let itemsHtml = '';
    if (Array.isArray(missingCategories) && missingCategories.length > 0) {
        itemsHtml += '<div style="font-weight:600; margin-bottom:6px; color:var(--text);">Yeni Kategoriler:</div>';
        missingCategories.forEach(catName => {
            itemsHtml += `
                <div class="missing-category-item" style="margin-bottom:6px; display:flex; align-items:center; gap:6px;">
                    <span class="missing-cat-bullet" style="width:8px; height:8px; border-radius:50%; background-color:var(--primary, #3b82f6); display:inline-block;"></span>
                    <span class="missing-cat-name" style="font-weight:500;">${escapeHtml(catName)}</span>
                </div>
            `;
        });
    }

    if (Array.isArray(missingSubcategories) && missingSubcategories.length > 0) {
        itemsHtml += '<div style="font-weight:600; margin-top:10px; margin-bottom:6px; color:var(--text);">Yeni Alt Kategoriler:</div>';
        missingSubcategories.forEach(subItem => {
            const subName = typeof subItem === 'string' ? subItem : (subItem.subcategory || subItem.name || '');
            const parentCatName = typeof subItem === 'object' ? (subItem.category || subItem.category_name || '') : '';
            itemsHtml += `
                <div class="missing-category-item" style="margin-bottom:6px; display:flex; align-items:center; gap:6px;">
                    <span class="missing-cat-bullet" style="width:8px; height:8px; border-radius:50%; background-color:#8b5cf6; display:inline-block;"></span>
                    <span class="missing-cat-name" style="font-weight:500;">${escapeHtml(subName)}${parentCatName ? ` <span style="color:var(--text-muted); font-size:0.85em;">(Ana Kategori: ${escapeHtml(parentCatName)})</span>` : ''}</span>
                </div>
            `;
        });
    }

    listContainer.innerHTML = itemsHtml;
    overlay.classList.add('active');
    overlay.style.display = 'flex';
}

function closeMissingCategoriesModal() {
    const overlay = document.getElementById('missingCategoriesModalOverlay');
    if (overlay) {
        overlay.classList.remove('active');
        overlay.style.display = 'none';
    }
}

document.getElementById('btnCloseMissingCategoriesModal')?.addEventListener('click', () => {
    closeMissingCategoriesModal();
    const messageEl = document.getElementById('import-message');
    if (messageEl) {
        messageEl.style.display = 'block';
        messageEl.style.color = '#f59e0b';
        messageEl.textContent = 'İçe aktarma iptal edildi. Bulunamayan kategoriler oluşturulmadı.';
    }
});

document.getElementById('btnCancelMissingCategories')?.addEventListener('click', () => {
    closeMissingCategoriesModal();
    const messageEl = document.getElementById('import-message');
    if (messageEl) {
        messageEl.style.display = 'block';
        messageEl.style.color = '#f59e0b';
        messageEl.textContent = 'İçe aktarma iptal edildi. Bulunamayan kategoriler oluşturulmadı.';
    }
});

document.getElementById('missingCategoriesModalOverlay')?.addEventListener('click', (e) => {
    if (e.target === document.getElementById('missingCategoriesModalOverlay')) {
        closeMissingCategoriesModal();
        const messageEl = document.getElementById('import-message');
        if (messageEl) {
            messageEl.style.display = 'block';
            messageEl.style.color = '#f59e0b';
            messageEl.textContent = 'İçe aktarma iptal edildi. Bulunamayan kategoriler oluşturulmadı.';
        }
    }
});

document.getElementById('btnCreateMissingCategories')?.addEventListener('click', async () => {
    const createBtn = document.getElementById('btnCreateMissingCategories');
    const messageEl = document.getElementById('import-message');
    if (messageEl) messageEl.style.display = 'block';

    const fileToImport = pendingImportFile || (fileInput && fileInput.files ? fileInput.files[0] : null);
    if (!fileToImport) {
        closeMissingCategoriesModal();
        if (messageEl) {
            messageEl.style.color = '#dc2626';
            messageEl.textContent = 'İçe aktarılacak dosya bulunamadı.';
        }
        return;
    }

    if (createBtn) {
        createBtn.disabled = true;
        createBtn.textContent = 'Oluşturuluyor...';
    }

    const formData = new FormData();
    formData.append('file', fileToImport);
    formData.append('create_missing_categories', 'true');

    try {
        const res = await fetch('/api/athletes/import-xlsx', { method: 'POST', body: formData });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'İçe aktarma başarısız oldu');

        closeMissingCategoriesModal();

        if (messageEl) {
            messageEl.style.color = (data.errors && data.errors.length) ? '#ea580c' : '#16a34a';
            let summaryText = 'İçe aktarma tamamlandı.';
            if (data.imported !== undefined && data.imported > 0) {
                summaryText += ` ${data.imported} sporcu eklendi.`;
            }
            if (data.updated !== undefined && data.updated > 0) {
                summaryText += ` ${data.updated} sporcu güncellendi.`;
            }
            if (data.createdCategories && data.createdCategories.length > 0) {
                summaryText += ` ${data.createdCategories.length} yeni kategori oluşturuldu: ${data.createdCategories.map(c => `"${c}"`).join(', ')}.`;
            }
            if (data.createdSubcategories && data.createdSubcategories.length > 0) {
                summaryText += ` ${data.createdSubcategories.length} yeni alt kategori oluşturuldu.`;
            }
            if (data.errors && data.errors.length > 0) {
                summaryText += ` (${data.errors.length} uyarı: ${data.errors.join('; ')})`;
            }
            messageEl.textContent = summaryText;
        }

        await loadCategories();
        await fetchAllAthletes();
        if (window.ApplicationState) await window.ApplicationState.refresh();

        if (fileInput) fileInput.value = '';
        if (fileTriggerBtn) fileTriggerBtn.textContent = 'Gözat';
        pendingImportFile = null;
    } catch (err) {
        if (createBtn) {
            createBtn.disabled = false;
            createBtn.textContent = 'OLUŞTUR';
        }
        if (messageEl) {
            messageEl.style.color = '#dc2626';
            messageEl.textContent = err.message;
        }
    }
});

document.getElementById('btn-import')?.addEventListener('click', async () => {
    const messageEl = document.getElementById('import-message');
    if (messageEl) messageEl.style.display = 'block';

    if (!fileInput || !fileInput.files || !fileInput.files.length) {
        if (messageEl) {
            messageEl.style.color = '#dc2626';
            messageEl.textContent = 'Önce bir .xlsx dosyası seçin.';
        }
        return;
    }

    const file = fileInput.files[0];
    const formData = new FormData();
    formData.append('file', file);

    const importBtn = document.getElementById('btn-import');
    if (importBtn) {
        importBtn.disabled = true;
        importBtn.textContent = 'İşleniyor...';
    }

    try {
        const res = await fetch('/api/athletes/import-xlsx', { method: 'POST', body: formData });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'İçe aktarma başarısız oldu');

        const hasMissingCats = Array.isArray(data.missingCategories) && data.missingCategories.length > 0;
        const hasMissingSubs = Array.isArray(data.missingSubcategories) && data.missingSubcategories.length > 0;

        if (data.requiresCategoryCreation && (hasMissingCats || hasMissingSubs)) {
            if (messageEl) messageEl.style.display = 'none';
            openMissingCategoriesModal(data.missingCategories || [], data.missingSubcategories || [], file);
        } else {
            if (messageEl) {
                messageEl.style.color = (data.errors && data.errors.length) ? '#ea580c' : '#16a34a';
                let summaryText = 'İçe aktarma tamamlandı.';
                if (data.imported !== undefined && data.imported > 0) {
                    summaryText += ` ${data.imported} sporcu eklendi.`;
                }
                if (data.updated !== undefined && data.updated > 0) {
                    summaryText += ` ${data.updated} sporcu güncellendi.`;
                }
                if (data.createdCategories && data.createdCategories.length > 0) {
                    summaryText += ` ${data.createdCategories.length} yeni kategori oluşturuldu: ${data.createdCategories.map(c => `"${c}"`).join(', ')}.`;
                }
                if (data.createdSubcategories && data.createdSubcategories.length > 0) {
                    summaryText += ` ${data.createdSubcategories.length} yeni alt kategori oluşturuldu.`;
                }
                if (data.errors && data.errors.length > 0) {
                    summaryText += ` (${data.errors.length} uyarı: ${data.errors.join('; ')})`;
                }
                messageEl.textContent = summaryText;
            }
            await loadCategories();
            await fetchAllAthletes();
            if (window.ApplicationState) await window.ApplicationState.refresh();

            if (fileInput) fileInput.value = '';
            if (fileTriggerBtn) fileTriggerBtn.textContent = 'Gözat';
        }
    } catch (err) {
        if (messageEl) {
            messageEl.style.color = '#dc2626';
            messageEl.textContent = err.message;
        }
    } finally {
        if (importBtn) {
            importBtn.disabled = false;
            importBtn.textContent = 'İçe Aktar';
        }
    }
});

(async function init() {
    setupFilterEventListeners();
    await loadCategories();
    setupTable();
    await fetchAllAthletes();
})();

