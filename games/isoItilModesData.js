'use strict';

const HANGMAN_ITEMS = [
    {
        word: 'DISPONIBILIDAD',
        category: 'ITIL 4 · Prácticas',
        hint: 'Capacidad de un servicio de TI para desempeñar su función acordada cuando se requiere.',
        edition: 'ITIL 4 Foundation',
        source: 'https://www.axelos.com/certifications/itil-service-management'
    },
    {
        word: 'MANTENIBILIDAD',
        category: 'ISO/IEC 25010 · SQuaRE',
        hint: 'Grado de efectividad y eficiencia con el que un producto puede ser modificado.',
        edition: 'ISO/IEC 25010:2023',
        source: 'https://www.iso.org/standard/78176.html'
    },
    {
        word: 'SEUDONIMO',
        category: 'ISO/IEC 20009 · Autenticación',
        hint: 'Identificador de entidad distinto del nombre real utilizado para preservar el anonimato.',
        edition: 'ISO/IEC 20009-1',
        source: 'https://www.iso.org/standard/56072.html'
    },
    {
        word: 'INTEROPERABILIDAD',
        category: 'ISO/IEC 25010 · Compatibilidad',
        hint: 'Capacidad de dos o más sistemas para intercambiar información y utilizarla.',
        edition: 'ISO/IEC 25010:2023',
        source: 'https://www.iso.org/standard/78176.html'
    },
    {
        word: 'MEJORA CONTINUA',
        category: 'ITIL 4 · Sistema de Valor',
        hint: 'Actividad recurrente realizada en todos los niveles para asegurar que el desempeño cumpla expectativas.',
        edition: 'ITIL 4 Foundation',
        source: 'https://www.axelos.com/certifications/itil-service-management'
    },
    {
        word: 'TRAZABILIDAD',
        category: 'ISO/IEC 25000 · Calidad',
        hint: 'Capacidad de seguir la historia, aplicación o localización de un artefacto o requisito.',
        edition: 'ISO/IEC 25000',
        source: 'https://www.iso.org/standard/64764.html'
    }
];

const TABOO_CARDS = [
    {
        word: 'ACUERDO DE NIVEL DE SERVICIO',
        forbidden: ['SLA', 'CONTRATO', 'CLIENTE', 'METRICA', 'TIEMPO'],
        category: 'ITIL 4',
        explanation: 'Un SLA documenta los objetivos de servicio acordados entre el proveedor y el cliente.',
        edition: 'ITIL 4 Foundation',
        source: 'https://www.axelos.com/certifications/itil-service-management'
    },
    {
        word: 'USABILIDAD',
        forbidden: ['FACIL', 'USUARIO', 'INTERFAZ', 'APRENDER', 'COMODO'],
        category: 'ISO/IEC 25010',
        explanation: 'Grado en que un producto puede ser usado por usuarios específicos para lograr objetivos con eficacia y satisfacción.',
        edition: 'ISO/IEC 25010:2023',
        source: 'https://www.iso.org/standard/78176.html'
    },
    {
        word: 'AUTENTICACION ANONIMA',
        forbidden: ['IDENTIDAD', 'NOMBRE', 'PRIVACIDAD', 'OCULTO', 'CREDENCIAL'],
        category: 'ISO/IEC 20009',
        explanation: 'Mecanismo que verifica atributos o pertenencia sin revelar la identidad civil del sujeto.',
        edition: 'ISO/IEC 20009-1',
        source: 'https://www.iso.org/standard/56072.html'
    },
    {
        word: 'GESTION DE INCIDENTES',
        forbidden: ['FALLO', 'ERROR', 'INTERRUPCION', 'RESTAURAR', 'TICKET'],
        category: 'ITIL 4',
        explanation: 'Su propósito es minimizar el impacto negativo restaurando la operación normal del servicio lo antes posible.',
        edition: 'ITIL 4 Foundation',
        source: 'https://www.axelos.com/certifications/itil-service-management'
    },
    {
        word: 'PORTABILIDAD',
        forbidden: ['MOVER', 'ENTORNO', 'MIGRAR', 'SISTEMA', 'INSTALAR'],
        category: 'ISO/IEC 25010',
        explanation: 'Efectividad y eficiencia con la que un sistema o componente puede transferirse de un entorno a otro.',
        edition: 'ISO/IEC 25010:2023',
        source: 'https://www.iso.org/standard/78176.html'
    },
    {
        word: 'MESA DE SERVICIO',
        forbidden: ['SOPORTE', 'LLAMADA', 'USUARIO', 'PUNTO', 'AYUDA'],
        category: 'ITIL 4',
        explanation: 'Punto único de contacto entre el proveedor de servicios y los usuarios en el día a día.',
        edition: 'ITIL 4 Foundation',
        source: 'https://www.axelos.com/certifications/itil-service-management'
    }
];

const ROULETTE_PANELS = [
    {
        phrase: 'COCREACION DE VALOR',
        category: 'Principio clave de ITIL 4',
        explanation: 'El valor no se entrega unilateralmente; se cocrea mediante la colaboración activa entre proveedor y consumidor.',
        edition: 'ITIL 4 Foundation',
        source: 'https://www.axelos.com/certifications/itil-service-management'
    },
    {
        phrase: 'FIABILIDAD Y TOLERANCIA A FALLOS',
        category: 'Calidad del producto · ISO 25010',
        explanation: 'La fiabilidad evalúa madurez, disponibilidad, tolerancia a fallos y capacidad de recuperación.',
        edition: 'ISO/IEC 25010:2023',
        source: 'https://www.iso.org/standard/78176.html'
    },
    {
        phrase: 'DIVULGACION SELECTIVA DE ATRIBUTOS',
        category: 'Privacidad · ISO/IEC 20009',
        explanation: 'Permite probar solo las propiedades necesarias (por ejemplo, mayoría de edad) sin exponer datos extra.',
        edition: 'ISO/IEC 20009-1',
        source: 'https://www.iso.org/standard/56072.html'
    },
    {
        phrase: 'ENFOCARSE EN EL VALOR',
        category: 'Principios Guía · ITIL 4',
        explanation: 'Todo lo que hace la organización debe vincularse directa o indirectamente con el valor para las partes interesadas.',
        edition: 'ITIL 4 Foundation',
        source: 'https://www.axelos.com/certifications/itil-service-management'
    },
    {
        phrase: 'SEGURIDAD E INTEGRIDAD DE DATOS',
        category: 'Subcaracterísticas · ISO 25010',
        explanation: 'Protege la información y los datos para que personas o sistemas no autorizados no puedan leerlos ni modificarlos.',
        edition: 'ISO/IEC 25010:2023',
        source: 'https://www.iso.org/standard/78176.html'
    }
];

module.exports = {
    HANGMAN_ITEMS,
    TABOO_CARDS,
    ROULETTE_PANELS
};
