let sorteoWindow = null;
const btnLanzar = document.getElementById('btn-lanzar-pantalla');
const btnPremio = document.getElementById('btn-premio');
const statusPantalla = document.getElementById('status-pantalla');
const btnIniciarSorteo = document.getElementById('btn-iniciar-sorteo');
const sorteoEnCursoOverlay = document.getElementById('sorteo-en-curso-overlay');

// --- Conexión estable con la pantalla de sorteo vía CanalSorteo ---
// En vez de depender de la referencia de la ventana (que se pierde
// si esta página se recarga), escuchamos un "latido" periódico que
// envía sorteo.html mientras esté abierta, sin importar en qué
// pestaña/ventana se haya abierto.
const LATIDO_TIMEOUT_MS = 6000;
let ultimoLatido = 0;
let estadoSorteoRemoto = 'listo'; // 'listo' | 'girando'

// Al presionar "Iniciar Sorteo" pasa hasta ~1-1.5s antes de que la pantalla
// de sorteo confirme que ya está girando. Si en ese lapso llega un latido
// con el estado "listo" que quedó desactualizado (se envió justo antes de
// que el comando surtiera efecto), actualizarStatusPantalla() volvía a
// habilitar el botón sin querer, dejando una ventana breve en la que un
// segundo toque/clic disparaba OTRO sorteo. Esta bandera evita eso: una vez
// enviado el comando, el botón queda deshabilitado hasta la confirmación
// real (o hasta un máximo de espera, por si esa confirmación se pierde).
let comandoIniciarPendiente = false;
let comandoIniciarTimeoutId = null;
const limpiarComandoIniciarPendiente = () => {
    comandoIniciarPendiente = false;
    if (comandoIniciarTimeoutId) { clearTimeout(comandoIniciarTimeoutId); comandoIniciarTimeoutId = null; }
};

// Una vez que la pantalla confirma "sorteo-iniciado", NO debemos volver a
// habilitar el botón solo porque llegue un latido con estado "listo": en la
// práctica eso puede pasar por un corte de red momentáneo con el backend
// remoto, o si queda abierta una segunda pestaña/ventana de sorteo.html
// enviando su propio latido "listo" de fondo. Antes, un solo latido así
// bastaba para des-deshabilitar el botón un instante (el modal "aparece y
// desaparece"), y un clic real en esa ventana disparaba un segundo sorteo
// de verdad. Con esta bandera, mientras haya un sorteo confirmado en curso,
// se ignora el estado de los latidos y solo "sorteo-terminado" (o perder la
// conexión por completo) puede volver a habilitar el botón.
let sorteoEnCursoConfirmado = false;
let sorteoEnCursoConfirmadoTimeoutId = null;
const limpiarSorteoEnCursoConfirmado = () => {
    sorteoEnCursoConfirmado = false;
    if (sorteoEnCursoConfirmadoTimeoutId) { clearTimeout(sorteoEnCursoConfirmadoTimeoutId); sorteoEnCursoConfirmadoTimeoutId = null; }
};

const defaultData = {
    mesas: [ 'Blackjack 17', 'Blackjack 15', 'Blackjack 34', 'Draw-Poker 7', 'Draw-Poker 12', 'Hold\'em-Poker 8', 'Caribbean-Poker 13', 'Ruleta 21', 'Ruleta 22', 'Ruleta 23', 'Ruleta 24', 'Ruleta 25' ],
    colores21: ['Lila', 'Amarilla', 'Roja', 'Verde', 'Azul', 'Damasco', 'Plomo', 'Burdeo'],
    colores22: ['Amarillo', 'Verde', 'Azul', 'Celeste', 'Café', 'Negro', 'Burdeo', 'Rojo', 'Naranjo', 'Calipso', 'Gris'],
    colores23: ['Amarillo', 'Verde', 'Azul', 'Celeste', 'Café', 'Negro', 'Burdeo', 'Rojo', 'Naranjo', 'Calipso', 'Gris'],
    colorMap: { 'lila': '#9B59B6', 'amarillo': '#F1C40F', 'amarilla': '#F1C40F', 'rojo': '#E74C3C', 'roja': '#E74C3C', 'verde': '#2ECC71', 'azul': '#3498DB', 'plomo': '#95A5A6', 'naranjo': '#E67E22', 'damasco': '#D5904A', 'burdeo': '#C0392B', 'celeste': '#5DADE2', 'cafe': '#A0522D', 'negro': '#000000', 'calipso': '#00A896', 'gris': '#7f8c8d' },
    montoPremio: 100000,
    duracionMesa: 3,
    duracionGanador: 3,
    confetiActivado: true,
    mensajeEstadoActivado: true,
    fuegosArtificialesActivado: true,
    confetiExplosivoActivado: true,
    temaSorteo: 'original'
};

let todasLasMesas, coloresRuleta21, coloresRuleta22, coloresRuleta23, colorMap, montoPremio;
const inputMontoPremio = document.getElementById('input-monto-premio');
const montoPremioPreview = document.getElementById('monto-premio-preview');
const inputDuracionMesa = document.getElementById('input-duracion-mesa');
const inputDuracionGanador = document.getElementById('input-duracion-ganador');
const inputConfetiActivado = document.getElementById('input-confeti-activado');
const inputMensajeActivado = document.getElementById('input-mensaje-activado');
const inputFuegosActivado = document.getElementById('input-fuegos-activado');
const inputConfetiExplosivoActivado = document.getElementById('input-confeti-explosivo-activado');
const inputsTemaSorteo = document.querySelectorAll('input[name="tema-sorteo"]');
const formatMonto = (numero) => (Number(numero) || 0).toLocaleString('es-CL');
const actualizarPreviewMonto = () => { montoPremioPreview.textContent = formatMonto(inputMontoPremio.value); };

