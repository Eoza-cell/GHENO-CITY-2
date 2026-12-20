const { Creds } = require('./database');
const { Op } = require('sequelize');
const useDatabaseAuth = async () => {
    // Baileys v7 is ESM-only; load it from this async auth initializer.
    const { proto, BufferJSON, initAuthCreds } = await import('@whiskeysockets/baileys');
    let queue = Promise.resolve();
    const enqueue = (fn) => {
        const run = queue.catch(() => {}).then(fn);
        queue = run;
        return run;
    };
    const parse = (raw) => (raw ? JSON.parse(raw, BufferJSON.reviver) : null);
    const stringify = (data) => JSON.stringify(data, BufferJSON.replacer);
    const readOne = async (key) => {
        // Wait for pending Signal-key writes before reading the auth snapshot.
        await queue;
        const row = await Creds.findOne({ where: { key } });
        return row && row.value ? parse(row.value) : null;
    };

    let creds = await readOne('creds');
    if (!creds) creds = initAuthCreds();

    return {
        state: {
            creds,
            keys: {
                get: async (type, ids) => {
                    const data = {};
                    if (!ids.length) return data;
                    // Never let a read overtake a queued write from a previous key update.
                    await queue;
                    const keyNames = ids.map((id) => `${type}-${id}`);
                    const rows = await Creds.findAll({ where: { key: { [Op.in]: keyNames } } });
                    const byKey = new Map(rows.map((row) => [row.key, row.value]));
                    for (const id of ids) {
                        let value = null;
                        try { value = parse(byKey.get(`${type}-${id}`)); }
                        catch (error) { console.error(`[AUTH-DB] Clé corrompue ${type}-${id}, ignorée:`, error.message); }
                        if (type === 'app-state-sync-key' && value) {
                            value = proto.Message.AppStateSyncKeyData.create(value);
                        }
                        data[id] = value;
                    }
                    return data;
                },
                // Baileys v7.2 custom auth stores may enumerate persisted IDs by key type.
                listIds: async (type) => {
                    await queue;
                    const prefix = `${type}-`;
                    const rows = await Creds.findAll({
                        attributes: ['key'],
                        where: { key: { [Op.like]: `${prefix}%` } }
                    });
                    return rows.map((row) => row.key.slice(prefix.length));
                },
                set: async (data) => {
                    const toUpsert = [];
                    const toDelete = [];
                    for (const category in data) {
                        for (const id in data[category]) {
                            const value = data[category][id];
                            const key = `${category}-${id}`;
                            if (value) toUpsert.push({ key, value: stringify(value) });
                            else toDelete.push(key);
                        }
                    }
                    if (!toUpsert.length && !toDelete.length) return;
                    await enqueue(async () => {
                        // Persist a Signal-key batch atomically. A partial write could leave
                        // the stored ratchet state inconsistent with the state Baileys uses.
                        await Creds.sequelize.transaction(async (transaction) => {
                            for (let i = 0; i < toUpsert.length; i += 200) {
                                await Creds.bulkCreate(toUpsert.slice(i, i + 200), {
                                    updateOnDuplicate: ['value'],
                                    transaction
                                });
                            }
                            for (let i = 0; i < toDelete.length; i += 200) {
                                await Creds.destroy({
                                    where: { key: { [Op.in]: toDelete.slice(i, i + 200) } },
                                    transaction
                                });
                            }
                        });
                        if (process.env.AUTH_STORE_DEBUG === 'true') {
                            console.log(`[AUTH-DB] Signal-key batch persisted atomically: upsert=${toUpsert.length}, delete=${toDelete.length}.`);
                        }
                    });
                },
            },
        },
        saveCreds: () => enqueue(() => Creds.upsert({ key: 'creds', value: stringify(creds) })),
        clearSession: () => enqueue(() => Creds.destroy({ where: {} })),
    };
};

module.exports = { useDatabaseAuth };
