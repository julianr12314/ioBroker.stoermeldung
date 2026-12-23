'use strict';

const utils = require('@iobroker/adapter-core');
const { renderHtml, renderCompact, renderPopup } = require('./lib/render');

class Stoermeldung extends utils.Adapter {
    constructor(options) {
        super({ ...options, name: 'stoermeldung' });
        this.records = []; // Historie, neueste zuerst
        this.watched = {}; // oid -> Konfiguration
        this.timers = {}; // oid -> Verzögerungs-Timer
        this.meta = {}; // oid -> { name, room, func }
        this.values = {}; // oid -> letzter Wert (für Platzhalter im Meldetext)
        this.refSubscribed = {};
        this.saveTimer = null;
        this.on('ready', () => this.onReady());
        this.on('stateChange', (id, state) => this.onStateChange(id, state));
        this.on('objectChange', (id, obj) => this.onObjectChange(id, obj));
        this.on('message', obj => this.onMessage(obj));
        this.on('unload', cb => this.onUnload(cb));
        this.lastSaved = null;
        this.showHistory = false;
    }

    async onReady() {
        await this.setObjectNotExistsAsync('data', {
            type: 'meta',
            common: { name: 'Daten (Historie)', type: 'meta.user' },
            native: {},
        });
        this.records = await this.loadRecords();

        // Alle Objekte mit aktivierter Custom-Konfiguration einlesen
        const view = await this.getObjectViewAsync('system', 'custom', {});
        for (const row of (view && view.rows) || []) {
            this.applyCustom(row.id, row.value && row.value[this.namespace]);
        }
        for (const oid of Object.keys(this.watched)) {
            await this.loadMeta(oid);
        }
        this.subscribeForeignObjects('*');
        this.subscribeStates('alarms.ack');
        this.subscribeStates('alarms.ackAll');
        this.subscribeStates('alarms.clearHistory');
        this.subscribeStates('alarms.toggleView');
        this.subscribeStates('alarms.showHistory');
        const sh = await this.getStateAsync('alarms.showHistory');
        this.showHistory = !!(sh && sh.val);

        // Anfangszustand auswerten
        for (const oid of Object.keys(this.watched)) {
            const s = await this.getForeignStateAsync(oid);
            if (s) {
                this.evaluate(oid, s.val, true);
            }
        }
        this.publish();
        this.log.info(`${Object.keys(this.watched).length} Datenpunkte werden überwacht`);
    }

    // Datenformat: { version: 1, records: [...] }; ältere Formate werden migriert.
    migrate(data) {
        if (Array.isArray(data)) {
            data = { version: 1, records: data }; // Format 0: reine Liste
        }
        if (!data || !Array.isArray(data.records)) {
            throw new Error('ungültiges Format');
        }
        // künftige Migrationen hier: if (data.version < 2) { ...; data.version = 2; }
        return data.records;
    }

    async loadRecords() {
        const sources = [
            async () => (await this.readFileAsync(`${this.namespace}.data`, 'history.json')).file,
            async () => (await this.readFileAsync(`${this.namespace}.data`, 'history.bak.json')).file,
            async () => (await this.getStateAsync('alarms.history')).val,
        ];
        for (const src of sources) {
            try {
                const raw = await src();
                return this.migrate(JSON.parse(raw.toString()));
            } catch (e) {
                this.log.debug(`Historienquelle nicht lesbar: ${e.message}`);
            }
        }
        return [];
    }

    async saveRecords() {
        const json = JSON.stringify({ version: 1, records: this.records });
        try {
            if (this.lastSaved) {
                await this.writeFileAsync(`${this.namespace}.data`, 'history.bak.json', this.lastSaved);
            }
            await this.writeFileAsync(`${this.namespace}.data`, 'history.json', json);
            this.lastSaved = json;
        } catch (e) {
            this.log.warn(`Historie konnte nicht in Datei gespeichert werden: ${e.message}`);
        }
        this.setState('alarms.history', { val: JSON.stringify(this.records), ack: true });
    }

    pickName(n, fallback) {
        if (n && typeof n === 'object') {
            n = n.de || n.en || Object.values(n)[0];
        }
        return n ? String(n) : fallback;
    }

    // Name des Datenpunkts sowie Raum und Funktion aus den ioBroker-Aufzählungen
    async loadMeta(oid) {
        const obj = await this.getForeignObjectAsync(oid);
        const find = async prefix => {
            const names = [];
            const res = await this.getObjectViewAsync('system', 'enum', {
                startkey: `${prefix}.`,
                endkey: `${prefix}.\u9999`,
            });
            for (const row of (res && res.rows) || []) {
                const members = (row.value && row.value.common && row.value.common.members) || [];
                if (members.some(m => oid === m || oid.startsWith(`${m}.`))) {
                    names.push(this.pickName(row.value.common.name, row.id.split('.').pop()));
                }
            }
            return names.join(', ');
        };
        this.meta[oid] = {
            name: this.pickName(obj && obj.common && obj.common.name, oid),
            room: await find('enum.rooms'),
            func: await find('enum.functions'),
        };
        await this.loadRefs(oid);
    }

