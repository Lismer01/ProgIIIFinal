const api = async (url, options = {}) => {
  const res = await fetch(url, { headers: { "Content-Type": "application/json" }, ...options });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || data.mensaje || "Error de solicitud");
    err.data = data;
    err.status = res.status;
    throw err;
  }
  return data;
};

document.getElementById("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = document.getElementById("login-email").value;
  const password = document.getElementById("login-password").value;
  const errorEl = document.getElementById("login-error");
  errorEl.textContent = "";
  try {
    const user = await api("/api/login", { method: "POST", body: JSON.stringify({ email, password }) });
    enterApp(user);
  } catch (err) {
    errorEl.textContent = err.message;
  }
});

document.getElementById("logout-btn").addEventListener("click", async () => {
  await api("/api/logout", { method: "POST" });
  location.reload();
});

// ---------- Atajo de administradora ----------
// Solo cambia qué formulario se muestra (el subtítulo y el hint), a modo de guía
// visual. NUNCA precarga la contraseña: la persona debe escribirla ella misma.
// El rol real siempre lo verifica el backend contra la cuenta que inició sesión.
let adminMode = false;
document.getElementById("admin-toggle-btn").addEventListener("click", () => {
  adminMode = !adminMode;
  const subtitle = document.getElementById("login-portal-subtitle");
  const emailInput = document.getElementById("login-email");
  const passwordInput = document.getElementById("login-password");
  const hint = document.getElementById("login-hint");
  const toggleBtn = document.getElementById("admin-toggle-btn");

  emailInput.value = "";
  passwordInput.value = "";

  if (adminMode) {
    subtitle.textContent = "Portal de Administradora";
    hint.textContent = "Ingresa tu correo y contraseña de administradora.";
    toggleBtn.textContent = "← Volver al acceso normal";
  } else {
    subtitle.textContent = "Agenda de citas y gestión del salón";
    hint.textContent = "Ingresa tu correo y contraseña.";
    toggleBtn.textContent = "🔑 Entrar como administradora";
  }
});

let currentUser = null;

function enterApp(user) {
  currentUser = user;
  document.getElementById("user-name").textContent = user.name;
  const badge = document.getElementById("user-role-badge");
  badge.textContent = user.role === "admin" ? "Administradora" : "Recepción";
  document.getElementById("login-screen").classList.add("hidden");
  document.getElementById("app-screen").classList.remove("hidden");
  initApp();
}

(async function checkSession() {
  try {
    const user = await api("/api/me");
    enterApp(user);
  } catch (e) {}
})();


function setupTabs() {
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".tab-content").forEach((c) => c.classList.remove("active"));
      btn.classList.add("active");
      document.getElementById(`tab-${btn.dataset.tab}`).classList.add("active");
      if (btn.dataset.tab === "dashboard") loadDashboard();
      if (btn.dataset.tab === "historial") loadHistorial();
      if (btn.dataset.tab === "citas") loadCitas();
      if (btn.dataset.tab === "clientas") loadClientas();
      if (btn.dataset.tab === "servicios") loadServicios();
      if (btn.dataset.tab === "estilistas") loadEstilistas();
    });
  });
}

let initialized = false;
function initApp() {
  if (initialized) return;
  initialized = true;
  setupTabs();
  setupModals();
  const today = new Date().toISOString().slice(0, 10);
  document.getElementById("citas-fecha").value = today;
  loadDashboard();
}

// ---------- Selección de fila (patrón seleccionar-y-actuar) ----------
// Cada tabla con este patrón guarda el id seleccionado y habilita/deshabilita
// sus botones de Editar/Eliminar según haya o no una fila marcada.
const selection = { clienta: null, servicio: null, estilista: null };