// --- Sincronización remota (Google Apps Script) ---
// Ya viene conectada automáticamente (URL incluida en canal.js); este botón
// es solo para el caso avanzado de apuntar a otro backend en este dispositivo.
const btnSyncRemotaAvanzado = document.getElementById('btn-sync-remota-avanzado');
const editarUrlRemotaAvanzado = () => {
    const actual = CanalSorteo.obtenerUrlRemota();
    const nueva = prompt('La sincronización remota ya viene conectada automáticamente.\nSolo edita esto si quieres usar otro backend en este dispositivo:', actual);
    if (nueva !== null) {
        CanalSorteo.configurarUrlRemota(nueva);
        alert('¡Listo! Este dispositivo usará esa URL de sincronización remota.');
    }
};

// --- Lógica de Control de Ventana ---
function lanzarPantallaSorteo() { if (sorteoWindow && !sorteoWindow.closed) { sorteoWindow.focus(); return; } sorteoWindow = window.open('sorteo.html', 'Sorteo', 'fullscreen=yes,menubar=no,toolbar=no,location=no,status=no'); if (!sorteoWindow) { alert("El navegador bloqueó la ventana emergente."); return; } }

function actualizarStatusPantalla() {
    const conectado = (Date.now() - ultimoLatido) < LATIDO_TIMEOUT_MS;
    btnLanzar.textContent = (sorteoWindow && !sorteoWindow.closed) ? 'Enfocar Pantalla' : 'Lanzar Pantalla';

    if (conectado) {
        const girando = estadoSorteoRemoto === 'girando' || comandoIniciarPendiente || sorteoEnCursoConfirmado;
        statusPantalla.textContent = girando ? 'Sorteando...' : 'Conectado';
        statusPantalla.className = girando ? 'girando' : 'conectado';
        btnIniciarSorteo.disabled = girando;
        sorteoEnCursoOverlay.hidden = !girando;
    } else {
        statusPantalla.textContent = 'Desconectado';
        statusPantalla.className = 'desconectado';
        btnIniciarSorteo.disabled = true;
        btnPremio.disabled = true;
        limpiarComandoIniciarPendiente();
        limpiarSorteoEnCursoConfirmado();
        sorteoEnCursoOverlay.hidden = true;
    }
}

function entregarPremio() {
    if ((Date.now() - ultimoLatido) >= LATIDO_TIMEOUT_MS) { alert('La pantalla de sorteo no está conectada.'); return; }
    CanalSorteo.enviar({ tipo: 'entregar-premio' });
    btnPremio.disabled = true;
}
function iniciarSorteoRemoto() {
    if ((Date.now() - ultimoLatido) >= LATIDO_TIMEOUT_MS) { alert('La pantalla de sorteo no está conectada.'); return; }
    // Evita que un doble clic/doble toque, o un segundo intento mientras la
    // confirmación de la pantalla todavía no llega, dispare otro sorteo.
    if (comandoIniciarPendiente || estadoSorteoRemoto === 'girando') return;
    comandoIniciarPendiente = true;
    CanalSorteo.enviar({ tipo: 'iniciar-sorteo' });
    btnPremio.disabled = true;
    btnIniciarSorteo.disabled = true;
    // Sin esto, el mensaje "Sorteando..." y el modal que bloquea el panel
    // tardaban hasta 1 segundo en aparecer (recién con el siguiente tick del
    // setInterval de actualizarStatusPantalla), en vez de salir al instante.
    actualizarStatusPantalla();
    // Respaldo: si por algún motivo nunca llega "sorteo-iniciado" (ej. se
    // perdió el mensaje), no dejamos el botón deshabilitado para siempre.
    comandoIniciarTimeoutId = setTimeout(() => { comandoIniciarPendiente = false; actualizarStatusPantalla(); }, 8000);
}

CanalSorteo.escuchar((mensaje) => {
    if (!mensaje || !mensaje.tipo) return;
    switch (mensaje.tipo) {
        case 'config-actualizada':
            refrescarPanelDesdeConfig(mensaje.datos);
            break;
        case 'latido':
            ultimoLatido = Date.now();
            estadoSorteoRemoto = mensaje.estado || 'listo';
            break;
        case 'sorteo-iniciado': {
            limpiarComandoIniciarPendiente();
            estadoSorteoRemoto = 'girando';
            sorteoEnCursoConfirmado = true;
            if (sorteoEnCursoConfirmadoTimeoutId) clearTimeout(sorteoEnCursoConfirmadoTimeoutId);
            // Respaldo de seguridad por si "sorteo-terminado" nunca llega
            // (se perdió el mensaje, se cerró la pantalla, etc.): se calcula
            // según la duración real configurada, más un margen amplio para
            // el mensaje de ganador, el confeti y la latencia de red, para
            // no volver a habilitar el botón mientras el sorteo real sigue
            // corriendo.
            const margenSeguridadMs = 20000;
            const duracionTotalMs = ((Number(inputDuracionMesa.value) || 3) + (Number(inputDuracionGanador.value) || 3)) * 1000;
            sorteoEnCursoConfirmadoTimeoutId = setTimeout(() => { sorteoEnCursoConfirmado = false; actualizarStatusPantalla(); }, duracionTotalMs + margenSeguridadMs);
            btnIniciarSorteo.disabled = true;
            btnPremio.disabled = true;
            break;
        }
        case 'sorteo-terminado':
            limpiarComandoIniciarPendiente();
            limpiarSorteoEnCursoConfirmado();
            estadoSorteoRemoto = 'listo';
            btnPremio.disabled = false;
            btnIniciarSorteo.disabled = false;
            break;
        case 'premio-entregado':
            btnPremio.disabled = true;
            break;
        case 'sesion-rechazada':
            // El servidor no aceptó el cambio: la sesión venció o el PIN se
            // cambió en otro dispositivo. Hay que volver a entrar y repetirlo.
            bloquearPanel(mensaje.campo === 'config'
                ? 'Tu sesión venció y el cambio NO se guardó. Ingresa el PIN y vuelve a apretar "Guardar y Sincronizar".'
                : 'Tu sesión venció. Ingresa el PIN de nuevo y, si la pantalla no reaccionó, repite la orden.');
            break;
    }
    actualizarStatusPantalla();
});

