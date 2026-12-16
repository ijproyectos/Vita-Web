import "server-only";

import { tocaEnFecha, type ReglaToma } from "@/lib/medicamentos/frecuencia";

import { esEmailDeCuentaPorCodigo } from "@/lib/acceso-codigo/tipos";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  esDosisDeAyerVencida,
  existiaDosisDeHoy,
  existiaParaDosis,
  esDosisVencida,
  fechaAyerEnAR,
  fechaEnAR,
  horaEnAR,
  omitidasPorFecha,
} from "@/lib/medicamentos/nucleo";
import type { DiaSemana } from "@/lib/medicamentos/tipos";
import type { DosisVencida, ResultadoAlertaDosis } from "./tipos";

// Cliente `service_role` (lib/supabase/admin.ts) — este dominio opera
// cruzando usuarios (todos los elders con al menos un cuidador
// vinculado), algo que ninguna sesión de usuario normal puede hacer.
type Cliente = SupabaseClient;

const GRACIA_MIN_DEFAULT = 30;

type FilaMedicamento = ReglaToma & {
  id: string;
  usuario_id: string;
  nombre: string;
  dosis: string | null;
  unidad: string;
  hora_programada: string;
  dias_recurrentes: DiaSemana[] | null;
  fecha_fin?: string | null;
  // Vienen del "*": la regla de "ya existía" y el intervalo (066) las leen.
  created_at?: string;
  fecha_inicio?: string | null;
  intervalo_cantidad?: number | null;
  intervalo_unidad?: string | null;
};

/**
 * Detecta, a partir de un instante `ahora`, todas las dosis programadas
 * para hoy que superaron `hora_programada` + `graciaMin` minutos sin una
 * `medicamentos_tomas` confirmada, y resuelve los emails de los
 * cuidadores `aceptado` de cada elder para poder notificarlos.
 *
 * Pura detección: NO escribe en `alertas_dosis` ni envía ningún email —
 * eso es responsabilidad del cron route (Fase 3), que hace el
 * insert-con-dedupe antes de llamar a `enviarAlertaDosis`. Separarlo así
 * evita que esta función se vuelva no-idempotente si algún día se la
 * llama más de una vez para el mismo instante.
 *
 * Recibe un cliente `service_role` (`admin`) porque recorre medicamentos
 * de TODOS los elders con al menos un cuidador vinculado — ninguna RLS
 * de este proyecto permite eso desde una sesión de usuario.
 *
 * `marcarTomado()` (lib/medicamentos/nucleo.ts) graba
 * `medicamentos_tomas.fecha` con la fecha AR de la dosis (migración 032), la
 * misma que `hora_programada`, así que la confirmación se busca por
 * (dosis, fechaAR) sin ningún desfase con el día UTC.
 */
