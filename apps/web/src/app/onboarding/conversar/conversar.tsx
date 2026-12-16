"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import type { UsoApp } from "@/lib/perfil/tipos";
import { CLASES_COLOR } from "@/lib/familia/colores";
import type { ColorPerfil } from "@/lib/familia/tipos";
import { generarCodigoAccesoAction } from "@/app/cuidar/[elderId]/actions";
import { fechaISOEnAR } from "@/lib/rutina/formato";
import { VitaIcon } from "@/lib/vita-icons";
import { SelectorFechaRueda } from "@/components/vita/selector-fecha-rueda";
import { AgregarSaludCharla } from "@/components/vita/agregar-salud";
import { TarjetaRemedioCharla, type RemedioGuardado } from "./remedio-charla";
import { anioInicialRueda, nombreEscrito, textoFechaElegida } from "@/lib/onboarding/rueda-fecha";
import { accionAlDecirNo, estadoVacio, leerRemediosDictados, leerRespuestaRemedios, mezclarEstado, proximoPaso, type EstadoPersona, type PasoConversacion, type RemedioDictado } from "@/lib/onboarding/conversacion";
import {
  anioDeNacimiento,
  combinarPartes,
  edadDeNacimiento,
  leerEdad,
  leerPartesFecha,
  mensajeNacimientoInvalido,
  PARTES_VACIAS,
  requiereConfirmarEdad,
  resolverNacimiento,
  textoDeNacimiento,
  type Nacimiento,
  type PartesFecha,
} from "@/lib/onboarding/nacimiento";
import { Burbuja, CampoEntrada, ChipBoton, EncabezadoConversar, PuntosEscribiendo, TarjetaCodigoCompartir, type Mensaje } from "./componentes";
import {
  crearPerfilFamiliarAction,
  finalizarOnboardingAction,
  guardarAlergiasPropiasAction,
  guardarCondicionesPropiasAction,
  crearMedicamentoCharlaAction,
  guardarNacimientoAction,
  leerNacimientoAction,
  marcarUsoAmbosAction,
} from "./actions";
import { horasDeRemedio, remediosVisibles } from "./medicamento-guiado";

// Onboarding conversacional (camino único — ver pantallas/ingreso /Ingreso1-3.jpeg,
// la referencia visual/de flujo).
//
// Qué se pregunta lo decide UN estado por persona (`EstadoPersona`, ver
// lib/onboarding/conversacion.ts): cada respuesta lo actualiza y `avanzar`
// pregunta solo lo que todavía falta. Nada encadena "este paso, después aquel":
// por eso un dato ya dado no se vuelve a pedir, venga el flujo por donde venga.
//
// Todo el estado async vive en handlers de evento (clicks, envío del
// CampoEntrada) — nunca en el cuerpo de un efecto — así que ningún
// setState de acá dispara react-hooks/set-state-in-effect (ver
// CLAUDE.md). El único useEffect real es el de autoscroll, que no hace
// setState.

// "¿Tomás algún remedio?" se responde con chips; el resto, con widgets.
type PasoChips = "med";
const OPCIONES_CHIPS: Record<PasoChips, readonly string[]> = { med: ["Sí", "No", "Saltear"] };

type RemedioResumen = { titulo: string; tomas: string[] };

// Lo ya guardado, para la tarjeta de resumen del final.
type ResumenPropio = { cond: string[]; alergias: string[]; meds: RemedioResumen[] };
const RESUMEN_VACIO: ResumenPropio = { cond: [], alergias: [], meds: [] };

const RELACIONES = ["Mamá", "Papá", "Hijo/a", "Pareja", "Abuelo/a", "Otro"] as const;
const ETIQUETA_COLOR: Record<ColorPerfil, string> = { teal: "verde agua", violeta: "violeta", ambar: "ámbar", rosa: "rosa", azul: "azul" };

function articuloRelacion(relacion: string): string {
  if (relacion === "Mamá") return "tu mamá";
  if (relacion === "Papá") return "tu papá";
  if (relacion === "Hijo/a") return "tu hijo o hija";
  if (relacion === "Pareja") return "tu pareja";
  if (relacion === "Abuelo/a") return "tu abuela o abuelo";
  return "esa persona";
}

type Clave = "persona" | "vos";
type ContextoNacimiento = { quien: "persona"; relacion: string; nombre: string } | { quien: "vos" };
type MotivoNacimiento = "nada" | "solo-anio" | "solo-edad" | "invalido";

type Vista =
  | { tipo: "relacion" }
  // Nombre de la persona a cargo (texto); la fecha se pide después con la rueda.
  | { tipo: "nombre"; relacion: string }
  | { tipo: "nombre-edad-manual"; relacion: string; nombreSugerido: string; nacimientoSugerido: string }
  // Fecha de nacimiento (o edad): se pregunta, se completa UNA vez si falta algo y se sigue.
  | { tipo: "nacimiento"; ctx: ContextoNacimiento; partes: PartesFecha; edad: number | null; motivo: MotivoNacimiento; insistio: boolean }
  | { tipo: "edad-confirmar"; ctx: ContextoNacimiento; nac: Nacimiento }
  | { tipo: "consentimiento"; nombre: string; autorizado: boolean }
  // Remedios: cuál -> de cuánto -> horas (tarjeta) -> "¿Tomás otro?". "Listo" guarda todos.
  | { tipo: "med-form"; n: number }
  | { tipo: "handoff-vos" }
  | { tipo: "multi"; paso: "cond" | "alergia" }
  | { tipo: "chips"; paso: PasoChips }
  | { tipo: "resumen-propio" }
  | { tipo: "compartir" }
  // El código ya quedó en el historial; solo falta el botón para seguir.
  | { tipo: "codigo-seguir" }
  // Transición en curso (sin controles): evita tocar algo de un paso ya contestado.
  | { tipo: "espera" }
  | { tipo: "fin" };

