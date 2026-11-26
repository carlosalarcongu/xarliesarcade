const path = require('path');
const Database = require('better-sqlite3');
const { isSocketAdmin } = require('../lib/socketAuthorization');
const ADMIN_USERS = new Set(['administrador m', 'xarlie', 'musero', 'japa', 'administrador g']);
const db = new Database(path.join(__dirname, '../arcade.db'));

const getTierlistData = () => {
    return {
        quotes: db.prepare('SELECT * FROM tierlist_quotes').all(),
        votes: db.prepare('SELECT * FROM tierlist_votes').all()
    };
};

module.exports = {
    init: (io) => {},
    handleSocket: (io, socket) => {
        socket.on('tierlist_action', (action) => {
            if (!action || typeof action !== 'object' || Array.isArray(action)) return;
            const reqUser = typeof action.user === 'string' ? action.user.trim().slice(0, 64).toLowerCase() : '';
            const isAdmin = isSocketAdmin(socket, ADMIN_USERS);

            if (action.type === 'getData') {
                socket.emit('tierlist_data', getTierlistData());
            }

            if (action.type === 'vote') {
                if (!reqUser || !Number.isSafeInteger(action.quoteId) || typeof action.tier !== 'string' || action.tier.length > 32) return;
                db.prepare('INSERT OR REPLACE INTO tierlist_votes (quote_id, user, tier) VALUES (?, ?, ?)')
                  .run(action.quoteId, reqUser, action.tier);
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
