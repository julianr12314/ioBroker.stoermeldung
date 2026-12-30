'use strict';
const path = require('node:path');
const assert = require('node:assert');
const { tests } = require('@iobroker/testing');

const NS = 'stoermeldung.0';
const OID = '0_userdata.0.stoerung';
const QUIT = '0_userdata.0.quittieren';
const sleep = ms => new Promise(r => setTimeout(r, ms));

tests.integration(path.join(__dirname, '..'), {
    controllerVersion: '7.2.4',
    defineAdditionalTests({ suite }) {
        suite('Meldungen und Quittieren', getHarness => {
            let h;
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
                // Stand vor 0.5.0: eigene Klassenliste ohne Feuer, dazu Historie einer nicht mehr überwachten Meldung
                await h.changeAdapterConfig('stoermeldung', {
                    native: {
                        classes: [{ id: 'stoerung', name: 'Störung', color: '#e53935', needsAck: true, telegram: false }],
                        ackTargets: [{ oid: QUIT, resetMs: 300 }],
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
                await until(async () => (await list('recent')).length === 1, 'Altlast im Verlauf');
                assert.deepStrictEqual(await list('active'), []);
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
