# RoleplayMCP

**Memoria persistente de campaña para rol narrativo con agentes de IA.**

RoleplayMCP es un servidor MCP y un códice web local que recuerda lo que pasa en
una campaña: personajes conocidos, relaciones, historia compartida, facciones,
estado del mundo, fecha del mundo, estadísticas, habilidades, objetos e
inventarios. El agente escribe la historia; RoleplayMCP es el canon.

[English](../../README.md) · **Español**

> Traducción al español. La versión canónica es [README.md](../../README.md); si
> hay diferencias, prevalece la versión en inglés. La documentación detallada
> está en inglés por ahora.

![Resumen de campaña](../../docs/assets/overview.png)

## Qué hace

- **Servidor MCP** con 41 herramientas por stdio y Streamable HTTP sin estado.
- **PostgreSQL** (Docker Compose incluido) para un canon durable y consultable.
- **Commits por turno** con `turn_commit`: una llamada atómica aplica
  estadísticas, inventario, habilidades, relaciones, facciones, mundo y tiempo.
- **Cronología curada**: registro de turnos oculto + escenas, hitos y sesiones.
- **Facciones** con membresías, relaciones entre facciones, influencia y
  reputación por personaje.
- **Estadísticas y habilidades libres** por campaña.
- **Códice web** React: personajes con retratos, objetos y habilidades con iconos,
  emblemas de facción, secciones del mundo y cronología.
- **Editor de tema** con preajustes y paletas accesibles; el agente también puede
  cambiar el tema.
- **Imágenes asistidas por el agente** para PNJ, facciones, objetos y habilidades.
  Las URL/páginas remotas requieren el host en `ROLEPLAY_IMAGE_ALLOWED_HOSTS`
  por defecto; cada campaña puede desactivar esa lista en Configuración con una
  confirmación y un aviso. Las direcciones privadas, loopback y link-local siguen
  bloqueadas; las importaciones locales y las subidas del usuario no se ven
  afectadas. Los personajes jugadores conservan el signo de interrogación hasta
  que subas un retrato.
- **Importación desde chatbots** mediante el prompt `import_from_transcript`.
- **Plugin de persistencia para OpenCode** (opcional) que empuja al agente a
  commitear un turno con cambios sin guardar.

## Requisitos

- Node.js 24+
- pnpm 11
- Docker + Docker Compose
- Opcional: OpenCode o cualquier agente compatible con MCP

## Inicio rápido

```bash
pnpm install
pnpm bootstrap          # PostgreSQL en 127.0.0.1:55432 + migraciones
pnpm seed:demo          # campaña de demostración opcional
# cerrá todas las ventanas de OpenCode; una TUI abierta reinicia el servicio en segundo plano
opencode service stop
pnpm opencode:install --apply
pnpm dev                # API :4317 + UI Vite :5173
```

Abrí <http://127.0.0.1:5173>. Para servir el build desde la API:

```bash
pnpm build
pnpm start:web        # http://127.0.0.1:4317
```

La configuración por defecto funciona sin `.env`; copiá `.env.example` si querés
cambiar puertos, rutas o la campaña por defecto.

## Conectar un agente

### Agente Roleplay para OpenCode

La instalación recomendada crea un agente primario **Roleplay** y limita el MCP
solo a ese agente. Build, Plan y los demás agentes no ven las herramientas ni las
instrucciones del servidor.

```bash
pnpm opencode:install            # simulación: muestra los cambios exactos
# cerrá todas las ventanas de OpenCode; una TUI abierta reinicia el servicio en segundo plano
opencode service stop
pnpm opencode:install --apply
```

Detener el servicio en segundo plano no alcanza si queda una TUI abierta: la TUI
lo vuelve a iniciar. El instalador indica la TUI que sigue bloqueando.

El instalador compila el MCP, respalda la configuración de OpenCode, agrega el
servidor local stdio, instala el agente y la skill de importación, y agrega reglas
que niegan las herramientas de rol a todos los demás agentes. El agente Roleplay
solo lee transcripciones bajo `data/imports/**`; otras lecturas de archivos y
herramientas de red piden aprobación. Se puede volver a ejecutar para actualizar.
El plugin de persistencia es opcional y solo se agrega con `--with-plugin` después
de verificar la instalación base.

Elegí **Roleplay** en el menú de agentes y empezá a jugar. Para usar solo el
agente no hace falta el daemon web; alcanza con PostgreSQL. El códice web sigue
necesitando `pnpm dev` o la app Docker.

Ver [docs/opencode-agent.md](../../docs/opencode-agent.md) para el modelo de
permisos, la advertencia del modo global y la alternativa HTTP remota.

### Otros clientes MCP

Ejecutá `pnpm dev` o `pnpm start:web` y apuntá un cliente Streamable HTTP a:

```text
http://127.0.0.1:4317/mcp
```

Ver [`integrations/opencode/`](../../integrations/opencode/) para configuración
y el plugin de persistencia.

## Primera sesión

Elegí el agente **Roleplay** en OpenCode y luego:

1. Usá el prompt MCP `/roleplay:new_campaign` (o pedile al agente que cree una).
2. Usá `/roleplay:start_session` para cargar contexto y recapitular.
3. Jugá. El agente llama `turn_commit` en cada turno con cambios y `event_record`
   en los límites de escena.
4. Usá `/roleplay:end_session` para actualizar la historia y los hilos abiertos.

Las instrucciones del servidor le piden al agente persistir cada cambio; el plugin
de OpenCode agrega un recordatorio. Sigue siendo el agente quien escribe: el
servidor no observa la conversación por sí solo. Para programar, cambiá al agente
**Build**.

## Seguridad