setInterval(actualizarStatusPantalla, 1000);

const guardarDatos = () => {
    const data = {
        mesas: todasLasMesas,
        colores21: coloresRuleta21,
        colores22: coloresRuleta22, // Guardado por separado
        colores23: coloresRuleta23, // Guardado por separado
        colorMap: colorMap,
        montoPremio: parseInt(inputMontoPremio.value, 10) || 0,
        duracionMesa: parseFloat(inputDuracionMesa.value) || defaultData.duracionMesa,
        duracionGanador: parseFloat(inputDuracionGanador.value) || defaultData.duracionGanador,
        confetiActivado: inputConfetiActivado.checked,
        mensajeEstadoActivado: inputMensajeActivado.checked,
        fuegosArtificialesActivado: inputFuegosActivado.checked,
        confetiExplosivoActivado: inputConfetiExplosivoActivado.checked,
        temaSorteo: (document.querySelector('input[name="tema-sorteo"]:checked') || {}).value || defaultData.temaSorteo,
        checkedMesas: Array.from(document.querySelectorAll('input[name="mesas-en-juego"]:checked')).map(cb => cb.value),
        checkedColores21: Array.from(document.querySelectorAll('input[name="colores-ruleta-21"]:checked')).map(cb => cb.value),
        checkedColores22: Array.from(document.querySelectorAll('input[name="colores-ruleta-22"]:checked')).map(cb => cb.value),
        checkedColores23: Array.from(document.querySelectorAll('input[name="colores-ruleta-23"]:checked')).map(cb => cb.value),
    };
    localStorage.setItem('mesasMillonariasData', JSON.stringify(data));
    CanalSorteo.enviar({ tipo: 'config-actualizada', datos: data });
    alert('¡Configuración guardada y sincronizada!');
};

// --- Migración: los colores de Ruleta 21/24/25 pasan a llamarse igual que
// las fichas reales del casino ("Amarillo"->"Amarilla", "Rojo"->"Roja",
// "Naranjo"->"Damasco"). Como ya había configuraciones guardadas con los
// nombres viejos, esto corre una sola vez al cargar el panel y corrige lo
// que haya en localStorage; el próximo "Guardar y Sincronizar" sube los
// nombres correctos a la pantalla de sorteo y a los demás dispositivos.
const RENOMBRES_COLORES_21 = { 'Amarillo': 'Amarilla', 'Rojo': 'Roja', 'Naranjo': 'Damasco' };
const migrarNombresColores21 = () => {
    const storedData = localStorage.getItem('mesasMillonariasData');
    if (!storedData) return;
    let data;
    try { data = JSON.parse(storedData); } catch (e) { return; }
    let cambio = false;
    ['colores21', 'checkedColores21'].forEach((campo) => {
        if (Array.isArray(data[campo])) {
            const renombrado = data[campo].map((v) => RENOMBRES_COLORES_21[v] || v);
            if (JSON.stringify(renombrado) !== JSON.stringify(data[campo])) { data[campo] = renombrado; cambio = true; }
        }
    });
    // Agrega los hex de los nombres nuevos sin pisar ninguna personalización propia.
    const colorMapCompleto = Object.assign({}, defaultData.colorMap, data.colorMap || {});
    if (JSON.stringify(colorMapCompleto) !== JSON.stringify(data.colorMap || {})) { data.colorMap = colorMapCompleto; cambio = true; }
    if (cambio) localStorage.setItem('mesasMillonariasData', JSON.stringify(data));
};

const cargarDatos = () => {
    const storedData = localStorage.getItem('mesasMillonariasData');
    const data = storedData ? JSON.parse(storedData) : defaultData;
    todasLasMesas = data.mesas || defaultData.mesas;
    coloresRuleta21 = data.colores21 || defaultData.colores21;
    coloresRuleta22 = data.colores22 || defaultData.colores22;
    coloresRuleta23 = data.colores23 || defaultData.colores23;
    colorMap = data.colorMap || defaultData.colorMap;
    montoPremio = (data.montoPremio !== undefined && data.montoPremio !== null) ? data.montoPremio : defaultData.montoPremio;
    inputMontoPremio.value = montoPremio;
    inputDuracionMesa.value = (data.duracionMesa !== undefined && data.duracionMesa !== null) ? data.duracionMesa : defaultData.duracionMesa;
    inputDuracionGanador.value = (data.duracionGanador !== undefined && data.duracionGanador !== null) ? data.duracionGanador : defaultData.duracionGanador;
    inputConfetiActivado.checked = (data.confetiActivado !== undefined && data.confetiActivado !== null) ? !!data.confetiActivado : defaultData.confetiActivado;
    inputMensajeActivado.checked = (data.mensajeEstadoActivado !== undefined && data.mensajeEstadoActivado !== null) ? !!data.mensajeEstadoActivado : defaultData.mensajeEstadoActivado;
    inputFuegosActivado.checked = (data.fuegosArtificialesActivado !== undefined && data.fuegosArtificialesActivado !== null) ? !!data.fuegosArtificialesActivado : defaultData.fuegosArtificialesActivado;
    inputConfetiExplosivoActivado.checked = (data.confetiExplosivoActivado !== undefined && data.confetiExplosivoActivado !== null) ? !!data.confetiExplosivoActivado : defaultData.confetiExplosivoActivado;
    const temaGuardado = data.temaSorteo || defaultData.temaSorteo;
    inputsTemaSorteo.forEach((input) => { input.checked = (input.value === temaGuardado); });
    actualizarPreviewMonto();
};

