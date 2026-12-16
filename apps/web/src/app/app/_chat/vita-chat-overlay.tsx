"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { clasificarFinDeStream } from "@/lib/chat/fin-stream";
import { esAccionDeEscritura } from "@/lib/ai/acciones-escritura";
import { useChatOverlay } from "@/lib/chat/overlay-context";
import { VitaAvatar } from "@/components/vita/v-mark";
import type { EstadoAvatar } from "@/components/vita/estados-avatar";
import { VitaIcon } from "@/lib/vita-icons";
import { Bloque } from "@/components/vita/esqueletos";
import { cargarHiloAction, obtenerUsoHoyAction } from "./chat-actions";
import { BarraUso, barraUsoTono, sinCupo, textoConsultas, textoRestante } from "@/components/uso-ia/barra-uso";
import type { UsoDiario } from "@/lib/uso-ia/tipos";
import { MensajeBurbuja, type MensajeChatUI } from "./mensaje-burbuja";
import { leerTarjetas } from "@/lib/chat/tarjetas";
import { agregadosDesde, diaEnAR, hayMensajesDeHoy, separadorAntes } from "@/lib/chat/hilo";
import type { MensajeChat } from "@/lib/chat/tipos";
import { useSilencioVita } from "@/lib/voz/usar-silencio";
import { useGrabacionVoz } from "@/lib/voz/usar-grabacion-voz";
import { desbloquearVoz, cancelarVoz, obtenerAudioBlob, reproducirBlob, extraerFrasesListas } from "@/lib/voz/hablar-cliente";
import type { EstadoVoz } from "@/lib/voz/tipos";
import { fechaDeHoyISO, formatoFechaCorta } from "@/lib/rutina/formato";

type ItemHabla = { texto: string; audioPromise: Promise<Blob | null> };

// Copy del diseño V7 ("Mi rutina de hoy" / "Agendar turno"). El chip "Registrar presión"
// del mock no está: vita todavía no tiene una herramienta para cargar mediciones.
const SUGERENCIAS_INICIALES = ["Mi rutina de hoy", "Agregar medicamento", "Agendar turno"];

// Mapea el mood decidido por la tool set_avatar_mood (lib/ai/tools.ts) al
// subconjunto "emocional" de EstadoAvatar — nunca listening/thinking/
// speaking, esos los decide este overlay en base al estado real de la
// conversación (ver estadoAvatarHeader más abajo), no el modelo.
const MOOD_A_ESTADO: Record<string, EstadoAvatar> = {
  neutral: "idle",
  happy: "happy",
  empathetic: "empathetic",
  calm: "calm",
  alert: "alert",
};
// Error HTTP del servidor con un mensaje ya listo para mostrar (p. ej. 429 por demasiados pedidos).
class ErrorDeRespuesta extends Error {}

function moodValido(mood: unknown): EstadoAvatar {
  return MOOD_A_ESTADO[typeof mood === "string" ? mood : "neutral"] ?? "idle";
}

function aMensajeUI(m: MensajeChat): MensajeChatUI {
  const tarjetas = leerTarjetas(m.tarjetas);
  return { role: m.role, content: m.contenido, timestamp: m.created_at, ...(m.role === "assistant" && m.id ? { id: m.id } : {}), ...(tarjetas.length ? { tarjetas, guardado: true } : {}) };
}

function mensajeBienvenida(): MensajeChatUI {
  return {
    bienvenida: true,
    role: "assistant",
    content: "Hola 👋 Soy vita. ¿Cómo puedo ayudarte hoy?",
    timestamp: new Date().toISOString(),
  };
}

// Etiqueta de estado que reemplaza "en línea · siempre disponible" mientras
// el modo voz está activo — "hablando" no viene del hook (es propio del
// overlay, que es quien maneja el TTS), por eso se recibe aparte.
function etiquetaEstadoVoz(estado: EstadoVoz, hablando: boolean): string {
  if (hablando) return "vita está hablando…";
  switch (estado) {
    case "grabando":
      return "te estoy escuchando…";
    case "procesando":
      return "transcribiendo tu mensaje…";
    default:
      return "en línea · siempre disponible";
  }
}

