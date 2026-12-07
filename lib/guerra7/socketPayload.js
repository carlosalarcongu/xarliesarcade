'use strict';

function toSocketPayload(value, ancestors = new WeakSet(), depth = 0) {
    if (value === null || value === undefined) return null;

    const type = typeof value;

    if (type === 'string' || type === 'boolean') return value;
    if (type === 'number') return Number.isFinite(value) ? value : null;
    if (type === 'bigint') return value.toString();
    if (type === 'function' || type === 'symbol') return null;

    // Evita estructuras excesivamente profundas.
    if (depth > 40) return null;

    if (value instanceof Date) {
        return Number.isNaN(value.getTime()) ? null : value.toISOString();
    }

    // Evita ciclos sin descartar referencias compartidas entre ramas.
    if (ancestors.has(value)) return null;

    ancestors.add(value);

    let result;

    if (Array.isArray(value)) {
        result = value.map(item =>
            toSocketPayload(item, ancestors, depth + 1)
        );
    } else if (value instanceof Map) {
        result = {};

        for (const [key, item] of value.entries()) {
            if (typeof key !== 'string' || key === '__proto__') continue;

            result[key] = toSocketPayload(
                item,
                ancestors,
                depth + 1
            );
        }
    } else if (value instanceof Set) {
        result = Array.from(value, item =>
            toSocketPayload(item, ancestors, depth + 1)
        );
    } else if (ArrayBuffer.isView(value)) {
        result = Array.from(value);
    } else {
        result = {};

        for (const key of Object.keys(value)) {
            if (key === '__proto__' || key === 'constructor') continue;

            try {
                result[key] = toSocketPayload(
                    value[key],
                    ancestors,
                    depth + 1
                );
            } catch (_) {
                result[key] = null;
            }
        }
    }

    ancestors.delete(value);
    return result;
}

module.exports = { toSocketPayload };
