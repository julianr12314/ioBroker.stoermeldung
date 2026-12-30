'use strict';
// Ablauf in main.js mit nachgebautem ioBroker-Kern (schnell, ohne js-controller)
const test = require('node:test');
const assert = require('node:assert');
const Module = require('node:module');
const { EventEmitter } = require('node:events');

const sleep = ms => new Promise(r => setTimeout(r, ms));
let world;

class FakeAdapter extends EventEmitter {
    constructor() {
        super();
        Object.assign(this, world);
        this.namespace = 'stoermeldung.0';
        this.name = 'stoermeldung';
        this.log = { debug() {}, info() {}, warn: m => this.warnings.push(m), error: m => this.warnings.push(m) };
    }
    setState(id, s) { this.writes.push(id); this.own[id] = s.val; }
    async getStateAsync() { return null; }
    async getForeignStateAsync(id) { return this.db[id] || null; }
    async getForeignObjectAsync(id) { return this.objs[id] || null; }
    async setForeignObjectAsync() {}
    async setForeignStateAsync(id, s) { this.db[id] = s; }
    async setObjectNotExistsAsync() {}
    async getObjectViewAsync(_d, view) {
        return { rows: view === 'custom' ? Object.entries(this.objs).filter(([, o]) => o.common.custom).map(([id, o]) => ({ id, value: o.common.custom })) : [] };
    }
    async readFileAsync() {
        if (!this.stored) { throw new Error('fehlt'); }
        return { file: Buffer.from(this.stored) };
    }
    async writeFileAsync(_d, file, content) { this.files.push(file); if (file === 'history.json') { this.box.stored = content; } }
    subscribeForeignStates() {}
    unsubscribeForeignStates() {}
    subscribeForeignObjects() {}
    subscribeStates() {}
    sendTo(inst, _cmd, msg, cb) { this.sent.push(msg); if (this.telegram.answers) { setTimeout(() => cb(1), 5); } }
}
const load = Module._load;
Module._load = function (name, ...rest) {
    return name === '@iobroker/adapter-core' ? { Adapter: FakeAdapter } : load.call(this, name, ...rest);
};
const create = require('../main.js');

const OK = 'plc.0.vars.OK';
const EN = 'plc.0.vars.EN';
const BIT = 'plc.0.vars.Toggle';
const CONN = 'plc.0.info.connection';
const INVALID = 'plc.0.info.invalid';
const ALIVE = 'system.adapter.telegram.0.alive';

async function start(t, opt = {}) {
    const point = c => ({ common: { name: 'x', ...(c ? { custom: { 'stoermeldung.0': { enabled: true, ...c } } } : {}) } });
    world = {
        config: { classes: [{ id: 'feuer', name: 'Feuer', telegram: true }], classesVersion: 3, telegramLinks: [{ oid: CONN, seconds: 1 }] },
        objs: {
            [OK]: point({ text: 'Rauch', condition: 'false', onlyOid: EN }), [EN]: point(), [CONN]: point(),
            [BIT]: point({ text: 'Bit', condition: 'toggle', toggleTimeout: 60 }), [INVALID]: point({ text: 'Ungültig', condition: 'true' }),
        },
        db: {
            [OK]: { val: true }, [EN]: { val: true }, [BIT]: { val: true }, [INVALID]: { val: false },
            [CONN]: { val: true, lc: 1000 }, [ALIVE]: { val: true }, ...opt.db,
        },
        own: {}, writes: [], files: [], sent: [], warnings: [], telegram: { answers: true }, stored: opt.stored, box: {},
    };
    const a = create({});
    a.tg = { answer: 200, retryMin: 100, retryMax: 200, maxAge: 86400000 };
    a.outDelay = 100;
    await a.onReady();
    t.after(() => new Promise(r => a.onUnload(r)));
    a.set = (id, val, extra) => {
        a.db[id] = { val, ack: true, ...extra };
        a.onStateChange(id, a.db[id]);
    };
    a.active = () => a.records.filter(r => !r.gone).map(r => r.text);
    a.texts = () => a.sent.map(m => m.text.split('\n')[0]);
    return a;
}

