const path = require('path');
const Database = require('better-sqlite3');
const { isSocketAdmin } = require('../lib/socketAuthorization');

// Conectamos con la nueva base de datos
const db = new Database(path.join(__dirname, '../arcade.db'));

// Por seguridad, aseguramos que las tablas existan
db.exec(`
  CREATE TABLE IF NOT EXISTS beber_whitelist (name TEXT PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS beber_records (id TEXT PRIMARY KEY, user TEXT, drink TEXT, date TEXT);
`);

const ADMIN_USERS = new Set(['administrador m', 'xarlie']);

// Función auxiliar: lee la base de datos SQL y la empaqueta como la esperaba tu frontend
const getFullData = () => {
    const whitelist = db.prepare('SELECT name FROM beber_whitelist').all().map(row => row.name);
    const records = db.prepare('SELECT * FROM beber_records').all();
    return { whitelist, records };
};

module.exports = {
    init: (io) => {},
    handleSocket: (io, socket) => {
        
        socket.on('beber_requestData', () => {
            socket.emit('beber_data', getFullData());
        });

        socket.on('beber_addDrink', (data) => {
            if (!data || typeof data !== 'object' || Array.isArray(data) || typeof data.user !== 'string' || data.user.length > 64 || typeof data.drink !== 'string' || data.drink.length > 120) return;
            const id = String(Date.now() + Math.floor(Math.random() * 100000));
            const date = new Date().toISOString();
            
            // Inserción profesional SQL
            const stmt = db.prepare('INSERT INTO beber_records (id, user, drink, date) VALUES (?, ?, ?, ?)');
            stmt.run(id, data.user, data.drink, date);
            
            io.emit('beber_data', getFullData());
        });

        socket.on('beber_deleteDrink', (data) => {
            if (!data || typeof data !== 'object' || Array.isArray(data) || !isSocketAdmin(socket, ADMIN_USERS)) return;
            
            const stmt = db.prepare('DELETE FROM beber_records WHERE id = ?');
            stmt.run(String(data.id));
            
            io.emit('beber_data', getFullData());
        });

        socket.on('beber_addWhitelist', (data) => {
            if (!data || typeof data !== 'object' || Array.isArray(data) || !isSocketAdmin(socket, ADMIN_USERS) || typeof data.name !== 'string' || data.name.length > 64) return;
            const name = data.name.trim();
            if (name) {
                const stmt = db.prepare('INSERT OR IGNORE INTO beber_whitelist (name) VALUES (?)');
                stmt.run(name);
                io.emit('beber_data', getFullData());
            }
        });

        socket.on('beber_removeWhitelist', (data) => {
            if (!data || typeof data !== 'object' || Array.isArray(data) || !isSocketAdmin(socket, ADMIN_USERS) || typeof data.name !== 'string' || data.name.length > 64) return;
            
            const stmt = db.prepare('DELETE FROM beber_whitelist WHERE LOWER(name) = LOWER(?)');
            stmt.run(data.name);
            
            io.emit('beber_data', getFullData());
        });
    },
    getRooms: () => [] 
};
