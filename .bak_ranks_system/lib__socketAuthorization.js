'use strict';

const ADMIN_USERNAMES = new Set([
    'administrador m', 'administrador g', 'administrador de mus',
    'xarlie', 'musero', 'japa'
]);

function markSocketAuthenticated(socket, username, authenticated) {
    if (!socket || !socket.data) return false;
    if (!authenticated || typeof username !== 'string' || !username.trim()) {
        delete socket.data.authenticatedUsername;
        return false;
    }
    socket.data.authenticatedUsername = username.trim().toLowerCase();
    return true;
}

function isSocketAdmin(socket, allowedUsers = ADMIN_USERNAMES) {
    const username = socket?.data?.authenticatedUsername;
    return typeof username === 'string' && allowedUsers.has(username);
}

module.exports = { ADMIN_USERNAMES, markSocketAuthenticated, isSocketAdmin };
