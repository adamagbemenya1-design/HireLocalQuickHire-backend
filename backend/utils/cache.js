// ========================================
//  A SMALL IN-PROCESS CACHE
// ========================================
// The public board is read far more often than it changes. Keeping the
// answer for a few seconds means ten visitors in a row cost one database
// query instead of ten.
//
// It is per process and lives in memory, which is what a single Render
// instance needs. A second instance would keep its own copy; that is fine
// because every entry has a short expiry and writes clear it.

const store = new Map();

const get = (key) => {
    const entry = store.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= Date.now()) {
        store.delete(key);
        return undefined;
    }
    return entry.value;
};

const set = (key, value, ttlMs) => {
    // A plain object is enough here; stop the map growing without bound if
    // many different search terms arrive.
    if (store.size > 500) store.clear();
    store.set(key, { value, expiresAt: Date.now() + ttlMs });
    return value;
};

// Drop every entry whose key starts with the prefix. Called after a write
// that changes the board, so the next reader sees the new state at once.
const clear = (prefix = '') => {
    for (const key of store.keys()) {
        if (key.startsWith(prefix)) store.delete(key);
    }
};

module.exports = { get, set, clear };
