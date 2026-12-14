import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import * as medicamentos from "@/lib/medicamentos/nucleo";
import * as inventarioNucleo from "@/lib/inventario/nucleo";
import { PASTILLAS_POR_TOMA_MAXIMO, STOCK_MAXIMO } from "@/lib/inventario/tipos";
import { leerTomas, leerPlanMedicamento } from "@/lib/medicamentos/formulario";
import { mensajeSeguroMedicamento } from "@/lib/medicamentos/duplicados";
import type { EstadoAccion } from "@/lib/acciones";

// Alta de un medicamento desde el formulario compartido
// (components/vita/formulario-medicamento.tsx). La usan "Agregar medicamento"
// (perfil activo) y la charla del onboarding (propio o persona a cargo); quien
// llama ya autorizó a `usuarioId`. Nunca lanza.
export async function altaDesdeFormulario(supabase: SupabaseClient, usuarioId: string, formData: FormData): Promise<EstadoAccion> {
  const nombre = String(formData.get("nombre") ?? "").trim();
  const dosis = String(formData.get("dosis") ?? "").trim();
  const unidad = String(formData.get("unidad") ?? "mg");
  const frecuencia = String(formData.get("frecuencia") ?? "");
  let tomas: ReturnType<typeof leerTomas>;
  try {
    tomas = leerTomas(formData);
  } catch (e) {
    return { status: "error", message: mensajeSeguroMedicamento(e, "Revisá los horarios.") };
  }
  const duracion = String(formData.get("duracion") ?? "");
  const notas = String(formData.get("notas") ?? "").trim();

  if (!nombre || tomas.length === 0) {
    return { status: "error", message: "El nombre y al menos un horario son obligatorios." };
  }

  // Stock contado desde "Mis pastillas" (medicamento nuevo detectado en un
  // blister): llega como campos ocultos y se valida acá, en el borde.
  const stockCrudo = String(formData.get("stockInicial") ?? "").trim();
  const porTomaCrudo = String(formData.get("pastillasPorToma") ?? "").trim();
  const stockInicial = Number(stockCrudo);
  const porToma = Number(porTomaCrudo || "1");
  const hayStock =
    stockCrudo !== "" &&
    Number.isFinite(stockInicial) &&
    stockInicial >= 0 &&
    stockInicial <= STOCK_MAXIMO &&
    Number.isInteger(porToma) &&
    porToma >= 1 &&
    porToma <= PASTILLAS_POR_TOMA_MAXIMO;

  try {
    const filas = await medicamentos.agregarMultiMomento(supabase, usuarioId, {
      nombre,
      dosis: dosis || null,
      unidad,
      tomas,
      ...leerPlanMedicamento(formData),
      frecuencia: frecuencia || null,
      duracion: duracion || null,
      notas: notas || null,
    });

    // Best-effort: el medicamento ya existe; si el stock no se pudo guardar
    // (p. ej. migración 014 sin aplicar) se puede volver a contar desde Mis pastillas.
    if (hayStock && filas[0]) {
      try {
        await inventarioNucleo.guardar(supabase, usuarioId, {
          medicamentoId: filas[0].id,
          stock: stockInicial,
          pastillasPorToma: porToma,
        });
      } catch {
        /* se ignora a propósito, ver comentario */
      }
    }
  } catch (e) {
    return { status: "error", message: mensajeSeguroMedicamento(e, "No pudimos guardar el medicamento. Probá de nuevo.") };
  }

  return { status: "success" };
}
