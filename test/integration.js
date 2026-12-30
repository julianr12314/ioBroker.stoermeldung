'use strict';
const path = require('node:path');
const assert = require('node:assert');
const { tests } = require('@iobroker/testing');

const NS = 'stoermeldung.0';
const OID = '0_userdata.0.stoerung';
const QUIT = '0_userdata.0.quittieren';
const SPS = 'sps.0.vars.OK';
const EN = 'sps.0.vars.EN';
const BIT = 'sps.0.vars.Toggle';
const CONN = 'sps.0.info.connection';
const FUNK = 'funk.0.Alarm';
const sleep = ms => new Promise(r => setTimeout(r, ms));

tests.integration(path.join(__dirname, '..'), {
    controllerVersion: '7.2.4',
    defineAdditionalTests({ suite }) {
        suite('Meldungen und Quittieren', getHarness => {
            let h;
            const sent = []; // Telegram-Nachrichten
            const sentText = t => sent.filter(x => x.includes(t)).length;
            const state = async id => (await h.states.getStateAsync(id)) || {};
            const list = async id => JSON.parse((await state(`${NS}.alarms.${id}`)).val || '[]');
            const until = async (fn, what) => {
                for (let i = 0; i < 100; i++) {
                    if (await fn()) {
                        return;
                    }
                    await sleep(100);
                }
                assert.fail(`Zeit abgelaufen: ${what}`);
            };
            const mkState = (id, custom) => h.objects.setObjectAsync(id, {
                type: 'state',
                common: { name: id, type: 'boolean', role: 'state', read: true, write: true, def: false, ...(custom ? { custom: { [NS]: custom } } : {}) },
                native: {},
            });
            const instance = () => h.objects.getObjectAsync(`system.adapter.${NS}`);

            before(async function () {
                this.timeout(120000);
                h = getHarness();
                await mkState(QUIT);
                await mkState(OID, { enabled: true, text: 'Pumpe: Störung', class: 'stoerung', condition: 'true' });
                await h.states.setStateAsync(OID, { val: false, ack: true });
                await mkState(EN);
                await mkState(CONN);
                await mkState(SPS, { enabled: true, text: 'Melder SPS', condition: 'false', telegram: 'always', onlyOid: EN });
                await mkState(BIT, { enabled: true, text: 'Verbindung SPS', condition: 'toggle', toggleTimeout: 2, telegram: 'always' });
                await mkState(FUNK, { enabled: true, text: 'Melder Funk', condition: 'true', telegram: 'always' });
                await h.states.setStateAsync(CONN, { val: false, ack: true });
                await h.states.setStateAsync(EN, { val: true, ack: true });
                await h.states.setStateAsync(SPS, { val: true, ack: true });
                await h.states.setStateAsync(BIT, { val: true, ack: true });
                await h.states.setStateAsync(FUNK, { val: false, ack: true });
                h.on('stateChange', (id, m) => {
                    if (m && m.command === 'send' && m.message && m.message.text) {
                        sent.push(m.message.text);
                        // wie der Telegram-Adapter: Anzahl der Empfänger zurückmelden
                        if (m.callback) {
                            h.states.pushMessage(m.from, { command: 'send', message: 1, from: 'system.adapter.telegram.0', callback: { ...m.callback, ack: true } });
                        }
                    }
                });
                await h.states.subscribeMessage('system.adapter.telegram.0');
                await h.states.setStateAsync('system.adapter.telegram.0.alive', { val: true, ack: true });
                // Stand vor 0.5.0: eigene Klassenliste ohne Feuer, dazu Historie einer nicht mehr überwachten Meldung
                await h.changeAdapterConfig('stoermeldung', {
                    native: {
                        classes: [{ id: 'stoerung', name: 'Störung', color: '#e53935', needsAck: true, telegram: false }],
                        ackTargets: [{ oid: QUIT, resetMs: 300 }],
                        telegramLinks: [{ oid: CONN, seconds: 3 }],
                        classesVersion: 2, // so kam es beim Update von 0.4.0 auf 0.5.0 an (Standardwert ergänzt, Feuer fehlte)
                    },
                });
                // Die Historie-Datei hat Vorrang vor dem Datenpunkt, deshalb hier die Datei
                await h.objects.writeFileAsync(`${NS}.data`, 'history.json', JSON.stringify({
                    version: 1,
                    records: [{ id: 'x', oid: 'weg.0.alt', text: 'Altlast', cls: 'stoerung', come: 1000, gone: 0, ack: 0 }],
                }));
                await h.startAdapterAndWait();
            });

            it('ergänzt die Klasse Feuer im Instanzobjekt', async function () {
                this.timeout(20000);
                await until(async () => (await instance()).native.classesVersion === 3, 'Klasse Feuer');
                const n = (await instance()).native;
                assert.strictEqual(n.classes.filter(c => c.id === 'feuer').length, 1);
                assert.strictEqual(n.classes[0].name, 'Störung');
                assert.deepStrictEqual(n.ackTargets, [{ oid: QUIT, resetMs: 300 }]);
                await until(async () => (await list('recent')).some(r => r.text === 'Altlast'), 'Altlast im Verlauf');
                assert.deepStrictEqual(await list('active'), []);
            });

            it('ohne Verbindung: Funk und Toggle-Bit senden sofort, SPS wartet', async function () {
                this.timeout(30000);
                const active = async t => (await list('active')).find(r => r.text === t);
                await h.states.setStateAsync(FUNK, { val: true, ack: true });
                await until(async () => sentText('Melder Funk') === 1, 'Funk sofort');
                await until(async () => sentText('Verbindung SPS') === 1, 'Toggle-Bit sofort');
                await h.states.setStateAsync(SPS, { val: false, ack: true });
                await until(async () => (await active('Melder SPS')), 'Meldung in der Visu');
                assert.strictEqual((await active('Melder SPS')).telegramPending, true);

                // verbunden: erst nach der Wartezeit, genau einmal
                await h.states.setStateAsync(CONN, { val: true, ack: true });
                await sleep(1500);
                assert.strictEqual(sentText('Melder SPS'), 0, 'vor Ablauf der Wartezeit');
                await until(async () => sentText('Melder SPS') === 1, 'nach der Wartezeit');
                await sleep(500);
                assert.strictEqual(sentText('Melder SPS'), 1);
            });

            it('Meldung, die vor Ablauf der Wartezeit geht, wird nicht gesendet', async function () {
                this.timeout(30000);
                const has = async () => (await list('active')).some(r => r.text === 'Melder SPS');
                await h.states.setStateAsync(SPS, { val: true, ack: true });
                await until(async () => !(await has()), 'Meldung geht');
                await h.states.setStateAsync(CONN, { val: false, ack: true });
                await h.states.setStateAsync(SPS, { val: false, ack: true });
                await until(has, 'Meldung kommt');
                await h.states.setStateAsync(CONN, { val: true, ack: true });
                await h.states.setStateAsync(SPS, { val: true, ack: true });
                await sleep(4000);
                assert.strictEqual(sentText('Melder SPS'), 1, 'keine zweite Nachricht');
            });

            it('Nur wenn: gleichzeitiges Abschalten gibt keine Meldung, Einschalten schon', async function () {
                this.timeout(30000);
                const has = async () => (await list('active')).some(r => r.text === 'Melder SPS');
                await h.states.setStateAsync(SPS, { val: false, ack: true });
                await sleep(500);
                await h.states.setStateAsync(EN, { val: false, ack: true });
                await sleep(4000);
                assert.strictEqual(await has(), false, 'abgeschalteter Melder');
                assert.strictEqual(sentText('Melder SPS'), 1);
                await h.states.setStateAsync(EN, { val: true, ack: true });
                await until(has, 'eingeschaltet und nicht OK');
                await until(async () => sentText('Melder SPS') === 2, 'Telegram bei Verbindung sofort');
                await h.states.setStateAsync(EN, { val: false, ack: true });
                await until(async () => !(await has()), 'Meldung geht beim Abschalten');
                // Aufräumen für die folgenden Prüfungen
                await h.states.setStateAsync(FUNK, { val: false, ack: true });
                await mkState(BIT, { enabled: false });
                await until(async () => (await list('active')).length === 0, 'alles gegangen');
            });

            it('leerer Wert: kein Alarm, und die Meldung per Telegram ist bestätigt', async function () {
                this.timeout(20000);
                const before = sent.length;
                await h.states.setStateAsync(SPS, { val: true, ack: true });
                await h.states.setStateAsync(EN, { val: true, ack: true });
                await sleep(500);
                await h.states.setStateAsync(SPS, { val: null, ack: true, q: 0x84 });
                await sleep(4000);
                assert.deepStrictEqual(await list('active'), []);
                assert.strictEqual(sent.length, before);
                assert.ok((await list('recent')).length > 0);
                const file = JSON.parse((await h.objects.readFile(`${NS}.data`, 'history.json')).file.toString());
                assert.ok(file.records.every(r => !r.telegramOpen), 'alle Nachrichten bestätigt');
            });

            it('zeigt nur Aktives, quittiert über das Bit und schreibt den Verlauf', async function () {
                this.timeout(30000);
                await h.states.setStateAsync(OID, { val: true, ack: true });
                await until(async () => (await list('active')).length === 1, 'Meldung kommt');
                assert.strictEqual((await list('active'))[0].blink, false);

                await h.states.setStateAsync(`${NS}.alarms.ackAll`, { val: true, ack: false });
                await until(async () => (await state(QUIT)).val === true, 'Quittierbit true');
                await until(async () => (await state(QUIT)).val === false, 'Quittierbit wieder false');
                assert.strictEqual((await list('active')).length, 1, 'aktive Meldung bleibt nach dem Quittieren');

                await h.states.setStateAsync(OID, { val: false, ack: true });
                await until(async () => (await list('active')).length === 0, 'Meldung geht');
                const recent = await list('recent');
                assert.strictEqual(recent[0].text, 'Pumpe: Störung');
                assert.ok(recent[0].gone >= recent[0].come);
            });

            it('beendet die Meldung, wenn der Datenpunkt nicht mehr überwacht wird', async function () {
                this.timeout(20000);
                await h.states.setStateAsync(OID, { val: true, ack: true });
                await until(async () => (await list('active')).length === 1, 'Meldung kommt');
                await mkState(OID, { enabled: false });
                await until(async () => (await list('active')).length === 0, 'Meldung beendet');
            });
        });
    },
});
