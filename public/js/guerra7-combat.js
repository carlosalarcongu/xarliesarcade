(() => {
    'use strict';

    const API = '/api/guerra7/battles';
    const Sprites = window.guerra7CombatSprites;
    const View = window.guerra7CombatView;
    const FIELD_LENGTH_M = 12;
    const LANE_COUNT = 4;
    const POLL_INTERVAL_MS = 200;

    let catalog = null;
    let selectedClanId = null;
    let selectedUnitIds = [];

    let battleId = null;
    let accessToken = null;
    let snapshot = null;

    let polling = false;
    let pollTimer = null;
    let lastAnimatedSnapshot = null;
    let lastSnapshotReceivedAt = 0;
    let unitInterpolation = [];
    let projectileInterpolation = [];
    // Animaciones del campo (dic 2026): bajas y llegadas al frente del último
    // snapshot, y última vez que cada unidad se movió (para la animación de
    // andar sin parpadeos entre snapshots).
    let deadUnitIds = new Set();
    let advancedUnitIds = new Set();
    const unitLastMovedAt = new Map();
    const DEATH_ANIMATION_MS = 750;

    let unitInterpolationStartedAt = 0;
    let unitInterpolationDurationMs = 0;
    let unitAnimationFrame = null;

    let attackAnimations = new Map();
    // Último disparo de cada tirador con arco: de ahí sale el tensado.
    const bowShots = new Map();
    let seenCombatEventKeys = new Set();

    let territoryCatalog = null;
    let battleTerritory = null;

    let victoryTroops = [];
    let victoryStartedAt = 0;

    // Orden manual pendiente mientras termina la recarga de la unidad.
    let pendingManualLaunchUnitId = null;
    let manualSelectionInFlight = false;
    let manualLaunchInFlight = false;

    let pendingSettingsFlushInFlight = false;

    let pendingBattleSettings = {
        unitTypeId: null,
        laneIndex: null,
        speedMultiplier: null
    };

    let lastScoreSnapshot = null;
    let scoreInterpolation = null;

    let battleClockSnapshot = null;
    let battleClockBaseElapsedMs = 0;
    let battleClockStartedAt = 0;
    let pauseRequestInFlight = false;
    let currentView = 'map';
    let creatingBattle = false;
    let featureEnabled = true;
    let gameMode = 'simulation';
    let campaignAdapter = null;
    // Colores de nación de la batalla (solo campaña); vacíos = rojo/azul.
    let battleColors = { attacker: '', defender: '' };
    let battleColorKey = '';

    function setBattleColors(attacker, defender) {
        const valid = value => /^#[0-9a-f]{6}$/i.test(String(value || '')) ? value : '';
        battleColors = { attacker: valid(attacker), defender: valid(defender) };
        battleColorKey = `${battleColors.attacker}|${battleColors.defender}`;
        Sprites.setTeamColors?.(battleColors);
    }
    // Si el jugador está dentro de una sala de Guerra 7 se muestra siempre
    // el lobby de la campaña, sea cual sea la modalidad global del panel
    // (y también mientras se carga el catálogo, que arranca en simulación).
    let inCampaignRoom = false;

    const ABILITY_DESCRIPTIONS = Object.freeze({
        shield_protection:
            'Reduce un 20 % el daño recibido.',
        spike_trail:
            'Deja obstáculos de pinchos cada 0,5 metros. Permanecen 20 segundos y ralentizan un 25 % durante 1 segundo.',
        fireball_splash:
            'Provoca daño secundario en un radio de 1 metro, equivalente al 10 % del daño principal.',
        area_healing:
            'Cura un 10 % de la vida máxima de los aliados cada 3 segundos. Alcance de selección: 5 metros; radio: 1,5 metros.',
        conversion:
            'Judas puede convertir una unidad enemiga en aliada. Tras convertirla, espera 10 segundos antes de volver a actuar y después dispara cada 5 segundos.',
        boulder_knockback:
            'Cada 8 segundos lanza una roca que recorre todo el carril, golpea a cada enemigo una vez y lo empuja 5 metros hacia su base. Una tropa empujada no puede volver a serlo durante 5 segundos.',
        catapult_splash:
            'Se despliega a 1 metro de su base y nunca avanza. Cada 7 segundos lanza una piedra que hace todo su daño en 2 metros alrededor del impacto.'
    });

    const get = id => document.getElementById(id);

    function escapeHtml(value) {
        return String(value ?? '').replace(/[&<>"']/g, char => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        })[char]);
    }

    function setHidden(element, hidden) {
        if (element) element.classList.toggle('hidden', hidden);
    }

    function setFeedback(id, message, isError = false) {
        const element = get(id);
        if (!element) return;

        element.textContent = message;
        element.classList.toggle('is-error', isError);
    }

    function setView(view) {
        if (
            !featureEnabled &&
            view !== 'map' &&
            !(view === 'arena' && campaignAdapter)
        ) {
            view = 'map';
        }

        currentView = view;

        document.documentElement.classList.toggle(
            'g7-arena-active',
            view === 'arena'
        );

        document.documentElement.classList.toggle(
            'g7-landing-active',
            view === 'map'
        );

        if (view !== 'arena') {
            pendingManualLaunchUnitId = null;
            manualSelectionInFlight = false;

            pendingBattleSettings = {
                unitTypeId: null,
                laneIndex: null,
                speedMultiplier: null
            };

            pendingSettingsFlushInFlight = false;
        }

        const isMap = view === 'map';
        const showCampaign = inCampaignRoom || gameMode === 'campaign';

        setHidden(
            get('g7CombatEntry'),
            !isMap || showCampaign || gameMode !== 'simulation'
        );

        setHidden(
            get('g7Encyclopedia'),
            !isMap || showCampaign || gameMode !== 'simulation'
        );

        setHidden(
            get('g7CampaignEntry'),
            !isMap || !showCampaign
        );

        placeTerritoryInfo(showCampaign);

        setHidden(
            document.querySelector('#guerra7Screen .g7-layout'),
            !isMap
        );

        setHidden(
            get('g7CombatPreparation'),
            view !== 'preparation' || !featureEnabled
        );

        setHidden(
            get('g7CombatArena'),
            view !== 'arena' || (!featureEnabled && !campaignAdapter)
        );
    }

    async function request(path, options = {}) {
        const headers = {
            Accept: 'application/json',
            ...(options.headers || {})
        };

        if (accessToken) {
            headers.Authorization = `Bearer ${accessToken}`;
        }

        if (options.body !== undefined) {
            headers['Content-Type'] = 'application/json';
        }

        const response = await fetch(`${API}${path}`, {
            ...options,
            headers,
            cache: 'no-store'
        });

        let payload = {};
        try {
            payload = await response.json();
        } catch {
            // Algunas respuestas, como DELETE, no contienen JSON.
        }

        if (!response.ok) {
            throw new Error(
                payload.error ||
                `La solicitud ha fallado (HTTP ${response.status}).`
            );
        }

        return payload;
    }

    function findUnit(unitId) {
        return catalog?.units.find(unit => unit.id === unitId) || null;
    }

    function findClan(clanId) {
        return catalog?.clans.find(clan => clan.id === clanId) || null;
    }

    async function loadCatalog() {
        if (catalog) return;

        setFeedback('g7PreparationFeedback', 'Consultando el catálogo militar...');

        const payload = await request('/catalog');

        if (
            !Array.isArray(payload.clans) ||
            payload.clans.length < 1 ||
            !Array.isArray(payload.units) ||
            payload.units.length < 1 ||
            payload.rules?.maximumSelectedUnitTypes !== 6
        ) {
            throw new Error('El catálogo de combate recibido no tiene una estructura válida.');
        }

        catalog = payload;
        gameMode = ['simulation', 'campaign'].includes(payload.features?.gameMode)
            ? payload.features.gameMode
            : payload.features?.battleSimulationEnabled === false
                ? 'simulation'
                : 'simulation';

        featureEnabled = gameMode === 'simulation';

        selectedClanId = catalog.clans[0].id;
        selectedUnitIds = [...catalog.clans[0].initialUnitIds];

        renderPreparation();
        renderEncyclopedia();
    }

    function getAbilityIds(abilities) {
        return View.getAbilityIds(abilities);
    }

    function renderEncyclopedia() {
        if (!catalog) return;

        const container = get('g7ClanEncyclopedia');
        if (!container) return;

        container.innerHTML = catalog.clans.map(clan => {
            const units = clan.initialUnitIds
                .map(findUnit)
                .filter(Boolean);

            const panelId = 'g7ClanUnits-' +
                String(clan.id).replace(/[^a-zA-Z0-9_-]/g, '-');

            const unitHtml = units.map(unit => {
                const abilityIds = getAbilityIds(unit.abilities);

                const abilitiesHtml = abilityIds.length
                    ? `
                        <div class="g7-encyclopedia-abilities">
                            <span>HABILIDADES ESPECIALES</span>
                            <ul>
                                ${abilityIds.map(id => `
                                    <li>
                                        <strong>${escapeHtml(id.replaceAll('_', ' '))}:</strong>
                                        ${escapeHtml(
                                            ABILITY_DESCRIPTIONS[id] ||
                                            'Habilidad especial definida para esta unidad.'
                                        )}
                                    </li>
                                `).join('')}
                            </ul>
                        </div>
                    `
                    : '';

                const identityId = unit.appearance?.combatIdentityUnitId;
                const identity = identityId ? findUnit(identityId) : null;

                const identityHtml = identity
                    ? `<p class="g7-encyclopedia-identity">
                        Identidad de combate: ${escapeHtml(identity.name)}
                       </p>`
                    : '';

                return `
                    <article class="g7-encyclopedia-unit">
                        <div class="g7-encyclopedia-unit-top">
                            <span class="g7-encyclopedia-unit-kind">
                                ${unit.shared ? 'TROPA COMÚN' : 'TROPA EXCLUSIVA'}
                            </span>
                            <span class="g7-encyclopedia-unit-role">
                                ${escapeHtml(unit.role || 'Unidad militar')}
                            </span>
                        </div>

                        <h4>${escapeHtml(unit.name)}</h4>

                        <div class="g7-encyclopedia-stats">
                            <span>
                                <strong>${escapeHtml(unit.health)}</strong>
                                Vida
                            </span>
                            <span>
                                <strong>${escapeHtml(unit.damage)}</strong>
                                Daño
                            </span>
                            <span>
                                <strong>${escapeHtml(unit.speedMps)} m/s</strong>
                                Velocidad
                            </span>
                            <span>
                                <strong>${escapeHtml(
                                    Number.isFinite(unit.launchCooldownMs)
                                        ? (unit.launchCooldownMs / 1000).toFixed(1) + ' s'
                                        : '—'
                                )}</strong>
                                Recarga
                            </span>
                        </div>

                        ${identityHtml}
                        ${abilitiesHtml}
                    </article>
                `;
            }).join('');

            return `
                <article class="g7-encyclopedia-clan">
                    <button
                        type="button"
                        class="g7-encyclopedia-clan-toggle"
                        data-g7-clan-toggle
                        aria-expanded="false"
                        aria-controls="${escapeHtml(panelId)}"
                    >
                        <span class="g7-clan-card-content">
                            <span class="g7-clan-card-kicker">ARCHIVO MILITAR</span>
                            <strong>${escapeHtml(clan.name)}</strong>
                            <small>
                                5 tropas · 3 comunes · 2 exclusivas
                            </small>
                            ${clan.doctrine
                                ? `<small class="g7-clan-card-doctrine">Doctrina «${escapeHtml(clan.doctrine.name)}»: ${escapeHtml(clan.doctrine.description)}</small>`
                                : ''}
                        </span>
                        <span class="g7-clan-card-chevron" aria-hidden="true">+</span>
                    </button>

                    <div
                        id="${escapeHtml(panelId)}"
                        class="g7-encyclopedia-units"
                        hidden
                    >
                        ${unitHtml}
                    </div>
                </article>
            `;
        }).join('');
    }

    function renderPreparation() {
        if (!catalog) return;

        const clanContainer = get('g7ClanChoices');
        const unitContainer = get('g7UnitChoices');
        const slotsContainer = get('g7ArmySlots');

        clanContainer.innerHTML = catalog.clans.map(clan => `
            <button
                type="button"
                class="g7-clan-choice ${clan.id === selectedClanId ? 'is-active' : ''}"
                data-g7-clan="${escapeHtml(clan.id)}"
                aria-pressed="${clan.id === selectedClanId}"
            >
                <strong>${escapeHtml(clan.name)}</strong>
                <small>5 unidades iniciales · 2 exclusivas</small>
            </button>
        `).join('');

        const clan = findClan(selectedClanId);
        if (!clan) return;

        slotsContainer.innerHTML = Array.from({
            length: catalog.rules.maximumSelectedUnitTypes
        }, (_, index) => {
            const unitId = selectedUnitIds[index];
            const unit = unitId ? findUnit(unitId) : null;

            return unit
                ? `
                    <div class="g7-army-slot">
                        <span>POSICIÓN ${index + 1}</span>
                        <strong>${escapeHtml(unit.name)}</strong>
                    </div>
                `
                : `
                    <div class="g7-army-slot is-empty">
                        <span>POSICIÓN ${index + 1}</span>
                        <strong>VACÍO</strong>
                    </div>
                `;
        }).join('');

        unitContainer.innerHTML = clan.initialUnitIds.map(unitId => {
            const unit = findUnit(unitId);
            if (!unit) return '';

            const selected = selectedUnitIds.includes(unitId);
            const attack = unit.attack
                ? `${unit.attack.mode === 'melee' ? 'Cuerpo a cuerpo' : 'Alcance ' + unit.attack.rangeM + ' m'}`
                : 'Sin ataque directo';

            return `
                <button
                    type="button"
                    class="g7-unit-choice ${selected ? 'is-selected' : ''}"
                    data-g7-unit="${escapeHtml(unit.id)}"
                    aria-pressed="${selected}"
                >
                    <span class="g7-choice-mark">${selected ? '✓' : '+'}</span>
                    <strong>${escapeHtml(unit.name)}</strong>
                    <small>
                        ${unit.health} PV · ${unit.damage} daño ·
                        ${unit.speedMps} m/s<br>
                        ${escapeHtml(attack)} · Lanzamiento ${(
                            unit.launchCooldownMs / 1000
                        ).toFixed(2)} s
                    </small>
                </button>
            `;
        }).join('');

        const max = catalog.rules.maximumSelectedUnitTypes;
        setFeedback(
            'g7PreparationFeedback',
            `${selectedUnitIds.length}/${max} tipos seleccionados. ` +
            `${clan.name}: ${clan.initialUnitIds.length} unidades desbloqueadas.`
        );

        get('g7CreateBattle').disabled =
            selectedUnitIds.length < 1 || creatingBattle;
    }

    function selectClan(clanId) {
        const clan = findClan(clanId);
        if (!clan || clanId === selectedClanId) return;

        selectedClanId = clanId;
        selectedUnitIds = [...clan.initialUnitIds];
        renderPreparation();
    }

    function toggleUnit(unitId) {
        const clan = findClan(selectedClanId);
        if (!clan || !clan.initialUnitIds.includes(unitId)) return;

        if (selectedUnitIds.includes(unitId)) {
            if (selectedUnitIds.length === 1) {
                setFeedback(
                    'g7PreparationFeedback',
                    'El ejército debe contener al menos un tipo de unidad.',
                    true
                );
                return;
            }

            selectedUnitIds = selectedUnitIds.filter(id => id !== unitId);
        } else {
            if (selectedUnitIds.length >= catalog.rules.maximumSelectedUnitTypes) {
                setFeedback(
                    'g7PreparationFeedback',
                    'Has alcanzado el máximo de seis tipos de unidad.',
                    true
                );
                return;
            }

            selectedUnitIds.push(unitId);
        }

        renderPreparation();
    }

    async function loadTerritoryCatalog() {
        if (territoryCatalog) return territoryCatalog;

        const [mapResponse, worldResponse] = await Promise.all([
            fetch('/api/maps/volcanic', {
                headers: { Accept: 'application/json' },
                cache: 'no-store'
            }),
            fetch('/api/guerra7/world', {
                headers: { Accept: 'application/json' },
                cache: 'no-store'
            })
        ]);

        if (!mapResponse.ok || !worldResponse.ok) {
            throw new Error(
                'No se pudieron cargar los territorios de Eldoria.'
            );
        }

        const [map, world] = await Promise.all([
            mapResponse.json(),
            worldResponse.json()
        ]);

        if (
            !Array.isArray(map.provinces) ||
            map.provinces.length !== 16 ||
            !Array.isArray(world.countries) ||
            world.countries.length !== 6
        ) {
            throw new Error(
                'Los datos territoriales de Eldoria no son válidos.'
            );
        }

        const countries = new Map(
            world.countries.map(country => [country.id, country])
        );

        const locations = map.provinces.map(province => ({
            province,
            country: countries.get(province.zoneId)
        })).filter(item => item.country);

        if (!locations.length) {
            throw new Error('No hay provincias con país asociado.');
        }

        territoryCatalog = {
            locations,
            countries: world.countries
        };

        return territoryCatalog;
    }

    function chooseBattleTerritory() {
        const locations = territoryCatalog?.locations || [];

        if (!locations.length) {
            battleTerritory = null;
            return;
        }

        const index = Math.floor(Math.random() * locations.length);
        battleTerritory = locations[index];
    }

    async function startBattle() {
        if (creatingBattle || !catalog || !selectedClanId) return;

        creatingBattle = true;
        get('g7CreateBattle').disabled = true;
        setFeedback('g7PreparationFeedback', 'Creando batalla y preparando el rival...');

        try {
            await loadTerritoryCatalog();
            chooseBattleTerritory();

            const created = await request('/', {
                method: 'POST',
                body: JSON.stringify({
                    clanId: selectedClanId,
                    selectedUnitIds
                })
            });

            if (
                typeof created.battleId !== 'string' ||
                typeof created.accessToken !== 'string' ||
                !created.snapshot
            ) {
                throw new Error('La respuesta de creación de batalla está incompleta.');
            }

            battleId = created.battleId;
            accessToken = created.accessToken;
            snapshot = created.snapshot;

            lastAnimatedSnapshot = null;
            lastSnapshotReceivedAt = 0;
            unitInterpolation = [];
            projectileInterpolation = [];

            attackAnimations.clear();
            bowShots.clear();
            seenCombatEventKeys.clear();

            victoryTroops = [];
            victoryStartedAt = 0;

            setView('arena');
            setFeedback('g7BattleFeedback', 'Batalla iniciada. Simulación autoritativa en el servidor.');
            renderArena();
            schedulePoll();
        } catch (error) {
            setFeedback('g7PreparationFeedback', error.message, true);
        } finally {
            creatingBattle = false;
            get('g7CreateBattle').disabled = selectedUnitIds.length < 1;
        }
    }

    function playerTeam() {
        const id = campaignAdapter?.viewerSide || 'player';
        return snapshot?.teams.find(team => team.id === id) || null;
    }

    function opponentTeam() {
        const id = campaignAdapter
            ? (campaignAdapter.viewerSide === 'attacker' ? 'defender' : 'attacker')
            : 'opponent';

        return snapshot?.teams.find(team => team.id === id) || null;
    }

    function formatTime(milliseconds) {
        return View.formatTime(milliseconds);
    }

    function getTeamDisplayName(team, clan, fallback) {
        return View.getTeamDisplayName(team, clan, fallback);
    }

    function getTeamTerritoryLabel(team) {
        return View.getTeamTerritoryLabel(team);
    }

    // Atacante y defensor se muestran con el nombre del usuario: en campaña,
    // el jugador de cada nación; en el entrenamiento, el propio jugador
    // contra la CPU.
    function battleUserName(team) {
        const side = team?.id === 'defender' || team?.id === 'opponent' ? 'defender' : 'attacker';
        if (campaignAdapter) {
            return side === 'attacker'
                ? campaignAdapter.attackerPlayerName
                : campaignAdapter.defenderPlayerName;
        }
        return side === 'attacker'
            ? (window.app?.myPlayerName || 'Tú')
            : 'Rival CPU';
    }

    // Jugador de la sala cuyo bando lleva la IA o el lanzamiento automático:
    // «AUTO» junto a su nombre. Si él tiene las riendas, nada.
    function battleAutoTag(team) {
        if (!campaignAdapter || !team) return '';
        const side = team.id === 'defender' ? 'defender' : 'attacker';
        const isRoomPlayer = side === 'attacker'
            ? campaignAdapter.attackerIsRoomPlayer
            : campaignAdapter.defenderIsRoomPlayer;
        if (!isRoomPlayer) return '';
        return team.isCpu === true || team.autoLaunch === true ? ' · AUTO' : '';
    }

    function withUserName(team) {
        const base = typeof battleUserName(team) === 'string' ? battleUserName(team).trim() : '';
        const name = base ? base + battleAutoTag(team) : '';
        return name ? { ...team, playerDisplayName: name } : team;
    }

    function renderTeamIdentity(nameId, territoryId, team, clan, fallback) {
        const nameElement = get(nameId);
        const territoryElement = get(territoryId);

        if (nameElement) {
            nameElement.textContent = getTeamDisplayName(
                withUserName(team),
                clan,
                fallback
            );
        }

        if (territoryElement) {
            const territory = getTeamTerritoryLabel(team);

            territoryElement.textContent = territory;
            territoryElement.classList.toggle(
                'hidden',
                !territory
            );
        }
    }

    // «A vs B»; si ataca la IA en difícil o extremo, recuerda que le basta
    // con más del 60 % al acabar el tiempo.
    function campaignBattleTitle(publicBattle) {
        const title = `${campaignAdapter.attackerName} vs ${campaignAdapter.defenderName}`;
        const percent = Number(publicBattle?.attackerTimeVictoryPercent);
        return percent > 0
            ? `${title} · la IA atacante gana por tiempo con más del ${percent} %`
            : title;
    }

    function updateBattleClock(now = performance.now()) {
        if (!snapshot) return;

        const elapsed = snapshot.paused === true
            ? battleClockBaseElapsedMs
            : battleClockBaseElapsedMs +
                Math.max(0, now - battleClockStartedAt) *
                    (Number(snapshot.speedMultiplier) || 1) *
                    (Number(snapshot.pace) || 1);

        const maximum = Math.max(
            1,
            Number(snapshot.maxDurationMs) || 1
        );

        const remaining = Math.max(0, maximum - elapsed);
        const percentage = Math.max(
            0,
            Math.min(100, (remaining / maximum) * 100)
        );

        const timeElement = get('g7BattleTime');
        const clock = document.querySelector('.g7-arena-clock');

        if (timeElement) {
            timeElement.textContent = formatTime(remaining);
        }

        if (clock) {
            clock.style.setProperty(
                '--g7-time-fill',
                `${percentage}%`
            );
        }
    }

    function prepareBattleClock() {
        if (battleClockSnapshot !== snapshot) {
            battleClockSnapshot = snapshot;
            battleClockBaseElapsedMs =
                Number(snapshot.elapsedMs) || 0;
            battleClockStartedAt = performance.now();
        }

        updateBattleClock();
    }

    function updateScoreboardProgress(now = performance.now()) {
        if (!scoreInterpolation) return;

        const progress = Math.max(
            0,
            Math.min(
                1,
                (now - scoreInterpolation.startedAt) /
                    scoreInterpolation.durationMs
            )
        );

        // Curva ease-out suave, sin saltos entre snapshots.
        const eased = 1 - Math.pow(1 - progress, 3);

        const playerValue =
            scoreInterpolation.fromPlayer +
            (
                scoreInterpolation.toPlayer -
                scoreInterpolation.fromPlayer
            ) * eased;

        const opponentValue =
            scoreInterpolation.fromOpponent +
            (
                scoreInterpolation.toOpponent -
                scoreInterpolation.fromOpponent
            ) * eased;

        const playerBar = get('g7PlayerProgressBar');
        const opponentBar = get('g7OpponentProgressBar');

        if (playerBar) {
            playerBar.style.width = `${playerValue}%`;
        }

        if (opponentBar) {
            opponentBar.style.width = `${opponentValue}%`;
        }
    }

    function renderScoreboard() {
        const attacker = campaignAdapter
            ? snapshot.teams.find(team => team.id === 'attacker')
            : playerTeam();

        const defender = campaignAdapter
            ? snapshot.teams.find(team => team.id === 'defender')
            : opponentTeam();

        if (!attacker || !defender) return;

        const attackerClan = findClan(attacker.clanId);
        const defenderClan = findClan(defender.clanId);

        const progressOf = team => Math.max(
            0,
            Math.min(
                100,
                Number(
                    snapshot.progressByTeam?.[team.id] ??
                    (
                        team.id === 'defender' || team.id === 'opponent'
                            ? 100 - (Number(snapshot.progressPercent) || 0)
                            : snapshot.progressPercent
                    )
                ) || 0
            )
        );

        const attackerProgress = progressOf(attacker);
        const defenderProgress = progressOf(defender);

        renderTeamIdentity(
            'g7PlayerClanName',
            'g7PlayerTerritory',
            attacker,
            attackerClan,
            'ATACANTE'
        );

        renderTeamIdentity(
            'g7OpponentClanName',
            'g7OpponentTerritory',
            defender,
            defenderClan,
            'DEFENSOR'
        );

        get('g7PlayerProgress').textContent =
            `${attackerProgress.toFixed(1)}%`;

        get('g7OpponentProgress').textContent =
            `${defenderProgress.toFixed(1)}%`;

        if (lastScoreSnapshot !== snapshot) {
            const playerBar = get('g7PlayerProgressBar');
            const opponentBar = get('g7OpponentProgressBar');

            const fromPlayer =
                Number.parseFloat(playerBar.style.width) || 50;

            const fromOpponent =
                Number.parseFloat(opponentBar.style.width) || 50;

            scoreInterpolation = {
                startedAt: performance.now(),
                durationMs: 440,
                fromPlayer,
                toPlayer: attackerProgress,
                fromOpponent,
                toOpponent: defenderProgress
            };

            lastScoreSnapshot = snapshot;
        }

        updateScoreboardProgress();
    }

    // Tensado del arco entre disparos: suelta de golpe al disparar
    // (primeros 90 ms), se tensa durante el ~85 % del intervalo y aguanta
    // tensado hasta el siguiente. Si deja de disparar, lo relaja.
    function getBowDraw(unit, now = performance.now()) {
        const shot = bowShots.get(unit.id);
        if (!shot) return 0;
        const elapsed = now - shot.lastAt;
        if (elapsed > shot.intervalMs * 1.8 + 400) {
            bowShots.delete(unit.id);
            return 0;
        }
        const release = 90;
        if (elapsed < release) return 0;
        const span = Math.max(120, shot.intervalMs * 0.85 - release);
        const t = Math.min(1, (elapsed - release) / span);
        return t * (2 - t);
    }

    function getAttackMotion(unit, now = performance.now()) {
        return {
            ...getAttackMotionBase(unit, now),
            draw: getBowDraw(unit, now)
        };
    }

    function getAttackMotionBase(unit, now) {
        const animation = attackAnimations.get(unit.id);

        if (!animation) {
            return { lunge: 0, swing: 0 };
        }

        const progress = Math.max(
            0,
            Math.min(
                1,
                (now - animation.startedAt) / animation.durationMs
            )
        );

        if (progress >= 1) {
            attackAnimations.delete(unit.id);
            return { lunge: 0, swing: 0 };
        }

        if (animation.kind === 'target') {
            const recoil = Math.sin(progress * Math.PI) * 5;

            return {
                lunge: recoil,
                swing: 0
            };
        }

        let lunge;

        if (progress < 0.36) {
            lunge = 11 * Math.sin(
                (progress / 0.36) * Math.PI / 2
            );
        } else {
            lunge = 11 * (
                1 - (progress - 0.36) / 0.64
            );
        }

        const swing = Math.max(
            0,
            Math.min(
                1,
                Math.min(
                    (progress - 0.12) / 0.12,
                    (0.78 - progress) / 0.20
                )
            )
        );

        return {
            lunge,
            swing,
            strike: progress
        };
    }

    // Arma cuerpo a cuerpo y arco: solo se toca el DOM si cambia la pose.
    function updateWeaponPose(node, attackMotion) {
        if (node.g7WeaponNode === undefined) {
            node.g7WeaponNode = node.querySelector('.g7-weapon');
            node.g7ImpactNode = node.querySelector('.g7-weapon-impact');
            const bow = node.querySelector('.g7-bow');
            node.g7Bow = bow ? {
                bx: Number(bow.dataset.bx),
                top: Number(bow.dataset.top),
                bottom: Number(bow.dataset.bottom),
                pull: Number(bow.dataset.pull),
                string: bow.querySelector('.g7-bow-string'),
                arrow: bow.querySelector('.g7-bow-arrow')
            } : null;
        }

        const weapon = node.g7WeaponNode;
        if (weapon) {
            const style = weapon.dataset.style;
            const strike = attackMotion.strike || 0;
            const transform = Sprites.meleeWeaponTransform(
                style, strike, weapon.dataset.px, weapon.dataset.py
            );
            if (node.g7WeaponTransform !== transform) {
                weapon.setAttribute('transform', transform);
                node.g7WeaponTransform = transform;
            }
            if (node.g7ImpactNode) {
                const impact = String(Sprites.meleeImpactOpacity(style, strike));
                if (node.g7Impact !== impact) {
                    node.g7ImpactNode.setAttribute('opacity', impact);
                    node.g7Impact = impact;
                }
            }
        }

        const bow = node.g7Bow;
        if (bow) {
            const draw = Math.round((attackMotion.draw || 0) * 40) / 40;
            if (node.g7Draw !== draw) {
                const geo = Sprites.bowGeometry(bow.bx, bow.top, bow.bottom, bow.pull, draw);
                bow.string?.setAttribute('d', geo.stringD);
                bow.arrow?.setAttribute('transform', geo.arrowTransform);
                bow.arrow?.setAttribute('opacity', geo.arrowOpacity);
                node.g7Draw = draw;
            }
        }
    }

    // Dibujo delegado en guerra7-combat-sprites.js.
    function renderUnitSprite(unit, x, y) {
        return Sprites.renderUnitSprite(unit, x, y, {
            type: findUnit(unit.unitTypeId),
            attackMotion: getAttackMotion(unit),
            scale: getBattlefieldGeometry().unitScale || 1
        });
    }

    function getBattlefieldGeometry() {
        return View.getBattlefieldGeometry({
            compact: window.matchMedia('(max-width: 760px)').matches
        });
    }

    function getVisualUnitX(unit, sourceSnapshot) {
        return View.getVisualUnitX(unit, sourceSnapshot, {
            definition: findUnit(unit.unitTypeId),
            fieldLengthM: FIELD_LENGTH_M
        });
    }

    function getUnitInterpolationProgress(now = performance.now()) {
        if (unitInterpolationDurationMs <= 0) return 1;

        return Math.max(
            0,
            Math.min(
                1,
                (now - unitInterpolationStartedAt) /
                    unitInterpolationDurationMs
            )
        );
    }

    // Destellos de los impactos de área: id de tropa -> hasta cuándo.
    const AREA_FLASH_MS = 450;
    const areaFlashes = new Map();

    function registerCombatEvents(sourceSnapshot) {
        const events = sourceSnapshot?.recentEvents || [];
        const now = performance.now();

        for (const event of events) {
            // Impacto de área: destello en el objetivo y en los alcanzados.
            if (event.type === 'projectile_hit') {
                const key = `${event.atMs}:hit:${event.attackerId}:${event.targetId}`;
                if (seenCombatEventKeys.has(key)) continue;
                seenCombatEventKeys.add(key);
                for (const id of [event.targetId, ...(event.splashIds || [])]) {
                    if (id) areaFlashes.set(String(id), now + AREA_FLASH_MS);
                }
                continue;
            }

            // Arqueros y magos también tienen gesto de ataque al disparar.
            if (event.type !== 'melee_attack' && event.type !== 'projectile_launched') continue;

            const key = [
                event.atMs,
                event.type,
                event.attackerId,
                event.targetId
            ].join(':');

            if (seenCombatEventKeys.has(key)) continue;

            seenCombatEventKeys.add(key);

            if (event.attackerId) {
                attackAnimations.set(event.attackerId, {
                    startedAt: now,
                    durationMs: 430,
                    kind: 'attacker'
                });
            }

            if (event.attackerId && event.type === 'projectile_launched') {
                // El intervalo se mide entre disparos, así el tensado
                // sigue el ritmo real (incluida la velocidad ×2).
                const previous = bowShots.get(event.attackerId);
                const measured = previous ? now - previous.lastAt : 0;
                const intervalMs = measured >= 200 && measured <= 4000
                    ? (previous.intervalMs * 0.4 + measured * 0.6)
                    : (previous?.intervalMs || 1000);
                bowShots.set(event.attackerId, { lastAt: now, intervalMs });
            }

            if (event.targetId && event.type === 'melee_attack') {
                attackAnimations.set(event.targetId, {
                    startedAt: now,
                    durationMs: 260,
                    kind: 'target'
                });
            }
        }

        if (seenCombatEventKeys.size > 500) {
            seenCombatEventKeys = new Set(
                [...seenCombatEventKeys].slice(-250)
            );
        }
    }

    function hasActiveAttackAnimations(now = performance.now()) {
        let active = false;

        for (const [unitId, animation] of attackAnimations) {
            if (now >= animation.startedAt + animation.durationMs) {
                attackAnimations.delete(unitId);
            } else {
                active = true;
            }
        }

        return active;
    }

    function prepareUnitInterpolation(previousSnapshot, nextSnapshot) {
        const now = performance.now();

        const previousUnits = new Map(
            (previousSnapshot?.units || []).map(unit => [unit.id, unit])
        );

        const currentUnitEntries = new Map(
            unitInterpolation.map(entry => [entry.unit.id, entry])
        );

        const currentProgress = getUnitInterpolationProgress(now);

        const activeUnits = (nextSnapshot.units || []).filter(unit =>
            unit.available !== false &&
            !unit.frontImpactCounted &&
            unit.status !== 'dead'
        );

        for (const unit of nextSnapshot.units || []) {
            const id = String(unit.id);
            if (unit.frontImpactCounted || unit.status === 'advanced') advancedUnitIds.add(id);
            else if (unit.status === 'dead' || unit.status === 'defeated' || Number(unit.currentHealth) <= 0) deadUnitIds.add(id);
        }
        if (deadUnitIds.size > 600) deadUnitIds = new Set([...deadUnitIds].slice(-300));
        if (advancedUnitIds.size > 600) advancedUnitIds = new Set([...advancedUnitIds].slice(-300));

        unitInterpolation = activeUnits.map(unit => {
            const previousUnit = previousUnits.get(unit.id);
            const currentEntry = currentUnitEntries.get(unit.id);

            let fromX = getVisualUnitX(unit, nextSnapshot);

            if (
                nextSnapshot.paused !== true &&
                nextSnapshot.status === 'active'
            ) {
                if (currentEntry) {
                    fromX =
                        currentEntry.fromX +
                        (currentEntry.toX - currentEntry.fromX) *
                            currentProgress;
                } else if (previousUnit) {
                    fromX = getVisualUnitX(
                        previousUnit,
                        previousSnapshot
                    );
                }
            }

            return {
                unit,
                fromX,
                toX: getVisualUnitX(unit, nextSnapshot)
            };
        });

        const previousProjectiles = new Map(
            (previousSnapshot?.projectiles || [])
                .filter(item => item.status === 'active')
                .map(item => [item.id, item])
        );

        const currentProjectileEntries = new Map(
            projectileInterpolation.map(entry => [
                entry.projectile.id,
                entry
            ])
        );

        projectileInterpolation = (nextSnapshot.projectiles || [])
            .filter(projectile => projectile.status === 'active')
            .map(projectile => {
                const previousProjectile =
                    previousProjectiles.get(projectile.id);

                const currentEntry =
                    currentProjectileEntries.get(projectile.id);

                let fromX = Number(projectile.x) || 0;

                if (
                    nextSnapshot.paused !== true &&
                    nextSnapshot.status === 'active'
                ) {
                    if (currentEntry) {
                        fromX =
                            currentEntry.fromX +
                            (currentEntry.toX - currentEntry.fromX) *
                                currentProgress;
                    } else if (previousProjectile) {
                        fromX = Number(previousProjectile.x) || 0;
                    }
                }

                return {
                    projectile,
                    fromX,
                    toX: Number(projectile.x) || 0
                };
            });

        const defaultIntervalMs = campaignAdapter ? 100 : POLL_INTERVAL_MS;
        const rawElapsed = lastSnapshotReceivedAt
            ? now - lastSnapshotReceivedAt
            : defaultIntervalMs;

        const clampedSample = Math.max(40, Math.min(400, rawElapsed));
        window.__g7SnapshotEmaMs = window.__g7SnapshotEmaMs
            ? window.__g7SnapshotEmaMs * 0.72 + clampedSample * 0.28
            : defaultIntervalMs;

        lastSnapshotReceivedAt = now;
        unitInterpolationStartedAt = now;

        // La interpolación dura lo mismo que el intervalo entre snapshots: así
        // las tropas no se quedan quietas esperando al siguiente (tirones).
        const minInterpolationMs = 60;
        const maxInterpolationMs = 400;

        unitInterpolationDurationMs =
            nextSnapshot.paused === true ||
            nextSnapshot.status !== 'active'
                ? 0
                : Math.max(
                    minInterpolationMs,
                    Math.min(maxInterpolationMs, window.__g7SnapshotEmaMs * 1.1)
                );
    }

    function updateCooldownWheels(now = performance.now()) {
        document.querySelectorAll(
            '#g7BattleUnitControls [data-g7-cooldown-wheel]'
        ).forEach(wheel => {
            const initial = Number(wheel.dataset.cooldownRemaining) || 0;
            const maximum = Math.max(
                1,
                Number(wheel.dataset.cooldownMax) || 1
            );

            const startedAt = Number(wheel.dataset.cooldownAt) || now;
            const speed = Number(wheel.dataset.cooldownSpeed) || 1;
            const running = wheel.dataset.cooldownRunning === 'true';

            const elapsed = running
                ? Math.max(0, now - startedAt) * speed
                : 0;

            const remaining = Math.max(0, initial - elapsed);
            const fill = Math.max(
                0,
                Math.min(100, (1 - remaining / maximum) * 100)
            );

            wheel.style.setProperty(
                '--g7-cooldown-fill',
                `${fill}%`
            );

            wheel.closest('.g7-battle-unit-button')
                ?.style.setProperty('--g7-cooldown-fill', `${fill}%`);
        });
    }


    /* ==========================================================
       GUERRA 7 · IDENTIDAD VISUAL DE LAS TROPAS
       ========================================================== */


    function getUnitShortName(unit) {
        return Sprites.getUnitShortName(unit);
    }

    function renderUnitPortrait(unit) {
        return Sprites.renderUnitPortrait(unit);
    }

    function renderAnimatedUnits() {
        const group = get('g7AnimatedUnits');
        if (!group) return;

        const geometry = getBattlefieldGeometry();
        const {
            width,
            left,
            right,
            top,
            laneHeight
        } = geometry;

        const usableWidth = width - left - right;
        const progress = getUnitInterpolationProgress();

        const mapX = value =>
            left + (
                Math.max(0, Math.min(FIELD_LENGTH_M, value)) /
                FIELD_LENGTH_M
            ) * usableWidth;

        const mapY = lane =>
            top + Math.max(0, Math.min(LANE_COUNT - 1, lane)) * laneHeight;

        const existingNodes = new Map();
        group.querySelectorAll(':scope > g[data-g7-unit-id]').forEach(node => {
            existingNodes.set(node.dataset.g7UnitId, node);
        });

        const activeIds = new Set();

        // Cuerpo a cuerpo: el motor deja a los rivales casi pegados. Al
        // pintarlos se separan hasta un hueco mínimo para que no se solapen.
        const metersPerPx = FIELD_LENGTH_M / Math.max(1, usableWidth);
        const minGapM = 30 * (geometry.unitScale || 1) * metersPerPx;
        const baseXs = unitInterpolation.map(entry =>
            entry.fromX + (entry.toX - entry.fromX) * progress);
        const separation = unitInterpolation.map((entry, index) => {
            const unit = entry.unit;
            const dir = unit.teamId === 'player' || unit.teamId === 'attacker' ? 1 : -1;
            let closest = Infinity;
            unitInterpolation.forEach((other, j) => {
                if (j === index || other.unit.teamId === unit.teamId) return;
                if (other.unit.laneIndex !== unit.laneIndex) return;
                const gap = (baseXs[j] - baseXs[index]) * dir;
                if (gap > -0.2 && gap < closest) closest = gap;
            });
            return closest < minGapM
                ? -dir * (minGapM - Math.max(0, closest)) / 2
                : 0;
        });

        for (const [entryIndex, entry] of unitInterpolation.entries()) {
            const unit = entry.unit;
            const id = String(unit.id);
            activeIds.add(id);

            const interpX = baseXs[entryIndex] + separation[entryIndex];
            const px = mapX(interpX);
            const py = mapY(unit.laneIndex);
            const player = unit.teamId === 'player' || unit.teamId === 'attacker';
            const facing = player ? 1 : -1;
            const attackMotion = getAttackMotion(unit);
            const visualKey = `${unit.unitTypeId}:${unit.teamId}:${battleColorKey}`;
            const now = performance.now();

            if (Math.abs(entry.toX - entry.fromX) > 0.001 && progress < 1) {
                unitLastMovedAt.set(id, now);
            }
            const walking = now - (unitLastMovedAt.get(id) || 0) < 260;
            const animation = attackAnimations.get(unit.id);

            let node = existingNodes.get(id);
            if (!node || node.dataset.g7VisualKey !== visualKey || node.classList.contains('is-dying')) {
                const wrapper = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
                wrapper.innerHTML = renderUnitSprite(unit, px, py).trim();
                const created = wrapper.firstElementChild;
                if (!created) continue;
                created.dataset.g7UnitId = id;
                created.dataset.g7VisualKey = visualKey;
                if (node) {
                    group.replaceChild(created, node);
                } else {
                    group.appendChild(created);
                }
                node = created;
            } else {
                // Solo se toca el DOM si algo cambia (rendimiento en
                // navegadores lentos o en ahorro de batería).
                const transform =
                    `translate(${px + facing * attackMotion.lunge} ${py})` +
                        (geometry.unitScale && geometry.unitScale !== 1
                            ? ` scale(${geometry.unitScale})`
                            : '');
                if (node.g7Transform !== transform) {
                    node.setAttribute('transform', transform);
                    node.g7Transform = transform;
                }
                const swingOpacity = String(attackMotion.swing || 0);
                if (node.g7Swing !== swingOpacity) {
                    if (node.g7SwingNode === undefined) {
                        node.g7SwingNode = node.querySelector('.g7-melee-swing');
                    }
                    node.g7SwingNode?.setAttribute('opacity', swingOpacity);
                    node.g7Swing = swingOpacity;
                }
            }

            updateWeaponPose(node, attackMotion);

            // El brillo del tajo solo se pinta mientras se ve.
            node.classList.toggle('is-swinging', (attackMotion.swing || 0) > 0.01);

            node.classList.toggle('is-walking', walking && !animation);
            node.classList.toggle('is-attacking', animation?.kind === 'attacker');
            node.classList.toggle('is-hit', animation?.kind === 'target');
            const flashUntil = areaFlashes.get(id);
            if (flashUntil && flashUntil < now) areaFlashes.delete(id);
            node.classList.toggle('is-splashed', Boolean(flashUntil && flashUntil >= now));
        }

        // Bajas: animación de muerte antes de quitarlas. Las que llegan al
        // frente se retiran sin más.
        const now = performance.now();
        for (const [id, node] of existingNodes) {
            if (activeIds.has(id)) continue;
            if (!node.classList.contains('is-dying')) {
                if (advancedUnitIds.has(id) || !deadUnitIds.has(id)) {
                    node.remove();
                    continue;
                }
                node.classList.remove('is-walking', 'is-attacking', 'is-hit');
                node.classList.add('is-dying');
                node.dataset.g7DyingAt = String(now);
            } else if (now - Number(node.dataset.g7DyingAt || 0) > DEATH_ANIMATION_MS) {
                node.remove();
                unitLastMovedAt.delete(id);
            }
        }

        updateCooldownWheels();
    }

    function renderAnimatedProjectiles() {
        const group = get('g7AnimatedProjectiles');
        if (!group) return;

        const geometry = getBattlefieldGeometry();
        const {
            width,
            left,
            right,
            top,
            laneHeight
        } = geometry;
        const projectileScale = geometry.unitScale && geometry.unitScale !== 1
            ? ` scale(${geometry.unitScale})`
            : '';

        const usableWidth = width - left - right;
        const progress = getUnitInterpolationProgress();

        const mapX = value =>
            left + (
                Math.max(0, Math.min(FIELD_LENGTH_M, value)) /
                FIELD_LENGTH_M
            ) * usableWidth;

        const mapY = lane =>
            top + Math.max(0, Math.min(LANE_COUNT - 1, lane)) * laneHeight;

        const existingNodes = new Map();
        group.querySelectorAll(':scope > g[data-g7-proj-id]').forEach(node => {
            existingNodes.set(node.dataset.g7ProjId, node);
        });

        const activeIds = new Set();

        // Posición actual (interpolada) de cada tropa: los proyectiles
        // apuntan a la de su objetivo.
        const unitXById = new Map();
        for (const unitEntry of unitInterpolation) {
            unitXById.set(
                String(unitEntry.unit.id),
                unitEntry.fromX + (unitEntry.toX - unitEntry.fromX) * progress
            );
        }

        for (const entry of projectileInterpolation) {
            const projectile = entry.projectile;
            const id = String(projectile.id);
            activeIds.add(id);

            const currentX = entry.fromX + (entry.toX - entry.fromX) * progress;
            const x = mapX(currentX);
            const y = mapY(projectile.laneIndex);
            const direction = projectile.direction || 1;
            const player = projectile.ownerTeamId === 'player' || projectile.ownerTeamId === 'attacker';
            const color = (player ? battleColors.attacker : battleColors.defender) ||
                (player ? '#ffbd72' : '#78caff');
            const sourceType = String(projectile.sourceUnitTypeId || '');
            // Roca del golem: rueda por el suelo. Balas del ametrallador: rectas.
            const rolling = sourceType === 'golem';
            const bullet = sourceType === 'machine_gunner';
            const kind = rolling || sourceType === 'catapult' || sourceType === 'slinger'
                ? 'stone'
                : bullet ? 'bullet'
                    : sourceType === 'mage' ? 'orb'
                        : sourceType === 'trapper' ? 'net'
                            : 'arrow';

            let node = existingNodes.get(id);
            if (!node) {
                const wrapper = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
                // Todas las figuras miran a +x; la orientación la da el giro.
                wrapper.innerHTML = kind === 'bullet' ? `
                    <g data-g7-proj-id="${escapeHtml(id)}">
                        <path d="M -6 0 L 3 0" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-opacity=".75"/>
                        <circle cx="3" cy="0" r="1.6" fill="#fff3ca"/>
                    </g>
                ` : kind === 'stone' ? `
                    <g data-g7-proj-id="${escapeHtml(id)}">
                        <path d="${rolling
                            ? 'M -10 -2 Q -9 -12 1 -12 Q 11 -10 11 0 Q 10 10 0 10 Q -11 9 -10 -2 Z'
                            : sourceType === 'slinger'
                                ? 'M -3 -1 Q -2 -4 1 -4 Q 4 -3 4 0 Q 3 3 0 3 Q -4 3 -3 -1 Z'
                                : 'M -5 -1 Q -4 -7 1 -6 Q 6 -5 6 0 Q 5 5 0 5 Q -6 4 -5 -1 Z'}"
                            fill="#8b857c" stroke="${color}" stroke-width="1.6"/>
                    </g>
                ` : kind === 'orb' ? `
                    <g data-g7-proj-id="${escapeHtml(id)}">
                        <circle r="4" fill="#b58cff" stroke="${color}" stroke-width="1.4"/>
                        <circle cx="-1.2" cy="-1.2" r="1.3" fill="#f3e8ff"/>
                    </g>
                ` : kind === 'net' ? `
                    <g data-g7-proj-id="${escapeHtml(id)}">
                        <circle r="5" fill="none" stroke="#d8c79a" stroke-width="1"/>
                        <path d="M -5 0 L 5 0 M 0 -5 L 0 5" stroke="#d8c79a" stroke-width=".8"/>
                        <circle r="5" fill="none" stroke="${color}" stroke-width=".8" stroke-opacity=".8"/>
                    </g>
                ` : `
                    <g data-g7-proj-id="${escapeHtml(id)}">
                        <path d="M -10 0 L 8 0" stroke="#d9c7a3" stroke-width="1.4" stroke-linecap="round"/>
                        <path d="M 5 -2.6 L 10 0 L 5 2.6" fill="none" stroke="${color}" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/>
                        <path d="M -10 0 L -13 -2.4 M -10 0 L -13 2.4" stroke="${color}" stroke-width="1.1" stroke-linecap="round"/>
                    </g>
                `;
                node = wrapper.firstElementChild;
                if (!node) continue;
                node.g7Kind = kind;
                group.appendChild(node);
            }

            // Parábola: de la posición de salida a la de su objetivo (que se
            // mueve). Las balas van rectas y la roca del golem rueda.
            let lift = 0;
            let angle = direction < 0 ? 180 : 0;

            if (!rolling && !bullet) {
                const originPx = mapX(Number.isFinite(projectile.originX) ? projectile.originX : currentX);
                const targetX = unitXById.get(String(projectile.targetIdAtLaunch));
                const endPx = mapX(Number.isFinite(targetX)
                    ? targetX
                    : Number.isFinite(projectile.targetX) ? projectile.targetX : currentX);
                const span = endPx - originPx;

                if (Math.abs(span) > 1) {
                    const t = Math.max(0, Math.min(1, (x - originPx) / span));
                    const height = Math.min(laneHeight * 0.9, Math.abs(span) * 0.3);
                    lift = height * 4 * t * (1 - t);
                    angle = Math.atan2(-height * 4 * (1 - 2 * t), span) * 180 / Math.PI;
                }
            }

            const spin = rolling ? ` rotate(${((currentX * 180) % 360).toFixed(1)})` : '';
            const transform = `translate(${x.toFixed(2)} ${(y - lift).toFixed(2)})${projectileScale}` +
                (rolling ? spin : ` rotate(${angle.toFixed(1)})`);

            if (node.g7Transform !== transform) {
                node.setAttribute('transform', transform);
                node.g7Transform = transform;
            }
        }

        for (const [id, node] of existingNodes) {
            if (!activeIds.has(id)) {
                node.remove();
            }
        }
    }

    function createVictoryTroops() {
        const winnerId = snapshot?.result?.winnerTeamId;
        if (!winnerId) return;

        const winner = snapshot.teams.find(
            team => team.id === winnerId
        );

        if (!winner) return;

        const unitIds = winner.selectedUnitIds || [];
        if (!unitIds.length) return;

        const direction = winner.direction || (
            winnerId === 'player' ? 1 : -1
        );

        victoryTroops = [];

        for (let lane = 0; lane < LANE_COUNT; lane += 1) {
            for (let rank = 0; rank < 4; rank += 1) {
                const unitTypeId =
                    unitIds[(lane + rank) % unitIds.length];

                const definition = findUnit(unitTypeId);
                if (!definition) continue;

                const startX = direction === 1
                    ? 0.25 + rank * 0.42
                    : FIELD_LENGTH_M - 0.25 - rank * 0.42;

                victoryTroops.push({
                    id: `victory-${lane}-${rank}`,
                    unitTypeId,
                    teamId: winnerId,
                    laneIndex: lane,
                    direction,
                    x: startX,
                    maxHealth: definition.health,
                    currentHealth: definition.health,
                    status: 'active',
                    available: true,
                    frontImpactCounted: false,
                    targetId: null
                });
            }
        }

        victoryStartedAt = performance.now();
    }

    function renderVictoryInvasion() {
        const group = get('g7AnimatedUnits');
        if (!group || !victoryTroops.length) return 1;

        const geometry = getBattlefieldGeometry();
        const {
            width,
            left,
            right,
            top,
            laneHeight
        } = geometry;

        const usableWidth = width - left - right;

        const progress = Math.max(
            0,
            Math.min(
                1,
                (performance.now() - victoryStartedAt) / 4200
            )
        );

        const mapX = value =>
            left + (
                Math.max(0, Math.min(FIELD_LENGTH_M, value)) /
                FIELD_LENGTH_M
            ) * usableWidth;

        const mapY = lane =>
            top + Math.max(0, Math.min(LANE_COUNT - 1, lane)) * laneHeight;

        group.innerHTML = victoryTroops.map(unit => {
            const x = unit.x + unit.direction * 4.7 * progress;

            return renderUnitSprite(
                unit,
                mapX(x),
                mapY(unit.laneIndex)
            );
        }).join('');

        return progress;
    }

    function animateUnitMovement() {
        unitAnimationFrame = null;

        if (currentView !== 'arena') return;

        if (snapshot?.status === 'finished') {
            if (snapshot.result?.winnerTeamId) {
                const progress = renderVictoryInvasion();

                if (progress < 1) {
                    unitAnimationFrame =
                        requestAnimationFrame(animateUnitMovement);
                }
            }

            updateBattleClock();
            updateScoreboardProgress();
            updateCooldownWheels();

            return;
        }

        if (snapshot?.paused === true || snapshot?.status !== 'active') {
            updateBattleClock();
            updateScoreboardProgress();
            updateCooldownWheels();
            return;
        }

        // Modo ligero (guerra7-perf.js): ~30 fps y medición de fluidez.
        if (window.guerra7Perf && !window.guerra7Perf.frame(performance.now())) {
            unitAnimationFrame =
                requestAnimationFrame(animateUnitMovement);
            return;
        }

        renderAnimatedUnits();
        renderAnimatedProjectiles();

        updateCooldownWheels();
        updateBattleClock();
        updateScoreboardProgress();

        // Mantener interpolación activa entre snapshots del servidor:
        // tropas, proyectiles, temporizadores y progreso.
        unitAnimationFrame =
            requestAnimationFrame(animateUnitMovement);
    }

    function refreshUnitAnimation() {
        if (unitAnimationFrame !== null) {
            cancelAnimationFrame(unitAnimationFrame);
            unitAnimationFrame = null;
        }

        if (currentView !== 'arena') return;

        if (snapshot?.status === 'finished') {
            if (victoryTroops.length) {
                const progress = renderVictoryInvasion();

                if (progress < 1) {
                    unitAnimationFrame =
                        requestAnimationFrame(animateUnitMovement);
                }
            }

            updateBattleClock();
            updateScoreboardProgress();
            return;
        }

        renderAnimatedUnits();
        renderAnimatedProjectiles();

        updateCooldownWheels();
        updateBattleClock();
        updateScoreboardProgress();

        if (
            snapshot?.status === 'active' &&
            snapshot?.paused !== true
        ) {
            unitAnimationFrame =
                requestAnimationFrame(animateUnitMovement);
        }
    }

    function renderBattlefield() {
        const svg = get('g7Battlefield');
        if (!svg || !snapshot) return;

        const geometry = getBattlefieldGeometry();
        const {
            width,
            height,
            left,
            right,
            top,
            laneHeight
        } = geometry;

        svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
        svg.setAttribute('preserveAspectRatio', 'none');

        const usableWidth = width - left - right;

        const serverLaneIndex = playerTeam()?.selectedLaneIndex;

        const selectedLaneIndex =
            Number.isInteger(pendingBattleSettings.laneIndex)
                ? pendingBattleSettings.laneIndex
                : Number.isInteger(serverLaneIndex)
                    ? serverLaneIndex
                    : 0;

        const mapX = value =>
            left + (
                Math.max(0, Math.min(FIELD_LENGTH_M, value)) /
                FIELD_LENGTH_M
            ) * usableWidth;

        const mapY = lane =>
            top + Math.max(0, Math.min(LANE_COUNT - 1, lane)) * laneHeight;

        const lanes = Array.from(
            { length: LANE_COUNT },
            (_, index) => {
                const y = mapY(index);
                const laneTop = y - laneHeight * 0.42;
                const laneSize = laneHeight * 0.84;

                const grid = Array.from(
                    { length: 7 },
                    (_, step) => {
                        const x = left + usableWidth * step / 6;

                        return `
                            <line
                                x1="${x}"
                                y1="${laneTop + 3}"
                                x2="${x}"
                                y2="${laneTop + laneSize - 3}"
                                stroke="#eaa05b"
                                stroke-opacity=".20"
                                stroke-width="1"
                                stroke-dasharray="3 7"/>
                        `;
                    }
                ).join('');

                return `
                    <g
                        class="g7-field-lane ${
                            index === selectedLaneIndex ? 'is-selected' : ''
                        }"
                        data-g7-field-lane="${index}"
                        tabindex="${
                            index === selectedLaneIndex ? '0' : '-1'
                        }"
                        role="button"
                        aria-label="Seleccionar carril ${index + 1}"
                        aria-pressed="${index === selectedLaneIndex}"
                    >
                        <rect
                            x="${left}"
                            y="${laneTop}"
                            width="${usableWidth}"
                            height="${laneSize}"
                            rx="7"
                            fill="${
                                index === selectedLaneIndex
                                    ? '#54331f'
                                    : '#100e0b'
                            }"
                            fill-opacity="${
                                index === selectedLaneIndex ? '.76' : '.58'
                            }"
                            stroke="${
                                index === selectedLaneIndex
                                    ? '#ffd18b'
                                    : '#e87b36'
                            }"
                            stroke-opacity=".9"
                            stroke-width="${
                                index === selectedLaneIndex ? '3' : '1.6'
                            }"/>

                        <line
                            x1="${left}"
                            y1="${laneTop + 2}"
                            x2="${width - right}"
                            y2="${laneTop + 2}"
                            stroke="#ffc071"
                            stroke-opacity=".48"
                            stroke-width="1"/>

                        ${grid}

                        <rect
                            x="5"
                            y="${y - 14}"
                            width="25"
                            height="28"
                            rx="5"
                            fill="${
                                index === selectedLaneIndex
                                    ? '#9a6534'
                                    : '#29201a'
                            }"
                            stroke="#da8b48"
                            stroke-width="1.2"/>

                        <text
                            x="17.5"
                            y="${y + 5}"
                            fill="#ffe0b0"
                            font-size="12"
                            font-weight="900"
                            text-anchor="middle">${index + 1}</text>
                    </g>
                `;
            }
        ).join('');

        const units = '';

        const projectiles = '';

        const obstacles = (snapshot.obstacles || [])
            .map(obstacle => {
                const x = mapX(obstacle.x);
                const y = mapY(obstacle.laneIndex);

                return `
                    <g filter="url(#g7ProjectileGlow)">
                        <path d="M ${x} ${y - 11} l 8 11 -8 11 -8 -11 Z"
                            fill="#d97839" stroke="#ffd18a" stroke-width="1.5"/>
                        <path d="M ${x} ${y - 6} L ${x} ${y + 6}"
                            stroke="#fff0b4" stroke-width="1.5"/>
                    </g>
                `;
            }).join('');

        svg.innerHTML = `
            <defs>
                <linearGradient id="g7FieldTint" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stop-color="#160e0a" stop-opacity=".35"/>
                    <stop offset=".5" stop-color="#120c09" stop-opacity=".12"/>
                    <stop offset="1" stop-color="#160e0a" stop-opacity=".48"/>
                </linearGradient>

                <filter id="g7ProjectileGlow" x="-80%" y="-80%" width="260%" height="260%">
                    <feGaussianBlur stdDeviation="3" result="blur"/>
                    <feMerge>
                        <feMergeNode in="blur"/>
                        <feMergeNode in="SourceGraphic"/>
                    </feMerge>
                </filter>
            </defs>

            <rect x="0" y="0" width="${width}" height="${height}"
                fill="url(#g7FieldTint)"/>
            ${battleColors.defender ? `<rect x="0" y="0" width="${width}" height="${height}"
                fill="${battleColors.defender}" fill-opacity=".2"
                pointer-events="none"/>` : ''}

            ${lanes}

            <line x1="${width / 2}" y1="13"
                x2="${width / 2}" y2="${height - 13}"
                stroke="#ffcc8a" stroke-opacity=".68"
                stroke-width="2" stroke-dasharray="8 8"/>

            <text x="${left}" y="22"
                fill="#ffb5a0" font-size="13" font-weight="900">
                BASE ATACANTE
            </text>

            <text x="${width - right}" y="22"
                fill="#a8d7ff" font-size="13" font-weight="900"
                text-anchor="end">
                BASE DEFENSORA
            </text>

            ${obstacles}
            <g id="g7AnimatedProjectiles"></g>
            <g id="g7AnimatedUnits">${units}</g>
        `;

        refreshUnitAnimation();
    }

    function renderUnitControls() {
        const player = playerTeam();
        if (!player) return;

        const paused = Boolean(snapshot.paused);
        const finished = snapshot.status !== 'active';

        const container = get('g7BattleUnitControls');
        if (!container) return;

        const displayedUnitId =
            pendingBattleSettings.unitTypeId ||
            player.selectedUnitId;

        const cooldownCapturedAt = performance.now();
        const selectedRoster = Array.isArray(player.selectedUnitIds)
            ? player.selectedUnitIds.slice(0, 6)
            : [];

        const rosterKey = selectedRoster.join('|');

        if (container.dataset.g7RosterKey !== rosterKey) {
            container.dataset.g7RosterKey = rosterKey;

            container.innerHTML = Array.from(
                { length: 6 },
                (_, index) => {
                    const unitId = selectedRoster[index];
                    const unit = unitId ? findUnit(unitId) : null;

                    if (!unit) {
                        return `
                            <div
                                class="g7-battle-unit-slot is-empty"
                                data-g7-slot="${index}"
                                aria-label="Posición ${index + 1}: VACÍO"
                            >
                                <div class="g7-battle-unit-empty">VACÍO</div>
                            </div>
                        `;
                    }

                    const cooldown = Math.max(
                        0,
                        Number(player.launchCooldowns?.[unitId]) || 0
                    );

                    const maximumCooldown = Math.max(
                        1,
                        Number(unit.launchCooldownMs) || 1
                    );

                    const fill = Math.max(
                        0,
                        Math.min(
                            100,
                            (1 - cooldown / maximumCooldown) * 100
                        )
                    );

                    const ready = cooldown <= 0;

                    return `
                        <div class="g7-battle-unit-slot" data-g7-slot="${index}">
                            <button
                                type="button"
                                class="g7-battle-unit-button ${
                                    displayedUnitId === unitId ? 'is-selected' : ''
                                }"
                                data-g7-select-unit="${escapeHtml(unitId)}"
                                style="--g7-cooldown-fill:${fill}%"
                                aria-label="Lanzar ${escapeHtml(unit.name)}${
                                    ready ? '' : '. Recarga pendiente'
                                }"
                                title="${escapeHtml(unit.name)}"
                                ${finished ? 'disabled' : ''}
                            >
                                <span
                                    class="g7-unit-cooldown-wheel"
                                    data-g7-cooldown-wheel
                                    data-cooldown-remaining="${cooldown}"
                                    data-cooldown-max="${maximumCooldown}"
                                    data-cooldown-at="${cooldownCapturedAt}"
                                    data-cooldown-speed="${(snapshot.speedMultiplier || 1) * (Number(snapshot.pace) || 1)}"
                                    data-cooldown-running="${
                                        !paused && !finished ? 'true' : 'false'
                                    }"
                                    style="--g7-cooldown-fill:${fill}%"
                                    aria-hidden="true"
                                >
                                    ${renderUnitPortrait(unit)}
                                </span>
                            </button>
                        </div>
                    `;
                }
            ).join('');
        } else {
            container.querySelectorAll('[data-g7-select-unit]').forEach(button => {
                const unitId = button.dataset.g7SelectUnit;
                const unit = findUnit(unitId);
                if (!unit) return;

                const cooldown = Math.max(
                    0,
                    Number(player.launchCooldowns?.[unitId]) || 0
                );

                const maximumCooldown = Math.max(
                    1,
                    Number(unit.launchCooldownMs) || 1
                );

                button.classList.toggle('is-selected', displayedUnitId === unitId);
                button.disabled = finished;

                const wheel = button.querySelector('[data-g7-cooldown-wheel]');
                if (wheel) {
                    const prevRemaining = Number(wheel.dataset.cooldownRemaining) || 0;
                    const prevAt = Number(wheel.dataset.cooldownAt) || cooldownCapturedAt;
                    const prevSpeed = Number(wheel.dataset.cooldownSpeed) || 1;
                    const prevRunning = wheel.dataset.cooldownRunning === 'true';
                    const localEstimate = prevRunning
                        ? Math.max(0, prevRemaining - Math.max(0, cooldownCapturedAt - prevAt) * prevSpeed)
                        : prevRemaining;

                    // Solo reanclar si el servidor reporta una nueva recarga o una desviación > 140ms
                    if (
                        cooldown > localEstimate + 60 ||
                        Math.abs(cooldown - localEstimate) > 140 ||
                        (cooldown === 0 && localEstimate > 0)
                    ) {
                        wheel.dataset.cooldownRemaining = String(cooldown);
                        wheel.dataset.cooldownAt = String(cooldownCapturedAt);
                    }

                    wheel.dataset.cooldownMax = String(maximumCooldown);
                    wheel.dataset.cooldownSpeed = String((snapshot.speedMultiplier || 1) * (Number(snapshot.pace) || 1));
                    wheel.dataset.cooldownRunning = !paused && !finished ? 'true' : 'false';
                }
            });
            updateCooldownWheels(cooldownCapturedAt);
        }

        const selected = findUnit(displayedUnitId);
        const infoEl = get('g7SelectedUnitInfo');
        if (infoEl) {
            const infoKey = selected ? selected.id : '';
            if (infoEl.dataset.g7UnitKey !== infoKey) {
                infoEl.dataset.g7UnitKey = infoKey;
                infoEl.innerHTML = selected
                    ? `
                        <strong class="g7-selected-unit-name">${escapeHtml(selected.name)}</strong>
                        <span class="g7-selected-unit-stats">
                            ❤ ${escapeHtml(selected.health)} PV · ⚔ ${escapeHtml(selected.damage)} daño · ➜ ${escapeHtml(selected.speedMps)} m/s
                        </span>
                    `
                    : '';
            }
        }

        const autoButton = get('g7AutoLaunch');
        if (autoButton) {
            autoButton.textContent = 'AUTO';
            autoButton.classList.toggle(
                'is-active',
                Boolean(player.autoLaunch)
            );
            autoButton.disabled = paused || finished;
        }

        const displayedSpeed =
            pendingBattleSettings.speedMultiplier ??
            snapshot.speedMultiplier;

        document.querySelectorAll('[data-g7-speed]').forEach(button => {
            const active =
                Number(button.dataset.g7Speed) === displayedSpeed;

            button.classList.toggle('is-active', active);
            button.disabled = finished;
        });

        const spartacus = player.spartacus;
        const spartacusButton = get('g7Spartacus');

        const nextChargeAt = Number(spartacus.nextChargeAtMs);
        let chargePercent = 0;

        if (spartacus.chargesRemaining > 0) {
            if (spartacus.available) {
                chargePercent = 100;
            } else if (Number.isFinite(nextChargeAt)) {
                chargePercent = Math.max(
                    0,
                    Math.min(
                        100,
                        100 - (
                            (nextChargeAt - snapshot.elapsedMs) / 60000
                        ) * 100
                    )
                );
            }
        }

        const filledSegments = Math.max(
            0,
            Math.min(8, Math.round(chargePercent / 12.5))
        );

        spartacusButton.innerHTML = `
            <span class="g7-spartacus-bars" aria-hidden="true">
                ${Array.from({ length: 8 }, (_, index) => `
                    <i class="${index < filledSegments ? 'is-filled' : ''}"></i>
                `).join('')}
            </span>
        `;

        spartacusButton.disabled =
            paused ||
            finished ||
            !spartacus.available ||
            spartacus.chargesRemaining <= 0;

        spartacusButton.classList.toggle(
            'is-ready',
            spartacus.available && spartacus.chargesRemaining > 0
        );

        spartacusButton.setAttribute(
            'aria-label',
            `Habilidad especial. Cargas disponibles: ${spartacus.chargesRemaining}`
        );

        spartacusButton.title =
            `Habilidad especial · ${spartacus.chargesRemaining} cargas`;
    }

    function renderCampaignBattleDetails() {
        const details = get('g7CampaignBattleDetails');
        const shop = get('g7CampaignUnitShop');

        if (!details || !shop) return;

        if (!campaignAdapter || snapshot?.status !== 'finished') {
            setHidden(details, true);
            setHidden(shop, true);
            return;
        }

        setHidden(details, false);

        const statistics = campaignAdapter.result?.statistics || {};
        const rewards = campaignAdapter.result?.crownsAwarded || {};

        // Solo los bandos enfrentados y las coronas que gana cada uno.
        void statistics;
        const winnerSide = snapshot.result?.winnerTeamId;
        details.innerHTML = ['attacker', 'defender'].map(side => {
            const team = snapshot.teams.find(item => item.id === side);
            const crowns = Number(rewards[side]) || 0;
            const user = battleUserName(team || { id: side });

            return `
                <article class="g7-campaign-result-side${winnerSide === side ? ' is-winner' : ''}">
                    <span class="g7-campaign-result-role">${side === 'attacker' ? 'ATACANTE' : 'DEFENSOR'}</span>
                    <strong>${escapeHtml(user || team?.name || side)}</strong>
                    ${user && team?.name ? `<small>${escapeHtml(team.name)}</small>` : ''}
                    <span class="g7-campaign-result-crowns">+${crowns} 👑</span>
                </article>
            `;
        }).join('');

        const won =
            snapshot.result?.winnerTeamId === campaignAdapter.viewerSide;

        const team = campaignAdapter.team || {};
        const reward = campaignAdapter.result?.unitUnlock || null;

        // Tropa de capital (ametrallador o instructor de palomas): se
        // concede sola al conquistar una capital.
        const capital = won ? campaignAdapter.result?.capitalReward || null : null;
        const capitalUnit = capital?.unitId ? findUnit(capital.unitId) : null;
        const capitalHtml = capitalUnit
            ? `
                <div class="g7-campaign-shop-heading g7-capital-reward">
                    <strong>🏰 TROPA DE CAPITAL</strong>
                    <small>${capital.autoSelected ? 'Ya forma parte de tu ejército.' : 'Añádela a tu ejército cuando quieras.'}</small>
                </div>
                <div class="g7-campaign-shop-units">
                    <div class="g7-campaign-shop-unit is-claimed">
                        <span class="g7-campaign-shop-portrait">${renderUnitPortrait(capitalUnit)}</span>
                        <strong>${escapeHtml(capitalUnit.name)}</strong>
                    </div>
                </div>
            `
            : capital && Number(capital.crowns) > 0
                ? `
                    <div class="g7-campaign-shop-heading g7-capital-reward">
                        <strong>🏰 CAPITAL TOMADA · +${Number(capital.crowns)} 👑</strong>
                    </div>
                `
                : '';

        if (!won || !campaignAdapter.sendPurchase || !reward) {
            if (won && capitalHtml) {
                setHidden(shop, false);
                shop.innerHTML = capitalHtml;
                return;
            }
            setHidden(shop, true);
            return;
        }

        setHidden(shop, false);

        const defeatedClanLabel = reward.clanName || 'el clan derrotado';

        if (reward.claimedUnitId) {
            const claimedUnit = findUnit(reward.claimedUnitId);
            shop.innerHTML = capitalHtml + `
                <div class="g7-campaign-shop-heading">
                    <strong>TROPA INCORPORADA</strong>
                </div>
                <div class="g7-campaign-shop-units">
                    <div class="g7-campaign-shop-unit is-claimed">
                        ${claimedUnit ? `<span class="g7-campaign-shop-portrait">${renderUnitPortrait(claimedUnit)}</span>` : ''}
                        <strong>${escapeHtml(claimedUnit?.name || reward.claimedUnitId)}</strong>
                    </div>
                </div>
            `;
            return;
        }

        const unlocked = new Set(team.unlockedUnitIds || []);
        const rewardUnits = (Array.isArray(reward.unitIds) ? reward.unitIds : [])
            .filter(unitId => !unlocked.has(unitId))
            .map(unitId => findUnit(unitId))
            .filter(Boolean);

        if (!rewardUnits.length) {
            // Rayo y Titán no tienen tropas propias que ganar.
            const defeatedClan = catalog?.clans?.find(clan => clan.id === reward.clanId);
            const noOwnTroops = Boolean(defeatedClan) && !(defeatedClan.exclusiveUnitIds || []).length;
            shop.innerHTML = capitalHtml + `
                <div class="g7-campaign-shop-heading">
                    <strong>${noOwnTroops
                        ? `${escapeHtml(defeatedClanLabel)} no tiene tropas propias que ganar`
                        : `Ya tienes todas las tropas de ${escapeHtml(defeatedClanLabel)}`}</strong>
                </div>
            `;
            return;
        }

        // Elección de la tropa a adquirir: imagen y nombre completo.
        shop.innerHTML = capitalHtml + `
            <div class="g7-campaign-shop-heading">
                <strong>ELIGE UNA TROPA</strong>
            </div>
            <div class="g7-campaign-shop-units">
                ${rewardUnits.map(unit => `
                    <button
                        type="button"
                        class="g7-campaign-shop-unit"
                        data-g7-buy-unit="${escapeHtml(unit.id)}"
                        aria-label="Elegir ${escapeHtml(unit.name)}"
                    >
                        <span class="g7-campaign-shop-portrait">${renderUnitPortrait(unit)}</span>
                        <strong>${escapeHtml(unit.name)}</strong>
                    </button>
                `).join('')}
            </div>
        `;
    }

    function renderResult() {
        const resultPanel = get('g7BattleResult');
        const finished = snapshot.status === 'finished';

        setHidden(resultPanel, !finished);

        if (!finished) {
            renderCampaignBattleDetails();
            return;
        }

        const winnerId = snapshot.result?.winnerTeamId;

        const winner = snapshot.teams.find(
            team => team.id === winnerId
        );

        // Resumen: el ganador y los bandos enfrentados (en campaña, los
        // bandos con sus coronas los pinta renderCampaignBattleDetails).
        const sideName = team => (team
            ? (battleUserName(team) || team.name || findClan(team.clanId)?.name || '')
            : '');
        const attackerTeam = snapshot.teams.find(team => team.id === 'attacker' || team.id === 'player') || snapshot.teams[0];
        const defenderTeam = snapshot.teams.find(team => team !== attackerTeam);
        const sidesLine = campaignAdapter
            ? ''
            : `${sideName(attackerTeam)} vs ${sideName(defenderTeam)}`;

        if (winner) {
            const winnerName =
                sideName(winner) ||
                findClan(winner.clanId)?.name ||
                'Ejército vencedor';

            get('g7BattleResultTitle').textContent =
                `🏆 VICTORIA PARA ${winnerName.toLocaleUpperCase('es-ES')}`;

            get('g7BattleResultDescription').textContent = sidesLine;

            if (!campaignAdapter && !victoryStartedAt) {
                createVictoryTroops();
                refreshUnitAnimation();
            }
        } else {
            get('g7BattleResultTitle').textContent = 'EMPATE';

            get('g7BattleResultDescription').textContent = sidesLine;
        }

        get('g7BattleStatus').textContent = 'BATALLA FINALIZADA';
        renderCampaignBattleDetails();
    }

    function renderArena(options = {}) {
        if (!snapshot) return;

        if (lastAnimatedSnapshot !== snapshot) {
            registerCombatEvents(snapshot);

            prepareUnitInterpolation(
                lastAnimatedSnapshot,
                snapshot
            );

            lastAnimatedSnapshot = snapshot;
        }

        prepareBattleClock();
        const isPaused = snapshot.paused === true;

        get('g7BattleStatus').textContent =
            isPaused
                ? 'BATALLA PAUSADA'
                : snapshot.status === 'active'
                    ? 'BATALLA EN CURSO'
                    : 'BATALLA FINALIZADA';

        const pauseButton = get('g7PauseBattle');

        if (pauseButton) {
            pauseButton.hidden = Boolean(campaignAdapter);
            pauseButton.disabled =
                Boolean(campaignAdapter) || snapshot.status !== 'active';

            pauseButton.textContent = isPaused
                ? '▶ REANUDAR'
                : 'Ⅱ PAUSAR';

            pauseButton.setAttribute(
                'aria-pressed',
                String(isPaused)
            );

            pauseButton.disabled =
                Boolean(campaignAdapter) || snapshot.status !== 'active';
            pauseButton.classList.toggle('is-paused', isPaused);
        }

        const arenaBack = get('g7ArenaBack');
        if (arenaBack) {
            arenaBack.textContent = campaignAdapter
                ? '← Mapa'
                : '← ABANDONAR';
            arenaBack.setAttribute(
                'aria-label',
                campaignAdapter ? 'Volver al mapa' : 'Abandonar la batalla'
            );
        }

        // En campaña no hay pausa: la barra solo tendría un botón desactivado.
        document.querySelector('#g7CombatArena .g7-arena-toolbar')
            ?.classList.toggle('hidden', Boolean(campaignAdapter));

        const resultBack = get('g7ResultBack');
        if (resultBack && campaignAdapter) {
            resultBack.textContent = 'VOLVER AL MAPA';
        }

        const speedControls = document.querySelector('.g7-arena-speed');
        if (speedControls) {
            speedControls.hidden = Boolean(campaignAdapter);
        }

        renderScoreboard();

        // Durante las actualizaciones en vivo no reconstruimos el SVG:
        // el ciclo requestAnimationFrame conserva la animación continua.
        if (options.preserveBattlefield !== true) {
            renderBattlefield();
        }

        renderUnitControls();
        renderResult();

        void processPendingManualLaunch();
    }

    async function sendAction(
        path,
        body = undefined,
        successMessage = 'Orden recibida por el servidor.'
    ) {
        const activeBattleId = campaignAdapter?.battleId || battleId;

        if (
            !activeBattleId ||
            snapshot?.status !== 'active' ||
            snapshot?.paused === true
        ) {
            return null;
        }

        try {
            if (campaignAdapter) {
                const commands = {
                    '/launch': 'launch',
                    '/select': 'select',
                    '/lane': 'lane',
                    '/auto-launch': 'auto',
                    '/spartacus': 'spartacus'
                };

                const command = commands[path];

                if (!command) {
                    throw new Error('Orden no disponible en campaña.');
                }

                const payload = await campaignAdapter.sendAction({
                    battleId: campaignAdapter.battleId,
                    command,
                    ...(body || {})
                });

                if (!payload?.ok) {
                    throw new Error(
                        payload?.error || 'El servidor ha rechazado la orden.'
                    );
                }

                if (payload.snapshot) {
                    snapshot = payload.snapshot;
                }

                if (payload.accepted === false) {
                    setFeedback(
                        'g7BattleFeedback',
                        payload.reason || 'El servidor no ha aceptado la orden.',
                        true
                    );
                } else {
                    setFeedback('g7BattleFeedback', successMessage);
                }

                renderArena({ preserveBattlefield: path !== '/lane' });
                return payload;
            }

            const options = { method: 'POST' };

            if (body !== undefined) {
                options.body = JSON.stringify(body);
            }

            const payload = await request(
                `/${encodeURIComponent(battleId)}${path}`,
                options
            );

            if (payload.snapshot) {
                snapshot = payload.snapshot;
            }

            if (payload.accepted === false) {
                const messages = {
                    cooldown: 'La unidad seleccionada todavía está recargando.',
                    selected_unit_cooldown: 'La unidad seleccionada todavía está recargando.'
                };

                setFeedback(
                    'g7BattleFeedback',
                    messages[payload.reason] ||
                        'El servidor no ha aceptado la orden.',
                    true
                );
            } else {
                setFeedback('g7BattleFeedback', successMessage);
            }

            renderArena();
            return payload;
        } catch (error) {
            setFeedback('g7BattleFeedback', error.message, true);
            return null;
        }
    }

    async function selectLane(laneIndex) {
        if (
            !Number.isInteger(laneIndex) ||
            laneIndex < 0 ||
            laneIndex >= LANE_COUNT
        ) {
            return;
        }

        if (snapshot?.status !== 'active') return;

        if (snapshot.paused === true) {
            pendingBattleSettings.laneIndex = laneIndex;
            renderBattlefield();
            return;
        }

        if (
            playerTeam()?.selectedLaneIndex === laneIndex
        ) {
            return;
        }

        await sendAction(
            '/lane',
            { laneIndex },
            `Carril ${laneIndex + 1} seleccionado.`
        );
    }

    async function deploySelectedUnit() {
        const player = playerTeam();

        if (!player || snapshot?.paused || snapshot?.status !== 'active') {
            return;
        }

        if (player.autoLaunch) {
            setFeedback(
                'g7BattleFeedback',
                'Desactiva el lanzamiento automático para desplegar manualmente.',
                true
            );
            return;
        }

        const cooldown = Number(
            player.launchCooldowns[player.selectedUnitId] || 0
        );

        if (cooldown > 0) {
            setFeedback(
                'g7BattleFeedback',
                `La unidad todavía está recargando (${formatTime(cooldown)}).`,
                true
            );
            return;
        }

        const laneIndex = Number.isInteger(player.selectedLaneIndex)
            ? player.selectedLaneIndex
            : 0;

        await sendAction(
            '/launch',
            { laneIndex },
            `Unidad desplegada en el carril ${laneIndex + 1}.`
        );
    }

    async function processPendingManualLaunch() {
        if (
            !pendingManualLaunchUnitId ||
            manualSelectionInFlight ||
            manualLaunchInFlight ||
            pendingSettingsFlushInFlight
        ) {
            return;
        }

        const player = playerTeam();

        if (!player) {
            pendingManualLaunchUnitId = null;
            return;
        }

        if (snapshot?.status !== 'active') {
            pendingManualLaunchUnitId = null;
            return;
        }

        if (snapshot.paused === true) {
            return;
        }

        if (player.autoLaunch) {
            pendingManualLaunchUnitId = null;
            return;
        }

        // Esperar a que el servidor confirme la selección solicitada.
        if (player.selectedUnitId !== pendingManualLaunchUnitId) {
            return;
        }

        const unitTypeId = pendingManualLaunchUnitId;
        const cooldown = Math.max(
            0,
            Number(player.launchCooldowns[unitTypeId]) || 0
        );

        // La orden permanece pendiente hasta que el snapshot indique
        // que la recarga de esa tropa ha terminado.
        if (cooldown > 0) {
            return;
        }

        const laneIndex = Number.isInteger(player.selectedLaneIndex)
            ? player.selectedLaneIndex
            : 0;

        pendingManualLaunchUnitId = null;
        manualLaunchInFlight = true;

        try {
            await sendAction(
                '/launch',
                { laneIndex },
                `Unidad desplegada en el carril ${laneIndex + 1}.`
            );
        } finally {
            manualLaunchInFlight = false;
        }
    }

    async function handleUnitControlClick(unitTypeId) {
        const player = playerTeam();

        if (
            !player ||
            snapshot?.status !== 'active'
        ) {
            return;
        }

        if (snapshot.paused === true) {
            pendingBattleSettings.unitTypeId = unitTypeId;

            if (player.autoLaunch) {
                pendingManualLaunchUnitId = null;
            } else {
                pendingManualLaunchUnitId = unitTypeId;
            }

            renderUnitControls();
            return;
        }

        if (player.autoLaunch) {
            pendingManualLaunchUnitId = null;
            await changeSelectedUnit(unitTypeId);
            return;
        }

        pendingManualLaunchUnitId = unitTypeId;

        if (player.selectedUnitId !== unitTypeId) {
            manualSelectionInFlight = true;

            try {
                await changeSelectedUnit(unitTypeId);
            } finally {
                manualSelectionInFlight = false;
            }
        }

        await processPendingManualLaunch();
    }

    async function changeSelectedUnit(unitTypeId) {
        await sendAction('/select', { unitTypeId });
    }

    async function toggleAutomatic() {
        const player = playerTeam();
        if (!player) return;

        if (!player.autoLaunch) {
            pendingManualLaunchUnitId = null;
        }

        await sendAction('/auto-launch', { enabled: !player.autoLaunch });
    }

    async function applyPendingBattleSettings() {
        if (
            pendingSettingsFlushInFlight ||
            !battleId ||
            snapshot?.paused === true ||
            snapshot?.status !== 'active'
        ) {
            return;
        }

        pendingSettingsFlushInFlight = true;

        const tasks = [
            {
                key: 'unitTypeId',
                path: '/select',
                body: value => ({ unitTypeId: value })
            },
            {
                key: 'laneIndex',
                path: '/lane',
                body: value => ({ laneIndex: value })
            },
            {
                key: 'speedMultiplier',
                path: '/speed',
                body: value => ({ multiplier: value })
            }
        ];

        try {
            for (const task of tasks) {
                const value = pendingBattleSettings[task.key];

                if (value === null || value === undefined) continue;

                const payload = await request(
                    `/${encodeURIComponent(battleId)}${task.path}`,
                    {
                        method: 'POST',
                        body: JSON.stringify(task.body(value))
                    }
                );

                if (!payload.snapshot) {
                    throw new Error(
                        `No se pudo aplicar el cambio pendiente: ${task.key}.`
                    );
                }

                if (payload.accepted === false) {
                    throw new Error(
                        `El servidor ha rechazado el cambio: ${task.key}.`
                    );
                }

                snapshot = payload.snapshot;

                if (pendingBattleSettings[task.key] === value) {
                    pendingBattleSettings[task.key] = null;
                }
            }

            setFeedback(
                'g7BattleFeedback',
                'Configuración de pausa aplicada.'
            );
        } catch (error) {
            setFeedback(
                'g7BattleFeedback',
                error.message,
                true
            );
        } finally {
            pendingSettingsFlushInFlight = false;
        }

        renderArena();
        void processPendingManualLaunch();
    }

    async function changeSpeed(multiplier) {
        if (campaignAdapter || snapshot?.status !== 'active') return;

        if (snapshot.paused === true) {
            pendingBattleSettings.speedMultiplier = multiplier;
            renderUnitControls();
            return;
        }

        await sendAction('/speed', { multiplier });
    }

    async function togglePause() {
        if (
            campaignAdapter ||
            !battleId ||
            !snapshot ||
            snapshot.status !== 'active' ||
            pauseRequestInFlight
        ) {
            return;
        }

        const paused = snapshot.paused !== true;

        pauseRequestInFlight = true;
        stopPolling();

        try {
            const payload = await request(
                `/${encodeURIComponent(battleId)}/pause`,
                {
                    method: 'POST',
                    body: JSON.stringify({ paused })
                }
            );

            if (!payload.snapshot) {
                throw new Error('El servidor no ha devuelto el estado de la batalla.');
            }

            snapshot = payload.snapshot;

            setFeedback(
                'g7BattleFeedback',
                paused
                    ? 'Batalla pausada. El reloj, los soldados y las recargas están detenidos.'
                    : 'Batalla reanudada.'
            );

            if (paused) {
                renderArena();
            } else {
                await applyPendingBattleSettings();
            }
        } catch (error) {
            setFeedback('g7BattleFeedback', error.message, true);
        } finally {
            pauseRequestInFlight = false;

            if (snapshot?.paused === true) {
                stopPolling();
            } else {
                schedulePoll();
            }
        }
    }

    async function activateSpartacus() {
        if (snapshot?.paused) return;
        await sendAction('/spartacus');
    }

    function stopPolling() {
        if (pollTimer) clearTimeout(pollTimer);
        pollTimer = null;
    }

    function schedulePoll() {
        stopPolling();

        if (
            campaignAdapter ||
            !battleId ||
            currentView !== 'arena' ||
            snapshot?.status !== 'active' ||
            snapshot?.paused === true ||
            pauseRequestInFlight
        ) {
            return;
        }

        pollTimer = setTimeout(pollBattle, POLL_INTERVAL_MS);
    }

    async function pollBattle() {
        if (
            campaignAdapter ||
            polling ||
            pauseRequestInFlight ||
            !battleId ||
            currentView !== 'arena'
        ) {
            return;
        }

        polling = true;

        try {
            const payload = await request(`/${encodeURIComponent(battleId)}`);

            if (!pauseRequestInFlight) {
                snapshot = payload.snapshot;
                renderArena();
            }
        } catch (error) {
            stopPolling();
            setFeedback('g7BattleFeedback', error.message, true);
            return;
        } finally {
            polling = false;
        }

        if (!pauseRequestInFlight) {
            schedulePoll();
        }
    }

    async function abandonBattle() {
        stopPolling();

        if (unitAnimationFrame !== null) {
            cancelAnimationFrame(unitAnimationFrame);
            unitAnimationFrame = null;
        }

        unitInterpolation = [];
        projectileInterpolation = [];

        attackAnimations.clear();
        bowShots.clear();
        seenCombatEventKeys.clear();

        victoryTroops = [];
        victoryStartedAt = 0;
        battleTerritory = null;

        lastAnimatedSnapshot = null;
        lastSnapshotReceivedAt = 0;

        if (battleId && accessToken) {
            try {
                await request(`/${encodeURIComponent(battleId)}`, {
                    method: 'DELETE'
                });
            } catch (error) {
                console.warn('[Guerra 7] No se pudo cerrar la sesión:', error.message);
            }
        }

        battleId = null;
        accessToken = null;
        snapshot = null;
        polling = false;
    }

    async function backToMap() {
        if (campaignAdapter) {
            const onBack = campaignAdapter.onBack;
            closeCampaignBattle();
            setView('map');
            if (typeof onBack === 'function') onBack();
            return;
        }

        await abandonBattle();
        setView('map');
    }

    async function backToPreparation() {
        if (campaignAdapter) {
            await backToMap();
            return;
        }

        await abandonBattle();
        setView('preparation');
        renderPreparation();
    }

    async function openCampaignBattle(
        publicBattle,
        sendCampaignAction,
        sendCampaignPurchase = null,
        onBack = null
    ) {
        if (
            !publicBattle ||
            typeof publicBattle.battleId !== 'string' ||
            !publicBattle.snapshot ||
            !['attacker', 'defender'].includes(publicBattle.viewerSide) ||
            typeof sendCampaignAction !== 'function'
        ) {
            throw new Error('La batalla de campaña no contiene datos válidos.');
        }

        if (campaignAdapter?.battleId === publicBattle.battleId) {
            updateCampaignBattle(publicBattle);
            return true;
        }

        if (!catalog) await loadCatalog();

        if (battleId) {
            await abandonBattle();
        }

        stopPolling();

        setBattleColors(publicBattle.attackerColor, publicBattle.defenderColor);

        campaignAdapter = {
            battleId: publicBattle.battleId,
            viewerSide: publicBattle.viewerSide,
            sendAction: sendCampaignAction,
            sendPurchase: sendCampaignPurchase,
            onBack,
            team: publicBattle.campaignTeam || null,
            result: publicBattle.result || null,
            unitUnlockCost: Number.isFinite(Number(publicBattle.result?.unitUnlockCost)) ? Number(publicBattle.result.unitUnlockCost) : 0,
            provinceName: publicBattle.provinceName || 'Provincia',
            attackerName: publicBattle.attackerName || 'Atacante',
            defenderName: publicBattle.defenderName || 'Defensor',
            attackerIsRoomPlayer: Boolean(publicBattle.attackerIsRoomPlayer),
            defenderIsRoomPlayer: Boolean(publicBattle.defenderIsRoomPlayer),
            attackerPlayerName: publicBattle.attackerPlayerName || '',
            defenderPlayerName: publicBattle.defenderPlayerName || ''
        };

        battleId = null;
        accessToken = null;

        battleTerritory = {
            province: {
                name: campaignAdapter.provinceName
            },
            country: {
                displayName: campaignBattleTitle(publicBattle)
            }
        };

        snapshot = JSON.parse(JSON.stringify(publicBattle.snapshot));

        snapshot.teams = snapshot.teams.map(team => ({
            ...team,
            provinceName: campaignAdapter.provinceName,
            countryName: team.name
        }));

        lastAnimatedSnapshot = null;
        lastSnapshotReceivedAt = 0;
        unitInterpolation = [];
        projectileInterpolation = [];
        attackAnimations.clear();
        bowShots.clear();
        seenCombatEventKeys.clear();
        victoryTroops = [];
        victoryStartedAt = 0;
        battleClockSnapshot = null;
        lastScoreSnapshot = null;
        scoreInterpolation = null;

        setView('arena');
        setFeedback(
            'g7BattleFeedback',
            campaignAdapter.viewerSide === 'attacker'
                ? 'Controlas el ejército atacante.'
                : 'Controlas el ejército defensor.'
        );

        renderArena();

        if (unitAnimationFrame === null) {
            refreshUnitAnimation();
        }

        return true;
    }

    function updateCampaignBattle(publicBattle) {
        if (
            !campaignAdapter ||
            !publicBattle ||
            publicBattle.battleId !== campaignAdapter.battleId ||
            !publicBattle.snapshot
        ) {
            return false;
        }

        if (
            publicBattle.viewerSide &&
            publicBattle.viewerSide !== campaignAdapter.viewerSide
        ) {
            return false;
        }

        campaignAdapter.team =
            publicBattle.campaignTeam || campaignAdapter.team;

        campaignAdapter.result =
            publicBattle.result || campaignAdapter.result;

        if (Number.isFinite(Number(publicBattle.result?.unitUnlockCost))) {
            campaignAdapter.unitUnlockCost = Number(publicBattle.result.unitUnlockCost);
        }

        campaignAdapter.provinceName =
            publicBattle.provinceName || campaignAdapter.provinceName;

        campaignAdapter.attackerName =
            publicBattle.attackerName || campaignAdapter.attackerName;

        campaignAdapter.defenderName =
            publicBattle.defenderName || campaignAdapter.defenderName;

        battleTerritory = {
            province: {
                name: campaignAdapter.provinceName
            },
            country: {
                displayName: campaignBattleTitle(publicBattle)
            }
        };

        const next = JSON.parse(JSON.stringify(publicBattle.snapshot));

        // La finalización pública de campaña tiene prioridad sobre
        // posibles discrepancias en el estado interno del snapshot.
        const isFinished =
            publicBattle.status === 'FINISHED' ||
            publicBattle.status === 'finished' ||
            next.status === 'finished';

        if (isFinished) {
            next.status = 'finished';

            const finalResult =
                publicBattle.result || campaignAdapter.result;

            next.result = {
                ...(next.result || {}),
                ...(finalResult || {}),
                winnerTeamId:
                    finalResult?.winnerTeamId ??
                    next.result?.winnerTeamId ??
                    null
            };
        }

        next.teams = next.teams.map(team => ({
            ...team,
            provinceName: campaignAdapter.provinceName,
            countryName: team.name
        }));

        snapshot = next;

        // Actualizamos tropas, marcadores, reloj y resultado sin recrear
        // el campo ni cancelar requestAnimationFrame en cada snapshot.
        renderArena({ preserveBattlefield: true });

        if (unitAnimationFrame === null) {
            refreshUnitAnimation();
        }

        return true;
    }

    function closeCampaignBattle() {
        if (!campaignAdapter) return;

        stopPolling();

        if (unitAnimationFrame !== null) {
            cancelAnimationFrame(unitAnimationFrame);
            unitAnimationFrame = null;
        }

        unitInterpolation = [];
        projectileInterpolation = [];
        attackAnimations.clear();
        bowShots.clear();
        seenCombatEventKeys.clear();
        victoryTroops = [];
        victoryStartedAt = 0;
        lastAnimatedSnapshot = null;
        lastSnapshotReceivedAt = 0;
        battleClockSnapshot = null;
        lastScoreSnapshot = null;
        scoreInterpolation = null;

        campaignAdapter = null;
        setBattleColors('', '');
        snapshot = null;
        battleTerritory = null;
    }

    function backFromBattleResult() {
        if (campaignAdapter) {
            backToMap();
        } else {
            backToPreparation();
        }
    }

    async function openMap() {
        stopPolling();

        if (campaignAdapter) {
            closeCampaignBattle();
        }

        if (battleId) {
            await abandonBattle();
        }

        try {
            await loadCatalog();
            renderEncyclopedia();
        } catch (error) {
            console.error('[Guerra 7] No se pudo cargar el catálogo:', error);
        }

        setView('map');
    }

    async function open() {
        stopPolling();

        if (battleId) await abandonBattle();

        try {
            await loadCatalog();

            if (!featureEnabled) {
                setView('map');
                return;
            }

            renderPreparation();
            setView('preparation');
        } catch (error) {
            setView('map');
            setFeedback('g7PreparationFeedback', error.message, true);
        }
    }

    async function setGameMode(mode) {
        if (!['simulation', 'campaign'].includes(mode)) return;

        if (campaignAdapter) closeCampaignBattle();

        gameMode = mode;
        featureEnabled = mode === 'simulation';

        if (catalog) {
            renderEncyclopedia();
        }

        if (mode !== 'simulation') {
            stopPolling();

            if (battleId) {
                await abandonBattle();
            }

            setView('map');
            return;
        }

        if (currentView === 'map') {
            setView('map');
        }
    }

    async function setFeatureEnabled(enabled) {
        if (typeof enabled !== 'boolean') return;

        if (campaignAdapter) closeCampaignBattle();

        featureEnabled = enabled;
        gameMode = enabled ? 'simulation' : 'campaign';

        if (catalog) {
            renderEncyclopedia();
        }

        if (!enabled) {
            stopPolling();

            if (battleId) {
                await abandonBattle();
            }

            setView('map');
            return;
        }

        if (currentView === 'map') {
            setView('map');
        }
    }

    function isFeatureEnabled() {
        return featureEnabled;
    }

    // La campaña avisa al entrar en una sala y al salir de ella.
    // En las salas la enciclopedia no se muestra: la ficha territorial (país y
    // provincia tocados en el mapa) pasa a ir junto al mapa y vuelve a su
    // sitio al salir.
    function placeTerritoryInfo(inRoom) {
        const card = document.querySelector('#guerra7Screen .g7-info-card');
        const layout = get('g7CampaignMapLayout');
        if (!card || !layout) return;

        let roomAside = get('g7CampaignTerritoryInfo');
        if (inRoom) {
            if (!roomAside) {
                roomAside = document.createElement('aside');
                roomAside.id = 'g7CampaignTerritoryInfo';
                roomAside.className = 'g7-sidebar g7-campaign-territory-info';
                layout.appendChild(roomAside);
            }
            if (card.parentNode !== roomAside) {
                if (!card.__g7Home) card.__g7Home = card.parentNode;
                roomAside.appendChild(card);
            }
        } else if (card.__g7Home && card.parentNode !== card.__g7Home) {
            card.__g7Home.prepend(card);
        }
        updateTerritoryInfoVisibility();
    }

    // Arcadepedia: el archivo cartográfico sale al tocar una provincia si el
    // selector de arriba a la izquierda del mapa está activado (por defecto,
    // sí). La elección se recuerda en el navegador.
    const ARCADEPEDIA_KEY = 'guerra7.arcadepedia';

    function isArcadepediaOn() {
        try {
            return window.localStorage?.getItem(ARCADEPEDIA_KEY) !== '0';
        } catch (_) {
            return true;
        }
    }

    function updateTerritoryInfoVisibility() {
        const on = isArcadepediaOn();
        const toggle = get('g7ArcadepediaToggle');
        if (toggle) {
            toggle.setAttribute('aria-pressed', String(on));
            toggle.classList.toggle('is-on', on);
        }

        const aside = get('g7CampaignTerritoryInfo');
        if (!aside) return;
        // Sin provincia tocada (estado vacío) no hay nada que enseñar.
        const selected = !get('g7ProvinceInfo')?.querySelector('.g7-empty-state');
        aside.classList.toggle('g7-arcadepedia-off', !(on && selected));
    }

    function installArcadepedia() {
        get('g7ArcadepediaToggle')?.addEventListener('click', () => {
            try {
                window.localStorage?.setItem(ARCADEPEDIA_KEY, isArcadepediaOn() ? '0' : '1');
            } catch (_) {
                // Sin almacenamiento: no se puede recordar la elección.
            }
            updateTerritoryInfoVisibility();
        });

        const info = get('g7ProvinceInfo');
        if (info && typeof MutationObserver === 'function') {
            new MutationObserver(updateTerritoryInfoVisibility)
                .observe(info, { childList: true });
        }
        updateTerritoryInfoVisibility();
    }

    function setCampaignRoom(active) {
        inCampaignRoom = Boolean(active);
        if (currentView === 'map' || currentView == null) setView('map');
    }

    function installControls() {
        installArcadepedia();
        get('g7EncyclopediaToggle')?.addEventListener('click', () => {
            const button = get('g7EncyclopediaToggle');
            const panel = get('g7ClanEncyclopedia');

            if (!button || !panel) return;

            const expanded = button.getAttribute('aria-expanded') === 'true';
            const nextExpanded = !expanded;

            button.setAttribute('aria-expanded', String(nextExpanded));
            button.textContent = nextExpanded ? '−' : '+';
            button.setAttribute(
                'aria-label',
                nextExpanded
                    ? 'Plegar enciclopedia militar'
                    : 'Desplegar enciclopedia militar'
            );

            panel.hidden = !nextExpanded;

            get('g7Encyclopedia')?.classList.toggle(
                'is-expanded',
                nextExpanded
            );
        });

        get('g7ClanEncyclopedia')?.addEventListener('click', event => {
            const button = event.target.closest('[data-g7-clan-toggle]');
            if (!button) return;

            const card = button.closest('.g7-encyclopedia-clan');
            const panel = card?.querySelector('.g7-encyclopedia-units');

            if (!card || !panel) return;

            const expanded = button.getAttribute('aria-expanded') === 'true';
            const nextExpanded = !expanded;

            button.setAttribute('aria-expanded', String(nextExpanded));
            panel.hidden = !nextExpanded;
            card.classList.toggle('is-expanded', nextExpanded);
        });

        get('g7OpenCombat')?.addEventListener('click', open);
        get('g7PreparationBack')?.addEventListener('click', backToMap);
        get('g7ArenaBack')?.addEventListener('click', backToMap);
        get('g7ResultBack')?.addEventListener('click', backFromBattleResult);

        // GUERRA7_CAMPAIGN_PURCHASE_UI_LISTENER
        get('g7CampaignUnitShop')?.addEventListener('click', async event => {
            const button = event.target.closest('[data-g7-buy-unit]');

            if (!button) return;

            if (
                !campaignAdapter ||
                typeof campaignAdapter.sendPurchase !== 'function'
            ) {
                setFeedback(
                    'g7BattleFeedback',
                    'La tienda no está conectada con la campaña.',
                    true
                );
                return;
            }

            const unitId = button.dataset.g7BuyUnit;
            const activeBattleId = campaignAdapter.battleId;

            if (!unitId || !activeBattleId || button.disabled) return;

            const shopButtons = Array.from(
                get('g7CampaignUnitShop')?.querySelectorAll('[data-g7-buy-unit]') || []
            );
            shopButtons.forEach(item => {
                item.disabled = true;
            });

            try {
                const response = await campaignAdapter.sendPurchase({
                    battleId: activeBattleId,
                    unitId
                });

                if (!response?.ok || !response.purchase) {
                    throw new Error(
                        response?.error || 'El servidor no ha confirmado el desbloqueo.'
                    );
                }

                const purchase = response.purchase;
                const currentTeam = campaignAdapter.team || {};

                if (purchase.team && typeof purchase.team === 'object') {
                    campaignAdapter.team = purchase.team;
                } else {
                    const unlocked = new Set(currentTeam.unlockedUnitIds || []);
                    unlocked.add(unitId);

                    campaignAdapter.team = {
                        ...currentTeam,
                        unlockedUnitIds: [...unlocked]
                    };
                }

                const currentUnlock = campaignAdapter.result?.unitUnlock || {};
                campaignAdapter.result = {
                    ...(campaignAdapter.result || {}),
                    unitUnlock: purchase.unitUnlock && typeof purchase.unitUnlock === 'object'
                        ? purchase.unitUnlock
                        : {
                            ...currentUnlock,
                            claimedUnitId: unitId
                        }
                };

                const unitName =
                    purchase.unitName ||
                    catalog?.units?.find(unit => unit.id === unitId)?.name ||
                    unitId;

                setFeedback(
                    'g7BattleFeedback',
                    `${unitName} incorporada gratis a tu nación.`
                );

                renderCampaignBattleDetails();

            } catch (error) {
                setFeedback(
                    'g7BattleFeedback',
                    error.message || 'No se pudo desbloquear la unidad.',
                    true
                );

                shopButtons.forEach(item => {
                    item.disabled = false;
                });
            }
        });

        get('g7CreateBattle')?.addEventListener('click', startBattle);

        get('g7ClanChoices')?.addEventListener('click', event => {
            const button = event.target.closest('[data-g7-clan]');
            if (button) selectClan(button.dataset.g7Clan);
        });

        get('g7UnitChoices')?.addEventListener('click', event => {
            const button = event.target.closest('[data-g7-unit]');
            if (button) toggleUnit(button.dataset.g7Unit);
        });

        get('g7BattleUnitControls')?.addEventListener('click', event => {
            const button = event.target.closest('[data-g7-select-unit]');
            if (button) {
                handleUnitControlClick(button.dataset.g7SelectUnit);
            }
        });

        get('g7Battlefield')?.addEventListener('click', event => {
            const lane = event.target.closest('[data-g7-field-lane]');
            if (lane) {
                selectLane(Number(lane.dataset.g7FieldLane));
            }
        });

        get('g7Battlefield')?.addEventListener('keydown', event => {
            if (event.key !== 'Enter' && event.key !== ' ') return;

            const lane = event.target.closest('[data-g7-field-lane]');
            if (!lane) return;

            event.preventDefault();
            selectLane(Number(lane.dataset.g7FieldLane));
        });

        get('g7AutoLaunch')?.addEventListener('click', toggleAutomatic);
        get('g7Spartacus')?.addEventListener('click', activateSpartacus);
        get('g7PauseBattle')?.addEventListener('click', togglePause);

        document.querySelectorAll('[data-g7-speed]').forEach(button => {
            button.addEventListener('click', () => {
                changeSpeed(Number(button.dataset.g7Speed));
            });
        });
    }

    installControls();

    window.guerra7Combat = {
        open,
        openMap,
        setFeatureEnabled,
        setGameMode,
        isFeatureEnabled,
        setCampaignRoom,
        openCampaignBattle,
        updateCampaignBattle
    };
})();


/* GUERRA 7 SCROLL SEAL 1 (sin cintas de obra) */
(() => {
    const screen = document.getElementById('guerra7Screen');

    if (!screen || !screen.querySelector('.g7-landing-summary')) {
        return;
    }

    // Si se sale de Guerra 7 hacia el hub, se retiran las cintas.
    if (window.MutationObserver) {
        const observer = new MutationObserver(() => {
            if (screen.classList.contains('hidden')) {
                document.documentElement.classList.remove(
                    'g7-landing-active'
                );
            }
        });

        observer.observe(screen, {
            attributes: true,
            attributeFilter: ['class']
        });
    }
})();
