'use strict';

const FIRE_CLASS = { id: 'feuer', name: 'Feuer', color: '#d01c0d', blink: true, telegram: false };

/**
 * Ergänzt einmalig die Klasse "Feuer" in einer bestehenden Konfiguration.
 * Liefert die neue Konfiguration oder null, wenn nichts zu tun ist.
 * Der Merker verhindert, dass eine später gelöschte Klasse wiederkommt.
 */
function addFireClass(native) {
    if (!native || Number(native.classesVersion) >= 3) {
        return null;
    }
    const classes = Array.isArray(native.classes) ? native.classes.slice() : [];
    if (!classes.some(c => c.id === FIRE_CLASS.id)) {
        classes.push({ ...FIRE_CLASS });
    }
    return { ...native, classes, classesVersion: 3 };
}

/** Aktive Meldungen für die Visu: Feuer zuerst, sonst neueste zuerst; blink aus der aktuellen Klasse */
function currentList(active, classes) {
    const fire = r => (r.cls === FIRE_CLASS.id ? 0 : 1);
    return active
        .slice()
        .sort((a, b) => fire(a) - fire(b) || b.come - a.come)
        .map(r => ({ ...r, blink: !!((classes || []).find(c => c.id === r.cls) || {}).blink }));
}

/** Verlauf für die Visu: die letzten gegangenen Meldungen, nur die nötigen Felder */
function recentList(records, limit = 100) {
    return records
        .filter(r => r.gone)
        .sort((a, b) => b.come - a.come)
        .slice(0, limit)
        .map(({ text, room, cls, className, color, come, gone }) => ({ text, room, cls, className, color, come, gone }));
}

/** Quittier-Datenpunkte aus der Konfiguration, leere und doppelte Zeilen entfallen */
function resetTargets(list) {
    const seen = new Set();
    return (Array.isArray(list) ? list : [])
        .map(t => ({ oid: String((t && t.oid) || '').trim(), resetMs: Math.max(0, Number(t && t.resetMs) || 0) }))
        .filter(t => t.oid && !seen.has(t.oid) && seen.add(t.oid));
}

/** Instanz eines Datenpunkts, z. B. "opcua.0.vars.x" -> "opcua.0" */
const instanceOf = oid => String(oid).split('.').slice(0, 2).join('.');

/** Verbindungen aus der Konfiguration: Instanz -> { oid, seconds }. Leere Zeilen entfallen, Standard 60 s. */
function telegramLinks(list) {
    const out = {};
    for (const l of Array.isArray(list) ? list : []) {
        const oid = String((l && l.oid) || '').trim();
        if (!oid) {
            continue;
        }
        const s = l.seconds;
        const seconds = s === undefined || s === null || s === '' || isNaN(Number(s)) ? 60 : Math.max(0, Number(s));
        out[instanceOf(oid)] = { oid, seconds };
    }
    return out;
}

/**
 * Wartezeit in ms, bis Telegram gesendet werden darf: 0 = jetzt, Infinity = keine Verbindung.
 * Ein unbekannter Verbindungs-Datenpunkt hält nichts zurück, sonst ginge ein echter Alarm verloren.
 */
function telegramWait(link, conn, now) {
    if (!link || !conn || conn.up === undefined) {
        return 0;
    }
    return conn.up ? Math.max(0, conn.since + link.seconds * 1000 - now) : Infinity;
}

module.exports = { instanceOf, telegramLinks, telegramWait, FIRE_CLASS, addFireClass, currentList, recentList, resetTargets };
