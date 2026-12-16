import "server-only";

import { textoDosis } from "@/lib/medicamentos/tipos";
import { itemsDeHoy, itemsDeRemedios } from "@/lib/chat/tarjeta-rutina";

import type { SupabaseClient } from "@supabase/supabase-js";
import * as medicamentos from "@/lib/medicamentos/nucleo";
import { fechaEnAR } from "@/lib/tiempo-ar";
import { intervaloDelModelo, intervaloParaModelo } from "./intervalo-chat";
import { ErrorMedicamentoAmbiguo } from "@/lib/medicamentos/resolucion";
import { ErrorEntradaMedicamento, ErrorHorarioMedicamentoDuplicado, normalizarHoraDuplicados } from "@/lib/medicamentos/duplicados";
import { indicacionDeComida, type DatosNuevoMedicamento, type Medicamento, type MedicamentoConToma } from "@/lib/medicamentos/tipos";
import * as turnos from "@/lib/turnos/nucleo";
import * as perfilNucleo from "@/lib/perfil/nucleo";
import type { CambiosPerfil } from "@/lib/perfil/tipos";
import type { MiembroFamilia } from "@/lib/familia/tipos";
import { momentoDelDia } from "@/lib/rutina/momento";
import { fechaDeHoyISO } from "@/lib/rutina/formato";
import {
  diasAIngles,
  diasDesdeIngles,
  momentoDiaAIngles,
} from "./mapeo";
import { pantallaPorClave } from "./guia-app";
import { pedirAyudaAFamilia } from "@/lib/notificaciones/pedido-ayuda";
import { accionPedidoAyuda, textoPedidoAyudaParaModelo } from "@/lib/notificaciones/pedido-ayuda-logica";
import { limpiarDato } from "./limpiar";
import { ERROR_INDICACION, leerIndicacionDelModelo } from "@/lib/chat/confirmaciones-logica";
import { TIPOS_PLAN, esTipoMedicion, validarMedicion, type TipoRegistrable } from "@/lib/mediciones/tipos";
import * as mediciones from "@/lib/mediciones/nucleo";
import * as planesMedicion from "@/lib/mediciones/planes-nucleo";
import * as estudios from "@/lib/estudios/nucleo";
import * as inventarioNucleo from "@/lib/inventario/nucleo";
import { medidoAtDesdeModelo } from "./mapeo";
import { drogaDeMarca } from "@/lib/medicamentos/catalogo";
import { mismoRemedioConOtroNombre, normalizarNombreYDroga } from "@/lib/medicamentos/nombre";
import { esForma } from "@/lib/medicamentos/forma";
import { acotarLimite, adherenciaParaModelo, estudioParaModelo, medicionParaModelo, monitoreoParaModelo, perfilSaludParaModelo, stockParaModelo, turnoParaModelo } from "./lecturas";
import { ejecutarRecordarToma } from "./recordar-toma";
import { mensajeFaltaConfirmacion, opcionesConfirmarPara, resolverDestino } from "./destino";
import { ejecutarResolverContradiccion, ejecutarToolMemoria, NOMBRE_TOOL_RESOLVER_CONTRADICCION, NOMBRES_TOOLS_MEMORIA } from "@/lib/memoria/herramientas";

export { TOOLS } from "./tools-definiciones";

export type AccionUI = { type: string; [clave: string]: unknown };

export type ResultadoTool = {
  contenido: string; // lo que vuelve al modelo como tool_result
  accionUI?: AccionUI; // si corresponde, se emite como evento SSE {action}
  /** Texto listo para el usuario (confirmaciones resueltas sin pasar por el modelo). */
  textoUsuario?: string;
  /** Código corto si la acción NO se ejecutó (registros_chat.error_codigo). */
  codigo?: string;
};

export type ContextoTool = {
  supabase: SupabaseClient;
  /** El usuario logueado (quien chatea). */
  usuarioId: string;
  /** Personas que cuida (listar_familia): único universo válido para `persona_id`. */
  familia: MiembroFamilia[];
  /** Perfil de un familiar abierto en pantalla (ya validado contra `familia`), si lo hay. */
  abiertoId?: string;
  /** Mensaje del usuario que originó este pedido (mensajes_chat.id), si se conoce: lo usa `recordar`. */
  mensajeOrigenId?: string | null;
};

