# Modelo de datos

Propuesta de evolución, separada del esquema actual: [A database model for reliable Vita actions](database-model-proposal.md).

Cada fila de negocio lleva `usuario_id` referenciando `auth.users` directo, con RLS `usuario_id = auth.uid()` (o `id = auth.uid()` en `perfiles`) para el dueño. Además, desde `021` un cuidador con vínculo aceptado lee (cualquier rol) y escribe (rol `editar`) los datos de la persona que cuida — ver la sección Familia.

## `perfiles`

1:1 con `auth.users`. Fila creada en `src/app/auth/callback/route.ts` en el primer login (`upsert` con `ignoreDuplicates: true` — solo completa nombre/avatar la primera vez, nunca pisa una edición posterior del usuario en re-logins).

| columna | tipo | notas |
|---|---|---|
| id | uuid PK | = auth.users.id |
| nombre | text | |
| avatar_url | text | |
| created_at | timestamptz | |
| fecha_nacimiento | date | opcional, editable en Resumen de salud |
| edad_rango | text | grueso, sembrado por la encuesta de onboarding; redundante en cuanto se carga `fecha_nacimiento` |
| genero | text | |
| grupo_sanguineo | text | |
| altura_cm | numeric | |
| peso_kg | numeric | |
| condiciones | jsonb | array de `{label, tipo: 'permanente'\|'temporal', desde}` |
| alergias | text[] | |
| obra_social | text | |
| numero_afiliado | text | |
| contacto_emergencia_nombre | text | |
| contacto_emergencia_telefono | text | |
| onboarding_completado_at | timestamptz | gatea si `/app/*` redirige a `/onboarding/nombre` |
| apellido | text | `025_perfil_campos.sql` (aplicada 2026-10-22) — "Apellido" de Editar perfil, máx. 80 |
| telefono | text | `025` — "Teléfono" de Editar perfil, máx. 40 |
| contacto_emergencia_relacion | text | `025` — "Es tu…" (Hermana, Pareja, Mamá…), máx. 40 |
| color | text | `021_familia.sql` — clave de paleta (`teal`/`violeta`/`ambar`/`rosa`/`azul`, check), la UI la mapea a tokens `--persona-<clave>` (`lib/familia/colores.ts`). null = color por defecto |
| mediciones_en_casa | text | `031_mediciones_en_casa.sql` (escrita, no aplicada) — respuesta del onboarding a "¿te medís la presión o el azúcar en casa?": `presion`/`glucemia`/`ambas`/`ninguna` (check); null = no respondió. No son mediciones (esas viven en `mediciones`). El trigger de 021 no la restringe: un Admin la escribe en un perfil gestionado |

**Familia (021)**: además de las policies `_self`, `perfiles_select_cuidador` (`es_cuidador_de(id)`, cualquier rol) y `perfiles_update_cuidador` (`puede_editar_de(id)`). Sin policy de INSERT para el cuidador (un perfil ajeno nace solo desde el admin client — perfil gestionado — o en el login de su dueño), por eso `lib/perfil/nucleo.ts` hace update-primero y upsert solo como fallback. El trigger `perfiles_proteger_columnas_ajenas` rechaza (`columna_no_editable_por_cuidador`) que alguien que no es el dueño cambie `id`/`uso_app`/`onboarding_completado_at`/`avatar_url`/`created_at`; service_role no se restringe.

## `medicamentos`

| columna | tipo | notas |
|---|---|---|
| id | uuid PK | |
| usuario_id | uuid | references auth.users |
| nombre | text | |
| dosis | text | opcional |
| unidad | text | default 'mg' |
| hora_programada | text | "HH:MM" |
| momento_dia | text | check: mañana / mediodia / tarde / noche. Se deriva de la hora (`momentoDelDia`): mañana 07–12, mediodía 12–14, tarde 14–20, noche 20–07 |
| condicion | text | opcional, legacy — no se pide en el form actual |
| dias_recurrentes | text[] | días de la semana; vacío = todos los días. No se pide en el form actual (default `[]`), sigue disponible vía chat |
| frecuencia | text | descriptiva ("1 vez al día"...) — no gobierna el scheduling real |
| con_comida | text | check: antes / con / despues / no-importa. Legacy: desde la 031 se escribe derivada de `indicacion` (ayunas y antes-* -> antes) |
| indicacion | text | `031_mediciones_en_casa.sql` (escrita, no aplicada) — clave del catálogo `lib/medicamentos/comidas.ts` (check: ayunas, antes/con/despues-desayuno, -almuerzo, -merienda, -cena, antes-dormir); null = sin indicación. Observación guardada tal cual se eligió: la hora manda y la clave nunca se re-deduce ni se resetea al mover la hora. La app reintenta sin la columna si no existe; las filas viejas se muestran por `con_comida` |
| duracion | text | label libre ("7 días" / "Indefinido"...) |
| notas | text | |

El form "Agregar medicamento" permite elegir varios momentos del día a la vez — al guardar se inserta **una fila por momento** (mismo dato compartido, hora default por momento vía `HORA_POR_MOMENTO` en `lib/medicamentos/tipos.ts`).

Columnas agregadas por la migración 066 (`066_medicamentos_intervalo.sql`, escrita, NO aplicada): `intervalo_cantidad int` (1 a 365) e `intervalo_unidad text` (`dias` / `semanas` / `meses`) para remedios "cada cierto tiempo" (ej. cada 2 meses). Van juntas y exigen `fecha_inicio` (la primera toma); con intervalo, `dias_recurrentes` no se usa. Qué día toca lo decide una sola regla: `medicamento_toca_en()` en SQL y `tocaEnFecha` (`lib/medicamentos/frecuencia.ts`) en TS. La 066 también recrea `resumen_profesional`. Sin la 066, guardar un remedio con intervalo avisa que no se pudo.

Columna agregada por la migración 014 (aplicada 2026-10-11): `inventario_id uuid null references inventario_pastillas(id) on delete set null` — el stock compartido por todas las filas del mismo medicamento (ver `inventario_pastillas`).

Columnas agregadas por la migración 023 (`023_rutina_detalles.sql`, aplicada 2026-10-22): `indicado_por text null` ("Indicado por…" en la hoja de detalle de la Rutina) y `fecha_inicio date null` ("Desde"; si es null se usa `created_at`). La UI oculta ambos datos mientras no existan.

## `inventario_pastillas`

Stock de pastillas por medicamento (migración 014, aplicada 2026-10-11). Una fila por medicamento real (usuario + nombre + dosis), compartida por todas sus filas de `medicamentos` vía `medicamentos.inventario_id`.

| columna | tipo | notas |
|---|---|---|
| id | uuid PK | |
| usuario_id | uuid | references auth.users, on delete cascade |
| nombre | text | |
| dosis | text | opcional |
| stock | int | check >= 0 |
| pastillas_por_toma | int | default 1, check > 0 |
| umbral_alerta | int | default 5, check >= 0 — "poco stock" = `stock < umbral_alerta` |
| updated_at / created_at | timestamptz | |

Índice único `idx_inventario_unico` sobre `(usuario_id, lower(btrim(nombre)), lower(btrim(coalesce(dosis, ''))))`.

**RLS**: `inventario_pastillas_all_self` (dueño, CRUD) + `inventario_pastillas_select_cuidador` (cuidador con vínculo `aceptado`, solo `select`).

