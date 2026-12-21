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

function status(r) {
    if (!r.gone) {
        return r.ack && r.needsAck ? 'Kommend, quittiert' : 'Kommend';
    }
    return r.ack && r.needsAck ? 'Gegangen, quittiert' : 'Gegangen';
}

/**
 * Meldeliste als HTML-Tabelle, wie die Meldeanzeige eines KTP-Panels.
 * Nicht quittierte Meldungen: Klassenfarbe als Hintergrund.
 * Quittierte: helle Tönung. Gegangene: grau.
 */
function renderHtml(records, opts) {
    const o = opts || {};
    const rows = (o.limit ? records.slice(0, o.limit) : records).map(r => {
        const unack = !r.ack;
        let style;
        if (r.gone && !unack && o.ackButtons) {
            style = 'background:#eceff1;color:#78909c';
        } else if (r.gone && !unack) {
            style = `background:${tint(r.color, 0.13)};color:#555`; // Historie: Klassenfarbe bleibt sichtbar
        } else if (unack) {
            style = `background:${esc(r.color)};color:#fff;font-weight:bold`;
        } else {
            style = `background:${tint(r.color, 0.2)};color:#222`;
        }
        const click = o.ackButtons && unack
            ? ` onclick="vis.setValue('${esc(o.ns)}.alarms.ack','${esc(r.id)}')" title="Zum Quittieren klicken" style="${style};cursor:pointer"`
            : ` style="${style}"`;
        const gone = o.ackButtons ? '' : `<td>${esc(fmt(r.gone))}</td>`;
        const ack = o.ackButtons ? '' : `<td>${esc(fmt(r.ack))}</td>`;
        return `<tr${click}><td>${esc(fmt(r.come))}</td><td>${esc(r.room || '')}</td><td>${esc(r.func || '')}</td><td>${esc(r.text)}</td><td>${esc(r.className)}</td><td>${esc(status(r))}</td>${gone}${ack}</tr>`;
    });
    const extra = o.ackButtons ? '' : '<th>Gegangen</th><th>Quittiert</th>';
    const empty = rows.length ? '' : `<tr><td colspan="${o.ackButtons ? 6 : 8}" style="text-align:center;color:#78909c">Keine Meldungen</td></tr>`;
    return '<table style="width:100%;border-collapse:collapse;font:14px sans-serif">'
        + '<thead><tr style="background:#37474f;color:#fff;text-align:left">'
        + `<th>Zeit</th><th>Raum</th><th>Funktion</th><th>Text</th><th>Klasse</th><th>Status</th>${extra}</tr></thead>`
        + `<tbody>${rows.join('')}${empty}</tbody></table>`;
}

const BTN = 'font:bold 14px sans-serif;cursor:pointer;padding:6px 12px;margin:0 6px 8px 0';

function button(ns, oid, value, label) {
    return `<button style="${BTN}" onclick="vis.setValue('${esc(ns)}.alarms.${oid}', ${value})">${esc(label)}</button>`;
}

/** Kompaktansicht: nur die neuesten `limit` aktiven Meldungen (unquittierte zuerst) + Button zum Popup */
function renderCompact(active, opts) {
    const sorted = active.slice().sort((a, b) => (a.ack ? 1 : 0) - (b.ack ? 1 : 0) || b.come - a.come);
    const limit = opts.limit || 4;
    const more = sorted.length - limit;
    const moreTxt = more > 0 ? `<span style="font:13px sans-serif;margin-right:10px">+ ${more} weitere</span>` : '';
    return renderHtml(sorted, { ns: opts.ns, ackButtons: true, limit })
        + `<div style="margin-top:6px">${moreTxt}${button(opts.ns, 'popupOpen', 'true', 'Alle anzeigen')}</div>`;
}

/** Popup-Inhalt: Schließen, Alle quittieren, Umschalter + Liste */
function renderPopup(listHtml, opts) {
    const toggle = button(opts.ns, 'toggleView', 'true', opts.showHistory ? 'Aktuelle Meldungen anzeigen' : 'Historie anzeigen');
    return `<div style="padding:10px;font-family:sans-serif">${button(opts.ns, 'popupOpen', 'false', 'Schließen')}`
        + `${button(opts.ns, 'ackAll', 'true', 'Alle quittieren')}${toggle}${listHtml}</div>`;
}

module.exports = { renderHtml, renderCompact, renderPopup };