// Ojo: solo se resetean los checkboxes de las listas dinámicas (mesas y
// colores). Los checkboxes de efectos (confeti, mensaje, fuegos, etc.) ya
// los deja correctos cargarDatos() y no deben tocarse aquí.
const SELECTOR_CHECKBOXES_LISTAS = 'input[name="mesas-en-juego"], input[name="colores-ruleta-21"], input[name="colores-ruleta-22"], input[name="colores-ruleta-23"]';
const aplicarSeleccionesGuardadas = () => {
    const storedData = localStorage.getItem('mesasMillonariasData');
    document.querySelectorAll(SELECTOR_CHECKBOXES_LISTAS).forEach(cb => cb.checked = false);
    if (storedData) {
        const data = JSON.parse(storedData);
        (data.checkedMesas || []).forEach(val => { const cb = document.querySelector(`input[name="mesas-en-juego"][value="${val}"]`); if (cb) cb.checked = true; });
        (data.checkedColores21 || []).forEach(val => { const cb = document.querySelector(`input[name="colores-ruleta-21"][value="${val}"]`); if (cb) cb.checked = true; });
        (data.checkedColores22 || []).forEach(val => { const cb = document.querySelector(`input[name="colores-ruleta-22"][value="${val}"]`); if (cb) cb.checked = true; });
        (data.checkedColores23 || []).forEach(val => { const cb = document.querySelector(`input[name="colores-ruleta-23"][value="${val}"]`); if (cb) cb.checked = true; });
    } else {
         document.querySelectorAll(SELECTOR_CHECKBOXES_LISTAS).forEach(cb => cb.checked = true);
    }
};

// --- Reflejar en este panel lo que otro dispositivo acaba de guardar ---
// Sin esto, si dos dispositivos tienen el panel abierto, el que no guardó
// último sigue viendo su configuración vieja en pantalla (aunque ya no sea
// la real) y, si esa persona aprieta "Guardar", pisa sin querer el cambio
// del otro. Al recibir "config-actualizada" volvemos a leer todo desde
// localStorage y a redibujar el panel, igual que al cargar la página.
const avisoSync = document.getElementById('aviso-sync');
let avisoSyncTimeout = null;
const mostrarAvisoSincronizado = () => {
    if (!avisoSync) return;
    avisoSync.textContent = '🔄 La configuración se actualizó desde otro dispositivo.';
    avisoSync.classList.add('visible');
    clearTimeout(avisoSyncTimeout);
    avisoSyncTimeout = setTimeout(() => avisoSync.classList.remove('visible'), 4500);
};
const refrescarPanelDesdeConfig = (datos) => {
    if (!datos) return;
    const nuevoJson = JSON.stringify(datos);
    if (nuevoJson === localStorage.getItem('mesasMillonariasData')) return; // ya lo teníamos (ej. el eco de nuestro propio guardado)
    localStorage.setItem('mesasMillonariasData', nuevoJson);
    cargarDatos();
    generarSelectores('lista-mesas-juego', todasLasMesas, 'mesas-en-juego');
    generarSelectores('lista-colores-21', coloresRuleta21, 'colores-ruleta-21');
    generarSelectores('lista-colores-22', coloresRuleta22, 'colores-ruleta-22');
    generarSelectores('lista-colores-23', coloresRuleta23, 'colores-ruleta-23');
    aplicarSeleccionesGuardadas();
    mostrarAvisoSincronizado();
};

const formatColorName = (name) => { if (typeof name !== 'string') return ''; return name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, '-'); };
const crearCheckbox = (name, value) => { const li = document.createElement('li'); const label = document.createElement('label'); const checkbox = document.createElement('input'); checkbox.type = 'checkbox'; checkbox.name = name; checkbox.value = value; label.textContent = value; if (name.includes('colores')) { const hexColor = colorMap[formatColorName(value)] || '#ECF0F1'; label.style.color = hexColor; label.style.textShadow = '0 0 3px rgba(0,0,0,0.7)'; } const btnEliminar = document.createElement('button'); btnEliminar.className = 'btn-eliminar'; btnEliminar.innerHTML = '&#x2715;'; btnEliminar.title = `Eliminar "${value}"`; btnEliminar.onclick = (e) => { e.stopPropagation(); e.preventDefault(); eliminarOpcion(name, value); }; label.prepend(checkbox); li.appendChild(label); li.appendChild(btnEliminar); return li; };
const generarSelectores = (listId, dataArray, checkboxName) => { const listaElement = document.getElementById(listId); listaElement.innerHTML = ''; dataArray.forEach(item => listaElement.appendChild(crearCheckbox(checkboxName, item))); };
const toggleCheckboxes = (name, checked) => { document.querySelectorAll(`input[name="${name}"]`).forEach(cb => { cb.checked = checked; }); };

