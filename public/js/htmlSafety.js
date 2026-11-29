(function exposeHtmlEscaper(root) {
    const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => entities[character]);

    root.escapeHtml = escapeHtml;
    if (typeof module !== 'undefined' && module.exports) module.exports = escapeHtml;
})(typeof window !== 'undefined' ? window : globalThis);
