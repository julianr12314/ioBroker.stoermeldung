'use strict';

const FIRE_CLASS = { id: 'feuer', name: 'Feuer', color: '#d01c0d', blink: true, telegram: false };

/**
 * Ergänzt einmalig die Klasse "Feuer" in einer bestehenden Konfiguration.
 * Liefert die neue Konfiguration oder null, wenn nichts zu tun ist.
 * Der Merker verhindert, dass eine später gelöschte Klasse wiederkommt.
 */
function addFireClass(native) {
    if (!native || Number(native.classesVersion) >= 2) {
        return null;
    }
    const classes = Array.isArray(native.classes) ? native.classes.slice() : [];
    if (!classes.some(c => c.id === FIRE_CLASS.id)) {
        classes.push({ ...FIRE_CLASS });
    }
    return { ...native, classes, classesVersion: 2 };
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

module.exports = { FIRE_CLASS, addFireClass, currentList, recentList, resetTargets };