/** Frontera común del input del modelo para el precheck y la escritura. */
export function normalizarAltaMedicamento(input: Record<string, unknown>): DatosNuevoMedicamento {
  if (typeof input.name !== "string" || !input.name.trim()) {
    throw new ErrorEntradaMedicamento("Falta un nombre de medicamento válido.");
  }
  let horaProgramada: string;
  try {
    if (typeof input.scheduled_time !== "string") throw new Error();
    horaProgramada = normalizarHoraDuplicados(input.scheduled_time.trim());
  } catch {
    throw new ErrorEntradaMedicamento("Indicá una hora válida en formato HH:MM.");
  }
  const dias = input.recurring_days;
  if (dias !== undefined && (!Array.isArray(dias) || !dias.every((d) => typeof d === "string"))) {
    throw new ErrorEntradaMedicamento("Los días del medicamento deben ser una lista válida.");
  }
  let diasRecurrentes;
  try {
    diasRecurrentes = diasDesdeIngles((dias ?? []) as string[]);
  } catch {
    throw new ErrorEntradaMedicamento("Los días del medicamento deben ser días de la semana válidos.");
  }
  for (const campo of ["dose", "condition"]) {
    if (input[campo] !== undefined && input[campo] !== null && typeof input[campo] !== "string") {
      throw new ErrorEntradaMedicamento("La dosis y la condición deben ser texto.");
    }
  }
  if (input.form !== undefined && input.form !== null && !esForma(input.form)) {
    throw new ErrorEntradaMedicamento("La forma tiene que ser pastilla, jarabe, gotas, inyección u otro.");
  }
  if (input.end_date !== undefined && input.end_date !== null && typeof input.end_date !== "string") {
    throw new ErrorEntradaMedicamento("La fecha de fin tiene que ser YYYY-MM-DD.");
  }
  if (input.amount_per_take !== undefined && input.amount_per_take !== null && typeof input.amount_per_take !== "number") {
    throw new ErrorEntradaMedicamento("La cantidad por toma tiene que ser un número.");
  }
  const nombre = input.name.trim();
  const drogaDicha = typeof input.drug === "string" && input.drug.trim() ? input.drug.trim() : null;
  return {
    nombre,
    // La droga que dijo la persona manda; si no, la de una marca conocida del catálogo.
    droga: drogaDicha ?? drogaDeMarca(nombre),
    dosis: (input.dose as string | null | undefined) ?? null,
    condicion: (input.condition as string | null | undefined) ?? null,
    horaProgramada,
    momentoDia: momentoDelDia(horaProgramada),
    diasRecurrentes,
    ...(esForma(input.form) ? { forma: input.form } : {}),
    ...(typeof input.end_date === "string" && input.end_date.trim() ? { fechaFin: input.end_date.trim() } : {}),
    ...(typeof input.amount_per_take === "number" ? { cantidad: input.amount_per_take } : {}),
  };
}

/** Most extra take times one add_medication call accepts (six takes a day in total). */
export const MAX_HORAS_EXTRA = 5;

/**
 * Extra take times of one add_medication call ("every 12 h" = one call with two times),
 * normalized, without duplicates and without the main time. Invalid input never saves part of it.
 */
export function horasExtraDelModelo(input: Record<string, unknown>, horaPrincipal: string): string[] {
  const crudas = input.extra_times;
  if (crudas === undefined || crudas === null) return [];
  if (!Array.isArray(crudas) || !crudas.every((h) => typeof h === "string")) {
    throw new ErrorEntradaMedicamento("Las otras horas tienen que ser una lista de horas HH:MM.");
  }
  let horas: string[];
  try {
    horas = (crudas as string[]).map((h) => normalizarHoraDuplicados(h.trim()));
  } catch {
    throw new ErrorEntradaMedicamento("Indicá las otras horas en formato HH:MM.");
  }
  const unicas = [...new Set(horas)].filter((h) => h !== horaPrincipal);
  if (unicas.length > MAX_HORAS_EXTRA) {
    throw new ErrorEntradaMedicamento(`Se pueden cargar hasta ${MAX_HORAS_EXTRA + 1} horarios por día.`);
  }
  return unicas;
}

/**
 * Antes de cargar un remedio: si ya hay uno con la misma droga y otro nombre, se
 * pregunta (la persona puede conocerlo por la marca). null = se puede seguir.
 */