- `ROLEPLAY_API_TOKEN` protege `/mcp`, las lecturas de la API y los medios. Es
  opcional en loopback y obligatorio para un `ROLEPLAY_WEB_HOST` específico fuera
  de loopback. Un bind wildcard sin token requiere
  `ROLEPLAY_ALLOW_INSECURE_WILDCARD=true`; Compose lo activa porque publica el
  puerto en `127.0.0.1`, mientras que un `docker run -p` directo sin token se
  rechaza. El navegador cambia el token por una cookie HttpOnly: JavaScript no
  guarda el token, aunque la cookie del servidor lo contiene; los agentes usan
  `Authorization: Bearer`.
- Los Host y los orígenes de mutación están en lista blanca; para un proxy inverso
  configurá `ROLEPLAY_ALLOWED_HOSTS`, `ROLEPLAY_ALLOWED_ORIGINS` (URLs exactas,
  normalizadas) y `ROLEPLAY_TRUST_PROXY=true` solo si el proxy es de confianza.
- Las imágenes se descargan por HTTPS con DNS fijado, bloqueo de direcciones
  privadas y re-codificación con `sharp`; SVG y PDF se rechazan.
- El agente Roleplay solo lee archivos bajo `data/imports/**`; otras lecturas,
  directorios externos, `webfetch` y `websearch` requieren aprobación.
- El almacenamiento de medios tiene un tope global de 512 MB. `turn_commit`
  deduplica reintentos de la misma sesión y cargas idénticas dentro de una
  ventana de cinco minutos; usá `clientTurnId` para reintentos más largos o HTTP
  sin estado.
- Los errores de base de datos se sanitizan antes de registrarse; no se registra
  la prosa de la campaña.
- Reportá vulnerabilidades de forma privada según
  [SECURITY.md](../../SECURITY.md); no abras un issue público por una
  vulnerabilidad sin corregir.

## Scripts

| Comando                        | Propósito                                                   |
| ------------------------------ | ----------------------------------------------------------- |
| `pnpm dev`                     | API web + UI Vite                                           |
| `pnpm build`                   | Build de UI, MCP y servidor web                             |
| `pnpm start:mcp`               | Ejecuta el MCP stdio desde `packages/mcp/dist`              |
| `pnpm start:web`               | Ejecuta web/HTTP MCP desde `packages/web/dist`              |
| `pnpm db:generate`             | Genera una migración de Drizzle                             |
| `pnpm db:migrate`              | Aplica migraciones                                          |
| `pnpm seed:demo`               | Campaña de demostración                                     |
| `pnpm media:prune`             | Elimina medios viejos sin referencias                       |
| `pnpm opencode:install`        | Simula el instalador del agente Roleplay; `--apply` escribe |
| `pnpm test`                    | Suites Vitest y tests del instalador                        |
| `pnpm test:e2e`                | Pruebas Playwright (requiere demo y API)                    |
| `pnpm lint` / `pnpm typecheck` | Controles de calidad                                        |
| `pnpm check`                   | formato + lint + typecheck + test + build                   |

## Arquitectura

```text
opencode / clientes MCP                     navegador
   │ stdio          │ HTTP /mcp              │
   ▼                ▼                        ▼
roleplay-mcp     roleplay-web ───────────────┘
                     ├── /api (+ OpenAPI/Scalar)
                     ├── /media
                     └── SPA React
   └────────┬────────┘
            ▼
      @roleplay/core
      ├── Drizzle → PostgreSQL
      └── almacén de medios → data/media
```

- `packages/contracts` — esquemas zod y tipos compartidos.
- `packages/core` — base de datos, servicios, resolvers, pipeline de medios.
- `packages/mcp` — herramientas MCP, prompts e instrucciones del servidor.
- `packages/web` — API Hono, OpenAPI, rutas de medios, HTTP MCP y UI estática.
- `packages/ui` — códice React 19 + Vite + Tailwind.

Más detalles: [docs/architecture.md](../../docs/architecture.md).

## Documentación

- [Arquitectura](../../docs/architecture.md)
- [Herramientas MCP](../../docs/mcp-tools.md)
- [Importar campañas](../../docs/importing.md)
- [Temas](../../docs/theming.md)
- [API HTTP](../../docs/api.md)
- [Operación](../../docs/operations.md)
- [Agente Roleplay para OpenCode](../../docs/opencode-agent.md)
- [Plugin de OpenCode](../../docs/opencode-plugin.md)
- [ADRs](../../docs/adr/)
- [Changelog](../../CHANGELOG.md)
- [Contribución](../../CONTRIBUTING.md)
- [Código de Conducta](../../CODE_OF_CONDUCT.md)
- [Seguridad](../../SECURITY.md)
- [Traducciones](../README.md)
- [Instrucciones para agentes](../../AGENTS.md)
- OpenAPI: `/api/openapi.json` · docs: `/api/docs`

## Contribución

Las contribuciones son bienvenidas. Leé [CONTRIBUTING.md](../../CONTRIBUTING.md),
seguí el [Código de Conducta](../../CODE_OF_CONDUCT.md) y reportá
vulnerabilidades de forma privada según [SECURITY.md](../../SECURITY.md). Las
traducciones de documentación viven en [`translations/`](../README.md); el inglés
es la versión canónica. Los agentes de código deben leer
[AGENTS.md](../../AGENTS.md).

## Licencia

MIT © 2026 Haziel Magallanes. Ver [LICENSE](../../LICENSE).

## Estado

Build inicial funcional: memoria de campaña, herramientas MCP, facciones, medios,
códice web, i18n y temas. La autenticación multijugador, el push en tiempo real y
la importación/exportación en bundle son trabajo futuro.