/** La pregunta de un paso del estado: lo que dice vita y el control que se muestra. `quien` = nombre en tercera persona, o null ("vos"). */
function armarPregunta(paso: PasoConversacion, quien: string | null): { textos: string[]; vista: Vista } {
  const q = (tercera: (nombre: string) => string, propia: string) => (quien ? tercera(quien) : propia);
  switch (paso) {
    case "nacimiento":
      return {
        textos: ["¿Cuándo naciste? Elegí la fecha abajo o escribila. Si preferís no decirla, salteá."],
        vista: { tipo: "nacimiento", ctx: { quien: "vos" }, partes: PARTES_VACIAS, edad: null, motivo: "nada", insistio: false },
      };
    case "condiciones":
      return {
        textos: [q((n) => `¿${n} tiene alguna condición de salud?`, "¿Tenés alguna condición de salud?")],
        vista: { tipo: "multi", paso: "cond" },
      };
    case "alergias":
      return {
        textos: [q((n) => `¿${n} tiene alguna alergia?`, "¿Tenés alguna alergia?")],
        vista: { tipo: "multi", paso: "alergia" },
      };
    case "remedios":
      return {
        textos: [q((n) => `¿${n} toma algún remedio?`, "¿Tomás algún remedio?")],
        vista: { tipo: "chips", paso: "med" },
      };
  }
}

function armarArranque(usoApp: UsoApp, estadoVos: EstadoPersona): { mensajes: Mensaje[]; vista: Vista } {
  if (usoApp !== "yo") {
    return {
      mensajes: [
        { id: "vita-0", from: "vita", texto: "¡Hola! Soy vita. Te hago unas preguntas cortas. Lo que no sepas o no quieras contestar ahora, lo podés completar después." },
        { id: "vita-1", from: "vita", texto: "Empecemos por la persona que cuidás. ¿Quién es?" },
      ],
      vista: { tipo: "relacion" },
    };
  }
  const retoma = JSON.stringify(estadoVos) !== JSON.stringify(estadoVacio());
  const textos = ["¡Hola! Soy vita.", retoma ? "Retomamos donde quedamos." : "Te hago unas preguntas cortas para armar tu perfil. Podés saltear cualquiera y completarla después."];
  const paso = proximoPaso(estadoVos);
  let vista: Vista;
  if (!paso) {
    textos.push("Ya tengo todo lo que necesito de vos.");
    vista = { tipo: "resumen-propio" };
  } else {
    const p = armarPregunta(paso, null);
    textos.push(...p.textos);
    vista = p.vista;
  }
  return { mensajes: textos.map((texto, i) => ({ id: `vita-${i}`, from: "vita" as const, texto })), vista };
}

/** Pide lo que falta de un nacimiento a medio leer (se usa una sola vez por persona). */
function pedidoDeDetalle(ctx: ContextoNacimiento, nac: Nacimiento): string {
  const sujeto = ctx.quien === "persona" ? ctx.nombre : "vos";
  if (nac.tipo === "solo-anio") {
    return `Nació en ${nac.anio}. ¿Sabés el día y el mes? Elegilos abajo. Si no, tocá "No sé el día".`;
  }
  if (nac.tipo === "solo-edad") {
    return ctx.quien === "persona"
      ? `¿Sabés la fecha de nacimiento de ${ctx.nombre}? Así le puedo avisar el día de su cumpleaños. Si solo sabés la edad, tocá "Solo sé la edad".`
      : `¿Sabés tu fecha de nacimiento? Así te puedo saludar el día de tu cumpleaños. Si solo sabés la edad, tocá "Solo sé la edad".`;
  }
  return `No llegué a leer la fecha${ctx.quien === "persona" ? ` de ${sujeto}` : ""}. Elegila abajo o escribila como día/mes/año, por ejemplo 12/3/1950. Si no, tocá Saltear.`;
}

function etiquetaSaltearNacimiento(motivo: MotivoNacimiento): string {
  if (motivo === "solo-anio") return "No sé el día";
  if (motivo === "solo-edad") return "Solo sé la edad";
  return "Saltear";
}