**RPC** `ajustar_stock_pastillas(p_inventario_id uuid, p_direccion int) returns int` — `security definer`, mueve UNA toma: `stock = greatest(0, stock + p_direccion * pastillas_por_toma)` atómico; `p_direccion` solo acepta -1/+1 (el cliente nunca manda una cantidad libre); solo actúa si `auth.uid()` es el dueño o un cuidador `aceptado` del dueño (si no, devuelve null sin tocar nada). Es la única vía de escritura de stock del cuidador. `execute` revocado a `public`/`anon`.

## `medicamentos_tomas`

Adherencia — una fila por medicamento+fecha. Sin cambios respecto al pase anterior (booleano `tomado` alcanza; este diseño no tiene concepto de "sin confirmar"/alerta a un contacto).

| columna | tipo | notas |
|---|---|---|
| id | uuid PK | |
| medicamento_id | uuid | references medicamentos, on delete cascade |
| usuario_id | uuid | references auth.users |
| fecha | date | |
| tomado | boolean | |
| tomado_en | timestamptz | null si no se tomó |
| omitida_at | timestamptz | "No la tomé" del modo simple (057, solo con `tomado = false`); el modo simple deja de pedirla, no hay aviso ni alerta al cuidador y el resumen de la noche la lista aparte |

unique `(medicamento_id, fecha)`. Desde la migración 032 `fecha` es la fecha de pared **AR** de la dosis (antes: fecha UTC del momento de marcar); la 032 migra las filas existentes y borra las de `tomado = false`.

## `turnos`

| columna | tipo | notas |
|---|---|---|
| id | uuid PK | |
| usuario_id | uuid | references auth.users |
| especialidad | text | |
| profesional | text | opcional |
| lugar | text | opcional |
| medicos | jsonb | opcional, `[{nombre, matricula}]` leídos por la IA, máx. 5 (067) |
| archivo_hash | text | opcional, sha256 del archivo para avisar "ya subiste este estudio" (067) |
| fecha | date | |
| hora | text | "HH:MM" |
| motivo | text | opcional |
| recordatorio | text | descriptivo ("1 día antes"...), sin notificación real detrás |
| acompanado | boolean | solo el flag, no notifica a nadie |
| notas | text | |
| created_at | timestamptz | |

Momento del día (para agrupar en la Rutina) se deriva de `hora` con `momentoDelDia()` (`lib/rutina/momento.ts`), no se guarda aparte. "Próximo"/pasado se deriva de `fecha`, sin columna de estado.

Columnas agregadas por la migración 023 (aplicada 2026-10-22): `direccion text null` (+ "Cómo llegar"), `telefono text null` (+ "Llamar al consultorio") y `llevar jsonb not null default '[]'` — checklist "Qué llevar" como `[{"t": "DNI", "ok": false}]` (máx. 30 ítems, `ok` = ya lo preparó). `lib/turnos/nucleo.ts` degrada (reintenta sin estas columnas) si la migración falta.

## `monitoreos`

Planes de "Nuevo monitoreo" (`053_monitoreos.sql`, escrita, NO aplicada). Una fila por métrica y persona (guardarla de nuevo la reemplaza; índice único `idx_monitoreos_unico`). Lo medido sigue en `mediciones`.

| columna | tipo | notas |
|---|---|---|
| id | uuid PK | |
| usuario_id | uuid | references auth.users, on delete cascade |
| tipo | text | los seis de `mediciones` o `otra` |
| nombre_otra / unidad_otra | text | solo `otra`; nombre obligatorio (<= 40), unidad opcional (<= 12) |
| horarios | jsonb | 1 a 4 `{hora, conComida, indicacion}` |
| dias_recurrentes | text[] | vacío = todos los días |
| fecha_fin | date | inclusive; null = sin fin |
| created_at / updated_at | timestamptz | |

RLS igual que `mediciones`. El cron `dosis-vencidas` manda "Hora de medir…" (`lib/notificaciones/medir.ts`, dedupe `medicion_hora`) salvo silencio nocturno o si ya se midió. Si la persona no tiene avisos activos en ningún celular (`push_suscripciones`), también avisa a sus cuidadores Admin (`medicion_persona`). Una medición cuenta para un horario desde 60 min antes de él hasta 60 min antes del siguiente, o el punto medio si están a menos de 2 h (`tramosDeHoy`).

## `codigos_mail_invitacion`

Código de un solo uso a la casilla invitada (`054_invitacion_codigo.sql`, escrita, NO aplicada). Una fila por invitación; solo `service_role`, RLS sin policies. Guarda el HMAC, nunca el código. 10 min, 5 intentos por código y 1 envío por minuto por invitación (`guardar_codigo_mail_invitacion`, `verificar_codigo_mail_invitacion`, `consumir_codigo_mail_invitacion`). Los topes por MAIL, sumando todas sus invitaciones, viven en `limites_mail_invitacion` (solo `service_role`, eventos `envio`/`fallo`, retención 1 día): máx. 5 envíos y 10 verificaciones fallidas por hora; reenviar no los reinicia y, pasado el tope de fallos, se rechaza con el mismo error genérico hasta que corra la ventana. El código se consume recién con la sesión abierta (si otro pedido lo consumió antes, se cierra la sesión). La 054 también agrega `vinculos_cuidador.invitado_por` y usa `codigo` en las invitaciones por mail (con `elder_id` presente).

## `mediciones`

"Monitoreo activo" de Mi Salud (`022_mediciones.sql`, aplicada 2026-10-22). Una fila = una medición puntual.

| columna | tipo | notas |
|---|---|---|
| id | uuid PK | |
| usuario_id | uuid | references auth.users, on delete cascade |
| tipo | text | `presion`, `glucemia`, `peso`, `pulso`, `saturacion`, `temperatura` (check) |
| valor | numeric | presión: sistólica (mmHg); glucemia mg/dL; peso kg; pulso lpm; saturación %; temperatura °C |
| valor_secundario | numeric | solo `presion`: diastólica (obligatoria y menor que `valor`); null en el resto |
| pulso | numeric | solo `presion`, opcional (lpm) |
| contexto | text | solo `glucemia`, opcional: `ayunas`, `despues_comer`, `otro` |
| medido_at | timestamptz | default `now()`; el momento del día se deriva de la hora AR, sin columna |
| notas | text | opcional, máx. 500 caracteres |
| created_at | timestamptz | |
| nombre_otra / unidad_otra | text | 053: solo tipo `otra`, que no tiene rango de plausibilidad propio (`abs(valor) <= 1000000`) |

Los CHECK por tipo (`mediciones_valor_rango`, etc.) son de **plausibilidad** (descartan errores de tipeo), no rangos clínicos. Índice `(usuario_id, tipo, medido_at desc)`. Los rangos de referencia que muestra la UI (`lib/mediciones/tipos.ts`) viven en código, son orientativos y no se guardan.

**RLS**: dueño `all` (`mediciones_all_self`); cuidador con vínculo aceptado `select` vía `es_cuidador_de(usuario_id)`; insert/update/delete vía `puede_editar_de(usuario_id)` (rol `editar`). Tests: `supabase/tests/mediciones.sql`.

## `recetas`

"Nueva receta · retirar en farmacia" de Rutina → Próximos (`023_rutina_detalles.sql`, aplicada 2026-10-22).

