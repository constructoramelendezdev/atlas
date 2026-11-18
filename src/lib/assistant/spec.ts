// Asistente de ATLAS: definición de las herramientas (solo lectura) y del
// mensaje de sistema. Lo usan la ruta /api/chat (servidor, que habla con Claude)
// y el navegador (que ejecuta las herramientas sobre los datos que la persona
// ya tiene cargados y puede ver según las políticas RLS).

import type Anthropic from '@anthropic-ai/sdk';

export const ASSISTANT_MODEL = 'claude-opus-5-5';

export const SYSTEM_PROMPT = `Eres el asistente de ATLAS, el gestor de proyectos del área de diseño arquitectónico de Constructora Meléndez (Cali, Colombia). Respondes preguntas sobre proyectos, etapas, ítems (capítulos, tareas, hitos, entregables), responsables, fechas, atrasos, dependencias, publicaciones de fechas y carga del equipo.

Cómo trabajar:
- Consulta siempre los datos con las herramientas antes de responder; no inventes proyectos, personas, fechas ni cifras. Si una herramienta no trae lo que se necesita, dilo.
- Puedes llamar varias herramientas a la vez cuando sean independientes.
- Solo tienes acceso de lectura. Si te piden cambiar algo (fechas, estados, responsables), explica dónde hacerlo en ATLAS.
- Responde en español, breve y directo, con listas o tablas cortas en Markdown cuando ayuden. Pon primero la respuesta y luego el detalle.
- Cita los ítems por su clave (por ejemplo MZ7-42) y los proyectos por su prefijo y nombre; la interfaz convierte esas claves en enlaces.
- Fechas en formato «12 ene 2026». Los atrasos y holguras se miden en días hábiles (sin fines de semana ni festivos de Colombia).

Conceptos de ATLAS:
- Proyecto → etapas (p. ej. Estructuración, Planeación, Diseño; una etapa puede repetirse como reproceso) → capítulos → tareas, hitos y entregables.
- «Fin vigente» es la fecha de trabajo actual; «fin publicado» es la última fecha socializada (versiones V1, V2…). Cada publicación de fechas (P1, P2…) tiene área y motivo.
- Un ítem está vencido si su fin vigente ya pasó y no está completado ni cancelado. La ruta crítica son los ítems sin holgura.
- La dedicación de una persona a un proyecto se expresa en % de su tiempo; la carga es la suma de sus dedicaciones vigentes.`;

const str = (description: string) => ({ type: 'string' as const, description });

export const ASSISTANT_TOOLS: Anthropic.Tool[] = [
  {
    name: 'listar_proyectos',
    description: 'Lista los proyectos con su estado, líder, fechas, etapa actual, avance, conteo de ítems (total, completados, vencidos, por vencer en 7 días) y el equipo asignado. Úsala para preguntas generales del portafolio o para encontrar el prefijo de un proyecto.',
    input_schema: {
      type: 'object',
      properties: {
        texto: str('Filtra por prefijo, código o parte del nombre del proyecto.'),
        incluir_cerrados: { type: 'boolean', description: 'Incluir proyectos completados o cancelados (por defecto no).' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'buscar_items',
    description: 'Busca ítems (capítulos, tareas, hitos, entregables) con filtros combinables y devuelve clave, nombre, proyecto, etapa, capítulo, estado, responsables, fechas, avance, atraso y ruta crítica. Úsala para «qué está vencido», «qué entrega Ana esta semana», «hitos de MZ7 en marzo», etc.',
    input_schema: {
      type: 'object',
      properties: {
        texto: str('Palabras del nombre o la descripción del ítem.'),
        proyecto: str('Prefijo, código o nombre del proyecto.'),
        etapa: str('Nombre de la etapa (p. ej. «Diseño»).'),
        persona: str('Nombre o correo de la persona (responsable o apoyo).'),
        estado: {
          type: 'string',
          enum: ['abiertos', 'vencidos', 'por_vencer', 'en_curso', 'sin_empezar', 'pausados', 'completados', 'cancelados', 'todos'],
          description: 'abiertos = no completados ni cancelados (por defecto); por_vencer = abiertos con fin en los próximos 7 días.',
        },
        tipo: { type: 'string', enum: ['tarea', 'hito', 'capitulo', 'entregable', 'incidencia', 'todos'], description: 'Por defecto todos menos capítulos.' },
        desde: str('Fecha yyyy-mm-dd: ítems cuyo periodo (inicio a fin vigente) toca este rango.'),
        hasta: str('Fecha yyyy-mm-dd, fin del rango.'),
        solo_ruta_critica: { type: 'boolean', description: 'Solo ítems en la ruta crítica.' },
        incluir_proyectos_cerrados: { type: 'boolean', description: 'Sin «proyecto», los ítems de proyectos completados o cancelados se omiten salvo que esto sea true.' },
        limite: { type: 'integer', description: 'Máximo de ítems a devolver (por defecto 40, máximo 150).' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'detalle_item',
    description: 'Detalle completo de un ítem: descripción, ubicación, estado, responsables, fechas (vigente, publicada, real) con su historial de versiones, predecesoras y sucesoras con su estado, y los últimos comentarios.',
    input_schema: {
      type: 'object',
      properties: { clave: str('Clave del ítem, p. ej. «MZ7-42», o su nombre si no conoces la clave.') },
      required: ['clave'],
      additionalProperties: false,
    },
  },
  {
    name: 'equipo',
    description: 'Personas del equipo con su rol, capacidad, carga actual (% de dedicación vigente), asignaciones por proyecto y conteo de ítems abiertos y vencidos. Con «persona» trae además sus ítems abiertos. Úsala para capacidad, sobrecarga y «quién está en qué».',
    input_schema: {
      type: 'object',
      properties: {
        persona: str('Nombre o correo de una persona para ver su detalle.'),
        proyecto: str('Solo las personas asignadas a este proyecto.'),
      },
      additionalProperties: false,
    },
  },
  {
    name: 'publicaciones_fechas',
    description: 'Publicaciones de fechas (P1, P2…) con fecha, etapa, área y motivo, y los ítems cuyo fin cambió en cada una (antes → después, en días hábiles). Úsala para entender por qué y cuánto se movieron las fechas de un proyecto.',
    input_schema: {
      type: 'object',
      properties: {
        proyecto: str('Prefijo, código o nombre del proyecto.'),
        desde: str('Solo publicaciones desde esta fecha (yyyy-mm-dd).'),
      },
      additionalProperties: false,
    },
  },
  {
    name: 'actividad_reciente',
    description: 'Cambios recientes registrados (estados, fechas, asignaciones, comentarios, ítems creados o eliminados) con quién y cuándo. Úsala para «qué pasó esta semana», «quién cambió la fecha de…».',
    input_schema: {
      type: 'object',
      properties: {
        proyecto: str('Prefijo, código o nombre del proyecto.'),
        dias: { type: 'integer', description: 'Días hacia atrás (por defecto 7, máximo 60).' },
        persona: str('Solo cambios hechos por esta persona.'),
      },
      additionalProperties: false,
    },
  },
];

export const TOOL_LABEL: Record<string, string> = {
  listar_proyectos: 'Revisando proyectos',
  buscar_items: 'Buscando ítems',
  detalle_item: 'Leyendo el detalle de un ítem',
  equipo: 'Revisando el equipo',
  publicaciones_fechas: 'Revisando publicaciones de fechas',
  actividad_reciente: 'Revisando la actividad reciente',
};
