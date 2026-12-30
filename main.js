'use strict';

const utils = require('@iobroker/adapter-core');
const { renderHtml, renderCompact, renderPopup, renderFilterBar } = require('./lib/render');
const { addFireClass, currentList, instanceOf, recentList, resetTargets, telegramLinks, telegramWait } = require('./lib/alarms');

// Mit "Nur wenn" wird mindestens so viele Sekunden gewartet: Freigabe und Meldebit wechseln in der S7 zusammen,
// kommen aber nicht gleichzeitig in ioBroker an.
const ONLY_IF_DELAY = 3;
/** Telegram: so lange auf die Bestätigung warten, danach in wachsendem Abstand wiederholen, höchstens einen Tag lang (ms) */
const TG = { answer: 30000, retryMin: 15000, retryMax: 300000, maxAge: 24 * 3600000 };

const isEmpty = v => v === null || v === undefined;

class Stoermeldung extends utils.Adapter {
    constructor(options) {
        super({ ...options, name: 'stoermeldung' });
        this.records = []; // Historie, neueste zuerst
        this.watched = {}; // oid -> Konfiguration
        this.timers = {}; // oid -> Verzögerungs-Timer
        this.meta = {}; // oid -> { name, room, func }
        this.values = {}; // oid -> letzter Wert (für Zusatzwerte im Meldetext)
        this.extraInfo = {}; // oid -> { states, unit }
        this.refSubscribed = {};
        this.lastToggle = {}; // oid -> letzter Wert des Toggle-Bits
        this.filter = { cls: '', room: '', period: 'all' };
        this.saveTimer = null;
        this.links = {}; // Instanz -> { oid, seconds }: Telegram nur bei Verbindung
        this.conns = {}; // Verbindungs-Datenpunkt -> { up, since }
        this.pendingTimer = null;
        this.direct = {}; // oid -> true: Alarm kam bei stehender Verbindung, Telegram wartet nicht mehr
        this.outTimer = null; // nächster Versuch für nicht bestätigte Telegram-Nachrichten
        this.tg = { ...TG };
        this.outDelay = this.tg.retryMin;
        this.outBusy = {}; // "Meldung|Empfänger" -> Nachricht ist unterwegs
        this.dirty = false; // Meldungen haben sich seit der letzten Ausgabe geändert
        this.unsaved = false; // ... seit dem letzten Speichern
        this.dayTimer = null;
        this.resetTimers = {}; // Quittier-Datenpunkt -> Timer zum Zurücksetzen
        this.on('ready', () => this.onReady());
        this.on('stateChange', (id, state) => this.onStateChange(id, state));
        this.on('objectChange', (id, obj) => this.onObjectChange(id, obj));
        this.on('message', obj => this.onMessage(obj));
        this.on('unload', cb => this.onUnload(cb));
        this.lastSaved = null;
        this.showHistory = false;
    }

    async onReady() {
        await this.updateInstance();
        await this.setObjectNotExistsAsync('data', {
            type: 'meta',
            common: { name: 'Daten (Historie)', type: 'meta.user' },
            native: {},
        });
        this.records = await this.loadRecords();

        await this.loadLinks();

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
        this.subscribeStates('alarms.filterClass');
        this.subscribeStates('alarms.filterRoom');
        this.subscribeStates('alarms.filterPeriod');
        for (const [k, id] of [['cls', 'filterClass'], ['room', 'filterRoom'], ['period', 'filterPeriod']]) {
            const f = await this.getStateAsync(`alarms.${id}`);
            if (f && f.val) {
                this.filter[k] = String(f.val);
            }
        }
        const sh = await this.getStateAsync('alarms.showHistory');
        this.showHistory = !!(sh && sh.val);

        // Anfangszustand auswerten
        for (const oid of Object.keys(this.watched)) {
            const s = await this.getForeignStateAsync(oid);
            if (s) {
                if (!isEmpty(s.val)) {
                    this.values[oid] = s.val;
                    this.evaluate(oid, s.val, true);
                }
            } else if (!(await this.getForeignObjectAsync(oid))) {
                this.closeRecord(oid); // Datenpunkt gibt es nicht mehr
            }
        }
        // Meldungen von nicht mehr überwachten Datenpunkten beenden, sonst blieben sie für immer aktiv
        for (const rec of this.records) {
            if (!rec.gone && !this.watched[rec.oid]) {
                this.closeRecord(rec.oid);
            }
        }
        this.sendPending();
        this.touch();
        this.publish();
        this.sendOpen();
        // Der Zeitraum "Heute" im Verlauf ändert sich auch ohne neue Meldung
        this.dayTimer = setInterval(() => this.filter.period !== 'all' && this.publish(), 600000);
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
        this.unsaved = false;
        const json = JSON.stringify({ version: 1, records: this.records });
        try {
            if (this.lastSaved) {
                await this.writeFileAsync(`${this.namespace}.data`, 'history.bak.json', this.lastSaved);
            }
            await this.writeFileAsync(`${this.namespace}.data`, 'history.json', json);
            this.lastSaved = json;
        } catch (e) {
            this.unsaved = true; // beim nächsten Mal wieder versuchen
            this.log.warn(`Historie konnte nicht in Datei gespeichert werden: ${e.message}`);
        }
        this.setState('alarms.history', { val: JSON.stringify(this.records), ack: true });
    }