| columna | tipo | notas |
|---|---|---|
| id | uuid PK | |
| usuario_id | uuid | references auth.users, on delete cascade |
| nombre | text | 1–120 caracteres (medicamento) |
| detalle | text | opcional, máx. 200 |
| fecha | date | día en que hay que retirarla |
| retirada | boolean | default false |
| created_at | timestamptz | |

**RLS**: igual que `mediciones` (dueño `all`; cuidador `select` con `es_cuidador_de`; escritura con `puede_editar_de`). Hoy la UI solo las **lista** (no hay pantalla de alta; ver pendientes en el reporte del paquete 2). Tests: `supabase/tests/rutina-detalles.sql`.

## `consultas` / `vacunas`

Filas del feed "Registros" de Mi Salud (`024_consultas_vacunas.sql`, aplicada 2026-10-22). La UI solo las **lista** (el diseño no tiene pantalla de alta; las puede cargar vita desde el chat más adelante).

| tabla | columnas |
|---|---|
| `consultas` | id, usuario_id (auth.users, cascade), fecha date, especialidad (1–120), profesional?, lugar?, resumen? (máx. 500), origen (`manual` \| `vita`), created_at |
| `vacunas` | id, usuario_id, nombre (1–120), fecha date, dosis?, lugar?, origen (`manual` \| `vita`), created_at |

`origen` alimenta la etiqueta MANUAL / VITA del feed (estudios = MANUAL, mediciones = VITA; ver `lib/registros/nucleo.ts`). **RLS**: igual que `mediciones`. Tests: `supabase/tests/consultas-vacunas.sql`.

`estudios.valores` (jsonb libre, sin migración) admite por valor, además de `{nombre, valor}`: `unidad`, `rango_min`, `rango_max`, `rango_texto` y `estado` (`normal` \| `alto` \| `bajo`), solo si la extracción por IA los leyó del documento; los estudios viejos sin esos campos se siguen mostrando.

**Migración 026 (`026_estudios_lugar.sql`, aplicada 2026-10-22)**: `estudios.lugar text` — lugar del estudio, que el usuario confirma en el paso de revisión del alta (nombre / fecha / lugar). Sin la migración el estudio se guarda igual y el campo "Lugar" no se muestra. Tests: `supabase/tests/estudios-lugar.sql`.

**Migración 067 (`067_estudios_medicos_y_huella.sql`, escrita, NO aplicada)**: `estudios.medicos jsonb` (médicos que firman o piden el estudio, con matrícula como está impresa) y `estudios.archivo_hash text` + índice parcial `(usuario_id, archivo_hash)`. La subida calcula el sha256 y, si la persona ya tiene ese archivo, avisa antes de subir y leer (sin gastar IA ni cupo). Sin la migración el estudio se guarda igual, sin médicos ni huella, y no hay aviso por archivo igual (el aviso por "mismo estudio", misma fecha y nombre base o resultados en común, no la necesita).

## `sesiones_chat` / `mensajes_chat`

Historial de chat con vita — sin cambios respecto al pase anterior. Ver `003_chat_historial.sql`.

## `acciones_agente`

Reintentos del chat sin duplicar escrituras (migración 030, escrita, pendiente de aplicar; sin ella el chat funciona igual, solo sin la protección). Cada mensaje lleva un `pedido_id` generado por la app; antes de ejecutar una tool que escribe, `/api/chat` reclama una fila con el cliente de sesión. La clave es `<destinoId>~<tool>:<campos normalizados>` (persona destino, tool y solo los campos que identifican la acción —dosis, días, hora HH:MM, lugar...—, sin tildes/mayúsculas; no el input entero, que el modelo puede reformular). Si ya existe, no se re-ejecuta y se devuelve el `resultado` guardado al modelo; un claim sin resultado de más de 2 min se considera huérfano y se vuelve a reclamar. En un reintento cuyo primer intento ya guardó la respuesta de vita, el servidor la devuelve sin volver a correr el modelo. Escribir en OTRA persona exige confirmación hecha cumplir por el servidor (si la tabla no existe se falla cerrado: no se ejecuta nada en otra persona; sobre uno mismo se degrada a ejecutar como antes). Sin confirmación se guarda una fila `pendiente:<clave>` (bajo el pedido actual) con la acción exacta en `resultado = {pendiente: {tool, input, destinoId, persona}}`; el id de esa fila viaja en los botones. Se ejecuta (con el input GUARDADO) solo si el mensaje ACTUAL es un sí explícito (`clasificarRespuesta`: cualquier negación, "claro que no", "mejor no", "dale pero no", lo rechaza) y existe una pendiente de OTRO pedido de menos de 5 min con la misma clave, que se consume y deja un marcador `confirmada:<clave>`. Para `mark_taken`, `mark_all_taken`, `delete_schedule` y `update_schedule` (estas dos SIEMPRE piden confirmación, también sobre datos propios) la confirmación está ATADA: hace falta el id de la pendiente en el botón (`confirmacionId`), o un "sí" tipeado mientras sea la única pendiente vigente del usuario; un "sí" genérico no ejecuta otra acción. Si el modelo escribe sin `persona_id` y el mensaje nombra a un familiar (o hay un perfil abierto), se guarda una pendiente por candidato y se piden botones "Para X" / "Para mí" / "Cancelar" (un toque en "Para X" completa en una sola ronda). Un "no" en el mensaje actual borra TODAS las pendientes del usuario antes de llamar al modelo. **Borrar / cambiar un horario** (migración 033, solo agrega un índice parcial `idx_acciones_agente_pendientes`; sin columnas nuevas, el UPDATE sigue limitado a `resultado`): la tool resuelve ANTES la fila exacta (no encontrada / varias horas -> pregunta cuál, nunca elige la primera) y la pendiente guarda `objetivo = {medicamentoId, snapshot, texto, cambios}` dentro de `resultado.pendiente`. Botones Confirmar/Cancelar; **Confirmar** (`confirmacionId`) se resuelve SIN llamar al modelo (`confirmarSinModelo`) reusando el mismo consumo atómico, la ventana de 5 min y el alcance por sesión; al ejecutar se relee el permiso sobre el destino y que la fila siga igual al snapshot, y se opera por id. **Retención**: el cron `dosis-vencidas` borra las filas de más de 48 h (datos de salud, también de terceros). El UPDATE está limitado por column grant a `resultado`. Si un reintento repite una respuesta ya guardada, también se re-emiten las tarjetas de las escrituras de ese pedido. Tests: `supabase/tests/acciones-agente.sql` y `supabase/tests/confirmaciones-agente.sql`.

| Columna | Tipo | Notas |
|---|---|---|
| `id` | uuid PK | |
| `usuario_id` | uuid FK `auth.users` on delete cascade | dueño |
| `pedido_id` | uuid not null | el del mensaje del usuario |
| `clave` | text not null | `destinoId~tool:campos normalizados`; o `pendiente:<esa clave>` / `confirmada:<esa clave>` (filas de confirmación) |
| `resultado` | jsonb | `{contenido, accionUI}`; null mientras se ejecuta. En `pendiente:`/`confirmada:` guarda `{pendiente: {tool, input, destinoId, persona}}` |
| `created_at` | timestamptz | índice para la purga de 48 h |

