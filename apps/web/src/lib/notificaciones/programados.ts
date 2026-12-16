import "server-only";

import { sinTratamientoTerminado } from "@/lib/medicamentos/cuando";
import { esEspaciado, textoIntervalo, tocaEnFecha, type ReglaToma } from "@/lib/medicamentos/frecuencia";

import type { SupabaseClient } from "@supabase/supabase-js";
import { diaSemanaDe, existiaDosisDeHoy, fechaEnAR, horaEnAR, idsOmitidas } from "@/lib/medicamentos/nucleo";
import type { DiaSemana } from "@/lib/medicamentos/tipos";
import { esStockBajo } from "@/lib/inventario/tipos";
import {
  PREFERENCIAS_POR_DEFECTO,
  enSilencioNocturno,
  minutosDesde,
  type PreferenciasAvisos,
} from "./avisos-tipos";
import { medicionesNoAnotadasHoy, procesarMedicionesPospuestas, procesarMonitoreos } from "./medir";
import { entregarAviso, existeEnvio, familiaAvisosDisponible, obtenerPreferenciasDe, reclamarEnvio } from "./avisos";
import { debeAvisarTurnoHoy, minutosHastaTurno } from "./turno-hoy-logica";
import {
  cuidadorRecibe,
  enVentanaResumenDia,
  enVentanaStockPersona,
  enVentanaTurnoPersona,
  refDeterminista,
  type RolCuidador,
} from "./avisos-familia-reglas";
import { cuidadorRecibeCumple, cumpleanerosDeHoy, enVentanaCumpleanos, personaRecibeCumple } from "./cumpleanos-logica";
import {
  horaCorta,
  payloadCumpleanosPersona,
  payloadCumpleanosPropio,
  payloadResumenDia,
  payloadStockPersona,
  payloadTurnoAcompanadoDiaAntes,
  payloadTurnoPersonaDiaAntes,
  payloadDosisHora,
  payloadDosisPospuesta,
  payloadDosisResuelta,
  payloadDosisSegundoAviso,
  payloadStockBajo,
  payloadTurno2h,
  payloadTurnoHoy,
  payloadTurnoPersonaHoy,
  payloadTurnoDiaAntes,
  payloadDosisDiaAntes,
} from "./mensajes";

// Avisos programados (cron cada 5 min, mismo job `dosis-vencidas`). Cada aviso
// pasa por el dedupe claim-before-send de `envios_avisos` (unique tipo +
// ref_id + fecha AR) ANTES de enviar: con ticks superpuestos o ventanas que se
// pisan, sale como máximo uno por (aviso, dosis/turno/stock, día).
//
//   tipo               ventana (hora AR)                     ref_id
//   dosis_hora         0..5 min después de hora_programada   medicamento
//   dosis_segundo      30..60 min después, si hubo dosis_hora medicamento
//   dosis_pospuesta    hasta vencida (<45 min), sin tomar    posposición
//   dosis_dia_antes    el día anterior 20:00-22:59, remedio "cada cierto tiempo" de más de 10 días  medicamento (fecha = mañana)
//   turno_dia_antes    el día anterior 20:00-22:59           turno
//   turno_2h           105..120 min antes del turno          turno
//   turno_hoy          turno de hoy sin aviso la noche anterior (cargado hoy), una vez
//   stock_bajo         09:00-20:59, una vez por día          inventario
//
// Avisos de familia (al CUIDADOR, sobre la persona cuidada; migración 028 —
// sin ella quedan apagados, ver `procesarAvisosDeFamilia` y las reglas en
// avisos-familia-reglas.ts). Como son por cuidador, el ref_id del dedupe es un
// uuid determinista de (persona, cuidador[, turno/inventario]):
//   resumen_dia_persona       21:00-21:59                           persona x cuidador
//   turno_persona_dia_antes   20:00-22:59 del día anterior          turno x cuidador
//   turno_persona_hoy         turno de hoy sin aviso la noche anterior turno x cuidador
//   stock_bajo_persona        09:00-20:59, a cuidadores Admin       inventario x cuidador
//
// Silencio nocturno: aplica a dosis_hora, dosis_pospuesta, turnos y stock. NO
// aplica al segundo aviso (la toma sin confirmar suena igual, como en el
// diseño) — y como solo existe si el primero salió, nunca es el primer ruido
// de la noche. El aviso al cuidador (alerta de dosis vencida) tampoco lo
// respeta; ese flujo vive en la route.

type Cliente = SupabaseClient;

export type ResumenProgramados = {
  dosisHora: number;
  dosisSegundo: number;
  dosisPospuesta: number;
  dosisDiaAntes: number;
  turnoDiaAntes: number;
  turno2h: number;
  turnoHoy: number;
  stockBajo: number;
  dosisResuelta: number;
  resumenDia: number;
  turnoPersona: number;
  stockPersona: number;
  cumpleanos: number;
  medir: number;
  errorMedir?: string;
  /** Solo si falló la parte de familia (el resto del tick no se ve afectado). */
  errorFamilia?: string;
  /** Solo si falló el saludo de cumpleaños (el resto del tick no se ve afectado). */
  errorCumpleanos?: string;
};