export function ConversarOnboarding({ usoApp, estadoInicial }: { usoApp: UsoApp; estadoInicial: EstadoPersona }) {
  const dosTabs = usoApp !== "yo";

  const [arranque] = useState(() => armarArranque(usoApp, estadoInicial));
  const [mensajes, setMensajes] = useState<Mensaje[]>(arranque.mensajes);
  const [escribiendo, setEscribiendo] = useState(false);
  const [vista, setVista] = useState<Vista>(arranque.vista);
  const [resumen, setResumen] = useState<ResumenPropio>(RESUMEN_VACIO);
  const [hayAvance, setHayAvance] = useState(false);
  const [tabActiva, setTabActiva] = useState<"persona" | "vos">("persona");
  const [personaCompleta, setPersonaCompleta] = useState(false);
  const [nombrePersona, setNombrePersona] = useState<string | null>(null);
  const [nacimientoPersona, setNacimientoPersona] = useState<Nacimiento | null>(null);
  const [relacionPersona, setRelacionPersona] = useState<string | null>(null);
  const [colorPersona, setColorPersona] = useState<ColorPerfil>("violeta");
  const [personaId, setPersonaId] = useState<string | null>(null);

  // Qué se sabe de cada persona. El ref es la lectura síncrona dentro de un
  // mismo handler; el state solo existe para volver a renderizar.
  const estadosRef = useRef<Record<Clave, EstadoPersona>>({ persona: estadoVacio(), vos: estadoInicial });
  const [, setEstados] = useState<Record<Clave, EstadoPersona>>({ persona: estadoVacio(), vos: estadoInicial });

  const scrollRef = useRef<HTMLDivElement>(null);
  const idRef = useRef(1);
  // Remedios guardados en esta ronda (para el cierre) y número de formulario.
  const remediosRonda = useRef(0);
  // Remedios dictados o escritos en la barra: la tarjeta los abre de a uno.
  const [dictados, setDictados] = useState<RemedioDictado[]>([]);
  const formMed = useRef(0);
  // El aviso de "contar pastillas por foto" se dice una sola vez por recorrido.
  const avisoPastillasDicho = useRef(false);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [mensajes, escribiendo]);

  // Sobre quién se está preguntando: la persona a cargo (tab 1) o uno mismo
  // (tab 2, o el recorrido "yo"). `quien` es el nombre para hablar en tercera
  // persona; null = segunda persona ("vos").
  const esPersona = dosTabs && tabActiva === "persona";
  const clave: Clave = esPersona ? "persona" : "vos";
  const quien = esPersona ? nombrePersona ?? "esa persona" : null;
  const q = (tercera: (nombre: string) => string, propia: string) => (quien ? tercera(quien) : propia);

  function nuevoId(): string {
    return `m-${idRef.current++}`;
  }

  function agregarBurbujaUsuario(texto: string) {
    setMensajes((prev) => [...prev, { id: nuevoId(), from: "user", texto }]);
  }

  function agregarBurbujaVita(texto: string) {
    setMensajes((prev) => [...prev, { id: nuevoId(), from: "vita", texto }]);
  }

  // Deja un widget en el historial como tarjeta de solo lectura.
  function agregarTarjeta(tarjeta: ReactNode) {
    setMensajes((prev) => [...prev, { id: nuevoId(), from: "vita", texto: "", tarjeta }]);
  }

  function decir(...textos: string[]) {
    const nuevos: Mensaje[] = textos.map((texto) => ({ id: nuevoId(), from: "vita", texto }));
    setMensajes((prev) => [...prev, ...nuevos]);
  }

  // ---- Estado de lo ya respondido -------------------------------------------

  function actualizarEstado(c: Clave, parcial: Partial<EstadoPersona>) {
    estadosRef.current = { ...estadosRef.current, [c]: mezclarEstado(estadosRef.current[c], parcial) };
    setEstados(estadosRef.current);
  }

  // Una persona nueva arranca de cero (la anterior ya quedó guardada).
  function reiniciarEstado(c: Clave, parcial: Partial<EstadoPersona>) {
    estadosRef.current = { ...estadosRef.current, [c]: mezclarEstado(estadoVacio(), parcial) };
    setEstados(estadosRef.current);
  }

  /** Pregunta lo PRIMERO que falta de esa persona; si no falta nada, cierra con el resumen. */
  function avanzar(c: Clave, previos: string[] = []) {
    const paso = proximoPaso(estadosRef.current[c]);
    if (!paso) {
      if (previos.length) decir(...previos);
      mostrarResumenFinal(c);
      return;
    }
    const pregunta = armarPregunta(paso, c === "persona" ? nombrePersona ?? "esa persona" : null);
    // El "Anotado."/"Dale." va en la misma burbuja que la pregunta siguiente:
    // un solo mensaje de vita, sin repetir lo que la persona acaba de tocar.
    const [primera, ...resto] = pregunta.textos;
    if (previos.length && primera) decir(...previos.slice(0, -1), `${previos[previos.length - 1]} ${primera}`, ...resto);
    else decir(...previos, ...pregunta.textos);
    setVista(pregunta.vista);
  }

  // ---- Paso "relación" ----------------------------------------------------

  function elegirRelacion(relacion: string) {
    agregarBurbujaUsuario(relacion);
    agregarBurbujaVita(`¿Cómo se llama ${articuloRelacion(relacion)}?`);
    setVista({ tipo: "nombre", relacion });
  }

  // ---- Paso "nombre + nacimiento" -------------------------------------------

  // El nombre se lee sin IA (instantáneo). Si junto al nombre vino la fecha o
  // la edad ("Elsa, 12/3/1950"), se usa; si no, se pide con la rueda.
  function responderNombre(relacion: string, texto: string) {
    agregarBurbujaUsuario(texto);
    const nombre = nombreEscrito(texto);
    if (!nombre) {
      decir(`¿Me escribís el nombre de ${articuloRelacion(relacion)}?`);
      return;
    }
    const ctx: ContextoNacimiento = { quien: "persona", relacion, nombre };
    const hoy = fechaISOEnAR();
    const partes = leerPartesFecha(texto, hoy);
    const edad = leerEdad(texto);
    if (partes.dia !== null || partes.mes !== null || partes.anio !== null || edad !== null) {
      void decidirNacimiento(ctx, partes, edad, false);
      return;
    }
    decir(`¿Cuándo nació ${nombre}? Elegí la fecha abajo o escribila. Si no la sabés, escribí la edad.`);
    setVista({ tipo: "nacimiento", ctx, partes: PARTES_VACIAS, edad: null, motivo: "nada", insistio: false });
  }

  // La rueda devuelve una fecha completa: se cierra sin volver a preguntar.
  function elegirFechaRueda(v: Extract<Vista, { tipo: "nacimiento" }>, dia: number, mes: number, anio: number) {
    agregarBurbujaUsuario(textoFechaElegida(dia, mes, anio));
    // Sale del paso ya: si no, al terminar de crear el perfil la rueda se volvía a ver un instante.
    setVista({ tipo: "espera" });
    void decidirNacimiento(v.ctx, { dia, mes, anio }, null, true);
  }

  // Formulario manual (cuando falló la lectura o la creación): nombre + fecha/edad en texto.
  async function enviarFormularioManual(relacion: string, nombre: string, textoNacimiento: string) {
    let partes: PartesFecha = PARTES_VACIAS;
    let edad: number | null = null;
    if (textoNacimiento.trim()) {
      setEscribiendo(true);
      const r = await leerNacimientoAction(textoNacimiento).catch(() => null);
      setEscribiendo(false);
      if (r && r.status === "success") {
        partes = r.partes;
        edad = r.edad;
      }
    }
    await decidirNacimiento({ quien: "persona", relacion, nombre }, partes, edad, false);
  }

  // Resuelve lo leído: lo inválido se vuelve a pedir; lo incompleto (solo año /
  // solo edad / nada) se completa UNA vez; con eso se cierra.
  async function decidirNacimiento(ctx: ContextoNacimiento, partes: PartesFecha, edad: number | null, insistio: boolean) {
    const nac = resolverNacimiento(partes, edad, fechaISOEnAR());

    if (nac.tipo === "invalido") {
      decir(`${mensajeNacimientoInvalido(nac.motivo)} ¿Me la escribís de nuevo? Por ejemplo 12/3/1950.`);
      setVista({ tipo: "nacimiento", ctx, partes: PARTES_VACIAS, edad: null, motivo: "invalido", insistio });
      return;
    }
    if (!insistio && nac.tipo !== "fecha") {
      decir(pedidoDeDetalle(ctx, nac));
      setVista({ tipo: "nacimiento", ctx, partes, edad, motivo: nac.tipo, insistio: true });
      return;
    }
    await cerrarNacimiento(ctx, nac);
  }

  // Una edad por encima de lo razonable se confirma antes de guardar nada.
  async function cerrarNacimiento(ctx: ContextoNacimiento, nac: Nacimiento) {
    if (requiereConfirmarEdad(nac)) {
      const nombre = ctx.quien === "persona" ? ctx.nombre : null;
      agregarBurbujaVita(`¿${nombre ? `${nombre} tiene` : "Tenés"} ${edadDeNacimiento(nac)} años? Me parece mucho, ¿lo pusiste bien?`);
      setVista({ tipo: "edad-confirmar", ctx, nac });
      return;
    }
    await fijarNacimiento(ctx, nac);
  }

  async function fijarNacimiento(ctx: ContextoNacimiento, nac: Nacimiento) {
    if (ctx.quien === "persona") {
      await crearPerfilYSeguir(ctx.relacion, ctx.nombre, nac);
      return;
    }
    const anio = anioDeNacimiento(nac, fechaISOEnAR());
    const guardar = nac.tipo === "fecha" ? { fecha: nac.fecha } : anio !== null && (nac.tipo === "solo-anio" || nac.tipo === "solo-edad") ? { anio } : null;
    if (guardar) {
      setEscribiendo(true);
      const r = await guardarNacimientoAction(guardar).catch(() => ({ status: "error", message: "" }) as const);
      setEscribiendo(false);
      if (r.status === "error") toast.error("No pudimos guardar tu fecha de nacimiento, la podés cargar después desde tu perfil.");
      else setHayAvance(true);
    }
    actualizarEstado("vos", { nacimiento: nac, nacimientoRespondido: true });
    avanzar("vos", [guardar ? "Anotado." : "Dale."]);
  }

  async function responderNacimiento(v: Extract<Vista, { tipo: "nacimiento" }>, texto: string) {
    agregarBurbujaUsuario(texto);
    setVista({ tipo: "espera" });
    setEscribiendo(true);
    const r = await leerNacimientoAction(texto).catch(() => null);
    setEscribiendo(false);
    if (!r || r.status === "error") {
      decir("No te entendí. Escribime la fecha como día/mes/año, por ejemplo 12/3/1950.");
      setVista(v);
      return;
    }
    // Una fecha inválida se pide de cero; una incompleta se completa con lo que ya se sabía.
    const reinicia = v.motivo === "invalido";
    await decidirNacimiento(v.ctx, combinarPartes(reinicia ? PARTES_VACIAS : v.partes, r.partes), r.edad ?? (reinicia ? null : v.edad), v.insistio);
  }

  async function saltearNacimiento(v: Extract<Vista, { tipo: "nacimiento" }>) {
    agregarBurbujaUsuario(etiquetaSaltearNacimiento(v.motivo));
    setVista({ tipo: "espera" });
    const nac = resolverNacimiento(v.partes, v.edad, fechaISOEnAR());
    await cerrarNacimiento(v.ctx, nac.tipo === "invalido" ? { tipo: "nada" } : nac);
  }

  // Crear el perfil abre una cuenta real: un doble toque no puede crear dos.
  const creandoPerfil = useRef(false);

  async function crearPerfilYSeguir(relacion: string, nombre: string, nac: Nacimiento) {
    if (creandoPerfil.current) return;
    creandoPerfil.current = true;
    setEscribiendo(true);
    const anio = anioDeNacimiento(nac, fechaISOEnAR());
    const nacimiento = nac.tipo === "fecha" ? { fecha: nac.fecha } : anio !== null && (nac.tipo === "solo-anio" || nac.tipo === "solo-edad") ? { anio } : null;
    const creado = await crearPerfilFamiliarAction({ nombre, relacion, nacimiento, reutilizarId: personaId }).catch(
      () => ({ status: "error", message: "revisá tu conexión e intentá de nuevo" }) as const
    );
    setEscribiendo(false);
    creandoPerfil.current = false;

    if (creado.status === "error") {
      toast.error(`No pudimos crear el perfil: ${creado.message}`);
      // Se conserva todo lo que ya había dicho: nombre y nacimiento.
      setVista({ tipo: "nombre-edad-manual", relacion, nombreSugerido: nombre, nacimientoSugerido: textoDeNacimiento(nac) });
      return;
    }

    agregarBurbujaVita(
      `Perfecto, voy a crear el perfil de ${nombre}. Le asigno el color ${ETIQUETA_COLOR[creado.color]} para que siempre sepas cuándo estás viendo lo suyo.`
    );
    setHayAvance(true);
    setNombrePersona(nombre);
    setNacimientoPersona(nac.tipo === "nada" || nac.tipo === "invalido" ? null : nac);
    setRelacionPersona(relacion);
    setColorPersona(creado.color);
    setPersonaId(creado.id);
    // La persona nueva ya tiene nacimiento respondido: no se le vuelve a preguntar.
    reiniciarEstado("persona", { nacimiento: nac, nacimientoRespondido: true });

    window.setTimeout(() => {
      agregarBurbujaVita("Antes de seguir, necesito que me confirmes una cosa. Son datos de salud, así que los cuidamos mucho.");
      setVista({ tipo: "consentimiento", nombre, autorizado: false });
    }, 450);
  }

  function confirmarConsentimiento(nombre: string) {
    agregarTarjeta(<TarjetaConsentimiento nombre={nombre} autorizado onToggle={() => {}} onConfirmar={() => {}} congelada />);
    avanzar("persona");
  }

  // ---- Remedios (persona o "vos") -------------------------------------------
  // "Sí" -> el formulario de "Agregar medicamento" de la app, dentro de la
  // charla (cada remedio se guarda al tocar Guardar) -> "¿Tomás otro?".


  function empezarRemedios(texto?: string, nombres: RemedioDictado[] = []) {
    if (esPersona && !personaId) {
      toast.error("No encontramos el perfil de la persona. Recargá la página.");
      return;
    }
    setDictados(nombres);
    formMed.current += 1;
    decir(texto ?? q((n) => `Cargá el remedio de ${n} acá abajo.`, "Cargalo acá abajo."));
    setVista({ tipo: "med-form", n: formMed.current });
  }

  // "Tomo Losartán de 50 y Metformina", escrito o dictado en la barra: la
  // tarjeta se abre con cada nombre ya puesto (sin IA). Si ya estaba abierta,
  // se suman a los que faltan.
  function dictarRemedios(texto: string) {
    agregarBurbujaUsuario(texto);
    // "No" / "ninguno" / "sí" contestan la pregunta: no son un remedio.
    const respuesta = leerRespuestaRemedios(texto);
    if (respuesta === "no") {
      const accion = accionAlDecirNo(vista.tipo === "med-form", dictados.length);
      if (accion === "cerrar-tarjeta") terminarRemedios();
      else if (accion === "seguir-en-tarjeta") decir("Dale. Cuando termines, tocá «Listo» en la tarjeta; los que no quieras guardar, «Saltear».");
      else {
        actualizarEstado(clave, { remediosRespondido: true });
        avanzar(clave, ["Dale."]);
      }
      return;
    }
    if (respuesta === "si") {
      if (vista.tipo === "med-form") decir("Dale, cargalo acá abajo.");
      else empezarRemedios();
      return;
    }
    const nombres = leerRemediosDictados(texto);
    if (nombres.length === 0) {
      decir("No te entendí el nombre. Escribilo o elegilo en la tarjeta.");
      if (vista.tipo !== "med-form") empezarRemedios("Cargalo acá abajo.");
      return;
    }
    const lista = nombres.map((r) => r.nombre).join(", ");
    if (vista.tipo === "med-form") {
      setDictados((prev) => [...prev, ...nombres]);
      decir(`Sumo ${lista}. Completá la hora acá abajo.`);
      return;
    }
    empezarRemedios(`Anoté ${lista}. Completá la hora de ${nombres.length > 1 ? "cada uno" : "ese"} acá abajo.`, nombres);
  }

  // Cada remedio se guarda dentro de la tarjeta; la charla solo lleva la cuenta.
  function remedioGuardado({ titulo, horas }: RemedioGuardado) {
    remediosRonda.current += 1;
    setHayAvance(true);
    setResumen((r) => ({ ...r, meds: [...r.meds, { titulo, tomas: horas }] }));
  }

  function remediosListos(guardados: RemedioGuardado[]) {
    agregarBurbujaUsuario(guardados.map((g) => g.titulo).join(" · "));
    terminarRemedios();
  }

  function cancelarRemedio() {
    agregarBurbujaUsuario("Ahora no");
    terminarRemedios();
  }

  function terminarRemedios() {
    const hubo = remediosRonda.current > 0;
    remediosRonda.current = 0;
    setDictados([]);
    actualizarEstado(clave, { remediosRespondido: true });
    if (hubo && !avisoPastillasDicho.current) {
      avisoPastillasDicho.current = true;
      avanzar(clave, ["Anotado. Si querés llevar la cuenta de cuántas pastillas quedan, después lo podés hacer desde Mis medicamentos: le sacás una foto al blister."]);
      return;
    }
    avanzar(clave, [hubo ? "Anotado." : "Dale."]);
  }

  async function irAVosAhora() {
    agregarBurbujaUsuario("Sumarme yo");
    // uso_app pasa a "ambos". Si falla no se corta el chat: "cuido" y
    // "ambos" siguen el mismo camino.
    const r = await marcarUsoAmbosAction();
    if (r.status === "error") toast.error("No pudimos actualizar tu perfil de uso, seguimos igual.");
    pasarAVos();
  }

  function pasarAVos(texto = "¡Genial! Ahora vos.") {
    setTabActiva("vos");
    setResumen(RESUMEN_VACIO);
    remediosRonda.current = 0;
    decir(texto);
    avanzar("vos");
  }

  async function irADespues() {
    await terminarTodo();
  }

  // ---- Compartir código con la persona a cargo (V7 `f_share`) ------------------

  const generandoCodigo = useRef(false);

  async function compartirCodigo() {
    if (!personaId || generandoCodigo.current) return;
    generandoCodigo.current = true;
    agregarBurbujaUsuario("Compartir código");
    setEscribiendo(true);
    const r = await generarCodigoAccesoAction(personaId).catch(() => null);
    setEscribiendo(false);
    generandoCodigo.current = false;

    if (!r || r.status === "error") {
      toast.error(r?.message ?? "No pudimos generar el código. Probá de nuevo.");
      return;
    }
    const nombre = nombrePersona ?? "esa persona";
    // La hora de vencimiento viene del servidor; la tarjeta queda en el historial.
    const venceA = new Date(r.expiraAt).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false });
    agregarTarjeta(resumenPersonaCongelado());
    decir(`Listo, este es el código para ${nombre}.`);
    agregarTarjeta(<TarjetaCodigoCompartir nombre={nombre} codigo={r.codigo} venceA={venceA} />);
    setVista({ tipo: "codigo-seguir" });
  }

  function resumenPersonaCongelado() {
    return <TarjetaResumenPropia resumen={resumen} titulo={`Perfil de ${nombrePersona ?? "la persona"}`} sub={subPersona(relacionPersona, nacimientoPersona)} color={colorPersona} />;
  }

  function seguirTrasCodigo() {
    agregarBurbujaUsuario("Seguir");
    preguntarSumarse();
  }

  function noCompartirAhora() {
    // Sin controles desde ya: la pregunta siguiente llega con demora y no se puede
    // tocar "Compartir código" mientras tanto.
    setVista({ tipo: "espera" });
    agregarTarjeta(resumenPersonaCongelado());
    agregarBurbujaUsuario("Ahora no");
    decir(`Vos manejás el perfil de ${nombrePersona ?? "esa persona"} y, si después querés, se lo compartís desde Familia.`);
    preguntarSumarse();
  }

  function preguntarSumarse() {
    setVista({ tipo: "espera" });
    setPersonaCompleta(true);
    // Marcó "A mí" y "A alguien de mi familia" al empezar: no se le vuelve a
    // preguntar si se suma, se pasa directo a vos.
    if (usoApp === "ambos") {
      window.setTimeout(() => pasarAVos("Ahora sigamos con vos."), 650);
      return;
    }
    window.setTimeout(() => {
      agregarBurbujaVita("¿Querés sumarte vos también?");
      setVista({ tipo: "handoff-vos" });
    }, 650);
  }

  // ---- Salud: condiciones y alergias ------------------------------------------

  async function responderMulti(paso: "cond" | "alergia", seleccion: string[], sola?: string) {
    agregarBurbujaUsuario(sola ?? seleccion.join(" · "));
    const reales = sola ? [] : seleccion;

    if (reales.length > 0) {
      setEscribiendo(true);
      const destino = esPersona ? personaId ?? undefined : undefined;
      if (esPersona && !destino) {
        setEscribiendo(false);
        toast.error("No encontramos el perfil de la persona. Recargá la página.");
        return;
      }
      const r = paso === "cond" ? await guardarCondicionesPropiasAction(reales, destino) : await guardarAlergiasPropiasAction(reales, destino);
      setEscribiendo(false);
      if (r.status === "error") {
        toast.error(`No se pudo guardar: ${r.message}`);
      } else {
        setHayAvance(true);
        setResumen((prev) => (paso === "cond" ? { ...prev, cond: [...prev.cond, ...reales] } : { ...prev, alergias: [...prev.alergias, ...reales] }));
      }
    }

    // Respondida (aunque sea "Ninguna"/"Saltear"): no se vuelve a preguntar.
    if (paso === "cond") {
      actualizarEstado(clave, { condiciones: reales });
      avanzar(clave, [sola ? "Dale." : "Anotado."]);
    } else {
      actualizarEstado(clave, { alergias: reales });
      avanzar(clave, [sola ? "Dale." : "Anotado."]);
    }
  }

  function responderChip(paso: PasoChips, valor: string) {
    agregarBurbujaUsuario(valor);
    if (paso !== "med") return;
    if (valor === "Sí") {
      empezarRemedios();
    } else {
      actualizarEstado(clave, { remediosRespondido: true });
      avanzar(clave, ["Dale."]);
    }
  }

  function mostrarResumenFinal(c: Clave) {
    if (c === "persona") {
      const nombre = nombrePersona ?? "esa persona";
      decir(
        `¡Listo, el perfil de ${nombre} está creado! Lo que falte lo podés completar después desde su perfil. ¿Querés compartirle un código a ${nombre}? Así ve sus remedios y turnos desde su celu, y vos te enterás si los toma.`
      );
      setVista({ tipo: "compartir" });
      return;
    }
    decir("¡Listo, tu perfil está creado! Todo lo demás lo podés completar cuando quieras.");
    setVista({ tipo: "resumen-propio" });
  }

  // Fin del recorrido propio: marca onboarding completo y sigue al permiso.
  async function terminarTodo(tarjeta?: ReactNode) {
    const r = await finalizarOnboardingAction();
    if (r?.status === "error") {
      setTerminando(false);
      toast.error("No pudimos guardar. Probá de nuevo.");
      return;
    }
    if (tarjeta) agregarTarjeta(tarjeta);
    setVista({ tipo: "fin" });
  }

  // "Terminar después" (V7 `skipChat`): cierra con lo que ya se guardó.
  // Cerrar la charla y abrir la pantalla siguiente tarda: el botón queda en "Cargando tu perfil…".
  const [terminando, setTerminando] = useState(false);
  async function terminarDespues() {
    setTerminando(true);
    await terminarTodo();
  }
  const tabs = dosTabs
    ? [
        {
          label: personaCompleta ? `1 · ${nombrePersona ?? "Persona"} ✓` : `1 · ${nombrePersona ?? "La persona que cuidás"}`,
          estado: (personaCompleta ? "completo" : tabActiva === "persona" ? "activo" : "inactivo") as "activo" | "inactivo" | "completo",
          color: colorPersona,
        },
        { label: "2 · Vos", estado: (tabActiva === "vos" ? "activo" : "inactivo") as "activo" | "inactivo", color: "teal" as const },
      ]
    : [];

  // Barra de entrada fija abajo (V7): activa solo en los pasos de texto libre,
  // inerte ("Elegí una opción") cuando el paso se responde con chips/tarjetas.
  const placeholderCampo = escribiendo ? null : placeholderDelPaso(vista);

  function enviarDesdeCampo(texto: string) {
    if (vista.tipo === "nombre") responderNombre(vista.relacion, texto);
    else if (vista.tipo === "nacimiento") void responderNacimiento(vista, texto);
    else if (vista.tipo === "med-form" || (vista.tipo === "chips" && vista.paso === "med")) dictarRemedios(texto);
  }

  return (
    <div className="mx-auto flex h-dvh w-full max-w-md flex-col bg-canvas">
      <EncabezadoConversar
        tabs={tabs}
        escribiendo={escribiendo}
        hayAvance={hayAvance}
        terminando={terminando}
        onTerminar={() => {
          if (vista.tipo !== "fin" && !terminando) void terminarDespues();
        }}
      />

      <div ref={scrollRef} className="flex flex-1 flex-col gap-2.5 overflow-y-auto px-4 pb-3.5 pt-[18px]">
        {mensajes.map((m, i) =>
          m.tarjeta ? (
            <div key={m.id} className="pl-[46px]">
              {m.tarjeta}
            </div>
          ) : (
            <Burbuja key={m.id} m={m} conAvatar={mensajes[i + 1] ? mensajes[i + 1].from !== "vita" || Boolean(mensajes[i + 1].tarjeta) : !escribiendo} />
          )
        )}
        {escribiendo && <PuntosEscribiendo />}

        {!escribiendo && vista.tipo === "relacion" && (
          <div className="flex flex-wrap gap-1.5 pl-[46px]">
            {RELACIONES.map((r) => (
              <ChipBoton key={r} texto={r} onClick={() => elegirRelacion(r)} />
            ))}
          </div>
        )}

        {!escribiendo && vista.tipo === "nombre-edad-manual" && (
          <div className="pl-[46px]">
            <FormularioNombreManual
              relacion={vista.relacion}
              nombreInicial={vista.nombreSugerido}
              nacimientoInicial={vista.nacimientoSugerido}
              onGuardar={(nombre, textoNacimiento) => enviarFormularioManual(vista.relacion, nombre, textoNacimiento)}
            />
          </div>
        )}

        {!escribiendo && vista.tipo === "nacimiento" && (
          <div className="flex flex-col gap-2 pl-[46px]">
            <SelectorFechaRueda
              // Remonta si cambia lo que ya se sabe (ej. después de "solo el año").
              key={`${vista.motivo}-${vista.partes.anio}-${vista.edad}`}
              anioActual={Number(fechaISOEnAR().slice(0, 4))}
              inicial={{
                dia: vista.partes.dia ?? 1,
                mes: vista.partes.mes ?? 1,
                anio: anioInicialRueda({
                  anio: vista.partes.anio,
                  edad: vista.edad,
                  anioActual: Number(fechaISOEnAR().slice(0, 4)),
                  esOtraPersona: vista.ctx.quien === "persona",
                }),
              }}
              onConfirmar={(d, m, a) => elegirFechaRueda(vista, d, m, a)}
            />
            <div className="flex flex-wrap gap-1.5">
              <ChipBoton texto={etiquetaSaltearNacimiento(vista.motivo)} onClick={() => void saltearNacimiento(vista)} />
            </div>
          </div>
        )}

        {!escribiendo && vista.tipo === "edad-confirmar" && (
          <div className="flex flex-wrap gap-1.5 pl-[46px]">
            <ChipBoton
              texto="Sí, es correcto"
              onClick={() => {
                agregarBurbujaUsuario("Sí, es correcto");
                setVista({ tipo: "espera" });
                void fijarNacimiento(vista.ctx, vista.nac);
              }}
            />
            <ChipBoton
              texto="Corregir"
              onClick={() => {
                agregarBurbujaUsuario("Corregir");
                agregarBurbujaVita("¿Cuál es la fecha de nacimiento o la edad correcta?");
                setVista({ tipo: "nacimiento", ctx: vista.ctx, partes: PARTES_VACIAS, edad: null, motivo: "invalido", insistio: true });
              }}
            />
          </div>
        )}

        {!escribiendo && vista.tipo === "consentimiento" && (
          <div className="pl-[46px]">
            <TarjetaConsentimiento
              nombre={vista.nombre}
              autorizado={vista.autorizado}
              onToggle={(v) => setVista((prev) => (prev.tipo === "consentimiento" ? { ...prev, autorizado: v } : prev))}
              onConfirmar={() => confirmarConsentimiento(vista.nombre)}
            />
          </div>
        )}

        {!escribiendo && vista.tipo === "med-form" && (
          <div className="pl-[46px]">
            <TarjetaRemedioCharla
              key={vista.n}
              accion={crearMedicamentoCharlaAction}
              etiquetaGuardar={esPersona && nombrePersona ? `Guardar remedio de ${nombrePersona}` : "Guardar remedio"}
              personaId={esPersona ? personaId ?? undefined : undefined}
              onGuardado={remedioGuardado}
              onListo={remediosListos}
              onCancelar={cancelarRemedio}
              dictados={dictados}
            />
          </div>
        )}

        {!escribiendo && vista.tipo === "handoff-vos" && (
          <div className="flex flex-col gap-3 pl-[46px]">
            <div className="flex gap-2">
              <button type="button" onClick={irAVosAhora} className="h-12 flex-1 rounded-full bg-primary text-[14px] font-extrabold text-primary-foreground shadow-cta">
                Sumarme yo
              </button>
              <button type="button" onClick={irADespues} className="h-12 flex-1 rounded-full border border-teal-line bg-card text-[14px] font-bold text-teal-deep">
                Listo por ahora
              </button>
            </div>
          </div>
        )}

        {!escribiendo && vista.tipo === "multi" && (
          <div className="pl-[46px]">
            <AgregarSaludCharla
              key={vista.paso}
              tipo={vista.paso === "cond" ? "cond" : "alergias"}
              onListo={(items) => void responderMulti(vista.paso, items)}
              onNinguna={() => void responderMulti(vista.paso, [], "Ninguna")}
              onSaltear={() => void responderMulti(vista.paso, [], "Saltear")}
            />
          </div>
        )}

        {!escribiendo && vista.tipo === "chips" && (
          <div className="flex flex-wrap gap-1.5 pl-[46px]">
            {OPCIONES_CHIPS[vista.paso].map((o) => (
              <ChipBoton key={o} texto={o} onClick={() => responderChip(vista.paso, o)} />
            ))}
          </div>
        )}

        {!escribiendo && vista.tipo === "compartir" && (
          <div className="flex flex-col gap-3 pl-[46px]">
            <TarjetaResumenPropia resumen={resumen} titulo={`Perfil de ${nombrePersona ?? "la persona"}`} sub={subPersona(relacionPersona, nacimientoPersona)} color={colorPersona} />
            <div className="flex flex-wrap gap-1.5">
              <ChipBoton texto="Compartir código" onClick={compartirCodigo} />
              <ChipBoton texto="Ahora no" onClick={noCompartirAhora} />
            </div>
          </div>
        )}

        {!escribiendo && vista.tipo === "codigo-seguir" && (
          <div className="flex flex-col gap-3 pl-[46px]">
            <button type="button" onClick={seguirTrasCodigo} className="h-12 rounded-full bg-primary text-[14px] font-extrabold text-primary-foreground shadow-cta">
              Seguir
            </button>
          </div>
        )}

        {!escribiendo && vista.tipo === "resumen-propio" && (
          <div className="flex flex-col gap-3 pl-[46px]">
            <TarjetaResumenPropia resumen={resumen} />
            <button type="button" onClick={() => terminarTodo(<TarjetaResumenPropia resumen={resumen} />)} className="h-12 rounded-full bg-primary text-[15px] font-extrabold text-primary-foreground shadow-cta">
              Continuar
            </button>
          </div>
        )}
      </div>

      <div className="shrink-0 bg-card px-3.5 pb-[30px] pt-2.5">
        <CampoEntrada
          // Remonta al cambiar de paso: limpia el texto escrito.
          key={placeholderCampo ?? "inerte"}
          activo={placeholderCampo !== null}
          onEnviar={enviarDesdeCampo}
          placeholder={placeholderCampo ?? undefined}
        />
      </div>
    </div>
  );
}