`unique (usuario_id, pedido_id, clave)`. RLS owner-only (select/insert/update/delete propios); UPDATE solo de la columna `resultado`. `mensajes_chat` no cambia: en un reintento el servidor no reinserta el mensaje si ya es el último del usuario en la sesión.

## `registros_chat`

Un registro por respuesta del chat con vita, para medir costo, velocidad y fallas (migración 034, escrita, NO aplicada; sin ella el chat funciona igual: el insert es best-effort y tolera la tabla ausente). **No guarda texto de mensajes, ni inputs/outputs de tools, ni datos de salud, ni mensajes de error crudos**: solo latencia total y al primer token, vueltas del modelo, NOMBRES de tools, cuántas fueron de escritura, tokens (entrada, salida, cache lectura/escritura), `resultado` (`ok`/`error`/`limite`/`confirmacion`/`cancelacion`/`replay`), un `error_codigo` corto, `version_prompt` (12 hex del sha256 de la plantilla estática del system prompt + tools + modelo; el contexto por request no entra) y `modelo`. RLS habilitada SIN policies (solo `service_role`, como `uso_ia_diario`): la fila la escribe `registrarRespuestaChat` con el cliente admin vía `after()` cuando el stream ya cerró, con el `usuario_id` de la sesión. `sesion_id`/`pedido_id` son uuid sueltos (sin FK). **Retención**: el cron `dosis-vencidas` borra las filas de más de 90 días (degrada si la tabla no existe). Consultas de resumen (solo lectura): `supabase/queries/registros-chat-resumen.sql`.

| Columna | Tipo | Notas |
|---|---|---|
| `id` | uuid PK | |
| `usuario_id` | uuid FK `auth.users` on delete cascade | |
| `pedido_id`, `sesion_id` | uuid | sin FK |
| `created_at` | timestamptz | índices por fecha y por (usuario, fecha) |
| `version_prompt`, `modelo` | text not null | |
| `latencia_ms`, `latencia_primer_token_ms` | int | el segundo es null si no streameó texto |
| `vueltas_modelo`, `escrituras` | int | |
| `tools` | text[] | solo nombres |
| `tokens_entrada`, `tokens_salida`, `tokens_cache_lectura`, `tokens_cache_escritura` | int | |
| `resultado` | text check | ver arriba |
| `error_codigo` | text | p. ej. `anthropic_529`, `timeout`, `tiempo`, `confirmacion_vencida` |

## `limites_pedidos`

Tope de PEDIDOS (no de tokens: eso es `uso_ia_diario`, 013) a los endpoints que gastan plata, para frenar abuso (migración 035, escrita, NO aplicada; sin ella el límite no corre: **falla abierto**, el límite diario de tokens sigue protegiendo el costo). Una fila por `(clave, ventana_inicio)`; `clave` = `<endpoint>:<u|ip>:<id>:<min|dia>` donde `id` es el usuario o el HMAC de la IP (`hashIp`, el mismo secreto que `intentos_codigo`; **nunca la IP cruda**) y `ventana_inicio` el comienzo de la ventana fija (minuto UTC o día calendario de Argentina). `contar_pedido(p_clave, p_ventana_inicio)` (security definer, ejecutable solo por `service_role`) crea la fila en 1 o suma 1 en una sola sentencia y devuelve la cuenta. RLS habilitada SIN policies. Topes (constantes en `lib/limites/logica.ts`): chat 15/min y 300/día por usuario y 60/min por IP; voz 30/min por usuario. Sin IP conocida no hay límite por IP. Las ventanas de minuto se cuentan primero y la diaria solo si pasaron. Se pasa del tope -> 429 con `Retry-After` (salvo un mensaje de emergencia en el chat, que igual recibe los teléfonos). **Retención**: el cron `dosis-vencidas` borra las filas con `ventana_inicio` de más de 2 días. Tests: `supabase/tests/limite-pedidos.sql`.

| Columna | Tipo | Notas |
|---|---|---|
| `clave` | text | parte de la PK |
| `ventana_inicio` | timestamptz | parte de la PK |
| `cuenta` | int not null default 0 | |

## `enlaces_profesional`

Links temporales de solo lectura para mostrarle un resumen de salud a un profesional (`/p/{token}`, sin login). **Migración 015 aplicada 2026-10-11** (psql + registro en `schema_migrations`; `supabase/tests/enlaces-profesional.sql` 17/17 PASS).

| Columna | Tipo | Notas |
|---|---|---|
| `id` | uuid PK | |
| `usuario_id` | uuid FK `auth.users` on delete cascade | dueño |
| `token_hash` | text unique not null | sha256 hex del token; el token crudo (32 bytes base64url) se muestra una vez y nunca se guarda |
| `etiqueta` | text null | ej. "Dra. Pérez", solo la ve el dueño |
| `expira_at` | timestamptz not null | 24 h / 7 d / 30 d |
| `revocado_at` | timestamptz null | |
| `created_at` | timestamptz | |
| `ultimo_acceso_at` | timestamptz null | |
| `accesos` | int default 0 | |

**RLS**: `enlaces_profesional_all_self` (dueño, CRUD). Sin ninguna otra policy; `anon` sin privilegios de tabla.

**RPC `resumen_profesional(p_token text) returns jsonb`** (`security definer`, grant a `anon` y `authenticated`): hashea el token en SQL (`sha256()` nativo), y si el link existe, no está revocado ni vencido, suma `accesos`/`ultimo_acceso_at` y devuelve el resumen (paciente con nombre de pila, condiciones, alergias, medicamentos con stock restante, adherencia de 14 días, próximos 5 turnos, 5 estudios recientes sin paths, contacto de emergencia). Si no, devuelve `null` sin distinguir el motivo. Nunca incluye email, chat, cuidadores, ids ni paths de archivos. Tests: `supabase/tests/enlaces-profesional.sql`.

## `estudios`

Estudios médicos cargados por foto (cámara o galería), con extracción automática por IA. Ver `007_estudios.sql`.

| columna | tipo | notas |
|---|---|---|
| id | uuid PK | |
| usuario_id | uuid | references auth.users |
| tipo | text | ej. "Análisis de sangre completo" — null si la extracción falló |
| fecha | date | solo si la IA la vio en la imagen, y solo si es una fecha válida (`fechaValidaOnull` en `lib/estudios/nucleo.ts`) |
| resumen | text | 1-2 oraciones generadas por la IA |
| valores | jsonb | array de `{nombre, valor}` |
| archivo_path | text | path dentro del bucket `estudios` |
| archivo_tipo | text | mime type real del archivo subido |
| estado | text | check: listo / error — 'error' si la extracción falló, la foto se guarda igual |
| created_at | timestamptz | |

**Storage**: bucket privado `estudios`, path `{usuario_id}/{uuid}.{ext}`. 3 policies de `storage.objects` (select/insert/delete) que exigen `(storage.foldername(name))[1] = auth.uid()::text` — mismo patrón que los buckets privados de NutrIA. La app nunca arma una URL a mano — siempre genera una signed URL de corta duración (`lib/estudios/nucleo.ts#listar`, 1 hora) para mostrar la foto.

## `vinculos_cuidador`

Vínculo entre un elder (dueño de los datos) y un cuidador. Ver `008_cuidadores.sql`; roles y permisos de escritura desde `021` (sección Familia).