export async function detectarDosisVencidas(
  admin: Cliente,
  ahora: Date = new Date(),
  graciaMin: number = GRACIA_MIN_DEFAULT
): Promise<DosisVencida[]> {
  const horaAR = horaEnAR(ahora);

  const { data: medicamentos, error } = await admin
    .from("medicamentos")
    .select("*"); // "*": `fecha_fin` (052) puede no existir todavía y una columna pedida a mano tiraría el cron.

  if (error) throw new Error(`No se pudieron leer los medicamentos: ${error.message}`);

  // Espera antes de avisar al cuidador, por elder (preferencias_avisos, Fase 2
  // V7): solo se leen las filas con un valor distinto del default — quien no
  // tiene fila (o no la cambió) sigue con `graciaMin`, igual que antes. Si la
  // tabla no existe todavía (migración 020 sin aplicar) degrada a "todos
  // default".
  const graciaPorElder = new Map<string, number>();
  const { data: prefs, error: errorPrefs } = await admin
    .from("preferencias_avisos")
    .select("usuario_id, espera_cuidador_min")
    .neq("espera_cuidador_min", graciaMin);
  if (!errorPrefs) {
    for (const p of (prefs ?? []) as { usuario_id: string; espera_cuidador_min: number }[]) {
      graciaPorElder.set(p.usuario_id, p.espera_cuidador_min);
    }
  }

  // Cada candidato lleva la fecha AR de SU dosis: en la ventana de medianoche
  // (00:00-00:29 AR) también cuentan las de AYER sin tomar, y esas reclaman
  // el dedupe de `alertas_dosis` con la fecha de ayer para no chocar con la
  // misma dosis de hoy. Un medicamento puede aparecer dos veces (ayer y hoy).
  const hoyAR = fechaEnAR(ahora);
  const ayerAR = fechaAyerEnAR(ahora);
  type Candidato = FilaMedicamento & { fechaAR: string };
  const candidatos: Candidato[] = [];
  for (const m of (medicamentos ?? []) as FilaMedicamento[]) {
    const gracia = graciaPorElder.get(m.usuario_id) ?? graciaMin;
    if (tocaEnFecha(m, hoyAR) && existiaDosisDeHoy(m, hoyAR) && esDosisVencida(m.hora_programada, horaAR, gracia)) {
      candidatos.push({ ...m, fechaAR: hoyAR });
    }
    if (tocaEnFecha(m, ayerAR) && existiaParaDosis(m, ayerAR) && esDosisDeAyerVencida(m.hora_programada, horaAR, gracia)) {
      candidatos.push({ ...m, fechaAR: ayerAR });
    }
  }

  if (candidatos.length === 0) return [];

  // Solo importan los elders con al menos un cuidador `aceptado` — evita
  // procesar (y eventualmente notificar) dosis de elders que nadie cuida.
  const elderIds = [...new Set(candidatos.map((m) => m.usuario_id))];
  const { data: vinculos, error: errorVinculos } = await admin
    .from("vinculos_cuidador")
    .select("elder_id, cuidador_id, rol, relacion")
    .eq("estado", "aceptado")
    .in("elder_id", elderIds);

  if (errorVinculos) {
    throw new Error(`No se pudieron leer los vínculos de cuidador: ${errorVinculos.message}`);
  }

  const cuidadoresPorElder = new Map<string, string[]>();
  const rolPorVinculo = new Map<string, "editar" | "ver">();
  const relacionPorVinculo = new Map<string, string | null>();
  for (const v of (vinculos ?? []) as { elder_id: string; cuidador_id: string; rol?: string | null; relacion?: string | null }[]) {
    const lista = cuidadoresPorElder.get(v.elder_id) ?? [];
    lista.push(v.cuidador_id);
    cuidadoresPorElder.set(v.elder_id, lista);
    rolPorVinculo.set(`${v.elder_id}|${v.cuidador_id}`, v.rol === "ver" ? "ver" : "editar");
    relacionPorVinculo.set(`${v.elder_id}|${v.cuidador_id}`, v.relacion ?? null);
  }

  const conCuidadores = candidatos.filter((m) => cuidadoresPorElder.has(m.usuario_id));
  if (conCuidadores.length === 0) return [];

  const { data: tomas, error: errorTomas } = await admin
    .from("medicamentos_tomas")
    .select("medicamento_id, fecha")
    .eq("tomado", true)
    .in("fecha", [hoyAR, ayerAR])
    .in(
      "medicamento_id",
      conCuidadores.map((m) => m.id)
    );

  if (errorTomas) {
    throw new Error(`No se pudieron leer las tomas confirmadas: ${errorTomas.message}`);
  }

  // Por (dosis, fecha AR): la de ayer y la de hoy del mismo medicamento (ventana
  // de medianoche) se confirman por separado.
  const confirmadas = new Set(
    ((tomas ?? []) as { medicamento_id: string; fecha: string }[]).map((t) => `${t.medicamento_id}|${t.fecha}`)
  );
  // "No la tomé" (057) tampoco alerta: el cuidador se entera en el resumen de la noche.
  // Sin la migración no hay omitidas y todo sigue igual.
  const omitidas = await omitidasPorFecha(
    admin,
    conCuidadores.map((m) => m.id),
    [hoyAR, ayerAR]
  );
  for (const clave of omitidas) confirmadas.add(clave);
  const vencidas = conCuidadores.filter((m) => !confirmadas.has(`${m.id}|${m.fechaAR}`));
  if (vencidas.length === 0) return [];

  // Los emails solo hacen falta para el canal Resend (hoy apagado): sin
  // RESEND_API_KEY se evita una llamada a la API admin de auth por cuidador.
  // `auth.users` no es una tabla de `public`, así que se usa la API admin.
  const emailPorCuidador = new Map<string, string>();
  if (process.env.RESEND_API_KEY) {
    const idsCuidadores = [
      ...new Set(vencidas.flatMap((m) => cuidadoresPorElder.get(m.usuario_id) ?? [])),
    ];
    await Promise.all(
      idsCuidadores.map(async (id) => {
        const { data, error: errorUsuario } = await admin.auth.admin.getUserById(id);
        if (!errorUsuario && data?.user?.email && !esEmailDeCuentaPorCodigo(data.user.email)) emailPorCuidador.set(id, data.user.email);
      })
    );
  }

  // "ya le llegaron 2 avisos" (diseño): los avisos a la persona por esa toma y fecha.
  // Si la lectura falla, el aviso sale sin ese dato.
  const avisosPorDosis = new Map<string, number>();
  const { data: envios } = await admin
    .from("envios_avisos")
    .select("ref_id, fecha")
    .in("tipo", ["dosis_hora", "dosis_segundo"])
    .in("ref_id", vencidas.map((m) => m.id))
    .in("fecha", [hoyAR, ayerAR]);
  for (const e of (envios ?? []) as { ref_id: string; fecha: string }[]) {
    const clave = `${e.ref_id}|${e.fecha}`;
    avisosPorDosis.set(clave, (avisosPorDosis.get(clave) ?? 0) + 1);
  }

  // Nombre de cada elder para el texto del push ("Elsa todavía no tomó…").
  // `perfiles` solo es legible con service_role desde acá (RLS de fila).
  const nombrePorElder = new Map<string, string>();
  const { data: perfiles } = await admin
    .from("perfiles")
    .select("id, nombre")
    .in("id", [...new Set(vencidas.map((m) => m.usuario_id))]);
  for (const p of (perfiles ?? []) as { id: string; nombre: string | null }[]) {
    const primero = p.nombre?.trim().split(/\s+/)[0];
    if (primero) nombrePorElder.set(p.id, primero);
  }

  return vencidas.map((m) => {
    const cuidadorIds = cuidadoresPorElder.get(m.usuario_id) ?? [];
    return {
      medicamentoId: m.id,
      elderId: m.usuario_id,
      nombre: m.nombre,
      dosis: m.dosis,
      unidad: m.unidad,
      horaProgramada: m.hora_programada,
      fechaAR: m.fechaAR,
      elderNombre: nombrePorElder.get(m.usuario_id) ?? "Tu familiar",
      cuidadorIds,
      rolPorCuidador: Object.fromEntries(cuidadorIds.map((id) => [id, rolPorVinculo.get(`${m.usuario_id}|${id}`) ?? "editar"])),
      relacionPorCuidador: Object.fromEntries(cuidadorIds.map((id) => [id, relacionPorVinculo.get(`${m.usuario_id}|${id}`) ?? null])),
      avisosEnviados: avisosPorDosis.get(`${m.id}|${m.fechaAR}`) ?? 0,
      destinatarios: cuidadorIds
        .map((id) => emailPorCuidador.get(id))
        .filter((email): email is string => Boolean(email)),
    };
  });
}

