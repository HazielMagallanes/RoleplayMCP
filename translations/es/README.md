# RoleplayMCP

**Tu agente de IA escribe la historia. RoleplayMCP recuerda el mundo.**

RoleplayMCP es un códice de campaña local-first y memoria MCP para rol narrativo de mesa con agentes de IA. Jugá con OpenCode o con cualquier agente compatible con MCP mientras mantenés en canon cada personaje, relación, facción, pista, estadística, objeto y consecuencia — entre sesiones.

Sin cuenta en la nube. Sin repetir el trasfondo en cada sesión. Tu campaña es tuya.

[![Puntaje M8ven](https://m8ven.ai/badge/mcp/hazielmagallanes-roleplaymcp-gvfdtz?v=84f94db2701f5a966b1942744b0dbb72)](https://m8ven.ai/mcp/hazielmagallanes-roleplaymcp-gvfdtz?s=readme)
[![Licencia: MIT](https://img.shields.io/badge/licencia-MIT-blue.svg)](../../LICENSE)
[![Node.js 24+](https://img.shields.io/badge/Node.js-24%2B-5fa04e.svg)](https://nodejs.org)
[![Herramientas MCP: 41](https://img.shields.io/badge/herramientas%20MCP-41-7c3aed.svg)](../../docs/mcp-tools.md)
[![Local-first](https://img.shields.io/badge/local--first-0f766e.svg)](#privacidad-y-ejecución-local)

[English](../../README.md) · **Español**

> Traducción al español. La versión canónica es [README.md](../../README.md); si hay diferencias, prevalece la versión en inglés. La documentación detallada está en inglés por ahora.

![Vista general de la campaña Phantom of Universe 7 en RoleplayMCP con el estado del mundo, personajes, facciones y escenas recientes](../../docs/assets/overview.png)

[Descargar](#descargar) · [Por qué RoleplayMCP](#por-qué-roleplaymcp) · [Probalo en un minuto](#probalo-en-un-minuto) · [Jugá con tu agente](#jugá-con-tu-agente-de-ia) · [Qué incluye](#qué-incluye) · [Docs](#documentación)

## Descargar

Instalá la app autocontenida con un solo comando. RoleplayMCP incluye su propio runtime de Node.js y PostgreSQL, así que **no** necesitás Docker, Docker Compose, WSL, Node.js, pnpm, Git, permisos de administrador ni servicios del sistema.

**Linux o macOS (x64 o arm64):**

```bash
curl -fsSL https://github.com/HazielMagallanes/RoleplayMCP/releases/latest/download/install.sh | sh
```

**Windows x64 (PowerShell):**

```powershell
irm https://github.com/HazielMagallanes/RoleplayMCP/releases/latest/download/install.ps1 | iex
```

El instalador verifica los checksums SHA-256, instala por usuario, inicia un PostgreSQL local en loopback con contraseña aleatoria, aplica migraciones, agrega un acceso directo de RoleplayMCP en el Escritorio y en el menú de aplicaciones/Menú Inicio, y configura OpenCode automáticamente con rutas absolutas incluidas en el paquete. RoleplayMCP se abre en su propia ventana nativa de escritorio Tauri con el códice integrado; el hosting web sigue disponible solo como despliegue avanzado explícito (`roleplaymcp web` o Docker Compose). Los paquetes sin firma de Windows/macOS pueden mostrar una advertencia del sistema hasta que se configure la firma de código.

- [Instalación, actualizaciones, desinstalación, copias de seguridad y notas de seguridad](../../docs/install.md) (en inglés)
- [Hosting web explícito para despliegues avanzados](../../docs/web-hosting.md) (en inglés)
- **Próximos pasos (TODO):** configuración automática para más agentes de IA (Claude Code, Codex CLI, Cursor, Windsurf), actualizaciones automáticas de escritorio y firma de código; hoy OpenCode se configura automáticamente.

## Por qué RoleplayMCP

Los agentes de IA son brillantes improvisadores y pésimos archivistas. Cuando se termina la ventana de contexto, los PNJ olvidan sus nombres y las decisiones de anoche dejan de importar. RoleplayMCP le da a tu agente una memoria de verdad — y te da un códice que realmente vas a querer abrir.

- **Una memoria que tu agente puede usar.** 41 herramientas MCP cubren campañas, personajes, relaciones, facciones, eventos, estadísticas, habilidades, objetos, inventario y estado del mundo. Los nombres y alias se resuelven de forma natural; las referencias ambiguas vuelven con IDs candidatos.
- **Un guardado atómico por turno.** Cuando la ficción cambia, el agente llama una sola vez a `turn_commit`. Estadísticas, inventario, habilidades, relaciones, reputación de facciones, secciones del mundo y tiempo se aplican juntos en una única transacción de PostgreSQL — y los reintentos se deduplican.
- **Una campaña que podés ver.** El códice de escritorio convierte tu canon en fichas de personaje, tarjetas con retratos o placeholders, emblemas de facción, cartas de objetos y habilidades, una cronología curada, páginas del mundo y una vista de campaña con búsqueda y paginación.
- **Chat dentro de la campaña.** La app de escritorio incluye una página de Chat de campaña respaldada por tu instalación local de OpenCode: una sesión persistente por campaña, respuestas y actividad de herramientas en streaming, aprobaciones de permisos y formularios de preguntas de OpenCode. Las campañas existentes pueden vincular una sesión de OpenCode ya en curso sin modificarla (o iniciar un chat nuevo y dedicado), y cambiar de sesión más tarde con confirmación. El hosting web mantiene el chat deshabilitado y RoleplayMCP no guarda claves de proveedores.
- **Reglas que se adaptan a tu mesa.** Estadísticas, habilidades, objetos, relaciones y facciones libres por campaña funcionan para D&D, La Llamada de Cthulhu o un sistema que inventaste anoche.
- **Arte cuando lo querés, con seguridad.** Los agentes pueden ilustrar PNJ, facciones, objetos y habilidades mediante `image_attach`. Cada campaña tiene su propia lista editable de dominios permitidos; las descargas remotas están denegadas por defecto salvo que una campaña habilite permitir cualquier host público con confirmación y advertencia persistente. Las direcciones privadas siguen bloqueadas y los retratos de personajes jugadores solo se suben desde la interfaz.

## Probalo en un minuto

Para ejecutar desde el código fuente o contribuir, necesitás **Node.js 24+**, **pnpm 11** y **Docker + Docker Compose**.

```bash
pnpm install
pnpm bootstrap     # inicia PostgreSQL local en 127.0.0.1:55432 y aplica migraciones
pnpm seed:demo     # opcional: carga la campaña de demostración
pnpm dev           # UI de desarrollo en el navegador: API en :4317 + Vite en :5173
```

Abrí <http://127.0.0.1:5173> para desarrollar la interfaz compartida en React en un navegador. Los usuarios finales deben usar la app de escritorio empaquetada de arriba; `pnpm dev` y `roleplaymcp web` son flujos de desarrollo o de hosting web explícito. La configuración por defecto funciona sin `.env`; copiá `.env.example` cuando quieras cambiar puertos, rutas o la campaña por defecto.

**¿Preferís contenedores para hosting web?**

```bash
docker compose --profile app up -d --build
```

Abrí <http://127.0.0.1:4317>. Compose es un despliegue explícito de hosting web: publica el puerto solo en loopback y aplica las migraciones al iniciar.

## Jugá con tu agente de IA

### OpenCode (recomendado)

El instalador de [Descargar](#descargar) configura OpenCode automáticamente usando el runtime incluido. Desde un checkout del código fuente, RoleplayMCP incluye un instalador para un agente **Roleplay** dedicado. Compila el servidor MCP, respalda tu configuración de OpenCode, agrega el servidor local stdio, instala el agente Roleplay y la skill de importación de transcripciones, y limita las herramientas de rol a ese agente. Build, Plan y los demás agentes nunca las ven.

Cerrá primero todas las ventanas de OpenCode — una TUI abierta reinicia el servicio en segundo plano, así que detener solo el servicio no alcanza.

```bash
opencode service stop
pnpm opencode:install            # simulación opcional: muestra los cambios exactos
pnpm opencode:install --apply    # respalda la config e instala agente + servidor MCP
```

Si `opencode:install --apply` indica que una TUI sigue reiniciando el servicio, cerrá esa ventana y reintentá. Los proveedores, servidores MCP, plugins y secretos existentes se conservan.

Abrí OpenCode, elegí el agente **Roleplay** y empezá a jugar:

- `/roleplay:new_campaign` — armá el escenario, la premisa, los PJ, estadísticas, habilidades, objetos y facciones.
- `/roleplay:start_session` — cargá el contexto, obtené un resumen y retomá donde lo dejaste.
- `/roleplay:end_session` — guardá el estado pendiente, registrá la sesión y actualizá los hilos abiertos.

La app de escritorio también incluye una página nativa de **Chat** para cada campaña. Habla con tu OpenCode local instalado e iniciado sesión a través de un servidor loopback privado que inicia el sidecar de la app, manteniendo una sesión persistente por campaña con respuestas y actividad de herramientas en streaming, aprobaciones de permisos y formularios de preguntas. Las campañas existentes pueden elegir una sesión de OpenCode ya en curso para seguir sin modificarla, o iniciar un chat nuevo y dedicado; las sesiones se pueden cambiar luego con confirmación. Configurá `ROLEPLAY_OPENCODE_BIN` si `opencode` no está en `PATH`; el hosting web mantiene el chat deshabilitado. Ver [docs/adr/0039-desktop-campaign-chat/README.md](../../docs/adr/0039-desktop-campaign-chat/README.md) y [docs/adr/0040-existing-opencode-session-linking/README.md](../../docs/adr/0040-existing-opencode-session-linking/README.md).

Para jugar solo con el agente alcanza con PostgreSQL; no hace falta la ventana de escritorio ni el servidor web. El instalador empaquetado abre la app de escritorio Tauri con `roleplaymcp start`. Desde un checkout, `pnpm dev` ejecuta la interfaz compartida en React en el navegador para desarrollo, y `roleplaymcp web` es el modo explícito de hosting web. Agregá el plugin opcional de persistencia después de verificar la instalación base con `pnpm opencode:install --apply --with-plugin`.

Ver [docs/opencode-agent.md](../../docs/opencode-agent.md) para el modelo de permisos, la advertencia del modo global y la configuración HTTP remota.

### Otros clientes MCP

La configuración automática para Claude Code, Codex CLI, Cursor y Windsurf es un **TODO**; hoy OpenCode es el único agente que se configura automáticamente. Para conectar otro cliente MCP a mano, ejecutá `pnpm dev`, o ejecutá `pnpm build` y después `pnpm start:web`, y apuntá un cliente Streamable HTTP sin estado a:

```text
http://127.0.0.1:4317/mcp
```

O compilá y usá el binario stdio con `pnpm start:mcp`. Si configurás `ROLEPLAY_API_TOKEN`, enviá `Authorization: Bearer <token>`. Ver [`integrations/opencode/`](../../integrations/opencode/) para ejemplos de configuración.

## Un vistazo al códice

| Fichas de personaje                                                                                                                                  | Facciones, relaciones y reputación                                                                                                             |
| ---------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| ![Ficha de personaje de Frieza en el códice de RoleplayMCP con retrato, historia, estadísticas y habilidades](../../docs/assets/character-sheet.png) | ![Detalle de la facción Frieza Force en el códice de RoleplayMCP con ideología, objetivos, recursos y miembros](../../docs/assets/faction.png) |

El códice corre en la app de escritorio nativa con una interfaz React integrada (la misma interfaz está disponible para hosting web explícito): recorré el resumen de una campaña, filtrá y paginá cada catálogo, abrí fichas completas de personajes y facciones, revisá inventarios y relaciones, consultá la cronología y ajustá la paleta de la campaña. Las capturas muestran una campaña real, _Phantom of Universe 7_.

![Cronología de la campaña en el códice de RoleplayMCP con hitos, escenas, ubicaciones y etiquetas fechadas](../../docs/assets/timeline.png)

## Qué incluye

- **Memoria de campaña.** Guardá premisa, `story_so_far` acumulativo, año y etiqueta de fecha del mundo, momento del día, secciones del mundo en Markdown, escenas recientes, el último turno confirmado y contadores de la campaña. `campaign_context` carga todo eso para el agente al iniciar la sesión.
- **Personajes que crecen con la historia.** Los PJ y PNJ tienen estado, alias, etiquetas, importancia, resumen, trasfondo, apariencia y estadísticas libres con topes por personaje. Las habilidades ganan maestría y rangos derivados; los inventarios registran cantidades, si están equipados y notas; las relaciones son dirigidas con afinidad, confianza y notas; cada ficha puede mostrar historia compartida.
- **Facciones con peso.** Registrá ideología, objetivos, agenda actual, recursos, influencia, posición, miembros con rangos y estado activo/antiguo, relaciones con otras facciones y reputación hacia personajes individuales.
- **Una cronología sin ruido.** `turn_commit` escribe eventos de turno ocultos para auditoría y reintentos; `event_record` escribe las escenas, hitos y sesiones que querés ver. Filtrá por personaje, facción, tipo o texto, con paginación por cursor y vistas previas de prosa.
- **Arte asistido por el agente con valores seguros.** `image_attach` acepta una URL HTTPS directa, una página de origen con imagen Open Graph o un archivo dentro de `ROLEPLAY_IMPORT_DIR`. Las descargas remotas del agente requieren el host en `ROLEPLAY_IMAGE_ALLOWED_HOSTS`, salvo que el usuario active en Configuración la excepción por campaña, que pide confirmación y muestra una advertencia. Las direcciones privadas, loopback y link-local siempre se bloquean; las imágenes tienen topes, se validan y se recodifican a WebP guardando origen y crédito. Los retratos de PJ solo se pueden subir o quitar desde la interfaz de la app de escritorio.
- **Temas y dos idiomas.** Cambiá entre los preajustes Slate, Arcane, Ember, Verdant, Astral, Frost, Sanguine y Parchment, o armá una paleta personalizada con contraste validado de 4.5:1, fuentes incluidas y textura opcional. La interfaz y el editor de temas están disponibles en inglés y español, y el agente puede aplicar una paleta con `campaign_set_theme`.
- **Traé una campaña existente desde un chatbot.** El prompt `import_from_transcript` permite que un agente lea una transcripción exportada de ChatGPT, Claude o Gemini bajo `data/imports/`, genere un informe de extracción e importe el canon en un orden confirmable.
- **Recordatorio opcional de persistencia.** Para usuarios de OpenCode que quieren más seguridad de que un turno con cambios quede guardado, el plugin enforcer observa las sesiones de rol y encola un recordatorio cuando un turno de rol cambia el estado sin `turn_commit`.

## Privacidad y ejecución local

RoleplayMCP está pensado para correr en tu máquina, no como un servicio alojado.

- **Localhost por defecto.** La app de escritorio incluye la interfaz y solo habla con una API en loopback; PostgreSQL corre localmente y los medios viven en tu directorio de datos por usuario. No hay cuenta en la nube ni base de datos alojada a la que registrarse. El hosting web explícito escucha en `127.0.0.1` por defecto y está documentado en [hosting web](../../docs/web-hosting.md).
- **Listo para token cuando salís de tu máquina.** `ROLEPLAY_API_TOKEN` es opcional en loopback y obligatorio para un host específico fuera de loopback. El navegador lo cambia por una cookie de sesión HttpOnly; los agentes lo envían como encabezado Bearer. Se exigen longitud mínima y orígenes válidos.
- **Manejo endurecido de imágenes.** Las descargas usan solo HTTPS, validación de DNS y direcciones públicas, revalidación de redirecciones y vencimientos. Las subidas se revisan por tipo y tamaño, se recodifican con `sharp` y comparten una cuota global de medios de 512 MB. Los SVG y PDF se rechazan.
- **Acceso acotado para agentes.** Listas blancas de hosts y orígenes de mutación, presupuestos compartidos de fallos de autenticación, límites de tasa por request, disparadores de integridad con alcance de campaña y permisos reducidos del agente OpenCode (lee `data/imports/**` sin aprobación; otras lecturas requieren aprobación) achican el radio de impacto.
- **La prosa no va a los logs.** Los resúmenes de campaña y el texto de la historia no se registran; los errores de base de datos y los logs de requests ocultan detalles sensibles.
- **Pre-1.0, local-first, un solo usuario.** No expongas la app públicamente sin TLS, un proxy inverso y tu propia capa de autenticación. Ver [SECURITY.md](../../SECURITY.md) y [docs/operations.md](../../docs/operations.md) para el modelo completo de seguridad y endurecimiento.

## Documentación

### Usar RoleplayMCP

- [Instalación, actualizaciones y desinstalación](../../docs/install.md) (en inglés)
- [Herramientas y prompts MCP](../../docs/mcp-tools.md)
- [Importar campañas desde chatbots](../../docs/importing.md)
- [Temas y accesibilidad](../../docs/theming.md)
- [Agente Roleplay para OpenCode](../../docs/opencode-agent.md)
- [Plugin de persistencia para OpenCode](../../docs/opencode-plugin.md)

### Ejecutar y desarrollar

- [Hosting web explícito para despliegues avanzados](../../docs/web-hosting.md)
- [Operación, configuración y copias de seguridad](../../docs/operations.md)
- [API HTTP y OpenAPI](../../docs/api.md) — especificación en `/api/openapi.json`, documentación interactiva en `/api/docs`
- [Arquitectura](../../docs/architecture.md)
- [Arquitectura de tests](../../docs/testing.md)
- [Registros de decisión de arquitectura (ADRs)](../../docs/adr/)
- [Contribución](../../CONTRIBUTING.md) · [Código de Conducta](../../CODE_OF_CONDUCT.md) · [Seguridad](../../SECURITY.md) · [Changelog](../../CHANGELOG.md)
- [Traducciones](../README.md)

<details>
<summary>Referencia rápida de comandos para desarrollo</summary>

| Comando                        | Propósito                                                                     |
| ------------------------------ | ----------------------------------------------------------------------------- |
| `pnpm dev`                     | API web + UI Vite                                                             |
| `pnpm build`                   | Compila UI, bundle MCP y servidor web                                         |
| `pnpm desktop:build`           | Compila el binario de escritorio Tauri después de `pnpm build`                |
| `pnpm desktop:test`            | Ejecuta los tests unitarios Rust de escritorio                                |
| `pnpm start:mcp`               | Ejecuta el servidor MCP stdio desde `packages/mcp/dist`                       |
| `pnpm start:web`               | Ejecuta el servidor web/HTTP MCP desde `packages/web/dist`                    |
| `pnpm db:generate`             | Genera una migración de Drizzle                                               |
| `pnpm db:migrate`              | Aplica migraciones                                                            |
| `pnpm seed:demo`               | Carga la campaña de demostración si no existe                                 |
| `pnpm media:prune`             | Elimina filas y archivos viejos de medios sin referencias                     |
| `pnpm opencode:install`        | Simula el instalador de OpenCode; agregá `--apply` para escribir              |
| `pnpm test`                    | Tests de paquetes, suites raíz de riesgo y tests del instalador               |
| `pnpm test:coverage`           | Control de cobertura fusionada del 100% por archivo                           |
| `pnpm test:suites`             | Suites de contrato, integridad, confiabilidad y presupuestos                  |
| `pnpm test:e2e`                | Tests Playwright autocontenidos de humo, recorridos, visuales y accesibilidad |
| `pnpm lint` / `pnpm typecheck` | Controles estáticos de calidad                                                |
| `pnpm check`                   | Formato + lint + typecheck + tests + build + presupuesto de bundle            |

</details>

## Estado del proyecto

RoleplayMCP es una versión **pre-1.0** temprana pero funcional. La memoria de campaña, los turnos atómicos, las facciones, los medios, la app de escritorio Tauri (interfaz predeterminada) con el códice React integrado, los temas, la interfaz en inglés/español, la integración con OpenCode y los instaladores autocontenidos para Linux, macOS y Windows están implementados y probados. Por ahora es local-first y de un solo usuario; la autenticación multijugador, el push en tiempo real de la UI y la importación/exportación en bundle son trabajo futuro. La importación de transcripciones mediante el prompt MCP y las copias de seguridad con `pg_dump` ya funcionan.

**Próximas versiones (TODO):** configuración automática para más agentes MCP (Claude Code, Codex CLI, Cursor, Windsurf), actualizaciones automáticas/integraciones nativas de escritorio y firma/notarización de paquetes de Windows y macOS.

## Contribución

Las contribuciones son bienvenidas. Leé [CONTRIBUTING.md](../../CONTRIBUTING.md), seguí el [Código de Conducta](../../CODE_OF_CONDUCT.md) y reportá vulnerabilidades de forma privada según [SECURITY.md](../../SECURITY.md). Las traducciones de la documentación viven en [`translations/`](../README.md); el inglés es la versión canónica. Los agentes de código deben leer [AGENTS.md](../../AGENTS.md). Este proyecto se distribuye bajo la [Licencia MIT](../../LICENSE).