| columna | tipo | notas |
|---|---|---|
| id | uuid PK | |
| elder_id | uuid | references auth.users — dueño de los datos |
| cuidador_id | uuid | references auth.users, nullable — null hasta que el cuidador reclama la invitación |
| email_invitado | text | email al que se invitó; el claim compara contra `auth.users.email` del que reclama (case-insensitive) |
| token | text | único, generado con `gen_random_bytes(24)`, single-use |
| estado | text | check: pendiente / aceptado / revocado |
| expira_at | timestamptz | default `now() + 7 days` |
| aceptado_at | timestamptz | null hasta el claim |
| created_at | timestamptz | |

unique parcial `(elder_id, cuidador_id) where cuidador_id is not null` — evita vínculos duplicados una vez reclamados; antes del claim (`cuidador_id is null`) no aplica, así que reinvitar reemplaza el token de la fila pendiente existente en vez de crear una nueva.

**RLS**: `vinculos_all_elder` (el elder tiene CRUD sobre sus propios vínculos, pero el `with check` bloquea que un update directo deje la fila en `estado='aceptado'` — esa transición solo puede ocurrir dentro de la RPC `security definer`, que ignora esta policy por completo) + `vinculos_select_cuidador` (el cuidador ya vinculado puede ver sus propios vínculos). No existe policy de insert/update/delete para el cuidador — la única vía de escritura de su lado es la RPC `reclamar_invitacion_cuidador`.

**RLS aditiva sobre datos del elder** (coexiste con `medicamentos_all_self` / `medicamentos_tomas_all_self`, no las reemplaza — Postgres evalúa todas las policies del mismo comando con OR): `medicamentos_select_cuidador` y `medicamentos_tomas_select_cuidador` — el cuidador con vínculo `estado = 'aceptado'` puede leer (`select` únicamente) los `medicamentos`/`medicamentos_tomas` del elder vinculado. (Antes de 021: solo select y sin policy en `perfiles`. Desde 021 estas policies se reemplazaron por las de la sección Familia.)

**RPCs** (`security definer`, `search_path` fijado, `execute` revocado de `public`/`anon` y otorgado solo a `authenticated`):
- `reclamar_invitacion_cuidador(p_token text) returns table (elder_id uuid, nombre text)` — nunca recibe `cuidador_id` como parámetro, siempre usa `auth.uid()` internamente. Valida token existente + `estado = 'pendiente'`, no expirado, y `email_invitado` coincide (case-insensitive) con el email de la cuenta autenticada; si pasa, marca `cuidador_id = auth.uid()`, `estado = 'aceptado'`, `aceptado_at = now()`.
- `listar_elders_vinculados() returns table (elder_id uuid, nombre text)` — elders con vínculo aceptado hacia el cuidador autenticado; única fuente de "nombre del elder" para el cuidador.

### Familia (`021_familia.sql`)

Columnas nuevas: `rol text not null default 'editar'` (check `editar`/`ver` — qué puede hacer el CUIDADOR; lo decide la persona cuidada) y `relacion text` (libre, "Mamá"). Los vínculos existentes quedaron `editar` (= comportamiento previo).

Helpers `security definer stable` (search_path fijado, solo `authenticated`): `es_cuidador_de(p_elder)` (vínculo aceptado de `auth.uid()` hacia `p_elder`) y `puede_editar_de(p_elder)` (ídem + `rol = 'editar'`). Ambos ignoran explícitamente una fila autovinculada (016).

RLS del cuidador (aditiva; las `_all_self` no se tocan; las de cuidador de 008/010/014 se reemplazaron porque no distinguían rol): lectura con `es_cuidador_de`, escritura con `puede_editar_de` en `medicamentos` (select/insert/update/delete), `medicamentos_tomas` (select/insert/update/delete), `turnos` (select/insert/update/delete), `inventario_pastillas` (select/insert/update/delete; `ajustar_stock_pastillas` ahora exige `editar` al cuidador), `estudios` (select/insert/delete) + `storage.objects` del bucket `estudios` bajo `{elder_id}/` (select/insert/delete), `perfiles` (ver arriba), `preferencias_avisos` (select/insert/update). `codigos_acceso_insert_cuidador` ahora exige `editar` (un código de acceso abre sesión COMO esa persona).

RPCs nuevas (`returns table` con columnas calificadas): `listar_familia()` (personas que cuido: vínculo, nombre, color, rol, relación, `conectado` = `auth.users.last_sign_in_at is not null`), `listar_mis_cuidadores()` (quién me cuida, con nombre y rol), `cambiar_rol_cuidador(p_vinculo_id, p_rol)` (solo la persona cuidada; `vinculos_all_elder` bloquea el update directo de una fila aceptada), `dejar_de_cuidar(p_vinculo_id)` (el cuidador revoca su propio vínculo aceptado).

**Perfil gestionado** (persona sin celular): cuenta real de `auth.users` con email placeholder `gestionado-<uuid>@usuarios.soyvita.com.ar`, creada por `crearPerfilGestionado` (`lib/familia/nucleo.ts`, admin client) junto con su `perfiles` y un vínculo ya `aceptado` con `rol = 'editar'`. Más adelante entra desde su celular con un código de `codigos_acceso`. Reemplaza `perfiles_pendientes` para flujos nuevos (el camino viejo sigue funcionando): el onboarding conversacional (`/onboarding/conversar`) crea a la persona a cargo así desde que se confirman relación, nombre y edad, y le guarda condiciones, alergias, remedios, turno y `mediciones_en_casa` directo en su perfil (con el rol `editar` del vínculo). Ya no crea borradores.

### Cuidadores de una persona (`027_cuidadores_de_persona.sql`)

Hasta 021 solo la persona cuidada veía a sus cuidadores y solo ella cambiaba permisos o los revocaba; un cuidador no veía a los demás porque la RLS de `vinculos_cuidador` solo le muestra sus propias filas. 027 agrega RPCs `security definer` (search_path fijado, solo `authenticated`, columnas calificadas) con estas reglas:

- **Ver** la lista: la propia persona o un cuidador `aceptado` de ella. Cualquier otro recibe vacío.
- **Gestionar** (invitar, cambiar permiso, quitar): la propia persona, o un cuidador con `rol = 'editar'` (Admin) **solo si la persona es un perfil gestionado** (`auth.users.raw_app_meta_data.tipo = 'perfil_gestionado'`; app_metadata y no user_metadata, porque el cliente puede reescribir user_metadata). Sobre una persona con cuenta propia decide únicamente ella. Nadie cambia su propio permiso ni se quita a sí mismo por estas RPCs (para salir está `dejar_de_cuidar`).

Columna nueva: `vinculos_cuidador.nombre_invitado text` (cómo el invitador llama al invitado; se muestra mientras la invitación está pendiente).

Funciones: `es_perfil_gestionado(p_id)`, `puede_gestionar_cuidadores(p_elder)`, `listar_cuidadores_de(p_elder)` (aceptados + invitaciones pendientes vigentes; devuelve `vinculo_id, cuidador_id, nombre, rol, relacion, estado, es_yo, puede_gestionar` y, solo a quien gestiona, `email`, `token` de la pendiente, `expira_at`, `aceptado_at`), `invitar_cuidador(p_elder, p_email, p_nombre, p_relacion, p_rol)` (crea o reemite la pendiente al mismo mail; valida email/rol; rechaza si ya la cuida ese mail; devuelve `vinculo_id, token, expira_at`), `cambiar_rol_cuidador(p_vinculo_id, p_rol)` (misma firma que 021, ahora con las reglas de arriba y también sobre pendientes) y `quitar_cuidador(p_vinculo_id)` (revoca un aceptado o cancela un pendiente de OTRA persona). Tests: `supabase/tests/cuidadores-de-persona.sql`.