// Vitapp todavía no tiene un dominio propio verificado en Resend — mismo
// estado que ANTHROPIC_API_KEY antes de este pase: la infraestructura de
// envío (dominio verificado + RESEND_API_KEY en Netlify) es una acción
// pendiente del usuario, no algo que este código pueda resolver. El
// remitente se deja como constante documentada, a ajustar cuando el
// dominio esté verificado en Resend.
const REMITENTE_ALERTAS = "vita <alertas@vitappweb.netlify.app>";
const ENDPOINT_RESEND = "https://api.resend.com/emails";

/**
 * Envía el email de "dosis vencida" a los cuidadores de una `DosisVencida`
 * ya detectada. Nunca lanza — mismo criterio que
 * transcribirAudio/generarAudio (lib/voz/nucleo.ts): si falta
 * RESEND_API_KEY, si no hay destinatarios, o si la API de Resend falla,
 * devuelve `{error}` y quien llama decide qué hacer (el cron route marca
 * `alertas_dosis.estado = 'error'`, sin reintentar, para proteger el cap
 * diario de envíos).
 */
export async function enviarAlertaDosis(dosis: DosisVencida): Promise<ResultadoAlertaDosis> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    return { error: "El envío de alertas por email no está disponible en este momento." };
  }

  if (dosis.destinatarios.length === 0) {
    return { error: "No hay cuidadores para notificar de esta dosis." };
  }

  const dosisTexto = dosis.dosis ? ` (${dosis.dosis} ${dosis.unidad})` : "";

  try {
    const respuesta = await fetch(ENDPOINT_RESEND, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: REMITENTE_ALERTAS,
        to: dosis.destinatarios,
        subject: `Dosis sin confirmar: ${dosis.nombre}`,
        text: `${dosis.nombre}${dosisTexto} estaba programada para las ${dosis.horaProgramada} y todavía no se registró como tomada.`,
      }),
    });

    if (!respuesta.ok) {
      const detalle = await respuesta.text().catch(() => "");
      return { error: `No se pudo enviar la alerta (${respuesta.status}). ${detalle}`.trim() };
    }

    return { enviados: dosis.destinatarios.length };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Error de red al enviar la alerta." };
  }
}
