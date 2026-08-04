// data-table.js - Minimal, dependency-free data table with sticky header,
// alternating rows, click-to-sort columns, and drag-to-resize columns.
// Search/filter stay the caller's responsibility (usually a server query);
// this component only renders whatever row array it's given.

function createDataTable(container, { columns, getRows, rowActions, rowClass }) {
    // columns: [{ key, label, width (px, optional), render(row, index) -> string (optional) }]
    // getRows(): () => array of row objects currently loaded
    // rowActions(row): () => html string for an actions cell (optional)
    // rowClass(row): () => CSS class name to apply to the <tr> (optional)

    let sortKey = null;
    let sortDir = 1; // 1 = asc, -1 = desc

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
        const rows = sortedRows();

        let html = '<div class="data-table-wrap"><table class="data-table"><thead><tr>';
        columns.forEach(col => {
            const arrow = sortKey === col.key ? (sortDir === 1 ? '\u25B2' : '\u25BC') : '';
            html += `<th data-key="${col.key}" style="${col.width ? `width:${col.width}px;` : ''}">
                ${col.label}<span class="sort-arrow">${arrow}</span>
                <span class="col-resizer" data-key="${col.key}"></span>
            </th>`;
        });
        if (rowActions) html += '<th class="th-actions" style="width:84px; text-align:center;">İşlemler</th>';
        html += '</tr></thead><tbody>';

        if (rows.length === 0) {
            html += `<tr><td colspan="${columns.length + (rowActions ? 1 : 0)}" style="text-align:center;">Veri yok.</td></tr>`;
        }

        rows.forEach((row, index) => {
            const cls = rowClass ? rowClass(row) : '';
            html += `<tr${cls ? ` class="${cls}"` : ''}>`;
            columns.forEach(col => {
                const value = col.render ? col.render(row, index) : (row[col.key] ?? '-');
                html += `<td title="${String(value).replace(/"/g, '&quot;')}">${value}</td>`;
            });
            if (rowActions) html += `<td class="td-actions" style="text-align:center;">${rowActions(row)}</td>`;
            html += '</tr>';
        });

        html += '</tbody></table></div>';
        container.innerHTML = html;

        container.querySelectorAll('th[data-key]').forEach(th => {
            th.addEventListener('click', (e) => {
                if (e.target.classList.contains('col-resizer')) return;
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

        container.querySelectorAll('.col-resizer').forEach(handle => {
            handle.addEventListener('mousedown', (e) => {
                e.stopPropagation();
                e.preventDefault();
                const th = handle.closest('th');
                const startX = e.clientX;
                const startWidth = th.offsetWidth;

                function onMove(moveEvent) {
                    const newWidth = Math.max(50, startWidth + (moveEvent.clientX - startX));
                    th.style.width = `${newWidth}px`;
                }
                function onUp() {
                    document.removeEventListener('mousemove', onMove);
                    document.removeEventListener('mouseup', onUp);
                }
                document.addEventListener('mousemove', onMove);
                document.addEventListener('mouseup', onUp);
            });
        });

        if (rowActions) {
            container.dispatchEvent(new CustomEvent('rendered'));
        } else {
            container.dispatchEvent(new CustomEvent('rendered'));
        }
    }

    return { render };
}