    // Platzhalter im Meldetext: {datenpunkt.id} oder {datenpunkt.id:2} (2 Nachkommastellen)
    refs(text) {
        const out = [];
        String(text || '').replace(/\{([A-Za-z0-9_.\-]+)(?::(\d+))?\}/g, (m, oid) => out.push(oid));
        return out;
    }

    formatValue(v, decimals) {
        if (v === undefined || v === null) {
            return '?';
        }
        if (typeof v === 'number') {
            const t = decimals === undefined ? String(Math.round(v * 1e6) / 1e6) : v.toFixed(Number(decimals));
            return t.replace('.', ',');
        }
        return String(v);
    }

    fillText(text) {
        return String(text).replace(/\{([A-Za-z0-9_.\-]+)(?::(\d+))?\}/g, (m, oid, dec) =>
            this.formatValue(this.values[oid], dec),
        );
    }

    async loadRefs(oid) {
        for (const ref of this.refs(this.watched[oid] && this.watched[oid].text)) {
            if (!this.refSubscribed[ref]) {
                this.refSubscribed[ref] = true;
                this.subscribeForeignStates(ref);
            }
            const st = await this.getForeignStateAsync(ref);
            this.values[ref] = st ? st.val : undefined;
        }
    }

    applyCustom(oid, cfg) {
        if (cfg && cfg.enabled) {
            if (!this.watched[oid]) {
                this.subscribeForeignStates(oid);
            }
            this.watched[oid] = cfg;
        } else if (this.watched[oid]) {
            delete this.watched[oid];
            this.unsubscribeForeignStates(oid);
            clearTimeout(this.timers[oid]);
            delete this.timers[oid];
        }
    }

    async onObjectChange(id, obj) {
        if (id.startsWith(`${this.namespace}.`)) {
            return;
        }
        if (id.startsWith('enum.rooms.') || id.startsWith('enum.functions.')) {
            for (const oid of Object.keys(this.watched)) {
                await this.loadMeta(oid);
            }
            return;
        }
        const cfg = obj && obj.common && obj.common.custom && obj.common.custom[this.namespace];
        const wasWatched = !!this.watched[id];
        this.applyCustom(id, cfg);
        if (this.watched[id]) {
            await this.loadMeta(id);
        }
        if (this.watched[id] && !wasWatched) {
            const s = await this.getForeignStateAsync(id);
            if (s) {
                this.evaluate(id, s.val, true);
                this.publish();
            }
        }
    }

    onStateChange(id, state) {
        if (!state) {
            return;
        }
        if (id === `${this.namespace}.alarms.ack`) {
            if (!state.ack && state.val) {
                this.acknowledge(String(state.val));
                this.setState('alarms.ack', { val: '', ack: true });
            }
            return;
        }
        if (id === `${this.namespace}.alarms.ackAll`) {
            if (!state.ack) {
                this.acknowledge(null);
            }
            return;
        }
        if (id === `${this.namespace}.alarms.toggleView`) {
            if (!state.ack) {
                this.setShowHistory(!this.showHistory);
            }
            return;
        }
        if (id === `${this.namespace}.alarms.showHistory`) {
            if (!state.ack) {
                this.setShowHistory(!!state.val);
            }
            return;
        }
        if (id === `${this.namespace}.alarms.clearHistory`) {
            if (!state.ack) {
                this.records = this.records.filter(r => !this.isDone(r));
                this.publish();
            }
            return;
        }
        if (this.refSubscribed[id] || this.watched[id]) {
            this.values[id] = state.val;
        }
        if (this.watched[id]) {
            this.evaluate(id, state.val, false);
            this.publish();
        }
    }

    // ---- Auswertung -------------------------------------------------------

    isTrue(v) {
        if (typeof v === 'string') {
            const s = v.trim().toLowerCase();
            return !(s === '' || s === 'false' || s === '0' || s === 'off');
        }
        return !!v;
    }

    conditionMet(cfg, v) {
        const cond = cfg.condition || 'true';
        if (cond === 'true') {
            return this.isTrue(v);
        }
        if (cond === 'false') {
            return !this.isTrue(v);
        }
        const lim = String(cfg.limit === undefined ? '' : cfg.limit).replace(',', '.');
        const nv = Number(typeof v === 'string' ? v.replace(',', '.') : v);
        const nl = Number(lim);
        const numeric = lim !== '' && !isNaN(nv) && !isNaN(nl) && v !== null && v !== '';
        switch (cond) {
            case 'gt': return numeric && nv > nl;
            case 'lt': return numeric && nv < nl;
            case 'eq': return numeric ? nv === nl : String(v) === String(cfg.limit);
            case 'ne': return numeric ? nv !== nl : String(v) !== String(cfg.limit);
            default: return false;
        }
    }

    activeRecord(oid) {
        return this.records.find(r => r.oid === oid && !r.gone);
    }

