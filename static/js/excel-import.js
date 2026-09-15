// ==========================================================================
// Excel Athlete Import Workflow Module
// Handles file picking, parsing, column mapping, saved profiles,
// preview with validation, and atomic import execution.
// ==========================================================================

(function () {
    'use strict';

    // Application Fields Specification
    const APP_FIELDS = [
        {
            key: 'bib_number',
            label: 'Numara',
            required: true,
            description: 'Sporcu göğüs numarası (Pozitif tam sayı)',
            aliases: ['numara', 'göğüs no', 'gogus no', 'bib', 'no', 'bib number', 'bib_number', 'kapı no', 'kapi no', 'göğüs', 'gogus']
        },
        {
            key: 'first_name',
            label: 'Adı',
            required: true,
            description: 'Sporcunun adı',
            aliases: ['adı', 'adi', 'ad', 'first name', 'first_name', 'firstname', 'isim']
        },
        {
            key: 'last_name',
            label: 'Soyadı',
            required: false,
            description: 'Sporcunun soyadı',
            aliases: ['soyadı', 'soyadi', 'soyad', 'last name', 'last_name', 'lastname', 'soyisim']
        },
        {
            key: 'category',
            label: 'Kategori',
            required: false,
            description: 'Yarış ana kategorisi (Örn: Elit Erkek, Genç Erkek)',
            aliases: ['kategori', 'category', 'kat', 'grup', 'klasman', 'kategorisi', 'yarış kategorisi']
        },
        {
            key: 'subcategory',
            label: 'Alt Kategori',
            required: false,
            description: 'Alt kategori veya yaş grubu (Örn: U19, U23, Master 40)',
            aliases: ['alt kategori', 'alt_kategori', 'altkategori', 'subcategory', 'sub_category', 'sub category', 'yaş grubu', 'yas grubu']
        },
        {
            key: 'gender',
            label: 'Cinsiyet',
            required: false,
            description: 'Erkek (E/M) veya Kadın (K/F)',
            aliases: ['cinsiyet', 'gender', 'sex', 'cins']
        },
        {
            key: 'license_number',
            label: 'Lisans No',
            required: false,
            description: 'UCI kodu veya Federasyon lisans numarası',
            aliases: ['lisans no', 'lisans_no', 'lisans', 'license', 'license_number', 'uci id', 'uci_id', 'federasyon no']
        },
        {
            key: 'team',
            label: 'Takım',
            required: false,
            description: 'Sporcunun takımı veya kulübü',
            aliases: ['takım', 'takim', 'team', 'kulüp', 'kulup', 'club', 'dernek', 'ferdi/takım']
        },
        {
            key: 'birth_year',
            label: 'Doğum Yılı',
            required: false,
            description: 'Doğum yılı (4 basamaklı yıl, örn: 1998)',
            aliases: ['doğum yılı', 'dogum yili', 'dogum_yili', 'birth year', 'birth_year', 'd.yılı', 'd.yili', 'yil', 'yıl', 'd.tarihi']
        },
        {
            key: 'athlete_start_time',
            label: 'Çıkış Saati',
            required: false,
            description: 'Zamana Karşı (Time Trial) bireysel çıkış saati (SS:DD:SS)',
            aliases: ['çıkış saati', 'cikis saati', 'cikis_saati', 'start time', 'start_time', 'çıkış', 'cikis', 'bireysel çıkış']
        },
        {
            key: 'print_start_time',
            label: 'Saat',
            required: false,
            description: 'Start listesi raporlarında gösterilecek saat metni',
            aliases: ['saat', 'start saati', 'print start time', 'print_start_time', 'yaris saati', 'yarış saati', 'program saati']
        },
        {
            key: 'chip_number',
            label: 'Chip No',
            required: false,
            description: 'Elektronik zamanlama çip numarası',
            aliases: ['chip no', 'chip_no', 'çip no', 'cip no', 'chip number', 'chip', 'çip', 'cip']
        },
        {
            key: 'chip_id',
            label: 'Chip Id',
            required: false,
            description: 'Transponder / Çip dahili donanım kodu',
            aliases: ['chip id', 'chip_id', 'çip id', 'cip id', 'transponder', 'tag id', 'tag', 'rfid']
        },
        {
            key: 'order_index',
            label: 'Sıra',
            required: false,
            description: 'Start / Çıkış sıra numarası',
            aliases: ['sıra', 'sira', 'order', 'order_index', 's.no', 'sıra no', 'sira no']
        }
    ];

    // State Variables
    let currentStep = 1;
    let selectedFile = null;
    let parsedExcelData = null; // { fileName, headers, rows, totalRows }
    let savedProfiles = [];
    let activeProfileName = '';
    let currentMapping = {}; // { appFieldKey: excelHeaderName }
    let existingRaceCategories = [];

    // DOM References
    const modalOverlay = document.getElementById('excelImportModalOverlay');
    const btnCloseModal = document.getElementById('btnCloseExcelImportModal');
    const btnCancelModal = document.getElementById('btnCancelImportDialog');
    const btnWizardBack = document.getElementById('btnWizardBack');
    const btnWizardNext = document.getElementById('btnWizardNext');
    const btnWizardFinalImport = document.getElementById('btnWizardFinalImport');
    const wizardStatusText = document.getElementById('wizardStatusText');

    // Step 1 Elements
    const selectSavedProfile = document.getElementById('selectSavedProfile');
    const btnDeleteSelectedProfile = document.getElementById('btnDeleteSelectedProfile');
    const excelDropZone = document.getElementById('excelDropZone');
    const excelFileInput = document.getElementById('excelFileInput');
    const btnBrowseExcel = document.getElementById('btnBrowseExcel');
    const selectedFileCard = document.getElementById('selectedFileCard');
    const selectedFileName = document.getElementById('selectedFileName');
    const selectedFileInfo = document.getElementById('selectedFileInfo');
    const btnChangeExcelFile = document.getElementById('btnChangeExcelFile');
    const step1ErrorAlert = document.getElementById('step1ErrorAlert');
    const step1LoadingIndicator = document.getElementById('step1LoadingIndicator');

    // Step 2 Elements
    const step2FileSummary = document.getElementById('step2FileSummary');
    const btnToggleSampleRows = document.getElementById('btnToggleSampleRows');
    const excelSampleContainer = document.getElementById('excelSampleContainer');
    const excelSampleTable = document.getElementById('excelSampleTable');
    const profileWarningBanner = document.getElementById('profileWarningBanner');
    const duplicateMappingBanner = document.getElementById('duplicateMappingBanner');
    const mappingTableBody = document.getElementById('mappingTableBody');
    const inputProfileName = document.getElementById('inputProfileName');
    const btnSaveProfile = document.getElementById('btnSaveProfile');
    const saveProfileFeedback = document.getElementById('saveProfileFeedback');

    // Step 3 Elements
    const step3MissingCategoriesBanner = document.getElementById('step3MissingCategoriesBanner');
    const step3MissingCategoriesList = document.getElementById('step3MissingCategoriesList');
    const chkCreateMissingCategories = document.getElementById('chkCreateMissingCategories');
    const step3ValidationBox = document.getElementById('step3ValidationBox');
    const step3ValidationList = document.getElementById('step3ValidationList');
    const previewRowCount = document.getElementById('previewRowCount');
    const previewTableHead = document.getElementById('previewTableHead');
    const previewTableBody = document.getElementById('previewTableBody');

    // Step indicators
    const stepIndicators = [
        document.getElementById('wizardStepIndicator1'),
        document.getElementById('wizardStepIndicator2'),
        document.getElementById('wizardStepIndicator3')
    ];

    const stepPanes = [
        document.getElementById('stepPane1'),
        document.getElementById('stepPane2'),
        document.getElementById('stepPane3')
    ];

    // Helper: Escape HTML
    function escapeHtml(str) {
        if (str === null || str === undefined) return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    // Helper: Normalize string for comparison
    function normalizeStr(s) {
        return String(s || '').trim().toLowerCase().replace(/[\s\-_.:/()]/g, '');
    }

    // Helper: Clean cell value, display empty as "-"
    function formatCell(val) {
        if (val === null || val === undefined) return '-';
        const s = String(val).trim();
        if (s === '' || s.toLowerCase() === 'null' || s.toLowerCase() === 'undefined') return '-';
        return s;
    }

    // Load saved mapping profiles from database
    async function loadMappingProfiles() {
        try {
            const res = await fetch('/api/excel-mappings');
            if (!res.ok) throw new Error('Profiller alınamadı');
            savedProfiles = await res.json();
            renderProfileDropdown();
        } catch (e) {
            console.warn('[ExcelImport] Failed to fetch profiles:', e);
            savedProfiles = [];
            renderProfileDropdown();
        }
    }

    // Render saved profiles into select dropdown
    function renderProfileDropdown() {
        if (!selectSavedProfile) return;
        const currentVal = selectSavedProfile.value;
        selectSavedProfile.innerHTML = '<option value="">-- Yeni Eşleştirme / Otomatik Algıla --</option>';

        savedProfiles.forEach(p => {
            const opt = document.createElement('option');
            opt.value = p.profile_name;
            opt.textContent = p.profile_name;
            selectSavedProfile.appendChild(opt);
        });

        if (currentVal && savedProfiles.some(p => p.profile_name === currentVal)) {
            selectSavedProfile.value = currentVal;
            if (btnDeleteSelectedProfile) btnDeleteSelectedProfile.style.display = 'inline-block';
        } else {
            if (btnDeleteSelectedProfile) btnDeleteSelectedProfile.style.display = 'none';
        }
    }

    // Fetch active race categories to detect missing categories in preview
    async function fetchRaceCategories() {
        try {
            const res = await fetch('/api/categories');
            if (res.ok) {
                const data = await res.json();
                existingRaceCategories = Array.isArray(data) ? data : (data.categories || []);
            }
        } catch (e) {
            console.warn('[ExcelImport] Failed to fetch race categories:', e);
            existingRaceCategories = [];
        }
    }

    // Open Modal
    window.openExcelImportModal = async function () {
        resetImportWorkflow();
        if (modalOverlay) {
            modalOverlay.style.display = 'flex';
            modalOverlay.classList.add('active');
        }
        await Promise.all([loadMappingProfiles(), fetchRaceCategories()]);
    };

    // Close Modal
    function closeExcelImportModal() {
        if (modalOverlay) {
            modalOverlay.style.display = 'none';
            modalOverlay.classList.remove('active');
        }
        resetImportWorkflow();
    }

    // Reset Workflow State
    function resetImportWorkflow() {
        currentStep = 1;
        selectedFile = null;
        parsedExcelData = null;
        activeProfileName = '';
        currentMapping = {};

        if (excelFileInput) excelFileInput.value = '';
        if (selectedFileCard) selectedFileCard.style.display = 'none';
        if (excelDropZone) excelDropZone.style.display = 'block';
        if (step1ErrorAlert) step1ErrorAlert.style.display = 'none';
        if (step1LoadingIndicator) step1LoadingIndicator.style.display = 'none';
        if (btnWizardNext) {
            btnWizardNext.disabled = true;
            btnWizardNext.textContent = 'Kolon Eşleştirme →';
        }
        if (btnWizardBack) btnWizardBack.style.display = 'none';
        if (btnWizardFinalImport) btnWizardFinalImport.style.display = 'none';
        if (wizardStatusText) wizardStatusText.textContent = '';
        if (inputProfileName) inputProfileName.value = '';
        if (saveProfileFeedback) saveProfileFeedback.style.display = 'none';

        goToStep(1);
    }

    // Step Navigation
    function goToStep(stepNumber) {
        currentStep = stepNumber;

        stepPanes.forEach((pane, idx) => {
            if (pane) pane.style.display = (idx + 1 === stepNumber) ? 'block' : 'none';
        });

        stepIndicators.forEach((ind, idx) => {
            if (!ind) return;
            ind.classList.remove('active', 'completed');
            if (idx + 1 < stepNumber) {
                ind.classList.add('completed');
            } else if (idx + 1 === stepNumber) {
                ind.classList.add('active');
            }
        });

        if (stepNumber === 1) {
            if (btnWizardBack) btnWizardBack.style.display = 'none';
            if (btnWizardNext) {
                btnWizardNext.style.display = 'inline-block';
                btnWizardNext.disabled = !parsedExcelData;
                btnWizardNext.textContent = 'Kolon Eşleştirme →';
            }
            if (btnWizardFinalImport) btnWizardFinalImport.style.display = 'none';
        } else if (stepNumber === 2) {
            if (btnWizardBack) btnWizardBack.style.display = 'inline-block';
            if (btnWizardNext) {
                btnWizardNext.style.display = 'inline-block';
                btnWizardNext.textContent = 'Önizleme ve Doğrulama →';
            }
            if (btnWizardFinalImport) btnWizardFinalImport.style.display = 'none';
            renderMappingInterface();
            checkDuplicateMappings();
        } else if (stepNumber === 3) {
            if (btnWizardBack) btnWizardBack.style.display = 'inline-block';
            if (btnWizardNext) btnWizardNext.style.display = 'none';
            if (btnWizardFinalImport) {
                btnWizardFinalImport.style.display = 'inline-block';
                btnWizardFinalImport.disabled = false;
                btnWizardFinalImport.textContent = 'İçe Aktar';
            }
            renderPreviewAndValidation();
        }
    }

    // File Selection & Parsing Handler
    async function handleFileSelected(file) {
        if (!file) return;

        const name = file.name.toLowerCase();
        if (!name.endsWith('.xlsx') && !name.endsWith('.xls')) {
            showStep1Error('Yalnızca Excel (.xlsx veya .xls) dosyaları desteklenir.');
            return;
        }

        selectedFile = file;
        if (selectedFileName) selectedFileName.textContent = file.name;
        if (selectedFileInfo) selectedFileInfo.textContent = `${(file.size / 1024).toFixed(1)} KB`;
        if (selectedFileCard) selectedFileCard.style.display = 'flex';
        if (excelDropZone) excelDropZone.style.display = 'none';
        if (step1ErrorAlert) step1ErrorAlert.style.display = 'none';
        if (step1LoadingIndicator) step1LoadingIndicator.style.display = 'block';
        if (btnWizardNext) btnWizardNext.disabled = true;

        // Send to backend parse endpoint
        const formData = new FormData();
        formData.append('file', file);

        try {
            const res = await fetch('/api/athletes/parse-excel', {
                method: 'POST',
                body: formData
            });

            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Excel okunamadı');

            parsedExcelData = data;
            if (step1LoadingIndicator) step1LoadingIndicator.style.display = 'none';
            if (selectedFileInfo) {
                selectedFileInfo.textContent = `${(file.size / 1024).toFixed(1)} KB • Sayfa: ${data.activeSheet} • ${data.totalRows} satır • ${data.headers.length} sütun`;
            }
            if (btnWizardNext) btnWizardNext.disabled = false;

            // Auto suggest mapping based on headers and profile
            buildInitialMapping();
        } catch (err) {
            console.error('[ExcelImport] Parse error:', err);
            if (step1LoadingIndicator) step1LoadingIndicator.style.display = 'none';
            showStep1Error(err.message || 'Dosya okunamadı. Geçerli bir Excel dosyası olduğundan emin olun.');
            parsedExcelData = null;
            if (btnWizardNext) btnWizardNext.disabled = true;
        }
    }

    function showStep1Error(msg) {
        if (step1ErrorAlert) {
            step1ErrorAlert.textContent = msg;
            step1ErrorAlert.style.display = 'block';
        }
    }

    // Build initial mapping using selected profile or smart auto-detection
    function buildInitialMapping() {
        if (!parsedExcelData || !parsedExcelData.headers) return;

        currentMapping = {};
        const excelHeaders = parsedExcelData.headers;
        const missingProfileCols = [];

        // 1. Check if a profile is selected
        let profileMapping = null;
        if (activeProfileName) {
            const prof = savedProfiles.find(p => p.profile_name === activeProfileName);
            if (prof && prof.mapping) {
                profileMapping = prof.mapping;
            }
        }

        if (profileMapping) {
            // Apply profile mapping
            APP_FIELDS.forEach(field => {
                const targetHeader = profileMapping[field.key] || profileMapping[field.label];
                if (targetHeader) {
                    const match = excelHeaders.find(h => h.toLowerCase() === targetHeader.toLowerCase());
                    if (match) {
                        currentMapping[field.key] = match;
                    } else {
                        missingProfileCols.push(`"${targetHeader}" (${field.label})`);
                        currentMapping[field.key] = '';
                    }
                } else {
                    currentMapping[field.key] = '';
                }
            });

            if (profileWarningBanner) {
                if (missingProfileCols.length > 0) {
                    profileWarningBanner.innerHTML = `⚠️ <strong>Profil Uyarısı:</strong> Seçilen "${escapeHtml(activeProfileName)}" profilindeki bazı sütunlar bu Excel dosyasında bulunamadı: ${escapeHtml(missingProfileCols.join(', '))}. Eksik alanları aşağıdan manuel olarak eşleştirebilirsiniz.`;
                    profileWarningBanner.style.display = 'block';
                } else {
                    profileWarningBanner.style.display = 'none';
                }
            }
        } else {
            // 2. Smart auto-detect based on aliases
            if (profileWarningBanner) profileWarningBanner.style.display = 'none';

            const usedHeaders = new Set();

            APP_FIELDS.forEach(field => {
                let bestMatch = '';

                // Try exact match with field label or key
                const exactMatch = excelHeaders.find(h => {
                    const n = normalizeStr(h);
                    return n === normalizeStr(field.label) || n === normalizeStr(field.key);
                });

                if (exactMatch && !usedHeaders.has(exactMatch)) {
                    bestMatch = exactMatch;
                } else {
                    // Try aliases
                    for (const alias of field.aliases) {
                        const aliasMatch = excelHeaders.find(h => normalizeStr(h) === normalizeStr(alias));
                        if (aliasMatch && !usedHeaders.has(aliasMatch)) {
                            bestMatch = aliasMatch;
                            break;
                        }
                    }
                }

                if (bestMatch) {
                    currentMapping[field.key] = bestMatch;
                    usedHeaders.add(bestMatch);
                } else {
                    currentMapping[field.key] = '';
                }
            });
        }
    }

    // Render Mapping Interface (Step 2)
    function renderMappingInterface() {
        if (!parsedExcelData || !mappingTableBody) return;

        if (step2FileSummary) {
            step2FileSummary.innerHTML = `<strong>Dosya:</strong> ${escapeHtml(parsedExcelData.fileName)} (${parsedExcelData.totalRows} sporcu satırı, ${parsedExcelData.headers.length} sütun)`;
        }

        // Render Raw Excel Sample Table
        renderExcelSampleTable();

        // Render Mapping Rows
        let html = '';
        const excelHeaders = parsedExcelData.headers;

        APP_FIELDS.forEach(field => {
            const selectedHeader = currentMapping[field.key] || '';

            let selectOptions = '<option value="">-- Eşleştirilmedi --</option>';
            excelHeaders.forEach(h => {
                const isSelected = (h.toLowerCase() === selectedHeader.toLowerCase());
                selectOptions += `<option value="${escapeHtml(h)}" ${isSelected ? 'selected' : ''}>${escapeHtml(h)}</option>`;
            });

            const reqBadge = field.required ? '<span class="badge-required">* Zorunlu</span>' : '';

            html += `
                <tr data-field-key="${escapeHtml(field.key)}">
                    <td>
                        <strong style="color:var(--text);">${escapeHtml(field.label)}</strong>
                        ${reqBadge}
                    </td>
                    <td style="color:var(--text-muted); font-size:0.83rem;">
                        ${escapeHtml(field.description)}
                    </td>
                    <td>
                        <select class="mapping-select" data-app-field="${escapeHtml(field.key)}">
                            ${selectOptions}
                        </select>
                    </td>
                </tr>
            `;
        });

        mappingTableBody.innerHTML = html;

        // Attach change listeners to each select
        mappingTableBody.querySelectorAll('.mapping-select').forEach(sel => {
            sel.addEventListener('change', (e) => {
                const fieldKey = e.target.getAttribute('data-app-field');
                currentMapping[fieldKey] = e.target.value;
                checkDuplicateMappings();
            });
        });
    }

    // Render Excel Sample Rows
    function renderExcelSampleTable() {
        if (!excelSampleTable || !parsedExcelData) return;
        const headers = parsedExcelData.headers;
        const sampleRows = parsedExcelData.rows.slice(0, 5);

        let headHtml = '<tr>' + headers.map(h => `<th>${escapeHtml(h)}</th>`).join('') + '</tr>';
        let bodyHtml = '';

        sampleRows.forEach(r => {
            bodyHtml += '<tr>' + headers.map((_, i) => `<td>${escapeHtml(formatCell(r[i]))}</td>`).join('') + '</tr>';
        });

        excelSampleTable.innerHTML = `<thead>${headHtml}</thead><tbody>${bodyHtml}</tbody>`;
    }

    // Check for duplicate mappings and validate step 2
    function checkDuplicateMappings() {
        const counts = {};
        const selects = mappingTableBody ? mappingTableBody.querySelectorAll('.mapping-select') : [];

        // Reset highlight states
        selects.forEach(s => s.classList.remove('is-duplicate'));

        Object.entries(currentMapping).forEach(([_, val]) => {
            if (val && val.trim() !== '') {
                counts[val] = (counts[val] || 0) + 1;
            }
        });

        const duplicates = Object.keys(counts).filter(k => counts[k] > 1);

        if (duplicates.length > 0) {
            selects.forEach(s => {
                if (duplicates.includes(s.value)) {
                    s.classList.add('is-duplicate');
                }
            });

            if (duplicateMappingBanner) {
                duplicateMappingBanner.innerHTML = `⚠️ <strong>Hatalı Eşleştirme:</strong> Şu sütun(lar) birden fazla alana atanmış: <strong>${escapeHtml(duplicates.join(', '))}</strong>. Her Excel sütunu yalnızca bir uygulama alanına eşleştirilmelidir.`;
                duplicateMappingBanner.style.display = 'block';
            }
            if (btnWizardNext) btnWizardNext.disabled = true;
            return false;
        } else {
            if (duplicateMappingBanner) duplicateMappingBanner.style.display = 'none';

            // Check if required fields are mapped
            const bibMapped = !!currentMapping['bib_number'];
            const nameMapped = !!currentMapping['first_name'];

            if (!bibMapped || !nameMapped) {
                if (duplicateMappingBanner) {
                    duplicateMappingBanner.innerHTML = '⚠️ <strong>Eksik Zorunlu Alan:</strong> Lütfen en az <strong>Numara</strong> ve <strong>Adı</strong> alanlarını bir Excel sütunu ile eşleştirin.';
                    duplicateMappingBanner.style.display = 'block';
                }
                if (btnWizardNext) btnWizardNext.disabled = true;
                return false;
            }

            if (btnWizardNext) btnWizardNext.disabled = false;
            return true;
        }
    }

    // Save current mapping profile to database
    async function handleSaveProfile() {
        const name = (inputProfileName ? inputProfileName.value : '').trim();
        if (!name) {
            showProfileFeedback('Lütfen profil için bir isim girin.', false);
            return;
        }

        if (!btnSaveProfile) return;
        btnSaveProfile.disabled = true;
        btnSaveProfile.textContent = 'Kaydediliyor...';

        try {
            const res = await fetch('/api/excel-mappings', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    name: name,
                    mapping: currentMapping
                })
            });

            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Kaydedilemedi');

            showProfileFeedback(`"${name}" profili başarıyla kaydedildi!`, true);
            activeProfileName = name;
            await loadMappingProfiles();
            if (selectSavedProfile) selectSavedProfile.value = name;
            if (btnDeleteSelectedProfile) btnDeleteSelectedProfile.style.display = 'inline-block';
        } catch (e) {
            showProfileFeedback(e.message || 'Profil kaydedilirken hata oluştu.', false);
        } finally {
            btnSaveProfile.disabled = false;
            btnSaveProfile.textContent = 'Şablon Eşleştirmesini Kaydet';
        }
    }

    function showProfileFeedback(msg, isSuccess) {
        if (!saveProfileFeedback) return;
        saveProfileFeedback.textContent = msg;
        saveProfileFeedback.style.display = 'block';
        saveProfileFeedback.style.color = isSuccess ? '#10b981' : '#ef4444';
    }

    // Delete selected profile
    async function handleDeleteSelectedProfile() {
        const name = selectSavedProfile ? selectSavedProfile.value : '';
        if (!name) return;

        if (!confirm(`"${name}" profilini silmek istediğinizden emin misiniz?`)) return;

        try {
            const res = await fetch(`/api/excel-mappings/${encodeURIComponent(name)}`, {
                method: 'DELETE'
            });
            if (!res.ok) throw new Error('Silinemedi');

            activeProfileName = '';
            await loadMappingProfiles();
            if (selectSavedProfile) selectSavedProfile.value = '';
            if (btnDeleteSelectedProfile) btnDeleteSelectedProfile.style.display = 'none';
        } catch (e) {
            alert('Profil silinirken hata: ' + e.message);
        }
    }

    // Step 3: Render Preview & Validation
    function renderPreviewAndValidation() {
        if (!parsedExcelData || !previewTableHead || !previewTableBody) return;

        const excelHeaders = parsedExcelData.headers;
        const rows = parsedExcelData.rows;

        // Map column indices
        const colIndices = {};
        APP_FIELDS.forEach(field => {
            const excelCol = currentMapping[field.key];
            if (excelCol) {
                const idx = excelHeaders.findIndex(h => h.toLowerCase() === excelCol.toLowerCase());
                if (idx !== -1) colIndices[field.key] = idx;
            }
        });

        // Determine active columns to show in preview (all mapped fields)
        const activeFields = APP_FIELDS.filter(f => colIndices[f.key] !== undefined);

        // Render Preview Table Header
        let theadHtml = '<tr>';
        activeFields.forEach(f => {
            theadHtml += `<th>${escapeHtml(f.label)}</th>`;
        });
        theadHtml += '</tr>';
        previewTableHead.innerHTML = theadHtml;

        // Collect preview data & perform validation checks
        const validationErrors = [];
        const seenBibs = new Map();
        const detectedMissingCats = new Set();
        const detectedMissingSubs = new Set();

        const previewRowsLimit = Math.min(rows.length, 25);
        let tbodyHtml = '';

        for (let i = 0; i < rows.length; i++) {
            const row = rows[i];
            const rowNumber = i + 1;

            // Extract mapped values
            const getVal = (fieldKey) => {
                const idx = colIndices[fieldKey];
                return (idx !== undefined) ? (row[idx] || '') : '';
            };

            const bibVal = getVal('bib_number');
            const firstNameVal = getVal('first_name');
            const birthYearVal = getVal('birth_year');
            const startTimeVal = getVal('athlete_start_time');
            const categoryVal = getVal('category');
            const subcategoryVal = getVal('subcategory');

            // 1. Required Bib Check
            if (!bibVal || isNaN(Number(bibVal)) || Number(bibVal) <= 0 || !Number.isInteger(Number(bibVal))) {
                if (i < 50) {
                    validationErrors.push(`Satır ${rowNumber}: Geçersiz göğüs numarası ('${escapeHtml(bibVal || 'boş')}'). Pozitif tam sayı olmalıdır.`);
                }
            } else {
                const bibNum = Number(bibVal);
                if (seenBibs.has(bibNum)) {
                    validationErrors.push(`Satır ${rowNumber}: Numara #${bibNum} Excel içinde birden fazla satırda (${seenBibs.get(bibNum)}. satır ve ${rowNumber}. satır) tekrarlanıyor.`);
                } else {
                    seenBibs.set(bibNum, rowNumber);
                }
            }

            // 2. Required Name Check
            if (!firstNameVal || firstNameVal.trim() === '') {
                if (i < 50) {
                    validationErrors.push(`Satır ${rowNumber}: Ad alanı boş.`);
                }
            }

            // 3. Birth Year Check
            if (birthYearVal && birthYearVal.trim() !== '') {
                const y = Number(birthYearVal);
                if (isNaN(y) || y < 1900 || y > 2100) {
                    if (i < 50) {
                        validationErrors.push(`Satır ${rowNumber} (#${bibVal || '?'}): Doğum yılı geçerli değil ('${escapeHtml(birthYearVal)}').`);
                    }
                }
            }

            // 4. Time Trial Start Time Check
            if (startTimeVal && startTimeVal.trim() !== '') {
                const s = startTimeVal.trim();
                const parts = s.split(':');
                if (parts.length < 2 || parts.length > 3) {
                    if (i < 50) {
                        validationErrors.push(`Satır ${rowNumber} (#${bibVal || '?'}): Çıkış saati formatı geçersiz ('${escapeHtml(s)}'). Örn: 10:05:00`);
                    }
                }
            }

            // 5. Category existence check
            if (categoryVal && categoryVal.trim() !== '') {
                const catName = categoryVal.trim();
                const exists = existingRaceCategories.some(c => (c.name || '').toLowerCase() === catName.toLowerCase());
                if (!exists) {
                    detectedMissingCats.add(catName);
                }

                if (subcategoryVal && subcategoryVal.trim() !== '') {
                    const subName = subcategoryVal.trim();
                    const existingCat = existingRaceCategories.find(c => (c.name || '').toLowerCase() === catName.toLowerCase());
                    const subExists = existingCat && Array.isArray(existingCat.subcategories) &&
                        existingCat.subcategories.some(sub => (sub.name || '').toLowerCase() === subName.toLowerCase());
                    if (!subExists) {
                        detectedMissingSubs.add(`${catName} → ${subName}`);
                    }
                }
            }

            // Render row in preview table if within limit
            if (i < previewRowsLimit) {
                tbodyHtml += '<tr>';
                activeFields.forEach(f => {
                    const rawVal = getVal(f.key);
                    tbodyHtml += `<td>${escapeHtml(formatCell(rawVal))}</td>`;
                });
                tbodyHtml += '</tr>';
            }
        }

        previewTableBody.innerHTML = tbodyHtml;
        if (previewRowCount) previewRowCount.textContent = rows.length;

        // Render Missing Categories Prompt (Requirement 7)
        const missingCatsList = Array.from(detectedMissingCats);
        const missingSubsList = Array.from(detectedMissingSubs);

        if (missingCatsList.length > 0 || missingSubsList.length > 0) {
            let catHtml = '';
            if (missingCatsList.length > 0) {
                catHtml += '<div><strong>Yeni Kategoriler:</strong> ' + missingCatsList.map(c => `<span style="display:inline-block; background:rgba(59,130,246,0.15); padding:1px 6px; border-radius:4px; margin:2px;">${escapeHtml(c)}</span>`).join(' ') + '</div>';
            }
            if (missingSubsList.length > 0) {
                catHtml += '<div style="margin-top:4px;"><strong>Yeni Alt Kategoriler:</strong> ' + missingSubsList.map(s => `<span style="display:inline-block; background:rgba(139,92,246,0.15); padding:1px 6px; border-radius:4px; margin:2px;">${escapeHtml(s)}</span>`).join(' ') + '</div>';
            }
            if (step3MissingCategoriesList) step3MissingCategoriesList.innerHTML = catHtml;
            if (step3MissingCategoriesBanner) step3MissingCategoriesBanner.style.display = 'flex';
        } else {
            if (step3MissingCategoriesBanner) step3MissingCategoriesBanner.style.display = 'none';
        }

        // Render Validation Errors
        if (validationErrors.length > 0) {
            let errHtml = '';
            validationErrors.forEach(err => {
                errHtml += `<li>${err}</li>`;
            });
            if (step3ValidationList) step3ValidationList.innerHTML = errHtml;
            if (step3ValidationBox) step3ValidationBox.style.display = 'flex';
        } else {
            if (step3ValidationBox) step3ValidationBox.style.display = 'none';
        }
    }

    // Step 3: Final Import Execution (Atomic Database Transaction)
    async function handleFinalImport() {
        if (!selectedFile) {
            alert('İçe aktarılacak dosya bulunamadı.');
            return;
        }

        if (!btnWizardFinalImport) return;
        btnWizardFinalImport.disabled = true;
        btnWizardFinalImport.textContent = 'İçe Aktarılıyor...';
        if (btnWizardBack) btnWizardBack.disabled = true;

        const shouldCreateMissing = chkCreateMissingCategories ? chkCreateMissingCategories.checked : true;

        const formData = new FormData();
        formData.append('file', selectedFile);
        formData.append('mapping', JSON.stringify(currentMapping));
        formData.append('create_missing_categories', shouldCreateMissing ? 'true' : 'false');

        try {
            const res = await fetch('/api/athletes/import-xlsx', {
                method: 'POST',
                body: formData
            });

            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'İçe aktarma işlemi başarısız oldu');

            // Close dialog
            closeExcelImportModal();

            // Notify Sporcular page
            const messageEl = document.getElementById('import-message');
            if (messageEl) {
                messageEl.style.display = 'block';
                messageEl.style.color = (data.errors && data.errors.length) ? '#ea580c' : '#16a34a';

                let summaryText = 'İçe aktarma tamamlandı.';
                if (data.imported !== undefined && data.imported > 0) {
                    summaryText += ` ${data.imported} sporcu eklendi.`;
                }
                if (data.updated !== undefined && data.updated > 0) {
                    summaryText += ` ${data.updated} sporcu güncellendi.`;
                }
                if (data.createdCategories && data.createdCategories.length > 0) {
                    summaryText += ` ${data.createdCategories.length} yeni kategori oluşturuldu.`;
                }
                if (data.createdSubcategories && data.createdSubcategories.length > 0) {
                    summaryText += ` ${data.createdSubcategories.length} yeni alt kategori oluşturuldu.`;
                }
                if (data.errors && data.errors.length > 0) {
                    summaryText += ` (${data.errors.length} satır atlandı/uyarı: ${data.errors.slice(0, 3).join('; ')})`;
                }
                messageEl.textContent = summaryText;
            }

            // Refresh Athletes page table and categories
            if (window.KayitModule) {
                if (typeof window.KayitModule.loadCategories === 'function') await window.KayitModule.loadCategories();
                if (typeof window.KayitModule.fetchAllAthletes === 'function') await window.KayitModule.fetchAllAthletes();
            }
            if (window.ApplicationState && typeof window.ApplicationState.refresh === 'function') {
                await window.ApplicationState.refresh();
            }
        } catch (err) {
            console.error('[ExcelImport] Execution failed:', err);
            alert('İçe aktarma hatası: ' + (err.message || 'Bilinmeyen hata'));
            if (btnWizardFinalImport) {
                btnWizardFinalImport.disabled = false;
                btnWizardFinalImport.textContent = 'İçe Aktar';
            }
            if (btnWizardBack) btnWizardBack.disabled = false;
        }
    }

    // Bind Event Listeners
    function initEvents() {
        // Modal close / cancel
        btnCloseModal?.addEventListener('click', closeExcelImportModal);
        btnCancelModal?.addEventListener('click', closeExcelImportModal);

        // Step navigation
        btnWizardNext?.addEventListener('click', () => {
            if (currentStep === 1) {
                if (parsedExcelData) goToStep(2);
            } else if (currentStep === 2) {
                if (checkDuplicateMappings()) goToStep(3);
            }
        });

        btnWizardBack?.addEventListener('click', () => {
            if (currentStep === 3) goToStep(2);
            else if (currentStep === 2) goToStep(1);
        });

        btnWizardFinalImport?.addEventListener('click', handleFinalImport);

        // File pickers
        btnBrowseExcel?.addEventListener('click', () => excelFileInput?.click());
        btnChangeExcelFile?.addEventListener('click', () => excelFileInput?.click());

        excelFileInput?.addEventListener('change', (e) => {
            if (e.target.files && e.target.files.length > 0) {
                handleFileSelected(e.target.files[0]);
            }
        });

        // Drag and Drop
        if (excelDropZone) {
            ['dragenter', 'dragover'].forEach(eventName => {
                excelDropZone.addEventListener(eventName, (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    excelDropZone.classList.add('dragover');
                });
            });

            ['dragleave', 'drop'].forEach(eventName => {
                excelDropZone.addEventListener(eventName, (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    excelDropZone.classList.remove('dragover');
                });
            });

            excelDropZone.addEventListener('drop', (e) => {
                const dt = e.dataTransfer;
                const files = dt ? dt.files : null;
                if (files && files.length > 0) {
                    handleFileSelected(files[0]);
                }
            });
        }

        // Profile Selection
        selectSavedProfile?.addEventListener('change', (e) => {
            activeProfileName = e.target.value;
            if (btnDeleteSelectedProfile) {
                btnDeleteSelectedProfile.style.display = activeProfileName ? 'inline-block' : 'none';
            }
            if (parsedExcelData) {
                buildInitialMapping();
                if (currentStep === 2) renderMappingInterface();
            }
        });

        btnDeleteSelectedProfile?.addEventListener('click', handleDeleteSelectedProfile);
        btnSaveProfile?.addEventListener('click', handleSaveProfile);

        // Toggle sample raw rows in Step 2
        btnToggleSampleRows?.addEventListener('click', () => {
            if (!excelSampleContainer) return;
            const isHidden = excelSampleContainer.style.display === 'none';
            excelSampleContainer.style.display = isHidden ? 'block' : 'none';
        });
    }

    // Initialize on DOM ready
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initEvents);
    } else {
        initEvents();
    }
})();
