const path = require('path');
const Database = require('better-sqlite3');
const { isSocketAdmin } = require('../lib/socketAuthorization');
const ADMIN_USERS = new Set(['xarlie']);
const db = new Database(path.join(__dirname, '../arcade.db'));
const UserTags = require('../lib/userTags');
UserTags.ensureSchema(db);

const getTierlistData = () => {
    return {
        quotes: db.prepare('SELECT * FROM tierlist_quotes').all(),
        votes: db.prepare('SELECT * FROM tierlist_votes').all()
    };
};

// Tier List: solo «tierlisteros» (sello privado que da el administrador) y
// el administrador. El rango ya no da acceso.
const canAccessTierlist = (socket) => {
    if (isSocketAdmin(socket, ADMIN_USERS)) return true;
    return UserTags.socketHasTag(db, socket, 'tierlistero');
};

module.exports = {
    init: (io) => {},
    handleSocket: (io, socket) => {
        socket.on('tierlist_action', (action) => {
            if (!action || typeof action !== 'object' || Array.isArray(action)) return;
            const isAdmin = isSocketAdmin(socket, ADMIN_USERS);
            if (!canAccessTierlist(socket)) return;

            const authUser = typeof socket.data?.authenticatedUsername === 'string'
                ? socket.data.authenticatedUsername.trim().slice(0, 64).toLowerCase()
                : '';

            if (action.type === 'getData') {
                socket.emit('tierlist_data', getTierlistData());
            }

            if (action.type === 'vote') {
                if (!authUser || !Number.isSafeInteger(action.quoteId) || typeof action.tier !== 'string' || action.tier.length > 32) return;
                db.prepare('INSERT OR REPLACE INTO tierlist_votes (quote_id, user, tier) VALUES (?, ?, ?)')
                  .run(action.quoteId, authUser, action.tier);
                io.emit('tierlist_data', getTierlistData());
            }

            if (action.type === 'deleteQuote' && isAdmin) {
                db.prepare('DELETE FROM tierlist_quotes WHERE id = ?').run(action.quoteId);
                db.prepare('DELETE FROM tierlist_votes WHERE quote_id = ?').run(action.quoteId);
                io.emit('tierlist_data', getTierlistData());
            }

            if (action.type === 'editQuote' && isAdmin) {
                db.prepare('UPDATE tierlist_quotes SET quote = ? WHERE id = ?').run(action.newText, action.quoteId);
                io.emit('tierlist_data', getTierlistData());
            }
        });
    },
    getRooms: () => []
};
