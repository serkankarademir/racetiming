// data-table.js - Minimal, dependency-free data table with sticky header,
// alternating rows, click-to-sort columns, and drag-to-resize columns.
// Search/filter stay the caller's responsibility (usually a server query);
// this component only renders whatever row array it's given.

function escapeHtml(str) {
    if (str == null) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function displayValue(value) {
    if (value === null || value === undefined) return '-';
    const s = String(value).trim();
    if (s === '' || s.toLowerCase() === 'null' || s.toLowerCase() === 'undefined') {
        return '-';
    }
    return String(value);
}

if (typeof window !== 'undefined') {
    window.escapeHtml = escapeHtml;
    window.displayValue = displayValue;
}

const slidersSvg = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/></svg>`;

function createDataTable(container, { pageKey, columns: baseColumns, getRows, rowActions, rowClass }) {
    // columns: [{ key, label, width (px, optional), render(row, index) -> string (optional) }]
    // getRows(): () => array of row objects currently loaded
    // rowActions(row): () => html string for an actions cell (optional)
    // rowClass(row): () => CSS class name to apply to the <tr> (optional)

    let sortKey = null;
    let sortDir = 1; // 1 = asc, -1 = desc

    function getEffectiveColumns() {
        if (!pageKey || typeof window.ColumnManager === 'undefined') {
            return baseColumns;
        }

        const layout = window.ColumnManager.getLayout(pageKey);
        const baseMap = new Map(baseColumns.map(c => [c.key, c]));
        const effective = [];

        layout.forEach(colConfig => {
            if (colConfig.visible === false) return;
            const baseCol = baseMap.get(colConfig.key);
            if (baseCol) {
                effective.push({
                    ...baseCol,
                    width: colConfig.width || baseCol.width
                });
            }
        });

        return effective;
    }

    function sortedRows() {
        const rows = [...getRows()];
        if (!sortKey) return rows;
        return rows.sort((a, b) => {
            const va = a[sortKey];
            const vb = b[sortKey];
            if (va == null && vb == null) return 0;
            if (va == null) return 1;
            if (vb == null) return -1;
            if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * sortDir;
            return String(va).localeCompare(String(vb)) * sortDir;
        });
    }

    function render() {
        const columns = getEffectiveColumns();
        const rows = sortedRows();

        let html = '<div class="data-table-wrap"><table class="data-table"><colgroup>';
        columns.forEach(col => {
            html += `<col data-key="${col.key}" style="width:${col.width ? col.width + 'px' : 'auto'};">`;
        });
        if (rowActions) {
            html += `<col class="col-actions" style="width:110px;">`;
        } else {
            html += `<col class="col-settings" style="width:40px;">`;
        }
        html += '</colgroup><thead><tr>';

        columns.forEach(col => {
            const arrow = sortKey === col.key ? (sortDir === 1 ? '\u25B2' : '\u25BC') : '';
            const alignClass = window.ColumnManager ? window.ColumnManager.getColAlignClass(col.key) : 'col-left';
            html += `<th data-key="${col.key}" class="${alignClass}" style="${col.width ? `width:${col.width}px;` : ''}" draggable="true">
                <span class="th-label">${col.label}</span><span class="sort-arrow">${arrow}</span>
                <span class="col-resizer" data-key="${col.key}"></span>
            </th>`;
        });

        if (rowActions) {
            html += `<th class="th-actions col-center" style="width:110px;">
                <span>İşlemler</span>
                <button type="button" class="btn-col-settings" title="Sütunları Düzenle" aria-label="Sütunları Düzenle" style="margin-left:4px;">${slidersSvg}</button>
            </th>`;
        } else {
            html += `<th class="th-col-settings col-center" style="width:40px;">
                <button type="button" class="btn-col-settings" title="Sütunları Düzenle" aria-label="Sütunları Düzenle">${slidersSvg}</button>
            </th>`;
        }

        html += '</tr></thead><tbody>';

        const totalColCount = columns.length + 1;

        if (rows.length === 0) {
            html += `<tr><td colspan="${totalColCount}" class="col-center">Veri yok.</td></tr>`;
        }

        rows.forEach((row, index) => {
            const cls = rowClass ? rowClass(row) : '';
            const rowIdAttr = (row && row.id !== undefined && row.id !== null) ? ` data-id="${row.id}"` : '';
            html += `<tr${rowIdAttr}${cls ? ` class="${cls}"` : ''}>`;
            columns.forEach(col => {
                const rawVal = row[col.key];
                let cellVal;
                if (col.render) {
                    const rendered = col.render(row, index);
                    if (rendered === null || rendered === undefined) {
                        cellVal = '-';
                    } else {
                        const s = String(rendered).trim();
                        cellVal = (s === '' || s.toLowerCase() === 'null' || s.toLowerCase() === 'undefined') ? '-' : rendered;
                    }
                } else {
                    cellVal = escapeHtml(displayValue(rawVal));
                }
                const titleVal = escapeHtml(displayValue(rawVal));
                const alignClass = window.ColumnManager ? window.ColumnManager.getColAlignClass(col.key) : 'col-left';
                html += `<td class="${alignClass}" title="${titleVal}">${cellVal}</td>`;
            });
            if (rowActions) {
                html += `<td class="td-actions col-center">${rowActions(row)}</td>`;
            } else {
                html += `<td class="td-col-settings col-center"></td>`;
            }
            html += '</tr>';
        });

        html += '</tbody></table></div>';
        container.innerHTML = html;

        // Sorting listener
        container.querySelectorAll('th[data-key]').forEach(th => {
            th.addEventListener('click', (e) => {
                if (e.target.classList.contains('col-resizer') || e.target.closest('.btn-col-settings')) return;
                const key = th.dataset.key;
                if (sortKey === key) {
                    sortDir *= -1;
                } else {
                    sortKey = key;
                    sortDir = 1;
                }
                render();
            });
        });

        // Attach ColumnManager listeners (resizing, drag & drop, popup settings button)
        if (pageKey && window.ColumnManager) {
            window.ColumnManager.attachTableListeners(container, pageKey, () => render());
        }

        container.dispatchEvent(new CustomEvent('rendered'));
    }

    return { render };
}