// Overlay de pantalla completa que se monta siempre en AppShell (visible/
// oculto vía transform, no un mount/unmount condicional) para conservar la
// conversación en curso al cerrar y reabrir — mismo espíritu que el FAB
// del diseño, adaptado de ruta a overlay real.
export function VitaChatOverlay({
  esPropio,
  nombreActivo,
  perfilActivoId,
}: {
  esPropio: boolean;
  nombreActivo: string;
  /** Perfil que se está viendo en la app: el servidor lo valida, nunca lo asume. */
  perfilActivoId: string;
}) {
  const router = useRouter();
  const { abierto, mensajeInicial, cerrar } = useChatOverlay();
  const cargadoRef = useRef(false); // no es estado reactivo — solo evita re-pedir el hilo
  // Día (AR) en que se cargó el hilo: si la app quedó abierta desde ayer, al
  // abrir el chat hoy se vuelve a cargar y arranca con la bienvenida.
  const diaCargadoRef = useRef<string | null>(null);
  const [hayMas, setHayMas] = useState(false); // quedan mensajes más viejos (dentro de los 7 días) para subir a buscar
  const [cargandoMas, setCargandoMas] = useState(false);
  // Cuántos mensajes se sumaron ARRIBA: las keys cuentan desde el primero cargado, así los de abajo no se remontan.
  const [prefijo, setPrefijo] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [mensajes, setMensajes] = useState<MensajeChatUI[]>([mensajeBienvenida()]);
  // Hasta que llega el hilo no se muestra la bienvenida (con historia, la pantalla saltaba de la bienvenida a la charla).
  const [hiloListo, setHiloListo] = useState(false);
  // Día (AR) del hilo que se está mostrando: si ya es otro día, no se muestra mientras se recarga.
  const [diaHilo, setDiaHilo] = useState<string | null>(null);
  const [entrada, setEntrada] = useState("");
  const [enviando, setEnviando] = useState(false);
  const { silenciada, alternar: alternarSilencio } = useSilencioVita();
  const [modoVoz, setModoVoz] = useState(false);
  const [hablando, setHablando] = useState(false);
  const [uso, setUso] = useState<UsoDiario | null>(null); // null = oculto (sin dato)
  // Último mood que decidió vita (set_avatar_mood) — no se toca por
  // escuchar/pensar/hablar, solo lo actualiza cada respuesta nueva del
  // asistente; el estado final del avatar (más abajo) le da prioridad a
  // listening/thinking/speaking, que reflejan la conversación en curso.
  // "Escribiendo": se prende en el onChange del input y se apaga con un
  // timeout (ref) ~1.5 s después de la última tecla — nunca desde un efecto.
  const [escribiendo, setEscribiendo] = useState(false);
  const timeoutEscribiendoRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [moodAvatar, setMoodAvatar] = useState<EstadoAvatar>("idle");
  const finRef = useRef<HTMLDivElement>(null);
  const ultimoNonceInicial = useRef<number | null>(null);
  const modoVozRef = useRef(false); // valor fresco de modoVoz para leer dentro del callback async de la voz
  // Mantener presionado para hablar: el dedo sigue sobre el micrófono.
  const apretadoRef = useRef(false);
  const inicioVozRef = useRef(0);
  const [ayudaMic, setAyudaMic] = useState(false);
  const ayudaMicTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fraseHabladaIndiceRef = useRef(0); // cuánto del texto en streaming ya se mandó a hablar
  const colaHablaRef = useRef<ItemHabla[]>([]);
  const colaEnCursoRef = useRef<Promise<void> | null>(null);

  useEffect(() => {
    modoVozRef.current = modoVoz;
  }, [modoVoz]);

  // Encola una frase para hablar: el fetch a Deepgram arranca ya (en
  // paralelo a lo que se esté reproduciendo), la reproducción respeta el
  // orden de llegada — así el silencio entre frases es solo el tiempo que
  // falte de red, no el fetch completo de la siguiente.
  function encolarFraseVoz(frase: string) {
    colaHablaRef.current.push({ texto: frase, audioPromise: obtenerAudioBlob(frase) });
    if (!colaEnCursoRef.current) {
      colaEnCursoRef.current = procesarColaHabla().finally(() => {
        colaEnCursoRef.current = null;
      });
    }
  }

  async function procesarColaHabla() {
    setHablando(true);
    while (colaHablaRef.current.length > 0) {
      const item = colaHablaRef.current.shift();
      if (!item) break;
      await reproducirBlob(await item.audioPromise);
    }
    setHablando(false);
  }

  function cortarHabla() {
    colaHablaRef.current = [];
    cancelarVoz();
  }

  // Un turno de voz (mantener presionado y soltar, como WhatsApp): el hook ya
  // transcribió. Se cierra el micrófono, enviar() va hablando la respuesta por
  // oración y, cuando termina de hablar, el turno de voz se apaga (un mensaje
  // escrito después no se lee en voz alta).
  async function onTranscripcionVoz(texto: string) {
    detenerVoz();
    await enviar(texto);
    if (colaEnCursoRef.current) await colaEnCursoRef.current;
    if (!apretadoRef.current) {
      modoVozRef.current = false;
      setModoVoz(false);
    }
  }

  const {
    estado: estadoVoz,
    iniciar: iniciarVoz,
    detener: detenerVoz,
    terminar: terminarVoz,
    obtenerEstado: obtenerEstadoVoz,
  } = useGrabacionVoz({
    manual: true,
    onTranscripcion: onTranscripcionVoz,
    onDescartado: () => {
      modoVozRef.current = false;
      setModoVoz(false);
      mostrarAyudaMic();
    },
    onError: (mensaje) => {
      toast.error(mensaje);
      detenerVoz();
      // No se pudo transcribir: el próximo mensaje escrito no se lee en voz alta.
      modoVozRef.current = false;
      setModoVoz(false);
    },
  });

  // El overlay nunca se desmonta (solo se oculta vía transform), así que
  // cerrar el chat no corta el micrófono por sí solo — `cerrar()` del
  // contexto solo se invoca desde el botón de cerrar de este mismo
  // componente (ningún otro lugar de la app cierra el overlay), así que
  // frenar la voz acá, en el handler del botón, cubre el 100% de los
  // casos sin necesitar un efecto que reaccione a `abierto`.
  function cerrarChat() {
    // Corta también una grabación en curso (Escape con el dedo en el micrófono).
    apretadoRef.current = false;
    if (modoVoz || estadoVoz !== "inactivo") {
      detenerVoz();
      cortarHabla();
      modoVozRef.current = false;
      setModoVoz(false);
      setHablando(false);
    }
    cerrar();
  }

  // Escape cierra el chat. Se lee cerrarChat vía ref (actualizada en un
  // efecto, nunca durante el render) para no re-suscribir el listener en
  // cada render.
  const cerrarChatRef = useRef(cerrarChat);
  useEffect(() => {
    cerrarChatRef.current = cerrarChat;
  });
  useEffect(() => {
    if (!abierto) return;
    function alPresionar(e: KeyboardEvent) {
      if (e.key === "Escape") cerrarChatRef.current();
    }
    window.addEventListener("keydown", alPresionar);
    return () => window.removeEventListener("keydown", alPresionar);
  }, [abierto]);

  // Silenciar corta todo en el mismo click (nada de efectos): habla en
  // curso, cola pendiente, modo voz y micrófono. Desilenciar NO reactiva la
  // voz — el usuario la vuelve a prender a mano con el micrófono.
  function alternarSilenciada() {
    if (!silenciada) {
      modoVozRef.current = false;
      detenerVoz();
      cortarHabla();
      setModoVoz(false);
      setHablando(false);
    }
    alternarSilencio();
  }

  function mostrarAyudaMic() {
    setAyudaMic(true);
    if (ayudaMicTimer.current) clearTimeout(ayudaMicTimer.current);
    ayudaMicTimer.current = setTimeout(() => setAyudaMic(false), 2200);
  }

  // Como WhatsApp: mantener presionado el micrófono graba; al soltar se manda
  // y vita contesta en voz alta. Un toque corto muestra cómo se usa.
  async function apretarMic() {
    // Mientras vita contesta no se graba: el mensaje se perdería (enviar() lo ignora).
    if (silenciada || enviando || estadoVoz !== "inactivo") return;
    // Tiene que ser lo primero, todavía dentro del gesto sincrónico — después
    // todo es async (getUserMedia) y en Safari/iOS ya sería tarde.
    desbloquearVoz();
    cortarHabla();
    setHablando(false);
    apretadoRef.current = true;
    setAyudaMic(false);
    inicioVozRef.current = new Date().getTime();
    const resultado = await iniciarVoz();
    if (!resultado.ok) {
      apretadoRef.current = false;
      toast.error(
        resultado.motivo === "permiso-denegado"
          ? "Necesitamos acceso al micrófono para hablar con vita."
          : "Tu navegador no soporta grabación de voz."
      );
      return;
    }
    // Lo soltó mientras se abría el micrófono (o mientras pedía permiso).
    if (!apretadoRef.current) {
      detenerVoz();
      mostrarAyudaMic();
    }
  }

  function soltarMic() {
    if (!apretadoRef.current) return;
    apretadoRef.current = false;
    // Si todavía no graba (se soltó con el permiso abierto) no hubo turno de voz.
    if (obtenerEstadoVoz() !== "grabando" || new Date().getTime() - inicioVozRef.current < 500) {
      detenerVoz();
      mostrarAyudaMic();
      return;
    }
    // Este turno fue por voz: la respuesta se lee en voz alta.
    modoVozRef.current = true;
    setModoVoz(true);
    terminarVoz();
  }

  // Teclado: mantener Espacio o Enter sobre el micrófono, igual que con el dedo.
  function teclaMic(e: React.KeyboardEvent, accion: () => void) {
    if (e.key !== " " && e.key !== "Enter") return;
    e.preventDefault();
    if (!e.repeat) accion();
  }

  // Día (AR) de este render: si cambia con el chat abierto, el hilo se vuelve a cargar.
  const hoyAR = diaEnAR(new Date().toISOString());

  // Carga el hilo (últimos 7 días) y el uso recién la primera vez que se abre, no en cada carga de página (el
  // overlay está siempre montado). `cargadoRef` es un ref (no estado) a propósito: marcarlo no debe disparar un
  // re-render, así que no cae en la regla de "no setState síncrono en un efecto": el estado se actualiza dentro
  // del .then() (async), nunca en el cuerpo del efecto.
  useEffect(() => {
    if (!abierto || enviando) return;
    const hoy = hoyAR;
    if (cargadoRef.current && diaCargadoRef.current === hoy) return;
    const inicioCarga = new Date().toISOString();
    // Ya había un hilo cargado de otro día: se rearma desde cero (bienvenida y botones si hoy no hubo charla).
    const recarga = cargadoRef.current;
    cargadoRef.current = true;
    diaCargadoRef.current = hoy;
    cargarHiloAction()
      .then((r) => {
        setHiloListo(true);
        setDiaHilo(hoy);
        const guardados = r.status === "success" ? r.mensajes.map(aMensajeUI) : [];
        if (guardados.length === 0 || !hayMensajesDeHoy(guardados, Date.now())) {
          // Primera vez del día: se queda la bienvenida (vita se sigue acordando: la memoria la arma el servidor).
          if (recarga) {
            setMensajes((prev) => [mensajeBienvenida(), ...agregadosDesde(prev, inicioCarga)]);
            setHayMas(false);
            setPrefijo(0);
            setMoodAvatar("idle");
          }
          return;
        }
        // Si la persona ya escribió mientras cargaba, lo nuevo queda debajo; la bienvenida sobra con historia.
        setMensajes((prev) => [...guardados, ...agregadosDesde(prev, recarga ? inicioCarga : "")]);
        setHayMas(r.status === "success" && r.hayMas);
        if (recarga) setPrefijo(0);
        requestAnimationFrame(() => finRef.current?.scrollIntoView({ behavior: "instant" }));
      })
      .catch(() => {
        setHiloListo(true);
        // Si falla la recarga del día nuevo no queda el esqueleto para siempre; se reintenta al reabrir.
        setDiaHilo(hoy);
        diaCargadoRef.current = null;
      });
    obtenerUsoHoyAction()
      .then(setUso)
      .catch(() => {});
  }, [abierto, enviando, hoyAR]);

  // Nudge desde otra pantalla (ej. "¿Cómo te sentís hoy?" de Home) — se
  // suma como si vita lo preguntara, no se auto-envía en nombre del
  // usuario (evita una llamada a la API sin que el usuario haya tocado
  // nada).
  useEffect(() => {
    if (!abierto || !mensajeInicial || mensajeInicial.nonce === ultimoNonceInicial.current) return;
    ultimoNonceInicial.current = mensajeInicial.nonce;
    setMensajes((prev) => [...prev, { role: "assistant", content: mensajeInicial.texto, timestamp: new Date().toISOString() }]);
    scrollAlFinal();
  }, [abierto, mensajeInicial]);

  function scrollAlFinal() {
    requestAnimationFrame(() => finRef.current?.scrollIntoView({ behavior: "smooth" }));
  }

  // Sube a buscar la página anterior del hilo (dentro de los 7 días) y conserva la posición de lectura.
  async function cargarMasViejos() {
    if (cargandoMas || !hayMas) return;
    const primero = mensajes.find((m) => !m.bienvenida);
    if (!primero) return;
    setCargandoMas(true);
    try {
      const r = await cargarHiloAction(primero.timestamp);
      if (r.status !== "success") {
        toast.error("No pude traer los mensajes anteriores.");
        return;
      }
      const contenedor = scrollRef.current;
      const alturaAntes = contenedor?.scrollHeight ?? 0;
      const topeAntes = contenedor?.scrollTop ?? 0;
      setMensajes((prev) => [...r.mensajes.map(aMensajeUI), ...prev]);
      setPrefijo((p) => p + r.mensajes.length);
      setHayMas(r.hayMas);
      requestAnimationFrame(() => {
        if (contenedor) contenedor.scrollTop = topeAntes + (contenedor.scrollHeight - alturaAntes);
      });
    } finally {
      setCargandoMas(false);
    }
  }

  // Reintentar = mismo texto y MISMO pedidoId, sin burbuja de usuario nueva: el
  // servidor reconoce el pedido y no repite lo que ya escribió.
  function reintentar(m: MensajeChatUI) {
    if (m.pedidoId) enviar(m.content, m.pedidoId, m.confirmacionId);
  }

  // `auto`: reenvío silencioso que pidió el servidor (corte sin texto ni escrituras): sin burbujas nuevas, sigue el "pensando…".
  async function enviar(texto: string, pedidoReintentado?: string, confirmacionId?: string, auto = false) {
    const limpio = texto.trim();
    if (!limpio || enviando || sinCupo(uso)) return;

    const ahora = new Date().toISOString();
    const pedidoId = pedidoReintentado ?? crypto.randomUUID();
    let fallo = false;
    let recibioDone = false;
    let huboErrorEvento = false;
    let cortado = false;
    let reintentarAuto: string | null = null; // pedidoId que el servidor pidió reenviar en silencio
    // Escribió con el hilo de ayer en pantalla: desde acá la charla es de hoy y no se rearma (se perdería lo nuevo).
    if (diaHilo !== null) {
      diaCargadoRef.current = diaEnAR(ahora);
      setDiaHilo(diaEnAR(ahora));
    }
    if (!auto) setMensajes((prev) =>
      pedidoReintentado
        ? [
            ...prev.map((m) => (m.pedidoId === pedidoId ? { ...m, sinRespuesta: false } : m)),
            { role: "assistant" as const, content: "", timestamp: ahora },
          ]
        : [
            ...prev,
            { role: "user" as const, content: limpio, timestamp: ahora, pedidoId, confirmacionId },
            { role: "assistant" as const, content: "", timestamp: ahora },
          ]
    );
    setEntrada("");
    if (timeoutEscribiendoRef.current) clearTimeout(timeoutEscribiendoRef.current);
    setEscribiendo(false);
    setEnviando(true);
    scrollAlFinal();

    let textoAcumulado = "";
    let huboEscritura = false; // refresca las pantallas UNA vez al terminar la respuesta
    if (modoVozRef.current) fraseHabladaIndiceRef.current = 0;

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mensaje: limpio, pedidoId, reintento: !!pedidoReintentado, ...(auto ? { reintentoAuto: true } : {}), perfilActivoId, confirmacionId }),
      });

      // 429 (demasiados pedidos) u otro error HTTP con mensaje: se muestra tal cual y el mensaje queda
      // para Reintentar (el cuerpo es JSON, no el stream SSE).
      if (!res.ok) {
        const cuerpo = (await res.json().catch(() => null)) as { error?: unknown } | null;
        throw new ErrorDeRespuesta(typeof cuerpo?.error === "string" && cuerpo.error ? cuerpo.error : "No se pudo conectar con vita. Intentá de nuevo.");
      }
      if (!res.body) throw new Error("Sin respuesta del servidor.");
      const lector = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await lector.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lineas = buffer.split("\n\n");
        buffer = lineas.pop() ?? "";

        for (const linea of lineas) {
          if (!linea.startsWith("data: ")) continue;
          const payload = linea.slice("data: ".length);
          if (payload === "[DONE]") {
            recibioDone = true;
            continue;
          }

          const evento = JSON.parse(payload) as
            | { chunk: string }
            | { action: { type: string; [clave: string]: unknown } }
            | { error: string; sinReintento?: boolean }
            | { session: string }
            | { uso: UsoDiario }
            | { mensajeId: string }
            | { reintentar: true; pedidoId: string };

          if ("reintentar" in evento) {
            // Una sola vez: si el reenvío también se corta, el servidor manda el error amable de siempre.
            if (!auto && typeof evento.pedidoId === "string") reintentarAuto = evento.pedidoId;
          } else if ("session" in evento) {
            // El servidor siempre escribe en la conversación continua: el cliente no necesita el id de sesión.
          } else if ("mensajeId" in evento) {
            // Id de la respuesta recién guardada (llega al final, antes de [DONE]): habilita 👍/👎 sobre esa burbuja.
            const idGuardado = evento.mensajeId;
            if (typeof idGuardado === "string") {
              setMensajes((prev) => {
                const copia = [...prev];
                const ultimo = copia[copia.length - 1];
                if (ultimo?.role === "assistant") copia[copia.length - 1] = { ...ultimo, id: idGuardado };
                return copia;
              });
            }
          } else if ("uso" in evento) {
            setUso(evento.uso);
          } else if ("chunk" in evento) {
            textoAcumulado += evento.chunk;
            setMensajes((prev) => {
              const copia = [...prev];
              copia[copia.length - 1] = {
                ...copia[copia.length - 1],
                content: copia[copia.length - 1].content + evento.chunk,
              };
              return copia;
            });
            scrollAlFinal();
            // Habla por oración a medida que el streaming la completa, no
            // espera a la respuesta entera — pedido explícito del usuario
            // (que "conteste antes", no de un bloque al final).
            if (modoVozRef.current) {
              const { frases, hastaIndice } = extraerFrasesListas(textoAcumulado, fraseHabladaIndiceRef.current);
              fraseHabladaIndiceRef.current = hastaIndice;
              frases.forEach(encolarFraseVoz);
            }
          } else if ("action" in evento) {
            // avatar_mood es puramente visual (no una tarjeta de acción) —
            // se maneja aparte para no pisar el `accion` real de la burbuja
            // cuando el modelo llama las dos tools en el mismo turno.
            if (evento.action.type === "avatar_mood") {
              setMoodAvatar(moodValido(evento.action.mood));
              continue;
            }
            // Botones de respuesta rápida: se guardan aparte de `accion` para no
            // pisar una tarjeta real, y no cuentan como escritura (sin refresh).
            if (evento.action.type === "opciones_confirmacion") {
              const opciones = Array.isArray(evento.action.opciones)
                ? evento.action.opciones.filter((o): o is string => typeof o === "string" && o.trim() !== "")
                : [];
              // Solo ids de opciones que existen (uuid): lo demás se ignora.
              const vinculos: Record<string, string> = {};
              if (evento.action.vinculos && typeof evento.action.vinculos === "object") {
                for (const [k, v] of Object.entries(evento.action.vinculos as Record<string, unknown>)) {
                  if (opciones.includes(k) && typeof v === "string") vinculos[k] = v;
                }
              }
              if (opciones.length > 0) {
                setMensajes((prev) => {
                  const copia = [...prev];
                  copia[copia.length - 1] = { ...copia[copia.length - 1], opciones, vinculos };
                  return copia;
                });
              }
              continue;
            }
            if (esAccionDeEscritura(evento.action.type)) huboEscritura = true;
            setMensajes((prev) => {
              const copia = [...prev];
              const ultimo = copia[copia.length - 1];
              copia[copia.length - 1] = { ...ultimo, tarjetas: [...(ultimo.tarjetas ?? []), evento.action] };
              return copia;
            });
            // Una escritura en un familiar dice para quién (accion.persona).
            const persona = typeof evento.action.persona === "string" ? evento.action.persona : null;
            const de = persona ? `de ${persona}` : "tuyas";
            if (evento.action.type === "medication_deleted") {
              toast.success(persona ? `Medicamento eliminado de ${persona}.` : "Medicamento eliminado.");
            }
            if (evento.action.type === "appointment_deleted") {
              toast.success(persona ? `Turno eliminado de ${persona}.` : "Turno eliminado.");
            }
            if (evento.action.type === "appointment_updated") {
              toast.success(persona ? `Turno de ${persona} actualizado.` : "Turno actualizado.");
            }
            if (evento.action.type === "all_medications_taken") {
              toast.success(persona ? `Marcaste todo como tomado para ${persona}.` : "Marcaste todo como tomado.");
            }
            if (evento.action.type === "medication_taken") {
              toast.success(
                `"${evento.action.medication_name}" marcado como tomado${persona ? ` para ${persona}` : ""}.`
              );
            }
            if (evento.action.type === "profile_updated") {
              toast.success(persona ? `Perfil de salud de ${persona} actualizado.` : "Perfil de salud actualizado.");
            }
            if (evento.action.type === "condition_added") {
              toast.success(`"${evento.action.label}" agregada a las condiciones ${de}.`);
            }
            if (evento.action.type === "reminder_sent") {
              toast.success(persona ? `Le mandamos el aviso a ${persona}.` : "Aviso enviado.");
            }
            if (evento.action.type === "allergy_added") {
              toast.success(`"${evento.action.name}" agregada a las alergias ${de}.`);
            }
            if (persona && (evento.action.type === "medication_added" || evento.action.type === "appointment_added")) {
              toast.success(
                evento.action.type === "medication_added" ? `Agregado a ${persona}.` : `Turno agendado para ${persona}.`
              );
            }
          } else if ("error" in evento) {
            if (evento.sinReintento) {
              // Error que no se arregla reintentando (límite diario, mensaje inválido):
              // sin "Sin respuesta / Reintentar". Si vita todavía no dijo nada, el
              // mensaje queda como su respuesta en el chat; si ya dijo algo
              // (p. ej. el texto de emergencia), va como aviso.
              const textoError = evento.error;
              if (textoAcumulado) {
                toast.error(textoError);
              } else {
                textoAcumulado = textoError;
                setMensajes((prev) => {
                  const copia = [...prev];
                  const ultimo = copia[copia.length - 1];
                  if (ultimo?.role === "assistant" && !ultimo.content) copia[copia.length - 1] = { ...ultimo, content: textoError };
                  return copia;
                });
              }
            } else {
              fallo = true;
              huboErrorEvento = true;
              toast.error(evento.error);
            }
          }
        }
      }

      // El servidor siempre cierra con [DONE]: si el lector terminó sin verlo, la
      // respuesta quedó cortada. Se conserva el texto parcial, se marca y se ofrece Reintentar.
      if (clasificarFinDeStream({ recibioDone, huboError: huboErrorEvento }) === "interrumpido") {
        fallo = true;
        cortado = true;
        toast.error("La respuesta se cortó. Podés reintentar.");
      }

      // Lo que haya quedado sin punto final (el cierre de la respuesta,
      // que raramente termina justo en un terminador de oración) también
      // se habla — si no, la última frase de vita se pierde en silencio.
      if (modoVozRef.current) {
        const restante = textoAcumulado.slice(fraseHabladaIndiceRef.current).trim();
        if (restante) encolarFraseVoz(restante);
      }
    } catch (e) {
      fallo = true;
      toast.error(e instanceof ErrorDeRespuesta ? e.message : "No se pudo conectar con vita. Intentá de nuevo.");
    } finally {
      setEnviando(false);
      // Sin respuesta: el mensaje queda marcado para reintentarlo con el mismo
      // pedido; la burbuja vacía de vita se saca para no dejar un hueco.
      if (fallo) {
        setMensajes((prev) => {
          const sinHueco = prev.length > 0 && prev[prev.length - 1].role === "assistant" && !prev[prev.length - 1].content
            ? prev.slice(0, -1)
            : prev;
          // Con texto parcial, la burbuja de vita se conserva y queda marcada como cortada,
          // solo si el stream se cortó de verdad (no ante un evento de error explícito).
          const marcado = sinHueco.map((m) => (m.pedidoId === pedidoId ? { ...m, sinRespuesta: true } : m));
          const ultimo = marcado[marcado.length - 1];
          if (cortado && textoAcumulado && ultimo?.role === "assistant" && ultimo.content) {
            marcado[marcado.length - 1] = { ...ultimo, interrumpido: true };
          }
          return marcado;
        });
      }
      // Las pantallas (Home, Rutina, Mi Salud...) son Server Components: sin
      // esto siguen mostrando lo de antes de que vita escribiera. Va acá y no
      // al final del try: si el stream se corta después de una escritura, el
      // dato ya quedó guardado y la pantalla igual tiene que mostrarlo.
      if (huboEscritura) router.refresh();
      if (reintentarAuto && !fallo) void enviar(limpio, reintentarAuto, confirmacionId, true);
    }
  }

  function alCambiarEntrada(valor: string) {
    setEntrada(valor);
    if (timeoutEscribiendoRef.current) clearTimeout(timeoutEscribiendoRef.current);
    if (valor.trim() === "") {
      setEscribiendo(false);
      return;
    }
    setEscribiendo(true);
    timeoutEscribiendoRef.current = setTimeout(() => setEscribiendo(false), 1500);
  }

  // Prioridad: lo que está pasando AHORA en la conversación (hablando >
  // escuchando > pensando > escribiendo) siempre gana sobre el mood — un "feliz" viejo no
  // debe taparse la voz/escucha real, y tampoco tiene sentido mostrarlo
  // mientras vita todavía está pensando la respuesta que lo va a decidir.
  const estadoAvatarHeader: EstadoAvatar = hablando
    ? "speaking"
    : estadoVoz === "grabando"
      ? "listening"
      : estadoVoz === "procesando" || enviando
        ? "thinking"
        : escribiendo && entrada.trim() !== ""
          ? "typing"
          : moodAvatar;

  const agotado = sinCupo(uso);
  // El hilo cargado es de otro día (la app quedó abierta): se ve el "cargando" hasta que se rearma.
  const hiloDeOtroDia = diaHilo !== null && diaHilo !== diaEnAR(new Date().toISOString());
  const vacio = hiloListo && mensajes.length <= 1 && !enviando && !hiloDeOtroDia;
  // Si la persona ya escribió mientras cargaba, se ve lo suyo en vez del esqueleto.
  const esperandoHilo = (!hiloListo && mensajes.every((m) => m.bienvenida)) || (hiloDeOtroDia && !enviando);
  const ahoraMs = new Date().getTime();

  // Subir hasta el borde de arriba trae la página anterior sin tocar un botón (el botón queda de respaldo).
  function alScrollear(e: React.UIEvent<HTMLDivElement>) {
    if (e.currentTarget.scrollTop < 60 && hayMas && !cargandoMas) void cargarMasViejos();
  }

  return (
    <>
      {/* Cerrado: `inert` saca todo el subárbol del foco/teclado/lectores
          de pantalla, y `invisible` lo oculta de verdad (no solo fuera de
          pantalla) — con un delay igual a la animación para que el slide
          de salida se vea completo antes de ocultarse. */}
      <div
        className={
          "fixed inset-0 z-40 flex flex-col bg-background " +
          (abierto
            ? "visible translate-y-0 [transition:transform_300ms_ease-out,visibility_0s]"
            : "invisible pointer-events-none translate-y-full [transition:transform_300ms_ease-out,visibility_0s_300ms]")
        }
        inert={!abierto}
      >
        <div className="flex items-center gap-3 bg-card px-5 pb-3.5 pt-[max(18px,env(safe-area-inset-top))] shadow-item">
          {/* Con conversación en curso: avatar de 76px en el header. En el
              estado vacío el protagonista es el hero de abajo (170px). */}
          {!vacio && <VitaAvatar size={76} estado={estadoAvatarHeader} activo={abierto} />}
          <div className="min-w-0 flex-1">
            <div className="font-heading text-[19px] font-extrabold leading-none tracking-[-0.05em]">
              vi<span className="text-primary">ta</span>
            </div>
            <div className="mt-1 flex items-center gap-1.5 text-[11.5px] font-medium text-subtle">
              <span className="size-1.5 rounded-full bg-online" />
              {silenciada
                ? "silenciada · solo texto"
                : modoVoz || estadoVoz !== "inactivo"
                  ? etiquetaEstadoVoz(estadoVoz, hablando)
                  : "en línea · siempre disponible"}
            </div>
          </div>
          <button
            type="button"
            onClick={alternarSilenciada}
            aria-pressed={silenciada}
            aria-label={silenciada ? "Activar la voz de vita" : "Silenciar a vita"}
            title={silenciada ? "Activar la voz de vita" : "Silenciar a vita"}
            className={
              "flex size-9 items-center justify-center rounded-full " +
              (silenciada ? "bg-aviso-tint text-aviso-ink" : "bg-secondary text-slate-brand")
            }
          >
            <VitaIcon name={silenciada ? "volume-off" : "volume"} size={18} />
          </button>
          <button
            type="button"
            onClick={cerrarChat}
            className="flex size-9 items-center justify-center rounded-full bg-secondary text-slate-brand"
            aria-label="Cerrar chat"
          >
            <VitaIcon name="close" size={18} />
          </button>
        </div>

        {!esPropio && (
          <div className="bg-aviso-tint px-5 py-2 text-[12.5px] font-medium text-aviso-ink">
            Perfil abierto: {nombreActivo}
          </div>
        )}

        <div ref={scrollRef} onScroll={alScrollear} className="flex-1 overflow-y-auto px-4 py-4">
          {vacio && (
            <div className="flex justify-center pb-2 pt-2">
              <VitaAvatar size={170} estado={estadoAvatarHeader} activo={abierto} />
            </div>
          )}
          {vacio && (
            <div className="eyebrow pb-3.5 text-center text-subtle" suppressHydrationWarning>
              Hoy · {formatoFechaCorta(fechaDeHoyISO())}
            </div>
          )}
          {hayMas && (
            <div className="flex justify-center pb-3">
              <button
                type="button"
                onClick={cargarMasViejos}
                disabled={cargandoMas}
                className="rounded-full bg-card px-3.5 py-1.5 text-[12.5px] font-bold text-teal-deep shadow-item disabled:opacity-60"
              >
                {cargandoMas ? "Cargando…" : "Ver mensajes anteriores"}
              </button>
            </div>
          )}
          {esperandoHilo && (
            <div role="status" aria-label="Cargando la charla" className="space-y-3 pt-2">
              <Bloque className="h-12 w-3/5 rounded-[20px]" />
              <Bloque className="ml-auto h-10 w-2/5 rounded-[20px]" />
              <Bloque className="h-16 w-2/3 rounded-[20px]" />
            </div>
          )}
          {!esperandoHilo && mensajes.map((m, i) => (
            <Fragment key={i - prefijo}>
              {(() => {
                const etiqueta = m.bienvenida ? null : separadorAntes(i > 0 ? mensajes[i - 1].timestamp : null, m.timestamp, ahoraMs);
                return etiqueta ? (
                  <div className="eyebrow pb-3 pt-1 text-center text-subtle" suppressHydrationWarning>
                    {etiqueta}
                  </div>
                ) : null;
              })()}
            <MensajeBurbuja m={m} cargando={enviando && i === mensajes.length - 1 && !m.content} alCerrar={cerrarChat} esPropio={esPropio} alReintentar={enviando ? undefined : reintentar} alElegirOpcion={i === mensajes.length - 1 && !enviando && !agotado ? (t, id) => enviar(t, undefined, id) : undefined} />
            </Fragment>
          ))}
          {vacio && (
            <div className="flex flex-wrap gap-1.5 pl-9 pt-1">
              {SUGERENCIAS_INICIALES.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => enviar(s)}
                  disabled={agotado}
                  className="rounded-full bg-card px-3.5 py-2 text-[13px] font-bold text-teal-deep shadow-[inset_0_0_0_1px_var(--teal-100)] disabled:opacity-50"
                >
                  {s}
                </button>
              ))}
            </div>
          )}
          <div ref={finRef} />
        </div>

        {uso && (
          <div className="px-5 pt-2">
            <BarraUso uso={uso} />
            <p
              className={
                "mt-1 text-center text-[11.5px] " +
                (barraUsoTono(uso) === "agotado"
                  ? "font-semibold text-destructive"
                  : barraUsoTono(uso) === "poco"
                    ? "text-chip-amber-ink"
                    : "text-muted-foreground")
              }
            >
              {uso.consultas && uso.restantes > 0 ? textoConsultas(uso) : textoRestante(uso)}
            </p>
            {uso.consultas?.gratis && uso.consultas.restantes <= 2 && (
              <p className="mt-0.5 text-center text-[11.5px]">
                <Link href="/app/vita-plus" onClick={cerrarChat} className="font-bold text-teal-deep underline underline-offset-2">
                  Con vita+ tenés más respuestas por día
                </Link>
              </p>
            )}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            enviar(entrada);
          }}
          className="px-3.5 pb-[max(14px,env(safe-area-inset-bottom))] pt-2.5"
        >
          <div className="relative">
          {ayudaMic && (
            <div role="status" className="absolute -top-11 right-2 rounded-full bg-ink px-3.5 py-2 text-[12.5px] font-bold text-background shadow-card">
              Mantené presionado para hablar
            </div>
          )}
          <div
            className={
              "flex items-center gap-2 rounded-full py-1.5 pl-4 pr-1.5 shadow-float " +
              (estadoVoz !== "inactivo" ? "bg-chip-teal-bg" : "bg-card")
            }
          >
            {estadoVoz !== "inactivo" ? (
              <div role="status" aria-live="polite" className="flex min-w-0 flex-1 items-center gap-2.5 py-2">
                {estadoVoz === "procesando" ? (
                  <span aria-hidden className="size-4 shrink-0 animate-spin rounded-full border-2 border-primary/25 border-t-primary motion-reduce:animate-none" />
                ) : (
                  <span aria-hidden className="size-2.5 shrink-0 animate-pulse rounded-full bg-primary motion-reduce:animate-none" />
                )}
                <span className="truncate text-[14.5px] font-extrabold text-teal-deep">
                  {estadoVoz === "procesando" ? "Escribiendo lo que dijiste…" : "Te escucho… soltá para enviar"}
                </span>
              </div>
            ) : (
              <input
                value={entrada}
                onChange={(e) => alCambiarEntrada(e.target.value)}
                placeholder="Escribí o mantené el micrófono"
                disabled={enviando || agotado}
                className="min-w-0 flex-1 bg-transparent py-2 text-[15px] outline-none disabled:opacity-60"
              />
            )}
            {estadoVoz !== "procesando" && (
              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  void apretarMic();
                }}
                onPointerUp={soltarMic}
                onPointerCancel={soltarMic}
                onPointerLeave={soltarMic}
                onKeyDown={(e) => teclaMic(e, () => void apretarMic())}
                onKeyUp={(e) => teclaMic(e, soltarMic)}
                onBlur={soltarMic}
                onContextMenu={(e) => e.preventDefault()}
                style={{ touchAction: "none", WebkitUserSelect: "none", WebkitTouchCallout: "none" }}
                disabled={silenciada || agotado || enviando}
                aria-label={silenciada ? "vita está silenciada" : "Mantené presionado para hablar"}
                title={silenciada ? "vita está silenciada" : "Mantené presionado para hablar"}
                className={
                  "flex size-11 shrink-0 select-none items-center justify-center rounded-full transition-transform disabled:opacity-50 " +
                  (estadoVoz === "grabando" || estadoVoz === "escuchando" ? "scale-110 bg-primary text-primary-foreground" : "bg-chip-teal-bg text-primary")
                }
              >
                <VitaIcon name="mic" size={18} />
              </button>
            )}
            {estadoVoz === "inactivo" && (
              <button
                type="submit"
                disabled={!entrada.trim() || enviando || agotado}
                aria-label="Enviar"
                className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition-colors disabled:bg-secondary disabled:text-faint"
              >
                <VitaIcon name="send" size={18} />
              </button>
            )}
          </div>
          </div>
        </form>
      </div>
    </>
  );
}