const eliminarOpcion = (name, value) => {
    if (!confirm(`¿Estás seguro de que quieres eliminar "${value}" permanentemente?`)) return;
    let arrayToUpdate, listId;
    if (name === 'mesas-en-juego') { arrayToUpdate = todasLasMesas; listId = 'lista-mesas-juego'; }
    else if (name === 'colores-ruleta-21') { arrayToUpdate = coloresRuleta21; listId = 'lista-colores-21'; }
    else if (name === 'colores-ruleta-22') { arrayToUpdate = coloresRuleta22; listId = 'lista-colores-22'; }
    else if (name === 'colores-ruleta-23') { arrayToUpdate = coloresRuleta23; listId = 'lista-colores-23'; }

    if (arrayToUpdate) {
        const index = arrayToUpdate.indexOf(value);
        if (index > -1) arrayToUpdate.splice(index, 1);
        generarSelectores(listId, arrayToUpdate, name);
    }
};

const agregarOpcion = (listId, checkboxName, dataArray, nombreInputId, hexInputId) => {
    const nombreInputElement = document.getElementById(nombreInputId);
    const newValue = nombreInputElement.value.trim();
    if (!newValue) { alert('Por favor, ingresa un valor.'); return; }
    const formattedValue = newValue.charAt(0).toUpperCase() + newValue.slice(1);

    if (dataArray.find(item => item.toLowerCase() === formattedValue.toLowerCase())) {
        alert(`"${formattedValue}" ya existe.`); return;
    }
    if (hexInputId) {
        const hexValue = document.getElementById(hexInputId).value;
        colorMap[formatColorName(formattedValue)] = hexValue;
    }
    dataArray.push(formattedValue);
    generarSelectores(listId, dataArray, checkboxName);
    // Sin esto, lo recién agregado queda en la lista pero SIN marcar, así que
    // no participa del sorteo hasta que alguien note que hay que tildarlo a
    // mano — que es justo lo que hacía parecer que "no aparecía".
    const nuevoCheckbox = document.querySelector(`input[name="${checkboxName}"][value="${CSS.escape(formattedValue)}"]`);
    if (nuevoCheckbox) nuevoCheckbox.checked = true;
    nombreInputElement.value = '';
    nombreInputElement.dispatchEvent(new Event('input'));
};

// --- Agregar color: además del selector visual (difícil de afinar a un tono
// exacto, sobre todo en tablet), se puede escribir el código hex directo si
// ya se sabe cuál es. Ambos quedan sincronizados y hay una vista previa en
// vivo del nombre con ese color, para confirmar antes de agregar.
const HEX_VALIDO = /^#[0-9A-Fa-f]{6}$/;
const configurarAgregarColor = (sufijo) => {
    const inputNombre = document.getElementById(`nuevo-color-nombre-${sufijo}-input`);
    const inputColor = document.getElementById(`nuevo-color-hex-${sufijo}-input`);
    const inputHexTexto = document.getElementById(`nuevo-color-hex-${sufijo}-texto`);
    const preview = document.getElementById(`nuevo-color-preview-${sufijo}`);

    const actualizarPreview = () => {
        preview.textContent = inputNombre.value.trim() || 'Vista previa';
        preview.style.color = HEX_VALIDO.test(inputHexTexto.value) ? inputHexTexto.value : inputColor.value;
    };

    inputHexTexto.value = inputColor.value.toUpperCase();
    inputColor.addEventListener('input', () => {
        inputHexTexto.value = inputColor.value.toUpperCase();
        inputHexTexto.classList.remove('hex-invalido');
        actualizarPreview();
    });
    inputHexTexto.addEventListener('input', () => {
        let valor = inputHexTexto.value.trim();
        if (valor && !valor.startsWith('#')) valor = '#' + valor;
        if (HEX_VALIDO.test(valor)) {
            inputHexTexto.classList.remove('hex-invalido');
            inputColor.value = valor;
        } else {
            inputHexTexto.classList.add('hex-invalido');
        }
        actualizarPreview();
    });
    inputNombre.addEventListener('input', actualizarPreview);
    actualizarPreview();
};
['21', '22', '23'].forEach(configurarAgregarColor);

// --- Event Listeners ---
btnLanzar.addEventListener('click', lanzarPantallaSorteo);
btnPremio.addEventListener('click', entregarPremio);
btnIniciarSorteo.addEventListener('click', iniciarSorteoRemoto);
document.getElementById('btn-guardar').addEventListener('click', guardarDatos);
document.getElementById('btn-agregar-mesa').addEventListener('click', () => agregarOpcion('lista-mesas-juego', 'mesas-en-juego', todasLasMesas, 'nueva-mesa-input'));
document.getElementById('btn-agregar-color-21').addEventListener('click', () => agregarOpcion('lista-colores-21', 'colores-ruleta-21', coloresRuleta21, 'nuevo-color-nombre-21-input', 'nuevo-color-hex-21-input'));
document.getElementById('btn-agregar-color-22').addEventListener('click', () => agregarOpcion('lista-colores-22', 'colores-ruleta-22', coloresRuleta22, 'nuevo-color-nombre-22-input', 'nuevo-color-hex-22-input'));
document.getElementById('btn-agregar-color-23').addEventListener('click', () => agregarOpcion('lista-colores-23', 'colores-ruleta-23', coloresRuleta23, 'nuevo-color-nombre-23-input', 'nuevo-color-hex-23-input'));
inputMontoPremio.addEventListener('input', actualizarPreviewMonto);
btnSyncRemotaAvanzado.addEventListener('click', editarUrlRemotaAvanzado);