function renderSelectableRows(tbodySelector, items, rowHtmlFn, entity) {
  document.querySelector(tbodySelector).innerHTML = items
    .map((item) => {
      const selected = selection[entity] === item.id ? " row-selected" : "";
      return `<tr data-selectable data-id="${item.id}" class="${selected}" onclick="selectRow('${entity}', ${item.id})">${rowHtmlFn(item)}</tr>`;
    })
    .join("");
  updateToolbarState(entity);
}

function selectRow(entity, id) {
  selection[entity] = selection[entity] === id ? null : id; // clic de nuevo deselecciona
  document.querySelectorAll(`#${entityTableId(entity)} tbody tr`).forEach((tr) => {
    tr.classList.toggle("row-selected", Number(tr.dataset.id) === selection[entity]);
  });
  updateToolbarState(entity);
}

function entityTableId(entity) {
  return { clienta: "clientas-table", servicio: "servicios-table", estilista: "estilistas-table" }[entity];
}

function updateToolbarState(entity) {
  const hasSelection = selection[entity] != null;
  document.getElementById(`${entity}-editar-btn`).disabled = !hasSelection;
  document.getElementById(`${entity}-eliminar-btn`).disabled = !hasSelection;
}

const money = (n) => `RD$ ${Number(n || 0).toLocaleString("es-DO")}`;

// ---------- Dashboard ----------
async function loadDashboard() {
  const d = await api("/api/dashboard");
  const cards = [
    { label: "Citas de hoy", value: d.citasHoy },
    { label: "Ingresos de hoy", value: money(d.ingresosHoy) },
    { label: "Citas pendientes", value: d.citasPendientes },
    { label: "Clientas registradas", value: d.totalClientas },
    { label: "Servicio más pedido", value: d.servicioTop },
    { label: "Depósitos no reembolsables (cancelaciones)", value: money(d.depositosRetenidos) },
  ];
  document.getElementById("dashboard-cards").innerHTML = cards
    .map((c) => `<div class="card"><div class="value">${c.value}</div><div class="label">${c.label}</div></div>`)
    .join("");
}

const historialExpandido = new Set();

async function loadHistorial() {
  const desde = document.getElementById("historial-desde").value;
  const hasta = document.getElementById("historial-hasta").value;
  const params = new URLSearchParams();
  if (desde) params.set("desde", desde);
  if (hasta) params.set("hasta", hasta);
  const qs = params.toString() ? `?${params.toString()}` : "";
  const dias = await api(`/api/dashboard/historial${qs}`);

  if (dias.length === 0) {
    document.querySelector("#historial-table tbody").innerHTML = `
      <tr class="empty-row"><td colspan="5">No hay citas registradas.</td></tr>`;
    document.querySelector("#historial-table tfoot").innerHTML = "";
    return;
  }

  document.querySelector("#historial-table tbody").innerHTML = dias
    .map((d) => {
      const expandido = historialExpandido.has(d.fecha);
      return `
    <tr class="historial-row" onclick="toggleHistorialDia('${d.fecha}')">
      <td class="expand-icon">${expandido ? "▾" : "▸"}</td>
      <td>${d.fecha}</td>
      <td>${d.citas}</td>
      <td>${money(d.ingresos)}</td>
      <td>${money(d.depositosRetenidos)}</td>
    </tr>
    <tr class="historial-detail-row ${expandido ? "" : "hidden"}" id="historial-detail-${d.fecha}">
      <td colspan="5"><div class="historial-detail-content">Cargando...</div></td>
    </tr>`;
    })
    .join("");

  const totalCitas = dias.reduce((sum, d) => sum + d.citas, 0);
  const totalVendido = dias.reduce((sum, d) => sum + d.ingresos, 0);
  const totalDepositos = dias.reduce((sum, d) => sum + d.depositosRetenidos, 0);
  document.querySelector("#historial-table tfoot").innerHTML = `
    <tr class="historial-total-row">
      <td></td>
      <td>Total del período</td>
      <td>${totalCitas}</td>
      <td>${money(totalVendido)}</td>
      <td>${money(totalDepositos)}</td>
    </tr>`;

  // Carga el detalle de los días que ya estaban expandidos (por ejemplo, tras recargar el filtro)
  for (const fecha of historialExpandido) {
    if (dias.some((d) => d.fecha === fecha)) await cargarDetalleDia(fecha);
  }
}