    // Eigenes Instanzobjekt einmalig nachziehen (startet die Instanz neu):
    // - Admin nimmt adminTab.link wörtlich als Pfad ab der Admin-Wurzel, ein alter Rest ("tab.html") führt zum 404
    // - ab 0.5.0 gibt es die Klasse "Feuer"; Bestandsinstallationen haben ihre eigene Klassenliste, dort wird sie ergänzt
    async updateInstance() {
        const id = `system.adapter.${this.namespace}`;
        const want = `adapter/${this.name}/tab.html`;
        try {
            const obj = await this.getForeignObjectAsync(id);
            if (!obj) {
                return;
            }
            let changed = false;
            const tab = obj.common && obj.common.adminTab;
            if (tab && tab.link !== want) {
                this.log.info(`Admin-Seite: Link "${tab.link}" wird auf "${want}" korrigiert`);
                tab.link = want;
                changed = true;
            }
            const native = addFireClass(obj.native);
            if (native) {
                this.log.info('Meldeklasse "Feuer" ergänzt');
                obj.native = native;
                this.config.classes = native.classes; // gilt sofort, auch vor dem Neustart
                changed = true;
            }
            if (changed) {
                await this.setForeignObjectAsync(id, obj);
            }
        } catch (e) {
            this.log.warn(`Instanzobjekt konnte nicht geprüft werden: ${e.message}`);
        }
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

    // Zusatzwerte {1} und {2} (Datenpunkt im Zahnrad gewählt). Alte Schreibweise {datenpunkt.id} bleibt lesbar.
    refs(oid) {
        const cfg = this.watched[oid] || {};
        const out = [cfg.v1Oid, cfg.v2Oid, cfg.onlyOid].filter(Boolean);
        String(cfg.text || '').replace(/\{([A-Za-z0-9_.\-]+)(?::(\d+))?\}/g, (m, ref) => {
            if (ref !== '1' && ref !== '2') {
                out.push(ref);
            }
        });
        return out;
    }

    // Text/Zahl eines Datenpunktwerts: Zustandstexte aus common.states, sonst Rohwert
    formatExtra(ref, unit, decimals) {
        const v = this.values[ref];
        if (v === undefined || v === null) {
            return '?';
        }
        const info = this.extraInfo[ref] || {};
        const st = info.states;
        if (st && !Array.isArray(st) && typeof st === 'object' && st[String(v)] !== undefined) {
            return String(st[String(v)]);
        }
        if (Array.isArray(st) && st[Number(v)] !== undefined) {
            return String(st[Number(v)]);
        }
        let t;
        if (typeof v === 'number') {
            const d = decimals === undefined || decimals === '' || decimals === null ? undefined : Number(decimals);
            t = (d === undefined ? String(Math.round(v * 1e6) / 1e6) : v.toFixed(d)).replace('.', ',');
        } else {
            t = String(v);
        }
        const u = unit !== undefined && unit !== null && String(unit) !== '' ? String(unit) : info.unit || '';
        return u ? `${t} ${u}` : t;
    }

    extraValues(oid) {
        const cfg = this.watched[oid] || {};
        const out = [];
        if (cfg.v1Oid) {
            out.push(this.formatExtra(cfg.v1Oid, cfg.v1Unit, cfg.v1Dec));
        }
        if (cfg.v2Oid) {
            out.push(this.formatExtra(cfg.v2Oid, cfg.v2Unit, cfg.v2Dec));
        }
        return out;
    }

    fillText(oid, text) {
        const cfg = this.watched[oid] || {};
        return String(text).replace(/\{([A-Za-z0-9_.\-]+)(?::(\d+))?\}/g, (m, ref, dec) => {
            if (ref === '1') {
                return cfg.v1Oid ? this.formatExtra(cfg.v1Oid, cfg.v1Unit, cfg.v1Dec) : '?';
            }
            if (ref === '2') {
                return cfg.v2Oid ? this.formatExtra(cfg.v2Oid, cfg.v2Unit, cfg.v2Dec) : '?';
            }
            return this.formatExtra(ref, '', dec); // 0.1.9-Schreibweise
        });
    }

    async loadRefs(oid) {
        for (const ref of this.refs(oid)) {
            if (!this.refSubscribed[ref]) {
                this.refSubscribed[ref] = true;
                this.subscribeForeignStates(ref);
            }
            const st = await this.getForeignStateAsync(ref);
            if (st && !isEmpty(st.val)) {
                this.values[ref] = st.val;
            }
            const obj = await this.getForeignObjectAsync(ref);
            this.extraInfo[ref] = { states: obj && obj.common && obj.common.states, unit: obj && obj.common && obj.common.unit };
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
            if (!this.refSubscribed[oid] && !this.conns[oid]) {
                this.unsubscribeForeignStates(oid);
            }
            clearTimeout(this.timers[oid]);
            delete this.timers[oid];
            this.closeRecord(oid);
        }
    }

    closeRecord(oid) {
        const rec = this.activeRecord(oid);
        if (rec) {
            this.markGone(rec);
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
        const before = JSON.stringify(this.watched[id]);
        this.applyCustom(id, cfg);
        if (this.watched[id]) {
            await this.loadMeta(id);
        } else if (wasWatched) {
            this.publishChanges();
        }
        if (this.watched[id] && !wasWatched) {
            const s = await this.getForeignStateAsync(id);
            if (s && !isEmpty(s.val)) {
                this.values[id] = s.val;
                this.evaluate(id, s.val, true);
            }
            this.publishChanges();
        } else if (this.watched[id] && JSON.stringify(this.watched[id]) !== before) {
            await this.reevaluate(id); // geänderte Einstellungen gelten sofort
        }
    }

    // Mit dem aktuellen Wert neu auswerten (Einstellung oder "Nur wenn" hat sich geändert)
    async reevaluate(oid) {
        const s = await this.getForeignStateAsync(oid);
        const val = s && !isEmpty(s.val) ? s.val : this.values[oid];
        if (!isEmpty(val) && this.watched[oid]) {
            this.evaluate(oid, val, this.watched[oid].condition === 'toggle');
            this.publishChanges();
        }
    }

    onStateChange(id, state) {
        if (!state) {
            return;
        }
        if (id === `${this.namespace}.alarms.ack`) {
            if (!state.ack && state.val) {
                this.acknowledge();
                this.setState('alarms.ack', { val: '', ack: true });
            }
            return;
        }
        if (id === `${this.namespace}.alarms.ackAll`) {
            if (!state.ack) {
                this.acknowledge();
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
        for (const [k, sid] of [['cls', 'filterClass'], ['room', 'filterRoom'], ['period', 'filterPeriod']]) {
            if (id === `${this.namespace}.alarms.${sid}`) {
                if (!state.ack) {
                    this.filter[k] = String(state.val || (k === 'period' ? 'all' : ''));
                    this.setState(`alarms.${sid}`, { val: this.filter[k], ack: true });
                    this.publish();
                }
                return;
            }
        }
        if (id === `${this.namespace}.alarms.clearHistory`) {
            if (!state.ack) {
                this.records = this.records.filter(r => !this.isDone(r));
                this.touch();
                this.publish();
            }
            return;
        }
        if (this.conns[id]) {
            this.onConnection(id, state);
        }
        // Ein leerer Wert (z. B. kurz nach dem Wiederverbinden) ist keine Aussage: der letzte gilt weiter.
        // Sonst würde aus "nicht lesbar" ein "nicht OK" und damit ein falscher Feueralarm.
        if (isEmpty(state.val)) {
            return;
        }
        if (this.refSubscribed[id] || this.watched[id]) {
            const old = this.values[id];
            this.values[id] = state.val;
            // "noch kein Wert" gilt bei "Nur wenn" als erlaubt, deshalb zählt auch der erste Wert als Wechsel
            if (this.refSubscribed[id] && (isEmpty(old) || this.isTrue(old) !== this.isTrue(state.val))) {
                for (const oid of Object.keys(this.watched)) {
                    if (oid !== id && this.watched[oid].onlyOid === id) {
                        this.reevaluate(oid).catch(e => this.log.warn(`${oid}: ${e.message}`));
                    }
                }
            }
        }
        if (this.watched[id]) {
            this.evaluate(id, state.val, false);
            this.publishChanges();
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

    // "Nur wenn": Meldung nur, wenn der angegebene Datenpunkt true ist. Fehlt sein Wert, wird gemeldet.
    allowed(cfg) {
        const v = cfg.onlyOid ? this.values[cfg.onlyOid] : undefined;
        return v === undefined || v === null || this.isTrue(v);
    }

    activeRecord(oid) {
        return this.records.find(r => r.oid === oid && !r.gone);
    }

    markGone(rec) {
        rec.gone = Date.now();
        delete rec.telegramPending;
        this.touch();
        const vals = this.extraValues(rec.oid);
        if (vals.length) {
            rec.valuesGone = vals;
        }
    }

    evaluate(oid, value, initial) {
        const cfg = this.watched[oid];
        if (!cfg) {
            return;
        }
        if (!this.allowed(cfg)) {
            clearTimeout(this.timers[oid]);
            delete this.timers[oid];
            this.closeRecord(oid);
            return;
        }
        if (cfg.condition === 'toggle') {
            return this.evaluateToggle(oid, value, initial);
        }
        const active = this.activeRecord(oid);
        const cond = cfg.condition || 'true';
        const hyst = cfg.hyst === undefined || cfg.hyst === null ? '' : String(cfg.hyst).replace(',', '.');
        if (active && hyst !== '' && (cond === 'gt' || cond === 'lt') && !isNaN(Number(hyst))) {
            // Hysterese: die Meldung geht erst bei "Geht bei"
            const nv = Number(typeof value === 'string' ? value.replace(',', '.') : value);
            const cleared = cond === 'gt' ? nv <= Number(hyst) : nv >= Number(hyst);
            if (!cleared) {
                return;
            }
            this.markGone(active);
            return;
        }
        const met = this.conditionMet(cfg, value);
        if (met) {
            if (active || this.timers[oid]) {
                return;
            }
            const delay = Math.max(Number(cfg.delay) || 0, cfg.onlyOid ? ONLY_IF_DELAY : 0);
            if (delay > 0 && !initial) {
                // Kam der Alarm über eine stehende Verbindung, ist er echt, auch wenn sie gleich danach abbricht
                this.direct[oid] = this.linkWait(oid) === 0;
                this.timers[oid] = setTimeout(() => {
                    delete this.timers[oid];
                    const now = this.watched[oid];
                    // this.values hält den letzten gültigen Wert
                    if (now && !this.activeRecord(oid) && this.allowed(now) && this.conditionMet(now, this.values[oid])) {
                        this.createRecord(oid);
                        this.publishChanges();
                    }
                    delete this.direct[oid];
                }, delay * 1000);
            } else {
                delete this.direct[oid];
                this.createRecord(oid);
            }
        } else {
            if (this.timers[oid]) {
                clearTimeout(this.timers[oid]);
                delete this.timers[oid];
            }
            if (active) {
                this.markGone(active);
            }
        }
    }

    // Verbindungsüberwachung: das Bit muss regelmäßig wechseln, sonst kommt die Störung
    evaluateToggle(oid, value, initial) {
        const cfg = this.watched[oid];
        if (!initial && this.lastToggle[oid] === value) {
            return; // kein Wechsel
        }
        this.lastToggle[oid] = value;
        const active = this.activeRecord(oid);
        if (active && !initial) {
            this.markGone(active); // Bit wechselt wieder = Verbindung wieder da
        }
        clearTimeout(this.timers[oid]);
        const secs = Number(cfg.toggleTimeout) > 0 ? Number(cfg.toggleTimeout) : 10;
        this.timers[oid] = setTimeout(() => {
            delete this.timers[oid];
            if (this.watched[oid] && !this.activeRecord(oid)) {
                this.createRecord(oid);
                this.publishChanges();
            }
        }, secs * 1000);
    }

    getClass(id) {
        const classes = this.config.classes || [];
        return classes.find(c => c.id === id) || classes[0] || { id: 'x', name: 'Meldung', color: '#e53935' };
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
            text: cfg.text && String(cfg.text).trim() ? this.fillText(oid, String(cfg.text).trim()) : meta.name || oid,
            valuesCome: this.extraValues(oid),
            room: meta.room || '',
            func: meta.func || '',
            cls: cls.id,
            className: cls.name,
            color: cls.color,
            come: now,
            gone: 0,
        });
        this.touch();
        this.notifyTelegram(this.records[0], cfg, cls);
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

    // Telegram nur beim Kommen: je Klasse, je Datenpunkt "wie Klasse" / "immer" / "nie"
    notifyTelegram(rec, cfg, cls) {
        const mode = cfg.telegram || 'class';
        if (mode === 'never' || (mode === 'class' && !cls.telegram)) {
            return;
        }
        // Ohne (frische) Verbindung warten. Die Verbindungsüberwachung selbst meldet immer sofort.
        if (cfg.condition !== 'toggle' && !this.direct[rec.oid] && this.linkWait(rec.oid) > 0) {
            this.log.info(`Telegram wartet auf die Verbindung (${this.links[instanceOf(rec.oid)].oid}): ${rec.text}`);
            rec.telegramPending = true;
            this.sendPending();
            return;
        }
        // Empfänger je Klasse (Chat-IDs von Personen und Gruppen); ohne Auswahl ('') geht die Nachricht an alle
        let to = cls.recipients;
        if (typeof to === 'string') {
            to = to.split(/[,;\s]+/);
        }
        to = (Array.isArray(to) ? to : []).map(x => String(x).trim()).filter(Boolean);
        rec.telegramOpen = to.length ? to : ['']; // bleibt stehen, bis die Telegram-Instanz bestätigt
        this.touch();
        this.sendOpen();
    }

    telegramText(rec) {
        const where = [rec.room, rec.func].filter(Boolean).join(' / ');
        const text = `${rec.className}: ${rec.text}${where ? ` (${where})` : ''}`;
        if (Date.now() - rec.come < 60000) {
            return text;
        }
        const time = ts => new Date(ts).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
        return `${text}\nVerspätet gesendet, gekommen ${time(rec.come)}${rec.gone ? `, gegangen ${time(rec.gone)}` : ', steht noch an'}`;
    }

    /**
     * Nicht bestätigte Telegram-Nachrichten senden. Läuft die Instanz nicht oder bestätigt sie nicht, wird
     * wiederholt, auch nach einem Neustart des Adapters. Dass Telegram selbst nicht erreichbar ist, fängt der
     * Telegram-Adapter ab (eigene Warteschlange). Lieber einmal doppelt als gar nicht.
     */
    sendOpen() {
        this.trySendOpen().catch(e => {
            this.log.warn(`Telegram konnte nicht gesendet werden: ${e.message}`);
            this.retryOpen();
        });
    }

    async trySendOpen() {
        const inst = this.config.telegramInstance || 'telegram.0';
        const open = [];
        for (const rec of this.records) {
            if (!rec.telegramOpen) {
                continue;
            }
            if (Date.now() - rec.come > this.tg.maxAge) {
                this.log.warn(`Telegram nach einem Tag aufgegeben: ${rec.text}`);
                delete rec.telegramOpen;
                this.touch();
                continue;
            }
            for (const chatId of rec.telegramOpen) {
                if (!this.outBusy[`${rec.id}|${chatId}`]) {
                    open.push({ rec, chatId, key: `${rec.id}|${chatId}` });
                }
            }
        }
        if (!open.length) {
            this.publishChanges();
            return;
        }
        open.forEach(o => (this.outBusy[o.key] = true));
        let alive;
        try {
            alive = await this.getForeignStateAsync(`system.adapter.${inst}.alive`);
        } catch (e) {
            open.forEach(o => delete this.outBusy[o.key]);
            throw e;
        }
        if (!alive || !alive.val) {
            // an eine gestoppte Instanz gesendet, ginge die Nachricht verloren
            open.forEach(o => delete this.outBusy[o.key]);
            this.retryOpen(`${inst} läuft nicht`);
            return;
        }
        for (const { rec, chatId, key } of open) {
            let answered = false;
            const done = ok => {
                if (answered) {
                    return;
                }
                answered = true;
                clearTimeout(timer);
                delete this.outBusy[key];
                if (!ok) {
                    this.retryOpen(`${inst} hat nicht bestätigt`);
                    return;
                }
                this.outDelay = this.tg.retryMin;
                const rest = (rec.telegramOpen || []).filter(c => c !== chatId);
                if (rest.length) {
                    rec.telegramOpen = rest;
                } else {
                    delete rec.telegramOpen;
                }
                this.touch();
                this.publishChanges();
            };
            const timer = setTimeout(() => done(false), this.tg.answer);
            // Antwort der Telegram-Instanz: Anzahl der Empfänger, an die sie die Nachricht übernommen hat
            this.sendTo(inst, 'send', { text: this.telegramText(rec), ...(chatId ? { chatId } : {}) }, res => done(Number(res) > 0));
        }
    }

    retryOpen(reason) {
        if (this.outTimer || this.stopping) {
            return;
        }
        if (reason) {
            this.log[this.outDelay === this.tg.retryMin ? 'warn' : 'debug'](`Telegram: ${reason}, neuer Versuch in ${this.outDelay / 1000} s`);
        }
        this.outTimer = setTimeout(() => {
            this.outTimer = null;
            this.sendOpen();
        }, this.outDelay);
        this.outDelay = Math.min(this.tg.retryMax, this.outDelay * 2);
    }

    // ---- Telegram nur bei Verbindung ----

    // Wartezeit in ms, bis für diesen Datenpunkt gesendet werden darf. Die Zustände der Verbindung selbst
    // (z. B. opcua-struct.0.info.invalid) warten nie, sonst käme die Meldung über den Ausfall erst nach dem Ausfall.
    linkWait(oid) {
        const inst = instanceOf(oid);
        const link = oid.startsWith(`${inst}.info.`) ? undefined : this.links[inst];
        return telegramWait(link, link && this.conns[link.oid], Date.now());
    }

    async loadLinks() {
        this.links = telegramLinks(this.config.telegramLinks);
        for (const { oid } of Object.values(this.links)) {
            const s = await this.getForeignStateAsync(oid);
            if (!s) {
                this.log.warn(`Telegram nur bei Verbindung: ${oid} hat keinen Wert, Telegram wird bis dahin nicht zurückgehalten`);
            }
            this.conns[oid] = s ? { up: this.isTrue(s.val), since: s.lc || 0 } : {};
            this.subscribeForeignStates(oid);
        }
    }

    onConnection(oid, state) {
        const conn = this.conns[oid];
        const up = this.isTrue(state.val);
        if (conn.up === up) {
            return;
        }
        this.conns[oid] = { up, since: Date.now() };
        this.sendPending();
        this.publishChanges();
    }

    // Zurückgehaltene Nachrichten: senden, wenn die Meldung nach der Wartezeit noch ansteht
    sendPending() {
        clearTimeout(this.pendingTimer);
        let next = Infinity;
        for (const rec of this.records) {
            if (rec.gone || !rec.telegramPending) {
                continue;
            }
            const wait = this.linkWait(rec.oid);
            if (wait > 0) {
                next = Math.min(next, wait);
                continue;
            }
            delete rec.telegramPending;
            this.touch();
            const cfg = this.watched[rec.oid];
            if (cfg) {
                this.notifyTelegram(rec, cfg, this.getClass(cfg.class));
            }
        }
        if (next !== Infinity) {
            this.pendingTimer = setTimeout(() => {
                this.sendPending();
                this.publishChanges();
            }, next);
        }
    }

    // Auswahlliste für die Telegram-Empfänger: bekannte Chats (Personen, Gruppen) der Telegram-Instanz
    async getTelegramChats() {
        const inst = this.config.telegramInstance || 'telegram.0';
        const list = new Map();
        const read = async id => {
            try {
                const st = await this.getForeignStateAsync(`${inst}.communicate.${id}`);
                return st && st.val ? JSON.parse(String(st.val)) : {};
            } catch {
                return {};
            }
        };
        const chats = await read('chats');
        for (const [id, c] of Object.entries(chats)) {
            const kind = c.type === 'private' || !c.type ? '' : c.type === 'channel' ? ' (Kanal)' : ' (Gruppe)';
            list.set(String(id), `${c.title || id}${kind}`);
        }
        const users = await read('users');
        for (const [id, u] of Object.entries(users)) {
            if (!list.has(String(id))) {
                list.set(String(id), (u && (u.userName || u.firstName || u.sName)) || String(id));
            }
        }
        return [...list.entries()].map(([value, label]) => ({ value, label }));
    }

    // ---- Admin-Seite "Störmeldungen" (admin/tab.html) ----

    async enumMembers(prefix) {
        const res = await this.getObjectViewAsync('system', 'enum', { startkey: `${prefix}.`, endkey: `${prefix}.\u9999` });
        return ((res && res.rows) || []).map(row => ({
            name: this.pickName(row.value && row.value.common && row.value.common.name, row.id.split('.').pop()),
            members: (row.value && row.value.common && row.value.common.members) || [],
        }));
    }

    // Alle überwachten Datenpunkte mit Name, Raum, Funktion und Zahnrad-Konfiguration
    async getPoints() {
        const view = await this.getObjectViewAsync('system', 'custom', {});
        const rooms = await this.enumMembers('enum.rooms');
        const funcs = await this.enumMembers('enum.functions');
        const where = (list, oid) =>
            list.filter(e => e.members.some(m => oid === m || oid.startsWith(`${m}.`))).map(e => e.name).join(', ');
        const points = [];
        for (const row of (view && view.rows) || []) {
            const cfg = row.value && row.value[this.namespace];
            if (!cfg) {
                continue;
            }
            const obj = await this.getForeignObjectAsync(row.id);
            points.push({
                oid: row.id,
                name: this.pickName(obj && obj.common && obj.common.name, row.id),
                room: where(rooms, row.id),
                func: where(funcs, row.id),
                cfg,
            });
        }
        points.sort((x, y) => x.oid.localeCompare(y.oid));
        return {
            points,
            classes: this.config.classes || [],
            rooms: rooms.map(r => r.name),
            telegramInstance: this.config.telegramInstance || 'telegram.0',
        };
    }

    // Änderungen der Admin-Seite in die Zahnrad-Konfiguration der Datenpunkte schreiben
    async savePoints(data) {
        const errors = [];
        let saved = 0;
        for (const ch of (data && data.changes) || []) {
            const obj = await this.getForeignObjectAsync(ch.oid);
            if (!obj) {
                errors.push(`${ch.oid}: Datenpunkt existiert nicht`);
                continue;
            }
            obj.common.custom = obj.common.custom || {};
            obj.common.custom[this.namespace] = this.rowToCfg(ch.cfg || {});
            await this.setForeignObjectAsync(ch.oid, obj);
            saved++;
        }
        for (const oid of (data && data.removes) || []) {
            const obj = await this.getForeignObjectAsync(oid);
            if (obj && obj.common.custom && obj.common.custom[this.namespace]) {
                delete obj.common.custom[this.namespace];
                await this.setForeignObjectAsync(oid, obj);
                saved++;
            }
        }
        return { saved, errors };
    }

    // Datenpunkt-Auswahl (Ordnerbaum): alle States, kurz zwischengespeichert
    async stateIndex() {
        if (this.stateIdx && Date.now() - this.stateIdx.ts < 30000) {
            return this.stateIdx.list;
        }
        const res = await this.getObjectViewAsync('system', 'state', {});
        const list = ((res && res.rows) || []).map(r => ({
            id: r.id,
            name: this.pickName(r.value && r.value.common && r.value.common.name, ''),
        }));
        this.stateIdx = { ts: Date.now(), list };
        return list;
    }

    async browse(prefix) {
        const pre = prefix || '';
        const nodes = new Map();
        for (const st of await this.stateIndex()) {
            if (!st.id.startsWith(pre)) {
                continue;
            }
            const rest = st.id.slice(pre.length);
            const seg = rest.split('.')[0];
            if (!seg) {
                continue;
            }
            const n = nodes.get(seg) || { seg, id: pre + seg, isState: false, hasChildren: false, name: '' };
            if (rest === seg) {
                n.isState = true;
                n.name = st.name;
            } else {
                n.hasChildren = true;
            }
            nodes.set(seg, n);
        }
        return { items: [...nodes.values()].sort((a, b) => a.seg.localeCompare(b.seg, 'de', { numeric: true })) };
    }

    async searchStates(q) {
        const needle = String(q || '').trim().toLowerCase();
        if (needle.length < 2) {
            return { items: [] };
        }
        const items = [];
        for (const st of await this.stateIndex()) {
            if (st.id.toLowerCase().includes(needle) || (st.name && st.name.toLowerCase().includes(needle))) {
                items.push({ id: st.id, name: st.name, isState: true });
                if (items.length >= 300) {
                    break;
                }
            }
        }
        return { items };
    }

    rowToCfg(row) {
        const cfg = {};
        for (const k of ['enabled', 'text', 'class', 'condition', 'limit', 'hyst', 'delay', 'toggleTimeout', 'telegram',
            'onlyOid', 'v1Oid', 'v1Unit', 'v1Dec', 'v2Oid', 'v2Unit', 'v2Dec']) {
            if (row[k] !== undefined && row[k] !== null && row[k] !== '') {
                cfg[k] = row[k];
            }
        }
        cfg.enabled = row.enabled !== false;
        return cfg;
    }

    // Erledigt = gegangen. Ob ein Fehler bis zum Quittieren ansteht, entscheidet die S7, nicht der Adapter.
    isDone(r) {
        return !!r.gone;
    }

    // Quittieren: Quittierbits an die Steuerung schicken. Aktive Meldungen bleiben stehen, bis ihr Datenpunkt geht.
    async acknowledge() {
        const targets = resetTargets(this.config.ackTargets);
        if (!targets.length) {
            this.log.warn('Quittieren: kein Quittier-Datenpunkt eingestellt (Instanz-Einstellungen, Reiter "Quittieren")');
            return;
        }
        for (const t of targets) {
            try {
                await this.setForeignStateAsync(t.oid, { val: true, ack: false });
                if (t.resetMs > 0) {
                    clearTimeout(this.resetTimers[t.oid]);
                    this.resetTimers[t.oid] = setTimeout(() => {
                        delete this.resetTimers[t.oid];
                        this.setForeignState(t.oid, { val: false, ack: false });
                    }, t.resetMs);
                }
            } catch (e) {
                this.log.warn(`Quittieren über ${t.oid} fehlgeschlagen: ${e.message}`);
            }
        }
    }

    filterRecords(list) {
        const f = this.filter;
        let since = 0;
        const now = new Date();
        if (f.period === 'today') {
            since = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
        } else if (f.period === '7') {
            since = Date.now() - 7 * 86400000;
        } else if (f.period === '30') {
            since = Date.now() - 30 * 86400000;
        }
        return list.filter(r => (!f.cls || r.cls === f.cls) && (!f.room || r.room === f.room) && r.come >= since);
    }

    setShowHistory(on) {
        this.showHistory = !!on;
        this.setState('alarms.showHistory', { val: this.showHistory, ack: true });
        this.publish();
    }

    // ---- Ausgabe ------------------------------------------------------------

    // Meldungen haben sich geändert: ausgeben und speichern
    touch() {
        this.dirty = true;
        this.unsaved = true;
    }

    // Nur ausgeben, wenn sich an den Meldungen etwas geändert hat. Ein Toggle-Bit wechselt jede Sekunde,
    // ohne dass es etwas zu zeigen oder zu speichern gibt.
    publishChanges() {
        if (this.dirty) {
            this.publish();
        }
    }

    publish() {
        this.dirty = false;
        const active = this.records.filter(r => !this.isDone(r));
        const classes = this.config.classes || [];
        this.setState('alarms.active', { val: JSON.stringify(currentList(active, classes)), ack: true });
        this.setState('alarms.recent', { val: JSON.stringify(recentList(this.records)), ack: true });
        this.setState('alarms.count', { val: active.length, ack: true });
        this.setState('alarms.unackCount', { val: active.length, ack: true });
        this.setState('alarms.anyActive', { val: active.length > 0, ack: true });
        this.setState('alarms.anyUnacked', { val: active.length > 0, ack: true });
        this.setState('alarms.html', {
            val: renderHtml(active, { current: true }),
            ack: true,
        });
        this.setState('alarms.htmlHistory', {
            val: renderHtml(this.records),
            ack: true,
        });
        const activeHtml = renderHtml(active, { current: true });
        const filtered = this.filterRecords(this.records);
        const histHtml = renderFilterBar(this.records, this.config.classes || [], this.filter, this.namespace)
            + renderHtml(filtered);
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
        // Ein laufender Zeitgeber wird nicht neu gestartet, sonst käme das Speichern bei vielen Meldungen nie dran
        if (this.unsaved && !this.saveTimer) {
            this.saveTimer = setTimeout(() => {
                this.saveTimer = null;
                this.saveRecords();
            }, 1000);
        }
    }

    async onMessage(obj) {
        if (obj && (obj.command === 'getPoints' || obj.command === 'savePoints')) {
            let res;
            try {
                res = obj.command === 'getPoints' ? await this.getPoints() : await this.savePoints(obj.message);
            } catch (e) {
                res = { error: e.message };
            }
            this.sendTo(obj.from, obj.command, res, obj.callback);
            return;
        }
        if (obj && obj.command === 'getTelegramChats') {
            let list = [];
            try {
                list = await this.getTelegramChats();
            } catch (e) {
                this.log.warn(`Telegram-Chats nicht lesbar: ${e.message}`);
            }
            this.sendTo(obj.from, obj.command, list, obj.callback);
            return;
        }
        if (obj && (obj.command === 'browse' || obj.command === 'search')) {
            let res;
            try {
                res = obj.command === 'browse' ? await this.browse(obj.message && obj.message.prefix) : await this.searchStates(obj.message && obj.message.q);
            } catch (e) {
                res = { error: e.message };
            }
            this.sendTo(obj.from, obj.command, res, obj.callback);
            return;
        }
        if (obj && obj.command === 'getClasses') {
            const list = (this.config.classes || []).map(c => ({ value: c.id, label: c.name }));
            this.sendTo(obj.from, obj.command, list, obj.callback);
        }
    }

    async onUnload(callback) {
        this.stopping = true;
        try {
            clearTimeout(this.outTimer);
            clearInterval(this.dayTimer);
            Object.values(this.timers).forEach(t => clearTimeout(t));
            // offenes Quittierbit nicht stehen lassen
            for (const oid of Object.keys(this.resetTimers)) {
                clearTimeout(this.resetTimers[oid]);
                await this.setForeignStateAsync(oid, { val: false, ack: false });
            }
            clearTimeout(this.saveTimer);
            clearTimeout(this.pendingTimer);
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
