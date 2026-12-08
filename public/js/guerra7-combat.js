(() => {
    'use strict';

    const API = '/api/guerra7/battles';
    const FIELD_LENGTH_M = 12;
    const LANE_COUNT = 8;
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

    let unitInterpolationStartedAt = 0;
    let unitInterpolationDurationMs = 0;
    let unitAnimationFrame = null;

    let attackAnimations = new Map();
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
            'Judas puede convertir una unidad enemiga en aliada. Tras convertirla, espera 10 segundos antes de volver a actuar y después dispara cada 5 segundos.'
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

        setHidden(
            get('g7CombatEntry'),
            !isMap || gameMode !== 'simulation'
        );

        setHidden(
            get('g7Encyclopedia'),
            !isMap || gameMode !== 'simulation'
        );

        setHidden(
            get('g7CampaignEntry'),
            !isMap || gameMode !== 'campaign'
        );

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
            payload.clans.length !== 7 ||
            !Array.isArray(payload.units) ||
            payload.units.length !== 17 ||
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
        if (Array.isArray(abilities)) {
            return abilities.map(item =>
                typeof item === 'string' ? item : item?.id
            ).filter(Boolean);
        }

        if (typeof abilities === 'string') {
            return [abilities];
        }

        if (abilities && typeof abilities === 'object') {
            return Object.keys(abilities).filter(key => abilities[key]);
        }

        return [];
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
        const seconds = Math.max(0, Math.ceil(milliseconds / 1000));
        const minutes = Math.floor(seconds / 60);
        return `${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
    }

    function getTeamDisplayName(team, clan, fallback) {
        const candidates = [
            team.playerDisplayName,
            team.username,
            team.displayName,
            team.playerName,
            team.name
        ];

        for (const candidate of candidates) {
            if (typeof candidate !== 'string') continue;

            const value = candidate.trim();
            if (!value) continue;

            const normalized = value.toLocaleLowerCase('es-ES');

            if (
                normalized === 'jugador' ||
                normalized === 'rival automático' ||
                normalized === 'rival automatico'
            ) {
                continue;
            }

            return value.slice(0, 40);
        }

        return clan?.name || fallback;
    }

    function getTeamTerritoryLabel(team) {
        const territory = team.territory || {};

        const provinceValue =
            team.provinceName ||
            team.province?.name ||
            territory.provinceName ||
            territory.province?.name ||
            (typeof territory.province === 'string'
                ? territory.province
                : '');

        const countryValue =
            team.countryName ||
            team.country?.name ||
            team.country?.displayName ||
            territory.countryName ||
            territory.country?.name ||
            territory.country?.displayName ||
            '';

        const province = typeof provinceValue === 'string'
            ? provinceValue.trim()
            : '';

        const country = typeof countryValue === 'string'
            ? countryValue.trim()
            : '';

        return [province, country]
            .filter(Boolean)
            .join(', ');
    }

    function renderTeamIdentity(nameId, territoryId, team, clan, fallback) {
        const nameElement = get(nameId);
        const territoryElement = get(territoryId);

        if (nameElement) {
            nameElement.textContent = getTeamDisplayName(
                team,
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

    function updateBattleClock(now = performance.now()) {
        if (!snapshot) return;

        const elapsed = snapshot.paused === true
            ? battleClockBaseElapsedMs
            : battleClockBaseElapsedMs +
                Math.max(0, now - battleClockStartedAt) *
                    (Number(snapshot.speedMultiplier) || 1);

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

        get('g7PlayerBattleStats').textContent =
            `${Number(attacker.stats?.unitsLaunched) || 0} unidades desplegadas · ${Number(attacker.stats?.frontImpacts) || 0} impactos`;

        get('g7OpponentBattleStats').textContent =
            `${Number(defender.stats?.unitsLaunched) || 0} unidades desplegadas · ${Number(defender.stats?.frontImpacts) || 0} impactos`;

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

    function getAttackMotion(unit, now = performance.now()) {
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
            swing
        };
    }

    function renderUnitSprite(unit, x, y) {
        const player = unit.teamId === 'player' || unit.teamId === 'attacker';
        const type = findUnit(unit.unitTypeId);

        const profile = String(
            type?.appearance?.profileId || unit.unitTypeId
        ).toLowerCase();

        const fill = player ? '#bd4035' : '#327db7';
        const light = player ? '#ffd0a5' : '#c1e6ff';
        const dark = player ? '#581d1b' : '#173e62';
        const armor = player ? '#8b2926' : '#205783';
        const facing = player ? 1 : -1;
        const attackMotion = getAttackMotion(unit);

        const isArcher = profile.includes('archer');
        const isMage = profile.includes('mage');
        const isHealer = profile.includes('healer');
        const isJudas = profile.includes('judas');
        const isMace = profile.includes('mace');
        const isMounted = profile.includes('horse');
        const isDove = profile.includes('dove');
        const isHare = profile.includes('hare');

        const hasShield =
            profile.includes('shield') ||
            profile.includes('squire');

        const hasSpikes = profile.includes('spiked');
        const isHeavy = profile.includes('heavy');

        const healthMax = Math.max(1, Number(unit.maxHealth) || 1);
        const health = Math.max(0, Number(unit.currentHealth) || 0);
        const healthRatio = Math.max(0, Math.min(1, health / healthMax));

        const healthColor = healthRatio > .6
            ? '#7dd18b'
            : healthRatio > .3
                ? '#e5c15d'
                : '#e35b4f';

        let figure = '';

        if (isDove) {
            figure = `
                <path d="M -5 1 Q -24 -20 -23 -5 Q -18 10 -4 9 Z"
                    fill="#eee7d8" stroke="${dark}" stroke-width="1.5"/>
                <path d="M 1 1 Q 18 -17 21 -5 Q 18 10 3 9 Z"
                    fill="#fff5df" stroke="${dark}" stroke-width="1.5"/>
                <ellipse cx="0" cy="5" rx="12" ry="7"
                    fill="#e8e3d8" stroke="${dark}" stroke-width="1.5"/>
                <path d="M 7 0 Q 10 -12 17 -10 L 20 -4 L 14 1"
                    fill="#e8e3d8" stroke="${dark}" stroke-width="1.3"/>
                <path d="M 18 -5 L 26 -2 L 18 1 Z" fill="#e0a348"/>
                <circle cx="17" cy="-7" r="1.5" fill="#151515"/>
                <path d="M -5 11 L -8 16 M 3 11 L 5 16"
                    stroke="#c58f55" stroke-width="2"/>
            `;
        } else if (isHare) {
            figure = `
                <ellipse cx="-1" cy="5" rx="12" ry="8"
                    fill="#a88d6d" stroke="${dark}" stroke-width="1.4"/>
                <path d="M 3 1 Q 2 -16 8 -22 Q 13 -25 12 -5 L 10 2 Z"
                    fill="#c6a889" stroke="${dark}" stroke-width="1.4"/>
                <path d="M 12 0 Q 14 -16 20 -17 Q 24 -14 17 2 Z"
                    fill="#d2b292" stroke="${dark}" stroke-width="1.4"/>
                <circle cx="12" cy="0" r="1.5" fill="#171414"/>
                <path d="M -10 8 L -15 15 M -1 11 L -3 17 M 7 8 L 12 14"
                    stroke="${dark}" stroke-width="3" stroke-linecap="round"/>
            `;
        } else if (isMounted) {
            const mountedWeapon = isArcher
                ? `<path d="M 12 -17 Q 27 -3 12 13 M 12 -17 L 16 -2 L 12 13"
                       fill="none" stroke="#f4d6a5" stroke-width="2.4"/>`
                : `<path d="M 10 -11 L 21 -25 M 17 -24 L 24 -19"
                       fill="none" stroke="#e9ddc9" stroke-width="3"
                       stroke-linecap="round"/>`;

            figure = `
                <path d="M -17 1 Q -19 -9 -8 -9 L 6 -5
                    Q 16 -8 20 -3 L 19 5 L 9 10
                    L -13 9 Z"
                    fill="#77563e" stroke="${dark}" stroke-width="1.7"/>
                <path d="M 9 -5 Q 16 -13 22 -17 L 28 -13
                    L 21 -5 L 14 0"
                    fill="#987252" stroke="${dark}" stroke-width="1.5"/>
                <path d="M 20 -16 L 24 -25 L 28 -19
                    M 22 -14 L 30 -22"
                    fill="none" stroke="${dark}" stroke-width="2"/>
                <path d="M -12 7 L -15 19 M -4 8 L -5 19
                    M 8 7 L 11 19 M 16 4 L 20 17"
                    fill="none" stroke="${dark}" stroke-width="3.2"
                    stroke-linecap="round"/>
                <path d="M -8 -6 Q 0 -12 9 -5 L 8 5 L -7 5 Z"
                    fill="${armor}" stroke="${light}" stroke-width="1.4"/>
                <path d="M -2 -16 Q 0 -26 9 -20 L 13 -13 L 4 -9 Z"
                    fill="#d8ae87" stroke="${dark}" stroke-width="1.3"/>
                <path d="M -4 -19 Q 3 -29 13 -20 L 12 -15 L -3 -14 Z"
                    fill="${dark}" stroke="${light}" stroke-width="1.1"/>
                <path d="M 5 -5 L 11 4 L 15 0"
                    stroke="${light}" stroke-width="2.2" fill="none"/>
                ${mountedWeapon}
            `;
        } else {
            const headgear = isMage
                ? `
                    <path d="M -10 -16 L 1 -37 L 13 -15 Z"
                        fill="#292443" stroke="${light}" stroke-width="1.5"/>
                    <path d="M -12 -15 Q 1 -20 15 -14 L 14 -10 L -12 -10 Z"
                        fill="#51426e" stroke="${light}" stroke-width="1.2"/>
                  `
                : isJudas
                    ? `
                        <path d="M -11 -13 Q -9 -29 3 -29
                            Q 16 -25 12 -10 L 8 -7 L -11 -8 Z"
                            fill="#25252b" stroke="${light}" stroke-width="1.4"/>
                        <path d="M -8 -16 Q 0 -21 9 -15"
                            fill="none" stroke="#997a58" stroke-width="1.2"/>
                      `
                    : `
                        <path d="M -10 -16 Q -9 -26 1 -27
                            Q 12 -26 12 -15 L 10 -11 L -10 -11 Z"
                            fill="${dark}" stroke="${light}" stroke-width="1.4"/>
                        <path d="M -9 -16 L 11 -16"
                            stroke="${light}" stroke-width="1.5"/>
                        <path d="M -3 -21 L 3 -21"
                            stroke="#e6d5bd" stroke-width="1.3"/>
                      `;

            const shield = hasShield
                ? `
                    <path d="M -12 -2 L -23 1 L -22 14
                        Q -17 22 -8 16 L -7 2 Z"
                        fill="${isHeavy ? '#a4a8aa' : dark}"
                        stroke="${light}" stroke-width="1.8"/>
                    <path d="M -19 3 L -12 7 L -17 15"
                        fill="none" stroke="${isHeavy ? '#e1c48b' : light}"
                        stroke-width="1.4"/>
                    ${hasSpikes
                        ? `<path d="M -21 2 L -25 -3 L -18 0
                                  M -9 3 L -6 -3 L -7 5"
                               fill="${light}" stroke="${dark}" stroke-width="1"/>`
                        : ''}
                  `
                : '';

            const weapon = isMage || isHealer || isJudas
                ? `
                    <path d="M 13 -22 L 14 19"
                        stroke="#9e7042" stroke-width="3.3"
                        stroke-linecap="round"/>
                    <path d="M 10 -21 Q 14 -29 18 -21 Q 14 -14 10 -21 Z"
                        fill="${isHealer ? '#85d8a1' : '#e8b967'}"
                        stroke="#fff0bd" stroke-width="1.3"/>
                    ${isHealer
                        ? `<path d="M 14 -23 L 14 -17 M 11 -20 L 17 -20"
                               stroke="#fff7df" stroke-width="1.8"/>`
                        : ''}
                  `
                : isArcher
                    ? `
                        <path d="M 14 -16 Q 29 -2 14 17"
                            fill="none" stroke="#d7ae75" stroke-width="2.7"/>
                        <path d="M 14 -16 L 14 17"
                            stroke="#fff0ca" stroke-width="1"/>
                        <path d="M 8 -5 L 23 0 L 8 5"
                            fill="none" stroke="${light}" stroke-width="1.5"/>
                      `
                    : isMace
                        ? `
                            <path d="M 12 -5 L 22 -25"
                                stroke="#bc9868" stroke-width="3.2"
                                stroke-linecap="round"/>
                            <path d="M 19 -29 L 29 -26 L 25 -17
                                L 17 -19 Z"
                                fill="#999da1" stroke="#e0d7c7"
                                stroke-width="1.5"/>
                            <path d="M 21 -27 L 26 -20"
                                stroke="#5d6064" stroke-width="1.5"/>
                          `
                        : `
                            <path d="M 11 -6 L 24 -27"
                                stroke="#dcc9a4" stroke-width="2.8"
                                stroke-linecap="round"/>
                            <path d="M 21 -27 L 27 -31"
                                stroke="#f5e6bf" stroke-width="1.7"/>
                            <path d="M 8 -8 L 14 -3"
                                stroke="#80552e" stroke-width="3"/>
                          `;

            const torso = isHeavy
                ? `<path d="M -10 -9 Q 0 -15 10 -9
                         L 13 10 Q 0 17 -13 10 Z"`
                : `<path d="M -8 -9 Q 0 -14 8 -9
                         L 10 10 Q 0 14 -10 10 Z"`;

            figure = `
                <path d="M -5 10 L -8 22 L -3 23
                    L 0 14 L 4 23 L 9 22 L 6 10"
                    fill="${dark}" stroke="${light}" stroke-width="1.1"/>
                <path d="M -9 -9 L -14 -3 L -10 5 L -6 2
                    M 8 -8 L 14 -1 L 11 5 L 7 2"
                    fill="${fill}" stroke="${light}" stroke-width="1.7"
                    stroke-linecap="round"/>
                ${torso}
                    fill="${fill}" stroke="${light}" stroke-width="1.7"/>
                <path d="M -7 -3 L 7 -3 M -6 3 L 6 3"
                    stroke="${armor}" stroke-width="2"/>
                <path d="M -6 10 L 6 10"
                    stroke="#e2bb83" stroke-width="1.5"/>
                <path d="M -2 -12 Q 0 -16 2 -12"
                    fill="none" stroke="#e7d4be" stroke-width="1.1"/>
                <circle cx="0" cy="-17" r="7"
                    fill="#d9ad88" stroke="${dark}" stroke-width="1.3"/>
                <path d="M -5 -18 L -2 -18 M 3 -18 L 5 -18"
                    stroke="#38251f" stroke-width="1.2"/>
                ${headgear}
                ${shield}
                ${weapon}
            `;
        }

        const label = type?.name || unit.unitTypeId;
        const title = `${label} · ${player ? 'Atacante' : 'Defensor'} · ${health}/${healthMax} PV`;

        return `
            <g
                class="g7-unit-sprite ${
                    player ? 'is-player' : 'is-opponent'
                }"
                transform="translate(${x + facing * attackMotion.lunge} ${y})"
            >
                <title>${escapeHtml(title)}</title>

                <ellipse cx="0" cy="19" rx="17" ry="3.5"
                    fill="#000" fill-opacity=".52"/>

                <g transform="scale(${facing} 1.08)">
                    ${figure}

                    ${
                        attackMotion.swing > 0
                            ? `
                                <path
                                    class="g7-melee-swing"
                                    d="M 8 -25 Q 33 -13 23 7"
                                    fill="none"
                                    stroke="#fff0b5"
                                    stroke-width="3"
                                    stroke-linecap="round"
                                    opacity="${attackMotion.swing}"
                                    filter="url(#g7ProjectileGlow)"/>
                              `
                            : ''
                    }
                </g>

                <rect x="-19" y="25" width="38" height="4"
                    rx="2" fill="#100d0b"
                    stroke="#d3a77d" stroke-width=".6"/>

                <rect x="-18" y="26" width="${36 * healthRatio}" height="2"
                    rx="1" fill="${healthColor}"/>
            </g>
        `;
    }

    function getBattlefieldGeometry() {
        const compact = window.matchMedia(
            '(max-width: 760px)'
        ).matches;

        if (compact) {
            return {
                width: 1000,
                height: 1000,
                left: 34,
                right: 34,
                top: 78,
                laneHeight: 112
            };
        }

        return {
            width: 1600,
            height: 760,
            left: 55,
            right: 55,
            top: 65,
            laneHeight: 84
        };
    }

    function getVisualUnitX(unit, sourceSnapshot) {
        const definition = findUnit(unit.unitTypeId);

        if (
            definition?.attack?.mode !== 'melee' ||
            !unit.targetId
        ) {
            return Number(unit.x) || 0;
        }

        const target = (sourceSnapshot?.units || []).find(
            item => item.id === unit.targetId
        );

        if (
            !target ||
            target.laneIndex !== unit.laneIndex ||
            target.teamId === unit.teamId ||
            target.available === false
        ) {
            return Number(unit.x) || 0;
        }

        const gap = (target.x - unit.x) * unit.direction;

        if (gap < 0 || gap > 0.7) {
            return Number(unit.x) || 0;
        }

        // Los cuerpos se detienen visualmente antes de superponerse.
        return Math.max(
            0,
            Math.min(
                FIELD_LENGTH_M,
                target.x - unit.direction * 0.23
            )
        );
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

    function registerCombatEvents(sourceSnapshot) {
        const events = sourceSnapshot?.recentEvents || [];
        const now = performance.now();

        for (const event of events) {
            if (event.type !== 'melee_attack') continue;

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

            if (event.targetId) {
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

        const clampedSample = Math.max(40, Math.min(220, rawElapsed));
        window.__g7SnapshotEmaMs = window.__g7SnapshotEmaMs
            ? window.__g7SnapshotEmaMs * 0.72 + clampedSample * 0.28
            : defaultIntervalMs;

        lastSnapshotReceivedAt = now;
        unitInterpolationStartedAt = now;

        const minInterpolationMs = campaignAdapter ? 65 : 95;
        const maxInterpolationMs = campaignAdapter ? 145 : 190;

        unitInterpolationDurationMs =
            nextSnapshot.paused === true ||
            nextSnapshot.status !== 'active'
                ? 0
                : Math.max(
                    minInterpolationMs,
                    Math.min(maxInterpolationMs, window.__g7SnapshotEmaMs * 1.05)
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

    const G7_UNIT_SHORT_NAMES = Object.freeze({
        warrior: 'Guerrero',
        archer: 'Arquero',
        squire: 'Escudero',
        shield_archer: 'ACE',
        spiked_squire: 'ECC',
        heavy_squire: 'EP',
        hare: 'Liebre',
        unshielded_warrior: 'GSE',
        mace_warrior: 'GCM',
        mage: 'Mago',
        healer: 'Curandero',
        horse_warrior: 'GCC',
        horse_archer: 'ACC',
        dove: 'Paloma',
        judas: 'Judas',
        illusionist_warrior: 'GAA',
        illusionist_dove: 'PAGC'
    });

    function getUnitShortName(unit) {
        if (!unit) return '';
        return G7_UNIT_SHORT_NAMES[unit.id] || unit.name || '';
    }

    /*
     * Cada perfil tiene una silueta y equipamiento propios.
     * Se utiliza appearance.profileId, no el identificador de
     * combate, para representar correctamente los disfraces.
     */

    function renderUnitPortrait(unit) {
        const profileId =
            unit?.appearance?.profileId ||
            unit?.id ||
            'warrior';

        const figures = {

            warrior: `
                <ellipse cx="24" cy="45" rx="12" ry="2"
                    fill="#38251a" opacity=".22"/>
                <path d="M18 22 L14 34 L17 43
                         M30 22 L34 34 L31 43"
                    fill="none" stroke="#48382c"
                    stroke-width="4" stroke-linecap="round"/>
                <path d="M16 19 Q24 14 32 19
                         L33 33 Q24 38 15 33 Z"
                    fill="#9c754c" stroke="#38251a" stroke-width="1.5"/>
                <circle cx="24" cy="11.5" r="5"
                    fill="#edc49a" stroke="#49352a" stroke-width="1.4"/>
                <path d="M17 11 Q18 2 24 3 Q31 2 32 11
                         L29 16 L19 16 Z"
                    fill="#91999d" stroke="#38251a" stroke-width="1.5"/>
                <path d="M21 5 L24 1 L27 5"
                    fill="none" stroke="#b65c42" stroke-width="2"/>
                <path d="M8 22 L16 24 L16 37
                         L10 40 L6 35 Z"
                    fill="#527e96" stroke="#38251a" stroke-width="1.5"/>
                <path d="M36 22 L42 5"
                    stroke="#ddd3bd" stroke-width="2.5"
                    stroke-linecap="round"/>
                <path d="M39 7 L44 2"
                    stroke="#765536" stroke-width="2"/>
            `,

            archer: `
                <ellipse cx="24" cy="45" rx="11" ry="2"
                    fill="#38251a" opacity=".2"/>
                <path d="M19 24 L18 37 L15 44
                         M29 24 L31 37 L33 44"
                    fill="none" stroke="#49352a"
                    stroke-width="2.8" stroke-linecap="round"/>
                <path d="M17 20 Q24 16 31 20
                         L31 34 L17 34 Z"
                    fill="#527d5b" stroke="#38251a" stroke-width="1.5"/>
                <circle cx="24" cy="12" r="5"
                    fill="#edc49a" stroke="#49352a" stroke-width="1.3"/>
                <path d="M17 12 Q18 3 24 4 Q31 3 32 12
                         L30 17 L18 17 Z"
                    fill="#46684d" stroke="#38251a" stroke-width="1.3"/>
                <path d="M8 6 Q0 23 10 39
                         Q17 23 8 6"
                    fill="none" stroke="#cda568" stroke-width="2"/>
                <path d="M8 7 L8 39"
                    stroke="#ead5a9" stroke-width=".8"/>
                <path d="M34 14 L41 5 L39 30"
                    fill="none" stroke="#765536" stroke-width="1.6"/>
                <path d="M36 19 L43 19"
                    stroke="#d3bd8f" stroke-width="1.5"/>
            `,

            squire: `
                <ellipse cx="24" cy="45" rx="13" ry="2"
                    fill="#38251a" opacity=".2"/>
                <path d="M18 24 L16 36 L14 44
                         M29 24 L32 36 L34 44"
                    fill="none" stroke="#49352a"
                    stroke-width="3.5" stroke-linecap="round"/>
                <path d="M16 18 Q24 14 32 18
                         L33 34 Q24 37 15 34 Z"
                    fill="#8d9698" stroke="#38251a" stroke-width="1.5"/>
                <circle cx="24" cy="11" r="5"
                    fill="#edc49a" stroke="#49352a" stroke-width="1.4"/>
                <path d="M17 9 Q24 1 31 9 L30 15
                         L18 15 Z"
                    fill="#a4aaad" stroke="#38251a" stroke-width="1.4"/>
                <path d="M6 17 Q13 18 17 22
                         L16 39 Q10 42 5 36 Z"
                    fill="#447d9b" stroke="#38251a" stroke-width="1.8"/>
                <path d="M10 21 L10 36 M6 29 L16 29"
                    stroke="#e4ca91" stroke-width="1.4"/>
            `,

            shield_archer: `
                <ellipse cx="24" cy="45" rx="12" ry="2"
                    fill="#38251a" opacity=".2"/>
                <path d="M17 23 L16 36 L14 44
                         M29 23 L31 36 L34 44"
                    fill="none" stroke="#49352a"
                    stroke-width="3" stroke-linecap="round"/>
                <path d="M17 19 Q24 15 31 19
                         L32 34 L16 34 Z"
                    fill="#4d8060" stroke="#38251a" stroke-width="1.5"/>
                <circle cx="24" cy="11" r="5"
                    fill="#edc49a" stroke="#49352a" stroke-width="1.3"/>
                <path d="M17 11 Q19 3 24 4 Q30 3 31 11
                         L30 15 L18 15 Z"
                    fill="#416f54" stroke="#38251a" stroke-width="1.3"/>
                <path d="M7 6 Q0 22 9 36
                         Q16 22 7 6"
                    fill="none" stroke="#d2ad71" stroke-width="1.9"/>
                <path d="M34 20 L41 9"
                    stroke="#ad8c5a" stroke-width="1.5"/>
                <path d="M31 22 L38 16 L43 28
                         L36 37 L31 34 Z"
                    fill="#57879d" stroke="#38251a" stroke-width="1.6"/>
                <path d="M36 21 L38 32"
                    stroke="#e3c88e" stroke-width="1.2"/>
            `,

            spiked_squire: `
                <ellipse cx="24" cy="45" rx="13" ry="2"
                    fill="#38251a" opacity=".2"/>
                <path d="M17 25 L15 37 L13 44
                         M30 25 L32 37 L35 44"
                    fill="none" stroke="#49352a"
                    stroke-width="3.6" stroke-linecap="round"/>
                <path d="M14 18 Q24 13 34 18
                         L34 35 Q24 39 14 35 Z"
                    fill="#727f89" stroke="#38251a" stroke-width="1.7"/>
                <circle cx="24" cy="11" r="5.3"
                    fill="#edc49a" stroke="#49352a" stroke-width="1.4"/>
                <path d="M17 9 L21 3 L24 7 L28 2 L32 10
                         L29 15 L19 15 Z"
                    fill="#969fa2" stroke="#38251a" stroke-width="1.2"/>
                <path d="M7 20 L15 22 L16 35
                         L10 39 L5 34 Z"
                    fill="#5b7688" stroke="#38251a" stroke-width="1.5"/>
                <path d="M5 22 L2 17 L8 19
                         M12 22 L16 17 L17 24
                         M6 34 L2 39 L9 38
                         M14 33 L18 37 L14 41"
                    fill="#d8ae6d" stroke="#654a2e" stroke-width="1.2"/>
            `,

            heavy_squire: `
                <ellipse cx="24" cy="45" rx="15" ry="2"
                    fill="#38251a" opacity=".2"/>
                <path d="M15 27 L14 40 L11 44
                         M33 27 L34 40 L37 44"
                    fill="none" stroke="#49352a"
                    stroke-width="5" stroke-linecap="round"/>
                <path d="M11 17 Q24 10 37 17
                         L38 35 Q24 41 10 35 Z"
                    fill="#92999c" stroke="#38251a" stroke-width="2"/>
                <circle cx="24" cy="11" r="6"
                    fill="#c6c7bd" stroke="#38251a" stroke-width="1.7"/>
                <path d="M15 9 L19 3 L24 6 L29 2 L34 10
                         L31 16 L17 16 Z"
                    fill="#737e87" stroke="#38251a" stroke-width="1.6"/>
                <path d="M5 18 L17 18 L18 39
                         L10 41 L5 34 Z"
                    fill="#54768e" stroke="#38251a" stroke-width="1.8"/>
                <path d="M9 22 L14 36 M6 29 L16 29"
                    stroke="#dfc18d" stroke-width="1.5"/>
                <path d="M19 21 L29 21 L24 31 Z"
                    fill="#d0b57e" stroke="#49352a" stroke-width="1"/>
            `,

            hare: `
                <ellipse cx="24" cy="44" rx="12" ry="2"
                    fill="#38251a" opacity=".2"/>
                <path d="M11 26 Q8 18 17 17
                         Q22 17 27 23 Q36 20 38 29
                         Q36 38 23 37 Q12 36 11 26 Z"
                    fill="#cba174" stroke="#49352a" stroke-width="1.5"/>
                <path d="M15 19 Q4 1 11 2
                         Q18 4 19 21
                         M21 18 Q17 0 24 3
                         Q29 6 25 22"
                    fill="#d5aa7d" stroke="#49352a" stroke-width="1.6"/>
                <path d="M11 29 Q3 30 5 36"
                    fill="none" stroke="#49352a" stroke-width="2.2"/>
                <circle cx="31" cy="26" r="1.6" fill="#38251a"/>
                <path d="M15 34 L10 42 M25 36 L28 43
                         M34 32 L41 36"
                    fill="none" stroke="#49352a" stroke-width="2.4"
                    stroke-linecap="round"/>
            `,

            unshielded_warrior: `
                <ellipse cx="24" cy="45" rx="10" ry="2"
                    fill="#38251a" opacity=".2"/>
                <path d="M20 24 L18 37 L15 44
                         M28 24 L30 37 L33 44"
                    fill="none" stroke="#49352a"
                    stroke-width="2.8" stroke-linecap="round"/>
                <path d="M18 18 Q24 15 30 18
                         L31 34 L17 34 Z"
                    fill="#a77c51" stroke="#38251a" stroke-width="1.4"/>
                <circle cx="24" cy="11" r="5"
                    fill="#edc49a" stroke="#49352a" stroke-width="1.3"/>
                <path d="M17 10 L20 4 L24 7 L29 3 L32 11
                         L29 15 L19 15 Z"
                    fill="#8b969d" stroke="#38251a" stroke-width="1.3"/>
                <path d="M33 25 L41 5"
                    stroke="#d3d4cf" stroke-width="2.5"
                    stroke-linecap="round"/>
                <path d="M39 8 L44 2"
                    stroke="#9e794e" stroke-width="1.8"/>
                <path d="M18 23 L12 28"
                    stroke="#e0bd88" stroke-width="2"/>
            `,

            mace_warrior: `
                <ellipse cx="24" cy="45" rx="11" ry="2"
                    fill="#38251a" opacity=".2"/>
                <path d="M18 24 L17 38 L14 44
                         M30 24 L31 38 L34 44"
                    fill="none" stroke="#49352a"
                    stroke-width="3" stroke-linecap="round"/>
                <path d="M16 18 Q24 13 32 18
                         L33 34 Q24 38 15 34 Z"
                    fill="#876d55" stroke="#38251a" stroke-width="1.5"/>
                <circle cx="24" cy="11" r="5"
                    fill="#edc49a" stroke="#49352a" stroke-width="1.3"/>
                <path d="M17 9 L21 3 L24 6 L29 3 L32 10
                         L29 15 L19 15 Z"
                    fill="#92999c" stroke="#38251a" stroke-width="1.4"/>
                <path d="M35 24 L41 9"
                    stroke="#805d39" stroke-width="2.8"
                    stroke-linecap="round"/>
                <circle cx="42" cy="6" r="4.3"
                    fill="#929a9e" stroke="#38251a" stroke-width="1.5"/>
                <path d="M40 2 L44 10 M38 6 L46 6"
                    stroke="#d5d5d0" stroke-width="1"/>
            `,

            mage: `
                <path d="M16 21 Q24 16 32 21
                         L35 44 L13 44 Z"
                    fill="#62568b" stroke="#38251a" stroke-width="1.5"/>
                <circle cx="24" cy="14" r="5"
                    fill="#edc49a" stroke="#49352a" stroke-width="1.3"/>
                <path d="M13 13 L24 0 L35 13 Z"
                    fill="#51456f" stroke="#38251a" stroke-width="1.6"/>
                <path d="M17 12 L31 12"
                    stroke="#d9b875" stroke-width="1.4"/>
                <path d="M37 13 L37 43"
                    stroke="#89633f" stroke-width="2.4"/>
                <path d="M32 13 L42 13"
                    stroke="#e6c77e" stroke-width="2"/>
                <path d="M37 5 L40 10 L45 12 L40 15
                         L37 20 L34 15 L29 12 L34 10 Z"
                    fill="#f3d16f" stroke="#80552e" stroke-width=".9"/>
                <path d="M21 27 L27 27 L24 34 Z"
                    fill="#e1c47f"/>
            `,

            healer: `
                <path d="M16 21 Q24 17 32 21
                         L35 44 L13 44 Z"
                    fill="#e7e1d2" stroke="#49352a" stroke-width="1.5"/>
                <circle cx="24" cy="13" r="5"
                    fill="#edc49a" stroke="#49352a" stroke-width="1.3"/>
                <path d="M17 10 Q24 2 31 10
                         L30 15 L18 15 Z"
                    fill="#e5e4d9" stroke="#49352a" stroke-width="1.2"/>
                <path d="M37 11 L37 43"
                    stroke="#8d6840" stroke-width="2.4"/>
                <path d="M32 17 L42 17 M37 11 L37 23"
                    stroke="#d9bc7e" stroke-width="2.5"/>
                <path d="M20 25 L28 25 L28 34 L20 34 Z"
                    fill="#a34e43"/>
                <path d="M24 24 L24 35"
                    stroke="#fff4e6" stroke-width="1.8"/>
            `,

            horse_warrior: `
                <ellipse cx="24" cy="45" rx="20" ry="2"
                    fill="#38251a" opacity=".2"/>
                <path d="M4 28 Q9 18 26 23
                         Q36 24 39 33 L35 39
                         L12 39 L6 35 Z"
                    fill="#9a6844" stroke="#49352a" stroke-width="1.5"/>
                <path d="M33 26 L37 14 L44 17
                         L41 31 L36 32 Z"
                    fill="#9a6844" stroke="#49352a" stroke-width="1.5"/>
                <path d="M12 37 L10 44 M22 38 L23 44
                         M32 37 L35 44"
                    stroke="#49352a" stroke-width="2.6"
                    stroke-linecap="round"/>
                <path d="M19 18 Q24 14 30 18
                         L32 29 L17 29 Z"
                    fill="#b77e4b" stroke="#49352a" stroke-width="1.4"/>
                <circle cx="24" cy="11" r="4.5"
                    fill="#edc49a" stroke="#49352a" stroke-width="1.2"/>
                <path d="M19 10 L22 4 L25 7 L30 5 L30 14
                         L20 14 Z"
                    fill="#a3a9a9" stroke="#38251a" stroke-width="1.1"/>
                <path d="M30 19 L42 4"
                    stroke="#ddd0ae" stroke-width="2"/>
                <path d="M39 7 L44 2"
                    stroke="#8b633d" stroke-width="1.6"/>
            `,

            horse_archer: `
                <ellipse cx="24" cy="45" rx="20" ry="2"
                    fill="#38251a" opacity=".2"/>
                <path d="M4 28 Q9 18 26 23
                         Q36 24 39 33 L35 39
                         L12 39 L6 35 Z"
                    fill="#a07a4d" stroke="#49352a" stroke-width="1.5"/>
                <path d="M33 26 L37 14 L44 17
                         L41 31 L36 32 Z"
                    fill="#a07a4d" stroke="#49352a" stroke-width="1.5"/>
                <path d="M12 37 L10 44 M22 38 L23 44
                         M32 37 L35 44"
                    stroke="#49352a" stroke-width="2.6"
                    stroke-linecap="round"/>
                <path d="M19 18 Q24 14 30 18
                         L32 29 L17 29 Z"
                    fill="#638268" stroke="#49352a" stroke-width="1.4"/>
                <circle cx="24" cy="11" r="4.5"
                    fill="#edc49a" stroke="#49352a" stroke-width="1.2"/>
                <path d="M18 10 Q24 3 31 10
                         L29 14 L20 14 Z"
                    fill="#547d63" stroke="#38251a" stroke-width="1.1"/>
                <path d="M41 6 Q32 17 41 30"
                    fill="none" stroke="#e2bf7f" stroke-width="2"/>
                <path d="M36 19 L45 19"
                    stroke="#e2bf7f" stroke-width="1.5"/>
            `,

            dove: `
                <ellipse cx="24" cy="44" rx="12" ry="2"
                    fill="#38251a" opacity=".18"/>
                <path d="M8 25 Q2 9 18 18
                         Q23 8 29 17 Q40 12 43 23
                         Q37 31 26 33 Q17 34 8 25 Z"
                    fill="#e8e8df" stroke="#606b70" stroke-width="1.4"/>
                <path d="M19 23 Q7 9 5 17
                         Q9 27 21 29"
                    fill="#cbd6db" stroke="#606b70" stroke-width="1.3"/>
                <path d="M28 20 L43 18 L35 25"
                    fill="#d5a35b" stroke="#735034" stroke-width="1"/>
                <circle cx="34" cy="19" r="1.2" fill="#26353b"/>
                <path d="M19 32 L16 39 M26 32 L28 39"
                    stroke="#9a7043" stroke-width="1.5"/>
            `,

            judas: `
                <path d="M13 17 Q15 2 25 4 Q36 3 36 17
                         L34 25 L38 43 L11 43 L15 25 Z"
                    fill="#62505f" stroke="#38251a" stroke-width="1.6"/>
                <path d="M16 17 Q18 6 25 7 Q33 7 34 17
                         L31 22 L18 22 Z"
                    fill="#302b37" stroke="#38251a" stroke-width="1.3"/>
                <ellipse cx="25" cy="17" rx="5" ry="4"
                    fill="#d0aa83"/>
                <path d="M18 19 L22 20 M28 20 L32 19"
                    stroke="#302b37" stroke-width="1.5"/>
                <path d="M36 17 L42 40"
                    stroke="#896541" stroke-width="2.3"/>
                <path d="M38 9 L42 4"
                    stroke="#d4c3a2" stroke-width="1.8"/>
                <path d="M22 27 L28 27 L25 34 Z"
                    fill="#a84a40"/>
            `
        };

        const figure = figures[profileId] || figures.warrior;

        return `
            <svg
                class="g7-unit-portrait"
                viewBox="0 0 48 48"
                role="presentation"
                aria-hidden="true"
                focusable="false"
            >
                ${figure}
            </svg>
        `;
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

        for (const entry of unitInterpolation) {
            const unit = entry.unit;
            const id = String(unit.id);
            activeIds.add(id);

            const interpX = entry.fromX + (entry.toX - entry.fromX) * progress;
            const px = mapX(interpX);
            const py = mapY(unit.laneIndex);
            const player = unit.teamId === 'player' || unit.teamId === 'attacker';
            const facing = player ? 1 : -1;
            const attackMotion = getAttackMotion(unit);

            const healthMax = Math.max(1, Number(unit.maxHealth) || 1);
            const health = Math.max(0, Number(unit.currentHealth) || 0);
            const healthRatio = Math.max(0, Math.min(1, health / healthMax));
            const visualKey = `${unit.unitTypeId}:${unit.teamId}:${attackMotion.swing > 0 ? 1 : 0}`;

            let node = existingNodes.get(id);
            if (!node || node.dataset.g7VisualKey !== visualKey) {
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
                node.setAttribute(
                    'transform',
                    `translate(${px + facing * attackMotion.lunge} ${py})`
                );
                const rects = node.querySelectorAll(':scope > rect');
                if (rects.length >= 2) {
                    const bar = rects[1];
                    bar.setAttribute('width', String(36 * healthRatio));
                    bar.setAttribute(
                        'fill',
                        healthRatio > 0.6 ? '#7dd18b' : healthRatio > 0.3 ? '#e5c15d' : '#e35b4f'
                    );
                }
            }
        }

        for (const [id, node] of existingNodes) {
            if (!activeIds.has(id)) {
                node.remove();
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

        for (const entry of projectileInterpolation) {
            const projectile = entry.projectile;
            const id = String(projectile.id);
            activeIds.add(id);

            const x = mapX(entry.fromX + (entry.toX - entry.fromX) * progress);
            const y = mapY(projectile.laneIndex);
            const direction = projectile.direction || 1;
            const player = projectile.ownerTeamId === 'player' || projectile.ownerTeamId === 'attacker';
            const color = player ? '#ffbd72' : '#78caff';

            let node = existingNodes.get(id);
            if (!node) {
                const wrapper = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
                wrapper.innerHTML = `
                    <g data-g7-proj-id="${escapeHtml(id)}" transform="translate(${x} ${y})"
                        filter="url(#g7ProjectileGlow)">
                        <path
                            d="M ${-direction * 11} 0
                               L ${direction * 9} 0
                               M ${direction * 2} -5
                               L ${direction * 10} 0
                               L ${direction * 2} 5"
                            fill="none"
                            stroke="${color}"
                            stroke-width="3.5"
                            stroke-linecap="round"
                            stroke-linejoin="round"/>
                        <circle cx="0" cy="0" r="2.5"
                            fill="#fff3ca"/>
                    </g>
                `.trim();
                const created = wrapper.firstElementChild;
                if (created) {
                    group.appendChild(created);
                }
            } else {
                node.setAttribute('transform', `translate(${x} ${y})`);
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
                                    data-cooldown-speed="${snapshot.speedMultiplier || 1}"
                                    data-cooldown-running="${
                                        !paused && !finished ? 'true' : 'false'
                                    }"
                                    style="--g7-cooldown-fill:${fill}%"
                                    aria-hidden="true"
                                >
                                    ${renderUnitPortrait(unit)}
                                </span>

                                <strong>${escapeHtml(getUnitShortName(unit))}</strong>
                            </button>

                            <small class="g7-battle-unit-full-name">
                                ${escapeHtml(unit.name)}
                            </small>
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
                    wheel.dataset.cooldownSpeed = String(snapshot.speedMultiplier || 1);
                    wheel.dataset.cooldownRunning = !paused && !finished ? 'true' : 'false';
                }
            });
            updateCooldownWheels(cooldownCapturedAt);
        }

        const selected = findUnit(displayedUnitId);
        const infoEl = get('g7SelectedUnitInfo');
        if (infoEl) {
            infoEl.textContent = selected
                ? `${getUnitShortName(selected)}: ${selected.health} PV · ${selected.damage} daño · ${selected.speedMps} m/s`
                : '';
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

        details.innerHTML = ['attacker', 'defender'].map(side => {
            const team = snapshot.teams.find(item => item.id === side);
            const stats = statistics[side] || {};

            const percent = Number(
                stats.maxVictoryPercent ??
                snapshot.progressByTeam?.[side] ??
                0
            );

            const crowns = Number(rewards[side]) || 0;

            return `
                <article class="g7-campaign-result-side">
                    <strong>${escapeHtml(team?.name || side)}</strong>
                    <span>${Number(stats.frontImpacts) || 0} impactos en el frente</span>
                    <span>${Number(stats.unitsLaunched) || 0} tropas desplegadas</span>
                    <span>${percent.toFixed(1)} % máximo</span>
                    <span>+${crowns} coronas</span>
                </article>
            `;
        }).join('');

        const won =
            snapshot.result?.winnerTeamId === campaignAdapter.viewerSide;

        const team = campaignAdapter.team || {};
        const reward = campaignAdapter.result?.unitUnlock || null;

        if (!won || !campaignAdapter.sendPurchase || !reward) {
            setHidden(shop, true);
            return;
        }

        setHidden(shop, false);

        const defeatedClanLabel = reward.clanName || 'el clan derrotado';

        if (reward.claimedUnitId) {
            const claimedUnit = findUnit(reward.claimedUnitId);
            shop.innerHTML = `
                <div class="g7-campaign-shop-heading">
                    <strong>RECOMPENSA DE VICTORIA RECLAMADA</strong>
                    <span>${escapeHtml(claimedUnit?.name || reward.claimedUnitId)} incorporada a tu nación (${escapeHtml(defeatedClanLabel)}).</span>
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
            shop.innerHTML = `
                <div class="g7-campaign-shop-heading">
                    <strong>RECOMPENSA DE VICTORIA</strong>
                    <span>Ya dispones de todas las tropas exclusivas de ${escapeHtml(defeatedClanLabel)}.</span>
                </div>
            `;
            return;
        }

        shop.innerHTML = `
            <div class="g7-campaign-shop-heading">
                <strong>RECOMPENSA DE VICTORIA · ${escapeHtml(defeatedClanLabel.toLocaleUpperCase('es-ES'))}</strong>
                <span>Elige una tropa exclusiva del clan derrotado para incorporarla gratis a tu ejército.</span>
            </div>
            <div class="g7-campaign-shop-units">
                ${rewardUnits.map(unit => `
                    <button
                        type="button"
                        data-g7-buy-unit="${escapeHtml(unit.id)}"
                    >
                        <strong>${escapeHtml(unit.name)}</strong>
                        <span>RECLAMAR GRATIS</span>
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

        if (winner) {
            const winnerName = campaignAdapter
                ? (winner.name || 'Ejército vencedor')
                : (
                    findClan(winner.clanId)?.name ||
                    winner.name ||
                    'Ejército vencedor'
                );

            const provinceName =
                battleTerritory?.province?.name ||
                'Territorio de Eldoria';

            const countryName =
                battleTerritory?.country?.displayName ||
                'Eldoria';

            get('g7BattleResultTitle').textContent =
                `VICTORIA PARA ${winnerName.toLocaleUpperCase('es-ES')}`;

            get('g7BattleResultDescription').textContent =
                `${provinceName} · ${countryName} · ${formatTime(snapshot.elapsedMs)}`;

            if (!campaignAdapter && !victoryStartedAt) {
                createVictoryTroops();
                refreshUnitAnimation();
            }
        } else {
            get('g7BattleResultTitle').textContent = 'EMPATE';

            get('g7BattleResultDescription').textContent =
                `Ningún ejército ha vencido · ${formatTime(snapshot.elapsedMs)}`;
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
                ? '← VOLVER AL MAPA'
                : '← ABANDONAR';
        }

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
            defenderName: publicBattle.defenderName || 'Defensor'
        };

        battleId = null;
        accessToken = null;

        battleTerritory = {
            province: {
                name: campaignAdapter.provinceName
            },
            country: {
                displayName:
                    `${campaignAdapter.attackerName} vs ${campaignAdapter.defenderName}`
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
                displayName:
                    `${campaignAdapter.attackerName} vs ${campaignAdapter.defenderName}`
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
        seenCombatEventKeys.clear();
        victoryTroops = [];
        victoryStartedAt = 0;
        lastAnimatedSnapshot = null;
        lastSnapshotReceivedAt = 0;
        battleClockSnapshot = null;
        lastScoreSnapshot = null;
        scoreInterpolation = null;

        campaignAdapter = null;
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

    function installControls() {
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
        openCampaignBattle,
        updateCampaignBattle
    };
})();


/* GUERRA 7 SCROLL AND CONSTRUCTION SEAL 1 */
(() => {
    const screen = document.getElementById('guerra7Screen');

    if (
        !screen ||
        !screen.querySelector('.g7-landing-summary') ||
        document.querySelector('.g7-works-tapes')
    ) {
        return;
    }

    const tapes = document.createElement('div');

    tapes.className = 'g7-works-tapes';
    tapes.setAttribute('aria-hidden', 'true');

    tapes.innerHTML = `
        <div class="g7-works-tape g7-works-tape-one"></div>
        <div class="g7-works-tape g7-works-tape-two"></div>
        <div class="g7-works-tape g7-works-tape-three"></div>
    `;

    document.body.appendChild(tapes);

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