async function toggleHistorialDia(fecha) {
  const fila = document.getElementById(`historial-detail-${fecha}`);
  const icono = fila.previousElementSibling.querySelector(".expand-icon");
  if (historialExpandido.has(fecha)) {
    historialExpandido.delete(fecha);
    fila.classList.add("hidden");
    icono.textContent = "▸";
  } else {
    historialExpandido.add(fecha);
    fila.classList.remove("hidden");
    icono.textContent = "▾";
    await cargarDetalleDia(fecha);
  }
}

async function cargarDetalleDia(fecha) {
  const citas = await api(`/api/citas?fecha=${fecha}`);
  const contenedor = document.querySelector(`#historial-detail-${fecha} .historial-detail-content`);
  if (!contenedor) return;
  if (citas.length === 0) {
    contenedor.innerHTML = `<p class="hint-inline">Sin citas ese día.</p>`;
    return;
  }
  contenedor.innerHTML = `
    <table class="historial-detail-table">
      <thead><tr><th>Hora</th><th>Clienta</th><th>Servicio</th><th>Estilista</th><th>Precio</th><th>Estado</th></tr></thead>
      <tbody>
        ${citas
          .map(
            (c) => `
          <tr>
            <td>${c.hora_inicio} - ${c.hora_fin}</td>
            <td>${c.clienta_name}</td>
            <td>${c.servicio_nombre}</td>
            <td>${c.estilista_name}</td>
            <td>${money(c.precio_final)}</td>
            <td><span class="badge ${c.estado}">${c.estado}</span></td>
          </tr>`
          )
          .join("")}
      </tbody>
    </table>`;
}

document.getElementById("historial-desde").addEventListener("change", loadHistorial);
document.getElementById("historial-hasta").addEventListener("change", loadHistorial);
document.getElementById("historial-limpiar-btn").addEventListener("click", () => {
  document.getElementById("historial-desde").value = "";
  document.getElementById("historial-hasta").value = "";
  loadHistorial();
});

// ---------- Citas ----------
async function loadCitas() {
  const fecha = document.getElementById("citas-fecha").value;
  const citas = await api(`/api/citas${fecha ? `?fecha=${fecha}` : ""}`);
  const isAdmin = currentUser && currentUser.role === "admin";

  if (citas.length === 0) {
    document.querySelector("#citas-table tbody").innerHTML = `
      <tr class="empty-row">
        <td colspan="8">No hay citas registradas este día.</td>
      </tr>`;
    return;
  }

  document.querySelector("#citas-table tbody").innerHTML = citas
    .map(
      (c) => `
    <tr>
      <td>${c.hora_inicio} - ${c.hora_fin}</td>
      <td>${c.clienta_name}</td>
      <td>${c.servicio_nombre}</td>
      <td>${c.estilista_name}</td>
      <td>${money(c.precio_final)}</td>
      <td>${money(c.deposito_monto)} <span class="hint-inline">(no reembolsable)</span></td>
      <td><span class="badge ${c.estado}">${c.estado}</span></td>
      <td>
        ${c.estado === "agendada"
          ? `<button class="action-btn" onclick="completarCita(${c.id})">Completar</button>${isAdmin ? `<button class="action-btn danger" onclick="cancelarCita(${c.id})">Cancelar</button>` : ""}`
          : "-"}
      </td>
    </tr>`
    )
    .join("");
}
document.getElementById("citas-fecha").addEventListener("change", loadCitas);

async function completarCita(id) {
  await api(`/api/citas/${id}/completar`, { method: "POST" });
  loadCitas();
  loadDashboard();
}
async function cancelarCita(id) {
  if (!confirm("¿Cancelar esta cita?")) return;
  try {
    await api(`/api/citas/${id}/cancelar`, { method: "POST" });
    loadCitas();
    loadDashboard();
  } catch (err) {
    alert(err.message);
  }
}

