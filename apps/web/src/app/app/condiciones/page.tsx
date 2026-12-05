import { requireUser } from "@/lib/dal";
import { obtenerPerfilCacheado } from "@/lib/perfil/cacheado";
import { obtenerPerfilActivo, precargarPerfilActivo } from "@/lib/familia/perfil-activo";
import { BannerPerfil } from "@/components/vita/banner-perfil";
import { TopBar } from "../top-bar";
import { CondicionesView } from "./vista";

// Condiciones y alergias (V7): dos pestañas, edición y baja en la propia fila,
// alta con sugerencias. Ver (Perfil → Mi salud → Condiciones y alergias).
export default async function CondicionesPage() {
  precargarPerfilActivo();
  await requireUser();
  const activo = await obtenerPerfilActivo();
  const perfil = await obtenerPerfilCacheado(activo.id).catch(() => null);

  return (
    <div className="flex flex-col gap-5 px-[18px] pb-10 pt-1.5">
      <TopBar volverA="/app/mi-salud" eyebrow={activo.esPropio ? "Mi estado" : `Estado de ${activo.nombre.split(" ")[0]}`} title="Condiciones y alergias" />
      <BannerPerfil perfil={activo} />
      <CondicionesView
        condiciones={perfil?.condiciones ?? []}
        alergias={perfil?.alergias ?? []}
        puedeEditar={activo.rol === "editar"}
      />
    </div>
  );
}
