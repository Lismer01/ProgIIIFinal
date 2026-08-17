const Database = require("better-sqlite3");
const bcrypt = require("bcryptjs");
const path = require("path");

const db = new Database(process.env.DB_PATH || path.join(__dirname, "salon.db"));
db.pragma("journal_mode = WAL");

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'recepcion'
);

CREATE TABLE IF NOT EXISTS clientas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT,
  notas TEXT,
  activo INTEGER NOT NULL DEFAULT 1,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS estilistas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  especialidad TEXT NOT NULL,
  activo INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS servicios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT NOT NULL,
  duracion_min INTEGER NOT NULL,
  precio REAL NOT NULL,
  categoria TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS citas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  clienta_id INTEGER NOT NULL,
  estilista_id INTEGER NOT NULL,
  servicio_id INTEGER NOT NULL,
  fecha TEXT NOT NULL,
  hora_inicio TEXT NOT NULL,
  hora_fin TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'agendada',
  precio_final REAL,
  deposito_monto REAL NOT NULL DEFAULT 1000,
  deposito_reembolsable INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (clienta_id) REFERENCES clientas(id),
  FOREIGN KEY (estilista_id) REFERENCES estilistas(id),
  FOREIGN KEY (servicio_id) REFERENCES servicios(id)
);
`);

// Migración segura para bases de datos creadas antes de que existiera el depósito
// (evita que instalaciones ya en uso pierdan sus datos al actualizar la app).
const citaCols = db.prepare("PRAGMA table_info(citas)").all().map((c) => c.name);
if (!citaCols.includes("deposito_monto")) {
  db.exec("ALTER TABLE citas ADD COLUMN deposito_monto REAL NOT NULL DEFAULT 1000");
}
if (!citaCols.includes("deposito_reembolsable")) {
  db.exec("ALTER TABLE citas ADD COLUMN deposito_reembolsable INTEGER NOT NULL DEFAULT 0");
}
const clientaCols = db.prepare("PRAGMA table_info(clientas)").all().map((c) => c.name);
if (!clientaCols.includes("activo")) {
  db.exec("ALTER TABLE clientas ADD COLUMN activo INTEGER NOT NULL DEFAULT 1");
}

// Cuentas de acceso: se crean nuevas si la base está vacía, o se renombran en su lugar
// (por rol, no por correo) si ya existían con credenciales de una versión anterior —
// así el correo/contraseña se actualiza sin duplicar cuentas ni perder otros datos.
const ADMIN_NAME = "Ana Fernández";
const ADMIN_EMAIL = "admin@fsalon.com";
const ADMIN_PASSWORD = "salon356";
const RECEPCION_NAME = "Marisol Reyes";
const RECEPCION_EMAIL = "recepcion@fsalon.com";
const RECEPCION_PASSWORD = "salon123";

const userCount = db.prepare("SELECT COUNT(*) AS c FROM users").get().c;
if (userCount === 0) {
  db.prepare("INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, ?)")
    .run(ADMIN_NAME, ADMIN_EMAIL, bcrypt.hashSync(ADMIN_PASSWORD, 10), "admin");
  db.prepare("INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, ?)")
    .run(RECEPCION_NAME, RECEPCION_EMAIL, bcrypt.hashSync(RECEPCION_PASSWORD, 10), "recepcion");
} else {
  const adminRow = db.prepare("SELECT * FROM users WHERE role='admin' ORDER BY id LIMIT 1").get();
  if (adminRow) {
    if (adminRow.email !== ADMIN_EMAIL) {
      db.prepare("UPDATE users SET name=?, email=?, password=? WHERE id=?")
        .run(ADMIN_NAME, ADMIN_EMAIL, bcrypt.hashSync(ADMIN_PASSWORD, 10), adminRow.id);
    }
  } else {
    db.prepare("INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, ?)")
      .run(ADMIN_NAME, ADMIN_EMAIL, bcrypt.hashSync(ADMIN_PASSWORD, 10), "admin");
  }

  const recepcionRow = db.prepare("SELECT * FROM users WHERE role='recepcion' ORDER BY id LIMIT 1").get();
  if (recepcionRow) {
    if (recepcionRow.email !== RECEPCION_EMAIL) {
      db.prepare("UPDATE users SET name=?, email=?, password=? WHERE id=?")
        .run(RECEPCION_NAME, RECEPCION_EMAIL, bcrypt.hashSync(RECEPCION_PASSWORD, 10), recepcionRow.id);
    }
  } else {
    db.prepare("INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, ?)")
      .run(RECEPCION_NAME, RECEPCION_EMAIL, bcrypt.hashSync(RECEPCION_PASSWORD, 10), "recepcion");
  }
}

// Corrige el nombre a mostrar si quedó en el genérico "Administradora"/"Recepción" de una
// versión anterior (aunque el correo ya estuviera actualizado), para que no se vea
// duplicado junto a la insignia de rol en la pantalla.
db.prepare("UPDATE users SET name=? WHERE role='admin' AND name=?").run(ADMIN_NAME, "Administradora");
db.prepare("UPDATE users SET name=? WHERE role='recepcion' AND name=?").run(RECEPCION_NAME, "Recepción");

const estCount = db.prepare("SELECT COUNT(*) AS c FROM estilistas").get().c;
if (estCount === 0) {
  const insertEst = db.prepare("INSERT INTO estilistas (name, especialidad) VALUES (?, ?)");
  insertEst.run("Yolanda Ferreira", "Color y balayage");
  insertEst.run("Ruth Almonte", "Cortes y peinados");
  insertEst.run("Carla Núñez", "Manicure y pedicure");
}

const servCount = db.prepare("SELECT COUNT(*) AS c FROM servicios").get().c;
if (servCount === 0) {
  const insertServ = db.prepare(
    "INSERT INTO servicios (nombre, duracion_min, precio, categoria) VALUES (?, ?, ?, ?)"
  );
  const sample = [
    ["Corte de cabello", 30, 800, "Cabello"],
    ["Tinte completo", 120, 3500, "Color"],
    ["Balayage", 180, 5500, "Color"],
    ["Manicure clásica", 40, 600, "Uñas"],
    ["Pedicure spa", 50, 900, "Uñas"],
    ["Peinado para evento", 60, 1800, "Peinado"],
    ["Alisado / keratina", 150, 4500, "Tratamiento"],
  ];
  sample.forEach((s) => insertServ.run(...s));
}

const clientCount = db.prepare("SELECT COUNT(*) AS c FROM clientas").get().c;
if (clientCount === 0) {
  const insertClient = db.prepare("INSERT INTO clientas (name, phone, email, notas) VALUES (?, ?, ?, ?)");
  insertClient.run("Rosa Peña", "829-555-0110", "rosa.pena@correo.com", "Alérgica al amoníaco");
  insertClient.run("Aleida Castillo", "849-555-0122", null, "");
}

module.exports = db;
