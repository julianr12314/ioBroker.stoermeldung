'use strict';

function esc(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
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
    const rows = records.map(r => {
        const unack = !r.ack;
        let style;
        if (r.gone && !unack) {
            style = 'background:#eceff1;color:#78909c';
        } else if (unack) {
            style = `background:${esc(r.color)};color:#fff;font-weight:bold`;
        } else {
            style = `background:${esc(r.color)}33;color:#222`;
        }
        const click = o.ackButtons && unack
            ? ` onclick="vis.setValue('${esc(o.ns)}.alarms.ack','${esc(r.id)}')" title="Zum Quittieren klicken" style="${style};cursor:pointer"`
            : ` style="${style}"`;
        const gone = o.ackButtons ? '' : `<td>${esc(fmt(r.gone))}</td>`;
        const ack = o.ackButtons ? '' : `<td>${esc(fmt(r.ack))}</td>`;
        return `<tr${click}><td>${esc(fmt(r.come))}</td><td>${esc(r.text)}</td><td>${esc(r.className)}</td><td>${esc(status(r))}</td>${gone}${ack}</tr>`;
    });
    const extra = o.ackButtons ? '' : '<th>Gegangen</th><th>Quittiert</th>';
    const empty = rows.length ? '' : `<tr><td colspan="${o.ackButtons ? 4 : 6}" style="text-align:center;color:#78909c">Keine Meldungen</td></tr>`;
    return '<table style="width:100%;border-collapse:collapse;font:14px sans-serif">'
        + '<thead><tr style="background:#37474f;color:#fff;text-align:left">'
        + `<th>Zeit</th><th>Text</th><th>Klasse</th><th>Status</th>${extra}</tr></thead>`
        + `<tbody>${rows.join('')}${empty}</tbody></table>`;
}

module.exports = { renderHtml };