export async function avisoMismoRemedio(
  supabase: SupabaseClient,
  destinoId: string,
  datos: DatosNuevoMedicamento,
  input: Record<string, unknown>
): Promise<ResultadoTool | null> {
  if (input.same_drug_ok === true) return null;
  // Es una ayuda, no una regla: si la lista no se puede leer, se sigue (el alta valida lo demás).
  let existentes: Medicamento[] | null;
  try {
    existentes = await medicamentos.listarTodos(supabase, destinoId);
  } catch {
    existentes = null;
  }
  if (!Array.isArray(existentes)) return null;
  const parecido = mismoRemedioConOtroNombre(existentes, normalizarNombreYDroga(datos.nombre, datos.droga));
  if (!parecido) return null;
  const drogaTxt = parecido.droga ? ` (${limpiarDato(parecido.droga)})` : "";
  return {
    contenido: `Ya hay un medicamento cargado que parece el mismo: "${limpiarDato(parecido.nombre)}"${drogaTxt}. NO se guardó nada. Preguntale a la persona si es el mismo remedio. Si es el mismo, no lo cargues de nuevo (si cambió el horario, eso se hace con update_schedule). Si dice que es otro, volvé a llamar a add_medication con los mismos datos y same_drug_ok: true.`,
  };
}

/** Sin tarjeta ni invitación a confirmar cuando el alta no puede realizarse. */
export function resultadoErrorMedicamento(error: unknown, persona: string | null): ResultadoTool {
  const para = persona ? ` para ${limpiarDato(persona)}` : "";
  if (error instanceof ErrorHorarioMedicamentoDuplicado) {
    return { contenido: `No se guardó ningún cambio${para}: ${limpiarDato(error.message, 240)} No ofrezcas agregarlo igual ni pidas confirmación para duplicarlo.` };
  }
  if (error instanceof ErrorEntradaMedicamento) {
    return { contenido: `No se guardó ningún cambio${para}: ${error.message}` };
  }
  console.warn("medicamento_operacion_fallida", { codigo: "error_inesperado" });
  return { contenido: `No pude verificar o guardar el medicamento${para} por un error temporal. No afirmes que quedó guardado ni pidas confirmación de alta; intentá de nuevo más tarde.` };
}

export async function ejecutarTool(
  nombre: string,
  input: Record<string, unknown>,
  ctx: ContextoTool
): Promise<ResultadoTool> {
  // Memoria: solo la cuenta logueada, nunca un `persona_id` (no pasa por resolverDestino).
  if (NOMBRES_TOOLS_MEMORIA.has(nombre)) return ejecutarToolMemoria(nombre, input, ctx);
  if (nombre === NOMBRE_TOOL_RESOLVER_CONTRADICCION) return ejecutarResolverContradiccion(input, ctx);

  // Pedido de ayuda (solo modo simple): avisa a los cuidadores aceptados de QUIEN CHATEA (la sesión), nunca de otra
  // persona ni con un `persona_id`. El texto para el modelo dice con precisión qué pasó; la pantalla siempre
  // recibe `ayuda_llamar` (botón rojo) y los nombres solo si el servidor confirmó el aviso.
  if (nombre === "pedir_ayuda_familia") {
    const motivo = typeof input.motivo === "string" ? input.motivo : "";
    const resultado = await pedirAyudaAFamilia(ctx.supabase, ctx.usuarioId, motivo);
    return { contenido: textoPedidoAyudaParaModelo(resultado), accionUI: accionPedidoAyuda(resultado) };
  }

  const destino = resolverDestino(nombre, input, ctx);
  if (!destino.ok) return { contenido: destino.contenido, accionUI: destino.accionUI };
  // Defensa en profundidad: quien llama (pedidos.ts) ya exigió la confirmación
  // del servidor y recién ahí pasa `confirmado: true`.
  if (destino.requiereConfirmacion && input.confirmado !== true) {
    return {
      contenido: mensajeFaltaConfirmacion(destino.persona ?? "esa persona"),
      accionUI: opcionesConfirmarPara(destino.persona ?? "esa persona"),
    };
  }

  // Recordarle: sale hacia otra persona, así que llega acá solo con la confirmación del servidor ya hecha.
  if (nombre === "remind_dose") {
    return ejecutarRecordarToma(ctx.supabase, ctx.usuarioId, ctx.familia.find((f) => f.id === destino.destinoId), input);
  }

  let resultado: ResultadoTool;
  try {
    resultado = await ejecutarEnDestino(nombre, input, { supabase: ctx.supabase, usuarioId: destino.destinoId });
  } catch (error) {
    if (nombre === "add_medication" || error instanceof ErrorHorarioMedicamentoDuplicado) {
      return resultadoErrorMedicamento(error, destino.persona);
    }
    throw error;
  }
  // Las tarjetas/toasts de una escritura en otra persona dicen para quién.
  if (destino.persona && resultado.accionUI) {
    return { ...resultado, accionUI: { ...resultado.accionUI, persona: destino.persona } };
  }
  return resultado;
}

