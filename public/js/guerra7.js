(() => {
    'use strict';

    const SVG_NS = 'http://www.w3.org/2000/svg';
    // Dimensiones del mapa activo (cambian con el mapa de la sala).
    let MAP_WIDTH = 1086;
    let MAP_HEIGHT = 1449;

    const DEFAULT_MAP_ID = 'volcanic';
    const DEFAULT_RIBBON = 'ATLAS DE ELDORIA · MAPA VOLCÁNICO';

    // mapId → promesa con { mapData, worldData, scenarioData }.
    const mapBundles = new Map();
    let currentMapId = null;
    let requestedMapId = null;
    let pendingCampaignArgs = null;

    const ZONES = {
        zone_01: { name: 'Rojo', color: '#cf514b' },
        zone_02: { name: 'Verde', color: '#579766' },
        zone_03: { name: 'Azul', color: '#4e8fc2' },
        zone_04: { name: 'Violeta', color: '#9364b8' },
        zone_05: { name: 'Amarillo', color: '#d3b84e' },
        zone_06: { name: 'Naranja', color: '#d98742' }
    };

    let mapData = null;
    let worldData = null;
    let scenarioData = null;
    let selectedProvinceId = null;
    let selectedZoneId = null;
    let currentView = { x: 0, y: 0, width: MAP_WIDTH, height: MAP_HEIGHT };
    let panStart = null;
    let listenersInstalled = false;
    let suppressMapClickUntil = 0;
    let campaignState = null;
    let campaignBattles = [];
    let campaignSelectionHandler = null;
    const hatchById = new Map();

    // Fase 4: propietario anterior de cada provincia, para destacar los
    // cambios de dueño durante unos segundos.
    const OWNER_CHANGE_HIGHLIGHT_MS = 2600;
    let previousOwnerByProvince = new Map();
    let observedCampaignRoomId = null;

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

    function countryById(id) {
        return worldData?.countries?.find(country => country.id === id) || null;
    }

    function zoneFor(province) {
        const country = countryById(province.zoneId);

        if (country) {
            return {
                name: country.shortName,
                displayName: country.displayName,
                color: country.color,
                type: country.type
            };
        }

        return ZONES[province.zoneId] || {
            name: province.zoneId || 'Desconocido',
            displayName: province.zoneId || 'Desconocido',
            color: '#777777',
            type: 'unknown'
        };
    }

    function provinceById(id) {
        return mapData?.provinces.find(province => province.id === id);
    }


    function renderCountryList() {
        const container = get('g7CountryList');
        if (!container || !mapData || !worldData) return;

        const countries = [...worldData.countries].sort(
            (a, b) => a.order - b.order
        );

        container.innerHTML = countries.map(country => {
            const capital = provinceById(country.capitalProvinceId);
            const neutral = country.type === 'neutral';
            const selected = country.id === selectedZoneId;

            return `
                <button
                    type="button"
                    class="g7-country-option ${selected ? 'is-active' : ''}"
                    data-g7-country="${escapeHtml(country.id)}"
                    aria-pressed="${selected ? 'true' : 'false'}"
                >
                    <i class="g7-country-swatch-large" style="background:${escapeHtml(country.color)}"></i>
                    <span>
                        <strong>${escapeHtml(country.displayName)}</strong>
                        <small>
                            ${country.provinceCount} provincias ·
                            ${neutral ? 'Neutral' : 'Jugable'}
                            ${capital ? ' · Capital: ' + escapeHtml(capital.name) : ''}
                        </small>
                    </span>
                    <i aria-hidden="true">›</i>
                </button>
            `;
        }).join('');

        container.querySelectorAll('[data-g7-country]').forEach(button => {
            button.addEventListener('click', () => {
                selectCountry(button.dataset.g7Country);
            });
        });
    }

    function applyViewBox() {
        const svg = get('g7MapSvg');
        if (!svg) return;

        svg.setAttribute(
            'viewBox',
            `${currentView.x} ${currentView.y} ${currentView.width} ${currentView.height}`
        );
    }

    function clampView() {
        currentView.width = Math.min(MAP_WIDTH, Math.max(260, currentView.width));
        currentView.height = currentView.width * MAP_HEIGHT / MAP_WIDTH;

        currentView.x = Math.max(0, Math.min(MAP_WIDTH - currentView.width, currentView.x));
        currentView.y = Math.max(0, Math.min(MAP_HEIGHT - currentView.height, currentView.y));
    }

    function zoomAt(factor, clientX, clientY) {
        const svg = get('g7MapSvg');
        if (!svg) return;

        const rect = svg.getBoundingClientRect();
        const rx = clientX == null ? .5 : Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
        const ry = clientY == null ? .5 : Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));

        const anchorX = currentView.x + currentView.width * rx;
        const anchorY = currentView.y + currentView.height * ry;
        const newWidth = Math.max(260, Math.min(MAP_WIDTH, currentView.width * factor));
        const newHeight = newWidth * MAP_HEIGHT / MAP_WIDTH;

        currentView = {
            x: anchorX - newWidth * rx,
            y: anchorY - newHeight * ry,
            width: newWidth,
            height: newHeight
        };

        clampView();
        applyViewBox();
    }

    function setZoom(direction) {
        zoomAt(direction === 'in' ? .78 : 1.28);
    }

    function resetView() {
        currentView = { x: 0, y: 0, width: MAP_WIDTH, height: MAP_HEIGHT };
        applyViewBox();
    }



    function getCampaignProvinceSelection(province) {
        if (!campaignState || !Array.isArray(campaignState.provinces)) {
            return null;
        }

        const currentProvince = campaignState.provinces.find(
            item => item.id === province.id
        );

        const ownerZoneId =
            currentProvince?.ownerCountryId || province.zoneId;

        const me = (campaignState.players || []).find(
            player => player.isMe && !player.abandoned
        ) || null;
        const playerId = me?.id || campaignState.viewerId || window.app?.myPlayerId;

        const playerTeam = campaignState.teams?.find(
            team => team.playerId === playerId
        ) || null;

        const ownerTeam = campaignState.teams?.find(
            team => team.zoneId === ownerZoneId
        ) || null;

        const ownerCountry = countryById(ownerZoneId);

        const activeBattle = campaignBattles.find(battle =>
            battle.status === 'ACTIVE' &&
            battle.provinceId === province.id
        ) || null;

        const underAttack = Boolean(activeBattle);

        const playerBusy = campaignBattles.some(battle =>
            battle.status === 'ACTIVE' &&
            Boolean(battle.viewerSide)
        );

        const isOwn = Boolean(
            playerTeam &&
            playerTeam.zoneId === ownerZoneId
        );

        const isFrontier = Boolean(
            playerTeam &&
            !isOwn &&
            (province.neighbors || []).some(neighborId => {
                const neighbor = campaignState.provinces.find(
                    item => item.id === neighborId
                );

                return neighbor?.ownerCountryId === playerTeam.zoneId;
            })
        );

        const now = Date.now();

        const initialCapitalProtected = Boolean(
            province.capital &&
            currentProvince?.ownerCountryId ===
                currentProvince?.initialControllerCountryId &&
            Number.isFinite(campaignState.campaignStartedAt) &&
            now < campaignState.campaignStartedAt +
                (Number(campaignState.initialCapitalProtectionMs) || 180000)
        );

        const reconquestProtected = Boolean(
            currentProvince?.protectedAgainstCountryId === playerTeam?.zoneId &&
            Number.isFinite(currentProvince?.protectionUntil) &&
            now < currentProvince.protectionUntil
        );

        const canAttack = Boolean(
            campaignState.phase === 'ACTIVE' &&
            playerTeam &&
            !playerTeam.isNeutral &&
            !isOwn &&
            isFrontier &&
            !underAttack &&
            !playerBusy &&
            !initialCapitalProtected &&
            !reconquestProtected
        );

        const canDefend = Boolean(
            campaignState.phase === 'ACTIVE' &&
            playerTeam &&
            !playerTeam.isNeutral &&
            isOwn &&
            underAttack &&
            activeBattle?.defenderNationId === playerTeam.nationId &&
            !activeBattle?.defenderPlayerId &&
            !playerBusy
        );

        return {
            ownerZoneId,
            ownerName: ownerCountry?.displayName ||
                ownerTeam?.nationName ||
                ownerZoneId,
            ownerIsNeutral: Boolean(ownerTeam?.isNeutral),
            hasPlayerTeam: Boolean(playerTeam),
            isOwn,
            isFrontier,
            underAttack,
            playerBusy,
            canAttack,
            canDefend
        };
    }



    function applyCampaignPresentation() {
        if (!mapData) return;

        const polygons = Array.from(
            document.querySelectorAll('#g7ProvinceLayer .g7-province')
        );

        const actionLayer = get('g7CampaignActionLayer');

        if (actionLayer) {
            actionLayer.replaceChildren();
        }

        for (const province of mapData.provinces) {
            const polygon = polygons.find(
                node => node.dataset.provinceId === province.id
            );

            if (!polygon) continue;

            const currentProvince = campaignState?.provinces?.find(
                item => item.id === province.id
            );

            const ownerZoneId =
                currentProvince?.ownerCountryId || province.zoneId;

            const displayZone = zoneFor({
                ...province,
                zoneId: ownerZoneId
            });

            const selection = getCampaignProvinceSelection(province);

            polygon.setAttribute('fill', displayZone.color);
            polygon.dataset.ownerZoneId = ownerZoneId;

            // Rayado de territorio neutral (mapas con style.neutralHatch).
            const hatch = hatchById.get(province.id);
            if (hatch) {
                hatch.setAttribute(
                    'display',
                    countryById(ownerZoneId)?.type === 'neutral' ? 'inline' : 'none'
                );
            }

            const ownerTeam = campaignState?.teams?.find(team => team.zoneId === ownerZoneId);
            const inWar = ['ACTIVE', 'FINISHED'].includes(campaignState?.phase);

            polygon.classList.toggle(
                'g7-campaign-neutral',
                Boolean(inWar && ownerTeam?.isNeutral)
            );

            polygon.classList.toggle(
                'g7-campaign-enemy',
                Boolean(inWar && selection?.hasPlayerTeam && !selection.isOwn && !ownerTeam?.isNeutral)
            );

            polygon.classList.toggle(
                'g7-campaign-frontier',
                Boolean(inWar && selection?.isFrontier && !selection.canAttack)
            );

            polygon.classList.toggle(
                'g7-campaign-own-under-attack',
                Boolean(selection?.isOwn && selection.underAttack)
            );

            const previousOwner = previousOwnerByProvince.get(province.id);
            previousOwnerByProvince.set(province.id, ownerZoneId);

            if (inWar && previousOwner && previousOwner !== ownerZoneId) {
                polygon.classList.remove('g7-campaign-owner-changed');
                // Reinicia la animación si vuelve a cambiar enseguida.
                void polygon.getBBox?.();
                polygon.classList.add('g7-campaign-owner-changed');
                setTimeout(
                    () => polygon.classList.remove('g7-campaign-owner-changed'),
                    OWNER_CHANGE_HIGHLIGHT_MS
                );
            }

            polygon.classList.toggle(
                'g7-campaign-owned',
                Boolean(selection?.isOwn)
            );

            polygon.classList.toggle(
                'g7-campaign-attackable',
                Boolean(selection?.canAttack)
            );

            polygon.classList.toggle(
                'g7-campaign-defendable',
                Boolean(selection?.canDefend)
            );

            polygon.classList.toggle(
                'g7-campaign-under-attack',
                Boolean(selection?.underAttack)
            );

            polygon.setAttribute(
                'aria-label',
                province.name +
                (province.capital ? ', capital' : '') +
                ', control actual: ' +
                displayZone.displayName +
                (selection?.canAttack ? ', ataque disponible' : '') +
                (selection?.canDefend ? ', defensa disponible' : '')
            );

            if (
                !actionLayer ||
                (!selection?.canAttack && !selection?.canDefend)
            ) {
                continue;
            }

            const point = province.labelPoint || province.centroid;

            if (!point) continue;

            const attack = Boolean(selection.canAttack);

            const marker = createSvgElement('g', {
                class: 'g7-campaign-action-marker ' +
                    (attack
                        ? 'g7-campaign-action-marker-attack'
                        : 'g7-campaign-action-marker-defense'),
                role: 'button',
                tabindex: '0',
                'aria-label': attack
                    ? `Iniciar ataque contra ${province.name}`
                    : `Asumir la defensa de ${province.name}`
            });

            const x = point[0] * MAP_WIDTH;
            const y = point[1] * MAP_HEIGHT + 22;

            marker.appendChild(createSvgElement('circle', {
                cx: x,
                cy: y,
                r: 31,
                class: 'g7-campaign-action-marker-disc'
            }));

            const symbol = createSvgElement('text', {
                x,
                y: y + 12,
                class: 'g7-campaign-action-marker-symbol',
                'text-anchor': 'middle'
            });

            symbol.textContent = attack ? '\u2694' : '\u{1F6E1}';
            marker.appendChild(symbol);

            const activate = event => {
                event.preventDefault();
                event.stopPropagation();

                selectProvince(province.id);

                if (campaignSelectionHandler) {
                    campaignSelectionHandler({
                        ...getCampaignProvinceSelection(province),
                        provinceId: province.id,
                        activateAction: true,
                        actionType: attack ? 'attack' : 'defend'
                    });
                }
            };

            marker.addEventListener('click', activate);

            marker.addEventListener('keydown', event => {
                if (event.key === 'Enter' || event.key === ' ') {
                    activate(event);
                }
            });

            actionLayer.appendChild(marker);
        }
    }


    function setCampaignState(next, battles, onProvinceSelected, refreshSelection = true) {
        // La sala usa otro mapa: se carga y después se aplica el estado.
        const nextMapId = next && typeof next.mapId === 'string' ? next.mapId : null;

        if (nextMapId && nextMapId !== currentMapId) {
            pendingCampaignArgs = [next, battles, onProvinceSelected, refreshSelection];

            activateMap(nextMapId)
                .then(applied => {
                    if (!applied || !pendingCampaignArgs) return;
                    const args = pendingCampaignArgs;
                    pendingCampaignArgs = null;
                    if (args[0]?.mapId === currentMapId) setCampaignState(...args);
                })
                .catch(error => {
                    console.error('[Guerra 7] No se pudo cargar el mapa de la sala:', error);
                });
            return;
        }

        pendingCampaignArgs = null;
        campaignState = next && typeof next === 'object' ? next : null;
        campaignBattles = Array.isArray(battles) ? battles : [];

        // Nueva sala o revancha: no hay cambios que destacar.
        const roomId = campaignState?.roomId || null;
        if (roomId !== observedCampaignRoomId || !['ACTIVE', 'FINISHED'].includes(campaignState?.phase)) {
            previousOwnerByProvince = new Map();
            observedCampaignRoomId = roomId;
        }

        campaignSelectionHandler =
            typeof onProvinceSelected === 'function'
                ? onProvinceSelected
                : null;

        applyCampaignPresentation();

        if (refreshSelection && selectedProvinceId) {
            selectProvince(selectedProvinceId);
        }
    }

    function clearCampaignState() {
        setCampaignState(null, [], null);
    }

    function createSvgElement(tag, attributes = {}) {
        const node = document.createElementNS(SVG_NS, tag);
        Object.entries(attributes).forEach(([key, value]) => node.setAttribute(key, value));
        return node;
    }

    function renderMap() {
        const provinceLayer = get('g7ProvinceLayer');
        const labelLayer = get('g7LabelLayer');
        const capitalLayer = get('g7CapitalLayer');

        if (!provinceLayer || !labelLayer || !capitalLayer) {
            throw new Error('No se han encontrado las capas SVG del mapa.');
        }

        provinceLayer.replaceChildren();
        labelLayer.replaceChildren();
        capitalLayer.replaceChildren();

        const hatchLayer = get('g7NeutralHatchLayer');
        hatchLayer?.replaceChildren();
        hatchById.clear();
        const useHatch = Boolean(mapData.style?.neutralHatch && hatchLayer);

        for (const province of mapData.provinces) {
            const zone = zoneFor(province);
            const points = province.polygon
                .map(point => `${(point[0] * MAP_WIDTH).toFixed(2)},${(point[1] * MAP_HEIGHT).toFixed(2)}`)
                .join(' ');

            const polygon = createSvgElement('polygon', {
                points,
                fill: zone.color,
                class: 'g7-province',
                tabindex: '0',
                role: 'button',
                'aria-label': `${province.name}${province.capital ? ', capital' : ''}`,
                'data-province-id': province.id,
                'data-zone-id': province.zoneId
            });

            polygon.addEventListener('click', event => {
                if (Date.now() < suppressMapClickUntil) {
                    event.preventDefault();
                    event.stopPropagation();
                    return;
                }
                selectProvince(province.id);

                // En una sala, en el móvil la ficha va debajo del mapa: se
                // desplaza lo justo para que se vea.
                const roomInfo = document.getElementById('g7CampaignTerritoryInfo');
                if (roomInfo && window.innerWidth < 900) {
                    roomInfo.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                }
            });
            polygon.addEventListener('keydown', event => {
                if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    selectProvince(province.id);
                }
            });

            provinceLayer.appendChild(polygon);

            if (useHatch) {
                const hatch = createSvgElement('polygon', {
                    points,
                    class: 'g7-neutral-hatch',
                    fill: 'url(#g7NeutralHatch)',
                    display: province.neutral ? 'inline' : 'none',
                    'data-province-id': province.id
                });
                hatchLayer.appendChild(hatch);
                hatchById.set(province.id, hatch);
            }

            const labelPoint = province.labelPoint || province.centroid;
            if (labelPoint) {
                const label = createSvgElement('text', {
                    x: labelPoint[0] * MAP_WIDTH,
                    y: labelPoint[1] * MAP_HEIGHT,
                    class: 'g7-map-label'
                });
                label.textContent = province.name;
                labelLayer.appendChild(label);
            }

            if (province.capital) {
                const point = province.labelPoint || province.centroid;
                if (point) {
                    const x = point[0] * MAP_WIDTH;
                    const y = point[1] * MAP_HEIGHT - 24;
                    const group = createSvgElement('g', { class: 'g7-capital-marker' });
                    group.appendChild(createSvgElement('circle', {
                        cx: x, cy: y, r: 17, class: 'g7-capital-disc'
                    }));

                    const symbol = createSvgElement('text', {
                        x, y, class: 'g7-capital-symbol'
                    });
                    symbol.textContent = '♜';
                    group.appendChild(symbol);
                    capitalLayer.appendChild(group);
                }
            }
        }

        applyCampaignPresentation();

        get('g7ProvinceCount').textContent = mapData.provinces.length;
        get('g7CountryCount').textContent = new Set(mapData.provinces.map(p => p.zoneId)).size;
        get('g7CapitalCount').textContent = mapData.provinces.filter(p => p.capital).length;

        const topology = mapData.topology?.status || 'NO DEFINIDA';
        const connections = mapData.topology?.connectionCount;
        const topologyStatus = get('g7TopologyStatus');

        if (topologyStatus) {
            topologyStatus.textContent =
                `Topología: ${topology}.` +
                (Number.isFinite(connections) ? ` Se han definido ${connections} conexiones entre provincias.` : '') +
                ' Las relaciones territoriales siguen siendo preliminares.';
        }

        applyViewBox();
        renderCountryList();
    }

    function renderEmptyInfo(message = 'Selecciona una provincia') {
        get('g7ProvinceInfo').innerHTML = `
            <div class="g7-empty-state">
                <div class="g7-empty-icon">⌖</div>
                <strong>${escapeHtml(message)}</strong>
                <p>Haz clic sobre cualquier territorio del mapa para consultar su información.</p>
            </div>
        `;
    }

    function selectProvince(id) {
        const province = provinceById(id);
        if (!province) return;

        selectedProvinceId = id;
        selectedZoneId = province.zoneId;

        document.querySelectorAll('#g7ProvinceLayer .g7-province').forEach(polygon => {
            polygon.classList.toggle(
                'g7-country-highlight',
                polygon.dataset.zoneId === province.zoneId && polygon.dataset.provinceId !== id
            );
            polygon.classList.toggle('g7-selected', polygon.dataset.provinceId === id);
            polygon.setAttribute(
                'aria-pressed',
                polygon.dataset.provinceId === id ? 'true' : 'false'
            );
        });

        const campaignSelection = getCampaignProvinceSelection(province);
        const zone = zoneFor({
            ...province,
            zoneId: campaignSelection?.ownerZoneId || province.zoneId
        });

        const neighbors = (province.neighbors || [])
            .map(provinceById)
            .filter(Boolean);

        const capital = province.capital ? 'Capital del país' : 'Provincia';

        // País al que pertenece ahora la provincia (en campaña, su dueño actual).
        const ownerZoneId = campaignSelection?.ownerZoneId || province.zoneId;
        const country = countryById(ownerZoneId) || countryById(province.zoneId);
        const countryCapital = country ? provinceById(country.capitalProvinceId) : null;
        const ownedCount = Array.isArray(campaignState?.provinces)
            ? campaignState.provinces.filter(item => item.ownerCountryId === ownerZoneId).length
            : country?.provinceCount;
        const countryName = country?.displayName || campaignSelection?.ownerName || zone.name;
        const countryType = (country ? country.type === 'neutral' : province.neutral)
            ? 'País neutral'
            : 'País jugable';

        get('g7ProvinceInfo').innerHTML = `
            <span class="g7-section-kicker">PROVINCIA</span>
            <h3 class="g7-province-title">${escapeHtml(province.name)}</h3>
            <div class="g7-province-tags">
                <span class="g7-tag">${escapeHtml(capital)}</span>
            </div>
            <section class="g7-province-country">
                <span class="g7-section-kicker">PAÍS</span>
                <div class="g7-country-line">
                    <i class="g7-country-swatch" style="background:${escapeHtml(zone.color)}"></i>
                    <strong>${escapeHtml(country?.emblem || '')} ${escapeHtml(countryName)}</strong>
                </div>
                <div class="g7-province-tags">
                    <span class="g7-tag">${escapeHtml(countryType)}</span>
                    ${Number.isFinite(ownedCount) ? `<span class="g7-tag">${ownedCount} provincias</span>` : ''}
                    ${countryCapital ? `<span class="g7-tag">Capital: ${escapeHtml(countryCapital.name)}</span>` : ''}
                </div>
                ${country?.motto ? `<p class="g7-province-country-motto">«${escapeHtml(country.motto)}»</p>` : ''}
            </section>
            <div class="g7-neighbor-heading">PROVINCIAS CONECTADAS (${neighbors.length})</div>
            <div class="g7-neighbor-list">
                ${
                    neighbors.length
                        ? neighbors.map(neighbor => `
                            <button type="button" data-g7-neighbor="${escapeHtml(neighbor.id)}">
                                ${escapeHtml(neighbor.name)}
                            </button>
                        `).join('')
                        : '<span class="g7-no-neighbors">Sin conexiones registradas</span>'
                }
            </div>
        `;

        get('g7ProvinceInfo').querySelectorAll('[data-g7-neighbor]').forEach(button => {
            button.addEventListener('click', () => {
                const target = provinceById(button.dataset.g7Neighbor);
                if (!target) return;
                selectProvince(target.id);
                focusProvince(target);
            });
        });

        renderCountryList();

        if (campaignSelectionHandler) {
            campaignSelectionHandler({
                ...getCampaignProvinceSelection(province),
                provinceId: province.id
            });
        }
    }

    function selectCountry(zoneId) {
        const country = countryById(zoneId);
        if (!country) return;

        const provinces = country.provinceIds
            .map(provinceById)
            .filter(Boolean);

        if (!provinces.length) return;

        selectedZoneId = zoneId;
        selectedProvinceId = null;

        const zone = zoneFor(provinces[0]);
        const capital = provinceById(country.capitalProvinceId);

        const controlStatus = {
            unassigned: 'Pendiente de asignación a un jugador',
            neutral: 'Territorio neutral',
            assigned: country.control?.playerName
                ? 'Controlado por ' + country.control.playerName
                : 'Jugador asignado'
        }[country.control?.status] || 'Estado político pendiente';

        const campaignStatus = country.initialConditions?.status === 'pending_design'
            ? 'Condiciones iniciales pendientes de diseño'
            : 'Condiciones iniciales configuradas';

        document.querySelectorAll('#g7ProvinceLayer .g7-province').forEach(polygon => {
            const belongs = polygon.dataset.zoneId === zoneId;
            polygon.classList.toggle('g7-country-highlight', belongs);
            polygon.classList.remove('g7-selected');
            polygon.setAttribute('aria-pressed', 'false');
        });

        const connectedCountries = (country.diplomacy?.connectedCountryIds || [])
            .map(countryById)
            .filter(Boolean);

        get('g7ProvinceInfo').innerHTML = `
            <h3 class="g7-province-title">${escapeHtml(country.emblem || "")} ${escapeHtml(country.displayName)}</h3>

            <div class="g7-province-tags">
                <span class="g7-tag">${country.type === 'neutral' ? 'País neutral' : 'País jugable'}</span>
                <span class="g7-tag">${country.provinceCount} provincias</span>
            </div>

            <div class="g7-country-line">
                <i class="g7-country-swatch" style="background:${escapeHtml(zone.color)}"></i>
                <span>Capital: ${capital ? escapeHtml(capital.name) : 'Sin capital registrada'}</span>
            </div>

            <section class="g7-country-lore">
                <div class="g7-lore-heading">CRÓNICA DE LA NACIÓN</div>
                <p>${escapeHtml(country.chronicle || 'Crónica pendiente.')}</p>

                <div class="g7-country-motto">
                    <span>DIVISA NACIONAL</span>
                    <strong>«${escapeHtml(country.motto || 'Sin divisa')}»</strong>
                </div>

                <div class="g7-lore-heading">POSICIÓN ESTRATÉGICA</div>
                <p>${escapeHtml(country.strategicProfile || 'Descripción pendiente.')}</p>

                <div class="g7-country-demonym">
                    Gentilicio: ${escapeHtml(country.demonym || 'Pendiente')}
                </div>
            </section>

            <div class="g7-country-line">
                <span>${escapeHtml(controlStatus)}</span>
            </div>

            <div class="g7-country-line">
                <span>${escapeHtml(campaignStatus)}</span>
            </div>

            <div class="g7-neighbor-heading">PROVINCIAS DEL PAÍS</div>
            <div class="g7-country-province-list">
                ${provinces.map(province => `
                    <button
                        type="button"
                        class="g7-country-province-button"
                        data-g7-country-province="${escapeHtml(province.id)}"
                    >
                        <span>${escapeHtml(province.name)}</span>
                        <small>${province.capital ? '♜ CAPITAL' : 'PROVINCIA'}</small>
                    </button>
                `).join('')}
            </div>

            <div class="g7-neighbor-heading" style="margin-top:14px">
                CONEXIONES CON OTROS PAÍSES
            </div>
            <div class="g7-neighbor-list">
                ${
                    connectedCountries.length
                        ? connectedCountries.map(connected => `
                            <button
                                type="button"
                                data-g7-related-country="${escapeHtml(connected.id)}"
                            >
                                ${escapeHtml(connected.displayName)}
                            </button>
                        `).join('')
                        : '<span class="g7-no-neighbors">Sin conexiones registradas</span>'
                }
            </div>
        `;

        get('g7ProvinceInfo').querySelectorAll('[data-g7-country-province]').forEach(button => {
            button.addEventListener('click', () => {
                const province = provinceById(button.dataset.g7CountryProvince);
                if (!province) return;
                selectProvince(province.id);
                focusProvince(province);
            });
        });

        get('g7ProvinceInfo').querySelectorAll('[data-g7-related-country]').forEach(button => {
            button.addEventListener('click', () => {
                selectCountry(button.dataset.g7RelatedCountry);
            });
        });

        // Encuadrar todas las provincias del país.
        const points = provinces.flatMap(province => province.polygon || []);

        if (points.length) {
            const xs = points.map(point => point[0] * MAP_WIDTH);
            const ys = points.map(point => point[1] * MAP_HEIGHT);

            const minX = Math.min(...xs);
            const maxX = Math.max(...xs);
            const minY = Math.min(...ys);
            const maxY = Math.max(...ys);

            const desiredWidth = Math.max(
                260,
                (maxX - minX) * 1.25,
                (maxY - minY) * 1.25 * MAP_WIDTH / MAP_HEIGHT
            );

            currentView = {
                x: (minX + maxX) / 2 - desiredWidth / 2,
                y: (minY + maxY) / 2 - desiredWidth * MAP_HEIGHT / MAP_WIDTH / 2,
                width: desiredWidth,
                height: desiredWidth * MAP_HEIGHT / MAP_WIDTH
            };

            clampView();
            applyViewBox();
        }

        renderCountryList();
    }

    function focusProvince(province) {
        const point = province.labelPoint || province.centroid;
        if (!point) return;

        const width = Math.min(currentView.width, MAP_WIDTH * .55);
        const height = width * MAP_HEIGHT / MAP_WIDTH;
        const x = point[0] * MAP_WIDTH;
        const y = point[1] * MAP_HEIGHT;

        currentView = {
            x: x - width / 2,
            y: y - height / 2,
            width,
            height
        };

        clampView();
        applyViewBox();
    }

    function installMapControls() {
        if (listenersInstalled) return;

        const svg = get('g7MapSvg');
        if (!svg) return;

        listenersInstalled = true;

        // Evita seleccionar una provincia al terminar un arrastre.
        svg.addEventListener('click', event => {
            if (Date.now() < suppressMapClickUntil) {
                event.preventDefault();
                event.stopImmediatePropagation();
            }
        }, true);

        svg.addEventListener('wheel', event => {
            event.preventDefault();
            zoomAt(event.deltaY < 0 ? .85 : 1.18, event.clientX, event.clientY);
        }, { passive: false });

        // Arrastre con un dedo (o ratón) y pellizco con dos para el zoom. La
        // captura del puntero solo se toma al empezar a arrastrar, para que
        // un toque normal llegue a la provincia y muestre su información.
        const pointers = new Map();
        let pinch = null;

        const startPinch = () => {
            const [a, b] = [...pointers.values()];
            pinch = {
                distance: Math.hypot(a.x - b.x, a.y - b.y) || 1,
                mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
                view: { ...currentView }
            };
            panStart = null;
            svg.classList.add('g7-panning');
            for (const id of pointers.keys()) {
                try { svg.setPointerCapture(id); } catch (_) {}
            }
        };

        svg.addEventListener('pointerdown', event => {
            if (event.pointerType === 'mouse' && event.button !== 0) return;

            pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

            if (pointers.size === 2) {
                startPinch();
                return;
            }

            if (pointers.size === 1) {
                panStart = {
                    x: event.clientX,
                    y: event.clientY,
                    moved: false,
                    pointerId: event.pointerId,
                    view: { ...currentView }
                };
            }
        });

        svg.addEventListener('pointermove', event => {
            if (!pointers.has(event.pointerId)) return;
            pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

            const rect = svg.getBoundingClientRect();
            if (!rect.width || !rect.height) return;

            if (pinch && pointers.size >= 2) {
                const [a, b] = [...pointers.values()];
                const distance = Math.hypot(a.x - b.x, a.y - b.y) || 1;
                const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };

                // El punto del mapa que estaba bajo los dedos sigue bajo ellos.
                const width = Math.max(260, Math.min(MAP_WIDTH, pinch.view.width * pinch.distance / distance));
                const height = width * MAP_HEIGHT / MAP_WIDTH;
                const anchorX = pinch.view.x + pinch.view.width * (pinch.mid.x - rect.left) / rect.width;
                const anchorY = pinch.view.y + pinch.view.height * (pinch.mid.y - rect.top) / rect.height;

                currentView = {
                    x: anchorX - width * (mid.x - rect.left) / rect.width,
                    y: anchorY - height * (mid.y - rect.top) / rect.height,
                    width,
                    height
                };

                clampView();
                applyViewBox();
                return;
            }

            if (!panStart || panStart.pointerId !== event.pointerId) return;

            const screenDx = event.clientX - panStart.x;
            const screenDy = event.clientY - panStart.y;

            if (!panStart.moved && Math.hypot(screenDx, screenDy) > 5) {
                panStart.moved = true;
                svg.classList.add('g7-panning');
                try { svg.setPointerCapture(event.pointerId); } catch (_) {}
            }

            if (!panStart.moved) return;

            const dx = screenDx * panStart.view.width / rect.width;
            const dy = screenDy * panStart.view.height / rect.height;

            currentView = {
                ...panStart.view,
                x: panStart.view.x - dx,
                y: panStart.view.y - dy
            };

            clampView();
            applyViewBox();
        });

        const endPointer = event => {
            if (!pointers.has(event.pointerId)) return;
            pointers.delete(event.pointerId);

            if (pinch) {
                // Tras un pellizco no se selecciona nada al levantar los dedos.
                suppressMapClickUntil = Date.now() + 400;
                if (pointers.size < 2) pinch = null;

                if (pointers.size === 1) {
                    const [[pointerId, point]] = [...pointers.entries()];
                    panStart = { x: point.x, y: point.y, moved: true, pointerId, view: { ...currentView } };
                    return;
                }
            }

            if (pointers.size === 0) {
                if (panStart?.moved) {
                    suppressMapClickUntil = Date.now() + 350;
                }
                panStart = null;
                svg.classList.remove('g7-panning');
            }
        };

        svg.addEventListener('pointerup', endPointer);
        svg.addEventListener('pointercancel', endPointer);
        svg.addEventListener('lostpointercapture', endPointer);
    }

    async function fetchJson(url, label) {
        const response = await fetch(url, { headers: { Accept: 'application/json' } });
        if (!response.ok) {
            throw new Error(`Error cargando ${label}: HTTP ${response.status}`);
        }
        return response.json();
    }

    // Mapa volcánico: rutas y comprobaciones de siempre.
    async function fetchVolcanicBundle() {
        const [payload, politicalPayload, scenarioPayload] = await Promise.all([
            fetchJson('/api/maps/volcanic', 'geometría'),
            fetchJson('/api/guerra7/world', 'modelo político'),
            fetchJson('/api/guerra7/scenario', 'escenario')
        ]);

        if (!Array.isArray(payload.provinces) || payload.provinces.length !== 16) {
            throw new Error('El mapa no contiene las 16 provincias esperadas.');
        }

        if (
            politicalPayload.mapId !== 'volcanic' ||
            !Array.isArray(politicalPayload.countries) ||
            politicalPayload.countries.length !== 6
        ) {
            throw new Error('El modelo político no contiene los seis países esperados.');
        }

        if (
            scenarioPayload.mapId !== 'volcanic' ||
            scenarioPayload.scenarioId !== 'eldoria-origin' ||
            scenarioPayload.enabled !== false ||
            scenarioPayload.campaignStarted !== false ||
            !Array.isArray(scenarioPayload.provinceStates) ||
            scenarioPayload.provinceStates.length !== 16
        ) {
            throw new Error('El escenario inicial no es válido o está activado inesperadamente.');
        }

        checkBundleCoherence(payload, politicalPayload, scenarioPayload);

        return { mapData: payload, worldData: politicalPayload, scenarioData: scenarioPayload };
    }

    // Otros mapas registrados en el servidor (/api/guerra7/maps/:id/...).
    async function fetchRegisteredBundle(mapId) {
        if (!/^[a-z0-9_-]+$/.test(mapId)) throw new Error('Mapa no válido.');

        const base = `/api/guerra7/maps/${mapId}`;
        const [payload, politicalPayload, scenarioPayload] = await Promise.all([
            fetchJson(`${base}/geometry`, 'geometría'),
            fetchJson(`${base}/world`, 'modelo político'),
            fetchJson(`${base}/scenario`, 'escenario')
        ]);

        if (
            payload.mapId !== mapId ||
            politicalPayload.mapId !== mapId ||
            scenarioPayload.mapId !== mapId ||
            !Array.isArray(payload.provinces) ||
            payload.provinces.length !== payload.provinceCount ||
            payload.provinces.length !== scenarioPayload.metadata?.provinceCount ||
            !Array.isArray(politicalPayload.countries) ||
            politicalPayload.countries.length !== scenarioPayload.metadata?.countryCount ||
            !Array.isArray(scenarioPayload.provinceStates) ||
            scenarioPayload.provinceStates.length !== payload.provinces.length
        ) {
            throw new Error('Los datos del mapa no son coherentes.');
        }

        checkBundleCoherence(payload, politicalPayload, scenarioPayload);

        return { mapData: payload, worldData: politicalPayload, scenarioData: scenarioPayload };
    }

    function checkBundleCoherence(payload, politicalPayload, scenarioPayload) {
        const provinceIds = new Set(payload.provinces.map(province => province.id));
        const scenarioProvinces = new Map(
            scenarioPayload.provinceStates.map(province => [province.provinceId, province])
        );

        if (scenarioProvinces.size !== payload.provinces.length) {
            throw new Error('Hay identificadores duplicados en el escenario.');
        }

        for (const province of payload.provinces) {
            const state = scenarioProvinces.get(province.id);

            if (
                !state ||
                state.homeCountryId !== province.zoneId ||
                state.initialControllerCountryId !== province.zoneId
            ) {
                throw new Error(`Situación inicial incoherente en ${province.name}.`);
            }
        }

        for (const country of politicalPayload.countries) {
            if (!country.provinceIds.every(id => provinceIds.has(id))) {
                throw new Error(`Hay referencias a provincias inexistentes en ${country.id}.`);
            }

            if (!provinceIds.has(country.capitalProvinceId)) {
                throw new Error(`La capital de ${country.id} no existe en el mapa.`);
            }
        }
    }

    function fetchMapBundle(mapId) {
        if (!mapBundles.has(mapId)) {
            const promise = (mapId === DEFAULT_MAP_ID
                ? fetchVolcanicBundle()
                : fetchRegisteredBundle(mapId)
            ).catch(error => {
                mapBundles.delete(mapId);
                throw error;
            });

            mapBundles.set(mapId, promise);
        }

        return mapBundles.get(mapId);
    }

    // Ajusta el SVG (tamaño, fondo, capa superior, rótulo) al mapa activo.
    function applyMapPresentation() {
        const image = mapData.image || {};
        MAP_WIDTH = Number(image.width) > 0 ? Number(image.width) : 1086;
        MAP_HEIGHT = Number(image.height) > 0 ? Number(image.height) : 1449;
        currentView = { x: 0, y: 0, width: MAP_WIDTH, height: MAP_HEIGHT };

        const svg = get('g7MapSvg');
        if (svg) {
            svg.setAttribute('aria-label', `Mapa interactivo con ${mapData.provinces.length} provincias`);
            svg.dataset.mapId = currentMapId;
            svg.classList.toggle('g7-map-theme-crater', mapData.style?.theme === 'crater');
        }

        const viewport = get('g7MapViewport');
        if (viewport?.style) {
            viewport.style.aspectRatio = `${MAP_WIDTH} / ${MAP_HEIGHT}`;
        }

        const backdrop = get('g7MapImage');
        if (backdrop) {
            backdrop.setAttribute('href', `/img/games/${image.file || 'volcanicMap.png'}`);
            backdrop.setAttribute('width', MAP_WIDTH);
            backdrop.setAttribute('height', MAP_HEIGHT);
        }

        const overlay = get('g7MapOverlay');
        if (overlay) {
            if (mapData.overlay?.file) {
                overlay.setAttribute('href', `/img/games/${mapData.overlay.file}`);
                overlay.setAttribute('width', MAP_WIDTH);
                overlay.setAttribute('height', MAP_HEIGHT);
                overlay.setAttribute('display', 'inline');
            } else {
                overlay.setAttribute('display', 'none');
            }
        }

        const ribbon = get('g7MapRibbon');
        if (ribbon) ribbon.textContent = mapData.style?.ribbon || DEFAULT_RIBBON;
    }

    // Activa un mapa. Devuelve false si mientras cargaba se pidió otro.
    async function activateMap(mapId) {
        requestedMapId = mapId;
        const bundle = await fetchMapBundle(mapId);

        if (requestedMapId !== mapId) return false;
        if (currentMapId === mapId && mapData) return true;

        currentMapId = mapId;
        mapData = bundle.mapData;
        worldData = bundle.worldData;
        scenarioData = bundle.scenarioData;
        selectedProvinceId = null;
        selectedZoneId = null;
        previousOwnerByProvince = new Map();

        applyMapPresentation();
        renderMap();

        const scenarioStatus = get('g7ScenarioStatus');
        if (scenarioStatus) {
            scenarioStatus.textContent =
                `Escenario en preparación: ${scenarioData.metadata.countryCount} naciones, ` +
                `${scenarioData.metadata.provinceCount} provincias y ` +
                `${scenarioData.metadata.countryConnectionCount} conexiones. ` +
                'No hay jugadores asignados ni campaña activa.';
        }

        installMapControls();
        renderEmptyInfo();
        return true;
    }

    async function init() {
        if (mapData && worldData && scenarioData) return;

        renderEmptyInfo('Cargando cartografía…');

        try {
            await activateMap(requestedMapId || DEFAULT_MAP_ID);
        } catch (error) {
            console.error('[Guerra 7] No se pudo cargar el mundo:', error);
            renderEmptyInfo('No se pudo cargar el mundo');
            get('g7ProvinceInfo').insertAdjacentHTML(
                'beforeend',
                `<p class="g7-no-neighbors">${escapeHtml(error.message)}</p>`
            );
        }
    }

    function getActiveMapId() {
        return currentMapId;
    }

    function open() {
        if (typeof app !== 'undefined' && typeof app.showScreen === 'function') {
            app.showScreen('guerra7Screen');
        }

        init();

        if (window.guerra7Combat?.openMap) {
            window.guerra7Combat.openMap().catch(error => {
                console.error('[Guerra 7] Error al actualizar el modo del mapa:', error);
            });
        }
    }

    window.guerra7 = {
        open,
        init,
        selectProvince,
        setZoom,
        resetView,
        setCampaignState,
        clearCampaignState,
        activateMap,
        getActiveMapId
    };
})();
