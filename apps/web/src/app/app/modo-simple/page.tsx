import { requireUser } from "@/lib/dal";
import { createClient } from "@/lib/supabase/server";
import * as medicamentos from "@/lib/medicamentos/nucleo";
import { obtenerPerfilCacheado } from "@/lib/perfil/cacheado";
import { momentoDelDia, normalizarHora } from "@/lib/rutina/momento";
import { fechaLargaEnAR, saludoEnAR } from "@/lib/rutina/formato";
import { listarRecordatoriosPendientes } from "@/lib/notificaciones/recordatorios";
import { obtenerPrefs } from "@/lib/modo-simple/nucleo";
import { medicionesParaMostrar, medirDeHoy, proximoGrupoPendiente, proximoTurnoParaCharla, turnoParaMostrar } from "@/lib/modo-simple/datos";
import { medirQueToca } from "@/lib/modo-simple/medir";
import { filasHoy } from "@/lib/modo-simple/seleccion";
import type { PrefsModoSimple } from "@/lib/modo-simple/tipos";
import { Pantalla } from "./pantalla";
import { conRespaldo } from "@/lib/con-respaldo";
import { listarMisCuidadores } from "@/lib/familia/nucleo";

// Mismo margen de gracia que va a usar el cron de dosis vencidas (PR5,
// `detectarDosisVencidas(admin, ahora, graciaMin=30)` en el diseño) — acá
// solo decide qué fase muestra esta pantalla ("alertado"), nunca dispara
// ningún email: ese camino es enteramente server-side y asíncrono (cron +
// Resend), desacoplado de si esta pantalla está abierta o no. Si PR5 llega
// a exportar esta constante desde un módulo compartido, conviene tomarla
// de ahí en vez de repetirla acá.
const GRACIA_MIN = 30;