document.addEventListener('DOMContentLoaded', () => {
    migrarNombresColores21();
    cargarDatos();
    generarSelectores('lista-mesas-juego', todasLasMesas, 'mesas-en-juego');
    generarSelectores('lista-colores-21', coloresRuleta21, 'colores-ruleta-21');
    generarSelectores('lista-colores-22', coloresRuleta22, 'colores-ruleta-22');
    generarSelectores('lista-colores-23', coloresRuleta23, 'colores-ruleta-23');
    aplicarSeleccionesGuardadas();
    actualizarStatusPantalla();
});

// --- Ayuda contextual ("?") y Manual de Uso ---
// Textos pensados para alguien que nunca ha usado el sistema: explican qué
// hace cada control y qué esperar en pantalla, sin tecnicismos.
const TEXTOS_AYUDA = {
    'control-pantalla': {
        titulo: 'Control de Pantalla de Sorteo',
        texto: '<p><strong>Lanzar Pantalla</strong> abre la Pantalla de Sorteo: la ventana que debes mostrar en el TV o monitor que ven los clientes.</p>' +
            '<p>El indicador <strong>Conectado / Desconectado</strong> te dice si esa pantalla está abierta y respondiendo. Si dice "Desconectado", ábrela de nuevo con "Lanzar Pantalla".</p>' +
            '<p><strong>▶️ Iniciar Sorteo</strong> hace girar las tómbolas (mesa y ganador) en la pantalla grande. Se activa solo cuando hay conexión.</p>' +
            '<p><strong>🎉 Entregar Premio</strong> se aprieta cuando el cliente ya retiró su premio: muestra un aviso de "premio entregado" y deja la pantalla lista para el próximo sorteo.</p>',
    },
    premio: {
        titulo: '💰 Premio',
        texto: '<p>Es el monto que se muestra en la Pantalla de Sorteo (por ejemplo, "100.000"). Cámbialo aquí antes de guardar si el premio del día es distinto.</p>',
    },
    duracion: {
        titulo: '⏱️ Duración de las tómbolas',
        texto: '<p>Controla cuántos segundos gira cada tómbola antes de detenerse: "Mesa" es la que elige la mesa ganadora, y "Ganador" es la que elige el color de ruleta o el puesto ganador.</p>' +
            '<p>Un valor más alto genera más suspenso; un valor más bajo hace el sorteo más rápido.</p>',
    },
    confeti: {
        titulo: '🎊 Confeti',
        texto: '<p>Cuando está activado, cae confeti en la pantalla en el momento en que se revela el ganador, como celebración. Desactívalo si prefieres una pantalla más sobria.</p><p>Con el Tema Navidad, en vez de confeti de colores caen copos de nieve.</p>',
    },
    mensaje: {
        titulo: '💬 Mensaje',
        texto: '<p>Es el aviso de texto que aparece dentro de la Pantalla de Sorteo (por ejemplo "Girando la tómbola..." o "¡Tenemos ganador!"). Desactívalo si no quieres que se muestre ningún texto de estado ahí.</p>',
    },
    'efectos-tema23': {
        titulo: '🎆 Fuegos y 🎇 Confeti explosivo',
        texto: '<p>Son animaciones decorativas de fondo que aparecen solas, de vez en cuando, mientras la Pantalla de Sorteo está inactiva.</p>' +
            '<p><strong>Ojo:</strong> solo se ven cuando el tema elegido es "Tema 2" o "Tema 3". En el "Tema Original" no aparecen (ese tema ya tiene sus propias luces).</p>',
    },
    'sync-avanzado': {
        titulo: '🌐 Sincronización remota (avanzado)',
        texto: '<p>La sincronización entre este panel y la Pantalla de Sorteo ya viene conectada automáticamente: <strong>no necesitas tocar este botón para el uso normal</strong>.</p>' +
            '<p>Solo úsalo si un técnico te pide apuntar este dispositivo a otro servidor de sincronización distinto.</p>',
    },
    temas: {
        titulo: 'Tema de la Pantalla de Sorteo',
        texto: '<p>Elige el fondo visual que se muestra en la pantalla grande: Original, Tema 2, Tema 3 o Navidad. Haz clic en la imagen que prefieras y luego aprieta "Guardar y Sincronizar".</p>',
    },
    'mesas-en-juego': {
        titulo: 'Mesas en juego',
        texto: '<p>Aquí marcas qué mesas pueden salir sorteadas hoy. Solo las mesas marcadas participan; las desmarcadas se ignoran.</p>' +
            '<p>Puedes agregar una mesa nueva escribiendo su nombre abajo y apretando "Agregar", o eliminar una existente con la ✕ que aparece al pasar el mouse o el dedo sobre ella.</p>',
    },
    'colores-ruletas': {
        titulo: 'Colores de Ruletas',
        texto: '<p>Cada grupo de mesas de ruleta (21-24-25, 22 y 23) tiene su propia lista de colores posibles. Cuando el sorteo elige una de esas mesas, el color ganador se sortea solo entre los colores marcados de su grupo.</p>' +
            '<p>Marca o desmarca colores, o agrega uno nuevo con su nombre y su color exacto usando el selector de color.</p>',
    },
    guardar: {
        titulo: 'Guardar y Sincronizar',
        texto: '<p><strong>Ningún cambio que hagas en este panel se aplica hasta que aprietes este botón.</strong> Úsalo siempre después de modificar mesas, colores, premio, tiempos, efectos o el tema.</p>',
    },
    'seguridad-pin': {
        titulo: '🔒 Seguridad del Panel',
        texto: '<p>Aquí puedes cambiar el PIN de 4 dígitos que pide este panel al abrirse (viene en <strong>2026</strong> por defecto). Escribe el nuevo PIN dos veces y aprieta "Cambiar PIN".</p>' +
            '<p>El PIN se guarda en el servidor, no en este dispositivo. Al cambiarlo, los demás dispositivos que tengan el panel abierto tendrán que ingresar el PIN nuevo.</p>' +
            '<p>Si alguien se equivoca de PIN 10 veces seguidas, el ingreso queda bloqueado 15 minutos en todos los dispositivos (los que ya estaban dentro siguen funcionando).</p>',
    },
};

