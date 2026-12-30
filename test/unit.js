'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { addFireClass, currentList, recentList, resetTargets, telegramLinks, telegramWait } = require('../lib/alarms');
const { renderHtml, renderCompact } = require('../lib/render');

const rec = (text, cls, come, gone = 0) => ({ id: text, oid: text, text, cls, className: cls, color: '#e53935', come, gone });

test('Klasse Feuer wird einmalig ergänzt, vorhandene Werte bleiben', () => {
    const old = { maxHistory: 500, classes: [{ id: 'stoerung', name: 'Mein Name', telegram: true, recipients: ['1'] }] };
    const neu = addFireClass(old);
    assert.strictEqual(neu.maxHistory, 500);
    assert.deepStrictEqual(neu.classes[0], old.classes[0]);
    assert.strictEqual(neu.classes[1].id, 'feuer');
    assert.strictEqual(neu.classes[1].blink, true);
    assert.strictEqual(addFireClass(neu), null);
    // vom Nutzer gelöscht: kommt nicht wieder
    assert.strictEqual(addFireClass({ ...neu, classes: [] }), null);
});

test('eigene Klasse mit der ID feuer wird nicht doppelt angelegt', () => {
    assert.strictEqual(addFireClass({ classes: [{ id: 'feuer', name: 'Brand' }] }).classes.length, 1);
});

test('aktive Liste: Feuer zuerst, dann neueste zuerst, blink aus der Klasse', () => {
    const list = currentList([rec('a', 'stoerung', 1), rec('b', 'stoerung', 3), rec('f', 'feuer', 2)], [{ id: 'feuer', blink: true }, { id: 'stoerung' }]);
    assert.deepStrictEqual(list.map(r => [r.text, r.blink]), [['f', true], ['b', false], ['a', false]]);
});

test('Verlauf: nur gegangene, neueste zuerst, begrenzt', () => {
    const list = recentList([rec('aktiv', 'x', 9), rec('alt', 'x', 1, 2), rec('neu', 'x', 5, 6)], 1);
    assert.deepStrictEqual(list.map(r => r.text), ['neu']);
});

test('Quittier-Datenpunkte: leere und doppelte entfallen', () => {
    assert.deepStrictEqual(resetTargets([{ oid: ' a ' }, { oid: '' }, null, { oid: 'a', resetMs: 5 }, { oid: 'b', resetMs: '500' }]),
        [{ oid: 'a', resetMs: 0 }, { oid: 'b', resetMs: 500 }]);
    assert.deepStrictEqual(resetTargets(undefined), []);
});

test('HTML: Text wird maskiert, leere Liste zeigt "Keine Meldungen"', () => {
    assert.match(renderHtml([rec('<b>x', 'x', 1)], { current: true }), /&lt;b&gt;x/);
    assert.match(renderHtml([], { current: true }), /Keine Meldungen/);
    assert.match(renderCompact([1, 2, 3].map(i => rec(`m${i}`, 'x', i)), { limit: 2 }), /m3[\s\S]*m2[\s\S]*\+ 1 weitere/);
});

test('Telegram nur bei Verbindung: Zuordnung je Instanz, Standard 60 s', () => {
    const links = telegramLinks([{ oid: ' opcua.0.info.connection ' }, { oid: '' }, null, { oid: 'x.1.info.connection', seconds: 0 }]);
    assert.deepStrictEqual(links, { 'opcua.0': { oid: 'opcua.0.info.connection', seconds: 60 }, 'x.1': { oid: 'x.1.info.connection', seconds: 0 } });
    assert.deepStrictEqual(telegramLinks(undefined), {});
});

test('Telegram nur bei Verbindung: Wartezeit', () => {
    const link = { oid: 'a.0.info.connection', seconds: 60 };
    assert.strictEqual(telegramWait(undefined, undefined, 5), 0); // Shelly: keine Verbindung eingetragen
    assert.strictEqual(telegramWait(link, {}, 5), 0); // unbekannt hält nichts zurück
    assert.strictEqual(telegramWait(link, { up: false, since: 0 }, 5), Infinity);
    assert.strictEqual(telegramWait(link, { up: true, since: 1000 }, 31000), 30000);
    assert.strictEqual(telegramWait(link, { up: true, since: 1000 }, 61000), 0);
});
