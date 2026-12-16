# Fixes y mejoras — 2026-12-16 — v0.26.0

Pedido de Faku (anotaciones `anotaciones-2026-12-16-07-04.json` + mensaje). `[ ]` pendiente · `[~]` parcial (código/tests OK, falta verificación visual) · `[x]` hecho y verificado.

## Voz y audio

- [x] **Voces robóticas / calidad de audio** — el `SentenceChunker` cortaba el primer chunk en la primera coma y emitía cada oración como un request TTS independiente (reinicio de prosodia en todos los proveedores). Ahora el primer chunk espera una oración completa y los siguientes agrupan oraciones cortas (~80+ caracteres); sin cortes por coma en frases normales. Tests de `call-chunker` actualizados. (Falta escucha subjetiva con Cartesia real.)
- [~] **Caramel local TTS** (trabajo previo en el working tree) incluido en el batch: proveedor `caramel`, engine Python y docs ADR 0024; `bun run check` verde.

## Claves y proveedores

- [x] **Clave custom en la sección Claves** — fila "API personalizada" (`VT_CUSTOM_LLM_KEY`, opcional) visible en el grupo Cerebro y voz; agregada la fila **OpenCode Zen** (`OPENCODE_API_KEY`) con validación contra `opencode.ai/zen/v1/models`.
- [x] **OpenCode como proveedor** — nuevo preset de cerebro `opencode` (OpenAI-compatible, `https://opencode.ai/zen`, clave `OPENCODE_API_KEY`, modelo configurable).
- [x] **llama.cpp, vLLM, LM Studio** — nuevos proveedores locales OpenAI-compatible con endpoints por defecto (`127.0.0.1:8080`, `:8000`, `:1234`), modelo y dirección configurables.
- [x] **Cerebro con API custom y clave** — al elegir cualquier proveedor con clave (custom incluido) el tab Cerebro muestra un campo inline para guardar/cambiar la clave en el key store central; enlace a Claves.
- [x] **Modelo de decisión elegible (API o local)** — nuevo `decision` en preferencias (provider, model, baseUrl) con defaults locales; `liveDecisionLlm` en `core/src/services.ts` lo resuelve con `resolveBrainConfig` (soporta todos los proveedores y claves); UI en Preferencias > Decisiones.

## Hugging Face

- [~] **Botón de descarga y selector de Hugging Face (LLM y STT)** — `ModelsPanel` reemplaza el comando copiable por botón **Descargar** que ejecuta `hf download` en segundo plano (usa `VT_HF`, el venv de voice o `hf` del PATH), con estado Descargando/error. Agregado formulario "Elegir modelo de Hugging Face" (repo + archivo opcional) para descargar cualquier modelo al caché local. La selección dinámica de un repo arbitrario como backend de STT/llama-server en runtime queda para seguimiento.

## Llamada y diario

- [~] **Sidebar flotante, redondeada, centrada y plegable con Ctrl+S** — `nav` con margen, borde redondeado y shadow; botones centrados verticalmente; atajo por defecto `Ctrl+S` (antes Ctrl+B).
- [~] **Modo Llamada/Diario centrado en X** — grupo de modo y hint centrados.
- [~] **Instrucciones propias del cerebro a ancho completo** — `Field wide` ya no limita a `max-w-2xl`.
- [~] **Acento tiñe el fondo** — `--bg` derivado del acento (light/dark) vía `color-mix`.
- [~] **Imagen de fondo custom** — selector de imagen en Apariencia (se reduce a ≤1920 px, se guarda como data URL en localStorage y se pinta con velo del color de fondo).
- [~] **Placeholder de Diarios alineado con la lista** — grilla reestructurada para que el panel vacío empiece a la misma altura que la lista.
- [x] **Quitar extensión y capitalizar nombres de procesos** — `processDisplayName` (`Discord.exe` → `Discord`, `zapfast.exe` → `Zapfast`) usado en la lista de Captura; test agregado.
- [x] **Orbe de Ether no carga / tarda** — causa raíz en dev: StrictMode monta dos veces y el cleanup del primer montaje desconfiguraba el contexto WebGPU del canvas mientras el segundo lo usaba (`getCurrentTexture: context is not configured`). Se quitó StrictMode en `src/main.tsx` (producción no lo duplica) y se pasó `intro="none"` al orbe para que aparezca al instante sin la intro de 3,66 s.

## Checks

- `bun run check`: typecheck OK, oxlint (1 warning preexistente fuera del cambio), oxfmt OK, **677 tests pasando**.