document.getElementById("new-cita-btn").addEventListener("click", async () => {
  const [clientas, estilistas, servicios] = await Promise.all([
    api("/api/clientas"),
    api("/api/estilistas"),
    api("/api/servicios"),
  ]);
  const clientaOptions = clientas.map((c) => `<option value="${c.id}">${c.name}</option>`).join("");
  const estilistaOptions = estilistas.map((e) => `<option value="${e.id}">${e.name} — ${e.especialidad}</option>`).join("");
  const servicioOptions = servicios
    .map((s) => `<option value="${s.id}">${s.nombre} (${s.duracion_min} min — ${money(s.precio)})</option>`)
    .join("");
  const fecha = document.getElementById("citas-fecha").value || new Date().toISOString().slice(0, 10);

  openModal("Agendar Cita", `
    <label>Clienta</label><select id="f-clienta">${clientaOptions}</select>
    <label>Servicio</label><select id="f-servicio">${servicioOptions}</select>
    <label>Estilista</label><select id="f-estilista">${estilistaOptions}</select>
    <label>Fecha</label><input id="f-fecha" type="date" value="${fecha}" />
    <label>Hora de inicio</label><input id="f-hora" type="time" value="09:00" />
    <label>Depósito para agendar (RD$, no reembolsable)</label>
    <input id="f-deposito" type="number" min="0" value="1000" />
  `, async () => {
    await api("/api/citas", {
      method: "POST",
      body: JSON.stringify({
        clienta_id: parseInt(document.getElementById("f-clienta").value, 10),
        estilista_id: parseInt(document.getElementById("f-estilista").value, 10),
        servicio_id: parseInt(document.getElementById("f-servicio").value, 10),
        fecha: document.getElementById("f-fecha").value,
        hora_inicio: document.getElementById("f-hora").value,
        deposito_monto: parseFloat(document.getElementById("f-deposito").value),
      }),
    });
    loadCitas();
    loadDashboard();
  });
});

// ---------- Clientas ----------
async function loadClientas(query = "") {
  const clientas = await api(`/api/clientas${query ? `?q=${encodeURIComponent(query)}` : ""}`);
  renderSelectableRows(
    "#clientas-table tbody",
    clientas,
    (c) => `<td>${c.name}</td><td>${c.phone}</td><td>${c.email || "-"}</td><td>${c.notas || "-"}</td>`,
    "clienta"
  );
}
document.getElementById("clienta-search").addEventListener("input", (e) => loadClientas(e.target.value));

async function editClienta(id) {
  const clientas = await api("/api/clientas");
  const c = clientas.find((x) => x.id === id);
  openModal("Editar Clienta", `
    <label>Nombre</label><input id="f-name" value="${c.name}" />
    <label>Teléfono</label><input id="f-phone" value="${c.phone}" />
    <label>Correo (opcional)</label><input id="f-email" type="email" value="${c.email || ""}" />
    <label>Notas (alergias, preferencias...)</label><input id="f-notas" value="${c.notas || ""}" />
  `, async () => {
    await api(`/api/clientas/${id}`, {
      method: "PUT",
      body: JSON.stringify({
        name: document.getElementById("f-name").value,
        phone: document.getElementById("f-phone").value,
        email: document.getElementById("f-email").value,
        notas: document.getElementById("f-notas").value,
      }),
    });
    loadClientas();
  });
}

