'use strict';

function esc(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

// Farbe (#rgb / #rrggbb) mit Transparenz als rgba()
function tint(color, alpha) {
    let h = String(color || '').replace('#', '');
    if (h.length === 3) {
        h = h.split('').map(c => c + c).join('');
    }
    if (!/^[0-9a-fA-F]{6}$/.test(h)) {
        return `rgba(229,57,53,${alpha})`;
    }
    const n = parseInt(h, 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

function fmt(ts) {
    if (!ts) {
        return '';
    }
    return new Date(ts).toLocaleString('de-DE', {
        day: '2-digit', month: '2-digit', year: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
}

// Zusatzwerte: beim Kommen -> beim Gehen
function valuesText(r) {
    const c = (r.valuesCome || []).join(', ');
    const g = (r.valuesGone || []).join(', ');
    if (c && g) {
        return `${c} → ${g}`;
    }
    return c || g;
}

function status(r) {
    return r.gone ? 'Gegangen' : 'Aktiv';
}

/**
 * Meldeliste als HTML-Tabelle, wie die Meldeanzeige eines KTP-Panels.
 * Aktive Meldungen: Klassenfarbe als Hintergrund. Gegangene (Historie): helle Tönung.
 * o.current: Liste der aktiven Meldungen, ohne die Spalten der Historie.
 */
function renderHtml(records, opts) {
    const o = opts || {};
    const rows = (o.limit ? records.slice(0, o.limit) : records).map(r => {
        const style = r.gone
            ? `background:${tint(r.color, 0.13)};color:#555`
            : `background:${esc(r.color)};color:#fff;font-weight:bold`;
        const hist = o.current ? '' : `<td>${esc(fmt(r.gone))}</td><td>${esc(valuesText(r))}</td>`;
        return `<tr style="${style}"><td>${esc(fmt(r.come))}</td><td>${esc(r.room || '')}</td><td>${esc(r.func || '')}</td><td>${esc(r.text)}</td><td>${esc(r.className)}</td><td>${esc(status(r))}</td>${hist}</tr>`;
    });
    const extra = o.current ? '' : '<th>Gegangen</th><th>Werte</th>';
    const empty = rows.length ? '' : `<tr><td colspan="${o.current ? 6 : 8}" style="text-align:center;color:#78909c">Keine Meldungen</td></tr>`;
    return '<table style="width:100%;border-collapse:collapse;font:14px sans-serif">'
        + '<thead><tr style="background:#37474f;color:#fff;text-align:left">'
        + `<th>Zeit</th><th>Raum</th><th>Funktion</th><th>Text</th><th>Klasse</th><th>Status</th>${extra}</tr></thead>`
        + `<tbody>${rows.join('')}${empty}</tbody></table>`;
}

const PERIODS = [['all', 'Alle'], ['today', 'Heute'], ['7', '7 Tage'], ['30', '30 Tage']];

function select(ns, id, value, options) {
    const opts = options
        .map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(value) ? ' selected' : ''}>${esc(l)}</option>`)
        .join('');
    return `<select style="font:14px sans-serif;margin:0 8px 8px 0;padding:4px" onchange="vis.setValue('${esc(ns)}.alarms.${id}', this.value)">${opts}</select>`;
}

/** Filterleiste über der Historie: Klasse, Raum, Zeitraum */
function renderFilterBar(records, classes, filter, ns) {
    const rooms = [...new Set(records.map(r => r.room).filter(Boolean))].sort();
    return `<div style="font:14px sans-serif;margin-bottom:4px">`
        + select(ns, 'filterClass', filter.cls, [['', 'Alle Klassen'], ...classes.map(c => [c.id, c.name])])
        + select(ns, 'filterRoom', filter.room, [['', 'Alle Räume'], ...rooms.map(x => [x, x])])
        + select(ns, 'filterPeriod', filter.period, PERIODS)
        + '</div>';
}

const BTN = 'font:bold 14px sans-serif;cursor:pointer;padding:6px 12px;margin:0 6px 8px 0';

function button(ns, oid, value, label) {
    return `<button style="${BTN}" onclick="vis.setValue('${esc(ns)}.alarms.${oid}', ${value})">${esc(label)}</button>`;
}

/** Kompaktansicht: nur die neuesten `limit` aktiven Meldungen */
function renderCompact(active, opts) {
    const sorted = active.slice().sort((a, b) => b.come - a.come);
    const limit = opts.limit || 4;
    const more = sorted.length - limit;
    const moreTxt = more > 0 ? `<span style="font:13px sans-serif;margin-right:10px">+ ${more} weitere</span>` : '';
    return renderHtml(sorted, { current: true, limit })
        + (moreTxt ? `<div style="margin-top:4px">${moreTxt}</div>` : '');
}

/** Popup-Inhalt (steckt in einer eigenen VIS-View, die als Dialog aufgeht): Quittieren, Umschalter + Liste */
function renderPopup(listHtml, opts) {
    const toggle = button(opts.ns, 'toggleView', 'true', opts.showHistory ? 'Aktuelle Meldungen anzeigen' : 'Historie anzeigen');
    return `<div style="padding:10px;font-family:sans-serif">${button(opts.ns, 'ackAll', 'true', 'Quittieren')}${toggle}${listHtml}</div>`;
}

module.exports = { renderHtml, renderCompact, renderPopup, renderFilterBar };