function placeholderDelPaso(vista: Vista): string | null {
  switch (vista.tipo) {
    case "nombre":
      return "Nombre";
    case "nacimiento":
      return "O escribila: 12/3/1950";
    case "chips":
      return vista.paso === "med" ? "O escribí cuáles: Losartán, Metformina" : null;
    case "med-form":
      return "Escribí otro remedio";
    default:
      return null;
  }
}

function FormularioNombreManual({
  relacion,
  nombreInicial,
  nacimientoInicial,
  onGuardar,
}: {
  relacion: string;
  nombreInicial: string;
  nacimientoInicial: string;
  onGuardar: (nombre: string, textoNacimiento: string) => void;
}) {
  const [nombre, setNombre] = useState(nombreInicial);
  const [nacimiento, setNacimiento] = useState(nacimientoInicial);

  return (
    <div className="flex flex-col gap-2.5 rounded-[20px] bg-card p-3.5 shadow-card">
      <input
        value={nombre}
        onChange={(e) => setNombre(e.target.value)}
        placeholder={`Nombre de ${articuloRelacion(relacion)}`}
        aria-label="Nombre"
        className="rounded-[14px] bg-secondary px-3 py-2 text-[13px] font-semibold outline-none"
      />
      <input
        value={nacimiento}
        onChange={(e) => setNacimiento(e.target.value.slice(0, 40))}
        placeholder="Fecha de nacimiento o edad (opcional)"
        aria-label="Fecha de nacimiento o edad"
        className="rounded-[14px] bg-secondary px-3 py-2 text-[13px] outline-none"
      />
      <button
        type="button"
        disabled={!nombre.trim()}
        onClick={() => onGuardar(nombre.trim(), nacimiento.trim())}
        className="rounded-full bg-primary py-2 text-[12.5px] font-bold text-primary-foreground disabled:opacity-50"
      >
        Guardar
      </button>
    </div>
  );
}

