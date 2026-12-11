import Link from "next/link";
import { requireUser } from "@/lib/dal";
import { createClient } from "@/lib/supabase/server";
import * as medicamentos from "@/lib/medicamentos/nucleo";
import { agruparMedicamentos } from "@/lib/medicamentos/tipos";
import { obtenerPerfilActivo, precargarPerfilActivo } from "@/lib/familia/perfil-activo";
import { BannerPerfil } from "@/components/vita/banner-perfil";
import { VitaIcon } from "@/lib/vita-icons";
import { TopBar } from "../top-bar";
import { cargarDatosDetalleMedicamento } from "@/lib/rutina/detalle-datos";
import * as inventario from "@/lib/inventario/nucleo";
import { ListaMedicamentos, type StockPorFila } from "./lista";

// Mis medicamentos (V7): un renglón por medicamento con sus horarios, lápiz
// para editarlo en la propia fila y papelera. `?editar=<id>` abre esa fila ya
// en edición (la hoja de detalle de la Rutina enlaza acá).
export default async function MedicamentosPage(props: PageProps<"/app/medicamentos">) {
  precargarPerfilActivo();
  await requireUser();
  const supabase = await createClient();
  const activo = await obtenerPerfilActivo();
  // Remedios y stock juntos (antes iban de a uno); el detalle necesita la lista, así que va después.
  const [todos, gruposStock] = await Promise.all([
    medicamentos.listarTodos(supabase, activo.id),
    inventario.listarGruposSeguro(supabase, activo.id),
  ]);
  const grupos = agruparMedicamentos(todos);
  const detalle = await cargarDatosDetalleMedicamento(supabase, activo.id, todos);
  const stocks: StockPorFila = {};
  for (const g of gruposStock) {
    if (!g.inventario) continue;
    for (const id of g.medicamentoIds) stocks[id] = { stock: g.inventario.stock, porToma: g.inventario.pastillas_por_toma };
  }

  const pedido = (await props.searchParams)?.editar;
  const editarId = Array.isArray(pedido) ? pedido[0] : pedido;
  const grupoAEditar = editarId ? grupos.find((g) => g.filas.some((f) => f.id === editarId))?.id : undefined;
  const puedeEditar = activo.rol === "editar";

  return (
    <div className="flex flex-col gap-5 px-[18px] pb-10 pt-1.5">
      <TopBar volverA="/app/mi-salud"
        eyebrow={activo.esPropio ? "Mi salud" : `Salud de ${activo.nombre.split(" ")[0]}`}
        title={activo.esPropio ? "Mis medicamentos" : `Medicamentos de ${activo.nombre.split(" ")[0]}`}
      />
      <BannerPerfil perfil={activo} />

      <ListaMedicamentos
        grupos={grupos.map((g) => ({ id: g.id, filas: g.filas }))}
        editarInicial={puedeEditar ? grupoAEditar : undefined}
        puedeEditar={puedeEditar}
        perfil={activo}
        detalle={detalle}
        stocks={stocks}
      />

      {puedeEditar && (
        <Link
          href="/app/agregar-medicamento"
          className="flex items-center justify-center gap-2 rounded-full bg-primary py-[15px] font-heading text-sm font-extrabold text-primary-foreground shadow-cta"
        >
          <VitaIcon name="plus" size={16} strokeWidth={2.6} />
          Agregar medicamento
        </Link>
      )}
    </div>
  );
}