const modalAyuda = document.getElementById('modal-ayuda');
const modalAyudaTitulo = document.getElementById('modal-ayuda-titulo');
const modalAyudaTexto = document.getElementById('modal-ayuda-texto');
const modalManual = document.getElementById('modal-manual');
const modalSeguridad = document.getElementById('modal-seguridad');

const mostrarAyuda = (clave) => {
    const contenido = TEXTOS_AYUDA[clave];
    if (!contenido) return;
    modalAyudaTitulo.textContent = contenido.titulo;
    modalAyudaTexto.innerHTML = contenido.texto;
    modalAyuda.classList.add('visible');
};
const cerrarModales = () => {
    modalAyuda.classList.remove('visible');
    modalManual.classList.remove('visible');
    modalSeguridad.classList.remove('visible');
};

document.querySelectorAll('.btn-ayuda').forEach((boton) => {
    boton.addEventListener('click', (e) => {
        // Varios botones "?" viven dentro de un <summary>: sin esto, el
        // clic también abriría/cerraría esa sección de golpe.
        e.preventDefault();
        e.stopPropagation();
        mostrarAyuda(boton.dataset.ayuda);
    });
});
document.getElementById('btn-manual').addEventListener('click', () => modalManual.classList.add('visible'));
document.getElementById('modal-ayuda-cerrar').addEventListener('click', () => modalAyuda.classList.remove('visible'));
document.getElementById('modal-manual-cerrar').addEventListener('click', () => modalManual.classList.remove('visible'));
document.getElementById('btn-seguridad').addEventListener('click', () => modalSeguridad.classList.add('visible'));
document.getElementById('modal-seguridad-cerrar').addEventListener('click', () => modalSeguridad.classList.remove('visible'));
[modalAyuda, modalManual, modalSeguridad].forEach((overlay) => {
    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.classList.remove('visible'); });
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') cerrarModales(); });
document.getElementById('modal-seguridad-texto').innerHTML = TEXTOS_AYUDA['seguridad-pin'].texto;

// --- Login por PIN de 4 dígitos ---
// El PIN vive solo en el backend (Google Apps Script): este panel nunca lo
// conoce de antemano. Al ingresarlo se le pregunta al servidor, que si es
// correcto entrega una "sesión"; sin ella el servidor rechaza los cambios
// de configuración y los comandos de sorteo, aunque alguien llame a la URL
// del backend directamente.
//
// Si no hay conexión con el servidor, se acepta el último PIN que funcionó
// en este dispositivo (guardado como hash), para poder seguir usando el
// panel con la pantalla de sorteo en el mismo navegador.
const CLAVE_HASH_PIN = 'mesasMillonariasPinHash';
const CLAVE_SESION_ACTIVA = 'mesasMillonariasSesionActiva';
let pinIngresado = '';
let verificandoPin = false;
const pinOverlay = document.getElementById('pin-overlay');
const panelContenido = document.getElementById('panel-contenido');
const pinDigitosEls = document.querySelectorAll('.pin-digito');
const pinErrorEl = document.getElementById('pin-error');

const hashPin = async (pin) => {
    if (!window.crypto || !crypto.subtle) return null;
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('mesas-millonarias:' + pin));
    return Array.from(new Uint8Array(bytes)).map((b) => b.toString(16).padStart(2, '0')).join('');
};
const recordarPinLocal = async (pin) => {
    try { const h = await hashPin(pin); if (h) localStorage.setItem(CLAVE_HASH_PIN, h); } catch (e) { /* ignorar */ }
};
const coincidePinLocal = async (pin) => {
    try {
        const guardado = localStorage.getItem(CLAVE_HASH_PIN);
        return !!guardado && guardado === await hashPin(pin);
    } catch (e) { return false; }
};

// Guarda que hay una sesión activa (sobrevive a recargas de la página)
const guardarSesionActiva = () => {
    try { sessionStorage.setItem(CLAVE_SESION_ACTIVA, 'true'); } catch (e) { /* ignorar */ }
};

// Verifica si hay una sesión activa guardada
const haySesionActiva = () => {
    try { return sessionStorage.getItem(CLAVE_SESION_ACTIVA) === 'true'; } catch (e) { return false; }
};

// Limpia la sesión activa (cuando se bloquea el panel)
const limpiarSesionActiva = () => {
    try { sessionStorage.removeItem(CLAVE_SESION_ACTIVA); } catch (e) { /* ignorar */ }
};

const actualizarDigitosPin = () => {
    pinDigitosEls.forEach((d, i) => d.classList.toggle('lleno', i < pinIngresado.length));
};

const mostrarErrorPin = (texto) => {
    pinErrorEl.textContent = texto;
    pinErrorEl.hidden = false;
};

const desbloquearPanel = () => {
    pinOverlay.classList.add('desbloqueado');
    setTimeout(() => { pinOverlay.hidden = true; }, 200);
    panelContenido.hidden = false;
    guardarSesionActiva();
};

