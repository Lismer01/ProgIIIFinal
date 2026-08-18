const express = require("express");
const cookieParser = require("cookie-parser");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const path = require("path");
const db = require("./db");

const app = express();
const PORT = process.env.PORT || 3001;
const JWT_SECRET = process.env.JWT_SECRET || "salon-vive-secret-key-cambiar-en-produccion";

app.use(express.json());
app.use(cookieParser());
app.use(express.static(path.join(__dirname, "public")));

function requireAuth(req, res, next) {
  const token = req.cookies.token;
  if (!token) return res.status(401).json({ error: "No autenticado" });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch (e) {
    return res.status(401).json({ error: "Sesión inválida o expirada" });
  }
}

// ---------- Auth ----------
app.post("/api/login", (req, res) => {
  const { email, password } = req.body;
  const user = db.prepare("SELECT * FROM users WHERE email = ?").get(email);
  if (!user || !bcrypt.compareSync(password, user.password)) {
    return res.status(401).json({ error: "Credenciales inválidas" });
  }
  const token = jwt.sign({ id: user.id, name: user.name, role: user.role }, JWT_SECRET, { expiresIn: "8h" });
  res.cookie("token", token, { httpOnly: true, maxAge: 8 * 60 * 60 * 1000 });
  res.json({ id: user.id, name: user.name, role: user.role });
});

app.post("/api/logout", (req, res) => {
  res.clearCookie("token");
  res.json({ ok: true });
});

app.get("/api/me", requireAuth, (req, res) => res.json(req.user));

// ---------- Clientas ----------
app.get("/api/clientas", requireAuth, (req, res) => {
  const q = req.query.q;
  const clientas = q
    ? db
        .prepare("SELECT * FROM clientas WHERE activo=1 AND (name LIKE ? OR phone LIKE ?) ORDER BY name")
        .all(`%${q}%`, `%${q}%`)
    : db.prepare("SELECT * FROM clientas WHERE activo=1 ORDER BY name").all();
  res.json(clientas);
});

app.post("/api/clientas", requireAuth, (req, res) => {
  const { name, phone, email, notas } = req.body;
  if (!name || !phone) return res.status(400).json({ error: "Nombre y teléfono son obligatorios" });
  const info = db
    .prepare("INSERT INTO clientas (name, phone, email, notas) VALUES (?, ?, ?, ?)")
    .run(name, phone, email || null, notas || "");
  res.status(201).json({ id: info.lastInsertRowid });
});

app.put("/api/clientas/:id", requireAuth, (req, res) => {
  const { name, phone, email, notas } = req.body;
  db.prepare("UPDATE clientas SET name=?, phone=?, email=?, notas=? WHERE id=?")
    .run(name, phone, email || null, notas || "", req.params.id);
  res.json({ ok: true });
});

app.delete("/api/clientas/:id", requireAuth, (req, res) => {
  const pendientes = db
    .prepare("SELECT * FROM citas WHERE clienta_id=? AND estado='agendada'")
    .all(req.params.id);

  if (pendientes.length > 0) {
    const isAdmin = req.user.role === "admin";
    const force = req.query.force === "true";

    if (!isAdmin) {
      return res.status(400).json({
        error: "No se puede eliminar: la clienta tiene citas agendadas",
      });
    }

    const depositoTotal = pendientes.reduce((sum, c) => sum + (c.deposito_monto || 0), 0);

    if (!force) {
      // El admin puede forzar el borrado, pero primero se le informa qué se pierde,
      // para que la confirmación sea explícita y no un borrado accidental.
      return res.status(409).json({
        requiereConfirmacion: true,
        citasPendientes: pendientes.length,
        depositoTotal,
        mensaje: `Esta clienta tiene ${pendientes.length} cita(s) agendada(s) con un total de RD$ ${depositoTotal} en depósitos no reembolsables. Si continúas, esas citas se cancelarán (el depósito no se devuelve) y la clienta se eliminará.`,
      });
    }

    // Confirmado por un admin: cancela las citas pendientes (el depósito queda
    // retenido, no se revierte) antes de dar de baja a la clienta.
    db.prepare("UPDATE citas SET estado='cancelada' WHERE clienta_id=? AND estado='agendada'").run(
      req.params.id
    );
  }

  // Baja lógica, no borrado físico: las citas pasadas (completadas o canceladas)
  // siguen apuntando a esta clienta por llave foránea, así que no se puede eliminar
  // la fila sin romper ese historial. "Eliminar" desde la UI en realidad la desactiva.
  db.prepare("UPDATE clientas SET activo = 0 WHERE id=?").run(req.params.id);
  res.json({ ok: true });
});

// ---------- Estilistas ----------
app.get("/api/estilistas", requireAuth, (req, res) => {
  res.json(db.prepare("SELECT * FROM estilistas WHERE activo = 1 ORDER BY name").all());
});

app.post("/api/estilistas", requireAuth, (req, res) => {
  const { name, especialidad } = req.body;
  if (!name || !especialidad) return res.status(400).json({ error: "Nombre y especialidad son obligatorios" });
  const info = db.prepare("INSERT INTO estilistas (name, especialidad) VALUES (?, ?)").run(name, especialidad);
  res.status(201).json({ id: info.lastInsertRowid });
});