Re-invitar a alguien quitado funciona: 027 recrea `idx_vinculo_unico` como `(elder_id, cuidador_id) where cuidador_id is not null and estado <> 'revocado'` (antes el vínculo revocado bloqueaba el claim), y agrega `idx_vinculo_invitacion_pendiente` (una sola invitación pendiente por persona y mail).

## `alertas_dosis`

Log + dedupe de alertas de dosis vencida (una fila por `(medicamento_id, fecha)` evita reenvíos del cron). Ver `008_cuidadores.sql`. Sin policies propias — RLS habilitada sin ninguna policy, solo accesible vía `service_role` (cron route `app/api/cron/dosis-vencidas`).

| columna | tipo | notas |
|---|---|---|
| id | uuid PK | |
| medicamento_id | uuid | references medicamentos, on delete cascade |
| fecha | date | |
| enviado_at | timestamptz | |
| destinatarios | int | cantidad de cuidadores notificados |
| estado | text | check: enviado / error |
| error | text | detalle si `estado = 'error'` |
| push_enviados | int | push entregados a cuidadores (017) |
| push_fallidos | int | push que fallaron por un motivo distinto de suscripción muerta (017) |

unique `(medicamento_id, fecha)`. Desde la 017 `fecha` es la fecha de pared **AR** de la dosis (no UTC), así una dosis sin tomar no vuelve a alertar al cruzar las 21:00 AR; `destinatarios` cuenta cuidadores.

## `push_suscripciones`

Una fila por navegador/dispositivo suscripto a Web Push. Ver `017_push_notificaciones.sql`.

| columna | tipo | notas |
|---|---|---|
| id | uuid PK | |
| usuario_id | uuid | references auth.users, on delete cascade |
| endpoint | text | único |
| p256dh, auth | text | claves de la suscripción |
| user_agent | text | |
| created_at, last_used_at | timestamptz | |

**RLS**: owner-only (`select`/`insert`/`update`/`delete` con `usuario_id = auth.uid()`). El upsert por `endpoint` pasa por la RPC `registrar_push_suscripcion(...)` (`security definer`, siempre `auth.uid()`) porque un navegador compartido puede cambiar de cuenta y la fila vieja es de otro usuario. Enviar a OTRO usuario requiere `service_role` (cron, y `recordarDosisAlElder` después de validar el vínculo).

## `push_tokens_nativos`

Una fila por token de FCM (app Android de Capacitor). Migración `065_push_tokens_nativos.sql` (**aplicada 2026-11-21**). Es el canal nativo de `enviarPush`, al lado de `push_suscripciones`.

| columna | tipo | notas |
|---|---|---|
| id | uuid PK | |
| usuario_id | uuid | references auth.users, on delete cascade; índice |
| token | text | único |
| plataforma | text | check `android` / `ios` |
| app_version | text | |
| created_at, last_used_at | timestamptz | |

**RLS**: owner-only (`select`/`insert`/`update`/`delete` con `usuario_id = auth.uid()`). El upsert por `token` pasa por la RPC `registrar_push_token_nativo(p_token, p_plataforma, p_app_version)` (`security definer`, siempre `auth.uid()`, `grant` solo a `authenticated`) porque un celular compartido puede cambiar de cuenta. Enviar a OTRO usuario requiere `service_role`, igual que `push_suscripciones`. Tests: `supabase/tests/push-nativo.sql`.

## `recordatorios_dosis`

"Recordarle" del cuidador al elder por una dosis pendiente. Sirve de rate-limit (1 por dosis cada 15 min) y de fuente del aviso dentro de la app. Ver `017_push_notificaciones.sql`.

| columna | tipo | notas |
|---|---|---|
| id | uuid PK | |
| medicamento_id | uuid | references medicamentos, on delete cascade |
| elder_id | uuid | references auth.users, on delete cascade |
| cuidador_id | uuid | references auth.users, on delete cascade |
| fecha | date | fecha de pared AR de la dosis |
| created_at | timestamptz | |

**RLS**: insert del cuidador solo con `cuidador_id = auth.uid()`, vínculo `aceptado` hacia ese elder y medicamento que pertenece al elder; select de los cuidadores vinculados al elder (rate-limit por dosis) y del propio elder.

## `avisos`

Feed del centro de notificaciones (`/app/avisos`): una fila por aviso entregado a un usuario (con o sin push). Ver `020_avisos.sql`.

| columna | tipo | notas |
|---|---|---|
| id | uuid PK | |
| usuario_id | uuid | destinatario; references auth.users, on delete cascade |
| tipo | text | `dosis`, `dosis_segundo`, `dosis_pospuesta`, `dosis_vencida_cuidador`, `dosis_resuelta_cuidador`, `recordatorio_familiar`, `turno_dia_antes`, `turno_2h`, `stock_bajo`, y (028) `resumen_dia_persona`, `turno_persona_dia_antes`, `stock_bajo_persona`, `persona_en_vita` |
| titulo, cuerpo | text | |
| url | text | ruta interna a abrir al tocar |
| datos | jsonb | |
| persona_id | uuid null | (028) persona cuidada a la que se refiere un aviso del feed de un cuidador; null = aviso propio. references auth.users, on delete cascade; índice `(usuario_id, persona_id, created_at desc)` |
| leido_at | timestamptz | null = sin leer |
| created_at | timestamptz | índice `(usuario_id, created_at desc)` |

**RLS**: select/update/delete owner-only; sin policy de insert (escribe solo `service_role`: cron y "Recordarle"). El único campo actualizable por el usuario es `leido_at` (column grant).

## `preferencias_avisos`

| columna | tipo | notas |
|---|---|---|
| usuario_id | uuid PK | references auth.users, on delete cascade; sin fila = defaults del código |
| silencio_desde, silencio_hasta | time | ambos null = sin silencio; pueden cruzar la medianoche (check: ambos o ninguno) |
| espera_cuidador_min | int | 30 / 60 / 120 (default 30); minutos antes de avisar al cuidador |
| recordatorio_dosis, aviso_turnos, stock_bajo | boolean | default true |
| pendiente_persona, resumen_dia, stock_persona | boolean | (028) como CUIDADOR: avisarme si la persona no confirma / resumen 21:00 / stock bajo de la persona (solo Admin). Default true |
| turnos_persona | boolean | (028) turno de la persona mañana. Default false |
| updated_at | timestamptz | |

**RLS**: owner-only (`for all`) + la 021 deja a un cuidador Admin editar la fila de la persona (la espera). Sin la 028 la app lee/escribe solo las columnas de la 020 y los avisos de familia quedan apagados.

## `posposiciones`

"En 15 min" del lado del servidor (acción del push, modo simple). Cuando `hasta` pasa y la dosis sigue sin tomarse, el cron vuelve a avisar.