type FilaMedicamento = ReglaToma & {
  id: string;
  forma?: string;
  usuario_id: string;
  nombre: string;
  dosis: string | null;
  unidad: string;
  hora_programada: string;
  dias_recurrentes: DiaSemana[] | null;
  fecha_fin?: string | null;
  inventario_id?: string | null;
  con_comida: string | null;
  notas: string | null;
};

type FilaPosposicion = { id: string; medicamento_id: string; usuario_id: string; fecha: string; hasta: string };

const MAX_MIN_DESDE_POSPUESTA = 45;

/**
 * Dosis (de las `medicamentoIds`) que el usuario ya confirmó HOY según el
 * calendario AR (`medicamentos_tomas.fecha` ya es la fecha AR de la dosis).
 */
async function tomadasHoyAR(admin: Cliente, medicamentoIds: string[], hoyAR: string): Promise<Set<string>> {
  const tomadas = new Set<string>();
  if (medicamentoIds.length === 0) return tomadas;
  const { data, error } = await admin
    .from("medicamentos_tomas")
    .select("medicamento_id")
    .eq("tomado", true)
    .eq("fecha", hoyAR)
    .in("medicamento_id", medicamentoIds);
  if (error) throw new Error(`No se pudieron leer las tomas: ${error.message}`);
  for (const t of (data ?? []) as { medicamento_id: string }[]) tomadas.add(t.medicamento_id);
  return tomadas;
}

function conDatosDosis(m: FilaMedicamento, fechaAR: string) {
  return {
    medicamentoId: m.id,
    nombre: m.nombre,
    dosis: m.dosis,
    unidad: m.unidad,
    conComida: m.con_comida,
    notas: m.notas,
    horaProgramada: m.hora_programada,
    fechaAR,
  };
}

const TURNO_HORA = /^\d{1,2}:\d{2}$/;