app.put("/api/estilistas/:id", requireAuth, (req, res) => {
  const { name, especialidad } = req.body;
  if (!name || !especialidad) return res.status(400).json({ error: "Nombre y especialidad son obligatorios" });
  db.prepare("UPDATE estilistas SET name=?, especialidad=? WHERE id=?").run(name, especialidad, req.params.id);
  res.json({ ok: true });
});


app.delete("/api/estilistas/:id", requireAuth, (req, res) => {
  const pendientes = db
    .prepare("SELECT * FROM citas WHERE estilista_id=? AND estado='agendada'")
    .all(req.params.id);

  if (pendientes.length > 0) {
    const isAdmin = req.user.role === "admin";
    const force = req.query.force === "true";

    if (!isAdmin) {
      return res.status(400).json({
        error: "No se puede eliminar: la estilista tiene citas agendadas",
      });
    }

    const depositoTotal = pendientes.reduce((sum, c) => sum + (c.deposito_monto || 0), 0);

    if (!force) {
      return res.status(409).json({
        requiereConfirmacion: true,
        citasPendientes: pendientes.length,
        depositoTotal,
        mensaje: `Esta estilista tiene ${pendientes.length} cita(s) agendada(s) con un total de RD$ ${depositoTotal} en depósitos no reembolsables. Si continúas, esas citas se cancelarán (el depósito no se devuelve) y la estilista se desactivará.`,
      });
    }

    db.prepare("UPDATE citas SET estado='cancelada' WHERE estilista_id=? AND estado='agendada'").run(
      req.params.id
    );
  }

  // Baja lógica: se desactiva en vez de borrar, para no perder el historial de citas pasadas.
  db.prepare("UPDATE estilistas SET activo = 0 WHERE id=?").run(req.params.id);
  res.json({ ok: true });
});

// ---------- Servicios ----------
app.get("/api/servicios", requireAuth, (req, res) => {
  res.json(db.prepare("SELECT * FROM servicios ORDER BY categoria, nombre").all());
});

app.post("/api/servicios", requireAuth, (req, res) => {
  const { nombre, duracion_min, precio, categoria } = req.body;
  if (!nombre || !duracion_min || !precio || !categoria) {
    return res.status(400).json({ error: "Todos los campos son obligatorios" });
  }
  const info = db
    .prepare("INSERT INTO servicios (nombre, duracion_min, precio, categoria) VALUES (?, ?, ?, ?)")
    .run(nombre, duracion_min, precio, categoria);
  res.status(201).json({ id: info.lastInsertRowid });
});

app.put("/api/servicios/:id", requireAuth, (req, res) => {
  const { nombre, duracion_min, precio, categoria } = req.body;
  if (!nombre || !duracion_min || !precio || !categoria) {
    return res.status(400).json({ error: "Todos los campos son obligatorios" });
  }
  db.prepare("UPDATE servicios SET nombre=?, duracion_min=?, precio=?, categoria=? WHERE id=?")
    .run(nombre, duracion_min, precio, categoria, req.params.id);
  res.json({ ok: true });
});

app.delete("/api/servicios/:id", requireAuth, (req, res) => {
  db.prepare("DELETE FROM servicios WHERE id=?").run(req.params.id);
  res.json({ ok: true });
});

// ---------- Citas ----------
function addMinutes(hhmm, minutes) {
  const [h, m] = hhmm.split(":").map(Number);
  const total = h * 60 + m + minutes;
  const nh = Math.floor(total / 60) % 24;
  const nm = total % 60;
  return `${String(nh).padStart(2, "0")}:${String(nm).padStart(2, "0")}`;
}

function overlaps(startA, endA, startB, endB) {
  return startA < endB && startB < endA;
}

app.get("/api/citas", requireAuth, (req, res) => {
  const { fecha } = req.query;
  let sql = `SELECT citas.*, clientas.name AS clienta_name, clientas.phone AS clienta_phone,
                    estilistas.name AS estilista_name, servicios.nombre AS servicio_nombre
             FROM citas
             JOIN clientas ON citas.clienta_id = clientas.id
             JOIN estilistas ON citas.estilista_id = estilistas.id
             JOIN servicios ON citas.servicio_id = servicios.id`;
  const params = [];
  if (fecha) {
    sql += " WHERE citas.fecha = ?";
    params.push(fecha);
  }
  sql += " ORDER BY citas.fecha, citas.hora_inicio";
  res.json(db.prepare(sql).all(...params));
});

