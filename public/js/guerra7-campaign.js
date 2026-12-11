(function () {
    'use strict';

    const socket = window.socket;
    if (!socket) return;

    const get = id => document.getElementById(id);

    let state = null;
    let catalog = null;
    let world = null;
    // Modelo político de cada mapa (mapId → world.json). `world` es el volcánico.
    const worldsByMap = new Map();
    let initialized = false;
    let timerInterval = null;
    let loadingSources = null;
    let battles = [];
    let selectedMapProvinceId = null;
    let syncTimeout = null;
    let syncWaitingForConnect = false;
    let armySavePending = false;

    // Fase 4: avisos, sonido, vibración y tutorial.
    const Events = window.guerra7Events || null;
    const experience = window.guerra7Feedback?.createFeedback?.() || null;
    let observedCampaign = null;
    let lowTimeWarned = false;
    let campaignMapPlaceholder = null;
    let currentOpenCampaignBattleId = null;
    let pendingCampaignBattleId = null;

    function element(tag, className, text) {
        const node = document.createElement(tag);

        if (className) node.className = className;
        if (text !== undefined && text !== null) {
            node.textContent = String(text);
        }

        return node;
    }

    function feedback(message, error = false) {
        const target = get('g7CampaignFeedback');
        if (!target) return;

        target.textContent = message || '';
        target.classList.toggle('is-error', Boolean(error));
        target.classList.toggle('is-success', !error && Boolean(message));
    }

    function send(action) {
        if (!socket.connected) {
            feedback('No hay conexión con el servidor. Reconecta antes de continuar.', true);
            return;
        }

        socket.emit('guerra7_campaign_action', action);
    }

    function clearCampaignSyncTimeout() {
        if (syncTimeout) {
            clearTimeout(syncTimeout);
            syncTimeout = null;
        }
    }

    function requestCampaignSync() {
        clearCampaignSyncTimeout();

        if (!socket.connected) {
            feedback('Esperando conexión con el servidor...', true);

            if (!syncWaitingForConnect) {
                syncWaitingForConnect = true;

                socket.once('connect', () => {
                    syncWaitingForConnect = false;
                    requestCampaignSync();
                });
            }

            return;
        }

        feedback('El servidor está procesando la sincronización...');

        syncTimeout = setTimeout(() => {
            syncTimeout = null;

            feedback(
                'No se recibió confirmación del servidor. El evento de sincronización no ha sido respondido.',
                true
            );
        }, 10000);

        socket.emit('guerra7_campaign_sync', response => {
            clearCampaignSyncTimeout();

            if (!response || response.ok !== true) {
                feedback(
                    response?.message || 'El servidor no pudo sincronizar la sala.',
                    true
                );
                return;
            }
        });
    }

    async function loadSources() {
        if (loadingSources) return loadingSources;

        loadingSources = (async () => {
            const [catalogResponse, worldResponse] = await Promise.all([
                fetch('/api/guerra7/battles/catalog', {
                    headers: { Accept: 'application/json' },
                    cache: 'no-store'
                }),
                fetch('/api/guerra7/world', {
                    headers: { Accept: 'application/json' },
                    cache: 'no-store'
                })
            ]);

            if (!catalogResponse.ok || !worldResponse.ok) {
                throw new Error('No se pudo consultar el catálogo militar o el mapa político.');
            }

            const catalogData = await catalogResponse.json();
            const worldData = await worldResponse.json();

            if (
                !Array.isArray(catalogData.clans) ||
                catalogData.clans.length < 1 ||
                !Array.isArray(worldData.countries) ||
                worldData.countries.length !== 6
            ) {
                throw new Error('Los datos recibidos no coinciden con el diseño de Eldoria.');
            }

            catalog = catalogData;
            world = worldData;
            worldsByMap.set('volcanic', worldData);

            // Resto de mapas (España, Archipiélago): si fallan, el volcánico sigue
            // funcionando y la sala usa colores neutros.
            try {
                const mapsResponse = await fetch('/api/guerra7/maps', {
                    headers: { Accept: 'application/json' },
                    cache: 'no-store'
                });
                const mapsData = mapsResponse.ok ? await mapsResponse.json() : null;

                const options = (mapsData?.maps || []).filter(option =>
                    option.id !== 'volcanic' && /^[a-z0-9_-]+$/.test(option.id)
                );

                // En paralelo: hay varios mapas y cada uno es independiente.
                await Promise.all(options.map(async option => {
                    try {
                        const response = await fetch(`/api/guerra7/maps/${option.id}/world`, {
                            headers: { Accept: 'application/json' },
                            cache: 'no-store'
                        });
                        const data = response.ok ? await response.json() : null;

                        if (
                            data?.mapId === option.id &&
                            Array.isArray(data.countries) &&
                            data.countries.length === option.countryCount
                        ) {
                            worldsByMap.set(option.id, data);
                        }
                    } catch (error) {
                        console.warn(`[Guerra 7] No se pudo cargar el mapa ${option.id}:`, error);
                    }
                }));
            } catch (error) {
                console.warn('[Guerra 7] No se pudieron cargar los demás mapas:', error);
            }
        })();

        try {
            await loadingSources;
        } catch (error) {
            loadingSources = null;
            throw error;
        }
    }

    function myPlayer() {
        const players = state?.players || [];
        const viewerId = state?.viewerId || window.app?.myPlayerId;

        return players.find(player => player.isMe && !player.abandoned) ||
            players.find(player =>
                player.id === viewerId &&
                !player.abandoned
            ) ||
            null;
    }

    function currentWorld() {
        return worldsByMap.get(state?.mapId) || world;
    }

    function nationWorldData(nation) {
        return currentWorld()?.countries?.find(country => country.id === nation.zoneId) || null;
    }

    function nationColor(nation) {
        const color = nationWorldData(nation)?.color;
        return typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color)
            ? color
            : '#777777';
    }


    function syncCampaignMap(refreshSelection = true) {
        if (typeof window.guerra7?.setCampaignState !== 'function') {
            return;
        }

        window.guerra7.setCampaignState(
            state,
            battles,
            renderProvinceAction,
            refreshSelection
        );
    }


    function renderProvinceAction(selection) {
        selectedMapProvinceId = selection?.provinceId || selectedMapProvinceId;

        const container = get('g7ProvinceInfo');
        const previous = get('g7CampaignProvinceAction');

        previous?.remove();

        if (!container || !state || !selection) return;

        if (selection.activateAction) {
            const actionType = selection.actionType;

            if (actionType === 'attack' && selection.canAttack) {
                feedback('Ordenando ataque contra la provincia seleccionada...');
                send({
                    type: 'attackProvince',
                    provinceId: selection.provinceId
                });
                return;
            }

            if (actionType === 'defend' && selection.canDefend) {
                feedback('Asumiendo el control de la defensa...');
                send({
                    type: 'defendProvince',
                    provinceId: selection.provinceId
                });
                return;
            }
        }

        const panel = element('div', 'g7-campaign-province-action');
        panel.id = 'g7CampaignProvinceAction';

        panel.append(
            element('span', 'g7-section-kicker', 'CONTROL TERRITORIAL'),
            element(
                'strong',
                'g7-campaign-current-owner',
                'Control actual: ' + selection.ownerName
            )
        );

        let message = '';

        if (state.phase !== 'ACTIVE') {
            message = 'Las órdenes estarán disponibles cuando comience la guerra.';
        } else if (!selection.hasPlayerTeam) {
            message = 'No tienes una nación asignada en esta campaña.';
        } else if (selection.isOwn && selection.underAttack) {
            message = 'Tu provincia está siendo atacada. Puedes asumir su defensa.';
        } else if (selection.isOwn) {
            message = 'Esta provincia ya está bajo tu control.';
        } else if (selection.underAttack) {
            message = 'Esta provincia ya está siendo atacada.';
        } else if (!selection.isFrontier) {
            message = 'Esta provincia no tiene frontera con tu territorio.';
        } else if (selection.nationAttacking) {
            message = 'Tu país ya tiene un ataque en curso. Espera a que termine para lanzar otro.';
        } else if (selection.playerBusy) {
            message = 'Ya estás participando en otra batalla.';
        }

        if (selection.canAttack) {
            const button = element(
                'button',
                'g7-campaign-attack-button',
                '⚔  INICIAR ATAQUE'
            );

            button.type = 'button';
            button.addEventListener('click', () => {
                if (!socket.connected) {
                    feedback('No hay conexión con el servidor.', true);
                    return;
                }

                button.disabled = true;

                send({
                    type: 'attackProvince',
                    provinceId: selection.provinceId
                });
            });

            panel.prepend(button);
            panel.append(
                element(
                    'p',
                    'g7-campaign-attack-hint',
                    'Territorio fronterizo disponible para conquistar.'
                )
            );
        } else if (selection.canDefend) {
            const button = element(
                'button',
                'g7-campaign-defense-button',
                'ESCUDO · ASUMIR DEFENSA'
            );

            button.type = 'button';
            button.addEventListener('click', () => {
                if (!socket.connected) {
                    feedback('No hay conexión con el servidor.', true);
                    return;
                }

                button.disabled = true;

                send({
                    type: 'defendProvince',
                    provinceId: selection.provinceId
                });
            });

            panel.append(
                element(
                    'p',
                    'g7-campaign-attack-hint',
                    'La defensa está controlada por la IA. Puedes sustituirla.'
                ),
                button
            );
        } else {
            panel.append(
                element(
                    'p',
                    'g7-campaign-attack-hint',
                    message || 'No hay ninguna orden disponible en este territorio.'
                )
            );
        }

        container.append(panel);
    }


    function renderPlayers() {
        const container = get('g7CampaignPlayers');
        if (!container || !state) return;

        container.replaceChildren();

        const players = (state.players || []).filter(player => !player.abandoned);

        for (let i = 0; i < state.maxHumanPlayers; i++) {
            const player = players[i] || null;
            const slot = element(
                'article',
                'g7-campaign-player-slot' +
                    (player ? ' is-occupied' : ' is-empty')
            );

            const number = element('span', 'g7-campaign-player-number', `0${i + 1}`);
            const identity = element('div', 'g7-campaign-player-identity');

            identity.append(
                element('strong', '', player
                    ? player.name
                    : 'Plaza disponible')
            );

            if (player) {
                const details = [];

                if (player.isHost) details.push('ANFITRIÓN');
                if (!player.connected) details.push('DESCONECTADO');

                const nation = state.nations.find(
                    item => item.id === player.nationId
                );

                if (nation) details.push(nation.name);
                if (player.clanId) {
                    const clan = catalog?.clans.find(item => item.id === player.clanId);
                    if (clan) details.push(clan.name);
                }

                identity.append(
                    element('small', '', details.join(' · ') || 'Eligiendo configuración')
                );
            } else {
                identity.append(
                    element('small', '', 'Esperando participante')
                );
            }

            slot.append(number, identity);
            container.append(slot);
        }

        const count = get('g7CampaignPlayerCount');
        if (count) count.textContent = `${players.length}/${state.maxHumanPlayers}`;
    }

    function renderModes() {
        const me = myPlayer();
        const host = Boolean(me?.isHost);
        const lobby = state?.phase === 'LOBBY';

        document.querySelectorAll('[data-g7-action="set-mode"]').forEach(button => {
            const active = button.dataset.mode === state?.selectionMode;
            button.classList.toggle('is-active', active);
            button.disabled = !host || !lobby;
            button.setAttribute('aria-pressed', String(active));
        });

        document.querySelectorAll('[data-g7-action="set-clan-mode"]').forEach(button => {
            const active = button.dataset.mode === (state?.clanSelectionMode || 'manual');
            button.classList.toggle('is-active', active);
            button.disabled = !host || !lobby;
            button.setAttribute('aria-pressed', String(active));
        });

        renderMapChoice(host, lobby);
        renderDurationChoice(host, lobby);
        renderDifficultyChoice(host, lobby);
    }

    // Selector de mapa: un desplegable con la vista previa de todos los
    // mapas. Todos pueden abrirlo para verlos; solo el anfitrión, en el
    // lobby, elige. Cambiar de mapa borra las naciones elegidas. Los nodos se
    // reutilizan entre renders (el estado llega a menudo) para que las
    // imágenes no parpadeen y el menú no se cierre solo.
    let mapMenuOpen = false;

    function mapPreview(option) {
        const frame = element('span', 'g7-map-preview');
        if (option.previewImage) {
            const img = document.createElement('img');
            img.src = option.previewImage;
            img.alt = '';
            img.loading = 'lazy';
            img.decoding = 'async';
            frame.append(img);
        }
        return frame;
    }

    function mapSummary(option) {
        return `${option.provinceCount} provincias · hasta ${option.maxHumanPlayers} jugadores`;
    }

    function setMapMenuOpen(open) {
        mapMenuOpen = Boolean(open);
        const container = get('g7CampaignMapChoice');
        container?.classList.toggle('is-open', mapMenuOpen);
        container?.querySelector('.g7-map-select')?.setAttribute('aria-expanded', String(mapMenuOpen));
        const menu = container?.querySelector('.g7-map-menu');
        if (menu) menu.hidden = !mapMenuOpen;
    }

    function renderMapChoice(host, lobby) {
        const container = get('g7CampaignMapChoice');
        if (!container || !state) return;

        const options = Array.isArray(state.mapOptions) ? state.mapOptions : [];
        container.closest('.g7-campaign-map-choice-block')?.classList.toggle('hidden', options.length < 2);
        const current = options.find(option => option.id === state.mapId) || options[0];
        if (!current) return;

        let trigger = container.querySelector('.g7-map-select');
        let menu = container.querySelector('.g7-map-menu');
        if (!trigger || !menu) {
            container.replaceChildren();
            trigger = element('button', 'g7-map-select');
            trigger.type = 'button';
            trigger.dataset.g7Action = 'toggle-map-menu';
            trigger.setAttribute('aria-haspopup', 'listbox');
            menu = element('div', 'g7-map-menu');
            menu.setAttribute('role', 'listbox');
            menu.setAttribute('aria-label', 'Mapas disponibles');
            container.append(trigger, menu);
        }

        // Botón: el mapa actual.
        if (trigger.dataset.mapId !== current.id) {
            trigger.dataset.mapId = current.id;
            const text = element('span', 'g7-map-select-text');
            text.append(
                element('strong', '', current.name),
                element('small', '', mapSummary(current))
            );
            trigger.replaceChildren(mapPreview(current), text, element('span', 'g7-map-select-chevron', '▾'));
        }
        trigger.title = host && lobby ? 'Cambiar el mapa de la guerra' : 'Ver los mapas (elige el anfitrión)';

        // Opciones: una por mapa, con su vista previa.
        const participants = (state.players || []).filter(player => !player.abandoned).length;
        const known = new Map([...menu.children].map(node => [node.dataset.mapId, node]));
        options.forEach((option, index) => {
            let item = known.get(option.id);
            if (!item) {
                item = element('button', 'g7-map-option');
                item.type = 'button';
                item.dataset.g7Action = 'set-map';
                item.dataset.mapId = option.id;
                item.setAttribute('role', 'option');
                const text = element('span', 'g7-map-option-text');
                text.append(
                    element('strong', '', option.name),
                    element('small', '', mapSummary(option)),
                    element('em', 'g7-map-option-status', '')
                );
                item.append(mapPreview(option), text);
            }
            const active = option.id === state.mapId;
            const tooMany = participants > option.maxHumanPlayers;
            item.classList.toggle('is-active', active);
            item.setAttribute('aria-selected', String(active));
            item.disabled = !host || !lobby || active || tooMany;
            item.querySelector('.g7-map-option-status').textContent = active
                ? 'MAPA ELEGIDO'
                : tooMany
                    ? `Máximo ${option.maxHumanPlayers} jugadores`
                    : host && lobby ? '' : 'Elige el anfitrión';
            if (menu.children[index] !== item) menu.insertBefore(item, menu.children[index] || null);
            known.delete(option.id);
        });
        for (const stale of known.values()) stale.remove();

        if (!lobby && mapMenuOpen) mapMenuOpen = false;
        setMapMenuOpen(mapMenuOpen);
    }

    function renderNations() {
        const container = get('g7CampaignNations');
        if (!container || !state) return;

        container.replaceChildren();

        const me = myPlayer();
        const lobby = state.phase === 'LOBBY';

        // Solo se ofrecen las naciones jugables; las neutrales (IA) se omiten.
        for (const nation of state.nations.filter(item => item.playable)) {
            const selectedBy = state.players.find(
                player => !player.abandoned && player.nationId === nation.id
            );

            const card = element(
                'article',
                'g7-campaign-nation-card' +
                    (selectedBy?.id === me?.id ? ' is-selected' : '') +
                    (!nation.playable ? ' is-neutral' : '')
            );

            card.style.setProperty('--nation-color', nationColor(nation));

            const title = element('strong', '', nation.name);
            const description = element(
                'small',
                '',
                `${nation.provinceCount} provincias · Capital: ${
                    state.provinces.find(
                        province => province.id === nation.capitalProvinceId
                    )?.name || 'Sin datos'
                }`
            );

            let status = '';

            if (!nation.playable) {
                status = 'IA DEFENSIVA';
            } else if (selectedBy) {
                status = selectedBy.id === me?.id
                    ? 'TU NACIÓN'
                    : `Elegida por ${selectedBy.name}`;
            } else {
                status = 'DISPONIBLE';
            }

            const button = element('button', 'g7-campaign-nation-button');
            button.type = 'button';
            button.textContent = nation.playable ? status : 'NACIÓN NEUTRAL';
            button.dataset.g7Action = 'select-nation';
            button.dataset.nationId = nation.id;

            button.disabled =
                !me ||
                !nation.playable ||
                !lobby ||
                state.selectionMode !== 'manual' ||
                Boolean(selectedBy && selectedBy.id !== me.id);

            card.append(title, description, button);
            container.append(card);
        }
    }

    // Retrato de una tropa (SVG del catálogo de sprites, sin texto de
    // usuarios) para las tarjetas de clan.
    function unitPortrait(unit) {
        const markup = window.guerra7CombatSprites?.renderUnitPortrait?.(unit);
        const holder = element('span', 'g7-clan-troop-portrait');
        if (!markup) return holder;
        // El sprite no declara el espacio de nombres SVG: sin él, el XML se
        // importa como elementos genéricos y no se pinta.
        const source = markup.trim().replace(/^<svg(?![^>]*xmlns=)/, '<svg xmlns="http://www.w3.org/2000/svg"');
        const parsed = new DOMParser().parseFromString(source, 'image/svg+xml').documentElement;
        if (parsed?.nodeName === 'svg') holder.append(document.importNode(parsed, true));
        return holder;
    }

    function renderClans() {
        const container = get('g7CampaignClans');
        if (!container) return;

        container.replaceChildren();

        if (!catalog) {
            container.append(
                element('p', 'g7-campaign-help', 'Consultando el catálogo militar...')
            );
            return;
        }

        const me = myPlayer();
        const lobby = state?.phase === 'LOBBY';
        const unique = state?.clanUniquePerRoom !== false;
        // Reparto aleatorio: las tarjetas solo informan; nadie elige.
        const randomClans = state?.clanSelectionMode === 'random';

        if (randomClans && lobby) {
            container.append(element(
                'p',
                'g7-campaign-help g7-campaign-clan-random-note',
                '🎲 Los clanes se repartirán al azar al empezar la guerra.'
            ));
        }

        // Clan de cada jugador (en una sala no se repiten).
        const takenBy = new Map(
            (state?.players || [])
                .filter(player => !player.abandoned && player.clanId && player.id !== me?.id)
                .map(player => [player.clanId, player.name])
        );

        // Si ya están todos los clanes elegidos (mapas de más de 8 jugadores),
        // se puede repetir.
        const allTaken = catalog.clans.every(clan => takenBy.has(clan.id));

        for (const clan of catalog.clans) {
            const owner = unique && !allTaken ? takenBy.get(clan.id) : null;
            const active = me?.clanId === clan.id;

            const button = element('button', 'g7-campaign-clan-button');
            button.type = 'button';
            button.dataset.g7Action = 'select-clan';
            button.dataset.clanId = clan.id;
            button.classList.toggle('is-selected', active);
            button.classList.toggle('is-taken', Boolean(owner));
            button.disabled = !me || !lobby || randomClans || Boolean(owner);
            button.setAttribute('aria-pressed', String(active));

            const units = (clan.exclusiveUnitIds || [])
                .map(id => catalog.units?.find(unit => unit.id === id))
                .filter(Boolean);
            button.setAttribute('aria-label', `${clan.name}: ${units.length ? units.map(unit => unit.name).join(' y ') : 'sin tropas propias'}. ${clan.doctrine?.description || ''}`);

            const troops = element('span', 'g7-clan-troops');
            for (const unit of units) {
                const troop = element('span', 'g7-clan-troop');
                troop.append(unitPortrait(unit), element('small', '', unit.name));
                troops.append(troop);
            }
            // Clanes de doctrina pura (Rayo, Titán): sin tropas propias.
            if (!units.length) {
                troops.classList.add('is-doctrine-only');
                troops.append(element('small', 'g7-clan-no-troops', 'Sin tropas propias: solo las comunes'));
            }

            button.append(
                element('strong', 'g7-clan-name', clan.name.replace(/^Clan (del |de la |de )?/, '')),
                troops,
                element('span', 'g7-clan-perk', clan.doctrine?.summary || clan.doctrine?.description || clan.motto || '')
            );

            const status = owner ? `De ${owner}` : active ? 'TU CLAN' : '';
            if (status) button.append(element('em', 'g7-clan-status', status));

            container.append(button);
        }
    }

    // Duración de la guerra (solo el anfitrión, en el lobby): 7-40 min de
    // 3 en 3, con las flechas − / + junto al reloj de la barra de la sala.
    function renderDurationChoice(host, lobby) {
        const minutes = Number(state?.campaignDurationMinutes) || 10;
        const chip = get('g7CampaignDurationChip');
        const options = Array.isArray(state?.campaignDurationOptions)
            ? state.campaignDurationOptions
            : [];
        const index = options.indexOf(minutes);

        if (chip) {
            chip.textContent = `⏱ ${formatTime(minutes * 60000)}`;
            chip.title = host && lobby
                ? `La guerra durará ${minutes} minutos. Cámbialo con − y +.`
                : `${minutes} minutos de guerra (lo fija el anfitrión).`;
        }

        renderStepper('duration-step', host && lobby, index, options.length);
    }

    // Dificultad de la IA (solo el anfitrión, en el lobby). Sin texto de
    // premios: no se muestran los xarcoins de cada puesto.
    function renderDifficultyChoice(host, lobby) {
        const options = Array.isArray(state?.aiDifficultyOptions) ? state.aiDifficultyOptions : [];
        const index = Math.max(0, options.findIndex(option => option.id === state?.aiDifficulty));
        const option = options[index];
        const chip = get('g7CampaignDifficultyChip');

        if (chip && option) {
            chip.textContent = `IA · ${option.name}`;
            chip.dataset.level = option.id;
            chip.title = `Dificultad de la IA: ${option.name}.`;
        }

        renderStepper('difficulty-step', host && lobby, index, options.length);

        const note = get('g7CampaignDifficultyNote');
        if (note && option) {
            const rule = option.attackTimeVictoryPercent
                ? `IA ${option.name.toLowerCase()}: sus ataques ganan por tiempo con más del ${option.attackTimeVictoryPercent} %.`
                : '';
            note.textContent = rule;
            note.hidden = !lobby || !rule;
        }
    }

    function renderStepper(action, enabled, index, count) {
        for (const button of document.querySelectorAll(`#g7CampaignEntry [data-g7-action="${action}"]`)) {
            const step = Number(button.dataset.step);
            const next = index + step;
            button.hidden = !enabled;
            button.disabled = !enabled || index < 0 || next < 0 || next >= count;
        }
    }

    function renderStartButton() {
        const button = get('g7CampaignStart');
        const hint = get('g7CampaignStartHint');

        if (!button || !state) return;

        const me = myPlayer();
        const host = Boolean(me?.isHost);
        const humans = state.players.filter(player => !player.abandoned);

        const allClansChosen = humans.length > 0 && (
            state.clanSelectionMode === 'random' ||
            humans.every(player =>
                catalog?.clans.some(clan => clan.id === player.clanId)
            )
        );

        const allNationsChosen = state.selectionMode === 'random' ||
            (
                humans.every(player => Boolean(player.nationId)) &&
                new Set(humans.map(player => player.nationId)).size === humans.length
            );

        const ready = state.phase === 'LOBBY' &&
            host &&
            allClansChosen &&
            allNationsChosen;

        button.disabled = !ready;

        if (!hint) return;

        if (!host) {
            hint.textContent = 'El anfitrión debe iniciar la guerra.';
        } else if (!allClansChosen) {
            hint.textContent = 'Todos los participantes deben elegir un clan.';
        } else if (!allNationsChosen) {
            hint.textContent = state.selectionMode === 'manual'
                ? 'Todos deben elegir una nación diferente.'
                : 'Falta completar la selección.';
        } else {
            hint.textContent = 'Todos los participantes están preparados. Puedes iniciar la guerra.';
        }
    }

    function formatTime(milliseconds) {
        const seconds = Math.max(0, Math.ceil(milliseconds / 1000));
        const minutes = Math.floor(seconds / 60);

        return `${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
    }


    function placeCampaignMapLayout() {
        const layout = get('g7CampaignMapLayout');
        const slot = get('g7CampaignMapSlot');

        if (!layout || !slot) return;

        if (!campaignMapPlaceholder && layout.parentNode) {
            campaignMapPlaceholder = document.createComment(
                'Posición original del mapa de Guerra 7'
            );

            layout.parentNode.insertBefore(
                campaignMapPlaceholder,
                layout
            );
        }

        if (layout.parentNode !== slot) {
            slot.appendChild(layout);
        }
    }

    function restoreCampaignMapLayout() {
        const layout = get('g7CampaignMapLayout');

        if (
            layout &&
            campaignMapPlaceholder &&
            campaignMapPlaceholder.parentNode
        ) {
            campaignMapPlaceholder.parentNode.insertBefore(
                layout,
                campaignMapPlaceholder
            );

            campaignMapPlaceholder.remove();
            campaignMapPlaceholder = null;
        }
    }


    function renderWar() {
        const war = get('g7CampaignWar');
        const lobby = get('g7CampaignLobby');
        const startRow = get('g7CampaignStart')?.closest('.g7-campaign-start-row');

        if (!war || !state) return;

        // Durante la guerra, el mapa es la única vista territorial.
        // Las tarjetas de países y el inventario de provincias quedan ocultos.
        const countryOverview = get('g7CampaignTeams');
        if (countryOverview) {
            countryOverview.classList.add('hidden');
            countryOverview.hidden = true;
            countryOverview.setAttribute('aria-hidden', 'true');
        }

        const territoryInventory = get('g7CampaignTerritories');
        if (territoryInventory) {
            territoryInventory.classList.add('hidden');
            territoryInventory.hidden = true;
            territoryInventory.setAttribute('aria-hidden', 'true');
        }


        const active = ['ALLOCATING', 'ACTIVE', 'FINISHED'].includes(state.phase);

        war.classList.toggle('hidden', !active);
        if (lobby) lobby.classList.toggle('hidden', active);
        if (startRow) startRow.classList.toggle('hidden', active);

        if (active) {
            placeCampaignMapLayout();
        } else {
            restoreCampaignMapLayout();
        }

        const allocation = get('g7CampaignAllocation');

        if (allocation) {
            allocation.classList.toggle('hidden', state.phase !== 'ALLOCATING');
        }

        const title = get('g7CampaignWarTitle');
        const description = get('g7CampaignWarDescription');

        if (title) {
            title.textContent = state.phase === 'ALLOCATING'
                ? 'Repartiendo territorios'
                : state.phase === 'FINISHED'
                    ? 'Campaña finalizada'
                    : 'Guerra de Eldoria';
        }

        if (description) {
            description.textContent = state.phase === 'ALLOCATING'
                ? 'El servidor está asignando los territorios iniciales.'
                : state.phase === 'FINISHED'
                    ? 'El periodo de campaña ha terminado.'
                    : 'Selecciona territorios, organiza tu ejército y controla las fronteras.';
        }

        renderTeams();
        renderAvailableNations();
        renderArmy();
        renderTerritories();
        renderClock();
    }


    function renderAvailableNations() {
        const container = get('g7CampaignAvailableNations');

        if (!container || !state) return;

        container.replaceChildren();

        const me = myPlayer();
        const availablePhase = ['ALLOCATING', 'ACTIVE'].includes(state.phase);
        const canChoose = availablePhase && me && !me.nationId;

        container.classList.toggle('hidden', !canChoose);

        if (!canChoose) return;

        container.append(
            element('strong', '', 'ELIGE TU NACIÓN')
        );

        const available = (state.teams || []).filter(team =>
            team.isBot &&
            !team.isNeutral &&
            !team.playerId
        );

        if (available.length === 0) {
            container.append(
                element(
                    'p',
                    'g7-campaign-help',
                    'No quedan naciones jugables libres en esta campaña.'
                )
            );
            return;
        }

        container.append(
            element(
                'p',
                'g7-campaign-help',
                'Puedes incorporarte a una nación que hasta ahora controlaba la IA.'
            )
        );

        for (const team of available) {
            const card = element('article', 'g7-campaign-available-card');
            const title = element('strong', '', team.nationName);
            const description = element(
                'small',
                '',
                `Ejército actual: ${team.clanId || 'sin clan'} · Controlado por IA`
            );

            const button = element(
                'button',
                'g7-campaign-claim-button',
                'ASUMIR EL MANDO'
            );

            button.type = 'button';
            button.dataset.g7Action = 'claim-nation';
            button.dataset.nationId = team.nationId;

            card.append(title, description, button);
            container.append(card);
        }
    }


    function renderTeams() {
        const container = get('g7CampaignTeams');

        if (!container || !state) return;

        container.replaceChildren();

        const activityLabels = {
            ATTACKING: 'ATACANDO',
            DEFENDING: 'DEFENDIENDO',
            BOTH: 'ATACANDO Y DEFENDIENDO',
            IDLE: 'VALORANDO'
        };

        for (const team of state.teams || []) {
            const nation = state.nations.find(
                item => item.id === team.nationId
            );

            const card = element(
                'article',
                'g7-campaign-team-card g7-campaign-country-card' +
                    (team.isNeutral ? ' is-neutral' : '')
            );

            if (nation) {
                card.style.setProperty(
                    '--nation-color',
                    nationColor(nation)
                );
            }

            const provinceCount = (state.provinces || []).filter(
                province => province.ownerCountryId === team.zoneId
            ).length;

            const activity = team.activity || 'IDLE';

            card.append(
                element(
                    'span',
                    'g7-section-kicker',
                    team.isNeutral ? 'NEUTRAL' : team.isBot ? 'IA' : 'JUGADOR'
                ),
                element('strong', 'g7-country-card-name', team.nationName),
                element(
                    'span',
                    'g7-country-card-player',
                    team.playerName || 'IA'
                ),
                element(
                    'span',
                    'g7-country-card-stats',
                    `${provinceCount} provincias · ♛ ${Number(team.crowns) || 0}`
                ),
                element(
                    'span',
                    'g7-country-card-activity g7-activity-' +
                        activity.toLowerCase(),
                    activityLabels[activity] || 'VALORANDO'
                )
            );

            container.append(card);
        }
    }

    function renderArmy() {
        const container = get('g7CampaignArmy');
        const choices = get('g7CampaignArmyChoices');

        if (!container || !choices || !state) return;

        choices.replaceChildren();

        const me = myPlayer();

        const team = (state.teams || []).find(
            item => item.playerId === me?.id
        );

        const visible = state.phase === 'ACTIVE' && Boolean(team);

        container.classList.toggle('hidden', !visible);

        if (!visible || !team) return;

        const clan = catalog?.clans.find(item => item.id === team.clanId);

        const unlockedUnitIds = Array.isArray(team.unlockedUnitIds) &&
            team.unlockedUnitIds.length
            ? team.unlockedUnitIds
            : clan?.initialUnitIds || [];

        const selectedUnitIds = Array.isArray(team.selectedUnitIds)
            ? team.selectedUnitIds
            : [...unlockedUnitIds];

        const selected = new Set(selectedUnitIds);

        const maximum = catalog?.rules?.maximumSelectedUnitTypes || 6;

        const heading = get('g7CampaignArmyCount');

        if (heading) {
            const crowns = Number(team.crowns) || 0;
            heading.textContent =
                `${selected.size}/${maximum} tipos seleccionados · ` +
                `${unlockedUnitIds.length} desbloqueados · ${crowns} ♛`;
        }

        const availableUnits = (catalog?.units || []).filter(
            unit => unlockedUnitIds.includes(unit.id)
        );

        for (const unit of availableUnits) {
            const isSelected = selected.has(unit.id);

            const button = element(
                'button',
                'g7-battle-unit-button g7-campaign-army-unit' +
                    (isSelected ? ' is-selected' : '')
            );

            button.type = 'button';
            button.dataset.g7Action = 'toggle-army-unit';
            button.dataset.unitId = unit.id;
            button.disabled = armySavePending;
            button.setAttribute('aria-pressed', String(isSelected));
            button.title =
                `${unit.name} · ${unit.damage} daño · ${unit.speedMps} m/s`;

            const portraitHtml = window.guerra7CombatSprites?.renderUnitPortrait?.(unit);
            if (portraitHtml) {
                const portrait = element('span', 'g7-campaign-army-portrait');
                portrait.innerHTML = portraitHtml;
                button.append(portrait);
            }

            button.append(
                element('strong', '', unit.capitalReward ? `🏰 ${unit.name}` : unit.name),
                element(
                    'small',
                    '',
                    (isSelected ? 'EN EL EJÉRCITO' : 'DISPONIBLE') +
                        (unit.capitalReward ? ' · TROPA DE CAPITAL' : '')
                )
            );

            choices.append(button);
        }

        const hint = get('g7CampaignArmyHint');

        if (hint) {
            hint.textContent = armySavePending
                ? 'Guardando composición...'
                : 'La composición se utilizará en tus próximos ataques. Las batallas iniciadas no cambian.';
        }
    }


    const FINISH_REASON_TEXT = {
        domination: 'Victoria por dominación: controla las capitales de todos sus rivales.',
        time: 'Victoria al terminar el tiempo: primero de la clasificación.',
        all_eliminated: 'Todos los jugadores han sido eliminados. No hay vencedor.'
    };

    function renderStandings() {
        const panel = get('g7CampaignStandings');
        const list = get('g7CampaignStandingsList');

        if (!panel || !list) return;

        list.replaceChildren();

        const standings = Array.isArray(state?.standings)
            ? state.standings
            : [];

        const visible =
            state?.phase === 'FINISHED' &&
            standings.length > 0;

        panel.hidden = !visible;
        panel.classList.toggle('hidden', !visible);

        if (!visible) return;

        const result = state.finalResult || null;
        const winner = result?.winner || null;
        const rewards = new Map(
            (Array.isArray(result?.rewards) ? result.rewards : [])
                .map(item => [item.playerId, item])
        );

        const title = get('g7CampaignWinner');
        if (title) {
            title.textContent = winner
                ? `Vence ${winner.name} · ${winner.nationName}`
                : 'Clasificación final';
        }

        const reason = get('g7CampaignFinishReason');
        if (reason) reason.textContent = FINISH_REASON_TEXT[result?.reason] || '';

        for (const row of standings) {
            const item = element('li', 'g7-campaign-standing-row');
            item.classList.toggle('is-winner', Boolean(winner) && row.playerId === winner.playerId);
            item.classList.toggle('is-eliminated', Boolean(row.eliminated));

            const identity = element('div', 'g7-campaign-standing-identity');
            identity.append(
                element('strong', '', row.name || 'Jugador'),
                element('small', '', row.eliminated
                    ? `${row.nationName || ''} · eliminado`
                    : row.nationName || '')
            );

            const metrics = element(
                'span',
                'g7-campaign-standing-metrics',
                `${Number(row.provinces) || 0} provincias · ` +
                `${Number(row.capitals) || 0} capitales · ` +
                `${Number(row.crowns) || 0} coronas · ` +
                `${Number(row.conquests) || 0} conquistas · ` +
                `${Number(row.defenses) || 0} defensas`
            );

            const reward = rewards.get(row.playerId);
            if (reward) {
                metrics.append(element('span', 'g7-campaign-standing-points', `+${Number(reward.points) || 0} &`));
            }

            item.append(
                element('span', 'g7-campaign-standing-position', row.position || '—'),
                identity,
                metrics
            );
            list.append(item);
        }

        const note = get('g7CampaignRewardNote');
        if (note) {
            note.textContent = rewards.size
                ? 'Los xarcoins se suman a tu cuenta una sola vez por campaña.'
                : '';
        }

        const rematch = get('g7CampaignRematch');
        if (rematch) {
            const host = Boolean(myPlayer()?.isHost);
            rematch.disabled = !host;
            rematch.title = host ? '' : 'Solo el anfitrión puede iniciar la revancha.';
        }
    }

    function renderElimination() {
        const notice = get('g7CampaignEliminated');
        if (!notice || !state) return;

        const me = myPlayer();
        const team = (state.teams || []).find(item =>
            me && item.playerId === me.id
        );

        const eliminated = state.phase === 'ACTIVE' && Boolean(team?.eliminated);

        notice.hidden = !eliminated;
        notice.classList.toggle('hidden', !eliminated);
        notice.textContent = eliminated
            ? `${team.nationName} ha caído. Puedes seguir la guerra como espectador o salir sin perder tu puesto ni tus xarcoins.`
            : '';
    }


    function renderTerritories() {
        const container = get('g7CampaignTerritories');
        if (!container || !state) return;

        container.replaceChildren();

        for (const team of state.teams || []) {
            const nation = state.nations.find(
                item => item.id === team.nationId
            );

            const provinces = state.provinces.filter(
                province => province.ownerCountryId === team.zoneId
            );

            const card = element('article', 'g7-campaign-territory-card');

            if (nation) {
                card.style.setProperty('--nation-color', nationColor(nation));
            }

            const heading = element('div', 'g7-campaign-territory-heading');
            heading.append(
                element('strong', '', team.nationName),
                element('small', '', `${provinces.length} provincias`)
            );

            const list = element('ul', 'g7-campaign-province-list');

            for (const province of provinces) {
                const item = element('li');
                const isCapital = province.capital;

                const conquered = province.homeCountryId !== team.zoneId;

                const provinceLabel = isCapital
                    ? (conquered ? 'CAPITAL CONQUISTADA' : 'CAPITAL')
                    : (conquered ? 'CONQUISTADA' : 'PROVINCIA');

                item.append(
                    element('span', '', isCapital ? '♜' : '◆'),
                    element('strong', '', province.name),
                    element('small', '', provinceLabel)
                );

                list.append(item);
            }

            card.append(heading, list);
            container.append(card);
        }
    }

    function renderClock() {
        const clock = get('g7CampaignClock');
        if (!clock || !state) return;

        if (state.phase === 'ALLOCATING') {
            clock.textContent = '00:05';
            return;
        }

        if (state.phase === 'FINISHED') {
            clock.textContent = '00:00';
            return;
        }

        if (state.phase !== 'ACTIVE' || !state.campaignEndsAt) {
            clock.textContent = '10:00';
            return;
        }

        const estimatedServerNow = Date.now();
        const remaining = Math.max(
            0,
            state.campaignEndsAt - estimatedServerNow
        );

        if (Events?.shouldWarnLowTime(state, estimatedServerNow, lowTimeWarned)) {
            lowTimeWarned = true;
            experience?.notify([{ type: 'low_time', priority: 'alert', message: 'Queda menos de un minuto de campaña.' }]);
        }
        clock.classList.toggle('is-low-time', state.phase === 'ACTIVE' && remaining <= (Events?.LOW_TIME_MS || 60000));

        clock.textContent = formatTime(remaining);
    }

    function renderPhase() {
        const target = get('g7CampaignPhase');
        if (!target || !state) return;

        const labels = {
            LOBBY: 'SALA ABIERTA',
            ALLOCATING: 'ASIGNANDO TERRITORIOS',
            ACTIVE: 'GUERRA EN CURSO',
            FINISHED: 'CAMPAÑA FINALIZADA'
        };

        target.textContent = labels[state.phase] || state.phase;
        target.dataset.phase = state.phase;
    }

    function sendCampaignBattleAction(action) {
        return new Promise((resolve, reject) => {
            if (!socket.connected) {
                reject(new Error('Se ha perdido la conexión con la campaña.'));
                return;
            }

            const timeout = setTimeout(() => {
                reject(new Error('El servidor no confirmó la orden de combate.'));
            }, 10000);

            socket.emit(
                'guerra7_campaign_battle_action',
                action,
                response => {
                    clearTimeout(timeout);

                    if (!response?.ok) {
                        reject(new Error(
                            response?.error || 'El servidor ha rechazado la orden.'
                        ));
                        return;
                    }

                    resolve(response);
                }
            );
        });
    }


    function sendCampaignPurchase(action) {
        return new Promise((resolve, reject) => {
            if (!socket.connected) {
                reject(new Error('Se ha perdido la conexión con la campaña.'));
                return;
            }

            const timeout = setTimeout(() => {
                reject(new Error('El servidor no confirmó la compra.'));
            }, 10000);

            socket.emit('guerra7_campaign_purchase', action, response => {
                clearTimeout(timeout);

                if (!response?.ok) {
                    reject(new Error(
                        response?.error || 'No se pudo completar la compra.'
                    ));
                    return;
                }

                resolve(response);
            });
        });
    }

    function attachCampaignTeam(battle) {
        const me = myPlayer();

        const team = state?.teams?.find(
            item => item.playerId === me?.id
        ) || null;

        // Nombre del usuario que lleva cada nación (o «IA · nación»).
        const playerNameOf = nationId =>
            state?.teams?.find(item => item.nationId === nationId)?.playerName || '';

        const colorOf = nationId => {
            const nation = state?.nations?.find(item => item.id === nationId);
            return nation ? nationColor(nation) : '';
        };

        return {
            ...battle,
            attackerColor: colorOf(battle.attackerNationId),
            defenderColor: colorOf(battle.defenderNationId),
            attackerIsRoomPlayer: Boolean(state?.teams?.find(item => item.nationId === battle.attackerNationId)?.playerId),
            defenderIsRoomPlayer: Boolean(state?.teams?.find(item => item.nationId === battle.defenderNationId)?.playerId),
            attackerPlayerName: playerNameOf(battle.attackerNationId),
            defenderPlayerName: playerNameOf(battle.defenderNationId),
            campaignTeam: team ? {
                ...team,
                unlockedUnitIds: [...(team.unlockedUnitIds || [])],
                selectedUnitIds: [...(team.selectedUnitIds || [])]
            } : null
        };
    }

    function tryOpenPendingCampaignBattle() {
        if (!pendingCampaignBattleId) return false;

        const battle = battles.find(
            item => item.battleId === pendingCampaignBattleId
        );

        if (!battle?.viewerSide) return false;

        pendingCampaignBattleId = null;
        void openCampaignBattleFromMap(battle);
        return true;
    }

    async function openCampaignBattleFromMap(battle) {
        if (!battle?.viewerSide) {
            feedback('No tienes control sobre esta batalla.', true);
            return;
        }

        if (typeof window.guerra7Combat?.openCampaignBattle !== 'function') {
            feedback('El simulador de combate no está disponible.', true);
            return;
        }

        currentOpenCampaignBattleId = battle.battleId;
        experience?.showTip('battle');

        try {
            await window.guerra7Combat.openCampaignBattle(
                attachCampaignTeam(battle),
                sendCampaignBattleAction,
                sendCampaignPurchase,
                () => {
                    currentOpenCampaignBattleId = null;

                    // Al volver al mapa, la IA sigue luchando por ti: el
                    // ataque continúa en automático y la defensa vuelve a la IA.
                    const current = battles.find(item => item.battleId === battle.battleId);
                    if (current?.status === 'ACTIVE' && current.viewerSide && socket.connected) {
                        send({ type: 'releaseBattle', battleId: battle.battleId });
                    }

                    renderCampaignBattleAccess();
                }
            );
        } catch (error) {
            currentOpenCampaignBattleId = null;
            feedback(error.message || 'No se pudo abrir la batalla.', true);
        }
    }

    // Accesos a las batallas propias en curso. Las batallas se difunden cada
    // 100 ms: los botones se actualizan en su sitio (por clave) en lugar de
    // rehacerse, para que un toque no caiga en un botón que ya no existe, y
    // un único manejador en el panel atiende los clics.
    const RESUME_PENDING_MS = 4000;

    function battleProgressFor(battle, side) {
        const live = Number(battle.snapshot?.progressByTeam?.[side]);
        if (Number.isFinite(live)) return Math.round(live);

        const attacker = Number.isFinite(Number(battle.mapProgress)) ? Number(battle.mapProgress) : 50;
        return Math.round(side === 'defender' ? 100 - attacker : attacker);
    }

    function battleRemainingText(battle) {
        const snapshot = battle.snapshot;
        const maximum = Number(snapshot?.maxDurationMs);
        const elapsed = Number(snapshot?.elapsedMs);
        if (!(maximum > 0) || !Number.isFinite(elapsed)) return '';
        return formatTime(Math.max(0, maximum - elapsed));
    }

    function onBattleAccessClick(event) {
        const button = event.target.closest?.('button[data-battle-id]');
        if (!button || button.disabled) return;

        const battle = (battles || []).find(item => item.battleId === button.dataset.battleId);
        if (!battle || battle.status !== 'ACTIVE') {
            feedback('Esa batalla ya ha terminado.', true);
            renderCampaignBattleAccess();
            return;
        }

        if (button.dataset.kind.startsWith('open-')) {
            void openCampaignBattleFromMap(battle);
            return;
        }

        // Retomar un ataque o tomar una defensa: se bloquea mientras llega
        // la respuesta; si el servidor lo rechaza, vuelve a estar
        // disponible a los 4 s.
        button.disabled = true;
        button.dataset.pendingUntil = String(Date.now() + RESUME_PENDING_MS);

        if (button.dataset.kind === 'defend') {
            send({ type: 'defendProvince', provinceId: battle.provinceId });
        } else {
            send({ type: 'resumeAttack', battleId: battle.battleId });
        }
    }

    // Textos de cada botón: completo si cabe, resumido si hay poco sitio
    // (lo decide el CSS con consultas de contenedor).
    const BATTLE_ACCESS_LABELS = {
        auto: { icon: '⚔', long: 'RETOMAR MANDO DEL ATAQUE', short: 'ATAQUE', aria: 'Retomar el mando del ataque' },
        'open-attacker': { icon: '⚔', long: 'RETOMAR ATAQUE', short: 'ATAQUE', aria: 'Retomar ataque' },
        defend: { icon: '🛡', long: 'TOMAR MANDO DE LA DEFENSA', short: 'DEFENSA', aria: 'Tomar el mando de la defensa' },
        'open-defender': { icon: '🛡', long: 'RETOMAR DEFENSA', short: 'DEFENSA', aria: 'Retomar defensa' }
    };

    function buildBattleAccessButton(entry) {
        const button = element('button', 'g7-campaign-battle-resume');
        button.type = 'button';
        button.dataset.key = entry.key;
        button.dataset.kind = entry.kind;
        button.dataset.battleId = entry.battle.battleId;
        button.classList.add(entry.side === 'defender' ? 'is-defense' : 'is-attack');
        button.classList.toggle('is-automatic', entry.kind === 'auto');

        const title = element('span', 'g7-campaign-battle-resume-title');
        title.append(
            element('span', 'g7-resume-icon', ''),
            element('span', 'g7-resume-long', ''),
            element('span', 'g7-resume-short', '')
        );

        const meta = element('span', 'g7-campaign-battle-resume-meta');
        meta.append(
            element('span', 'g7-resume-province', ''),
            element('span', 'g7-resume-progress', ''),
            element('span', 'g7-resume-time', '')
        );

        button.append(title, meta);
        return button;
    }

    function setNodeText(node, text) {
        if (node && node.textContent !== text) node.textContent = text;
    }

    function renderCampaignBattleAccess() {
        const host = get('g7CampaignMapSlot') || get('g7CampaignEntry');
        if (!host) return;

        let panel = get('g7CampaignBattleAccess');

        if (!panel) {
            panel = element('div', 'g7-campaign-battle-access');
            panel.id = 'g7CampaignBattleAccess';
            panel.setAttribute('role', 'group');
            panel.setAttribute('aria-label', 'Tus batallas en curso');
            panel.addEventListener('click', onBattleAccessClick);
            host.prepend(panel);
        }

        const me = myPlayer();
        const myTeam = state?.teams?.find(team => team.playerId === me?.id) || null;
        const attacks = [];
        const defenses = [];
        const active = (battles || []).filter(battle => battle.status === 'ACTIVE');

        for (const battle of active) {
            // Batallas que dirijo y no tengo abiertas (la abierta ya está en
            // pantalla).
            if (battle.viewerSide && battle.battleId !== currentOpenCampaignBattleId) {
                const entry = {
                    key: `open:${battle.battleId}`,
                    kind: `open-${battle.viewerSide}`,
                    battle,
                    side: battle.viewerSide
                };
                (battle.viewerSide === 'defender' ? defenses : attacks).push(entry);
                continue;
            }

            if (!myTeam || battle.viewerSide) continue;

            // Ataques de mi país que siguen en automático.
            if (battle.attackerAutomatic && battle.attackerNationId === myTeam.nationId) {
                attacks.push({ key: `auto:${battle.battleId}`, kind: 'auto', battle, side: 'attacker' });
            }

            // Defensas de mi país que dirige la IA.
            if (battle.defenderNationId === myTeam.nationId && !battle.defenderPlayerId) {
                defenses.push({ key: `defend:${battle.battleId}`, kind: 'defend', battle, side: 'defender' });
            }
        }

        // Ataques a la izquierda y defensas a su derecha, en una sola línea.
        const entries = [...attacks, ...defenses];

        const existing = new Map(
            [...panel.children].map(child => [child.dataset.key, child])
        );

        entries.forEach((entry, index) => {
            let button = existing.get(entry.key);
            existing.delete(entry.key);
            if (!button) button = buildBattleAccessButton(entry);

            const { battle, side } = entry;
            const labels = BATTLE_ACCESS_LABELS[entry.kind];
            const province = battle.provinceName || 'Provincia';
            const progress = battleProgressFor(battle, side);
            const remaining = battleRemainingText(battle);

            const [titleNode, metaNode] = button.children;
            const [iconNode, longNode, shortNode] = titleNode.children;
            const [provinceNode, progressNode, timeNode] = metaNode.children;

            setNodeText(iconNode, labels.icon);
            setNodeText(longNode, labels.long);
            setNodeText(shortNode, labels.short);
            setNodeText(provinceNode, province);
            setNodeText(progressNode, `${progress} %`);
            setNodeText(timeNode, remaining);
            timeNode.hidden = !remaining;

            const label = `${labels.aria}: ${province}, ${progress} % de avance${remaining ? `, quedan ${remaining}` : ''}`;
            if (button.getAttribute('aria-label') !== label) button.setAttribute('aria-label', label);
            if (button.title !== label) button.title = label;

            // Aviso visual si la batalla se está perdiendo.
            button.classList.toggle('is-danger', progress < 40);

            const pendingUntil = Number(button.dataset.pendingUntil) || 0;
            const pending = entry.kind !== `open-${side}` && pendingUntil > Date.now();
            if (!pending && button.dataset.pendingUntil) delete button.dataset.pendingUntil;
            if (button.disabled !== pending) button.disabled = pending;

            // Solo se mueve si no está ya en su sitio.
            if (panel.children[index] !== button) {
                panel.insertBefore(button, panel.children[index] || null);
            }
        });

        for (const stale of existing.values()) stale.remove();

        panel.dataset.count = String(entries.length);
        panel.hidden = entries.length === 0;
    }

    // Franja bajo la sala durante la guerra: país, clan y puesto actual.
    function renderMyStatus() {
        const strip = get('g7CampaignMyStatus');
        if (!strip) return;

        const me = myPlayer();
        const myTeam = state?.teams?.find(team => team.playerId === me?.id) || null;
        const visible = state?.phase === 'ACTIVE' && Boolean(myTeam);

        strip.hidden = !visible;
        if (!visible) return;

        const clanId = myTeam.clanId || me?.clanId || null;
        const clan = catalog?.clans?.find(item => item.id === clanId) || null;
        const position = Number(state.viewerPosition);

        const setText = (id, text) => {
            const node = get(id);
            if (node && node.textContent !== text) node.textContent = text;
        };

        setText('g7MyStatusNation', myTeam.nationName || '—');
        setText('g7MyStatusClan', clan?.name || '—');
        setText('g7MyStatusRank', Number.isInteger(position) && position > 0 ? `${position}.º` : '—');

        const swatch = get('g7MyStatusSwatch');
        if (swatch) swatch.style.background = nationColor(myTeam);

        strip.classList.toggle('is-eliminated', Boolean(myTeam.eliminated));
    }

    // Compara con lo último observado y avisa de lo que ha cambiado.
    function observeCampaign() {
        if (!Events || !experience) return;

        const current = Events.observe(state, battles);

        if (observedCampaign && current) {
            const events = Events.diffCampaign(observedCampaign, current);
            if (events.length) {
                experience.notify(events);
                if (events.some(item => item.type === 'under_attack')) experience.showTip('under_attack');
            }
        }

        observedCampaign = current;

        if (!state) return;
        if (state.phase === 'LOBBY') {
            lowTimeWarned = false;
            experience.showTip('lobby');
        } else if (state.phase === 'ACTIVE') {
            experience.showTip('war');
        } else if (state.phase === 'FINISHED' && state.finalResult) {
            experience.showTip('finished');
        }
    }

    function render() {
        if (!state || !catalog || !world) return;

        // Identifica las fases posteriores al lobby para compactar la vista.
        const campaignEntry = get('g7CampaignEntry');

        campaignEntry?.classList.toggle(
            'g7-is-war',
            ['ALLOCATING', 'ACTIVE', 'FINISHED'].includes(
                String(state.phase || '').toUpperCase()
            )
        );

        const roomCode = get('g7CampaignRoomCode');
        if (roomCode) roomCode.textContent = state.roomName || state.roomId || '—';

        renderPhase();
        renderPlayers();
        renderModes();
        renderNations();
        renderStandings();
        renderMyStatus();
        renderElimination();
        renderClans();
        renderStartButton();
        renderWar();
        syncCampaignMap();
        renderCampaignBattleAccess();

        if (currentOpenCampaignBattleId) {
            const openedBattle = battles.find(
                battle => battle.battleId === currentOpenCampaignBattleId
            );

            if (openedBattle) {
                window.guerra7Combat?.updateCampaignBattle?.(
                    attachCampaignTeam(openedBattle)
                );
            }
        }

        observeCampaign();
    }

    function leave() {
        const playerId = window.app?.myPlayerId;
        const roomId = window.app?.currentRoomId;

        // Siempre se avisa: el servidor identifica al jugador por su
        // conexión y lo saca de la sala (la plaza queda libre).
        socket.emit('guerra7_campaign_detach', {
            ...(playerId ? { playerId } : {}),
            ...(roomId ? { roomId } : {})
        });

        // La plaza ya no existe: se olvidan las credenciales guardadas para
        // no intentar recuperarla. Volver a entrar ocupa un hueco libre.
        for (const suffix of ['_playerId', '_roomId', '_resumeToken']) {
            try { localStorage.removeItem('guerra7' + suffix); } catch (_) { /* sin almacenamiento */ }
        }
        resetLocalCampaign();
    }

    // Limpia el estado local y vuelve al hub sin tocar las credenciales
    // guardadas ni avisar al servidor.
    function resetLocalCampaign() {
        restoreCampaignMapLayout();
        clearCampaignSyncTimeout();

        battles = [];
        state = null;
        observedCampaign = null;
        lowTimeWarned = false;
        selectedMapProvinceId = null;
        currentOpenCampaignBattleId = null;
        pendingCampaignBattleId = null;
        armySavePending = false;

        window.guerra7Combat?.setCampaignRoom?.(false);
        window.guerra7Combat?.openMap?.();
        window.guerra7?.clearCampaignState?.();

        window.app.myPlayerId = null;
        window.app.currentRoom = null;
        window.app.currentRoomId = null;

        window.app.showScreen('hubScreen');
        socket.emit('requestHubRooms');
    }

    function init() {
        // Dentro de una sala se entra directo al lobby, no al entrenamiento.
        window.guerra7Combat?.setCampaignRoom?.(true);

        if (!initialized) {
            initialized = true;

            experience?.bindControls();

            // El desplegable de mapas se cierra al tocar fuera o con Escape.
            document.addEventListener('click', event => {
                if (mapMenuOpen && !event.target.closest?.('#g7CampaignMapChoice')) setMapMenuOpen(false);
            });
            document.addEventListener('keydown', event => {
                if (event.key === 'Escape' && mapMenuOpen) setMapMenuOpen(false);
            });

            get('g7CampaignEntry')?.addEventListener('click', event => {
                const button = event.target.closest('[data-g7-action]');
                if (!button || button.disabled) return;

                const action = button.dataset.g7Action;

                if (action === 'toggle-map-menu') {
                    setMapMenuOpen(!mapMenuOpen);
                } else if (action === 'set-map') {
                    setMapMenuOpen(false);
                    send({
                        type: 'setMap',
                        mapId: button.dataset.mapId
                    });
                } else if (action === 'duration-step') {
                    const options = state?.campaignDurationOptions || [];
                    const next = options[options.indexOf(Number(state?.campaignDurationMinutes)) + Number(button.dataset.step)];
                    if (next) send({ type: 'setDuration', minutes: next });
                } else if (action === 'difficulty-step') {
                    const options = (state?.aiDifficultyOptions || []).map(option => option.id);
                    const next = options[options.indexOf(state?.aiDifficulty) + Number(button.dataset.step)];
                    if (next) send({ type: 'setDifficulty', level: next });
                } else if (action === 'set-clan-mode') {
                    send({
                        type: 'setClanSelectionMode',
                        mode: button.dataset.mode
                    });
                } else if (action === 'set-mode') {
                    send({
                        type: 'setSelectionMode',
                        mode: button.dataset.mode
                    });
                } else if (action === 'select-nation') {
                    send({
                        type: 'selectNation',
                        nationId: button.dataset.nationId
                    });
                } else if (action === 'select-clan') {
                    send({
                        type: 'selectClan',
                        clanId: button.dataset.clanId
                    });
                } else if (action === 'claim-nation') {
                    send({
                        type: 'claimNation',
                        nationId: button.dataset.nationId
                    });
                } else if (action === 'toggle-army-unit') {
                    const me = myPlayer();

                    const team = (state?.teams || []).find(
                        item => item.playerId === me?.id
                    );

                    if (!team || armySavePending) return;

                    const unlocked = new Set(team.unlockedUnitIds || []);
                    const unitId = button.dataset.unitId;

                    if (!unlocked.has(unitId)) {
                        feedback('Esa unidad no está desbloqueada.', true);
                        return;
                    }

                    const selected = new Set(team.selectedUnitIds || []);
                    const maximum = catalog?.rules?.maximumSelectedUnitTypes || 6;

                    if (selected.has(unitId)) {
                        if (selected.size <= 1) {
                            feedback('El ejército debe conservar al menos una unidad.', true);
                            return;
                        }

                        selected.delete(unitId);
                    } else {
                        if (selected.size >= maximum) {
                            feedback(`El máximo permitido es ${maximum} tipos de unidad.`, true);
                            return;
                        }

                        selected.add(unitId);
                    }

                    armySavePending = true;
                    renderArmy();

                    send({
                        type: 'setArmy',
                        selectedUnitIds: Array.from(selected)
                    });

                    feedback('Guardando la composición del ejército...');
                } else if (action === 'start-war') {
                    send({ type: 'startWar' });
                } else if (action === 'rematch') {
                    send({ type: 'rematch' });
                } else if (action === 'exit-campaign') {
                    leave();
                }
            });

            socket.on('guerra7CampaignState', next => {
                clearCampaignSyncTimeout();

                try {
                    state = next;
                    armySavePending = false;
                    render();
                    // Sin aviso de «sala sincronizada»: se limpia cualquier mensaje anterior.
                    feedback('');
                } catch (error) {
                    console.error('[Guerra 7] Error renderizando estado de campaña:', error);
                    feedback(
                        'El servidor ha respondido, pero ha fallado la interfaz: ' +
                        (error.message || 'Error de renderizado'),
                        true
                    );
                }
            });

            socket.on('guerra7CampaignUnitUnlocked', purchase => {
                if (!state || !purchase?.team) return;

                const targetTeam = (state.teams || []).find(
                    item => item.nationId === purchase.team.nationId
                );

                if (targetTeam) {
                    targetTeam.crowns = Number(purchase.team.crowns) || 0;
                    targetTeam.unlockedUnitIds = [
                        ...(purchase.team.unlockedUnitIds || [])
                    ];
                    targetTeam.selectedUnitIds = [
                        ...(purchase.team.selectedUnitIds || [])
                    ];
                }

                renderArmy();
            });

            socket.on('guerra7CampaignSyncReady', () => {
                clearCampaignSyncTimeout();
            });

            socket.on('guerra7CampaignSyncError', error => {
                clearCampaignSyncTimeout();

                feedback(
                    typeof error === 'string'
                        ? error
                        : error?.message || 'No se pudo sincronizar la sala.',
                    true
                );
            });

            socket.on('guerra7CampaignAllocation', next => {
                state = next;
                render();
                feedback('Asignando los territorios iniciales. La guerra comenzará en cinco segundos.');
            });

            socket.on('guerra7CampaignStarted', next => {
                state = next;
                render();
                feedback('');
            });

            socket.on('guerra7CampaignRematch', next => {
                state = next;
                battles = [];
                render();
                feedback('Revancha preparada: elegid clan y nación y que empiece otra guerra.');
            });

            // Tropa de capital: llega al conquistar una capital.
            socket.on('guerra7CapitalReward', payload => {
                const province = String(payload?.provinceName || 'la capital');
                if (payload?.random && payload?.unitName) {
                    feedback(
                        `🎲 ¡Suerte! Tras la batalla de ${province} se te une: ${payload.unitName}.` +
                        (payload.autoSelected ? ' Ya está en tu ejército.' : ' Añádela desde tu ejército.')
                    );
                } else if (payload?.unitName) {
                    feedback(
                        `🏰 Al tomar ${province} se te une: ${payload.unitName}.` +
                        (payload.autoSelected ? ' Ya está en tu ejército.' : ' Añádela desde tu ejército.')
                    );
                } else if (Number(payload?.crowns) > 0) {
                    feedback(`🏰 Al tomar ${province} recibes ${Number(payload.crowns)} 👑 (ya tienes las tropas de capital).`);
                }
            });

            socket.on('guerra7CampaignEliminated', payload => {
                feedback(`${payload?.nationName || 'Tu nación'} ha sido eliminada.`, true);
            });

            socket.on('guerra7CampaignFinished', next => {
                state = next;
                render();
                feedback('La campaña ha terminado. Resolviendo las últimas batallas...');
            });


            socket.on('guerra7CampaignBattleState', next => {
                // El servidor solo envía el snapshot a los participantes y,
                // en batallas terminadas, una única vez: se conserva el
                // último recibido para poder abrir el resultado más tarde.
                const previousSnapshots = new Map(
                    battles
                        .filter(battle => battle.snapshot)
                        .map(battle => [battle.battleId, battle.snapshot])
                );

                const incomingBattles = (Array.isArray(next?.battles)
                    ? next.battles
                    : []
                ).map(battle =>
                    battle.snapshot || !previousSnapshots.has(battle.battleId)
                        ? battle
                        : { ...battle, snapshot: previousSnapshots.get(battle.battleId) }
                );

                const signature = list => list
                    .map(battle => [
                        battle.battleId,
                        battle.provinceId,
                        battle.status,
                        battle.viewerSide,
                        battle.attackerAutomatic ? 'auto' : '',
                        battle.mapProgress
                    ].join(':'))
                    .sort()
                    .join('|');

                const battlesChanged =
                    signature(battles) !== signature(incomingBattles);

                let ownershipChanged = false;

                if (
                    state &&
                    Array.isArray(next?.provinces)
                ) {
                    const previousProvinces = state.provinces || [];

                    ownershipChanged = next.provinces.some(province => {
                        const previous = previousProvinces.find(
                            item => item.id === province.id
                        );

                        return previous?.ownerCountryId !== province.ownerCountryId;
                    });

                    if (ownershipChanged) {
                        state.provinces = next.provinces;
                        renderTerritories();
                    }
                }

                battles = incomingBattles;

                if (currentOpenCampaignBattleId) {
                    const openedBattle = battles.find(
                        battle => battle.battleId === currentOpenCampaignBattleId
                    );

                    if (openedBattle) {
                        window.guerra7Combat?.updateCampaignBattle?.(
                            attachCampaignTeam(openedBattle)
                        );
                    }
                }

                tryOpenPendingCampaignBattle();

                renderCampaignBattleAccess();

                if (battlesChanged || ownershipChanged) {
                    renderTeams();
                    renderArmy();
                }

                syncCampaignMap(battlesChanged || ownershipChanged);
                observeCampaign();
            });

            socket.on('guerra7CampaignAttackCreated', next => {
                pendingCampaignBattleId = next?.battleId || null;

                feedback(
                    'Ataque iniciado contra ' +
                    (next?.provinceName || 'el territorio seleccionado') +
                    '.'
                );

                tryOpenPendingCampaignBattle();
            });

            socket.on('guerra7CampaignAttackResumed', next => {
                pendingCampaignBattleId = next?.battleId || null;

                feedback(
                    'Vuelves a dirigir el ataque contra ' +
                    (next?.provinceName || 'la provincia') +
                    '.'
                );

                tryOpenPendingCampaignBattle();
            });

            socket.on('guerra7CampaignDefenseStarted', next => {
                pendingCampaignBattleId = next?.battleId || null;

                feedback(
                    'Has tomado el control de la defensa de ' +
                    (next?.provinceName || 'la provincia') +
                    '.'
                );

                tryOpenPendingCampaignBattle();
            });

            socket.on('guerra7CampaignBattleError', message => {
                feedback(
                    typeof message === 'string'
                        ? message
                        : 'No se pudo ejecutar la orden de combate.',
                    true
                );

                syncCampaignMap(true);
            });

            // Otra conexión (otra pestaña o un socket nuevo tras una caída)
            // ha recuperado esta plaza. No se borran las credenciales:
            // localStorage es compartido y ya contiene el token nuevo.
            socket.on('guerra7SessionReplaced', info => {
                if (window.app?.currentRoom !== 'guerra7') return;
                resetLocalCampaign();
                alert(info?.message || 'Tu partida se ha abierto en otra conexión.');
            });

            socket.on('guerra7CampaignError', message => {
                armySavePending = false;

                feedback(
                    typeof message === 'string' ? message : 'No se pudo ejecutar la acción.',
                    true
                );

                syncCampaignMap(true);
            });

            if (!timerInterval) {
                timerInterval = setInterval(renderClock, 1000);
            }
        }

        // Sincronizar la sala inmediatamente, sin esperar al mapa.
        requestCampaignSync();

        // Cargar el catálogo y el modelo político de forma independiente.
        loadSources()
            .then(() => {
                if (state) render();
            })
            .catch(error => {
                console.error(
                    '[Guerra 7] No se pudieron cargar las fuentes de campaña:',
                    error
                );
                feedback(
                    error.message || 'No se pudo cargar el lobby de Guerra 7.',
                    true
                );
            });

        // La cartografía se inicializa en paralelo y no bloquea Socket.IO.
        if (typeof window.guerra7?.init === 'function') {
            Promise.resolve()
                .then(() => window.guerra7.init())
                .then(() => {
                    if (state) syncCampaignMap();
                })
                .catch(error => {
                    console.error(
                        '[Guerra 7] No se pudo inicializar la cartografía:',
                        error
                    );
                });
        }
    }

    // Refresca el estado sin volver a unirse (p. ej. al volver a la pestaña).
    function resync() {
        if (!initialized || window.app?.currentRoom !== 'guerra7') return;
        requestCampaignSync();
    }

    window.guerra7Campaign = { init, leave, resync };

    if (window.app) {
        window.app.guerra7Campaign = window.guerra7Campaign;
    }
})();