    evaluate(oid, value, initial) {
        const cfg = this.watched[oid];
        if (!cfg) {
            return;
        }
        const met = this.conditionMet(cfg, value);
        const active = this.activeRecord(oid);
        if (met) {
            if (active || this.timers[oid]) {
                return;
            }
            const delay = Number(cfg.delay) || 0;
            if (delay > 0 && !initial) {
                this.timers[oid] = setTimeout(async () => {
                    delete this.timers[oid];
                    const s = await this.getForeignStateAsync(oid);
                    if (s && this.watched[oid] && this.conditionMet(this.watched[oid], s.val)) {
                        this.createRecord(oid);
                        this.publish();
                    }
                }, delay * 1000);
            } else {
                this.createRecord(oid);
            }
        } else {
            if (this.timers[oid]) {
                clearTimeout(this.timers[oid]);
                delete this.timers[oid];
            }
            if (active) {
                active.gone = Date.now();
            }
        }
    }

    getClass(id) {
        const classes = this.config.classes || [];
        return classes.find(c => c.id === id) || classes[0] || { id: 'x', name: 'Meldung', color: '#e53935', needsAck: true };
    }

    createRecord(oid) {
        const cfg = this.watched[oid];
        const cls = this.getClass(cfg.class);
        const now = Date.now();
        const meta = this.meta[oid] || {};
        this.records.unshift({
            id: `${now.toString(36)}${Math.random().toString(36).slice(2, 5)}`,
            oid,
            // Platzhalterwerte werden beim Auslösen festgehalten
            text: cfg.text && String(cfg.text).trim() ? this.fillText(String(cfg.text).trim()) : meta.name || oid,
            room: meta.room || '',
            func: meta.func || '',
            cls: cls.id,
            className: cls.name,
            color: cls.color,
            needsAck: cls.needsAck !== false,
            come: now,
            gone: 0,
            ack: cls.needsAck === false ? now : 0,
        });
        const max = Number(this.config.maxHistory) || 1000;
        while (this.records.length > max) {
            // älteste erledigte Meldung entfernen
            let idx = -1;
            for (let i = this.records.length - 1; i >= 0; i--) {
                if (this.isDone(this.records[i])) {
                    idx = i;
                    break;
                }
            }
            this.records.splice(idx >= 0 ? idx : this.records.length - 1, 1);
        }
    }

    isDone(r) {
        return !!r.gone && !!r.ack;
    }

    acknowledge(id) {
        const now = Date.now();
        for (const r of this.records) {
            if (!r.ack && (id === null || r.id === id)) {
                r.ack = now;
            }
        }
        this.publish();
    }

    setShowHistory(on) {
        this.showHistory = !!on;
        this.setState('alarms.showHistory', { val: this.showHistory, ack: true });
        this.publish();
    }

    // ---- Ausgabe ------------------------------------------------------------

    publish() {
        const active = this.records.filter(r => !this.isDone(r));
        const unack = active.filter(r => !r.ack);
        const open = active.filter(r => !r.gone);
        this.setState('alarms.active', { val: JSON.stringify(active), ack: true });
        this.setState('alarms.count', { val: active.length, ack: true });
        this.setState('alarms.unackCount', { val: unack.length, ack: true });
        this.setState('alarms.anyActive', { val: open.length > 0, ack: true });
        this.setState('alarms.anyUnacked', { val: unack.length > 0, ack: true });
        this.setState('alarms.html', {
            val: renderHtml(active, { ns: this.namespace, ackButtons: true }),
            ack: true,
        });
        this.setState('alarms.htmlHistory', {
            val: renderHtml(this.records, { ns: this.namespace, ackButtons: false }),
            ack: true,
        });
        const activeHtml = renderHtml(active, { ns: this.namespace, ackButtons: true });
        const histHtml = renderHtml(this.records, { ns: this.namespace, ackButtons: false });
        this.setState('alarms.view', { val: this.showHistory ? histHtml : activeHtml, ack: true });
        this.setState('alarms.viewCompact', {
            val: renderCompact(active, { ns: this.namespace, limit: Number(this.config.compactRows) || 4 }),
            ack: true,
        });
        this.setState('alarms.popup', {
            val: renderPopup(this.showHistory ? histHtml : activeHtml, { ns: this.namespace, showHistory: this.showHistory }),
            ack: true,
        });
        this.setState('alarms.viewButton', {
            val: `<button style="width:100%;height:100%;font:bold 15px sans-serif;cursor:pointer" onclick="vis.setValue('${this.namespace}.alarms.toggleView', true)">${
                this.showHistory ? 'Aktuelle Meldungen anzeigen' : 'Historie anzeigen'
            }</button>`,
            ack: true,
        });
        clearTimeout(this.saveTimer);
        this.saveTimer = setTimeout(() => this.saveRecords(), 1000);
    }

    onMessage(obj) {
        if (obj && obj.command === 'getClasses') {
            const list = (this.config.classes || []).map(c => ({ value: c.id, label: c.name }));
            this.sendTo(obj.from, obj.command, list, obj.callback);
        }
    }

    async onUnload(callback) {
        try {
            Object.values(this.timers).forEach(t => clearTimeout(t));
            clearTimeout(this.saveTimer);
            await this.saveRecords();
        } finally {
            callback();
        }
    }
}

if (require.main !== module) {
    module.exports = options => new Stoermeldung(options);
} else {
    new Stoermeldung();
}