export async function procesarAvisosProgramados(admin: Cliente, ahora: Date = new Date()): Promise<ResumenProgramados> {
  const resumen: ResumenProgramados = {
    dosisHora: 0,
    dosisSegundo: 0,
    dosisPospuesta: 0,
    dosisDiaAntes: 0,
    turnoDiaAntes: 0,
    turno2h: 0,
    turnoHoy: 0,
    stockBajo: 0,
    dosisResuelta: 0,
    resumenDia: 0,
    turnoPersona: 0,
    stockPersona: 0,
    cumpleanos: 0,
    medir: 0,
  };

  const hoyAR = fechaEnAR(ahora);
  const horaAR = horaEnAR(ahora);
  const diaHoy = diaSemanaDe(ahora);
  const mananaAR = fechaEnAR(new Date(ahora.getTime() + 24 * 60 * 60 * 1000));

  // Higiene: los claims de más de una semana ya no sirven para deduplicar.
  const corte = fechaEnAR(new Date(ahora.getTime() - 7 * 24 * 60 * 60 * 1000));
  await admin.from("envios_avisos").delete().lt("fecha", corte);

  const { data: medsData, error: errorMeds } = await admin
    .from("medicamentos")
    .select("*"); // "*": `fecha_fin` (052) puede no existir todavía y una columna pedida a mano tiraría el cron.
  if (errorMeds) throw new Error(`No se pudieron leer los medicamentos: ${errorMeds.message}`);
  const medicamentos = (medsData ?? []) as FilaMedicamento[];
  const medPorId = new Map(medicamentos.map((m) => [m.id, m]));
  const deHoy = medicamentos.filter((m) => tocaEnFecha(m, hoyAR));
  // Remedios espaciados que tocan mañana: uno por remedio (nombre + persona) aunque tenga varias tomas.
  const vistosDiaAntes = new Set<string>();
  const candDiaAntes =
    horaAR >= "20:00" && horaAR < "23:00"
      ? medicamentos
          .filter((m) => esEspaciado(m) && tocaEnFecha(m, mananaAR))
          .sort((a, b) => a.hora_programada.localeCompare(b.hora_programada))
          .filter((m) => {
            const clave = `${m.usuario_id}|${m.nombre.trim().toLowerCase()}`;
            if (vistosDiaAntes.has(clave)) return false;
            vistosDiaAntes.add(clave);
            return true;
          })
      : [];

  const { data: posData } = await admin.from("posposiciones").select("id, medicamento_id, usuario_id, fecha, hasta").eq("fecha", hoyAR);
  const posposiciones = (posData ?? []) as FilaPosposicion[];
  const posPorMed = new Map<string, FilaPosposicion[]>();
  for (const p of posposiciones) {
    const lista = posPorMed.get(p.medicamento_id) ?? [];
    lista.push(p);
    posPorMed.set(p.medicamento_id, lista);
  }
  const ahoraMs = ahora.getTime();
  const posActiva = (medId: string) => (posPorMed.get(medId) ?? []).some((p) => new Date(p.hasta).getTime() > ahoraMs);

  // Candidatos de dosis de este tick.
  const candHora = deHoy.filter((m) => {
    const t = minutosDesde(m.hora_programada, horaAR);
    return t >= 0 && t <= 5;
  });
  const candSegundo = deHoy.filter((m) => {
    const t = minutosDesde(m.hora_programada, horaAR);
    return t >= 30 && t <= 60;
  });
  const candPospuesta = posposiciones.filter((p) => {
    const vencidaHace = (ahoraMs - new Date(p.hasta).getTime()) / 60_000;
    if (vencidaHace < 0 || vencidaHace > MAX_MIN_DESDE_POSPUESTA) return false;
    // Solo la última posposición de la dosis cuenta.
    const mayor = Math.max(...(posPorMed.get(p.medicamento_id) ?? []).map((x) => new Date(x.hasta).getTime()));
    // Solo si el remedio toca HOY: su botón "Ya la tomé" marca la toma de hoy.
    const m = medPorId.get(p.medicamento_id);
    return new Date(p.hasta).getTime() === mayor && !!m && tocaEnFecha(m, hoyAR);
  });

  // Alertas al cuidador de hoy todavía sin "ya tomó".
  const { data: alertasData } = await admin
    .from("alertas_dosis")
    .select("id, medicamento_id, fecha")
    .eq("fecha", hoyAR)
    .eq("estado", "enviado")
    .is("resuelta_at", null);
  const alertasAbiertas = (alertasData ?? []) as { id: string; medicamento_id: string; fecha: string }[];

  const idsAConsultar = [
    ...new Set([
      ...candHora.map((m) => m.id),
      ...candSegundo.map((m) => m.id),
      ...candPospuesta.map((p) => p.medicamento_id),
      ...alertasAbiertas.map((a) => a.medicamento_id),
    ]),
  ];
  const tomadas = await tomadasHoyAR(admin, idsAConsultar, hoyAR);
  // "No la tomé" (057): no se le vuelve a avisar. Es aparte de `tomadas` a propósito:
  // el "ya tomó" al cuidador (más abajo) solo sale por una toma real.
  const omitidas = await idsOmitidas(admin, idsAConsultar, hoyAR);
  const resuelta = (id: string) => tomadas.has(id) || omitidas.has(id);

  // Turnos de hoy y mañana + stock.
  const { data: turnosData } = await admin
    .from("turnos")
    .select("id, usuario_id, especialidad, profesional, lugar, fecha, hora, acompanado, llevar")
    .in("fecha", [hoyAR, mananaAR]);
  const turnos = (turnosData ?? []) as {
    id: string;
    usuario_id: string;
    especialidad: string;
    profesional: string | null;
    lugar: string | null;
    fecha: string;
    hora: string;
    acompanado: boolean | null;
    llevar: unknown;
  }[];

  const { data: invData } = await admin.from("inventario_pastillas").select("id, usuario_id, nombre, stock, umbral_alerta");
  const stockBajoTodos = ((invData ?? []) as { id: string; usuario_id: string; nombre: string; stock: number; umbral_alerta: number }[]).filter(
    (i) => esStockBajo(i.stock, i.umbral_alerta)
  );
  // La forma vive en cada fila del medicamento: el aviso habla en su unidad (ml, pastillas…).
  const formaDeStock = new Map(medicamentos.flatMap((m) => (m.inventario_id ? [[m.inventario_id, m.forma] as const] : [])));
  const stockBajo = sinTratamientoTerminado(stockBajoTodos, medicamentos, hoyAR).map((i) => ({ ...i, forma: formaDeStock.get(i.id) }));

  // Preferencias de todos los usuarios involucrados (una sola lectura).
  const usuarios = new Set<string>();
  candHora.forEach((m) => usuarios.add(m.usuario_id));
  candSegundo.forEach((m) => usuarios.add(m.usuario_id));
  candPospuesta.forEach((p) => usuarios.add(p.usuario_id));
  turnos.forEach((t) => usuarios.add(t.usuario_id));
  stockBajo.forEach((i) => usuarios.add(i.usuario_id));
  candDiaAntes.forEach((m) => usuarios.add(m.usuario_id));
  const prefsMapa = await obtenerPreferenciasDe(admin, [...usuarios]);
  const prefsDe = (id: string): PreferenciasAvisos => prefsMapa.get(id) ?? PREFERENCIAS_POR_DEFECTO;
  const silenciado = (id: string) => enSilencioNocturno(prefsDe(id), horaAR);

  // a) A la hora de la toma.
  for (const m of candHora) {
    const prefs = prefsDe(m.usuario_id);
    if (!prefs.recordatorio_dosis || silenciado(m.usuario_id) || resuelta(m.id) || posActiva(m.id)) continue;
    if (!(await reclamarEnvio(admin, "dosis_hora", m.id, hoyAR, m.usuario_id))) continue;
    const payload = payloadDosisHora(conDatosDosis(m, hoyAR));
    await entregarAviso(
      admin,
      m.usuario_id,
      { tipo: "dosis", titulo: payload.title, cuerpo: payload.body, url: payload.url, datos: { medicamentoId: m.id } },
      payload
    );
    resumen.dosisHora++;
  }

  // b) Segundo aviso: sigue sin tomarse y no hay una posposición en juego.
  for (const m of candSegundo) {
    const prefs = prefsDe(m.usuario_id);
    if (!prefs.recordatorio_dosis || resuelta(m.id) || (posPorMed.get(m.id) ?? []).length > 0) continue;
    // Solo tiene sentido si el primero llegó a salir (si estaba silenciado no hay "todavía no").
    if (!(await existeEnvio(admin, "dosis_hora", m.id, hoyAR))) continue;
    if (!(await reclamarEnvio(admin, "dosis_segundo", m.id, hoyAR, m.usuario_id))) continue;
    const payload = payloadDosisSegundoAviso(conDatosDosis(m, hoyAR));
    await entregarAviso(
      admin,
      m.usuario_id,
      { tipo: "dosis_segundo", titulo: payload.title, cuerpo: payload.body, url: payload.url, datos: { medicamentoId: m.id, tono: "ambar" } },
      payload
    );
    resumen.dosisSegundo++;
  }

  // d) Venció una posposición y la dosis sigue pendiente.
  for (const p of candPospuesta) {
    const m = medPorId.get(p.medicamento_id);
    if (!m) continue;
    const prefs = prefsDe(p.usuario_id);
    if (!prefs.recordatorio_dosis || silenciado(p.usuario_id) || resuelta(m.id)) continue;
    if (!(await reclamarEnvio(admin, "dosis_pospuesta", p.id, hoyAR, p.usuario_id))) continue;
    const payload = payloadDosisPospuesta(conDatosDosis(m, hoyAR));
    await entregarAviso(
      admin,
      p.usuario_id,
      { tipo: "dosis_pospuesta", titulo: payload.title, cuerpo: payload.body, url: payload.url, datos: { medicamentoId: m.id } },
      payload
    );
    resumen.dosisPospuesta++;
  }

  // c) La noche anterior a un remedio espaciado (más de 10 días): "Mañana te toca…".
  //    Solo a la persona (decisión 2026-12-05: al familiar le llega el aviso de siempre si no la marca).
  for (const m of candDiaAntes) {
    const prefs = prefsDe(m.usuario_id);
    if (!prefs.recordatorio_dosis || silenciado(m.usuario_id)) continue;
    if (!(await reclamarEnvio(admin, "dosis_dia_antes", m.id, mananaAR, m.usuario_id))) continue;
    const payload = payloadDosisDiaAntes({ ...conDatosDosis(m, mananaAR), cada: textoIntervalo(m) });
    await entregarAviso(
      admin,
      m.usuario_id,
      { tipo: "dosis_dia_antes", titulo: payload.title, cuerpo: payload.body, url: payload.url, datos: { medicamentoId: m.id } },
      payload
    );
    resumen.dosisDiaAntes++;
  }

  // e) Turnos: el día anterior a las 20:00 y 2 h antes.
  for (const t of turnos) {
    const prefs = prefsDe(t.usuario_id);
    if (!prefs.aviso_turnos || silenciado(t.usuario_id) || !TURNO_HORA.test(t.hora)) continue;
    const datosTurno = { turnoId: t.id, especialidad: t.especialidad, profesional: t.profesional, lugar: t.lugar, hora: t.hora, llevar: t.llevar };

    if (t.fecha === mananaAR && horaAR >= "20:00" && horaAR < "23:00") {
      if (await reclamarEnvio(admin, "turno_dia_antes", t.id, t.fecha, t.usuario_id)) {
        const payload = payloadTurnoDiaAntes(datosTurno);
        await entregarAviso(
          admin,
          t.usuario_id,
          { tipo: "turno_dia_antes", titulo: payload.title, cuerpo: payload.body, url: payload.url, datos: payload.datos },
          payload
        );
        resumen.turnoDiaAntes++;
      }
    }

    if (t.fecha === hoyAR) {
      const faltan = minutosHastaTurno(t.fecha, t.hora, ahoraMs);
      if (faltan > 105 && faltan <= 120 && (await reclamarEnvio(admin, "turno_2h", t.id, t.fecha, t.usuario_id))) {
        const payload = payloadTurno2h(datosTurno);
        await entregarAviso(
          admin,
          t.usuario_id,
          { tipo: "turno_2h", titulo: payload.title, cuerpo: payload.body, url: payload.url, datos: payload.datos },
          payload
        );
        resumen.turno2h++;
      }
      if (
        // Primero lo barato; la consulta del aviso de la noche anterior, solo si hace falta.
        debeAvisarTurnoHoy({ faltanMin: faltan, horaAR, huboAvisoDiaAntes: false }) &&
        !(await existeEnvio(admin, "turno_dia_antes", t.id, t.fecha)) &&
        (await reclamarEnvio(admin, "turno_hoy", t.id, t.fecha, t.usuario_id))
      ) {
        const payload = payloadTurnoHoy(datosTurno);
        await entregarAviso(
          admin,
          t.usuario_id,
          { tipo: "turno_hoy", titulo: payload.title, cuerpo: payload.body, url: payload.url, datos: payload.datos },
          payload
        );
        resumen.turnoHoy++;
      }
    }
  }

  // f) Stock bajo: una vez por día por medicamento, en horario diurno.
  if (horaAR >= "09:00" && horaAR < "21:00") {
    for (const i of stockBajo) {
      const prefs = prefsDe(i.usuario_id);
      if (!prefs.stock_bajo || silenciado(i.usuario_id)) continue;
      if (!(await reclamarEnvio(admin, "stock_bajo", i.id, hoyAR, i.usuario_id))) continue;
      const payload = payloadStockBajo({ inventarioId: i.id, nombre: i.nombre, stock: i.stock, fechaAR: hoyAR, forma: i.forma });
      await entregarAviso(
        admin,
        i.usuario_id,
        { tipo: "stock_bajo", titulo: payload.title, cuerpo: payload.body, url: payload.url, datos: { inventarioId: i.id } },
        payload
      );
      resumen.stockBajo++;
    }
  }

  // g) "Ya tomó": el elder confirmó después de la alerta al cuidador. Mismo tag
  // que la alerta, así reemplaza la notificación en vez de sumar otra.
  for (const a of alertasAbiertas) {
    const m = medPorId.get(a.medicamento_id);
    if (!m || !tomadas.has(m.id)) continue;
    const { data: reclamada } = await admin
      .from("alertas_dosis")
      .update({ resuelta_at: ahora.toISOString() })
      .eq("id", a.id)
      .is("resuelta_at", null)
      .select("id")
      .maybeSingle();
    if (!reclamada) continue;

    const { data: vinculos } = await admin
      .from("vinculos_cuidador")
      .select("cuidador_id, rol, relacion")
      .eq("estado", "aceptado")
      .eq("elder_id", m.usuario_id);
    const filasVinculo = (vinculos ?? []) as { cuidador_id: string | null; rol?: string | null; relacion?: string | null }[];
    const rolDe = new Map(filasVinculo.map((v) => [v.cuidador_id, v.rol === "ver" ? ("ver" as const) : ("editar" as const)]));
    const relacionDe = new Map(filasVinculo.map((v) => [v.cuidador_id, v.relacion ?? null]));
    const todos = filasVinculo
      .map((v) => v.cuidador_id)
      .filter((id): id is string => Boolean(id));
    // Quien apagó "Si no confirma una toma" tampoco recibe el "ya tomó".
    const prefsCuidadores = await obtenerPreferenciasDe(admin, todos);
    const cuidadorIds = todos.filter((id) => (prefsCuidadores.get(id) ?? PREFERENCIAS_POR_DEFECTO).pendiente_persona);
    if (cuidadorIds.length === 0) continue;

    const { data: perfil } = await admin.from("perfiles").select("nombre").eq("id", m.usuario_id).maybeSingle();
    const elderNombre = (perfil as { nombre: string | null } | null)?.nombre?.trim().split(/\s+/)[0] || "Tu familiar";
    for (const cuidadorId of cuidadorIds) {
      const payload = payloadDosisResuelta({
        elderNombre,
        elderId: m.usuario_id,
        medicamentoId: m.id,
        nombre: m.nombre,
        fechaAR: a.fecha,
        rolDestino: rolDe.get(cuidadorId),
        relacion: relacionDe.get(cuidadorId),
      });
      await entregarAviso(
        admin,
        cuidadorId,
        { tipo: "dosis_resuelta_cuidador", titulo: payload.title, cuerpo: `Era a las ${horaCorta(m.hora_programada)}`, url: payload.url, personaId: m.usuario_id, datos: { elderId: m.usuario_id, medicamentoId: m.id } },
        payload
      );
    }
    resumen.dosisResuelta++;
  }

  // h) Avisos de familia. Un fallo acá no tumba lo que ya salió en este tick.
  if (enVentanaResumenDia(horaAR) || enVentanaTurnoPersona(horaAR) || enVentanaStockPersona(horaAR) || turnos.some((t) => t.fecha === hoyAR)) {
    try {
      if (await familiaAvisosDisponible(admin)) {
        await procesarAvisosDeFamilia(admin, {
          ahora,
          hoyAR,
          horaAR,
          mananaAR,
          deHoy,
          turnos,
          stockBajo,
          resumen,
        });
      }
    } catch (e) {
      resumen.errorFamilia = e instanceof Error ? e.message : "Fallo en los avisos de familia.";
    }
  }

  // i) Cumpleaños: a la persona y a sus cuidadores, una vez por día. Un fallo acá no tumba lo ya enviado.
  if (enVentanaCumpleanos(horaAR)) {
    try {
      await procesarCumpleanos(admin, hoyAR, horaAR, resumen);
    } catch (e) {
      resumen.errorCumpleanos = e instanceof Error ? e.message : "Fallo en el saludo de cumpleaños.";
    }
  }

  try {
    resumen.medir = await procesarMonitoreos(admin, hoyAR, horaAR, diaHoy);
    resumen.medir += await procesarMedicionesPospuestas(admin, hoyAR, horaAR);
  } catch (e) {
    resumen.errorMedir = e instanceof Error ? e.message : "Fallo en los avisos de medición.";
  }

  return resumen;
}

