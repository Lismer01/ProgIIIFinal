# Fancis Salón  — Sistema de Agenda y Gestión de Salón de Belleza

Sistema modelo para el trabajo final de Agile-Scrum. Gestiona la agenda de citas,
clientas, servicios y estilistas de un salón de belleza, con control de choques de
horario por estilista, depósitos no reembolsables al agendar, y control de acceso
diferenciado entre administradora y recepción.

## Tecnología

- **Backend:** Node.js + Express
- **Base de datos:** SQLite (better-sqlite3)
- **Autenticación:** JWT en cookie httpOnly + contraseñas hasheadas con bcrypt
- **Frontend:** HTML, CSS y JavaScript nativo, consumiendo la API REST

## Cómo ejecutarlo

```bash
npm install
npm start
```

Abre `http://localhost:3001`. Al iniciar por primera vez se crea `salon.db` con datos
semilla, incluyendo dos cuentas de acceso:

| Cuenta | Correo | Contraseña |
| Administradora | `admin@fsalon.com` | `salon356` |
| Recepción | `recepcion@fsalon.com` | `salon123` |

También se crean 3 estilistas, 7-8 servicios y 2 clientas de ejemplo.

> Si ya tenías una versión anterior corriendo (con otras credenciales), no necesitas
> borrar `salon.db`: al arrancar, el sistema detecta y renombra automáticamente las
> cuentas existentes a las credenciales de arriba, sin perder clientas, citas ni
> ningún otro dato que ya hubieras agregado.

## Pantalla de acceso

El login es un solo formulario (correo + contraseña, vacío por defecto — nadie entra
sin escribir sus propias credenciales). Debajo del botón "Entrar" hay un enlace
**"Entrar como administrador"** que solo cambia el subtítulo de la pantalla a modo
de guía visual, y no otorga ningún privilegio por sí mismo. El rol real siempre lo determina el backend según la cuenta con la que se
inicia sesión.

Tras iniciar sesión, un badge junto al nombre indica **"ADMINISTRADORA"** o
**"RECEPCIÓN"** según el rol real de la cuenta.

## Estructura


salon-app/
├── server.js        # API REST - auth, citas, clientas, servicios, estilistas
├── db.js             # Conexión SQLite + esquema + datos semilla + migraciones
├── public/
│   ├── index.html
│   ├── style.css
│   └── app.js
├── render.yaml        # Configuración para desplegar en Render
├── .gitignore
└── README.md


## Roles y permisos

| Acción | Recepción | Administrador |
| Agendar / completar citas 
| CRUD de clientas, servicios, estilistas
| **Cancelar una cita**
| **Eliminar clienta/estilista con citas pendientes**

La UI oculta los botones que un rol no puede usar (por ejemplo, recepción no ve el
botón "Cancelar" en la agenda), pero **la restricción real vive en el backend**: aunque
alguien llame la API directamente sin pasar por la interfaz, el servidor rechaza la
acción igual si el rol no es el correcto.

## Reglas de negocio implementadas

- **Sin choques de horario:** no se puede agendar una cita para una estilista si se
  solapa con otra cita ya agendada ese día (se calcula automáticamente la hora de fin
  según la duración del servicio).
- **Depósito no reembolsable:** cada cita agendada registra un depósito (RD$1,000 por
  defecto, ajustable al agendar). Si la cita se cancela, el depósito **no se revierte**
  y queda contabilizado como retenido.
- **Cancelar una cita es exclusivo de la administradora.** Recepción puede completar
  citas, pero no cancelarlas.
- **Baja lógica, no borrado físico:** eliminar una clienta o estilista en realidad la
  desactiva (deja de aparecer en las listas), para no romper el historial de citas
  pasadas que la referencian.
- **Eliminar con citas pendientes requiere privilegio de administradora:** un usuario
  de recepción recibe un error simple. Un administrador ve una confirmación con el
  número de citas y el monto total de depósitos que se perderían antes de proceder.
- **Ingresos del día** se calculan solo sobre citas marcadas como "completada", no
  sobre las simplemente agendadas.
- Cada cita guarda el precio del servicio al momento de agendarse (`precio_final`), para
  no verse afectada si el precio del servicio cambia después.

## Funcionalidades del primer Release

- Login con dos roles (administradora / recepción), badge de rol visible.
- Dashboard: citas de hoy, ingresos de hoy, citas pendientes, clientas registradas,
  servicio más solicitado, depósitos retenidos por cancelaciones.
- Agenda de citas filtrable por fecha, con estados (agendada / completada / cancelada)
  y depósito por cita.
- CRUD de clientas, servicios y estilistas con patrón de **selección en tabla**: se
  hace clic en una fila para seleccionarla, y una barra de herramientas arriba
  (Agregar / Editar / Eliminar) se habilita según haya o no selección.


## API REST

| Método | Ruta | Rol requerido | Descripción |
|---|---|---|---|
| POST | /api/login | — | Inicia sesión |
| POST | /api/logout | Cualquiera | Cierra sesión |
| GET | /api/me | Cualquiera | Usuario autenticado actual |
| GET | /api/dashboard | Cualquiera | Indicadores del día |
| GET/POST | /api/citas | Cualquiera | Lista / agenda citas |
| POST | /api/citas/:id/completar | Cualquiera | Marca cita como completada |
| POST | /api/citas/:id/cancelar | **Admin** | Cancela una cita |
| GET/POST/PUT | /api/clientas | Cualquiera | CRUD de clientas |
| DELETE | /api/clientas/:id | Cualquiera (con citas pendientes: **Admin**) | Desactiva una clienta |
| GET/POST | /api/servicios | Cualquiera | Catálogo de servicios |
| PUT/DELETE | /api/servicios/:id | Cualquiera | Edita/elimina servicio |
| GET/POST/PUT | /api/estilistas | Cualquiera | CRUD de estilistas |
| DELETE | /api/estilistas/:id | Cualquiera (con citas pendientes: **Admin**) | Desactiva una estilista |