test('leere Werte lösen nichts aus, ein gültiges "nicht OK" schon', async t => {
    const a = await start(t);
    a.set(OK, null, { q: 0x84 });
    a.set(EN, null, { q: 0x84 });
    await sleep(3200);
    assert.deepStrictEqual(a.active(), []);
    a.set(OK, false);
    a.set(OK, null); // danach nicht mehr lesbar: der Alarm gilt weiter
    await sleep(3200);
    assert.deepStrictEqual(a.active(), ['Rauch']);
    assert.deepStrictEqual(a.texts(), ['Feuer: Rauch']);
    a.set(OK, null);
    assert.deepStrictEqual(a.active(), ['Rauch']);
    a.set(OK, true);
    assert.deepStrictEqual(a.active(), []);
});

test('leerer Wert beim Start ist kein Alarm', async t => {
    const a = await start(t, { db: { [OK]: { val: null }, [EN]: { val: null } } });
    assert.deepStrictEqual(a.active(), []);
});

test('"Nur wenn": erster Wert false beendet eine Meldung, die ohne Wert kam', async t => {
    const a = await start(t, { db: { [OK]: { val: false }, [EN]: null } });
    assert.deepStrictEqual(a.active(), ['Rauch']);
    a.set(EN, false);
    await sleep(50);
    assert.deepStrictEqual(a.active(), []);
});

test('Alarm bei stehender Verbindung geht raus, auch wenn sie gleich danach abbricht', async t => {
    const a = await start(t);
    a.set(OK, false);
    await sleep(300);
    a.set(CONN, false);
    await sleep(3000);
    assert.deepStrictEqual(a.texts(), ['Feuer: Rauch']);
});

test('Alarm während der Wartezeit wird weiter zurückgehalten, info.* der Verbindung nicht', async t => {
    const a = await start(t);
    a.set(CONN, false);
    a.set(OK, false);
    a.set(INVALID, true);
    await sleep(3200);
    assert.deepStrictEqual(a.active().sort(), ['Rauch', 'Ungültig']);
    assert.deepStrictEqual(a.texts(), ['Feuer: Ungültig']);
    a.set(CONN, true);
    await sleep(1200);
    assert.deepStrictEqual(a.texts(), ['Feuer: Ungültig', 'Feuer: Rauch']);
});

test('Telegram: Instanz aus, dann ohne Bestätigung, dann bestätigt; danach Ruhe', async t => {
    const a = await start(t);
    a.set(ALIVE, false);
    a.set(INVALID, true);
    await sleep(250);
    assert.strictEqual(a.sent.length, 0);
    a.telegram.answers = false;
    a.set(ALIVE, true);
    await sleep(300);
    assert.strictEqual(a.sent.length, 1);
    a.telegram.answers = true;
    await sleep(700);
    const n = a.sent.length;
    assert.ok(n >= 2);
    assert.ok(a.records.every(r => !r.telegramOpen));
    await sleep(500);
    assert.strictEqual(a.sent.length, n);
});

test('Telegram: offene Nachricht übersteht einen Neustart und nennt die Verspätung', async t => {
    const come = Date.now() - 600000;
    const a = await start(t, { stored: JSON.stringify({ version: 1, records: [
        { id: '1', oid: 'x', text: 'Alt', className: 'Feuer', come, gone: come + 1000, telegramOpen: [''] },
        { id: '2', oid: 'x', text: 'Uralt', className: 'Feuer', come: come - 90000000, gone: come, telegramOpen: [''] }] }) });
    await sleep(100);
    assert.strictEqual(a.sent.length, 1);
    assert.match(a.sent[0].text, /Feuer: Alt\nVerspätet gesendet, gekommen .*, gegangen/);
});

test('Toggle-Bit ohne Meldung schreibt nichts, Änderungen werden trotzdem gespeichert', async t => {
    const a = await start(t);
    await sleep(1200);
    a.writes.length = a.files.length = 0;
    for (let i = 0; i < 10; i++) {
        a.set(BIT, i % 2 === 0);
        await sleep(50);
    }
    assert.strictEqual(a.writes.length, 0);
    assert.strictEqual(a.files.length, 0);
    // viele Meldungen in schneller Folge dürfen das Speichern nicht aufschieben
    for (let i = 0; i < 14; i++) {
        a.set(INVALID, i % 2 === 0);
        await sleep(100);
    }
    assert.ok(JSON.parse(a.box.stored).records.length > 0);
    await sleep(1200);
    assert.strictEqual(JSON.parse(a.box.stored).records.length, a.records.length);
});