function TarjetaConsentimiento({
  nombre,
  autorizado,
  onToggle,
  onConfirmar,
  congelada,
}: {
  nombre: string;
  autorizado: boolean;
  onToggle: (v: boolean) => void;
  onConfirmar: () => void;
  // Ya contestada: queda en el historial tildada y sin botón.
  congelada?: boolean;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-[20px] bg-card p-4 shadow-card">
      <div className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">Perfil de {nombre}</div>
      <label className="flex items-start gap-2.5">
        <input type="checkbox" checked={autorizado} disabled={congelada} onChange={(e) => onToggle(e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-primary" />
        <span className="text-[13.5px] font-semibold leading-snug">Tengo autorización de {nombre} para cargar y gestionar sus datos de salud.</span>
      </label>
      <p className="text-[12px] text-muted-foreground">Solo vos y quien vos invites pueden ver estos datos. Podés borrar el perfil cuando quieras.</p>
      {congelada ? (
        <MarcaCongelada texto="Aceptado" />
      ) : (
        <button
          type="button"
          disabled={!autorizado}
          onClick={onConfirmar}
          className="h-12 rounded-full bg-primary text-[14px] font-bold text-primary-foreground disabled:opacity-50"
        >
          Confirmar
        </button>
      )}
    </div>
  );
}

// Sello de una tarjeta que ya quedó en el historial ("Aceptado", "Guardado").
function MarcaCongelada({ texto }: { texto: string }) {
  return (
    <div className="flex items-center gap-[5px] self-start rounded-full bg-persona-1-tint px-2.5 py-[5px] text-[11.5px] font-extrabold text-teal-deep">
      <VitaIcon name="check" size={12} />
      {texto}
    </div>
  );
}

function subPersona(relacion: string | null, nacimiento: Nacimiento | null): string {
  const edad = edadDeNacimiento(nacimiento);
  return [relacion, edad !== null ? `${edad} años` : null].filter(Boolean).join(" · ");
}

// Tarjeta de resumen (V7 `who === 'c'`): lo que quedó cargado, "Sin cargar"
// en lo que se salteó. Sin `color` es la propia ("Tu perfil"); con `color`,
// la de la persona a cargo. Los remedios se listan uno por renglón.
export function TarjetaResumenPropia({
  resumen,
  titulo = "Tu perfil",
  sub = "Vos",
  color,
}: {
  resumen: ResumenPropio;
  titulo?: string;
  sub?: string;
  color?: ColorPerfil;
}) {
  const filas: [string, string[]][] = [
    ["Condición", resumen.cond.length ? [resumen.cond.join(", ")] : []],
    ["Alergia", resumen.alergias.length ? [resumen.alergias.join(", ")] : []],
  ];
  const clases = color ? CLASES_COLOR[color] : null;
  const inicial = titulo.replace(/^Perfil de /, "").trim().charAt(0).toUpperCase() || "V";
  return (
    <div className="flex flex-col gap-3 rounded-[20px] bg-card p-[15px] shadow-card">
      <div className="flex items-center gap-[11px]">
        <div
          className={cn(
            "flex size-[42px] shrink-0 items-center justify-center rounded-full font-heading text-base font-extrabold",
            clases ? cn(clases.solido, "text-primary-foreground") : "bg-ink text-background"
          )}
        >
          {clases ? inicial : "V"}
        </div>
        <div className="min-w-0 flex-1">
          <div className="break-words font-heading text-[15.5px] font-extrabold tracking-[-0.01em]">{titulo}</div>
          <div className="text-xs font-medium text-subtle">{sub}</div>
        </div>
        <div className={cn("flex shrink-0 items-center gap-[5px] rounded-full px-2.5 py-[5px] text-[11.5px] font-extrabold", clases ? cn(clases.fondo, clases.tinta) : "bg-persona-1-tint text-teal-deep")}>
          <VitaIcon name="check" size={12} />
          Perfil creado
        </div>
      </div>
      <div className="flex flex-col border-t border-line-soft">
        {filas.map(([k, v]) => (
          <FilaResumen key={k} etiqueta={k} lineas={v} />
        ))}
        <RemediosResumen meds={resumen.meds} />
      </div>
    </div>
  );
}

// Una línea por remedio: nombre a la izquierda y horas a la derecha. Con muchos
// se muestran los primeros y el resto se abre, para que la tarjeta se pueda leer.
function RemediosResumen({ meds }: { meds: RemedioResumen[] }) {
  const [abierto, setAbierto] = useState(false);
  if (meds.length === 0) return <FilaResumen etiqueta="Remedios" lineas={[]} />;
  const { visibles, ocultos } = remediosVisibles(meds, abierto);
  return (
    <div className="flex flex-col border-b border-line-soft py-[9px]">
      <span className="text-[13px] font-semibold text-slate-brand">Remedios · {meds.length}</span>
      <ul className="mt-1 flex flex-col">
        {visibles.map((m, i) => (
          <li key={`${m.titulo}-${i}`} className="flex items-baseline justify-between gap-3 border-t border-line-soft py-[7px] first:border-t-0">
            <span className="min-w-0 break-words text-[13.5px] font-bold">{m.titulo}</span>
            <span className="shrink-0 text-right text-[12.5px] font-semibold tabular-nums text-slate-brand">{horasDeRemedio(m.tomas)}</span>
          </li>
        ))}
      </ul>
      {ocultos > 0 && (
        <button type="button" onClick={() => setAbierto(true)} className="mt-1 self-start py-1 text-[13px] font-bold text-teal-deep">
          Ver {ocultos} más
        </button>
      )}
    </div>
  );
}

function FilaResumen({ etiqueta, lineas }: { etiqueta: string; lineas: string[] }) {
  return (
    <div className="flex justify-between gap-3 border-b border-line-soft py-[9px]">
      <span className="shrink-0 text-[13px] font-semibold text-slate-brand">{etiqueta}</span>
      <span className={cn("flex min-w-0 flex-col break-words text-right text-[13px] font-bold", lineas.length ? "text-foreground" : "text-subtle")}>
        {lineas.length ? lineas.map((linea, i) => <span key={i}>{linea}</span>) : "Sin cargar"}
      </span>
    </div>
  );
}