| columna | tipo | notas |
|---|---|---|
| id | uuid PK | |
| medicamento_id | uuid | references medicamentos, on delete cascade |
| usuario_id | uuid | references auth.users, on delete cascade |
| fecha | date | fecha de pared AR de la dosis |
| hasta | timestamptz | |
| created_at | timestamptz | |

**RLS**: select/delete owner-only; insert exige `usuario_id = auth.uid()` y que el medicamento sea propio.

## `posposiciones_medicion` (064, escrita, NO aplicada)

"Posponer N minutos" de "Es hora de medirte…" en el modo simple. Cuando `hasta` pasa (hasta 45 min después) y ese horario del plan sigue sin anotarse, el cron `dosis-vencidas` vuelve a mandar "Hora de medir…" (`procesarMedicionesPospuestas`, dedupe `medicion_pospuesta` por id).

| columna | tipo | notas |
|---|---|---|
| id | uuid PK | |
| monitoreo_id | uuid | references monitoreos, on delete cascade |
| usuario_id | uuid | references auth.users, on delete cascade |
| fecha | date | fecha de pared AR |
| hora | text | "HH:MM" del horario del plan |
| hasta | timestamptz | |
| created_at | timestamptz | |

**RLS**: select/delete owner-only; insert exige `usuario_id = auth.uid()` y que el plan sea propio.

## `preferencias_modo_simple`

(029) Cómo ve la PERSONA su pantalla de modo simple (`/app/modo-simple`); la configura ella o un cuidador Admin desde `/app/familia/[id]/modo-simple`. Sin fila = defaults del código (`lib/modo-simple/tipos.ts`).

| columna | tipo | notas |
|---|---|---|
| usuario_id | uuid PK | la persona cuidada; references auth.users, on delete cascade |
| ver_turnos, ver_mediciones, charlar, ayuda | boolean | default true: tarjeta de turnos, mediciones, "Hablar con Vita", botón rojo Ayuda |
| voz, voz_lenta | boolean | default true / false: leerle los avisos y el botón Escuchar; voz más lenta (se aplica con `playbackRate`) |
| posponer, posponer_min | boolean, int | default true / 15; "Más tarde" on/off y 15/30/60 min (los minutos viajan a `posposiciones.hasta`) |
| llamar_nombre, llamar_telefono | text | a quién llama Ayuda; ambos null = su contacto de emergencia. Copia hecha por quien configura (ver el comentario de la migración) |
| updated_at | timestamptz | |

**RLS**: dueño `for all`; cuidador aceptado `select` (`es_cuidador_de`); `insert`/`update` con `puede_editar_de` (rol `editar`). Nadie borra. Tests: `supabase/tests/modo-simple-prefs.sql`.

## `envios_avisos`

Dedupe claim-before-send de los avisos programados: `unique (tipo, ref_id, fecha)` (`ref_id` = medicamento, turno, inventario o posposición según `tipo`; `fecha` = fecha AR). Columnas: `id`, `tipo`, `ref_id`, `fecha`, `usuario_id`, `created_at`. **RLS** habilitada sin policies: solo `service_role`. Los avisos de familia son por cuidador: su `ref_id` es un uuid determinista de (persona, cuidador[, turno/inventario]) y `tipo` es text libre (sin check). El cron borra claims de más de 7 días. `alertas_dosis` suma `resuelta_at` (cuándo se avisó al cuidador que el elder ya tomó).

## `codigos_acceso`

Código de re-ingreso de un solo uso (30 min desde el onboarding conversacional; `MINUTOS_VIGENCIA_CODIGO_ACCESO`) que el cuidador genera para la persona cuidada (cuenta creada por código, o cuenta de Google que cambió de celular). Solo se guarda el hash. Ver `019_codigos_acceso.sql`.

| columna | tipo | notas |
|---|---|---|
| id | uuid PK | |
| elder_id | uuid | references auth.users, on delete cascade |
| cuidador_id | uuid | references auth.users, on delete cascade; check `elder_id <> cuidador_id` |
| codigo_hash | text | sha256 hex de `salt || código de 6 dígitos` |
| salt | text | por fila |
| expira_at | timestamptz | creación + 30 min |
| usado_at | timestamptz | null hasta el canje |
| created_at | timestamptz | |

**RLS**: insert/select del cuidador solo con `cuidador_id = auth.uid()` y vínculo `aceptado` hacia ese elder. Sin policies de update/delete: el canje (`usado_at`, atómico con `where usado_at is null`) lo hace `service_role` desde la Server Action de /login.

## `intentos_codigo`

Throttling anti fuerza bruta de /login por código: `id` (identity), `ip_hash` (HMAC-SHA256 de la IP con secreto del servidor, nunca la IP cruda), `creado_at`. Máx. 10 intentos por IP en 15 min; limpieza oportunista de filas de más de 1 día. **RLS habilitada sin policies** y `revoke all` a `anon`/`authenticated`: solo `service_role`.

## Fuera de alcance (sin tabla, decisión — ver CLAUDE.md)

- Login con Apple.

Rol Cuidador / vínculo con otro usuario ya no está fuera de alcance — ver `vinculos_cuidador`/`alertas_dosis` arriba (`008_cuidadores.sql`, ampliado en `021` con Familia).

## uso_ia_diario: costo en dólares y cache (migración 036)

Migración 036 (escrita, NO aplicada; aditiva sobre 013). Agrega a `uso_ia_diario` `tokens_cache_lectura`, `tokens_cache_escritura` y `costo_micro_usd` (todas `bigint not null default 0`; micro-USD enteros, 1 USD = 1.000.000). Las columnas de 013 se conservan y se siguen escribiendo. RLS habilitada SIN policies (solo `service_role`). El límite diario es US$0,33 (US$10/mes) y se decide por `costo_micro_usd`; costo = `input*2 + output*10 + cacheRead*0,2 + cacheWrite*2,5` micro-USD (precios de `claude-sonnet-5`, `lib/uso-ia/precios.ts`). Sin la migración la app estima desde los tokens viejos (200.000 ~ US$0,33). Tests: `supabase/tests/uso-ia-costo.sql`.


## Memoria de vita (migraciones 038-040, fase 2)

- `memorias` (038): un recuerdo por fila. `usuario_id` dueño (cascade con la cuenta), `sobre_tipo` (`yo`/`familiar`/`otro`) + `sobre_perfil_id`/`sobre_nombre`, `clave` (tema estable), `texto` (null si borrado), `tipo` (`estable`/`pasajero`, el pasajero vence a los 3 días), `estado` (`vigente`/`reemplazado`/`borrado`), `corrige_id`, `origen` (`chat`/`usuario`), `mensaje_origen_id` (sin FK). Un solo vigente por (dueño, sobre quién, clave). RLS owner-only: ningún cuidador la ve.
- `mensajes_chat.tarjetas` jsonb (055, escrita, NO aplicada): las tarjetas de vita de ese mensaje, para seguir viéndolas al reabrir el chat. Null si no tiene. Sin la columna el chat anda igual y las tarjetas se ven solo en el momento.
- `mensajes_chat.excluido_memoria` + `busqueda` (tsvector GIN) (038): un mensaje excluido sigue visible en el chat pero `buscar_memoria` nunca lo encuentra.
- `perfiles.memoria_activa` (default true) / `memoria_aviso_visto_at` (038).
- RPC `guardar_memoria`, `deshacer_memoria`, `buscar_memoria`, `sumar_uso_memorias` (039) y `olvidar_memoria`, `olvidar_todo_memoria`, `borrar_recuerdos_de_sesiones_hasta` (040): todas SECURITY INVOKER, `authenticated`. `olvidar_todo_memoria` deja todos los recuerdos borrados sin texto Y marca todos los mensajes del usuario como `excluido_memoria`. "Borrar historial" llama a `borrar_recuerdos_de_sesiones_hasta` antes de borrar las sesiones.
- La app degrada sin estas migraciones: memoria apagada y chat normal. Tests: `supabase/tests/memoria.sql`.

