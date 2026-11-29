const path = require('path');
const { randomUUID } = require('crypto');
const Database = require('better-sqlite3');
const { isSocketAdmin } = require('../lib/socketAuthorization');
const ADMIN_USERS = new Set(['musero', 'xarlie', 'administrador m']);
const db = new Database(path.join(__dirname, '../arcade.db'));

db.prepare(`
    CREATE TABLE IF NOT EXISTS feedback (
        id TEXT PRIMARY KEY,
        author TEXT,
        type TEXT,
        category TEXT,
        word TEXT,
        hint TEXT,
        text TEXT,
        date TEXT
    )
`).run();

function getCategoriesFromDB() {
    const rows = db.prepare(`SELECT DISTINCT categoria, aux1 FROM impostor_data`).all();
    let categories = { "MIX": { label: "🎲 Aleatorio (Mix)" } };
    rows.forEach(r => {
        categories[r.categoria] = { label: r.aux1 || r.categoria };
    });
    return categories;
}

module.exports = {
    init: (io) => {},
    handleSocket: (io, socket) => {
        
        socket.on('getCategories', () => {
            socket.emit('categoriesList', getCategoriesFromDB());
        });

        socket.on('sendFeedback', (data) => {
            if (!data || typeof data !== 'object' || Array.isArray(data) ||
                !['newword', 'bug', 'general'].includes(data.type) || !data.content ||
                typeof data.content !== 'object' || Array.isArray(data.content)) return;
            const id = randomUUID();
            const date = new Date().toISOString();
            const author = typeof data.author === 'string' ? data.author.trim().slice(0, 64) : 'Anónimo';
            const content = data.content;
            const value = (field, max) => typeof content[field] === 'string' ? content[field].trim().slice(0, max) : '';
            
            db.prepare(`
                INSERT INTO feedback (id, author, type, category, word, hint, text, date)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            `).run(
                id, 
                author || 'Anónimo',
                data.type, 
                value('category', 100),
                value('word', 120),
                value('hint', 500),
                value('text', 2000),
                date
            );
        });

        socket.on('getFeedback', () => {
            if (!isSocketAdmin(socket, ADMIN_USERS)) return;
            const history = db.prepare('SELECT * FROM feedback ORDER BY date DESC LIMIT 500').all();
            socket.emit('feedbackHistory', history);
        });

        socket.on('deleteFeedback', (data) => {
            if (!data || typeof data !== 'object' || Array.isArray(data) || typeof data.id !== 'string' || !isSocketAdmin(socket, ADMIN_USERS)) return;
            
            db.prepare('DELETE FROM feedback WHERE id = ?').run(data.id);
            const history = db.prepare('SELECT * FROM feedback ORDER BY date DESC LIMIT 500').all();
            io.emit('feedbackHistory', history);
        });

        socket.on('editFeedback', (data) => {
            if (!data || typeof data !== 'object' || Array.isArray(data) || typeof data.id !== 'string' || !data.content || typeof data.content !== 'object' || Array.isArray(data.content) || !isSocketAdmin(socket, ADMIN_USERS)) return;
            
            const content = data.content;
            db.prepare(`
                    UPDATE feedback 
                    SET category = ?, word = ?, hint = ?, text = ?
                    WHERE id = ?
                `).run(
                    typeof content.category === 'string' ? content.category.slice(0, 100) : '',
                    typeof content.word === 'string' ? content.word.slice(0, 120) : '',
                    typeof content.hint === 'string' ? content.hint.slice(0, 500) : '',
                    typeof content.text === 'string' ? content.text.slice(0, 2000) : '',
                    data.id
            );
            const history = db.prepare('SELECT * FROM feedback ORDER BY date DESC LIMIT 500').all();
            io.emit('feedbackHistory', history);
        });
    }
};
