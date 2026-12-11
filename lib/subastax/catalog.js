'use strict';

// SUBASTAX · catálogo de temáticas.
//
// Cada temática es un mazo independiente. Una carta es
//   { id, name, categoryId, text?, icon }
// El id es estable ("<temática>:<slug>") para poder ampliar los mazos sin
// romper partidas ni tests. Las ilustraciones son emojis (recursos locales
// del sistema: sin imágenes externas que puedan desaparecer o tardar).
//
// LIBRE no tiene mazo: el anfitrión escribe la lista de artículos (ver
// rules.js, buildFreeDeck).

function slug(value) {
    return String(value)
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
}

// [nombre, icono, texto breve opcional]
const RAW = {
    mus: {
        label: 'Manos de mus',
        icon: '🃏',
        color: '#2f7d4f',
        items: [
            ['La Real', '👑', '31 con tres sietes y una figura'],
            ['Treinta y una', '🃏', 'El mejor juego'],
            ['Treinta y dos', '🃏'],
            ['Treinta y tres', '🃏'],
            ['Treinta y cuatro', '🃏'],
            ['Treinta y cinco', '🃏'],
            ['Treinta y seis', '🃏'],
            ['Treinta y siete', '🃏'],
            ['Cuarenta', '🃏', 'El juego más bajo'],
            ['Treinta al punto', '🎯', 'El mejor punto'],
            ['Duples de reyes', '🤴', 'Cuatro reyes'],
            ['Duples reyes y ases', '♠️', 'Dos reyes y dos ases'],
            ['Duples de caballos', '🐴', 'Cuatro caballos'],
            ['Duples de sotas', '🧑', 'Dos parejas de sotas'],
            ['Duples de ases', '🅰️', 'Cuatro ases'],
            ['Medias de reyes', '🤴', 'Tres reyes'],
            ['Medias de caballos', '🐴', 'Tres caballos'],
            ['Medias de sotas', '🧑', 'Tres sotas'],
            ['Medias de ases', '🅰️', 'Tres ases'],
            ['Pares de reyes', '🤴', 'Una pareja de reyes'],
            ['Pares de sietes', '7️⃣', 'Una pareja de sietes'],
            ['Pares de ases', '🅰️', 'Una pareja de ases'],
            ['Treinta y una con medias', '🃏', 'Tres reyes y un as'],
            ['Grande de cuatro reyes', '⬆️', 'La grande imbatible'],
            ['Chica de cuatro ases', '⬇️', 'La chica imbatible']
        ]
    },
    goles: {
        label: 'Tipos de gol',
        icon: '⚽',
        color: '#2e8b57',
        items: [
            ['Chilena', '🤸'], ['Vaselina', '🌙'], ['Volea', '💥'], ['Media volea', '💫'],
            ['Cabezazo', '🙆'], ['Falta directa', '🎯'], ['Penalti', '⚪'], ['Panenka', '🪶', 'Penalti picado'],
            ['Gol olímpico', '🚩', 'Directo de córner'], ['De tacón', '👠'], ['Contraataque', '⚡'],
            ['Rabona', '🦵'], ['Palomita', '🕊️', 'Cabezazo en plancha'], ['Desde medio campo', '📏'],
            ['Tiro lejano', '🚀'], ['Autogol', '🙈'], ['Gol de rebote', '🔁'], ['Pase de la muerte', '➡️'],
            ['Jugada individual', '🏃', 'Regateando a medio equipo'], ['Gol en el último minuto', '⏱️'],
            ['Gol de oro', '🥇'], ['Tijera', '✂️'], ['Gol de espuela', '🐓'], ['Tiki-taka', '🔄', 'Tras veinte pases']
        ]
    },
    coches: {
        label: 'Coches',
        icon: '🚗',
        color: '#b23a3a',
        items: [
            ['Seat 600', '🚗', 'El clásico español'], ['Ferrari F40', '🏎️'], ['Volkswagen Escarabajo', '🐞'],
            ['Mini Cooper', '🚙'], ['Tesla Model 3', '🔋'], ['Ford Mustang', '🐎'], ['Lamborghini Countach', '🏎️'],
            ['Citroën 2CV', '🚘'], ['Land Rover Defender', '🚙'], ['Toyota Corolla', '🚗'],
            ['Porsche 911', '🏁'], ['Seat Ibiza', '🚗'], ['Renault 5', '🚘'], ['Fiat 500', '🍕'],
            ['Jeep Wrangler', '⛰️'], ['Mercedes Clase G', '🛡️'], ['Bugatti Veyron', '💨'],
            ['DeLorean DMC-12', '⏳'], ['Volvo 240', '🧱'], ['Nissan GT-R', '🏎️'],
            ['Audi Quattro', '🏔️'], ['Furgoneta Volkswagen T1', '🚐'], ['Rolls-Royce Phantom', '🎩'],
            ['Peugeot 205', '🚗']
        ]
    },
    asignaturas: {
        label: 'Asignaturas',
        icon: '📚',
        color: '#3b5ba5',
        items: [
            ['Matemáticas', '➗'], ['Historia', '🏛️'], ['Biología', '🧬'], ['Física', '⚛️'], ['Química', '🧪'],
            ['Filosofía', '🤔'], ['Literatura', '📖'], ['Música', '🎼'], ['Tecnología', '🔧'], ['Geografía', '🗺️'],
            ['Educación física', '🏃'], ['Inglés', '🇬🇧'], ['Francés', '🇫🇷'], ['Latín', '🏺'], ['Griego', '🏺'],
            ['Dibujo técnico', '📐'], ['Plástica', '🎨'], ['Economía', '💶'], ['Informática', '💻'],
            ['Religión', '⛪'], ['Lengua castellana', '✍️'], ['Ciencias de la Tierra', '🌋'], ['Psicología', '🧠'],
            ['Estadística', '📊']
        ]
    },
    animales: {
        label: 'Animales',
        icon: '🐾',
        color: '#a0702a',
        items: [
            ['León', '🦁'], ['Elefante', '🐘'], ['Delfín', '🐬'], ['Águila', '🦅'], ['Pingüino', '🐧'],
            ['Jirafa', '🦒'], ['Pulpo', '🐙'], ['Tigre', '🐯'], ['Koala', '🐨'], ['Lobo', '🐺'],
            ['Caballo', '🐴'], ['Búho', '🦉'], ['Tortuga', '🐢'], ['Camaleón', '🦎'], ['Oso panda', '🐼'],
            ['Tiburón', '🦈'], ['Canguro', '🦘'], ['Flamenco', '🦩'], ['Perro', '🐶'], ['Gato', '🐱'],
            ['Cocodrilo', '🐊'], ['Zorro', '🦊'], ['Ballena', '🐋'], ['Mariposa', '🦋']
        ]
    },
    comidas: {
        label: 'Comidas',
        icon: '🍽️',
        color: '#c4552b',
        items: [
            ['Tortilla de patatas', '🥔'], ['Paella', '🥘'], ['Pizza', '🍕'], ['Sushi', '🍣'], ['Hamburguesa', '🍔'],
            ['Cocido madrileño', '🍲'], ['Lasaña', '🍝'], ['Tacos', '🌮'], ['Gazpacho', '🍅'], ['Croquetas', '🧆'],
            ['Pulpo a la gallega', '🐙'], ['Ramen', '🍜'], ['Fabada', '🫘'], ['Churros con chocolate', '🍫'],
            ['Jamón ibérico', '🍖'], ['Ensalada César', '🥗'], ['Huevos rotos', '🍳'], ['Kebab', '🥙'],
            ['Cachopo', '🥩'], ['Pimientos de Padrón', '🌶️'], ['Curry', '🍛'], ['Patatas bravas', '🍟'],
            ['Fondue de queso', '🧀'], ['Tarta de queso', '🍰']
        ]
    },
    bebidas: {
        label: 'Bebidas',
        icon: '🥤',
        color: '#2a8fa0',
        items: [
            ['Café con leche', '☕'], ['Té verde', '🍵'], ['Zumo de naranja', '🍊'], ['Horchata', '🥛'],
            ['Batido de fresa', '🍓'], ['Limonada', '🍋'], ['Agua con gas', '🫧'], ['Chocolate caliente', '🍫'],
            ['Refresco de cola', '🥤'], ['Kombucha', '🫙'], ['Leche fría', '🥛'], ['Granizado de limón', '🧊'],
            ['Agua de coco', '🥥'], ['Bubble tea', '🧋'], ['Mate', '🧉'], ['Smoothie verde', '🥬'],
            ['Tónica', '🫧'], ['Zumo de manzana', '🍏'], ['Cola cao', '🥄'], ['Bebida isotónica', '🏃'],
            ['Café helado', '🧊'], ['Infusión de manzanilla', '🌼'], ['Mosto', '🍇'], ['Agua del grifo', '🚰']
        ]
    },
    deportes: {
        label: 'Deportes',
        icon: '🏅',
        color: '#d1842a',
        items: [
            ['Fútbol', '⚽'], ['Baloncesto', '🏀'], ['Tenis', '🎾'], ['Pádel', '🏓'], ['Natación', '🏊'],
            ['Ciclismo', '🚴'], ['Atletismo', '🏃'], ['Balonmano', '🤾'], ['Voleibol', '🏐'], ['Rugby', '🏉'],
            ['Golf', '⛳'], ['Esquí', '⛷️'], ['Surf', '🏄'], ['Boxeo', '🥊'], ['Escalada', '🧗'],
            ['Ajedrez', '♟️'], ['Bádminton', '🏸'], ['Hockey sobre hielo', '🏒'], ['Remo', '🚣'],
            ['Judo', '🥋'], ['Gimnasia artística', '🤸'], ['Esgrima', '🤺'], ['Béisbol', '⚾'], ['Waterpolo', '🤽']
        ]
    },
    peliculas: {
        label: 'Películas',
        icon: '🎬',
        color: '#7a3fa0',
        items: [
            ['Titanic', '🚢'], ['El Padrino', '🌹'], ['Parque Jurásico', '🦖'], ['El Rey León', '🦁'],
            ['Regreso al futuro', '⏳'], ['La guerra de las galaxias', '🌌'], ['Toy Story', '🤠'],
            ['Matrix', '💊'], ['Forrest Gump', '🍫'], ['Tiburón', '🦈'], ['E.T., el extraterrestre', '👽'],
            ['El señor de los anillos', '💍'], ['Harry Potter y la piedra filosofal', '⚡'], ['Origen', '🌀'],
            ['Buscando a Nemo', '🐠'], ['Pulp Fiction', '💼'], ['Gladiator', '🛡️'], ['Up', '🎈'],
            ['El laberinto del fauno', '🌿'], ['Ocho apellidos vascos', '🏔️'], ['Los Goonies', '🗺️'],
            ['Indiana Jones', '🤠'], ['Mary Poppins', '☂️'], ['Interstellar', '🪐']
        ]
    },
    instrumentos: {
        label: 'Instrumentos musicales',
        icon: '🎵',
        color: '#8a5a2b',
        items: [
            ['Guitarra española', '🎸'], ['Guitarra eléctrica', '🎸'], ['Piano', '🎹'], ['Violín', '🎻'],
            ['Batería', '🥁'], ['Trompeta', '🎺'], ['Saxofón', '🎷'], ['Flauta travesera', '🪈'],
            ['Arpa', '🎶'], ['Acordeón', '🪗'], ['Violonchelo', '🎻'], ['Contrabajo', '🎻'], ['Ukelele', '🎸'],
            ['Gaita', '🎶'], ['Castañuelas', '💃'], ['Banjo', '🪕'], ['Clarinete', '🎶'], ['Trombón', '🎺'],
            ['Xilófono', '🎼'], ['Armónica', '🎶'], ['Cajón flamenco', '📦'], ['Órgano', '⛪'], ['Tuba', '🎺'],
            ['Bajo eléctrico', '🎸']
        ]
    },
    profesiones: {
        label: 'Profesiones',
        icon: '🧑‍🔧',
        color: '#4f6b7a',
        items: [
            ['Médico', '🩺'], ['Bombero', '🚒'], ['Profesora', '🧑‍🏫'], ['Cocinero', '🧑‍🍳'], ['Astronauta', '🧑‍🚀'],
            ['Piloto de avión', '✈️'], ['Fontanero', '🔧'], ['Electricista', '💡'], ['Abogada', '⚖️'],
            ['Arquitecto', '📐'], ['Veterinaria', '🐾'], ['Periodista', '🗞️'], ['Programadora', '💻'],
            ['Panadero', '🥖'], ['Agricultor', '🚜'], ['Policía', '👮'], ['Enfermero', '💉'], ['Peluquera', '💇'],
            ['Carpintero', '🪚'], ['Científica', '🔬'], ['Actor', '🎭'], ['Socorrista', '🛟'], ['Cartero', '✉️'],
            ['Detective', '🕵️']
        ]
    },
    destinos: {
        label: 'Destinos de vacaciones',
        icon: '🏖️',
        color: '#1f8ac0',
        items: [
            ['París', '🗼'], ['Nueva York', '🗽'], ['Roma', '🏛️'], ['Tokio', '🗾'], ['Islas Canarias', '🌋'],
            ['Mallorca', '🏝️'], ['Londres', '💂'], ['Ibiza', '🎶'], ['Cancún', '🌴'], ['Maldivas', '🐠'],
            ['Pirineos', '⛰️'], ['Laponia', '🦌'], ['Egipto', '🐫'], ['Lisboa', '🚋'], ['Machu Picchu', '🏔️'],
            ['Islandia', '🧊'], ['Bali', '🌺'], ['Santorini', '⛪'], ['Disneyland París', '🏰'],
            ['Camino de Santiago', '🐚'], ['Sevilla', '💃'], ['Ámsterdam', '🚲'], ['Kenia (safari)', '🦓'],
            ['Nueva Zelanda', '🥝']
        ]
    },
    objetos: {
        label: 'Objetos cotidianos',
        icon: '🧸',
        color: '#8c7a3a',
        items: [
            ['Paraguas', '☂️'], ['Llaves', '🔑'], ['Cepillo de dientes', '🪥'], ['Mando a distancia', '📺'],
            ['Cargador del móvil', '🔌'], ['Taza', '☕'], ['Almohada', '🛏️'], ['Gafas de sol', '🕶️'],
            ['Mochila', '🎒'], ['Bolígrafo', '🖊️'], ['Reloj despertador', '⏰'], ['Tijeras', '✂️'],
            ['Cartera', '👛'], ['Linterna', '🔦'], ['Auriculares', '🎧'], ['Calcetines', '🧦'], ['Peine', '💈'],
            ['Sartén', '🍳'], ['Cinta adhesiva', '🧻'], ['Toalla', '🧖'], ['Lámpara', '💡'], ['Botella de agua', '🧴'],
            ['Zapatillas de casa', '🥿'], ['Tupper', '🥡']
        ]
    },
    famosos: {
        label: 'Personajes famosos',
        icon: '⭐',
        color: '#b8902a',
        items: [
            ['Cleopatra', '👑'], ['Albert Einstein', '🧠'], ['Leonardo da Vinci', '🎨'], ['Marie Curie', '🧪'],
            ['Cristóbal Colón', '⛵'], ['Miguel de Cervantes', '🪶'], ['Napoleón', '🎖️'], ['Frida Kahlo', '🌺'],
            ['Mozart', '🎼'], ['William Shakespeare', '🎭'], ['Pablo Picasso', '🖌️'], ['Charles Chaplin', '🎩'],
            ['Isaac Newton', '🍎'], ['Juana de Arco', '⚔️'], ['Gandhi', '🕊️'], ['Nelson Mandela', '✊'],
            ['Neil Armstrong', '🌕'], ['Salvador Dalí', '🕰️'], ['Rosalía de Castro', '📜'], ['Julio César', '🏛️'],
            ['Amelia Earhart', '✈️'], ['Beethoven', '🎹'], ['Charles Darwin', '🐢'], ['Ada Lovelace', '💻']
        ]
    },
    videojuegos: {
        label: 'Videojuegos',
        icon: '🎮',
        color: '#5a3fb0',
        items: [
            ['Tetris', '🧱'], ['Pac-Man', '🟡'], ['Super Mario Bros.', '🍄'], ['The Legend of Zelda', '🗡️'],
            ['Minecraft', '⛏️'], ['Pokémon Rojo y Azul', '⚡'], ['Fortnite', '🪂'], ['FIFA', '⚽'],
            ['Grand Theft Auto V', '🚓'], ['Los Sims', '🏠'], ['Sonic the Hedgehog', '💨'], ['Street Fighter II', '🥋'],
            ['Mario Kart', '🏎️'], ['Animal Crossing', '🍃'], ['Among Us', '🧑‍🚀'], ['Candy Crush', '🍬'],
            ['Space Invaders', '👾'], ['Age of Empires II', '🏰'], ['League of Legends', '🧙'], ['Angry Birds', '🐦'],
            ['Halo', '🪖'], ['Wii Sports', '🎾'], ['Portal', '🌀'], ['Rocket League', '🚀']
        ]
    }
};

function buildDeck(categoryId, raw) {
    const seen = new Set();
    return raw.items.map(([name, icon, text]) => {
        const id = `${categoryId}:${slug(name)}`;
        if (seen.has(id)) throw new Error(`SUBASTAX: carta repetida ${id}`);
        seen.add(id);
        return Object.freeze({ id, name, categoryId, icon: icon || raw.icon, text: text || '' });
    });
}

const THEMES = Object.freeze(Object.entries(RAW).map(([id, raw]) => Object.freeze({
    id,
    label: raw.label,
    icon: raw.icon,
    color: raw.color,
    cards: Object.freeze(buildDeck(id, raw))
})));

const THEME_BY_ID = new Map(THEMES.map(theme => [theme.id, theme]));

function getTheme(id) {
    return THEME_BY_ID.get(id) || null;
}

module.exports = { THEMES, getTheme, slug };