/**
 * Saludo de cumpleaños de las 09:00 (ventana hasta las 11:59, ver
 * cumpleanos-logica.ts). Solo perfiles con fecha de nacimiento COMPLETA. Dedupe
 * claim-before-send: la propia persona por (cumpleanos, su id, fecha AR); cada
 * cuidador por (cumpleanos_persona, uuid(persona, cuidador), fecha AR).
 * El filtro por mes/día se hace en código: la columna es `date` y PostgREST no
 * filtra por mes/día; se leen solo id/nombre/fecha de los perfiles que la
 * tienen y solo durante las 3 h de la ventana.
 */
async function procesarCumpleanos(admin: Cliente, hoyAR: string, horaAR: string, resumen: ResumenProgramados): Promise<void> {
  const { data, error } = await admin.from("perfiles").select("id, nombre, fecha_nacimiento").not("fecha_nacimiento", "is", null);
  if (error) throw new Error(`No se pudieron leer los cumpleaños: ${error.message}`);
  const cumpleaneros = cumpleanerosDeHoy((data ?? []) as { id: string; nombre: string | null; fecha_nacimiento: string | null }[], hoyAR);
  if (cumpleaneros.length === 0) return;

  const { data: vinculosData, error: errorVinculos } = await admin
    .from("vinculos_cuidador")
    .select("elder_id, cuidador_id, rol, relacion")
    .eq("estado", "aceptado")
    .in("elder_id", cumpleaneros.map((c) => c.id));
  if (errorVinculos) throw new Error(`No se pudieron leer los vínculos: ${errorVinculos.message}`);
  const cuidadoresDe = new Map<string, string[]>();
  const rolDe = new Map<string, "editar" | "ver">();
  const relacionDe = new Map<string, string | null>();
  for (const v of (vinculosData ?? []) as { elder_id: string; cuidador_id: string | null; rol: string | null; relacion?: string | null }[]) {
    if (!v.cuidador_id) continue;
    cuidadoresDe.set(v.elder_id, [...(cuidadoresDe.get(v.elder_id) ?? []), v.cuidador_id]);
    rolDe.set(`${v.elder_id}:${v.cuidador_id}`, v.rol === "ver" ? "ver" : "editar");
    relacionDe.set(`${v.elder_id}:${v.cuidador_id}`, v.relacion ?? null);
  }

  const idsConPrefs = [...new Set([...cumpleaneros.map((c) => c.id), ...[...cuidadoresDe.values()].flat()])];
  const prefsMapa = await obtenerPreferenciasDe(admin, idsConPrefs);
  const prefsDe = (id: string): PreferenciasAvisos => prefsMapa.get(id) ?? PREFERENCIAS_POR_DEFECTO;
  const silenciado = (id: string) => enSilencioNocturno(prefsDe(id), horaAR);

  for (const c of cumpleaneros) {
    const nombre = c.nombre?.trim() || "";
    // Las cuentas por código o gestionadas sin nombre no se saludan a sí mismas con un nombre inventado.
    if (nombre && personaRecibeCumple(silenciado(c.id)) && (await reclamarEnvio(admin, "cumpleanos", c.id, hoyAR, c.id))) {
      const payload = payloadCumpleanosPropio({ personaId: c.id, nombre, edad: c.cumple, fechaAR: hoyAR });
      await entregarAviso(admin, c.id, { tipo: "cumpleanos", titulo: payload.title, cuerpo: payload.body, url: payload.url, datos: { edad: c.cumple } }, payload);
      resumen.cumpleanos++;
    }

    for (const cuidadorId of cuidadoresDe.get(c.id) ?? []) {
      if (!cuidadorRecibeCumple(prefsDe(cuidadorId), silenciado(cuidadorId))) continue;
      if (!(await reclamarEnvio(admin, "cumpleanos_persona", refDeterminista(c.id, cuidadorId), hoyAR, cuidadorId))) continue;
      const payload = payloadCumpleanosPersona({ personaId: c.id, personaNombre: nombre || "Tu familiar", edad: c.cumple, fechaAR: hoyAR, rolDestino: rolDe.get(`${c.id}:${cuidadorId}`), relacion: relacionDe.get(`${c.id}:${cuidadorId}`) });
      await entregarAviso(
        admin,
        cuidadorId,
        { tipo: "cumpleanos_persona", titulo: payload.title, cuerpo: payload.body, url: payload.url, personaId: c.id, datos: { personaId: c.id, edad: c.cumple } },
        payload
      );
      resumen.cumpleanos++;
    }
  }
}

