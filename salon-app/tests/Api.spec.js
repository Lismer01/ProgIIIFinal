const { test, expect } = require("@playwright/test");

// Credenciales semilla del sistema (ver db.js)
const ADMIN = { email: "admin@fsalon.com", password: "salon356" };
const RECEPCION = { email: "recepcion@fsalon.com", password: "salon123" };

async function login(request, creds) {
  const res = await request.post("/api/login", { data: creds });
  expect(res.ok()).toBeTruthy();
  return res;
}

test.describe("HU-10 — Autenticación", () => {
  test("login con credenciales correctas de admin funciona", async ({ request }) => {
    const res = await login(request, ADMIN);
    const body = await res.json();
    expect(body.role).toBe("admin");
  });

  test("login con credenciales correctas de recepción funciona", async ({ request }) => {
    const res = await login(request, RECEPCION);
    const body = await res.json();
    expect(body.role).toBe("recepcion");
  });

  test("login con contraseña incorrecta se rechaza", async ({ request }) => {
    const res = await request.post("/api/login", {
      data: { email: ADMIN.email, password: "clave-incorrecta" },
    });
    expect(res.status()).toBe(401);
  });
});

test.describe("HU-01 y HU-02 — Agendar citas y choques de horario", () => {
  test("agendar una cita calcula la hora de fin según la duración del servicio", async ({ request }) => {
    await login(request, ADMIN);
    const res = await request.post("/api/citas", {
      data: { clienta_id: 1, estilista_id: 1, servicio_id: 1, fecha: "2026-09-01", hora_inicio: "09:00" },
    });
    expect(res.status()).toBe(201);
    const body = await res.json();
    expect(body.hora_fin).toBe("09:30"); // servicio 1 = Corte de cabello, 30 min
  });

  test("no permite agendar una cita que se solapa con otra de la misma estilista", async ({ request }) => {
    await login(request, ADMIN);
    // Estilista 1 ya tiene una cita 09:00-09:30 (creada en la prueba anterior)
    const res = await request.post("/api/citas", {
      data: { clienta_id: 2, estilista_id: 1, servicio_id: 1, fecha: "2026-09-01", hora_inicio: "09:15" },
    });
    expect(res.status()).toBe(409);
  });

  test("sí permite agendar justo cuando termina la cita anterior (sin solape)", async ({ request }) => {
    await login(request, ADMIN);
    const res = await request.post("/api/citas", {
      data: { clienta_id: 2, estilista_id: 1, servicio_id: 1, fecha: "2026-09-01", hora_inicio: "09:30" },
    });
    expect(res.status()).toBe(201);
  });
});

test.describe("HU-03 — Depósito no reembolsable", () => {
  test("una cita nueva registra el depósito por defecto (RD$1000)", async ({ request }) => {
    await login(request, ADMIN);
    const res = await request.post("/api/citas", {
      data: { clienta_id: 1, estilista_id: 2, servicio_id: 1, fecha: "2026-09-02", hora_inicio: "10:00" },
    });
    const body = await res.json();
    const citas = await (await request.get("/api/citas?fecha=2026-09-02")).json();
    const creada = citas.find((c) => c.id === body.id);
    expect(creada.deposito_monto).toBe(1000);
  });

  test("cancelar una cita NO revierte el depósito (queda retenido)", async ({ request }) => {
    await login(request, ADMIN);
    const created = await request.post("/api/citas", {
      data: { clienta_id: 1, estilista_id: 3, servicio_id: 1, fecha: "2026-09-03", hora_inicio: "11:00" },
    });
    const { id } = await created.json();
    await request.post(`/api/citas/${id}/cancelar`);
    const citas = await (await request.get("/api/citas?fecha=2026-09-03")).json();
    const cancelada = citas.find((c) => c.id === id);
    expect(cancelada.estado).toBe("cancelada");
    expect(cancelada.deposito_monto).toBe(1000); // no se puso en 0 ni se borró
  });
});

test.describe("HU-05 y control de acceso — Cancelar es exclusivo de admin", () => {
  let citaId;

  test.beforeAll(async ({ request }) => {
    await login(request, ADMIN);
    const res = await request.post("/api/citas", {
      data: { clienta_id: 1, estilista_id: 1, servicio_id: 1, fecha: "2026-09-04", hora_inicio: "09:00" },
    });
    citaId = (await res.json()).id;
  });

  test("recepción NO puede cancelar una cita", async ({ request }) => {
    await login(request, RECEPCION);
    const res = await request.post(`/api/citas/${citaId}/cancelar`);
    expect(res.status()).toBe(403);
  });

  test("admin SÍ puede cancelar una cita", async ({ request }) => {
    await login(request, ADMIN);
    const res = await request.post(`/api/citas/${citaId}/cancelar`);
    expect(res.status()).toBe(200);
  });
});