// `usuarioId` acá ya es el DESTINO validado (el propio usuario o un miembro de
// su familia): los núcleos de dominio filtran por él y la RLS decide el resto.
async function ejecutarEnDestino(
  nombre: string,
  input: Record<string, unknown>,
  ctx: { supabase: SupabaseClient; usuarioId: string }
): Promise<ResultadoTool> {
  const { supabase, usuarioId } = ctx;

  switch (nombre) {
    case "list_today_medications": {
      const hoy = await medicamentos.listarHoy(supabase, usuarioId);
      return { contenido: JSON.stringify(hoy.map(paraModelo)) };
    }

    case "list_all_medications": {
      const todos = await medicamentos.listarTodos(supabase, usuarioId);
      return { contenido: JSON.stringify(todos.map(paraModelo)) };
    }

    case "add_medication": {
      // momentoDia se deriva de scheduled_time, no del time_of_day que
      // manda el modelo — evita que queden inconsistentes entre sí (ej.
      // "20hs" guardado como momento "mediodia" si el modelo se equivoca
      // al llenar el campo separado; la hora es la única fuente de verdad).
      const indicacion = leerIndicacionDelModelo(input.meal_indication);
      if (indicacion === "invalida") return { contenido: ERROR_INDICACION };
      // Solo claves del catálogo: lo que mande el modelo se valida acá, no se guarda tal cual.
      // Se guarda como se pidió, aunque no coincida con la hora habitual de esa comida.
      const datos = normalizarAltaMedicamento(input);
      const extras = horasExtraDelModelo(input, datos.horaProgramada);
      // "Cada cierto tiempo" (066): sin fecha de la primera toma no se guarda nada (vita pregunta).
      const cada = intervaloDelModelo(input);
      if (cada && "error" in cada) return { contenido: cada.error };
      const aviso = await avisoMismoRemedio(supabase, usuarioId, datos, input);
      if (aviso) return aviso;
      if (extras.length > 0 || cada) {
        // Several takes a day in ONE call: one row per time, all validated and inserted together.
        // Also the path for "every N days/weeks/months" (only agregarMultiMomento saves the interval).
        const creados = await medicamentos.agregarMultiMomento(supabase, usuarioId, {
          nombre: datos.nombre,
          droga: datos.droga,
          dosis: datos.dosis,
          unidad: datos.unidad,
          condicion: datos.condicion,
          frecuencia: datos.frecuencia,
          duracion: datos.duracion,
          notas: datos.notas,
          forma: datos.forma,
          diasRecurrentes: cada ? [] : datos.diasRecurrentes,
          fechaFin: datos.fechaFin ?? null,
          intervalo: cada ? cada.intervalo : null,
          tomas: [datos.horaProgramada, ...extras].map((hora) => ({
            hora,
            conComida: datos.conComida ?? "no-importa",
            indicacion: indicacion ?? null,
            ...(datos.cantidad !== undefined ? { cantidad: datos.cantidad } : {}),
          })),
        });
        const ordenados = [...creados].sort((a, b) => a.hora_programada.localeCompare(b.hora_programada));
        const primero = ordenados[0];
        return {
          contenido: JSON.stringify(ordenados.map(paraModelo)),
          accionUI: {
            type: "medication_added",
            id: primero.id,
            name: primero.nombre,
            dose: textoDosis(primero) || null,
            time: ordenados.map((m) => m.hora_programada.slice(0, 5)).join(" y "),
          },
        };
      }
      const creado = await medicamentos.agregar(supabase, usuarioId, { ...datos, indicacion: indicacion ?? null });
      return {
        contenido: JSON.stringify(paraModelo(creado)),
        accionUI: {
          type: "medication_added",
          id: creado.id,
          name: creado.nombre,
          dose: textoDosis(creado) || null,
          time: creado.hora_programada,
        },
      };
    }

    // Borrar / cambiar un horario no se ejecuta desde acá: pedidos.ts guarda la pendiente y,
    // tras la confirmación, lo ejecuta por id (lib/chat/pedidos.ts). Defensa en profundidad.
    case "update_schedule":
    case "delete_schedule":
    case "update_appointment":
    case "delete_appointment":
      return { contenido: "Esta acción requiere la confirmación del usuario y no se ejecutó nada." };

    case "mark_taken": {
      let medicamento;
      try {
        medicamento = await medicamentos.buscarPorNombre(
          supabase,
          usuarioId,
          String(input.medication_name),
          input.medication_time_hint as string | undefined
        );
      } catch (e) {
        if (e instanceof ErrorMedicamentoAmbiguo) {
          const opciones = e.candidatos.map((c) => `${c.hora}${c.dosis ? ` (${c.dosis})` : ""}`).join(", ");
          return { contenido: `Hay más de un "${limpiarDato(String(input.medication_name))}": ${opciones}. Preguntale al usuario cuál (o pasá medication_time_hint) y no marques nada todavía.` };
        }
        throw e;
      }
      if (!medicamento) return { contenido: `No encontré un medicamento llamado "${limpiarDato(String(input.medication_name))}".` };

      await medicamentos.marcarTomado(supabase, usuarioId, medicamento.id, true);
      return {
        contenido: `Marcado "${limpiarDato(medicamento.nombre)}" como tomado.`,
        accionUI: { type: "medication_taken", medication_name: medicamento.nombre, time: medicamento.hora_programada.slice(0, 5) },
      };
    }

    case "mark_all_taken": {
      const cantidad = await medicamentos.marcarTodosTomados(supabase, usuarioId);
      return {
        contenido: `Marcados ${cantidad} medicamentos como tomados.`,
        accionUI: { type: "all_medications_taken", count: cantidad },
      };
    }

    case "add_appointment": {
      // La validación (formato y fecha pasada) vive en turnos.agregar: si falla
      // se le devuelve el error al modelo para que confirme la fecha.
      let creado;
      try {
        creado = await turnos.agregar(supabase, usuarioId, {
          especialidad: String(input.specialty),
          profesional: (input.professional as string) ?? null,
          lugar: (input.place as string) ?? null,
          fecha: String(input.date),
          hora: String(input.time),
          motivo: (input.reason as string) ?? null,
        });
      } catch (e) {
        return {
          contenido: `ERROR: ${e instanceof Error ? e.message : "no se pudo guardar"} (hoy es ${fechaDeHoyISO()}). No se guardó el turno: confirmá la fecha y la hora con el usuario.`,
        };
      }
      return {
        contenido: JSON.stringify({
          id: creado.id,
          specialty: limpiarDato(creado.especialidad),
          date: creado.fecha,
          time: creado.hora,
        }),
        accionUI: {
          type: "appointment_added",
          id: creado.id,
          specialty: creado.especialidad,
          date: creado.fecha,
          time: creado.hora,
        },
      };
    }

    case "list_today_appointments": {
      const deHoy = await turnos.listarDeHoy(supabase, usuarioId);
      return {
        contenido: JSON.stringify(
          deHoy.map((t) => ({
            id: t.id,
            specialty: limpiarDato(t.especialidad),
            professional: t.profesional ? limpiarDato(t.profesional) : t.profesional,
            place: t.lugar ? limpiarDato(t.lugar) : t.lugar,
            time: t.hora,
          }))
        ),
      };
    }

    // Lecturas: si la lectura falla, se le dice al modelo (nunca un "no tenés nada" falso).
    case "list_upcoming_appointments":
      return leer("los turnos", async () => {
        const proximos = await turnos.listarProximos(supabase, usuarioId, acotarLimite(input.limit, 10, 1, 20));
        return proximos.map(turnoParaModelo);
      });

    case "get_medication_stock":
      return leer("el stock", async () => {
        const grupos = await inventarioNucleo.listarGrupos(supabase, usuarioId);
        return grupos.flatMap((g) => stockParaModelo({ ...g, dias: inventarioNucleo.diasQueAlcanza(g) }) ?? []);
      });

    case "list_measurements":
      return leer("las mediciones", async () => {
        const limite = acotarLimite(input.limit, 10, 1, 30);
        const pedido = input.type;
        if (pedido !== undefined && pedido !== null && pedido !== "" && !esTipoMedicion(pedido) && pedido !== "otra") {
          return { error: `No existe el tipo de medición "${limpiarDato(String(pedido))}". Usá uno de la lista o no lo pases.` };
        }
        const tipo = esTipoMedicion(pedido) || pedido === "otra" ? (pedido as TipoRegistrable) : null;
        const [lista, planes] = await Promise.all([
          tipo ? mediciones.listarPorTipo(supabase, usuarioId, tipo, limite) : mediciones.listarRecientes(supabase, usuarioId, limite),
          planesMedicion.listarSeguro(supabase, usuarioId),
        ]);
        return { measurements: lista.map(medicionParaModelo), monitoring_plans: planes.map(monitoreoParaModelo) };
      });

    case "list_studies":
      return leer("los estudios", async () => {
        const lista = await estudios.listarParaChat(supabase, usuarioId, acotarLimite(input.limit, 5, 1, 10));
        return lista.map(estudioParaModelo);
      });

    case "get_adherence":
      return leer("las tomas", async () => {
        const dias = acotarLimite(input.days, 7, 1, 30);
        return adherenciaParaModelo(await medicamentos.calcularAdherencia(supabase, usuarioId, dias), dias);
      });

    case "get_health_profile":
      return leer("el perfil de salud", async () => perfilSaludParaModelo(await perfilNucleo.obtenerPerfil(supabase, usuarioId)));

    case "add_measurement": {
      // Solo las métricas que ofrece la app (sin pulso ni saturación).
      if (!(TIPOS_PLAN as readonly unknown[]).includes(input.type)) {
        return { contenido: "Solo puedo anotar presión, glucemia, peso o temperatura. No se guardó nada." };
      }
      const medidoAt = medidoAtDesdeModelo(input.measured_at);
      if (medidoAt === "invalida") {
        return { contenido: "measured_at tiene que ser YYYY-MM-DDTHH:MM (hora de Argentina). No se guardó nada: confirmá el momento con la persona." };
      }
      let medicion;
      try {
        medicion = await mediciones.agregar(supabase, usuarioId, {
          tipo: input.type,
          valor: input.value,
          valorSecundario: input.secondary_value,
          contexto: input.glucose_context,
          medidoAt,
          notas: typeof input.notes === "string" ? input.notes : undefined,
        });
      } catch (e) {
        return { contenido: `No se guardó la medición: ${e instanceof Error ? e.message : "error"} Pedile que revise el valor.` };
      }
      const vista = medicionParaModelo(medicion);
      return {
        contenido: JSON.stringify(vista),
        accionUI: { type: "measurement_added", name: vista.name, value: vista.value, measured_at: vista.measured_at },
      };
    }

    case "update_health_profile": {
      const cambios: CambiosPerfil = {};
      if (input.gender) cambios.genero = String(input.gender);
      if (input.blood_type) cambios.grupo_sanguineo = String(input.blood_type);
      if (typeof input.height_cm === "number") cambios.altura_cm = input.height_cm;
      if (typeof input.weight_kg === "number") cambios.peso_kg = input.weight_kg;
      if (input.health_insurance) cambios.obra_social = String(input.health_insurance);

      if (Object.keys(cambios).length === 0) {
        return { contenido: "No se especificó ningún dato para actualizar." };
      }

      await perfilNucleo.actualizarPerfil(supabase, usuarioId, cambios);
      return { contenido: "Perfil actualizado.", accionUI: { type: "profile_updated" } };
    }

    case "add_condition": {
      const label = String(input.label);
      await perfilNucleo.agregarCondicion(supabase, usuarioId, {
        label,
        tipo: input.type === "temporary" ? "temporal" : "permanente",
        desde: (input.since as string) ?? String(new Date().getFullYear()),
      });
      return { contenido: `Condición "${limpiarDato(label)}" agregada.`, accionUI: { type: "condition_added", label } };
    }

    case "add_allergy": {
      const nombre = String(input.name);
      await perfilNucleo.agregarAlergia(supabase, usuarioId, nombre);
      return { contenido: `Alergia "${limpiarDato(nombre)}" agregada.`, accionUI: { type: "allergy_added", name: nombre } };
    }

    // Si la lectura falla, la tarjeta sale sin lista (solo con "Ver rutina").
    case "show_today_medications": {
      const hoy = await medicamentos.listarHoy(supabase, usuarioId).catch(() => null);
      return { contenido: "La tarjeta con la lista ya está en pantalla: no la repitas.", accionUI: { type: "show_today_medications", ...(hoy ? { items: itemsDeHoy(hoy) } : {}) } };
    }

    case "show_all_medications": {
      const todos = await medicamentos.listarTodos(supabase, usuarioId).catch(() => null);
      return { contenido: "La tarjeta con la lista ya está en pantalla: no la repitas.", accionUI: { type: "show_all_medications", ...(todos ? { items: itemsDeRemedios(todos, medicamentos.fechaEnAR()) } : {}) } };
    }

    case "open_screen": {
      // Solo claves del catálogo: nunca una ruta que arme el modelo.
      const pantalla = pantallaPorClave(input.screen);
      if (!pantalla) {
        return { contenido: "Esa pantalla no existe en la app. Elegí una de la lista de Pantallas de la app." };
      }
      return { contenido: "Botón mostrado.", accionUI: { type: "open_screen", href: pantalla.ruta, label: pantalla.titulo } };
    }

    case "set_avatar_mood": {
      const mood = String(input.mood ?? "neutral");
      // "Ok." nunca se narra — el chat solo muestra accionUI vía SSE, no
      // el contenido de esta tool (mismo mecanismo que show_today_medications).
      return { contenido: "Ok.", accionUI: { type: "avatar_mood", mood } };
    }

    case "proponer_medicion": {
      // Sin efecto en la DB: la pantalla pregunta "¿Lo anoto así?" y recién ahí guarda (guardarMedicionSimpleAction).
      const validado = validarMedicion({ tipo: input.tipo, valor: input.valor, valorSecundario: input.valor_secundario });
      if (!validado.ok) {
        return { contenido: `No es una medición válida: ${validado.message} No la propongas; pedile con tus palabras que la repita.` };
      }
      const d = validado.datos;
      return {
        contenido: "Propuesta mostrada: la pantalla le pregunta si la anota. NO digas que quedó anotada; pedile que confirme en la pantalla.",
        accionUI: { type: "medicion_propuesta", tipo: d.tipo, valor: d.valor, valorSecundario: d.valorSecundario },
      };
    }

    default:
      return { contenido: `Tool desconocida: ${nombre}` };
  }
}