app.post("/api/citas", requireAuth, (req, res) => {
  const { clienta_id, estilista_id, servicio_id, fecha, hora_inicio, deposito_monto } = req.body;
  if (!clienta_id || !estilista_id || !servicio_id || !fecha || !hora_inicio) {
    return res.status(400).json({ error: "Todos los campos son obligatorios" });
  }
  const servicio = db.prepare("SELECT * FROM servicios WHERE id=?").get(servicio_id);
  if (!servicio) return res.status(404).json({ error: "Servicio no encontrado" });

  const hora_fin = addMinutes(hora_inicio, servicio.duracion_min);

  // Regla de negocio: la agenda de un mismo estilista no puede solaparse
  const citasDelDia = db
    .prepare("SELECT * FROM citas WHERE estilista_id=? AND fecha=? AND estado != 'cancelada'")
    .all(estilista_id, fecha);
  const conflicto = citasDelDia.find((c) => overlaps(hora_inicio, hora_fin, c.hora_inicio, c.hora_fin));
  if (conflicto) {
    return res.status(409).json({
      error: `La estilista ya tiene una cita de ${conflicto.hora_inicio} a ${conflicto.hora_fin} ese día`,
    });
  }

  // Depósito para agendar: no reembolsable si la clienta cancela (deposito_reembolsable
  // queda en 0 siempre; cancelar una cita nunca revierte este monto).
  const depositoFinal = deposito_monto != null && deposito_monto !== "" ? Number(deposito_monto) : 1000;

  const info = db
    .prepare(
      `INSERT INTO citas (clienta_id, estilista_id, servicio_id, fecha, hora_inicio, hora_fin, estado, precio_final, deposito_monto)
       VALUES (?, ?, ?, ?, ?, ?, 'agendada', ?, ?)`
    )
    .run(clienta_id, estilista_id, servicio_id, fecha, hora_inicio, hora_fin, servicio.precio, depositoFinal);
  res.status(201).json({ id: info.lastInsertRowid, hora_fin });
});

app.post("/api/citas/:id/completar", requireAuth, (req, res) => {
  const cita = db.prepare("SELECT * FROM citas WHERE id=?").get(req.params.id);
  if (!cita) return res.status(404).json({ error: "Cita no encontrada" });
  if (cita.estado !== "agendada") {
    return res.status(400).json({
      error: `Solo una cita en estado "agendada" puede marcarse como completada (esta está "${cita.estado}").`,
    });
  }
  db.prepare("UPDATE citas SET estado='completada' WHERE id=?").run(req.params.id);
  res.json({ ok: true });
});

app.post("/api/citas/:id/cancelar", requireAuth, (req, res) => {
  if (req.user.role !== "admin") {
    return res.status(403).json({ error: "Solo una administradora puede cancelar una cita." });
  }
  const cita = db.prepare("SELECT * FROM citas WHERE id=?").get(req.params.id);
  if (!cita) return res.status(404).json({ error: "Cita no encontrada" });
  db.prepare("UPDATE citas SET estado='cancelada' WHERE id=?").run(req.params.id);
  res.json({ ok: true });
});

// ---------- Dashboard ----------
app.get("/api/dashboard", requireAuth, (req, res) => {
  const today = new Date().toISOString().slice(0, 10);
  const citasHoy = db.prepare("SELECT COUNT(*) AS c FROM citas WHERE fecha=? AND estado!='cancelada'").get(today).c;
  const ingresosHoy =
    db.prepare("SELECT SUM(precio_final) AS s FROM citas WHERE fecha=? AND estado='completada'").get(today).s || 0;
  const totalClientas = db.prepare("SELECT COUNT(*) AS c FROM clientas WHERE activo=1").get().c;
  const citasPendientes = db.prepare("SELECT COUNT(*) AS c FROM citas WHERE estado='agendada'").get().c;
  const depositosRetenidos =
    db.prepare("SELECT SUM(deposito_monto) AS s FROM citas WHERE estado='cancelada'").get().s || 0;
  const servicioTop = db
    .prepare(
      `SELECT servicios.nombre AS nombre, COUNT(*) AS total
       FROM citas JOIN servicios ON citas.servicio_id = servicios.id
       WHERE citas.estado != 'cancelada'
       GROUP BY servicios.id ORDER BY total DESC LIMIT 1`
    )
    .get();
  res.json({
    citasHoy,
    ingresosHoy,
    totalClientas,
    citasPendientes,
    depositosRetenidos,
    servicioTop: servicioTop ? servicioTop.nombre : "-",
  });
});

// Resumen agrupado por día (para ver el historial, no solo el día de hoy)
app.get("/api/dashboard/historial", requireAuth, (req, res) => {
  const { desde, hasta } = req.query;
  let sql = `SELECT
       fecha,
       SUM(CASE WHEN estado != 'cancelada' THEN 1 ELSE 0 END) AS citas,
       SUM(CASE WHEN estado = 'completada' THEN precio_final ELSE 0 END) AS ingresos,
       SUM(CASE WHEN estado = 'cancelada' THEN deposito_monto ELSE 0 END) AS depositosRetenidos
     FROM citas`;
  const params = [];
  const condiciones = [];
  if (desde) {
    condiciones.push("fecha >= ?");
    params.push(desde);
  }
  if (hasta) {
    condiciones.push("fecha <= ?");
    params.push(hasta);
  }
  if (condiciones.length) sql += " WHERE " + condiciones.join(" AND ");
  sql += " GROUP BY fecha ORDER BY fecha DESC";

  const filas = db.prepare(sql).all(...params);
  res.json(filas);
});

app.listen(PORT, () => {
  console.log(`Fancis Salón corriendo en http://localhost:${PORT}`);
});