type ContextoFamilia = {
  ahora: Date;
  hoyAR: string;
  horaAR: string;
  mananaAR: string;
  deHoy: FilaMedicamento[];
  turnos: { id: string; usuario_id: string; especialidad: string; profesional: string | null; fecha: string; hora: string; llevar: unknown; acompanado: boolean | null }[];
  stockBajo: { id: string; usuario_id: string; nombre: string; stock: number; forma?: string }[];
  resumen: ResumenProgramados;
};

/**
 * Resumen del día, turno de mañana y stock bajo de las personas cuidadas, al
 * feed (y push) de cada cuidador. Todo pasa por reclamarEnvio antes de enviar.
 */
async function procesarAvisosDeFamilia(admin: Cliente, c: ContextoFamilia): Promise<void> {
  const { hoyAR, horaAR, mananaAR, resumen } = c;
  const hacerResumen = enVentanaResumenDia(horaAR);
  const hacerTurnos = enVentanaTurnoPersona(horaAR);
  const hacerStock = enVentanaStockPersona(horaAR);

  const medsDePersona = new Map<string, FilaMedicamento[]>();
  if (hacerResumen) {
    for (const m of c.deHoy) {
      const l = medsDePersona.get(m.usuario_id) ?? [];
      l.push(m);
      medsDePersona.set(m.usuario_id, l);
    }
  }
  const turnosManana = hacerTurnos ? c.turnos.filter((t) => t.fecha === mananaAR && TURNO_HORA.test(t.hora)) : [];
  // Turnos de hoy en condiciones de "Hoy a las…" (si ya hubo aviso la noche anterior se mira por cuidador, abajo).
  const ahoraMs = c.ahora.getTime();
  const turnosHoy = c.turnos.filter(
    (t) => t.fecha === hoyAR && TURNO_HORA.test(t.hora) && debeAvisarTurnoHoy({ faltanMin: minutosHastaTurno(t.fecha, t.hora, ahoraMs), horaAR, huboAvisoDiaAntes: false })
  );
  const stock = hacerStock ? c.stockBajo : [];

  const personaIds = [
    ...new Set([...medsDePersona.keys(), ...turnosManana.map((t) => t.usuario_id), ...turnosHoy.map((t) => t.usuario_id), ...stock.map((i) => i.usuario_id)]),
  ];
  if (personaIds.length === 0) return;

  const { data: vinculosData, error: errorVinculos } = await admin
    .from("vinculos_cuidador")
    .select("elder_id, cuidador_id, rol, relacion")
    .eq("estado", "aceptado")
    .in("elder_id", personaIds);
  if (errorVinculos) throw new Error(`No se pudieron leer los vínculos: ${errorVinculos.message}`);
  const cuidadoresDe = new Map<string, { cuidadorId: string; rol: RolCuidador; relacion: string | null }[]>();
  for (const v of (vinculosData ?? []) as { elder_id: string; cuidador_id: string | null; rol: string | null; relacion?: string | null }[]) {
    if (!v.cuidador_id) continue;
    const l = cuidadoresDe.get(v.elder_id) ?? [];
    l.push({ cuidadorId: v.cuidador_id, rol: v.rol === "ver" ? "ver" : "editar", relacion: v.relacion ?? null });
    cuidadoresDe.set(v.elder_id, l);
  }
  if (cuidadoresDe.size === 0) return;

  const cuidadorIds = [...new Set([...cuidadoresDe.values()].flatMap((l) => l.map((x) => x.cuidadorId)))];
  const prefsMapa = await obtenerPreferenciasDe(admin, cuidadorIds);
  const prefsDe = (id: string): PreferenciasAvisos => prefsMapa.get(id) ?? PREFERENCIAS_POR_DEFECTO;

  const { data: perfiles } = await admin.from("perfiles").select("id, nombre").in("id", [...cuidadoresDe.keys()]);
  const nombreDe = new Map<string, string>();
  for (const p of (perfiles ?? []) as { id: string; nombre: string | null }[]) {
    nombreDe.set(p.id, p.nombre?.trim().split(/\s+/)[0] || "Tu familiar");
  }
  const nombre = (id: string) => nombreDe.get(id) ?? "Tu familiar";

  // Resumen del día: "Elsa tomó 4 de 5 hoy" con las tomas REALES de hoy (AR).
  if (hacerResumen) {
    const ids = [...medsDePersona.values()].flat().map((m) => m.id);
    const tomadas = await tomadasHoyAR(admin, ids, hoyAR);
    const omitidas = await idsOmitidas(admin, ids, hoyAR);
    const sinAnotar = await medicionesNoAnotadasHoy(admin, [...medsDePersona.keys()], hoyAR, horaAR, diaSemanaDe(c.ahora));
    for (const [personaId, todos] of medsDePersona) {
      const cuidadores = cuidadoresDe.get(personaId);
      // Una toma anterior a cargar el remedio no se informa como sin confirmar.
      const meds = todos.filter((m) => tomadas.has(m.id) || existiaDosisDeHoy(m, hoyAR));
      if (!cuidadores || meds.length === 0) continue;
      const hechas = meds.filter((m) => tomadas.has(m.id)).length;
      const ordenadas = [...meds].sort((a, b) => a.hora_programada.localeCompare(b.hora_programada));
      // Las que dijo "No la tomé" van aparte: el cuidador se entera a la noche (decisión 2026-11-10).
      const pendientes = ordenadas
        .filter((m) => !tomadas.has(m.id) && !omitidas.has(m.id))
        .map((m) => ({ nombre: m.nombre, hora: m.hora_programada }));
      const noTomadas = ordenadas.filter((m) => omitidas.has(m.id)).map((m) => ({ nombre: m.nombre, hora: m.hora_programada }));
      for (const cu of cuidadores) {
        const silenciado = enSilencioNocturno(prefsDe(cu.cuidadorId), horaAR);
        if (!cuidadorRecibe("resumen_dia_persona", prefsDe(cu.cuidadorId), cu.rol, silenciado)) continue;
        if (!(await reclamarEnvio(admin, "resumen_dia_persona", refDeterminista(personaId, cu.cuidadorId), hoyAR, cu.cuidadorId))) continue;
        const payload = payloadResumenDia({
          personaId,
          personaNombre: nombre(personaId),
          tomadas: hechas,
          total: meds.length,
          pendientes,
          noTomadas,
          medicionesSinAnotar: sinAnotar.get(personaId) ?? [],
          fechaAR: hoyAR,
          rolDestino: cu.rol,
          relacion: cu.relacion,
        });
        await entregarAviso(
          admin,
          cu.cuidadorId,
          {
            tipo: "resumen_dia_persona",
            titulo: payload.title,
            cuerpo: payload.body,
            url: payload.url,
            personaId,
            datos: { personaId, tomadas: hechas, total: meds.length, tono: pendientes.length > 0 || (sinAnotar.get(personaId) ?? []).length > 0 ? "ambar" : "ok" },
          },
          payload
        );
        resumen.resumenDia++;
      }
    }
  }

  // Turno de la persona mañana.
  for (const t of turnosManana) {
    for (const cu of cuidadoresDe.get(t.usuario_id) ?? []) {
      const silenciado = enSilencioNocturno(prefsDe(cu.cuidadorId), horaAR);
      if (!cuidadorRecibe("turno_persona_dia_antes", prefsDe(cu.cuidadorId), cu.rol, silenciado)) continue;
      if (t.acompanado) {
        // Turno con "Voy a ir acompañado": reemplaza al aviso genérico (no llegan dos) y pide compañía.
        if (!(await reclamarEnvio(admin, "turno_acompanado_dia_antes", refDeterminista(t.usuario_id, cu.cuidadorId, t.id), t.fecha, cu.cuidadorId))) continue;
        const aviso = payloadTurnoAcompanadoDiaAntes({
          personaId: t.usuario_id,
          personaNombre: nombre(t.usuario_id),
          turnoId: t.id,
          especialidad: t.especialidad,
          hora: t.hora,
          llevar: t.llevar,
          rolDestino: cu.rol,
          relacion: cu.relacion,
        });
        await entregarAviso(
          admin,
          cu.cuidadorId,
          { tipo: "turno_acompanado_dia_antes", titulo: aviso.title, cuerpo: aviso.body, url: aviso.url, personaId: t.usuario_id, datos: { turnoId: t.id } },
          aviso
        );
        resumen.turnoPersona++;
        continue;
      }
      if (!(await reclamarEnvio(admin, "turno_persona_dia_antes", refDeterminista(t.usuario_id, cu.cuidadorId, t.id), t.fecha, cu.cuidadorId))) continue;
      const payload = payloadTurnoPersonaDiaAntes({
        personaId: t.usuario_id,
        personaNombre: nombre(t.usuario_id),
        turnoId: t.id,
        especialidad: t.especialidad,
        profesional: t.profesional,
        hora: t.hora,
        llevar: t.llevar,
        rolDestino: cu.rol,
        relacion: cu.relacion,
      });
      await entregarAviso(
        admin,
        cu.cuidadorId,
        { tipo: "turno_persona_dia_antes", titulo: payload.title, cuerpo: payload.body, url: payload.url, personaId: t.usuario_id, datos: { turnoId: t.id } },
        payload
      );
      resumen.turnoPersona++;
    }
  }

  // Turno de HOY de la persona que no tuvo aviso la noche anterior (lo cargaron hoy): "Hoy a las…".
  for (const t of turnosHoy) {
    for (const cu of cuidadoresDe.get(t.usuario_id) ?? []) {
      const silenciado = enSilencioNocturno(prefsDe(cu.cuidadorId), horaAR);
      if (!cuidadorRecibe("turno_persona_dia_antes", prefsDe(cu.cuidadorId), cu.rol, silenciado)) continue;
      const ref = refDeterminista(t.usuario_id, cu.cuidadorId, t.id);
      if (await existeEnvio(admin, "turno_persona_dia_antes", ref, t.fecha)) continue;
      if (await existeEnvio(admin, "turno_acompanado_dia_antes", ref, t.fecha)) continue;
      if (!(await reclamarEnvio(admin, "turno_persona_hoy", ref, t.fecha, cu.cuidadorId))) continue;
      const payload = payloadTurnoPersonaHoy({
        personaId: t.usuario_id,
        personaNombre: nombre(t.usuario_id),
        turnoId: t.id,
        especialidad: t.especialidad,
        profesional: t.profesional,
        hora: t.hora,
        acompanado: t.acompanado,
        llevar: t.llevar,
        rolDestino: cu.rol,
        relacion: cu.relacion,
      });
      await entregarAviso(
        admin,
        cu.cuidadorId,
        { tipo: "turno_persona_hoy", titulo: payload.title, cuerpo: payload.body, url: payload.url, personaId: t.usuario_id, datos: { turnoId: t.id } },
        payload
      );
      resumen.turnoPersona++;
    }
  }

  // Stock bajo de la persona, a sus cuidadores Admin (una vez por día por inventario).
  for (const i of stock) {
    for (const cu of cuidadoresDe.get(i.usuario_id) ?? []) {
      const silenciado = enSilencioNocturno(prefsDe(cu.cuidadorId), horaAR);
      if (!cuidadorRecibe("stock_bajo_persona", prefsDe(cu.cuidadorId), cu.rol, silenciado)) continue;
      if (!(await reclamarEnvio(admin, "stock_bajo_persona", refDeterminista(i.usuario_id, cu.cuidadorId, i.id), hoyAR, cu.cuidadorId))) continue;
      const payload = payloadStockPersona({
        personaId: i.usuario_id,
        personaNombre: nombre(i.usuario_id),
        inventarioId: i.id,
        nombre: i.nombre,
        stock: i.stock,
        fechaAR: hoyAR,
        forma: i.forma,
        rolDestino: cu.rol,
        relacion: cu.relacion,
      });
      await entregarAviso(
        admin,
        cu.cuidadorId,
        { tipo: "stock_bajo_persona", titulo: payload.title, cuerpo: payload.body, url: payload.url, personaId: i.usuario_id, datos: { inventarioId: i.id } },
        payload
      );
      resumen.stockPersona++;
    }
  }
}