// Vuelve a pedir el PIN (ej. la sesión venció o se cambió el PIN en otro
// dispositivo). Lo que estaba en pantalla sin guardar no se pierde: el
// panel solo se oculta.
const bloquearPanel = (motivo) => {
    cerrarModales();
    pinIngresado = '';
    actualizarDigitosPin();
    pinOverlay.hidden = false;
    pinOverlay.classList.remove('desbloqueado');
    panelContenido.hidden = true;
    limpiarSesionActiva();
    if (motivo) mostrarErrorPin(motivo);
};

const verificarPin = async () => {
    const pin = pinIngresado;
    verificandoPin = true;
    mostrarErrorPin('Verificando...');
    const r = await CanalSorteo.login(pin);
    let error = null;
    if (r.ok) {
        recordarPinLocal(pin);
    } else if (r.error === 'sin-conexion' && await coincidePinLocal(pin)) {
        // Sin servidor: se entra igual, pero los cambios solo llegan a la
        // pantalla de sorteo abierta en este mismo navegador.
    } else if (r.error === 'bloqueado') {
        const hora = new Date(r.bloqueadoHasta).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' });
        error = `Demasiados intentos fallidos. Intenta de nuevo a las ${hora}.`;
    } else if (r.error === 'sin-conexion') {
        error = 'No hay conexión con el servidor. Revisa internet e intenta de nuevo.';
    } else if (r.error === 'backend-antiguo') {
        error = 'El servidor de sincronización necesita actualizarse (Codigo.gs).';
    } else {
        error = 'PIN incorrecto, intenta de nuevo.';
    }
    verificandoPin = false;
    if (!error) {
        pinErrorEl.hidden = true;
        desbloquearPanel();
        return;
    }
    mostrarErrorPin(error);
    pinDigitosEls.forEach((d) => d.classList.add('error'));
    setTimeout(() => {
        pinIngresado = '';
        actualizarDigitosPin();
        pinDigitosEls.forEach((d) => d.classList.remove('error'));
    }, 500);
};

const presionarTeclaPin = (numero) => {
    if (verificandoPin || pinIngresado.length >= 4) return;
    pinIngresado += numero;
    pinErrorEl.hidden = true;
    actualizarDigitosPin();
    if (pinIngresado.length === 4) setTimeout(verificarPin, 150);
};
const borrarDigitoPin = () => {
    if (verificandoPin) return;
    pinIngresado = pinIngresado.slice(0, -1);
    pinErrorEl.hidden = true;
    actualizarDigitosPin();
};

document.querySelectorAll('#teclado-numerico .tecla[data-num]').forEach((boton) => {
    boton.addEventListener('click', () => presionarTeclaPin(boton.dataset.num));
});
document.getElementById('pin-borrar').addEventListener('click', borrarDigitoPin);
document.addEventListener('keydown', (e) => {
    if (pinOverlay.hidden) return;
    if (/^[0-9]$/.test(e.key)) presionarTeclaPin(e.key);
    else if (e.key === 'Backspace') borrarDigitoPin();
});

// Ojo para ver/ocultar lo escrito en los campos de PIN nuevo.
const ocultarPinesVisibles = () => {
    document.querySelectorAll('.btn-ver-pin').forEach((boton) => {
        document.getElementById(boton.dataset.para).type = 'password';
        boton.classList.remove('activo');
        boton.setAttribute('aria-label', 'Mostrar PIN');
        boton.title = 'Mostrar PIN';
    });
};
document.querySelectorAll('.btn-ver-pin').forEach((boton) => {
    boton.addEventListener('click', () => {
        const input = document.getElementById(boton.dataset.para);
        const mostrar = input.type === 'password';
        input.type = mostrar ? 'text' : 'password';
        boton.classList.toggle('activo', mostrar);
        boton.setAttribute('aria-label', mostrar ? 'Ocultar PIN' : 'Mostrar PIN');
        boton.title = mostrar ? 'Ocultar PIN' : 'Mostrar PIN';
    });
});
document.getElementById('btn-seguridad').addEventListener('click', ocultarPinesVisibles);

const btnCambiarPin = document.getElementById('btn-cambiar-pin');
btnCambiarPin.addEventListener('click', async () => {
    const inputNuevo = document.getElementById('input-nuevo-pin');
    const inputConfirmar = document.getElementById('input-confirmar-pin');
    const nuevo = inputNuevo.value.trim();
    const confirmacion = inputConfirmar.value.trim();
    if (!/^[0-9]{4}$/.test(nuevo)) { alert('El PIN debe tener exactamente 4 dígitos.'); return; }
    if (nuevo !== confirmacion) { alert('Los dos PIN no coinciden.'); return; }
    if (!CanalSorteo.tieneSesion()) { alert('Para cambiar el PIN hace falta conexión con el servidor. Vuelve a entrar al panel cuando haya internet.'); return; }
    btnCambiarPin.disabled = true;
    const r = await CanalSorteo.cambiarPin(nuevo);
    btnCambiarPin.disabled = false;
    if (r.ok) {
        recordarPinLocal(nuevo);
        inputNuevo.value = '';
        inputConfirmar.value = '';
        modalSeguridad.classList.remove('visible');
        alert('¡PIN cambiado! Los demás dispositivos tendrán que ingresar el PIN nuevo.');
    } else if (r.error === 'sesion-invalida') {
        bloquearPanel('Tu sesión venció. Ingresa el PIN de nuevo.');
    } else {
        alert('No se pudo cambiar el PIN. Revisa la conexión e intenta de nuevo.');
    }
});

// Al cargar la página: si hay una sesión activa, entrar directamente al panel
// sin pedir el PIN otra vez (ej. si se actualizó la página).
if (haySesionActiva()) {
    desbloquearPanel();
}