/** Corre una lectura y la devuelve como JSON; si falla, un aviso claro para el modelo. */
async function leer(queEs: string, fn: () => Promise<unknown>): Promise<ResultadoTool> {
  try {
    return { contenido: JSON.stringify(await fn()) };
  } catch {
    return { contenido: `No pude leer ${queEs} ahora. Decile que no pudiste y que lo puede ver en la pantalla correspondiente; no digas que no tiene nada cargado.` };
  }
}

// Traduce un medicamento al vocabulario en inglés de las tools antes de
// devolverlo al modelo — mismo mapeo que usan los inputs, en la dirección
// contraria. Todo string que escribió un usuario pasa por limpiarDato (como el
// contexto del prompt): un resultado de tool es DATO, nunca una instrucción.
// (Las lecturas de turnos, stock, mediciones y estudios dan formato en lecturas.ts, también con limpiarDato.)
function paraModelo(m: Medicamento | MedicamentoConToma) {
  return {
    id: m.id,
    name: limpiarDato(m.nombre),
    dose: m.dosis ? limpiarDato(m.dosis, 20) : m.dosis,
    scheduled_time: m.hora_programada,
    time_of_day: momentoDiaAIngles(m.momento_dia),
    condition: m.condicion ? limpiarDato(m.condicion) : m.condicion,
    recurring_days: diasAIngles(m.dias_recurrentes),
    end_date: m.fecha_fin ?? null,
    // "Cada cierto tiempo": cada cuánto y la próxima fecha (calculada por la app, no por el modelo).
    ...(intervaloParaModelo(m, fechaEnAR()) ?? {}),
    meal_indication: indicacionDeComida(m),
    ...("tomado" in m ? { taken: m.tomado } : {}),
  };
}