// Lo accesorio (perfil, turno, mediciones, recordatorios) nunca tumba la pantalla: si falla,
// esa parte no se muestra y las pastillas siguen. Solo las tomas de hoy son esenciales.
export default async function ModoSimplePage() {
  const usuario = await requireUser();
  const supabase = await createClient();

  const ahoraHHMM = medicamentos.horaEnAR();
  // TODO en un solo viaje a la base. Turno y mediciones se piden sin esperar a las preferencias y se descartan si
  // esa sección está apagada (antes esperaban a las preferencias: una tanda más). "No la tomé" (057): esas dosis ya no
  // se piden (sin la migración, vacío). Medianoche (00:00-00:30 AR): la dosis de AYER sin tomar va primero, como
  // "Era ayer" en el resto de la app; fuera de la ventana listarVencidasDeAyer no consulta nada.
  const [todasHoy, perfil, config, cuidadores, omitidasHoy, vencidasAyer, turnoLeido, medicionesLeidas, medirLeido, turnoProximoLeido] = await Promise.all([
    medicamentos.listarHoy(supabase, usuario.id),
    conRespaldo(obtenerPerfilCacheado(usuario.id), null, "el perfil"),
    obtenerPrefs(supabase, usuario.id),
    // Sin nadie que la cuide en vita, Ayuda llama directo al contacto de emergencia.
    conRespaldo(listarMisCuidadores(supabase), [], "los cuidadores"),
    medicamentos.idsOmitidasDePersona(supabase, usuario.id, medicamentos.fechaEnAR()),
    medicamentos.listarVencidasDeAyer(supabase, usuario.id),
    conRespaldo(turnoParaMostrar(supabase, usuario.id), null, "el turno"),
    conRespaldo(medicionesParaMostrar(supabase, usuario.id), null, "las mediciones"),
    // "Es hora de medirte…": del plan de monitoreo, como un recordatorio de pastilla.
    conRespaldo(medirDeHoy(supabase, usuario.id), [], "el plan de mediciones"),
    // Solo para la respuesta hablada de la charla: sin "ver turnos" no se menciona ninguno.
    conRespaldo(proximoTurnoParaCharla(supabase, usuario.id, ahoraHHMM), null, "el próximo turno"),
  ]);
  // Una toma anterior a cargar el remedio no está vencida ni se olvidó.
  const hoy = todasHoy.filter((m) => m.tomado || medicamentos.existiaDosisDeHoy(m));
  const turno = config.ver_turnos ? turnoLeido : null;
  const mediciones = config.ver_mediciones ? medicionesLeidas : null;
  const medirHoy = config.ver_mediciones ? medirLeido : [];
  const turnoProximo = config.ver_turnos ? turnoProximoLeido : null;
  const pendienteHoy = proximoGrupoPendiente(hoy.filter((m) => !omitidasHoy.has(m.id)), ahoraHHMM);
  // La dosis de ayer se marca con la fecha de ayer.
  const omitidasAyer = vencidasAyer.length
    ? await medicamentos.idsOmitidas(supabase, vencidasAyer.map((m) => m.id), medicamentos.fechaAyerEnAR())
    : new Set<string>();
  const deAyer = vencidasAyer
    .filter((m) => !omitidasAyer.has(m.id))
    .sort((a, b) => a.hora_programada.localeCompare(b.hora_programada));
  const fechaDosis = deAyer.length > 0 ? medicamentos.fechaAyerEnAR() : null;
  const { resto } = pendienteHoy;
  const enGrupo = deAyer.length > 0 ? deAyer : pendienteHoy.enGrupo;
  const primera = deAyer.length > 0 ? deAyer[0] : pendienteHoy.primera;
  const momento = deAyer.length > 0 ? momentoDelDia(deAyer[0].hora_programada) : pendienteHoy.momento;

  const cabecera = {
    usuarioId: usuario.id,
    nombre: perfil?.nombre?.trim() || "",
    saludo: saludoEnAR(),
    fechaTexto: fechaLargaEnAR(),
    // Ayuda llama a quien eligió quien configuró el modo simple; si no, al
    // contacto de emergencia del perfil.
    telefonoAyuda: config.llamar_telefono ?? (perfil?.contacto_emergencia_telefono?.trim() || null),
    nombreAyuda: config.llamar_telefono ? config.llamar_nombre : perfil?.contacto_emergencia_nombre?.trim() || null,
    config: config satisfies PrefsModoSimple,
    tieneFamilia: cuidadores.length > 0,
    turno,
    mediciones,
    medirAhora: medirQueToca(medirHoy, ahoraHHMM),
    turnoProximo,
    medsHoy: hoy.map((m) => ({ nombre: m.nombre, hora_programada: m.hora_programada, tomado: m.tomado })),
  };

  // Dosis de hoy de una hora anterior sin marcar: "Te olvidaste…" (con una dosis de ayer en la
  // tarjeta, ninguna de hoy es "ahora").
  const filas = filasHoy(hoy, omitidasHoy, new Set(fechaDosis ? [] : enGrupo.map((m) => m.id)), ahoraHHMM);
  const olvidadas = filas.filter((f) => f.estado === "se-paso").map((f) => ({ id: f.id, nombre: f.nombre, hora: f.hora }));
  // Lo próximo de hoy (pastilla o medición) para "La próxima es a las X".
  const proximaHora =
    [
      ...resto.map((m) => normalizarHora(m.hora_programada) ?? ""),
      ...medirHoy.filter((i) => i.valor === null).map((i) => i.hora),
    ]
      .filter((h) => h > ahoraHHMM)
      .sort()[0] ?? null;
  const vencida = deAyer.length > 0 || (primera ? medicamentos.esDosisVencida(primera.hora_programada, ahoraHHMM, GRACIA_MIN) : false);
  // Los recordatorios del familiar son de las dosis de hoy: con una de ayer en pantalla no se muestran.
  const recordatorios =
    !fechaDosis && enGrupo.length ? await conRespaldo(listarRecordatoriosPendientes(supabase, usuario.id, pendienteHoy.enGrupo), [], "los recordatorios") : [];

  return (
    <Pantalla
      // key por ids del grupo: al confirmar, el grupo pendiente cambia (u
      // desaparece) y esto fuerza un remount limpio del estado de la
      // pantalla (fase, audio desbloqueado) en vez de arrastrar el estado
      // del grupo anterior.
      key={(fechaDosis ? "ayer:" : "") + (enGrupo.map((m) => m.id).join(",") || "descanso")}
      fechaDosis={fechaDosis}
      {...cabecera}
      grupo={enGrupo.map((m) => ({
        id: m.id,
        nombre: m.nombre,
        dosis: m.dosis,
        unidad: m.unidad,
        horaProgramada: m.hora_programada,
      }))}
      momento={momento}
      olvidadas={olvidadas}
      proximaHora={proximaHora}
      vencida={vencida}
      recordatorios={recordatorios}
    />
  );
}