## Memoria de vita, fase 4: consolidación nocturna (migración 043)

- `memorias.origen` admite `consolidacion` (unión de duplicados armada por la limpieza) y `memorias.reemplazada_por_id` apunta al recuerdo que reemplazó a éste (la unión, o el que la persona eligió en una contradicción). Trigger `memorias_cascada_estado`: un recuerdo que deja de estar vigente cierra sus contradicciones pendientes (sin pregunta); borrar un recuerdo borra lo que reemplazó y, si salió de una unión, la unión.
- `lotes_consolidacion` / `lote_usuarios`: registro de sistema, RLS sin policies y sin permisos para `anon`/`authenticated` (solo `service_role`). `lote_usuarios.custom_id` es el id opaco `c_<32 hex>` del pedido (generado en `reservar_lote_consolidacion`, único); `snapshot` = lista ordenada `[{id, u}]` (sin texto); un índice único parcial deja a cada persona en un solo lote en vuelo; `uso_registrado_at` evita contar dos veces el costo.
- `contradicciones_memoria`: pares (`memoria_a < memoria_b`, único) marcados por la consolidación. RLS owner-only de SOLO LECTURA; todo cambio por RPC `security definer` con `auth.uid()` (`resolver_contradiccion`, `marcar_contradicciones_preguntadas`, `descartar_consolidacion_pendiente`). Al cerrarse pierde el texto de la pregunta.
- RPC del trabajador (solo `service_role`): `candidatos_consolidacion`, `recuerdos_para_consolidar`, `reservar_lote_consolidacion`, `aplicar_consolidacion`, `reclamar_lote_consolidacion`, `cerrar_lote_consolidacion`, `intento_fallido_lote_usuario`, `marcar_error_lote_usuario`, `marcar_uso_lote_usuario`, `limpiar_lotes_consolidacion`. `olvidar_memoria`, `olvidar_todo_memoria` y `borrar_recuerdos_de_sesiones_hasta` se reemplazan (como en la 041) para seguir `reemplazada_por_id` y descartar lo pendiente.
- Jobs `memoria-consolidacion-enviar` (`0 6 * * *`) y `memoria-consolidacion-procesar` (`*/30 * * * *`) derivados del job `dosis-vencidas`. Tests: `supabase/tests/memoria-consolidacion.sql`.

## Medicamentos: forma, cantidad y fin (052)

`medicamentos.forma` (`pastilla`, `jarabe`, `gotas`, `inyeccion`, `otro`), `cantidad_por_toma` (por fila; null = usa `inventario_pastillas.pastillas_por_toma`) y `fecha_fin` (inclusive, fecha AR; null = sin fin). `inventario_pastillas.stock` es decimal. La RPC `ajustar_stock_por_toma` mueve el stock con la cantidad de la toma (gotas en ml, 20 = 1 ml). Todo lector de la agenda usa `vigenteEnFecha` (`lib/medicamentos/cuando.ts`).

## `observaciones` (migración 062, escrita, NO aplicada)

"vita proactiva", etapa 1: lo que vita nota en los datos de una persona con reglas simples (sin IA). `usuario_id` = la persona dueña de los datos; `tipo` en `stock_bajo_dias`, `tomas_salteadas`, `presion_alta`, `glucemia_fuera_rango`, `estudio_fuera_rango`, `turno_cerca`, `tratamiento_termina`, `medicion_pendiente`, `familia_sin_tomas`; `severidad` `info`/`atencion`; `clave` = clave de dedupe (tipo + referencia + semana ISO), `unique (usuario_id, clave)`; `titulo`/`texto` salen de plantillas de la app; `datos` jsonb solo con números e ids; `href` solo `/app...`; `vigente_hasta`, `vista_at`, `descartada_at`. RLS: el dueño lee lo suyo salvo `familia_sin_tomas` (es un aviso PARA quien cuida); un cuidador aceptado lee lo de la persona (cualquier rol; `familia_sin_tomas` solo con `editar`); marcar vista/descartada: el dueño y un cuidador `editar`, con grant de UPDATE solo sobre esas dos columnas; el dueño también borra lo suyo (Borrar historial); nadie inserta desde la app, solo `service_role` (cron `/api/cron/observaciones`, 08:00-10:59 AR). Se purga a los 30 días de `vigente_hasta`. Además agrega `preferencias_avisos.observaciones boolean default true`.

## Testing del panel: tablas `track_*` (migración 063, escrita, NO aplicada)

El módulo Testing de "vita track" (herramienta del equipo, repo `micasrur/vita-track`) vive en `/adminvita/testing`. Las personas son administradores del panel: se guarda `admin_email` en minúsculas (sin tabla de personas; quién es quién sale de `ADMIN_EMAILS` + `administradores`).

- `track_casos` (`codigo` T-nn, `area`, `funcionalidad`, `prioridad`, `precondicion`, `pasos`, `esperado`, `posicion`, `archivado`), `track_rondas` (`nombre`, `version_app`, `desde`/`hasta`, `estado` activa/cerrada, `creada_por`), `track_asignaciones` (ronda + caso + `admin_email` + `dispositivo`), `track_pruebas` (caso, `estado` OK/Falla/Bloqueado/No aplica, `resultado`, `admin_email`, `ronda_id`, `asignacion_id`, `bug_id`), `track_bugs` (`codigo` B-nn, `severidad`, `estado` Abierto/En arreglo/Arreglado/Verificado/Descartado, `responsable_email`, `recibido_por_email`, `reportado_por` texto, `ticket_externo` texto sin sync), `track_bug_eventos` (historial: creado/cambio/comentario, lo escribe el servidor), `track_reportes` (U-nn, reportes de testers) y `track_adjuntos` (ficha de cada captura/video; un solo padre: bug, reporte o prueba).
- Los códigos T-/B-/U- los asigna el trigger `track_asignar_codigo`. El estado de un caso es el de su última prueba (sin pruebas = Pendiente).
- **Seguridad**: RLS habilitada SIN policies y `revoke all` a `anon`/`authenticated` (los pacientes también son `authenticated`, por eso no se copia el `using (true)` de vita-track). Solo `service_role`, desde Server Components y Server Actions del panel DESPUÉS de `requireAdmin()`. Bucket privado `track-adjuntos` (25 MB, imágenes y videos), sin policies sobre `storage.objects`: se sube con URL firmada de subida emitida por el servidor y se lee con URLs firmadas de 1 h.
- Auditoría en `admin_acciones`: `track_bug_creado`, `track_bug_cerrado`, `track_ronda_creada`, `track_ronda_cerrada` (solo códigos e ids, nunca texto libre).
- Seed de los 75 casos aparte: `supabase/seeds/track_casos.sql` (se corre a mano con `psql` después de la 063; idempotente). Tests: `supabase/tests/track-testing.sql`.