async function deleteClienta(id) {
  if (!confirm("¿Eliminar esta clienta?")) return;
  try {
    await api(`/api/clientas/${id}`, { method: "DELETE" });
    selection.clienta = null;
    loadClientas();
    loadDashboard();
  } catch (err) {
    if (err.status === 409 && err.data && err.data.requiereConfirmacion) {
      // Solo llega aquí si el usuario es admin: el backend permite forzar el borrado
      // cancelando las citas pendientes (el depósito no se devuelve).
      const confirmar = confirm(
        `${err.data.mensaje}\n\n¿Confirmas que quieres continuar de todas formas?`
      );
      if (confirmar) {
        try {
          await api(`/api/clientas/${id}?force=true`, { method: "DELETE" });
          selection.clienta = null;
          loadClientas();
          loadDashboard();
          loadCitas();
        } catch (err2) {
          alert(err2.message);
        }
      }
    } else {
      alert(err.message);
    }
  }
}

document.getElementById("clienta-agregar-btn").addEventListener("click", () => {
  openModal("Nueva Clienta", `
    <label>Nombre</label><input id="f-name" />
    <label>Teléfono</label><input id="f-phone" />
    <label>Correo (opcional)</label><input id="f-email" type="email" />
    <label>Notas (alergias, preferencias...)</label><input id="f-notas" />
  `, async () => {
    await api("/api/clientas", {
      method: "POST",
      body: JSON.stringify({
        name: document.getElementById("f-name").value,
        phone: document.getElementById("f-phone").value,
        email: document.getElementById("f-email").value,
        notas: document.getElementById("f-notas").value,
      }),
    });
    loadClientas();
    loadDashboard();
  });
});
document.getElementById("clienta-editar-btn").addEventListener("click", () => {
  if (selection.clienta != null) editClienta(selection.clienta);
});
document.getElementById("clienta-eliminar-btn").addEventListener("click", () => {
  if (selection.clienta != null) deleteClienta(selection.clienta);
});

// ---------- Servicios ----------
async function loadServicios() {
  const servicios = await api("/api/servicios");
  renderSelectableRows(
    "#servicios-table tbody",
    servicios,
    (s) => `<td>${s.nombre}</td><td>${s.categoria}</td><td>${s.duracion_min} min</td><td>${money(s.precio)}</td>`,
    "servicio"
  );
}

async function editServicio(id) {
  const servicios = await api("/api/servicios");
  const s = servicios.find((x) => x.id === id);
  openModal("Editar Servicio", `
    <label>Nombre</label><input id="f-nombre" value="${s.nombre}" />
    <label>Categoría</label><input id="f-categoria" value="${s.categoria}" />
    <label>Duración (minutos)</label><input id="f-duracion" type="number" min="5" value="${s.duracion_min}" />
    <label>Precio (RD$)</label><input id="f-precio" type="number" min="0" value="${s.precio}" />
  `, async () => {
    await api(`/api/servicios/${id}`, {
      method: "PUT",
      body: JSON.stringify({
        nombre: document.getElementById("f-nombre").value,
        categoria: document.getElementById("f-categoria").value,
        duracion_min: parseInt(document.getElementById("f-duracion").value, 10),
        precio: parseFloat(document.getElementById("f-precio").value),
      }),
    });
    loadServicios();
  });
}

async function deleteServicio(id) {
  if (!confirm("¿Eliminar este servicio?")) return;
  await api(`/api/servicios/${id}`, { method: "DELETE" });
  selection.servicio = null;
  loadServicios();
}

document.getElementById("servicio-agregar-btn").addEventListener("click", () => {
  openModal("Nuevo Servicio", `
    <label>Nombre</label><input id="f-nombre" />
    <label>Categoría</label><input id="f-categoria" placeholder="Cabello, Uñas, Color..." />
    <label>Duración (minutos)</label><input id="f-duracion" type="number" min="5" value="30" />
    <label>Precio (RD$)</label><input id="f-precio" type="number" min="0" value="500" />
  `, async () => {
    await api("/api/servicios", {
      method: "POST",
      body: JSON.stringify({
        nombre: document.getElementById("f-nombre").value,
        categoria: document.getElementById("f-categoria").value,
        duracion_min: parseInt(document.getElementById("f-duracion").value, 10),
        precio: parseFloat(document.getElementById("f-precio").value),
      }),
    });
    loadServicios();
  });
});
document.getElementById("servicio-editar-btn").addEventListener("click", () => {
  if (selection.servicio != null) editServicio(selection.servicio);
});
document.getElementById("servicio-eliminar-btn").addEventListener("click", () => {
  if (selection.servicio != null) deleteServicio(selection.servicio);
});