test.describe("HU-07 — Eliminar con privilegio de administrador", () => {
  let clientaId;

  test.beforeAll(async ({ request }) => {
    await login(request, ADMIN);
    const res = await request.post("/api/clientas", {
      data: { name: "Clienta De Prueba QA", phone: "000-0000" },
    });
    clientaId = (await res.json()).id;
    await request.post("/api/citas", {
      data: { clienta_id: clientaId, estilista_id: 1, servicio_id: 1, fecha: "2026-09-05", hora_inicio: "09:00" },
    });
  });

  test("recepción no puede eliminar una clienta con cita pendiente", async ({ request }) => {
    await login(request, RECEPCION);
    const res = await request.delete(`/api/clientas/${clientaId}`);
    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.requiereConfirmacion).toBeUndefined(); // no se le ofrece la opción de forzar
  });

  test("admin recibe confirmación con el detalle antes de eliminar", async ({ request }) => {
    await login(request, ADMIN);
    const res = await request.delete(`/api/clientas/${clientaId}`);
    expect(res.status()).toBe(409);
    const body = await res.json();
    expect(body.requiereConfirmacion).toBe(true);
    expect(body.citasPendientes).toBe(1);
    expect(body.depositoTotal).toBe(1000);
  });

  test("admin puede forzar la eliminación con ?force=true", async ({ request }) => {
    await login(request, ADMIN);
    const res = await request.delete(`/api/clientas/${clientaId}?force=true`);
    expect(res.status()).toBe(200);

    const clientas = await (await request.get("/api/clientas")).json();
    expect(clientas.find((c) => c.id === clientaId)).toBeUndefined(); // ya no aparece (desactivada)
  });
});

test.describe("HU-04 — Completar cita respeta el estado actual", () => {
  test("no permite completar una cita que ya fue cancelada", async ({ request }) => {
    await login(request, ADMIN);
    const created = await request.post("/api/citas", {
      data: { clienta_id: 1, estilista_id: 1, servicio_id: 1, fecha: "2026-09-06", hora_inicio: "09:00" },
    });
    const { id } = await created.json();
    await request.post(`/api/citas/${id}/cancelar`);

    const res = await request.post(`/api/citas/${id}/completar`);
    expect(res.status()).toBe(400);
  });

  test("no permite completar una cita que ya estaba completada", async ({ request }) => {
    await login(request, ADMIN);
    const created = await request.post("/api/citas", {
      data: { clienta_id: 1, estilista_id: 2, servicio_id: 1, fecha: "2026-09-07", hora_inicio: "09:00" },
    });
    const { id } = await created.json();
    await request.post(`/api/citas/${id}/completar`); // primera vez, válida

    const res = await request.post(`/api/citas/${id}/completar`); // segunda vez, inválida
    expect(res.status()).toBe(400);
  });
});

test.describe("Historial por día", () => {
  test("agrupa correctamente citas completadas y canceladas por fecha", async ({ request }) => {
    await login(request, ADMIN);
    const c1 = await request.post("/api/citas", {
      data: { clienta_id: 1, estilista_id: 1, servicio_id: 1, fecha: "2026-11-01", hora_inicio: "09:00" },
    });
    const { id: id1 } = await c1.json();
    await request.post(`/api/citas/${id1}/completar`);

    const c2 = await request.post("/api/citas", {
      data: { clienta_id: 1, estilista_id: 2, servicio_id: 1, fecha: "2026-11-02", hora_inicio: "09:00" },
    });
    const { id: id2 } = await c2.json();
    await request.post(`/api/citas/${id2}/cancelar`);

    const historial = await (await request.get("/api/dashboard/historial")).json();
    const dia1 = historial.find((d) => d.fecha === "2026-11-01");
    const dia2 = historial.find((d) => d.fecha === "2026-11-02");

    expect(dia1.citas).toBe(1);
    expect(dia1.ingresos).toBe(800); // Corte de cabello
    expect(dia2.citas).toBe(0); // cancelada no cuenta como cita activa
    expect(dia2.depositosRetenidos).toBe(1000);
  });

  test("el filtro de rango desde/hasta excluye días fuera del rango", async ({ request }) => {
    await login(request, ADMIN);
    await request.post("/api/citas", {
      data: { clienta_id: 1, estilista_id: 1, servicio_id: 1, fecha: "2026-11-10", hora_inicio: "09:00" },
    });
    await request.post("/api/citas", {
      data: { clienta_id: 1, estilista_id: 2, servicio_id: 1, fecha: "2026-11-20", hora_inicio: "09:00" },
    });

    const filtrado = await (
      await request.get("/api/dashboard/historial?desde=2026-11-10&hasta=2026-11-10")
    ).json();
    expect(filtrado.some((d) => d.fecha === "2026-11-10")).toBe(true);
    expect(filtrado.some((d) => d.fecha === "2026-11-20")).toBe(false);
  });
});

test.describe("HU-06, HU-08, HU-10 — CRUD básico", () => {
  test("crear, editar y eliminar un servicio", async ({ request }) => {
    await login(request, ADMIN);
    const created = await request.post("/api/servicios", {
      data: { nombre: "Servicio QA", categoria: "Prueba", duracion_min: 15, precio: 300 },
    });
    expect(created.status()).toBe(201);
    const { id } = await created.json();

    const edited = await request.put(`/api/servicios/${id}`, {
      data: { nombre: "Servicio QA Editado", categoria: "Prueba", duracion_min: 20, precio: 350 },
    });
    expect(edited.status()).toBe(200);

    const servicios = await (await request.get("/api/servicios")).json();
    const encontrado = servicios.find((s) => s.id === id);
    expect(encontrado.nombre).toBe("Servicio QA Editado");
    expect(encontrado.precio).toBe(350);

    const deleted = await request.delete(`/api/servicios/${id}`);
    expect(deleted.status()).toBe(200);
  });
});