// ---------- Estilistas ----------
async function loadEstilistas() {
  const estilistas = await api("/api/estilistas");
  renderSelectableRows(
    "#estilistas-table tbody",
    estilistas,
    (e) => `<td>${e.name}</td><td>${e.especialidad}</td>`,
    "estilista"
  );
}

async function editEstilista(id) {
  const estilistas = await api("/api/estilistas");
  const e = estilistas.find((x) => x.id === id);
  openModal("Editar Estilista", `
    <label>Nombre</label><input id="f-name" value="${e.name}" />
    <label>Especialidad</label><input id="f-especialidad" value="${e.especialidad}" />
  `, async () => {
    await api(`/api/estilistas/${id}`, {
      method: "PUT",
      body: JSON.stringify({
        name: document.getElementById("f-name").value,
        especialidad: document.getElementById("f-especialidad").value,
      }),
    });
    loadEstilistas();
  });
}

async function deleteEstilista(id) {
  if (!confirm("¿Eliminar esta estilista?")) return;
  try {
    await api(`/api/estilistas/${id}`, { method: "DELETE" });
    selection.estilista = null;
    loadEstilistas();
  } catch (err) {
    if (err.status === 409 && err.data && err.data.requiereConfirmacion) {
      const confirmar = confirm(
        `${err.data.mensaje}\n\n¿Confirmas que quieres continuar de todas formas?`
      );
      if (confirmar) {
        try {
          await api(`/api/estilistas/${id}?force=true`, { method: "DELETE" });
          selection.estilista = null;
          loadEstilistas();
          loadCitas();
          loadDashboard();
        } catch (err2) {
          alert(err2.message);
        }
      }
    } else {
      alert(err.message);
    }
  }
}

document.getElementById("estilista-agregar-btn").addEventListener("click", () => {
  openModal("Nueva Estilista", `
    <label>Nombre</label><input id="f-name" />
    <label>Especialidad</label><input id="f-especialidad" placeholder="Color, cortes, uñas..." />
  `, async () => {
    await api("/api/estilistas", {
      method: "POST",
      body: JSON.stringify({
        name: document.getElementById("f-name").value,
        especialidad: document.getElementById("f-especialidad").value,
      }),
    });
    loadEstilistas();
  });
});
document.getElementById("estilista-editar-btn").addEventListener("click", () => {
  if (selection.estilista != null) editEstilista(selection.estilista);
});
document.getElementById("estilista-eliminar-btn").addEventListener("click", () => {
  if (selection.estilista != null) deleteEstilista(selection.estilista);
});

// ---------- Modal helper ----------
function setupModals() {
  document.getElementById("modal-close").addEventListener("click", closeModal);
  document.getElementById("modal-overlay").addEventListener("click", (e) => {
    if (e.target.id === "modal-overlay") closeModal();
  });
}

function openModal(title, bodyHtml, onSave) {
  document.getElementById("modal-title").textContent = title;
  document.getElementById("modal-body").innerHTML =
    bodyHtml + `<div class="modal-actions">
      <button class="secondary-btn" id="modal-cancel">Cancelar</button>
      <button class="primary-btn" id="modal-save">Guardar</button>
    </div>`;
  document.getElementById("modal-overlay").classList.remove("hidden");
  document.getElementById("modal-cancel").addEventListener("click", closeModal);
  document.getElementById("modal-save").addEventListener("click", async () => {
    try {
      await onSave();
      closeModal();
    } catch (err) {
      alert(err.message);
    }
  });
}

function closeModal() {
  document.getElementById("modal-overlay").classList.add("hidden");
}